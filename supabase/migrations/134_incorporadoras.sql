-- 134: camada "incorporadora" (multi-tenant) e módulos por contrato.
--
-- Um banco para várias incorporadoras. Cada empreendimento, usuário e imobiliária pertence a uma
-- incorporadora; ninguém lê nem grava dados de outra. O que cada empreendimento pode usar vem do
-- contrato, em três camadas: plano do empreendimento -> ajuste da incorporadora -> ajuste do
-- empreendimento. O Console (sistema à parte) muda contratos pelas funções console_* (só service_role).
--
-- Os dados que já existem ficam na incorporadora "principal".

-- ============================================================ catálogo
create table if not exists public.incorporadoras (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  nome             text not null check (length(trim(nome)) >= 2),
  ativo            boolean not null default true,
  plano_padrao     text not null default 'completo',
  plano_plataforma text not null default 'plataforma',
  criado_em        timestamptz not null default now()
);
alter table public.incorporadoras enable row level security;

create table if not exists public.planos (
  codigo text primary key,
  nome   text not null,
  nivel  text not null check (nivel in ('empreendimento', 'incorporadora')),
  ordem  int not null default 0
);
alter table public.planos enable row level security;

create table if not exists public.modulos (
  codigo        text primary key,
  nome          text not null,
  nivel         text not null check (nivel in ('empreendimento', 'incorporadora')),
  coluna_config text,              -- chave liga/desliga em config, quando existe
  ordem         int not null default 0
);
alter table public.modulos enable row level security;

create table if not exists public.plano_modulos (
  plano  text not null references public.planos (codigo) on delete cascade,
  modulo text not null references public.modulos (codigo) on delete cascade,
  primary key (plano, modulo)
);
alter table public.plano_modulos enable row level security;

insert into public.planos (codigo, nome, nivel, ordem) values
  ('essencial', 'Essencial', 'empreendimento', 1),
  ('comercial', 'Comercial', 'empreendimento', 2),
  ('completo', 'Completo', 'empreendimento', 3),
  ('plataforma', 'Plataforma da incorporadora', 'incorporadora', 10)
on conflict (codigo) do update set nome = excluded.nome, nivel = excluded.nivel, ordem = excluded.ordem;

insert into public.modulos (codigo, nome, nivel, coluna_config, ordem) values
  ('espelho', 'Espelho de vendas', 'empreendimento', null, 1),
  ('tv', 'Modo TV', 'empreendimento', 'modulo_tv', 2),
  ('tabela', 'Tabela de vendas', 'empreendimento', null, 3),
  ('pastas', 'Pastas de compradores', 'empreendimento', 'modulo_pastas', 4),
  ('escolha', 'Escolha de unidades', 'empreendimento', null, 5),
  ('portal', 'Portal do Corretor', 'empreendimento', 'modulo_portal', 6),
  ('espelho_parceiros', 'Espelho para imobiliárias e corretores', 'empreendimento', 'modulo_espelho_parceiros', 7),
  ('cadastro', 'Cadastro de imobiliárias pelo site', 'empreendimento', 'modulo_cadastro', 8),
  ('propostas', 'Propostas e contratos', 'empreendimento', 'modulo_propostas', 9),
  ('paineis', 'Painéis', 'empreendimento', null, 10),
  ('tabela_parceiros', 'Tabela de vendas para parceiros', 'empreendimento', 'modulo_tabela_parceiros', 11),
  ('leads', 'Leads das campanhas', 'empreendimento', 'modulo_leads', 12),
  ('funil', 'Funil de vendas', 'empreendimento', 'modulo_funil', 13),
  ('meeting', 'Meeting', 'empreendimento', 'modulo_meeting', 14),
  ('rodadas', 'Rodadas de negócios', 'empreendimento', 'modulo_rodadas', 15),
  ('treinamentos', 'Treinamentos', 'empreendimento', 'modulo_treinamentos', 16),
  ('cronograma', 'Cronograma de incorporação', 'incorporadora', null, 30),
  ('gestao', 'Gestão do empreendimento e índices', 'incorporadora', null, 31)
on conflict (codigo) do update set nome = excluded.nome, nivel = excluded.nivel, coluna_config = excluded.coluna_config, ordem = excluded.ordem;

insert into public.plano_modulos (plano, modulo)
select p, m from (values
  ('essencial', array['espelho', 'tv', 'tabela', 'pastas', 'escolha', 'portal', 'espelho_parceiros', 'cadastro']),
  ('comercial', array['espelho', 'tv', 'tabela', 'pastas', 'escolha', 'portal', 'espelho_parceiros', 'cadastro',
                      'propostas', 'paineis', 'tabela_parceiros']),
  ('completo',  array['espelho', 'tv', 'tabela', 'pastas', 'escolha', 'portal', 'espelho_parceiros', 'cadastro',
                      'propostas', 'paineis', 'tabela_parceiros', 'leads', 'funil', 'meeting', 'rodadas', 'treinamentos']),
  ('plataforma', array['cronograma', 'gestao'])) as x(p, ms), unnest(ms) as m
on conflict do nothing;

alter table public.incorporadoras drop constraint if exists incorporadoras_plano_padrao_fkey;
alter table public.incorporadoras add constraint incorporadoras_plano_padrao_fkey foreign key (plano_padrao) references public.planos (codigo);
alter table public.incorporadoras drop constraint if exists incorporadoras_plano_plataforma_fkey;
alter table public.incorporadoras add constraint incorporadoras_plano_plataforma_fkey foreign key (plano_plataforma) references public.planos (codigo);

insert into public.incorporadoras (slug, nome)
select 'principal', 'Incorporadora principal'
 where not exists (select 1 from public.incorporadoras);

-- ============================================================ quem é a incorporadora da vez
create or replace function public.incorporadora_padrao() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.incorporadoras order by criado_em, slug limit 1;
$$;

-- (a coluna perfis.incorporadora_id nasce logo abaixo)
set check_function_bodies = off;
-- logado: a do perfil (sempre). Sem login: a do endereço (cabeçalho x-incorporadora), senão a padrão.
create or replace function public.incorporadora_atual() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select p.incorporadora_id from public.perfis p where p.user_id = auth.uid()),
    (select i.id from public.incorporadoras i
      where i.slug = nullif(current_setting('request.headers', true), '')::json ->> 'x-incorporadora' and i.ativo),
    public.incorporadora_padrao());
$$;
reset check_function_bodies;

-- ============================================================ colunas incorporadora_id
do $$
declare t text;
begin
  -- obrigatória: tudo que é da incorporadora
  foreach t in array array['empreendimentos', 'perfis', 'imobiliarias', 'solicitacoes_imobiliaria', 'sugestoes',
                           'treinamentos', 'crono_projetos', 'gestao_projetos', 'manual_videos'] loop
    execute format('alter table public.%I add column if not exists incorporadora_id uuid references public.incorporadoras (id)', t);
    execute format('update public.%I set incorporadora_id = public.incorporadora_padrao() where incorporadora_id is null', t);
    execute format('alter table public.%I alter column incorporadora_id set default public.incorporadora_atual()', t);
    execute format('alter table public.%I alter column incorporadora_id set not null', t);
    execute format('create index if not exists %I on public.%I (incorporadora_id)', t || '_incorporadora_idx', t);
  end loop;
  -- opcional: vazio = modelo comum a todas (só leitura para as incorporadoras)
  foreach t in array array['crono_modelos', 'feriados'] loop
    execute format('alter table public.%I add column if not exists incorporadora_id uuid references public.incorporadoras (id)', t);
    execute format('alter table public.%I alter column incorporadora_id set default public.incorporadora_atual()', t);
  end loop;
end $$;

-- o que já existe nos modelos e feriados continua comum a todas
-- (a coluna nasceu vazia acima; o padrão só vale para o que for criado daqui em diante)

alter table public.empreendimentos add column if not exists plano text references public.planos (codigo);
update public.empreendimentos set plano = 'completo' where plano is null;

-- nomes únicos dentro de cada incorporadora (não mais no banco todo)
alter table public.empreendimentos drop constraint if exists empreendimentos_sigla_key;
create unique index if not exists empreendimentos_sigla_por_incorporadora on public.empreendimentos (incorporadora_id, sigla);
alter table public.imobiliarias drop constraint if exists imobiliarias_nome_key;
create unique index if not exists imobiliarias_nome_por_incorporadora on public.imobiliarias (incorporadora_id, nome);
drop index if exists public.imobiliarias_cnpj_unico;
create unique index if not exists imobiliarias_cnpj_por_incorporadora on public.imobiliarias (incorporadora_id, cnpj) where cnpj is not null;
alter table public.manual_videos drop constraint if exists manual_videos_pkey;
alter table public.manual_videos drop constraint if exists manual_videos_capitulo_key;
alter table public.manual_videos add primary key (incorporadora_id, capitulo);

-- empreendimento novo: plano padrão da incorporadora
create or replace function public.empreendimento_plano_padrao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.plano is null then
    select plano_padrao into new.plano from public.incorporadoras where id = new.incorporadora_id;
  end if;
  return new;
end $$;
drop trigger if exists empreendimento_plano_padrao on public.empreendimentos;
create trigger empreendimento_plano_padrao before insert on public.empreendimentos
  for each row execute function public.empreendimento_plano_padrao();

-- perfil: a incorporadora vem da imobiliária; e as duas precisam bater
create or replace function public.perfil_incorporadora() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_inc uuid;
begin
  if new.imobiliaria_id is not null then
    select incorporadora_id into v_inc from public.imobiliarias where id = new.imobiliaria_id;
    if tg_op = 'INSERT' and new.incorporadora_id is null then new.incorporadora_id := v_inc; end if;
    if v_inc is distinct from new.incorporadora_id then
      raise exception 'IMOBILIARIA_DE_OUTRA_INCORPORADORA' using errcode = '42501';
    end if;
  end if;
  if new.incorporadora_id is null then new.incorporadora_id := public.incorporadora_atual(); end if;
  if new.empreendimento_atual is not null and not exists (
       select 1 from public.empreendimentos e where e.id = new.empreendimento_atual and e.incorporadora_id = new.incorporadora_id) then
    new.empreendimento_atual := null;
  end if;
  return new;
end $$;
alter table public.perfis alter column incorporadora_id drop default;
drop trigger if exists perfil_incorporadora on public.perfis;
create trigger perfil_incorporadora before insert or update of imobiliaria_id, incorporadora_id, empreendimento_atual on public.perfis
  for each row execute function public.perfil_incorporadora();

-- ============================================================ testes de pertencimento
create or replace function public.emp_da_minha(p_emp uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.empreendimentos e where e.id = p_emp and e.incorporadora_id = public.incorporadora_atual());
$$;
create or replace function public.pasta_da_minha(p_pasta uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pastas p join public.empreendimentos e on e.id = p.empreendimento_id
                  where p.id = p_pasta and e.incorporadora_id = public.incorporadora_atual());
$$;
create or replace function public.proposta_da_minha(p_proposta uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.propostas p join public.empreendimentos e on e.id = p.empreendimento_id
                  where p.id = p_proposta and e.incorporadora_id = public.incorporadora_atual());
$$;
create or replace function public.contrato_da_minha(p_contrato uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.contratos c where c.id = p_contrato and public.pasta_da_minha(c.pasta_id));
$$;
create or replace function public.envelope_da_minha(p_envelope uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.envelopes v where v.id = p_envelope and public.pasta_da_minha(v.pasta_id));
$$;
create or replace function public.lead_da_minha(p_lead uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.leads l where l.id = p_lead and public.emp_da_minha(l.empreendimento_id));
$$;
create or replace function public.evento_da_minha(p_evento uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.recepcao_eventos v where v.id = p_evento and public.emp_da_minha(v.empreendimento_id));
$$;
create or replace function public.rodada_da_minha(p_rodada uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.rodadas r where r.id = p_rodada and public.emp_da_minha(r.empreendimento_id));
$$;
create or replace function public.treinamento_da_minha(p_treinamento uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.treinamentos t where t.id = p_treinamento and t.incorporadora_id = public.incorporadora_atual());
$$;
create or replace function public.tabela_preco_da_minha(p_tabela uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tabelas_preco t where t.id = p_tabela and public.emp_da_minha(t.empreendimento_id));
$$;
create or replace function public.crono_projeto_da_minha(p_projeto uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.crono_projetos c where c.id = p_projeto and c.incorporadora_id = public.incorporadora_atual());
$$;
create or replace function public.crono_modelo_visivel(p_modelo uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.crono_modelos m where m.id = p_modelo
                  and (m.incorporadora_id is null or m.incorporadora_id = public.incorporadora_atual()));
$$;
create or replace function public.crono_modelo_da_minha(p_modelo uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.crono_modelos m where m.id = p_modelo and m.incorporadora_id = public.incorporadora_atual());
$$;
create or replace function public.gestao_projeto_da_minha(p_projeto uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.gestao_projetos g where g.id = p_projeto and g.incorporadora_id = public.incorporadora_atual());
$$;
create or replace function public.fotografia_da_minha(p_foto uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.gestao_fotografias f where f.id = p_foto and public.gestao_projeto_da_minha(f.projeto_id));
$$;

-- regra de cada tabela: kind = como achar a incorporadora da linha, col = coluna usada
create table if not exists public.incorporadora_regras (
  tabela text primary key,
  kind   text not null,
  col    text not null,
  comum_leitura boolean not null default false  -- linhas sem dono (modelos comuns) podem ser lidas
);
alter table public.incorporadora_regras enable row level security;
truncate public.incorporadora_regras;
insert into public.incorporadora_regras (tabela, kind, col, comum_leitura) values
  ('empreendimentos', 'inc', 'incorporadora_id', false),
  ('perfis', 'inc', 'incorporadora_id', false),
  ('imobiliarias', 'inc', 'incorporadora_id', false),
  ('solicitacoes_imobiliaria', 'inc', 'incorporadora_id', false),
  ('sugestoes', 'inc', 'incorporadora_id', false),
  ('treinamentos', 'inc', 'incorporadora_id', false),
  ('crono_projetos', 'inc', 'incorporadora_id', false),
  ('gestao_projetos', 'inc', 'incorporadora_id', false),
  ('manual_videos', 'inc', 'incorporadora_id', false),
  ('crono_modelos', 'inc', 'incorporadora_id', true),
  ('feriados', 'inc', 'incorporadora_id', true),
  ('contratos', 'pasta', 'pasta_id', false),
  ('dados_contrato', 'pasta', 'pasta_id', false),
  ('envelopes', 'pasta', 'pasta_id', false),
  ('ia_leituras', 'pasta', 'pasta_id', false),
  ('documentos', 'pasta', 'pasta_id', false),
  ('historico_pastas', 'pasta', 'pasta_id', false),
  ('cobrancas_pix', 'pasta', 'pasta_id', false),
  ('pagamento_contrato', 'proposta', 'proposta_id', false),
  ('historico_propostas', 'proposta', 'proposta_id', false),
  ('contrato_versoes', 'contrato', 'contrato_id', false),
  ('envelope_assinantes', 'envelope', 'envelope_id', false),
  ('lead_eventos', 'lead', 'lead_id', false),
  ('lead_notificacoes', 'lead', 'lead_id', false),
  ('recepcao_participantes', 'evento', 'evento_id', false),
  ('meeting_sorteios', 'evento', 'evento_id', false),
  ('rodada_inscricoes', 'rodada', 'rodada_id', false),
  ('rodadas_imobiliarias', 'rodada', 'rodada_id', false),
  ('treinamento_horarios', 'treinamento', 'treinamento_id', false),
  ('treinamento_inscricoes', 'treinamento', 'treinamento_id', false),
  ('captacoes', 'tabela', 'tabela_id', false),
  ('captacoes_series', 'tabela', 'tabela_id', false),
  ('tabelas_preco_itens', 'tabela', 'tabela_id', false),
  ('crono_tarefas', 'crono', 'projeto_id', false),
  ('crono_eventos', 'crono', 'projeto_id', false),
  ('crono_modelo_tarefas', 'modelo', 'modelo_id', true),
  ('gestao_depara', 'gestao', 'projeto_id', false),
  ('gestao_fotografias', 'gestao', 'projeto_id', false),
  ('gestao_valores', 'foto', 'fotografia_id', false);
-- toda tabela com empreendimento_id também entra (kind emp)
insert into public.incorporadora_regras (tabela, kind, col)
select c.relname, 'emp', 'empreendimento_id'
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'empreendimento_id' and not a.attisdropped
 where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
on conflict (tabela) do nothing;

-- a linha pertence à incorporadora de quem pede?
create or replace function public.linha_da_minha(p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'inc' then p_id = public.incorporadora_atual()
    when 'emp' then public.emp_da_minha(p_id)
    when 'pasta' then public.pasta_da_minha(p_id)
    when 'proposta' then public.proposta_da_minha(p_id)
    when 'contrato' then public.contrato_da_minha(p_id)
    when 'envelope' then public.envelope_da_minha(p_id)
    when 'lead' then public.lead_da_minha(p_id)
    when 'evento' then public.evento_da_minha(p_id)
    when 'rodada' then public.rodada_da_minha(p_id)
    when 'treinamento' then public.treinamento_da_minha(p_id)
    when 'tabela' then public.tabela_preco_da_minha(p_id)
    when 'crono' then public.crono_projeto_da_minha(p_id)
    when 'modelo' then public.crono_modelo_da_minha(p_id)
    when 'gestao' then public.gestao_projeto_da_minha(p_id)
    when 'foto' then public.fotografia_da_minha(p_id)
    else false end;
$$;

-- ============================================================ políticas restritivas (somam-se às que existem)
do $$
declare r record; v_ler text; v_gravar text;
begin
  for r in select * from public.incorporadora_regras where to_regclass('public.' || tabela) is not null loop
    if r.kind = 'inc' then
      v_gravar := format('%I = public.incorporadora_atual()', r.col);
    elsif r.kind = 'emp' then
      v_gravar := format('%I is null or public.emp_da_minha(%I)', r.col, r.col);
    else
      v_gravar := format('public.linha_da_minha(%L, %I)', r.kind, r.col);
    end if;
    v_ler := v_gravar;
    if r.comum_leitura then
      v_ler := case r.kind when 'inc' then format('%I is null or %s', r.col, v_gravar)
                           else format('public.crono_modelo_visivel(%I)', r.col) end;
    end if;
    execute format('drop policy if exists %I on public.%I', r.tabela || '_da_incorporadora_ler', r.tabela);
    execute format('drop policy if exists %I on public.%I', r.tabela || '_da_incorporadora_incluir', r.tabela);
    execute format('drop policy if exists %I on public.%I', r.tabela || '_da_incorporadora_alterar', r.tabela);
    execute format('drop policy if exists %I on public.%I', r.tabela || '_da_incorporadora_excluir', r.tabela);
    execute format('create policy %I on public.%I as restrictive for select using (%s)', r.tabela || '_da_incorporadora_ler', r.tabela, v_ler);
    execute format('create policy %I on public.%I as restrictive for insert with check (%s)', r.tabela || '_da_incorporadora_incluir', r.tabela, v_gravar);
    execute format('create policy %I on public.%I as restrictive for update using (%s) with check (%s)', r.tabela || '_da_incorporadora_alterar', r.tabela, v_gravar, v_gravar);
    execute format('create policy %I on public.%I as restrictive for delete using (%s)', r.tabela || '_da_incorporadora_excluir', r.tabela, v_gravar);
  end loop;
end $$;

-- ============================================================ trava de gravação (vale também dentro das funções do sistema)
-- a linha de referência ainda existe? (numa exclusão em cascata o pai some antes dos filhos)
create or replace function public.linha_existe(p_kind text, p_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_tab text := case p_kind
    when 'inc' then 'incorporadoras' when 'emp' then 'empreendimentos' when 'pasta' then 'pastas'
    when 'proposta' then 'propostas' when 'contrato' then 'contratos' when 'envelope' then 'envelopes'
    when 'lead' then 'leads' when 'evento' then 'recepcao_eventos' when 'rodada' then 'rodadas'
    when 'treinamento' then 'treinamentos' when 'tabela' then 'tabelas_preco' when 'crono' then 'crono_projetos'
    when 'modelo' then 'crono_modelos' when 'gestao' then 'gestao_projetos' when 'foto' then 'gestao_fotografias' end;
  v boolean;
begin
  if v_tab is null then return true; end if;
  execute format('select exists (select 1 from public.%I where id = $1)', v_tab) into v using p_id;
  return v;
end $$;

create or replace function public.guarda_incorporadora() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_kind text := tg_argv[0]; v_col text := tg_argv[1]; v_id text;
begin
  -- sem login (servidor, rotinas automáticas, páginas públicas) não passa por aqui
  if auth.uid() is null then return coalesce(new, old); end if;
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

do $$
declare r record;
begin
  for r in select * from public.incorporadora_regras where to_regclass('public.' || tabela) is not null loop
    execute format('drop trigger if exists guarda_incorporadora on public.%I', r.tabela);
    execute format('create trigger guarda_incorporadora before insert or update or delete on public.%I for each row execute function public.guarda_incorporadora(%L, %L)',
                   r.tabela, r.kind, r.col);
  end loop;
end $$;

-- ============================================================ empreendimento da vez, dentro da incorporadora
create or replace function public.empreendimento_padrao() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.empreendimentos where incorporadora_id = public.incorporadora_atual() order by ordem, criado_em limit 1;
$$;

create or replace function public.pode_usar_empreendimento(p_emp uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.empreendimentos e where e.id = p_emp
                  and e.incorporadora_id = public.incorporadora_atual()
                  and (public.eh_equipe() or (e.ativo and public.acesso_empreendimento(e.id))));
$$;

create or replace function public.empreendimento_atual() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select e.id from public.empreendimentos e
      where e.slug = nullif(current_setting('request.headers', true), '')::json ->> 'x-empreendimento'
        and e.incorporadora_id = public.incorporadora_atual()
        and (auth.uid() is null and e.ativo or public.pode_usar_empreendimento(e.id))),
    (select p.empreendimento_atual from public.perfis p
      where p.user_id = auth.uid() and p.empreendimento_atual is not null and public.pode_usar_empreendimento(p.empreendimento_atual)),
    (select e.id from public.empreendimentos e
      where e.ativo and e.incorporadora_id = public.incorporadora_atual()
        and (auth.uid() is null or public.pode_usar_empreendimento(e.id))
      order by e.ordem, e.criado_em limit 1),
    public.empreendimento_padrao());
$$;

-- pasta e lead: além do perfil, a incorporadora
create or replace function public.pode_ver_pasta(p_pasta uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pastas p where p.id = p_pasta
                  and public.pasta_da_minha(p.id) and public.acesso_pasta(p.imobiliaria_id, p.criado_por_id));
$$;
create or replace function public.pode_ver_lead(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.leads l where l.id = p_id and public.emp_da_minha(l.empreendimento_id) and (
    public.eh_equipe() or l.corretor_id = auth.uid()
    or (public.eh_gestor() and l.imobiliaria_id = public.minha_imobiliaria())));
$$;

-- leituras que recebiam o empreendimento sem conferir
create or replace function public.comercial_de(p_emp uuid) returns public.comercial
language sql stable security definer set search_path = public as $$
  select * from public.comercial where empreendimento_id = p_emp and public.emp_da_minha(p_emp);
$$;
create or replace function public.fila_de(p_emp uuid) returns public.fila_config
language sql stable security definer set search_path = public as $$
  select * from public.fila_config where empreendimento_id = p_emp and public.emp_da_minha(p_emp);
$$;

do $$
declare v text;
begin
  -- gestão do estoque e leitura de documentos: recusar empreendimento ou pasta de outra incorporadora
  select pg_get_functiondef('public.gestao_estoque(uuid)'::regprocedure) into v;
  if v not like '%emp_da_minha%' then
    v := replace(v, 'if not public.eh_admin() then raise exception ''SEM_PERMISSAO''',
                    'if not public.eh_admin() or not public.emp_da_minha(p_emp) then raise exception ''SEM_PERMISSAO''');
    execute v;
  end if;
  select pg_get_functiondef('public.documentos_para_leitura(uuid)'::regprocedure) into v;
  if v not like '%pasta_da_minha%' then
    v := replace(v, 'if not public.eh_equipe() then raise exception ''SEM_PERMISSAO''',
                    'if not public.eh_equipe() or not public.pasta_da_minha(p_pasta) then raise exception ''SEM_PERMISSAO''');
    execute v;
  end if;
  -- vídeo do manual: um por capítulo em cada incorporadora
  select pg_get_functiondef('public.salvar_video_manual(text, text, text)'::regprocedure) into v;
  if v not like '%incorporadora_id%' then
    v := replace(v, 'delete from public.manual_videos where capitulo = p_capitulo;',
                    'delete from public.manual_videos where capitulo = p_capitulo and incorporadora_id = public.incorporadora_atual();');
    v := replace(v, 'on conflict (capitulo) do update', 'on conflict (incorporadora_id, capitulo) do update');
    execute v;
  end if;
  -- empreendimento novo: copia a configuração de um empreendimento da mesma incorporadora;
  -- se for o primeiro dela, nasce com a configuração padrão
  select pg_get_functiondef(p.oid) into v from pg_proc p
   where p.proname = 'salvar_empreendimento' and p.pronamespace = 'public'::regnamespace limit 1;
  if v not like '%config padrão da incorporadora%' then
    v := replace(v, 'insert into public.fila_config (empreendimento_id) values (v.id) on conflict do nothing;',
                    'insert into public.fila_config (empreendimento_id) values (v.id) on conflict do nothing;
    -- config padrão da incorporadora (primeiro empreendimento dela)
    if not exists (select 1 from public.config where empreendimento_id = v.id) then
      insert into public.config (empreendimento_id, nome_empreendimento) values (v.id, v.nome);
    end if;
    if not exists (select 1 from public.comercial where empreendimento_id = v.id) then
      insert into public.comercial (empreendimento_id) values (v.id);
    end if;');
    execute v;
  end if;
end $$;

-- ============================================================ módulos por contrato
create table if not exists public.modulos_ajustes (
  id                uuid primary key default gen_random_uuid(),
  incorporadora_id  uuid not null references public.incorporadoras (id) on delete cascade,
  empreendimento_id uuid references public.empreendimentos (id) on delete cascade,
  modulo            text not null references public.modulos (codigo),
  ligado            boolean not null,
  atualizado_em     timestamptz not null default now(),
  unique nulls not distinct (incorporadora_id, empreendimento_id, modulo)
);
alter table public.modulos_ajustes enable row level security;

alter table public.config add column if not exists modulos_contratados text[];

-- módulos de um empreendimento: ajuste do empreendimento > ajuste da incorporadora > plano
create or replace function public.modulos_do_empreendimento(p_emp uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(m.codigo order by m.ordem), '{}')
    from public.modulos m, public.empreendimentos e
   where e.id = p_emp and m.nivel = 'empreendimento'
     and coalesce(
       (select a.ligado from public.modulos_ajustes a where a.empreendimento_id = e.id and a.modulo = m.codigo),
       (select a.ligado from public.modulos_ajustes a where a.incorporadora_id = e.incorporadora_id and a.empreendimento_id is null and a.modulo = m.codigo),
       exists (select 1 from public.plano_modulos pm where pm.plano = e.plano and pm.modulo = m.codigo));
$$;

create or replace function public.modulos_da_incorporadora(p_inc uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(m.codigo order by m.ordem), '{}')
    from public.modulos m, public.incorporadoras i
   where i.id = p_inc and m.nivel = 'incorporadora'
     and coalesce(
       (select a.ligado from public.modulos_ajustes a where a.incorporadora_id = i.id and a.empreendimento_id is null and a.modulo = m.codigo),
       exists (select 1 from public.plano_modulos pm where pm.plano = i.plano_plataforma and pm.modulo = m.codigo));
$$;

-- grava o contrato na config do empreendimento e acerta as chaves liga/desliga
create or replace function public.sincronizar_modulos(p_emp uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_novo text[] := public.modulos_do_empreendimento(p_emp); v_antes text[]; m record; v_set text := '';
begin
  select modulos_contratados into v_antes from public.config where empreendimento_id = p_emp;
  for m in select codigo, coluna_config from public.modulos where coluna_config is not null and nivel = 'empreendimento' loop
    if not (m.codigo = any (v_novo)) then
      v_set := v_set || format(', %I = false', m.coluna_config);
    elsif v_antes is not null and not (m.codigo = any (v_antes)) then
      v_set := v_set || format(', %I = true', m.coluna_config);   -- acabou de ser contratado: liga
    end if;
  end loop;
  perform set_config('app.sincronizando_modulos', 'sim', true);
  execute format('update public.config set modulos_contratados = $1%s where empreendimento_id = $2', v_set) using v_novo, p_emp;
  perform set_config('app.sincronizando_modulos', '', true);
end $$;

-- a incorporadora pode desligar o que contratou, mas não ligar o que não contratou
create or replace function public.config_respeita_contrato() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record; v_j jsonb := '{}';
begin
  if coalesce(current_setting('app.sincronizando_modulos', true), '') <> 'sim' then
    if tg_op = 'UPDATE' then new.modulos_contratados := old.modulos_contratados;
    else new.modulos_contratados := public.modulos_do_empreendimento(new.empreendimento_id); end if;
  end if;
  if new.modulos_contratados is null then return new; end if;
  for m in select codigo, coluna_config from public.modulos where coluna_config is not null and nivel = 'empreendimento' loop
    if not (m.codigo = any (new.modulos_contratados)) then v_j := v_j || jsonb_build_object(m.coluna_config, false); end if;
  end loop;
  if v_j <> '{}' then new := jsonb_populate_record(new, v_j); end if;
  return new;
end $$;
drop trigger if exists config_respeita_contrato on public.config;
create trigger config_respeita_contrato before insert or update on public.config
  for each row execute function public.config_respeita_contrato();

create or replace function public.modulos_mudaram() returns trigger
language plpgsql security definer set search_path = public as $$
declare e record; v_inc uuid; v_emp uuid;
begin
  if tg_table_name = 'empreendimentos' then
    perform public.sincronizar_modulos(new.id);
    return new;
  end if;
  v_inc := coalesce(new.incorporadora_id, old.incorporadora_id);
  v_emp := case when tg_op = 'DELETE' then old.empreendimento_id else new.empreendimento_id end;
  for e in select id from public.empreendimentos where incorporadora_id = v_inc and (v_emp is null or id = v_emp) loop
    perform public.sincronizar_modulos(e.id);
  end loop;
  return coalesce(new, old);
end $$;
drop trigger if exists modulos_mudaram on public.modulos_ajustes;
create trigger modulos_mudaram after insert or update or delete on public.modulos_ajustes
  for each row execute function public.modulos_mudaram();
drop trigger if exists plano_mudou on public.empreendimentos;
create trigger plano_mudou after update of plano on public.empreendimentos
  for each row when (old.plano is distinct from new.plano) execute function public.modulos_mudaram();

-- situação de hoje: tudo que existe é Completo; grava o contrato sem mexer nas chaves
select public.sincronizar_modulos(id) from public.empreendimentos;

-- ============================================================ leitura das tabelas novas
drop policy if exists incorporadoras_leitura on public.incorporadoras;
create policy incorporadoras_leitura on public.incorporadoras for select using (id = public.incorporadora_atual());
drop policy if exists planos_leitura on public.planos;
create policy planos_leitura on public.planos for select using (auth.uid() is not null);
drop policy if exists modulos_leitura on public.modulos;
create policy modulos_leitura on public.modulos for select using (auth.uid() is not null);
drop policy if exists plano_modulos_leitura on public.plano_modulos;
create policy plano_modulos_leitura on public.plano_modulos for select using (auth.uid() is not null);
drop policy if exists modulos_ajustes_leitura on public.modulos_ajustes;
create policy modulos_ajustes_leitura on public.modulos_ajustes for select using (public.eh_admin() and incorporadora_id = public.incorporadora_atual());

-- o que a tela precisa saber da incorporadora de quem entrou
create or replace function public.minha_incorporadora() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'slug', i.slug, 'nome', i.nome,
           'modulos', to_jsonb(public.modulos_da_incorporadora(i.id)),
           'outro_endereco', coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-incorporadora', i.slug) <> i.slug
                             and exists (select 1 from public.incorporadoras o
                                          where o.slug = nullif(current_setting('request.headers', true), '')::json ->> 'x-incorporadora'))
    from public.incorporadoras i where i.id = public.incorporadora_atual();
$$;
grant execute on function public.minha_incorporadora() to anon, authenticated;

-- ============================================================ funções do Console (só o servidor)
create or replace function public.console_salvar_incorporadora(p_slug text, p_nome text, p_plano_padrao text default 'completo',
                                                               p_plano_plataforma text default 'plataforma', p_ativo boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  insert into public.incorporadoras (slug, nome, plano_padrao, plano_plataforma, ativo)
  values (lower(trim(p_slug)), trim(p_nome), p_plano_padrao, p_plano_plataforma, p_ativo)
  on conflict (slug) do update set nome = excluded.nome, plano_padrao = excluded.plano_padrao,
                                   plano_plataforma = excluded.plano_plataforma, ativo = excluded.ativo
  returning id into v;
  return v;
end $$;

create or replace function public.console_definir_plano(p_emp uuid, p_plano text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.planos where codigo = p_plano and nivel = 'empreendimento') then raise exception 'PLANO_INVALIDO'; end if;
  update public.empreendimentos set plano = p_plano where id = p_emp;
  if not found then raise exception 'EMPREENDIMENTO_NAO_ENCONTRADO'; end if;
end $$;

-- p_ligado nulo = tira o ajuste (volta a valer o plano)
create or replace function public.console_ajustar_modulo(p_inc uuid, p_emp uuid, p_modulo text, p_ligado boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_emp is not null and not exists (select 1 from public.empreendimentos where id = p_emp and incorporadora_id = p_inc) then
    raise exception 'EMPREENDIMENTO_DE_OUTRA_INCORPORADORA';
  end if;
  if p_ligado is null then
    delete from public.modulos_ajustes where incorporadora_id = p_inc and empreendimento_id is not distinct from p_emp and modulo = p_modulo;
  else
    insert into public.modulos_ajustes (incorporadora_id, empreendimento_id, modulo, ligado)
    values (p_inc, p_emp, p_modulo, p_ligado)
    on conflict (incorporadora_id, empreendimento_id, modulo) do update set ligado = excluded.ligado, atualizado_em = now();
  end if;
end $$;

-- ============================================================ funções internas fechadas
do $$
declare f text;
begin
  foreach f in array array[
    'public.incorporadora_padrao()', 'public.empreendimento_plano_padrao()', 'public.perfil_incorporadora()',
    'public.guarda_incorporadora()', 'public.linha_existe(text, uuid)', 'public.sincronizar_modulos(uuid)', 'public.config_respeita_contrato()',
    'public.modulos_mudaram()', 'public.modulos_do_empreendimento(uuid)', 'public.modulos_da_incorporadora(uuid)',
    'public.console_salvar_incorporadora(text, text, text, text, boolean)', 'public.console_definir_plano(uuid, text)',
    'public.console_ajustar_modulo(uuid, uuid, text, boolean)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.console_salvar_incorporadora(text, text, text, text, boolean)', 'public.console_definir_plano(uuid, text)',
    'public.console_ajustar_modulo(uuid, uuid, text, boolean)', 'public.modulos_do_empreendimento(uuid)',
    'public.modulos_da_incorporadora(uuid)'] loop
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- usadas dentro das políticas: precisam ficar abertas a quem consulta
grant execute on function public.incorporadora_atual(), public.emp_da_minha(uuid), public.pasta_da_minha(uuid),
  public.proposta_da_minha(uuid), public.contrato_da_minha(uuid), public.envelope_da_minha(uuid), public.lead_da_minha(uuid),
  public.evento_da_minha(uuid), public.rodada_da_minha(uuid), public.treinamento_da_minha(uuid), public.tabela_preco_da_minha(uuid),
  public.crono_projeto_da_minha(uuid), public.crono_modelo_visivel(uuid), public.crono_modelo_da_minha(uuid),
  public.gestao_projeto_da_minha(uuid), public.fotografia_da_minha(uuid), public.linha_da_minha(text, uuid) to anon, authenticated;
