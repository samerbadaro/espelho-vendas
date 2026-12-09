-- 076 — Financiamento direto só pelo administrador (09/12/2026)
--   Financiamento com mais de uma parcela (parcelas mensais depois da entrega, pagas à vendedora) é
--   "financiamento direto". No PV, todas as parcelas do financiamento já contam no mês seguinte à entrega
--   (mês do financiamento da tabela), qualquer que seja o prazo — regra que já vale no cálculo (pv_proposta).
--   Aqui: só o administrador cria ou altera um financiamento direto.
begin;

create or replace function public.financiamento_direto_de(p_series jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(e order by e ->> 'vencimento'), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_series, '[]'::jsonb)) e
   where e ->> 'periodicidade' = 'Financiamento' and coalesce((e ->> 'qtd')::numeric, 1) > 1;
$$;
revoke all on function public.financiamento_direto_de(jsonb) from public, anon, authenticated;

create or replace function public.propostas_financiamento_direto() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_novo jsonb := public.financiamento_direto_de(new.series);
begin
  if v_novo = '[]'::jsonb or public.eh_admin() then return new; end if;
  if tg_op = 'UPDATE' and v_novo = public.financiamento_direto_de(old.series) then return new; end if;
  raise exception 'FINANCIAMENTO_DIRETO_SO_ADMIN'
    using hint = 'Financiamento direto (mais de uma parcela de financiamento) só pode ser montado pelo administrador.';
end;
$$;
revoke all on function public.propostas_financiamento_direto() from public, anon, authenticated;
drop trigger if exists propostas_financiamento_direto on public.propostas;
create trigger propostas_financiamento_direto before insert or update of series on public.propostas
  for each row execute function public.propostas_financiamento_direto();

commit;
