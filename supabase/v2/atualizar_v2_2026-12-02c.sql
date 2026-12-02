-- Atualização do banco de TESTES (espelho-v2) — 02/12/2026 (3ª)
-- Rodar uma vez no SQL Editor do projeto espelho-v2 (NUNCA no projeto do Duo Haus).
-- 120: proposta de lote (planos de pagamento, sem valor presente, alçada por regra).
--      O Vale dos Buritis recebe os 5 planos da planilha.

-- >>>>> 120_proposta_lote
-- =====================================================================
-- 120 — Proposta de lote (empreendimento horizontal), sem valor presente
--  * Planos de pagamento na tabela (tabelas_preco.parametros -> planos).
--  * A proposta guarda a escolha (propostas.plano); no envio, o banco confere
--    a escolha contra o plano da tabela e define a alçada por regra:
--      desconto acima do plano ou juros abaixo  -> administrador
--      sinal abaixo, mais vezes ou prazo maior, sinal sem cobrir a comissão -> Sec. Vendas
--      dentro do plano -> aprovação automática (se ligada nos parâmetros)
--  * Comissão do lote: sobre o valor do lote (com desconto), sem os juros.
--  * Proposta conjunta de lotes ainda não existe.
-- =====================================================================
begin;

alter table public.propostas add column if not exists plano jsonb;

/** Planos da tabela: [{id, nome, desconto, sinal_pct, sinal_vezes, saldo: [{periodicidade, pct, qtd}], juros_am, sistema, carencia, indice}] */
create or replace function public.salvar_planos(p_tabela uuid, p_planos jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare x jsonb; v_soma numeric;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if jsonb_typeof(p_planos) <> 'array' then raise exception 'PLANOS_INVALIDOS'; end if;
  for x in select * from jsonb_array_elements(p_planos) loop
    if coalesce(trim(x ->> 'id'), '') = '' or coalesce(trim(x ->> 'nome'), '') = '' then raise exception 'PLANO_SEM_NOME'; end if;
    if (x ->> 'sinal_pct')::numeric not between 0.0001 and 1 or (x ->> 'sinal_vezes')::int not between 1 and 60
       or coalesce((x ->> 'desconto')::numeric, 0) not between 0 and 0.5 or coalesce((x ->> 'juros_am')::numeric, 0) not between 0 and 0.05
       or coalesce(x ->> 'sistema', 'price') not in ('price', 'sem_juros') then
      raise exception 'PLANO_INVALIDO' using detail = x ->> 'nome';
    end if;
    select coalesce(sum((s ->> 'pct')::numeric), 0) into v_soma from jsonb_array_elements(coalesce(x -> 'saldo', '[]')) s;
    if (x ->> 'sinal_pct')::numeric < 0.9999 and abs(v_soma - 1) > 0.0001 then
      raise exception 'SALDO_NAO_SOMA_100' using detail = x ->> 'nome';
    end if;
    if exists (select 1 from jsonb_array_elements(coalesce(x -> 'saldo', '[]')) s
                where s ->> 'periodicidade' not in ('Mensais', 'Semestrais', 'Anuais') or (s ->> 'qtd')::int not between 1 and 480) then
      raise exception 'PLANO_INVALIDO' using detail = x ->> 'nome';
    end if;
  end loop;
  update public.tabelas_preco set parametros = parametros || jsonb_build_object('planos', p_planos), atualizada_em = now()
   where id = p_tabela and empreendimento_id = public.empreendimento_atual();
  if not found then raise exception 'TABELA_NAO_ENCONTRADA'; end if;
end;
$$;

/** Confere a proposta de lote contra o plano da tabela: alçada, motivos e comissão. */
create or replace function public.regras_proposta_lote(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v public.propostas; c public.comercial; pl jsonb; e jsonb;
  v_preco numeric; v_valor numeric; v_sinal numeric := 0; v_sinal_prazo numeric := 0; v_limite date; v_venc date;
  v_com numeric; v_coberta boolean; admin text[] := '{}'; vendas text[] := '{}'; s record; k int; i int := 0;
begin
  select * into v from public.propostas where id = p_id;
  c := public.comercial_de(v.empreendimento_id);
  e := coalesce(v.plano, '{}');
  select x into pl from public.tabelas_preco t, jsonb_array_elements(coalesce(t.parametros -> 'planos', '[]')) x
   where t.id = v.tabela_id and x ->> 'id' = e ->> 'plano_id';
  v_preco := public.preco_tabela_unidade(v.unidade_id, v.tabela_id);
  if v_preco is null then raise exception 'UNIDADE_SEM_PRECO'; end if;
  v_valor := round(v_preco * (1 - coalesce((e ->> 'desconto')::numeric, 0)), 2);

  if pl is null then admin := admin || 'plano não encontrado na tabela'::text;
  else
    if coalesce((e ->> 'desconto')::numeric, 0) > coalesce((pl ->> 'desconto')::numeric, 0) + 0.000001 then admin := admin || 'desconto acima do plano'::text; end if;
    if coalesce(pl ->> 'sistema', 'price') = 'price' and coalesce((e ->> 'juros_am')::numeric, 0) < coalesce((pl ->> 'juros_am')::numeric, 0) - 0.0000001 then
      admin := admin || 'juros abaixo do plano'::text;
    end if;
    if coalesce((e ->> 'sinal_pct')::numeric, 0) < (pl ->> 'sinal_pct')::numeric - 0.000001 then vendas := vendas || 'sinal abaixo do mínimo'::text; end if;
    if coalesce((e ->> 'sinal_vezes')::int, 1) > (pl ->> 'sinal_vezes')::int then vendas := vendas || 'sinal em mais vezes'::text; end if;
    for s in select (x.v ->> 'qtd')::int as qtd, x.n - 1 as k from jsonb_array_elements(coalesce(pl -> 'saldo', '[]')) with ordinality as x(v, n) loop
      if coalesce(((e -> 'qtds') ->> (s.k)::int)::int, s.qtd) > s.qtd then vendas := vendas || 'prazo maior que o do plano'::text; end if;
    end loop;
  end if;

  -- sinal da proposta (e o que vence no prazo da comissão)
  v_limite := case when c.comissao_meses_max is null then null else (v.data_proposta + make_interval(months => c.comissao_meses_max))::date end;
  for s in select (x ->> 'qtd')::int as qtd, (x ->> 'vencimento')::date as venc, round((x ->> 'valor')::numeric, 2) as valor
             from jsonb_array_elements(v.series) x where x ->> 'periodicidade' = 'Sinal' loop
    for k in 0 .. s.qtd - 1 loop
      v_venc := (s.venc + make_interval(months => k))::date;
      v_sinal := v_sinal + s.valor;
      if v_limite is null or v_venc <= v_limite then v_sinal_prazo := v_sinal_prazo + s.valor; end if;
    end loop;
  end loop;
  if abs(v_sinal - round(v_valor * coalesce((e ->> 'sinal_pct')::numeric, 0), 2)) > 1 + 0.01 * coalesce((e ->> 'sinal_vezes')::int, 1) then
    admin := admin || 'parcelas do sinal não batem com o plano'::text;
  end if;

  v_com := round(v_valor * (coalesce(v.comissao_pct, c.comissao_pct)
                            + case when c.coordenacao_modo = 'destaque' then coalesce(c.coordenacao_pct, 0) else 0 end), 2);
  v_coberta := v_sinal_prazo * coalesce(v.parte_sinal, c.parte_sinal) + 0.01 >= v_com;
  if not v_coberta then vendas := vendas || 'sinal não cobre a comissão'::text; end if;

  return jsonb_build_object(
    'alcada', case when array_length(admin, 1) > 0 then 'admin'
                   when array_length(vendas, 1) > 0 or not c.alcada_automatica then 'vendas' else 'automatica' end,
    'motivos', to_jsonb(admin || vendas), 'preco_tabela', round(v_preco, 2), 'valor', v_valor,
    'total', (select round(coalesce(sum((x ->> 'valor')::numeric * (x ->> 'qtd')::int), 0), 2) from jsonb_array_elements(v.series) x),
    'sinal', round(v_sinal, 2), 'comissao', v_com, 'comissao_coberta', v_coberta, 'pv_pct', null, 'calculado_pelo_banco', true);
end;
$$;
revoke all on function public.regras_proposta_lote(uuid) from public, anon, authenticated;

create or replace function public.enviar_proposta(p_id uuid) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v   public.propostas;
  c   public.comercial;
  r   jsonb;
  v_alcada text;
  v_lote boolean;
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
  v_lote := (select tipo = 'horizontal' from public.empreendimentos where id = v.empreendimento_id);
  if v_lote then
    -- loteamento: regra do plano, sem valor presente
    if v.plano is null then raise exception 'PLANO_OBRIGATORIO' using hint = 'Escolha o plano de pagamento da tabela.'; end if;
    r := public.regras_proposta_lote(p_id);
    v_alcada := r ->> 'alcada';
  else
    r := public.pv_proposta(v.unidade_id, v.series, v.comissao_pct, v.tabela_id, v.data_proposta);
    v_alcada := case
      when c.alcada_automatica and (r ->> 'pv_pct')::numeric >= c.alcada_auto_pv and (r ->> 'comissao_coberta')::boolean then 'automatica'
      when (r ->> 'pv_pct')::numeric >= c.alcada_vendas_pv then 'vendas'
      else 'admin' end;
  end if;

  perform public.marcar_proposta_enviada(p_id);
  perform set_config('propostas.funcao', 'sim', true);
  update public.propostas
     set status = 'enviada', enviada_em = now(), motivo_analise = null, alcada = v_alcada,
         resumo = coalesce(resumo, '{}') || r,
         plano = case when v_lote then coalesce(plano, '{}') || jsonb_build_object('alcada', v_alcada, 'motivos', r -> 'motivos') else plano end
   where id = p_id returning * into v;
  perform set_config('propostas.funcao', '', true);

  if v_alcada = 'automatica' then
    v := public.aprovar_proposta_interno(p_id, case when v_lote then 'Aprovação automática (dentro do plano)' else 'Aprovação automática (PV ' || (r ->> 'pv_pct') || '%)' end);
  end if;
  return v;
end;
$$;
revoke all on function public.enviar_proposta(uuid) from public, anon;
grant execute on function public.enviar_proposta(uuid) to authenticated;

-- conjunta de lotes ainda não existe
do $$
declare d text;
begin
  select pg_get_functiondef('public.enviar_grupo(uuid)'::regprocedure) into d;
  if position('CONJUNTA_LOTE' in d) = 0 then
    d := replace(d, '  if v_n = 0 then raise exception ''PROPOSTA_NAO_ENCONTRADA''; end if;',
      '  if v_n = 0 then raise exception ''PROPOSTA_NAO_ENCONTRADA''; end if;
  if (select tipo = ''horizontal'' from public.empreendimentos where id = v_emp) then
    raise exception ''CONJUNTA_LOTE'' using hint = ''Proposta conjunta de lotes ainda não existe: faça uma proposta por lote.'';
  end if;');
    execute d;
  end if;
  -- nova tabela copia os planos da tabela de base
  select pg_get_functiondef('public.nova_tabela(text, date, uuid, numeric, uuid[], uuid)'::regprocedure) into d;
  if position('parametros' in d) = 0 then
    d := replace(d, '  return v_id;
end;', '  if v_base is not null then
    update public.tabelas_preco set parametros = (select parametros from public.tabelas_preco where id = v_base) where id = v_id;
  end if;
  return v_id;
end;');
    execute d;
  end if;
end $$;

revoke all on function public.salvar_planos(uuid, jsonb) from public, anon;
grant execute on function public.salvar_planos(uuid, jsonb) to authenticated;

-- Vale dos Buritis (banco de testes): os planos da planilha
update public.tabelas_preco t set parametros = t.parametros || jsonb_build_object('planos', '[
  {"id": "vista", "nome": "À vista", "desconto": 0.10, "sinal_pct": 1, "sinal_vezes": 1, "saldo": [], "juros_am": 0, "sistema": "sem_juros", "carencia": false, "indice": null},
  {"id": "24x", "nome": "Sinal 6x + 24 mensais fixas", "desconto": 0, "sinal_pct": 0.075, "sinal_vezes": 6, "saldo": [{"periodicidade": "Mensais", "pct": 1, "qtd": 24}], "juros_am": 0, "sistema": "sem_juros", "carencia": false, "indice": null},
  {"id": "36x", "nome": "Sinal 6x + 36 mensais (IPCA)", "desconto": 0, "sinal_pct": 0.075, "sinal_vezes": 6, "saldo": [{"periodicidade": "Mensais", "pct": 1, "qtd": 36}], "juros_am": 0, "sistema": "sem_juros", "carencia": false, "indice": "IPCA"},
  {"id": "180x", "nome": "Sinal 6x + 180 mensais", "desconto": 0, "sinal_pct": 0.075, "sinal_vezes": 6, "saldo": [{"periodicidade": "Mensais", "pct": 1, "qtd": 180}], "juros_am": 0.006434, "sistema": "price", "carencia": true, "indice": "IPCA"},
  {"id": "180x30s", "nome": "Sinal 6x + 180 mensais (45%) + 30 semestrais (55%)", "desconto": 0, "sinal_pct": 0.075, "sinal_vezes": 6, "saldo": [{"periodicidade": "Mensais", "pct": 0.45, "qtd": 180}, {"periodicidade": "Semestrais", "pct": 0.55, "qtd": 30}], "juros_am": 0.006434, "sistema": "price", "carencia": true, "indice": "IPCA"}
]'::jsonb)
  from public.empreendimentos e
 where e.id = t.empreendimento_id and e.sigla = 'VB' and not (t.parametros ? 'planos');

commit;

-- >>>>> conferência (todas as colunas devem vir true)
select
  exists (select 1 from information_schema.columns where table_name = 'propostas' and column_name = 'plano') as plano_ok,
  exists (select 1 from pg_proc where proname = 'regras_proposta_lote') as regras_ok,
  (select jsonb_array_length(t.parametros -> 'planos') = 5 from public.tabelas_preco t join public.empreendimentos e on e.id = t.empreendimento_id
    where e.sigla = 'VB' and t.vigente_desde is not null order by t.vigente_desde desc limit 1) as planos_vale_ok;
