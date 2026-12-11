-- 078 — Assinaturas visíveis para a imobiliária (11/12/2026)
--   A imobiliária (e o corretor) passa a ler os envelopes das pastas que ela já enxerga
--   (mesma regra das pastas: acesso_pasta), para acompanhar quem já assinou e quem falta.
--   Só leitura: enviar, cancelar, reenviar e atualizar com a D4Sign continuam só com a equipe.
begin;

drop policy if exists envelopes_parceiros on public.envelopes;
create policy envelopes_parceiros on public.envelopes for select to authenticated
  using (exists (select 1 from public.pastas pa where pa.id = envelopes.pasta_id and public.acesso_pasta(pa.imobiliaria_id, pa.criado_por_id)));

drop policy if exists envelope_assinantes_parceiros on public.envelope_assinantes;
create policy envelope_assinantes_parceiros on public.envelope_assinantes for select to authenticated
  using (exists (select 1 from public.envelopes e join public.pastas pa on pa.id = e.pasta_id
                  where e.id = envelope_assinantes.envelope_id and public.acesso_pasta(pa.imobiliaria_id, pa.criado_por_id)));

commit;
