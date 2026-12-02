-- Atualização do banco de TESTES (espelho-v2) — 02/12/2026 (2ª)
-- Rodar uma vez no SQL Editor do projeto espelho-v2 (NUNCA no projeto do Duo Haus).
-- 119: coordenação de vendas opcional por empreendimento (não há / sai do sinal / à parte),
--      prazo máximo para destacar a comissão e proposta só para unidade Disponível ou Reservada.
--      O Vale dos Buritis fica sem coordenação.

-- >>>>> 119_comissao_coordenacao_unidades_simulaveis
-- =====================================================================
-- 119 — Comissão e coordenação por empreendimento; só unidade livre entra em proposta
--  * Coordenação de vendas: "nenhuma", "destaque" (sai do sinal, junto com a
--    comissão) ou "a_parte" (paga pelo incorporador, fora do sinal).
--  * Prazo máximo para destacar a comissão: só as parcelas de sinal que
--    vencem até N meses depois da data da proposta pagam comissão (vazio = sem limite).
--  * Proposta nova (ou troca de unidade) só para unidade Disponível ou Reservada.
-- =====================================================================
begin;

alter table public.comercial add column if not exists coordenacao_modo text not null default 'destaque'
  check (coordenacao_modo in ('nenhuma', 'destaque', 'a_parte'));
alter table public.comercial add column if not exists comissao_meses_max int check (comissao_meses_max between 1 and 120);

-- loteamento hipotético do banco de testes: sem coordenação
update public.comercial c set coordenacao_modo = 'nenhuma', coordenacao_pct = 0, coordenacao_comercial = null
  from public.empreendimentos e where e.id = c.empreendimento_id and e.sigla = 'VB';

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
                    (e ->> 'valor')::numeric as valor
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
          if s.periodicidade = 'Sinal' then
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

-- só Disponível ou Reservada entram numa proposta nova (ou numa troca de unidade)
create or replace function public.propostas_unidade_livre() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status public.status_unidade; v_num text;
begin
  if tg_op = 'UPDATE' and new.unidade_id is not distinct from old.unidade_id then return new; end if;
  select status, numero into v_status, v_num from public.unidades where id = new.unidade_id;
  if v_status is not null and v_status::text not in ('disponivel', 'reservada') then
    raise exception 'UNIDADE_NAO_SIMULAVEL' using hint = 'A unidade ' || v_num || ' não está disponível nem reservada: não entra em proposta.';
  end if;
  return new;
end;
$$;
revoke all on function public.propostas_unidade_livre() from public, anon, authenticated;
drop trigger if exists propostas_unidade_livre on public.propostas;
create trigger propostas_unidade_livre before insert or update of unidade_id on public.propostas
  for each row execute function public.propostas_unidade_livre();

commit;

-- >>>>> conferência (todas as colunas devem vir true)
select
  exists (select 1 from information_schema.columns where table_name = 'comercial' and column_name = 'comissao_meses_max') as comissao_ok,
  exists (select 1 from pg_trigger where tgname = 'propostas_unidade_livre') as unidade_livre_ok,
  (select coordenacao_modo = 'nenhuma' from public.comercial c join public.empreendimentos e on e.id = c.empreendimento_id where e.sigla = 'VB') as vale_ok;
