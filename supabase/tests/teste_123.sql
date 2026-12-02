-- Testes da 123 (Gestão do Empreendimento). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000001d1', 'admin-123@teste'), ('00000000-0000-0000-0000-0000000001d2', 'vendas-123@teste') on conflict do nothing;
insert into public.perfis (user_id, email, nome, papel, imobiliaria_id) values
  ('00000000-0000-0000-0000-0000000001d1', 'admin-123@teste', 'Admin 123', 'admin', null),
  ('00000000-0000-0000-0000-0000000001d2', 'vendas-123@teste', 'Vendas 123', 'vendas', null) on conflict do nothing;
create temp table r (n serial, teste text, ok boolean);
create temp table ctx (k text primary key, v text);
grant all on r, ctx to anon, authenticated; grant usage on sequence r_n_seq to anon, authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000001d1');
insert into gestao_projetos (nome, inicio, entrega, termino, empreendimento_id) values ('Projeto 123', '2026-01-01', '2028-12-01', '2029-12-01', empreendimento_padrao());
insert into ctx select 'p', id::text from gestao_projetos where nome = 'Projeto 123';
insert into gestao_fotografias (projeto_id, nome, base) values ((select v::uuid from ctx where k = 'p'), 'Base 0', true);
insert into ctx select 'b', id::text from gestao_fotografias where nome = 'Base 0' and projeto_id = (select v::uuid from ctx where k = 'p');
insert into gestao_valores (fotografia_id, classe, mes, valor) values ((select v::uuid from ctx where k = 'b'), 'terreno', '2026-01-01', 500000),
  ((select v::uuid from ctx where k = 'b'), 'construcao', '2026-06-01', 120000);
insert into r(teste, ok) select 'Administrador cria projeto, Base 0 e lançamentos', (select count(*) from gestao_valores where fotografia_id = (select v::uuid from ctx where k = 'b')) = 2;
insert into r(teste, ok) select 'Só uma Base 0 por projeto',
  pg_temp.tenta(format('insert into gestao_fotografias (projeto_id, nome, base) values (%L, ''Outra base'', true)', (select v from ctx where k = 'p')), 'gestao_fotografias_uma_base');
insert into r(teste, ok) select 'Acompanhamento exige data de corte',
  pg_temp.tenta(format('insert into gestao_fotografias (projeto_id, nome) values (%L, ''Sem corte'')', (select v from ctx where k = 'p')), 'check');

select gestao_fechar_fotografia((select v::uuid from ctx where k = 'b'), '{"terreno": {"2026-01-01": 500000}, "construcao": {"2026-06-01": 120000, "2027-01-01": 80000}}', '{"indicadores": {"resultado": -700000}}') \g /dev/null
insert into r(teste, ok) select 'Fechar trava a fotografia', (select status = 'fechada' and fechada_por = 'admin-123@teste' from gestao_fotografias where id = (select v::uuid from ctx where k = 'b'));
insert into r(teste, ok) select 'Fotografia fechada não muda nem perde valores',
  pg_temp.tenta(format('update gestao_fotografias set nome = ''x'' where id = %L', (select v from ctx where k = 'b')), 'FOTOGRAFIA_FECHADA')
  and pg_temp.tenta(format('update gestao_valores set valor = 1 where fotografia_id = %L', (select v from ctx where k = 'b')), 'FOTOGRAFIA_FECHADA')
  and pg_temp.tenta(format('delete from gestao_valores where fotografia_id = %L', (select v from ctx where k = 'b')), 'FOTOGRAFIA_FECHADA')
  and pg_temp.tenta(format('delete from gestao_fotografias where id = %L', (select v from ctx where k = 'b')), 'FOTOGRAFIA_FECHADA');
insert into r(teste, ok) select 'Não fecha duas vezes',
  pg_temp.tenta(format('select gestao_fechar_fotografia(%L, ''{}'', null)', (select v from ctx where k = 'b')), 'FOTOGRAFIA_FECHADA');

insert into ctx select 'f1', gestao_nova_fotografia((select v::uuid from ctx where k = 'p'), 'Acompanhamento jun/26', '2026-06-15')::text;
insert into r(teste, ok) select 'Nova fotografia parte do resultado da última fechada (inclui o projetado)',
  (select count(*) from gestao_valores where fotografia_id = (select v::uuid from ctx where k = 'f1')) = 3
  and (select data_corte from gestao_fotografias where id = (select v::uuid from ctx where k = 'f1')) = '2026-06-01'
  and (select origem_id::text from gestao_fotografias where id = (select v::uuid from ctx where k = 'f1')) = (select v from ctx where k = 'b');
update gestao_valores set valor = 130000 where fotografia_id = (select v::uuid from ctx where k = 'f1') and classe = 'construcao' and mes = '2026-06-01';
insert into r(teste, ok) select 'Fotografia aberta aceita o realizado', (select valor from gestao_valores where fotografia_id = (select v::uuid from ctx where k = 'f1') and classe = 'construcao' and mes = '2026-06-01') = 130000;
insert into r(teste, ok) select 'Classe inválida é recusada',
  pg_temp.tenta(format('insert into gestao_valores (fotografia_id, classe, mes, valor) values (%L, ''Terreno!'', ''2026-01-01'', 1)', (select v from ctx where k = 'f1')), 'check');

insert into ctx select 'e', gestao_estoque(empreendimento_padrao())::text;
insert into r(teste, ok) select 'Estoque traz disponíveis, Reserva Técnica e bloqueadas, com tabela e fluxo',
  (select v::jsonb from ctx where k = 'e') ? 'unidades' and (select v::jsonb from ctx where k = 'e') ? 'series'
  and not exists (select 1 from jsonb_array_elements((select v::jsonb from ctx where k = 'e') -> 'unidades') x where x ->> 'status' not in ('disponivel', 'reserva_tecnica', 'bloqueada'));

select pg_temp.como('00000000-0000-0000-0000-0000000001d2');
insert into r(teste, ok) select 'Secretaria de vendas não vê a gestão', (select count(*) from gestao_projetos) = 0 and (select count(*) from gestao_valores) = 0;
insert into r(teste, ok) select 'Secretaria de vendas não cria fotografia nem consulta estoque',
  pg_temp.tenta(format('select gestao_nova_fotografia(%L, ''x'', ''2026-07-01'')', (select v from ctx where k = 'p')), 'SEM_PERMISSAO')
  and pg_temp.tenta(format('select gestao_estoque(%L)', (select v from ctx where k = 'p')), 'SEM_PERMISSAO');
reset role;
set role anon;
insert into r(teste, ok) select 'Sem login não acessa', pg_temp.tenta('select * from gestao_projetos', 'permission denied');
reset role;

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
