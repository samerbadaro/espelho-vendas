-- Testes da 122 (índices de mercado). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000001c1', 'admin-122@teste'), ('00000000-0000-0000-0000-0000000001c2', 'corretor-122@teste') on conflict do nothing;
insert into public.imobiliarias (id, nome) values ('cdcdcdcd-1220-0000-0000-000000000001', 'Imob 122') on conflict do nothing;
insert into public.perfis (user_id, email, nome, papel, imobiliaria_id) values
  ('00000000-0000-0000-0000-0000000001c1', 'admin-122@teste', 'Admin 122', 'admin', null),
  ('00000000-0000-0000-0000-0000000001c2', 'corretor-122@teste', 'Corretor 122', 'corretor', 'cdcdcdcd-1220-0000-0000-000000000001') on conflict do nothing;
create temp table r (n serial, teste text, ok boolean);
grant all on r to anon, authenticated; grant usage on sequence r_n_seq to anon, authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

insert into r(teste, ok) select 'Fontes cadastradas: INCC-DI, INCC-M, CUB-GO, IPCA, IGP-M, IGP-DI, INPC, Selic, CDI e TR (as séries mudam na 124)',
  (select count(*) from indices_fontes where codigo in ('incc_di', 'incc_m', 'cub_go', 'ipca', 'igpm', 'igpdi', 'inpc', 'selic', 'cdi', 'tr')) = 10;

set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000001c1');
select salvar_indice_manual('cub_go', '2026-10-15', null, 2857.85) \g /dev/null
insert into r(teste, ok) select 'Administrador lança o CUB do mês (o dia vira 1º do mês)',
  exists (select 1 from indices where codigo = 'cub_go' and mes = '2026-10-01' and valor = 2857.85 and manual);
insert into r(teste, ok) select 'Administrador lê os índices', (select count(*) from indices) >= 1;
insert into r(teste, ok) select 'Administrador não grava direto na tabela (só pelo servidor)',
  pg_temp.tenta('insert into indices (codigo, mes, variacao) values (''ipca'', ''2026-01-01'', 0.5)', 'permission denied')
  or pg_temp.tenta('insert into indices (codigo, mes, variacao) values (''ipca'', ''2026-01-01'', 0.5)', 'row-level security');

select pg_temp.como('00000000-0000-0000-0000-0000000001c2');
insert into r(teste, ok) select 'Corretor não vê os índices', (select count(*) from indices) = 0 and (select count(*) from indices_fontes) = 0;
insert into r(teste, ok) select 'Corretor não lança índice', pg_temp.tenta('select salvar_indice_manual(''cub_go'', ''2026-11-01'', null, 1)', 'SEM_PERMISSAO');
reset role;
set role anon;
insert into r(teste, ok) select 'Sem login não lê os índices', pg_temp.tenta('select * from indices', 'permission denied');
reset role;

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
