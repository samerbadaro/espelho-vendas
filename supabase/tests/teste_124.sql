-- Testes da 124 (índices pelo Ipeadata + gravação em lote pelo navegador). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000001e1', 'admin-124@teste'), ('00000000-0000-0000-0000-0000000001e2', 'vendas-124@teste') on conflict do nothing;
insert into public.perfis (user_id, email, nome, papel, imobiliaria_id) values
  ('00000000-0000-0000-0000-0000000001e1', 'admin-124@teste', 'Admin 124', 'admin', null),
  ('00000000-0000-0000-0000-0000000001e2', 'vendas-124@teste', 'Vendas 124', 'vendas', null) on conflict do nothing;
create temp table r (n serial, teste text, ok boolean);
grant all on r to authenticated; grant usage on sequence r_n_seq to authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

insert into r(teste, ok) select 'INCC, IGPs, IPCA, INPC, Selic e CDI vêm do Ipeadata; TR segue no Banco Central',
  (select count(*) from indices_fontes where fonte = 'ipeadata') = 8 and (select fonte from indices_fontes where codigo = 'tr') = 'bcb';
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000001e1');
select salvar_indices_lote('tr', '[{"mes": "2026-09-01", "variacao": 0.17}, {"mes": "2026-10-01", "variacao": 0.15}]') \g /dev/null
insert into r(teste, ok) select 'Administrador grava a TR em lote pelo navegador',
  (select count(*) from indices where codigo = 'tr') = 2 and (select ultimo_erro is null and ultimo_ok is not null from indices_fontes where codigo = 'tr');
select salvar_indices_lote('tr', '[]', 'falhou') \g /dev/null
insert into r(teste, ok) select 'Falha registrada sem apagar os dados', (select ultimo_erro = 'falhou' from indices_fontes where codigo = 'tr') and (select count(*) from indices where codigo = 'tr') = 2;
select pg_temp.como('00000000-0000-0000-0000-0000000001e2');
insert into r(teste, ok) select 'Sec. Vendas não grava índices', pg_temp.tenta('select salvar_indices_lote(''tr'', ''[]'')', 'SEM_PERMISSAO');
reset role;
select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
