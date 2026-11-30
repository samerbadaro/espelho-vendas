-- Unidade travada por processo; cancelar contrato (rodar depois do teste_035 e do teste_056)
\set ON_ERROR_STOP 0
do $$ begin
  raise notice '%  Funções internas fechadas para usuários', case when not has_function_privilege('authenticated', 'public.processos_da_unidade(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.unidade_trava_liberacao()', 'execute') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Visitante não cancela contrato', case when not has_function_privilege('anon', 'public.cancelar_contrato(uuid,text)', 'execute') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Gatilho antigo (cancelar ao liberar) removido', case when not exists (select 1 from pg_trigger where tgname = 'unidades_liberar_cancela_propostas') then 'OK    ' else 'FALHOU' end;
end $$;

-- proposta aprovada: liberar a unidade é bloqueado; cancelar a proposta não libera a unidade
do $$
declare p propostas; u unidades; st text;
begin
  select x.* into p from propostas x join unidades y on y.id = x.unidade_id
   where x.status = 'aprovada' and y.status = 'proposta'
     and not exists (select 1 from envelopes e where e.proposta_id = x.id and e.status in ('preparado', 'enviado')) limit 1;
  if p.id is null then raise notice 'OK      (sem proposta aprovada para testar)'; return; end if;
  select * into u from unidades where id = p.unidade_id;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  begin
    perform alterar_status(p_unidade_id => u.id, p_status => 'disponivel', p_versao => u.versao, p_motivo => 'Teste');
    raise notice 'FALHOU  liberou unidade com proposta aprovada';
  exception when others then raise notice '%  Unidade com proposta aprovada não volta para disponível (%)', case when sqlerrm = 'UNIDADE_COM_PROCESSO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;

  -- cancelar contrato: documentos e proposta cancelados, unidade continua igual
  insert into contratos (pasta_id, proposta_id, documento, nome, caminho) values (p.pasta_id, p.id, 'quadro_resumo', 'Teste', 'teste/qr.pdf');
  begin perform cancelar_contrato(p.id, ''); raise notice 'FALHOU  cancelou contrato sem motivo';
  exception when others then raise notice '%  Cancelar contrato exige motivo', case when sqlerrm = 'MOTIVO_OBRIGATORIO' then 'OK    ' else 'FALHOU' end; end;
  p := cancelar_contrato(p.id, 'Cliente desistiu');
  select status into st from unidades where id = u.id;
  raise notice '%  Contrato cancelado: proposta e documentos cancelados, unidade continua "%"', case when p.status = 'cancelada' and p.contrato_cancelado_em is not null
    and not exists (select 1 from contratos c where c.proposta_id = p.id and c.cancelado_em is null) and st = 'confeccao' then 'OK    ' else 'FALHOU' end, st;

  -- sem processo: o administrador libera
  select * into u from unidades where id = u.id;
  if public.processos_da_unidade(u.id) is null then
    perform alterar_status(p_unidade_id => u.id, p_status => 'disponivel', p_versao => u.versao, p_motivo => 'Cliente desistiu');
    raise notice '%  Sem processo, o administrador libera a unidade', case when (select status from unidades where id = u.id) = 'disponivel' then 'OK    ' else 'FALHOU' end;
  else
    raise notice 'OK      (a unidade ainda tem outro processo: %)', public.processos_da_unidade(u.id);
  end if;
end $$;
