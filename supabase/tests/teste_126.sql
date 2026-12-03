-- Testes da 126 (cronograma independente da Gestão). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000261', 'admin-126@teste'), ('00000000-0000-0000-0000-000000000262', 'vendas-126@teste') on conflict do nothing;
insert into public.perfis (user_id, email, nome, papel, imobiliaria_id) values
  ('00000000-0000-0000-0000-000000000261', 'admin-126@teste', 'Admin 126', 'admin', null),
  ('00000000-0000-0000-0000-000000000262', 'vendas-126@teste', 'Vendas 126', 'vendas', null) on conflict do nothing;
create temp table r (n serial, teste text, ok boolean);
grant all on r to anon, authenticated; grant usage on sequence r_n_seq to anon, authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

insert into r(teste, ok) select 'Tarefas e histórico apontam para crono_projetos',
  (select count(*) from pg_constraint where contype = 'f' and confrelid = 'public.crono_projetos'::regclass and conrelid in ('public.crono_tarefas'::regclass, 'public.crono_eventos'::regclass)) = 2;
insert into r(teste, ok) select 'Gestão do empreendimento não tem mais colunas do cronograma',
  not exists (select 1 from information_schema.columns where table_name = 'gestao_projetos' and column_name like 'crono%');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-000000000261');
insert into crono_projetos (nome, cidade) values ('Cronograma 126', 'Jataí');
insert into r(teste, ok) select 'Administrador cria cronograma sem projeto da Gestão', exists (select 1 from crono_projetos where nome = 'Cronograma 126' and gestao_projeto_id is null);
insert into r(teste, ok) select 'Cronograma de projeto inexistente é recusado',
  pg_temp.tenta('select crono_criar(gen_random_uuid(), (select id from crono_modelos limit 1), ''2027-01-04'')', 'PROJETO_INEXISTENTE');
select pg_temp.como('00000000-0000-0000-0000-000000000262');
insert into r(teste, ok) select 'Sec. Vendas não vê os cronogramas', (select count(*) from crono_projetos) = 0;
reset role;
select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
