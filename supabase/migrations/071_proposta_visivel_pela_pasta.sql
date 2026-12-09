-- 071 — Proposta visível para quem enxerga a pasta vinculada (08/12/2026)
--   Quando a equipe cria a proposta e vincula a pasta de um corretor, o corretor (e a imobiliária) passam a vê-la.
--   Antes, a leitura olhava só a imobiliária e o autor da própria proposta.

drop policy if exists propostas_leitura on public.propostas;
create policy propostas_leitura on public.propostas for select
  using (public.acesso_pasta(imobiliaria_id, criado_por_id)
         or (pasta_id is not null and exists (select 1 from public.pastas pa where pa.id = pasta_id
                                               and public.acesso_pasta(pa.imobiliaria_id, pa.criado_por_id))));

drop policy if exists historico_propostas_leitura on public.historico_propostas;
create policy historico_propostas_leitura on public.historico_propostas for select
  using (exists (select 1 from public.propostas p where p.id = proposta_id));   -- vale a leitura da própria proposta (acima)
