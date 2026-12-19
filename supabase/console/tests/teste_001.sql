-- Testes do banco do Console (001). Banco local separado, com o mesmo simulador de autenticação.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
reset role;
create temp table r (n serial, teste text, ok boolean);
grant all on r to authenticated, anon; grant usage on sequence r_n_seq to authenticated, anon;
create or replace function pg_temp.como(e text) returns void language sql as $$
  select set_config('request.jwt.claims', case when e is null then '' else json_build_object('email', e)::text end, false); $$;
create or replace function pg_temp.tenta(sql text) returns boolean language plpgsql as $$
begin execute sql; return true; exception when others then return false; end $$;

insert into equipe (email, nome, papel) values ('vitor@gestorsv.teste', 'Vitor', 'comercial'), ('marcos@gestorsv.teste', 'Marcos', 'leitura');
insert into clientes (id, nome, slug, situacao) values ('c0000000-0000-0000-0000-000000000001', 'SIM Incorporadora', 'sim', 'negociacao');
insert into contratos (cliente_id, plano, valor_mensal, implantacao) values ('c0000000-0000-0000-0000-000000000001', 'comercial', 1867.50, 9900);

set role authenticated;
select pg_temp.como('samerbadaro@gmail.com');
insert into r(teste, ok) select 'Administrador vê clientes e contratos', (select count(*) = 1 from clientes) and (select count(*) = 1 from contratos);
update clientes set situacao = 'implantacao' where slug = 'sim';
insert into r(teste, ok) select 'Mudança fica no histórico com quem fez e o antes/depois',
  exists (select 1 from historico where acao = 'clientes:update' and quem = 'samerbadaro@gmail.com'
           and detalhes -> 'situacao' ->> 'antes' = 'negociacao' and detalhes -> 'situacao' ->> 'depois' = 'implantacao');

select pg_temp.como('vitor@gestorsv.teste');
insert into r(teste, ok) select 'Comercial vê clientes, mas não vê contratos (valores)', (select count(*) = 1 from clientes) and (select count(*) = 0 from contratos);
insert into r(teste, ok) select 'Comercial cadastra prospect e briefing',
  pg_temp.tenta($$insert into clientes (nome, slug) values ('Prospect Teste', 'prospect-teste')$$)
  and pg_temp.tenta($$insert into briefings (cliente_id, nome) values ('c0000000-0000-0000-0000-000000000001', 'Stud')$$);
insert into r(teste, ok) select 'Comercial não cria contrato nem mexe na equipe',
  not pg_temp.tenta($$insert into contratos (cliente_id, plano) values ('c0000000-0000-0000-0000-000000000001', 'completo')$$)
  and (select count(*) = 3 from equipe) and not pg_temp.tenta($$insert into equipe (email, nome, papel) values ('x@x.teste', 'X', 'admin')$$);

select pg_temp.como('marcos@gestorsv.teste');
insert into r(teste, ok) select 'Leitura vê clientes e contratos', (select count(*) = 2 from clientes) and (select count(*) = 1 from contratos);
update clientes set situacao = 'ativo' where slug = 'sim';
insert into r(teste, ok) select 'Leitura não altera nada', (select situacao = 'implantacao' from clientes where slug = 'sim')
  and not pg_temp.tenta($$insert into clientes (nome, slug) values ('Outro', 'outro')$$);

select pg_temp.como('estranho@qualquer.teste');
insert into r(teste, ok) select 'Quem não é da equipe não vê nada', (select count(*) = 0 from clientes) and (select count(*) = 0 from equipe) and papel_console() is null;
select pg_temp.como(null);
reset role;
set role anon;
insert into r(teste, ok) select 'Sem login: nenhum acesso', not pg_temp.tenta('select * from clientes');
reset role;
insert into r(teste, ok) select 'Primeiro administrador cadastrado', exists (select 1 from equipe where email = 'samerbadaro@gmail.com' and papel = 'admin');

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
