-- 135: um login, várias incorporadoras.
--
-- O mesmo e-mail (o mesmo corretor, a mesma imobiliária) pode ter acesso a quantas incorporadoras quiser.
-- A tabela "perfis" vira "vinculos": uma linha por pessoa em cada incorporadora, com o perfil, a imobiliária e
-- a situação daquela incorporadora. "perfis" continua existindo como visão do vínculo da incorporadora da vez,
-- e por isso o resto do sistema não muda.
--
-- Incorporadora da vez, para quem entrou: a do endereço (se a pessoa tem vínculo nela), senão a escolhida,
-- senão o vínculo mais antigo.

alter table public.perfis rename to vinculos;
update public.incorporadora_regras set tabela = 'vinculos' where tabela = 'perfis';

-- quem aponta para "perfis" passa a apontar para o login
alter table public.leads_corretores drop constraint if exists leads_corretores_user_id_fkey;
alter table public.leads_corretores add constraint leads_corretores_user_id_fkey foreign key (user_id) references auth.users (id) on delete cascade;
alter table public.leads drop constraint if exists leads_corretor_id_fkey;
alter table public.leads add constraint leads_corretor_id_fkey foreign key (corretor_id) references auth.users (id) on delete set null;
alter table public.imobiliarias drop constraint if exists imobiliarias_responsavel_id_fkey;
alter table public.imobiliarias add constraint imobiliarias_responsavel_id_fkey foreign key (responsavel_id) references auth.users (id) on delete set null;

-- um vínculo por pessoa em cada incorporadora
alter table public.vinculos drop constraint if exists perfis_pkey;
alter table public.vinculos add primary key (user_id, incorporadora_id);
create index if not exists vinculos_email_idx on public.vinculos (lower(email));

-- pedido de cadastro: um por pessoa em cada incorporadora
alter table public.solicitacoes_imobiliaria drop constraint if exists solicitacoes_imobiliaria_user_id_key;
create unique index if not exists solicitacoes_por_incorporadora on public.solicitacoes_imobiliaria (user_id, incorporadora_id);

-- incorporadora escolhida por quem tem mais de uma (vale fora dos endereços próprios)
create table if not exists public.incorporadora_escolhida (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  incorporadora_id uuid not null references public.incorporadoras (id) on delete cascade,
  escolhida_em     timestamptz not null default now()
);
alter table public.incorporadora_escolhida enable row level security;

create or replace function public.incorporadora_atual() returns uuid
language sql stable security definer set search_path = public as $$
  with h as (select nullif(current_setting('request.headers', true), '')::json ->> 'x-incorporadora' as slug)
  select coalesce(
    case when auth.uid() is not null then coalesce(
      (select v.incorporadora_id from public.vinculos v join public.incorporadoras i on i.id = v.incorporadora_id, h
        where v.user_id = auth.uid() and i.slug = h.slug and i.ativo),
      (select e.incorporadora_id from public.incorporadora_escolhida e
         join public.vinculos v on v.user_id = e.user_id and v.incorporadora_id = e.incorporadora_id
        where e.user_id = auth.uid()),
      (select v.incorporadora_id from public.vinculos v join public.incorporadoras i on i.id = v.incorporadora_id
        where v.user_id = auth.uid() and i.ativo order by v.criado_em limit 1)) end,
    (select i.id from public.incorporadoras i, h where i.slug = h.slug and i.ativo),
    public.incorporadora_padrao());
$$;

-- "perfis" = o vínculo da incorporadora da vez (lê e grava com as regras de "vinculos")
create or replace view public.perfis with (security_invoker = true) as
  select * from public.vinculos where incorporadora_id = public.incorporadora_atual()
  with local check option;
alter view public.perfis alter column incorporadora_id set default public.incorporadora_atual();
revoke all on public.perfis from public, anon, authenticated;
grant select on public.perfis to authenticated;
grant all on public.perfis to service_role;

-- dados da pessoa valem em todos os vínculos dela
create or replace function public.senha_trocada() returns void
language sql security definer set search_path = public as $$
  update public.vinculos set trocar_senha = false where user_id = auth.uid();
$$;

do $$
declare v text;
begin
  select pg_get_functiondef(p.oid) into v from pg_proc p where p.proname = 'completar_cadastro' and p.pronamespace = 'public'::regnamespace limit 1;
  if v not like '%public.vinculos%' then
    v := replace(v, 'update public.perfis
     set nome = v_nome, cpf = regexp_replace(p_cpf, ''\D'', '''', ''g''), creci = public.normalizar_creci(p_creci)
   where user_id = auth.uid() returning * into v;',
                    'update public.vinculos
     set nome = v_nome, cpf = regexp_replace(p_cpf, ''\D'', '''', ''g''), creci = public.normalizar_creci(p_creci)
   where user_id = auth.uid();
  select * into v from public.perfis where user_id = auth.uid();');
    execute v;
  end if;
end $$;

-- trocar de incorporadora (quem tem mais de uma)
create or replace function public.escolher_incorporadora(p_inc uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.vinculos v join public.incorporadoras i on i.id = v.incorporadora_id
                  where v.user_id = auth.uid() and v.incorporadora_id = p_inc and i.ativo) then
    raise exception 'SEM_ACESSO_A_INCORPORADORA' using errcode = '42501';
  end if;
  insert into public.incorporadora_escolhida (user_id, incorporadora_id) values (auth.uid(), p_inc)
  on conflict (user_id) do update set incorporadora_id = excluded.incorporadora_id, escolhida_em = now();
end $$;
revoke all on function public.escolher_incorporadora(uuid) from public, anon;
grant execute on function public.escolher_incorporadora(uuid) to authenticated;

-- o que a tela precisa: a incorporadora da vez, as outras da pessoa e se o endereço é de uma sem acesso
create or replace function public.minha_incorporadora() returns jsonb
language sql stable security definer set search_path = public as $$
  with h as (select nullif(current_setting('request.headers', true), '')::json ->> 'x-incorporadora' as slug)
  select jsonb_build_object('id', i.id, 'slug', i.slug, 'nome', i.nome,
           'modulos', to_jsonb(public.modulos_da_incorporadora(i.id)),
           'vinculos', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'slug', o.slug, 'nome', o.nome) order by o.nome)
                                   from public.vinculos v join public.incorporadoras o on o.id = v.incorporadora_id
                                  where v.user_id = auth.uid() and o.ativo), '[]'::jsonb),
           'endereco', (select jsonb_build_object('slug', o.slug, 'nome', o.nome) from public.incorporadoras o where o.slug = h.slug and o.ativo),
           'outro_endereco', h.slug is not null and h.slug <> i.slug
                             and exists (select 1 from public.incorporadoras o where o.slug = h.slug and o.ativo))
    from public.incorporadoras i, h where i.id = public.incorporadora_atual();
$$;
grant execute on function public.minha_incorporadora() to anon, authenticated;

-- trava de gravação: a pessoa pode atualizar os próprios dados (senha trocada, nome, CPF, CRECI) em todos os
-- vínculos dela, sem mudar perfil, imobiliária nem incorporadora
create or replace function public.guarda_incorporadora() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_kind text := tg_argv[0]; v_col text := tg_argv[1]; v_id text;
begin
  -- sem login (servidor, rotinas automáticas, páginas públicas) não passa por aqui
  if auth.uid() is null then return coalesce(new, old); end if;
  if tg_table_name = 'vinculos' and tg_op = 'UPDATE' then
    if (to_jsonb(old) ->> 'user_id') = auth.uid()::text
       and (to_jsonb(new) - array['nome', 'cpf', 'creci', 'trocar_senha', 'empreendimento_atual'])
         = (to_jsonb(old) - array['nome', 'cpf', 'creci', 'trocar_senha', 'empreendimento_atual']) then
      return new;
    end if;
  end if;
  -- linha que já existia: não pode ser de outra incorporadora
  if tg_op in ('UPDATE', 'DELETE') then
    v_id := to_jsonb(old) ->> v_col;
    if v_id is not null and not public.linha_da_minha(v_kind, v_id::uuid) and public.linha_existe(v_kind, v_id::uuid) then
      raise exception 'OUTRA_INCORPORADORA' using errcode = '42501';
    end if;
  end if;
  -- linha nova ou alterada: tem de ser da incorporadora de quem grava
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and (to_jsonb(new) ->> v_col) is distinct from (to_jsonb(old) ->> v_col)) then
    v_id := to_jsonb(new) ->> v_col;
    if v_id is not null and not public.linha_da_minha(v_kind, v_id::uuid) then
      raise exception 'OUTRA_INCORPORADORA' using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end $$;
revoke all on function public.guarda_incorporadora() from public, anon, authenticated;
