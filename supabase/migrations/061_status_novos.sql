-- 061 — Novos status da unidade no espelho (29/11/2026).
-- Fica em arquivo separado porque o Postgres só deixa usar um valor novo de enum depois de gravado.
--   proposta_enviada : proposta enviada (em análise, devolvida, contraproposta ou recusada)
--   proposta         : passa a se chamar "Proposta aprovada" (nada muda nas unidades que já estão nele)
--   confeccao        : contrato em confecção (a Sec. Vendas iniciou)
alter type public.status_unidade add value if not exists 'proposta_enviada' before 'proposta';
alter type public.status_unidade add value if not exists 'confeccao' after 'proposta';
