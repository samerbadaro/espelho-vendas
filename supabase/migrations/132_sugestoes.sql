-- =====================================================================
-- 132 — Sugestões de melhoria (vindo do Duo Haus: 073)
--  Valem para o sistema todo (não por empreendimento): um responsável
--  recebe e responde; cada usuário acompanha as suas como chamado.
-- =====================================================================

-- ------------------------------------------------------------- 073
-- 073 — Sugestões de melhoria (09/12/2026)
--   Qualquer usuário envia uma sugestão (Melhoria, Erro ou Dúvida), com print opcional, e acompanha
--   as suas como um ticket (Nova → Em análise → Feita), com a resposta.
--   Só o responsável pelas sugestões (um usuário definido em sugestoes_config) vê todas e responde;
--   os demais administradores veem só as que eles mesmos enviaram.

-- Quem responde as sugestões (sem acesso direto de nenhum perfil)
create table if not exists public.sugestoes_config (
  id int primary key default 1 check (id = 1),
  responsavel_id uuid references auth.users(id) on delete set null
);
alter table public.sugestoes_config enable row level security;
revoke all on public.sugestoes_config from public, anon, authenticated;
insert into public.sugestoes_config (id) values (1) on conflict (id) do nothing;

create or replace function public.eh_responsavel_sugestoes() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from public.sugestoes_config where id = 1 and responsavel_id = auth.uid());
$$;
revoke all on function public.eh_responsavel_sugestoes() from public, anon;
grant execute on function public.eh_responsavel_sugestoes() to authenticated;

create table if not exists public.sugestoes (
  id uuid primary key default gen_random_uuid(),
  numero serial,
  criada_em timestamptz not null default now(),
  autor_id uuid default auth.uid() references auth.users(id) on delete set null,
  autor_nome text,
  autor_papel text,
  imobiliaria_nome text,
  tipo text not null check (tipo in ('melhoria', 'erro', 'duvida')),
  texto text not null check (length(trim(texto)) between 5 and 4000),
  tela text check (length(tela) <= 120),
  print_caminho text,
  status text not null default 'nova' check (status in ('nova', 'em_analise', 'feita')),
  resposta text check (length(resposta) <= 4000),
  respondida_em timestamptz,
  em_analise_em timestamptz,
  feita_em timestamptz,
  autor_viu boolean not null default true
);
create index if not exists sugestoes_autor on public.sugestoes (autor_id, criada_em desc);
create index if not exists sugestoes_status on public.sugestoes (status, criada_em desc);
alter table public.sugestoes enable row level security;

-- Na criação, o autor e os dados dele vêm do login; status e resposta começam vazios
create or replace function public.sugestoes_antes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.autor_id := auth.uid();
  select coalesce(nullif(p.nome, ''), p.email), p.papel, i.nome
    into new.autor_nome, new.autor_papel, new.imobiliaria_nome
    from public.perfis p left join public.imobiliarias i on i.id = p.imobiliaria_id
   where p.user_id = auth.uid();
  new.texto := trim(new.texto);
  new.status := 'nova'; new.resposta := null; new.respondida_em := null;
  new.em_analise_em := null; new.feita_em := null; new.autor_viu := true; new.criada_em := now();
  if new.print_caminho is not null and split_part(new.print_caminho, '/', 1) <> auth.uid()::text then
    new.print_caminho := null;
  end if;
  return new;
end;
$$;
revoke all on function public.sugestoes_antes() from public, anon, authenticated;
drop trigger if exists sugestoes_antes on public.sugestoes;
create trigger sugestoes_antes before insert on public.sugestoes for each row execute function public.sugestoes_antes();

drop policy if exists sugestoes_leitura on public.sugestoes;
create policy sugestoes_leitura on public.sugestoes for select to authenticated
  using (autor_id = auth.uid() or public.eh_responsavel_sugestoes());
drop policy if exists sugestoes_envio on public.sugestoes;
create policy sugestoes_envio on public.sugestoes for insert to authenticated
  with check (auth.uid() is not null);
revoke all on public.sugestoes from public, anon, authenticated;
grant select, insert on public.sugestoes to authenticated;
grant usage on sequence public.sugestoes_numero_seq to authenticated;

-- Responder: só o responsável muda o status e escreve a resposta (o autor passa a ver o aviso)
create or replace function public.responder_sugestao(p_id uuid, p_status text, p_resposta text)
returns public.sugestoes language plpgsql security definer set search_path = public as $$
declare v public.sugestoes;
begin
  if not public.eh_responsavel_sugestoes() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_status not in ('nova', 'em_analise', 'feita') then raise exception 'STATUS_INVALIDO'; end if;
  update public.sugestoes
     set status = p_status,
         resposta = nullif(trim(coalesce(p_resposta, '')), ''),
         respondida_em = case when nullif(trim(coalesce(p_resposta, '')), '') is distinct from resposta then now() else respondida_em end,
         em_analise_em = case when p_status = 'em_analise' and status <> 'em_analise' then now() else em_analise_em end,
         feita_em = case when p_status = 'feita' then coalesce(feita_em, now()) else null end,
         autor_viu = coalesce(autor_id = auth.uid(), true)
   where id = p_id
   returning * into v;
  if not found then raise exception 'SUGESTAO_NAO_ENCONTRADA'; end if;
  return v;
end;
$$;
revoke all on function public.responder_sugestao(uuid, text, text) from public, anon;
grant execute on function public.responder_sugestao(uuid, text, text) to authenticated;

-- O autor abriu "Minhas sugestões": some o aviso de resposta nova
create or replace function public.marcar_sugestoes_vistas() returns void
language sql security definer set search_path = public as $$
  update public.sugestoes set autor_viu = true where autor_id = auth.uid() and not autor_viu;
$$;
revoke all on function public.marcar_sugestoes_vistas() from public, anon;
grant execute on function public.marcar_sugestoes_vistas() to authenticated;

-- Print da sugestão: <autor_id>/<arquivo>; o autor envia e vê o seu; o responsável vê todos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sugestoes', 'sugestoes', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update set public = false;
drop policy if exists sugestoes_print_envio on storage.objects;
create policy sugestoes_print_envio on storage.objects for insert to authenticated
  with check (bucket_id = 'sugestoes' and split_part(name, '/', 1) = auth.uid()::text);
drop policy if exists sugestoes_print_leitura on storage.objects;
create policy sugestoes_print_leitura on storage.objects for select to authenticated
  using (bucket_id = 'sugestoes' and (split_part(name, '/', 1) = auth.uid()::text or public.eh_responsavel_sugestoes()));
