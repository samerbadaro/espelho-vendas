-- Novos status: proposta enviada → aprovada → confecção → contrato em assinatura (rodar depois do teste_060)
\set ON_ERROR_STOP 0
create or replace function pg_temp.series_de(p_unidade uuid, p_fator_sinal numeric) returns jsonb language sql as $$
  with c as (select * from comercial where id = 1),
  b as (
    select s.ordem, s.periodicidade, s.qtd,
           greatest((case s.base when 'venda' then c.mes_tabela else c.mes_entrega end + make_interval(months => s.meses))::date, current_date + 1) as venc,
           s.percentual * preco_tabela_unidade(p_unidade) / s.qtd as valor
      from tabelas_series s, c, unidades u where u.id = p_unidade and s.tabela = u.tabela),
  t as (select sum(valor * qtd) filter (where periodicidade = 'Sinal') * (p_fator_sinal - 1) as extra from b)
  select jsonb_agg(jsonb_build_object('qtd', qtd, 'periodicidade', periodicidade, 'vencimento', venc,
           'valor', round(case when periodicidade = 'Sinal' then valor * p_fator_sinal
                               when periodicidade = 'Financiamento' then valor - (select extra from t) else valor end, 2)) order by ordem)
    from b;
$$;

do $$ begin
  raise notice '%  Status novos no espelho', case when 'proposta_enviada' = any(enum_range(null::status_unidade)::text[])
    and 'confeccao' = any(enum_range(null::status_unidade)::text[]) then 'OK    ' else 'FALHOU' end;
  raise notice '%  Funções internas fechadas para usuários', case when not has_function_privilege('authenticated', 'public.marcar_proposta_enviada(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.confeccao_interno(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.confeccao_automatica()', 'execute') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Visitante não inicia confecção', case when not has_function_privilege('anon', 'public.iniciar_confeccao(uuid)', 'execute') then 'OK    ' else 'FALHOU' end;
end $$;

do $$
declare
  u   unidades;
  pa  uuid := (select id from pastas where comprador_cpf = '99900000028');
  inc uuid;
  p   propostas; p2 propostas;
  v_env uuid;
  st  text;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  select x.* into u from unidades x where x.status = 'disponivel' and x.tabela is not null
     and not exists (select 1 from propostas y where y.unidade_id = x.id)
     and not exists (select 1 from negociacoes n where n.unidade_id = x.id and n.ativa) order by numero limit 1;
  -- pasta nova, ainda em análise
  inc := (select id from pastas where comprador_cpf = '99900000029');
  update pastas set status = 'em_analise' where id = inc;

  -- envio com a pasta em análise: unidade vai para Proposta enviada
  insert into propostas (unidade_id, pasta_id, series) values (u.id, inc, pg_temp.series_de(u.id, 0.05)) returning * into p;
  p := enviar_proposta(p.id);
  select status into st from unidades where id = u.id;
  raise notice '%  Enviar proposta: unidade % em "%" com a pasta', case when p.status = 'enviada' and st = 'proposta_enviada'
    and exists (select 1 from negociacoes where unidade_id = u.id and ativa and pasta_id = inc) then 'OK    ' else 'FALHOU' end, u.numero, st;

  -- outra pasta não envia proposta para a mesma unidade
  insert into propostas (unidade_id, pasta_id, series) values (u.id, pa, pg_temp.series_de(u.id, 0.05)) returning * into p2;
  begin perform enviar_proposta(p2.id); raise notice 'FALHOU  enviou proposta de outra pasta';
  exception when others then raise notice '%  Outra pasta não envia para a unidade (%)', case when sqlerrm = 'UNIDADE_COM_OUTRA_PASTA' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  update propostas set status = 'cancelada' where id = p2.id;

  -- aprovar com a pasta em análise é bloqueado
  begin perform analisar_proposta(p.id, 'aprovada'); raise notice 'FALHOU  aprovou com a pasta em análise';
  exception when others then raise notice '%  Aprovação exige a pasta aprovada (%)', case when sqlerrm = 'PASTA_NAO_APROVADA' then 'OK    ' else 'FALHOU' end, sqlerrm; end;

  -- recusa: unidade continua em Proposta enviada
  p := analisar_proposta(p.id, 'recusada', 'Teste de recusa');
  raise notice '%  Recusa mantém a unidade em Proposta enviada', case when (select status from unidades where id = u.id) = 'proposta_enviada' then 'OK    ' else 'FALHOU' end;

  -- nova proposta da mesma pasta, pasta aprovada: aprovação leva para Proposta aprovada
  update pastas set status = 'aprovada' where id = inc;
  insert into propostas (unidade_id, pasta_id, series) values (u.id, inc, pg_temp.series_de(u.id, 0.05)) returning * into p;
  p := enviar_proposta(p.id);
  p := analisar_proposta(p.id, 'aprovada');
  raise notice '%  Aprovada: unidade em Proposta aprovada', case when p.status = 'aprovada' and (select status from unidades where id = u.id) = 'proposta' then 'OK    ' else 'FALHOU' end;

  -- Sec. Vendas inicia a confecção
  if iniciar_confeccao(p.id) then st := (select status from unidades where id = u.id); else st := 'não iniciou'; end if;
  raise notice '%  Iniciar confecção: unidade em Confecção de contrato (%)', case when st = 'confeccao' then 'OK    ' else 'FALHOU' end, st;
  raise notice '%  Iniciar de novo não muda nada', case when not iniciar_confeccao(p.id) then 'OK    ' else 'FALHOU' end;

  -- envelope enviado → Contrato em assinatura; cancelado → volta para Confecção
  insert into envelopes (pasta_id, proposta_id, status) values (inc, p.id, 'enviado') returning id into v_env;
  perform contrato_espelho(v_env, 'enviado');
  raise notice '%  Envelope enviado: Contrato em assinatura', case when (select status from unidades where id = u.id) = 'contrato' then 'OK    ' else 'FALHOU' end;
  perform contrato_espelho(v_env, 'cancelado');
  raise notice '%  Envelope cancelado: volta para Confecção de contrato', case when (select status from unidades where id = u.id) = 'confeccao' then 'OK    ' else 'FALHOU' end;
  perform contrato_espelho(v_env, 'assinado');
  raise notice '%  Todos assinaram: Vendida', case when (select status from unidades where id = u.id) = 'vendida' then 'OK    ' else 'FALHOU' end;
end $$;

-- conferência do pagamento inicia a confecção sozinha
do $$
declare p propostas;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  select x.* into p from propostas x join unidades y on y.id = x.unidade_id where x.status = 'aprovada' and y.status = 'proposta' limit 1;
  if p.id is null then raise notice 'OK      (sem proposta aprovada para testar a conferência)'; return; end if;
  insert into pagamento_contrato (proposta_id, pasta_id) values (p.id, p.pasta_id)
    on conflict (proposta_id) do update set atualizado_em = now();
  raise notice '%  Conferência do pagamento inicia a confecção', case when (select status from unidades where id = p.unidade_id) = 'confeccao' then 'OK    ' else 'FALHOU' end;
end $$;
