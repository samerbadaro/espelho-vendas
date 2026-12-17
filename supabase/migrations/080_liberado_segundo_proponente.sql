-- 080 — Leitura com IA e conferência também para a pasta do 2º proponente (17/12/2026)
--   contrato_liberado (usada pela leitura com IA, pela gravação e pela conferência dos dados) passa a valer
--   para a pasta que é 2º proponente numa proposta aprovada, não só para a pasta principal.
begin;

create or replace function public.contrato_liberado(p_pasta uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.propostas where (pasta_id = p_pasta or pasta2_id = p_pasta) and status = 'aprovada');
$$;
revoke all on function public.contrato_liberado(uuid) from public, anon;
grant execute on function public.contrato_liberado(uuid) to authenticated;

commit;
