-- =====================================================================
-- 131 — Imobiliária e assinaturas (vindo do Duo Haus: 068, 075 e 078)
--  * Responsável que assina pela imobiliária (068).
--  * Envelope da D4Sign enviado manualmente, com vínculo (075).
--  * Imobiliária acompanha as assinaturas das suas pastas, só leitura (078).
-- =====================================================================

-- ------------------------------------------------------------- 068
-- 068 — Responsável da imobiliária (04/12/2026)
--   imobiliarias.responsavel_id: o login que assina pela imobiliária (carta proposta, intermediação e envelope).
--   Visto e trocado pelo administrador em Imobiliárias e logins › Dados. Começa com o gestor que o sistema já usava
--   (o primeiro login com perfil Imobiliária, pela ordem do e-mail).

alter table public.imobiliarias add column if not exists responsavel_id uuid references public.perfis (user_id) on delete set null;

update public.imobiliarias i set responsavel_id = (
  select p.user_id from public.perfis p where p.imobiliaria_id = i.id and p.papel = 'imobiliaria' order by p.email limit 1)
 where responsavel_id is null;

create or replace function public.definir_responsavel_imobiliaria(p_imobiliaria uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_user is not null and not exists (
    select 1 from public.perfis where user_id = p_user and imobiliaria_id = p_imobiliaria and papel in ('imobiliaria', 'corretor')
  ) then raise exception 'RESPONSAVEL_INVALIDO'; end if;
  update public.imobiliarias set responsavel_id = p_user where id = p_imobiliaria;
  if not found then raise exception 'IMOBILIARIA_INVALIDA'; end if;
end;
$$;
revoke all on function public.definir_responsavel_imobiliaria(uuid, uuid) from public, anon;
grant execute on function public.definir_responsavel_imobiliaria(uuid, uuid) to authenticated;   -- confere eh_admin() por dentro

-- ------------------------------------------------------------- 075
-- 075 — Envio manual pela D4Sign (09/12/2026)
--   A cota da API da D4Sign é de 10 chamadas por hora. No envio manual, o sistema gera o PDF único do envelope
--   (sem chamar a D4Sign), a equipe sobe e envia pelo painel da D4Sign e depois vincula o documento aqui
--   (1 chamada, para cadastrar o aviso automático). O acompanhamento das assinaturas vem pelos avisos.

alter table public.envelopes add column if not exists manual boolean not null default false;
alter table public.envelopes add column if not exists caminho_envio text;
alter table public.envelopes add column if not exists nome_envio text;

-- ------------------------------------------------------------- 078
-- 078 — Assinaturas visíveis para a imobiliária (11/12/2026)
--   A imobiliária (e o corretor) passa a ler os envelopes das pastas que ela já enxerga
--   (mesma regra das pastas: acesso_pasta), para acompanhar quem já assinou e quem falta.
--   Só leitura: enviar, cancelar, reenviar e atualizar com a D4Sign continuam só com a equipe.

drop policy if exists envelopes_parceiros on public.envelopes;
create policy envelopes_parceiros on public.envelopes for select to authenticated
  using (exists (select 1 from public.pastas pa where pa.id = envelopes.pasta_id and public.acesso_pasta(pa.imobiliaria_id, pa.criado_por_id)));

drop policy if exists envelope_assinantes_parceiros on public.envelope_assinantes;
create policy envelope_assinantes_parceiros on public.envelope_assinantes for select to authenticated
  using (exists (select 1 from public.envelopes e join public.pastas pa on pa.id = e.pasta_id
                  where e.id = envelope_assinantes.envelope_id and public.acesso_pasta(pa.imobiliaria_id, pa.criado_por_id)));
