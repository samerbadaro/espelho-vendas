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
