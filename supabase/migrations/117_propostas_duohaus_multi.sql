-- =====================================================================
-- 117 — Mudanças do Duo Haus de 049 a 062 dentro da v2
--  * pv_proposta: volta a ser só a da v2 (tabela com versões e data da
--    proposta), agora com a comissão da coordenação de vendas (052).
--  * enviar_proposta: versão da v2 (tabela vigente, mesmo empreendimento)
--    + proposta conjunta (055) + status "Proposta enviada" no espelho (062).
--  * enviar_grupo: as mesmas regras da v2 para cada proposta do grupo.
--  * contrapropor e contrapropor_grupo: parâmetros comerciais e tabela do
--    empreendimento da proposta.
--  * recalcular_pasta: 2º representante da PJ (049) com o Pix do empreendimento.
--  * paineis e vitrine: "Confecção de contrato" conta como venda (061).
-- =====================================================================
begin;

-- a versão antiga (3 parâmetros) volta com a 052 em bancos já instalados; a v2 usa só a de 5
drop function if exists public.pv_proposta(uuid, jsonb, numeric);

do $$
declare d text;
begin
  -- comissão = imobiliária (da proposta ou do parâmetro) + coordenação de vendas
  select pg_get_functiondef('public.pv_proposta(uuid, jsonb, numeric, uuid, date)'::regprocedure) into d;
  if position('coordenacao_pct' in d) = 0 then
    d := replace(d, 'v_com := round(v_total * coalesce(p_comissao, c.comissao_pct), 2);',
                    'v_com := round(v_total * (coalesce(p_comissao, c.comissao_pct) + coalesce(c.coordenacao_pct, 0)), 2);');
    if position('coordenacao_pct' in d) = 0 then raise exception 'pv_proposta: trecho da comissão não encontrado'; end if;
    execute d;
  end if;

  -- contraproposta: parâmetros e tabela do empreendimento da proposta
  select pg_get_functiondef('public.contrapropor(uuid, jsonb, text)'::regprocedure) into d;
  d := replace(d, 'select * into c from public.comercial where id = 1;', 'c := public.comercial_de(v.empreendimento_id);');
  d := replace(d, 'coalesce((p_dados ->> ''comissao_pct'')::numeric, v.comissao_pct));',
                  'coalesce((p_dados ->> ''comissao_pct'')::numeric, v.comissao_pct), v.tabela_id, v.data_proposta);');
  execute d;

  select pg_get_functiondef('public.contrapropor_grupo(uuid, jsonb, text)'::regprocedure) into d;
  d := replace(d, 'select * into c from public.comercial where id = 1;',
                  'c := public.comercial_de((select empreendimento_id from public.propostas where grupo_id = p_grupo limit 1));');
  d := replace(d, 'coalesce((item -> ''dados'' ->> ''comissao_pct'')::numeric, v.comissao_pct));',
                  'coalesce((item -> ''dados'' ->> ''comissao_pct'')::numeric, v.comissao_pct), v.tabela_id, v.data_proposta);');
  execute d;
end $$;

create or replace function public.enviar_proposta(p_id uuid) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v   public.propostas;
  c   public.comercial;
  r   jsonb;
  v_alcada text;
begin
  select * into v from public.propostas where id = p_id for update;
  if not found or not public.acesso_pasta(v.imobiliaria_id, v.criado_por_id) then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if v.grupo_id is not null then raise exception 'PROPOSTA_EM_GRUPO' using hint = 'Proposta conjunta: envie pelo grupo.'; end if;
  if v.status not in ('rascunho', 'devolvida') then raise exception 'PROPOSTA_BLOQUEADA'; end if;
  if v.pasta_id is null then raise exception 'PASTA_OBRIGATORIA' using hint = 'Vincule a pasta do comprador antes de enviar.'; end if;
  if (select empreendimento_id from public.pastas where id = v.pasta_id) is distinct from v.empreendimento_id then
    raise exception 'PASTA_DE_OUTRO_EMPREENDIMENTO' using hint = 'A pasta pertence a outro empreendimento.';
  end if;
  if jsonb_array_length(v.series) = 0 then raise exception 'SERIES_INVALIDAS'; end if;
  if exists (select 1 from jsonb_array_elements(v.series) s where s ->> 'periodicidade' = 'Permuta')
     and length(trim(coalesce(v.observacoes, ''))) < 5 then
    raise exception 'PERMUTA_SEM_OBSERVACAO' using hint = 'Descreva a permuta nas observações da proposta.';
  end if;
  if v.tabela_id is distinct from public.tabela_vigente(v.empreendimento_id) then
    raise exception 'TABELA_ENCERRADA' using hint = 'A tabela desta proposta não está mais vigente. Atualize para a tabela vigente.';
  end if;

  c := public.comercial_de(v.empreendimento_id);
  r := public.pv_proposta(v.unidade_id, v.series, v.comissao_pct, v.tabela_id, v.data_proposta);
  v_alcada := case
    when c.alcada_automatica and (r ->> 'pv_pct')::numeric >= c.alcada_auto_pv and (r ->> 'comissao_coberta')::boolean then 'automatica'
    when (r ->> 'pv_pct')::numeric >= c.alcada_vendas_pv then 'vendas'
    else 'admin' end;

  -- unidade para "Proposta enviada" (e trava para outra pasta) antes de mexer na proposta
  perform public.marcar_proposta_enviada(p_id);
  perform set_config('propostas.funcao', 'sim', true);
  update public.propostas
     set status = 'enviada', enviada_em = now(), motivo_analise = null, alcada = v_alcada,
         resumo = coalesce(resumo, '{}') || r
   where id = p_id returning * into v;
  perform set_config('propostas.funcao', '', true);

  if v_alcada = 'automatica' then
    v := public.aprovar_proposta_interno(p_id, 'Aprovação automática (PV ' || (r ->> 'pv_pct') || '%)');
  end if;
  return v;
end;
$$;
revoke all on function public.enviar_proposta(uuid) from public, anon;
grant execute on function public.enviar_proposta(uuid) to authenticated;

create or replace function public.enviar_grupo(p_grupo uuid) returns setof public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v   public.propostas;
  c   public.comercial;
  r   jsonb;
  v_emp uuid;
  v_vt numeric := 0; v_vp numeric := 0; v_sinal numeric := 0; v_com numeric := 0; v_n int := 0;
  v_pv numeric; v_alcada text;
begin
  for v in select * from public.propostas where grupo_id = p_grupo and status <> 'cancelada' order by codigo for update loop
    if not public.acesso_pasta(v.imobiliaria_id, v.criado_por_id) then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
    if v.status not in ('rascunho', 'devolvida') then raise exception 'PROPOSTA_BLOQUEADA'; end if;
    if v.pasta_id is null then raise exception 'PASTA_OBRIGATORIA' using hint = 'Vincule a pasta do comprador antes de enviar.'; end if;
    if v_emp is null then v_emp := v.empreendimento_id;
    elsif v.empreendimento_id is distinct from v_emp then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
    if (select empreendimento_id from public.pastas where id = v.pasta_id) is distinct from v.empreendimento_id then
      raise exception 'PASTA_DE_OUTRO_EMPREENDIMENTO' using hint = 'A pasta pertence a outro empreendimento.';
    end if;
    if jsonb_array_length(v.series) = 0 then raise exception 'SERIES_INVALIDAS'; end if;
    if exists (select 1 from jsonb_array_elements(v.series) s where s ->> 'periodicidade' = 'Permuta')
       and length(trim(coalesce(v.observacoes, ''))) < 5 then
      raise exception 'PERMUTA_SEM_OBSERVACAO' using hint = 'Descreva a permuta nas observações da proposta.';
    end if;
    if v.tabela_id is distinct from public.tabela_vigente(v.empreendimento_id) then
      raise exception 'TABELA_ENCERRADA' using hint = 'A tabela desta proposta não está mais vigente. Atualize para a tabela vigente.';
    end if;
    r := public.pv_proposta(v.unidade_id, v.series, v.comissao_pct, v.tabela_id, v.data_proposta);
    v_vt := v_vt + (r ->> 'vpl_tabela')::numeric;
    v_vp := v_vp + (r ->> 'vpl_proposta')::numeric;
    v_sinal := v_sinal + (r ->> 'sinal')::numeric;
    v_com := v_com + (r ->> 'comissao')::numeric;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  c := public.comercial_de(v_emp);

  v_pv := round(v_vp / nullif(v_vt, 0) * 100, 2);
  v_alcada := case
    when c.alcada_automatica and v_pv >= c.alcada_auto_pv and v_sinal * c.parte_sinal + 0.01 * v_n >= v_com then 'automatica'
    when v_pv >= c.alcada_vendas_pv then 'vendas'
    else 'admin' end;

  -- unidades primeiro (para em erro antes de mexer nas propostas)
  for v in select * from public.propostas where grupo_id = p_grupo and status <> 'cancelada' order by codigo loop
    perform public.marcar_proposta_enviada(v.id);
  end loop;
  perform set_config('propostas.funcao', 'sim', true);
  for v in select * from public.propostas where grupo_id = p_grupo and status <> 'cancelada' order by codigo loop
    r := public.pv_proposta(v.unidade_id, v.series, v.comissao_pct, v.tabela_id, v.data_proposta);
    update public.propostas
       set status = 'enviada', enviada_em = now(), motivo_analise = null, alcada = v_alcada,
           resumo = coalesce(resumo, '{}') || r || jsonb_build_object('pv_pct_grupo', v_pv)
     where id = v.id;
  end loop;
  perform set_config('propostas.funcao', '', true);

  if v_alcada = 'automatica' then
    for v in select * from public.propostas where grupo_id = p_grupo and status = 'enviada' order by codigo loop
      perform public.aprovar_proposta_interno(v.id, 'Aprovação automática (PV do conjunto ' || v_pv || '%)');
    end loop;
  end if;
  return query select * from public.propostas where grupo_id = p_grupo order by codigo;
end;
$$;
revoke all on function public.enviar_grupo(uuid) from public, anon;
grant execute on function public.enviar_grupo(uuid) to authenticated;

create or replace function public.recalcular_pasta(p_pasta uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_ec        public.estado_civil;
  v_tipo      text;
  v_conjuge   boolean;
  v_rep2      boolean;
  v_submetida boolean;
  v_integrado boolean := public.pix_integrado(p_pasta);
  v_status    text;
  v_faltando  int;
  v_recusado  int;
  v_analise   int;
  v_enviado   int;
begin
  select estado_civil, tipo_pessoa, public.conjuge_no_contrato(estado_civil, regime_bens, conjuge_participa, tipo_pessoa),
         representante2 is not null, codigo_aprovacao is not null
    into v_ec, v_tipo, v_conjuge, v_rep2, v_submetida from public.pastas where id = p_pasta;

  select count(*) into v_faltando
    from public.tipos_documento t
   where t.ativo
     and not (v_integrado and t.eh_pix)
     and case when v_tipo = 'pj' then t.aplica_a in ('pj', 'ambos') and t.obrigatorio_pj and (t.pessoa <> 'representante2' or v_rep2)
              else t.aplica_a in ('pf', 'ambos') and v_ec = any (t.obrigatorio_para) and (t.pessoa <> 'conjuge' or v_conjuge) end
     and not exists (select 1 from public.documentos d where d.pasta_id = p_pasta and d.tipo_id = t.id and d.atual);
  if v_integrado and not public.pix_pago(p_pasta) then v_faltando := v_faltando + 1; end if;
  select count(*) into v_recusado from public.documentos where pasta_id = p_pasta and atual and status = 'recusado';
  select count(*) into v_analise  from public.documentos where pasta_id = p_pasta and atual and status = 'em_analise';
  select count(*) into v_enviado  from public.documentos where pasta_id = p_pasta and atual and status = 'enviado';

  if not v_submetida then
    v_status := case when v_faltando > 0 then 'incompleta' else 'pronta' end;
  else
    v_status := case
      when v_recusado > 0 then 'pendente_correcao'
      when v_faltando > 0 then 'incompleta'
      when v_analise > 0 then 'em_analise'
      when v_enviado > 0 then 'aguardando_analise'
      else 'aprovada' end;
  end if;

  update public.pastas set status = v_status where id = p_pasta and status is distinct from v_status;
  return v_status;
end;
$$;
revoke all on function public.recalcular_pasta(uuid) from public, anon, authenticated;

-- Novos status (061): "Confecção de contrato" conta como venda nos painéis e na vitrine,
-- como "Proposta aprovada" e "Contrato em assinatura". A comparação é feita como texto:
-- o valor novo do enum ainda não está gravado quando tudo roda de uma vez no SQL Editor.
do $$
declare f text; d text;
begin
  foreach f in array array['public.paineis(boolean)', 'public.vitrine()'] loop
    select pg_get_functiondef(f::regprocedure) into d;
    if position('''confeccao''' in d) = 0 then
      d := regexp_replace(d, '([a-z_.]+) in \(([^)]*)''proposta'', ''contrato'', ''vendida''\)',
                             '\1::text in (\2''proposta'', ''confeccao'', ''contrato'', ''vendida'')', 'g');
      d := regexp_replace(d, '([a-z_.]+) in \(''contrato'', ''vendida''\)', '\1::text in (''confeccao'', ''contrato'', ''vendida'')', 'g');
      execute d;
    end if;
  end loop;
end $$;

commit;
