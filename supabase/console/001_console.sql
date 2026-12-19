-- Console Gestor SV — banco próprio (projeto "console", organização Gestor SV).
-- Só a equipe da empresa entra. Perfis: admin (tudo), comercial (clientes e briefings, sem financeiro), leitura (só vê).
-- O que muda o sistema dos clientes (criar incorporadora, plano, módulos, empreendimento) passa pelo servidor (Worker),
-- que confere o perfil aqui e usa a chave secreta do sistema.

create table if not exists public.equipe (
  email     text primary key check (email = lower(email)),
  nome      text not null,
  papel     text not null check (papel in ('admin', 'comercial', 'leitura')),
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);

create or replace function public.papel_console() returns text
language sql stable security definer set search_path = public as $$
  select papel from public.equipe where email = lower(coalesce(auth.jwt() ->> 'email', '')) and ativo;
$$;
create or replace function public.pode_editar() returns boolean
language sql stable security definer set search_path = public as $$ select public.papel_console() in ('admin', 'comercial'); $$;
create or replace function public.eh_admin_console() returns boolean
language sql stable security definer set search_path = public as $$ select public.papel_console() = 'admin'; $$;

create table if not exists public.clientes (
  id                      uuid primary key default gen_random_uuid(),
  nome                    text not null check (length(trim(nome)) >= 2),
  slug                    text unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  cnpj                    text,
  cidade                  text,
  uf                      text,
  contato_nome            text,
  contato_email           text,
  contato_telefone        text,
  situacao                text not null default 'prospect'
                          check (situacao in ('prospect', 'negociacao', 'implantacao', 'ativo', 'suspenso', 'encerrado')),
  responsavel             text,            -- e-mail de quem da equipe cuida
  origem                  text,
  observacoes             text,
  sistema_incorporadora_id uuid,           -- id da incorporadora no sistema, depois de ativada
  criado_em               timestamptz not null default now(),
  atualizado_em           timestamptz not null default now()
);

create table if not exists public.contratos (
  id                        uuid primary key default gen_random_uuid(),
  cliente_id                uuid not null references public.clientes (id) on delete cascade,
  empreendimento_nome       text,
  sistema_empreendimento_id uuid,
  plano                     text not null check (plano in ('essencial', 'comercial', 'completo', 'plataforma', 'posvenda')),
  valor_mensal              numeric(12,2) not null default 0 check (valor_mensal >= 0),
  implantacao               numeric(12,2) not null default 0 check (implantacao >= 0),
  desconto_pct              numeric(5,2) not null default 0 check (desconto_pct between 0 and 100),
  inicio                    date,
  vigencia_meses            int check (vigencia_meses between 1 and 120),
  situacao                  text not null default 'proposta' check (situacao in ('proposta', 'ativo', 'encerrado')),
  observacoes               text,
  criado_em                 timestamptz not null default now()
);
create index if not exists contratos_cliente_idx on public.contratos (cliente_id);

create table if not exists public.briefings (
  id                        uuid primary key default gen_random_uuid(),
  cliente_id                uuid not null references public.clientes (id) on delete cascade,
  nome                      text not null,
  dados                     jsonb not null default '{}',
  status                    text not null default 'rascunho' check (status in ('rascunho', 'criado')),
  sistema_empreendimento_id uuid,
  demanda                   text,           -- o que é sob medida (minuta, implantação, regra fora do padrão)
  demanda_status            text check (demanda_status in ('aberta', 'em_andamento', 'entregue')),
  criado_por                text default lower(auth.jwt() ->> 'email'),
  criado_em                 timestamptz not null default now(),
  atualizado_em             timestamptz not null default now()
);
create index if not exists briefings_cliente_idx on public.briefings (cliente_id);

create table if not exists public.historico (
  id         bigserial primary key,
  cliente_id uuid references public.clientes (id) on delete cascade,
  quem       text,
  acao       text not null,
  detalhes   jsonb,
  em         timestamptz not null default now()
);
create index if not exists historico_cliente_idx on public.historico (cliente_id, em desc);

-- histórico automático: quem mudou o quê
create or replace function public.registrar_historico() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cli uuid; v_det jsonb;
begin
  if tg_table_name = 'clientes' then v_cli := coalesce(new.id, old.id);
  else v_cli := coalesce(new.cliente_id, old.cliente_id); end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_object('antes', to_jsonb(old) -> k, 'depois', to_jsonb(new) -> k)) into v_det
      from jsonb_object_keys(to_jsonb(new)) k
     where k not in ('atualizado_em', 'dados') and (to_jsonb(old) -> k) is distinct from (to_jsonb(new) -> k);
    if v_det is null then return new; end if;
  end if;
  insert into public.historico (cliente_id, quem, acao, detalhes)
  values (case when tg_op = 'DELETE' and tg_table_name = 'clientes' then null else v_cli end,
          lower(auth.jwt() ->> 'email'), tg_table_name || ':' || lower(tg_op), coalesce(v_det, to_jsonb(coalesce(new, old))));
  if tg_op <> 'DELETE' and tg_table_name in ('clientes', 'briefings') then new.atualizado_em := now(); end if;
  return coalesce(new, old);
end $$;
do $$
declare t text;
begin
  foreach t in array array['clientes', 'contratos', 'briefings'] loop
    execute format('drop trigger if exists historico_antes on public.%I', t);
    execute format('drop trigger if exists historico on public.%I', t);
    execute format('create trigger historico before update on public.%I for each row execute function public.registrar_historico()', t);
    execute format('create trigger historico_antes after insert or delete on public.%I for each row execute function public.registrar_historico()', t);
  end loop;
end $$;

-- regras de acesso
alter table public.equipe enable row level security;
alter table public.clientes enable row level security;
alter table public.contratos enable row level security;
alter table public.briefings enable row level security;
alter table public.historico enable row level security;

drop policy if exists equipe_ler on public.equipe;
create policy equipe_ler on public.equipe for select using (public.papel_console() is not null);
drop policy if exists equipe_gravar on public.equipe;
create policy equipe_gravar on public.equipe for all using (public.eh_admin_console()) with check (public.eh_admin_console());

drop policy if exists clientes_ler on public.clientes;
create policy clientes_ler on public.clientes for select using (public.papel_console() is not null);
drop policy if exists clientes_gravar on public.clientes;
create policy clientes_gravar on public.clientes for insert with check (public.pode_editar());
drop policy if exists clientes_alterar on public.clientes;
create policy clientes_alterar on public.clientes for update using (public.pode_editar()) with check (public.pode_editar());
drop policy if exists clientes_excluir on public.clientes;
create policy clientes_excluir on public.clientes for delete using (public.eh_admin_console());

-- financeiro: o comercial não vê contratos (valores)
drop policy if exists contratos_ler on public.contratos;
create policy contratos_ler on public.contratos for select using (public.papel_console() in ('admin', 'leitura'));
drop policy if exists contratos_gravar on public.contratos;
create policy contratos_gravar on public.contratos for all using (public.eh_admin_console()) with check (public.eh_admin_console());

drop policy if exists briefings_ler on public.briefings;
create policy briefings_ler on public.briefings for select using (public.papel_console() is not null);
drop policy if exists briefings_gravar on public.briefings;
create policy briefings_gravar on public.briefings for insert with check (public.pode_editar());
drop policy if exists briefings_alterar on public.briefings;
create policy briefings_alterar on public.briefings for update using (public.pode_editar()) with check (public.pode_editar());
drop policy if exists briefings_excluir on public.briefings;
create policy briefings_excluir on public.briefings for delete using (public.eh_admin_console());

drop policy if exists historico_ler on public.historico;
create policy historico_ler on public.historico for select using (public.papel_console() is not null);

grant select, insert, update, delete on public.equipe, public.clientes, public.contratos, public.briefings to authenticated;
grant select on public.historico to authenticated;
revoke all on public.equipe, public.clientes, public.contratos, public.briefings, public.historico from anon;
revoke all on function public.registrar_historico() from public, anon, authenticated;
grant execute on function public.papel_console(), public.pode_editar(), public.eh_admin_console() to authenticated;
revoke all on function public.papel_console(), public.pode_editar(), public.eh_admin_console() from anon;

-- primeiro administrador
insert into public.equipe (email, nome, papel) values ('samerbadaro@gmail.com', 'Samer Badaró', 'admin') on conflict (email) do nothing;
