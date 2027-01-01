-- 144 — Parcela de sinal sem destaque de comissão (01/01/2027). No Duo Haus é a 084.
--   Cada série do sinal pode trazer "sem_comissao": [posições das parcelas, a partir de 0]. Dessas parcelas a comissão
--   não sai; o total dela não muda e precisa caber nas outras. O banco deixa de contar essas parcelas ao conferir se o
--   sinal cobre a comissão (aprovação automática), no vertical (pv_proposta, usada também pela proposta conjunta) e nos
--   lotes (regras_proposta_lote). Propostas sem a marca calculam igual a antes. Só muda a leitura dessa marca; o resto
--   das duas funções é igual ao das migrações 119 e 120.
begin;

create or replace function public.pv_proposta(p_unidade uuid, p_series jsonb, p_comissao numeric default null,
  p_tabela uuid default null, p_data date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c        public.comercial;
  v_emp    uuid;
  v_tab    uuid;
  v_preco  numeric;
  v_venda  date;
  v_mes_sec int;
  v_vpl_t  numeric := 0;
  v_vpl_p  numeric := 0;
  v_total  numeric := 0;
  v_sinal  numeric := 0;
  v_sinal_prazo numeric := 0;
  v_limite date;
  v_venc   date;
  v_com    numeric;
  s        record;
  k        int;
  v_mes    int;
begin
  select empreendimento_id into v_emp from public.unidades where id = p_unidade;
  c := public.comercial_de(v_emp);
  v_tab := coalesce(p_tabela, public.tabela_vigente(v_emp));
  v_preco := public.preco_tabela_unidade(p_unidade, v_tab);
  if v_preco is null then raise exception 'UNIDADE_SEM_PRECO'; end if;
  v_venda := public.mes_venda_tabela(v_tab, p_data);
  v_mes_sec := public.meses_entre(v_venda, c.mes_entrega) + 1;
  v_limite := case when c.comissao_meses_max is null then null
                   else (coalesce(p_data, public.hoje_brasilia()) + make_interval(months => c.comissao_meses_max))::date end;

  for k in 0 .. 1 loop
    for s in select (e ->> 'qtd')::int as qtd, e ->> 'periodicidade' as periodicidade, (e ->> 'vencimento')::date as vencimento,
                    (e ->> 'valor')::numeric as valor, coalesce(e -> 'sem_comissao', '[]'::jsonb) as sem_comissao
               from jsonb_array_elements(case k when 0 then public.series_tabela(v_tab, p_unidade, p_data) else p_series end) e loop
      for v_mes in 0 .. s.qtd - 1 loop
        v_venc := (s.vencimento + make_interval(months => v_mes * public.passo_meses(s.periodicidade)))::date;
        if k = 0 then
          v_vpl_t := v_vpl_t + s.valor / power(1 + c.taxa_vp, case when s.periodicidade = 'Financiamento' then v_mes_sec
                     else public.meses_entre(v_venda, v_venc) end);
        else
          v_vpl_p := v_vpl_p + round(s.valor, 2) / power(1 + c.taxa_vp, case when s.periodicidade = 'Financiamento' then v_mes_sec
                     else public.meses_entre(v_venda, v_venc) end);
          v_total := v_total + round(s.valor, 2);
          if s.periodicidade = 'Sinal' and not s.sem_comissao @> to_jsonb(v_mes) then
            v_sinal := v_sinal + round(s.valor, 2);
            if v_limite is null or v_venc <= v_limite then v_sinal_prazo := v_sinal_prazo + round(s.valor, 2); end if;
          end if;
        end if;
      end loop;
    end loop;
  end loop;

  -- comissão destacada: imobiliária + coordenação, quando a coordenação sai do sinal
  v_com := round(v_total * (coalesce(p_comissao, c.comissao_pct)
                            + case when c.coordenacao_modo = 'destaque' then coalesce(c.coordenacao_pct, 0) else 0 end), 2);
  return jsonb_build_object(
    'tabela_id', v_tab, 'preco_tabela', round(v_preco, 2), 'total', round(v_total, 2),
    'vpl_tabela', round(v_vpl_t, 2), 'vpl_proposta', round(v_vpl_p, 2),
    'diferenca_vpl', round(v_vpl_p - v_vpl_t, 2),
    'pv_pct', round(v_vpl_p / nullif(v_vpl_t, 0) * 100, 2),
    'sinal', round(v_sinal, 2), 'comissao', v_com,
    'comissao_coberta', v_sinal_prazo * c.parte_sinal + 0.01 >= v_com,
    'calculado_pelo_banco', true);
end;
$$;
revoke all on function public.pv_proposta(uuid, jsonb, numeric, uuid, date) from public, anon;
grant execute on function public.pv_proposta(uuid, jsonb, numeric, uuid, date) to authenticated;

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
  for s in select (x ->> 'qtd')::int as qtd, (x ->> 'vencimento')::date as venc, round((x ->> 'valor')::numeric, 2) as valor,
                  coalesce(x -> 'sem_comissao', '[]'::jsonb) as sem_comissao
             from jsonb_array_elements(v.series) x where x ->> 'periodicidade' = 'Sinal' loop
    for k in 0 .. s.qtd - 1 loop
      v_venc := (s.venc + make_interval(months => k))::date;
      v_sinal := v_sinal + s.valor;
      if (v_limite is null or v_venc <= v_limite) and not s.sem_comissao @> to_jsonb(k) then v_sinal_prazo := v_sinal_prazo + s.valor; end if;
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

commit;
