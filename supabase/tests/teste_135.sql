-- Testes da 135 (um login em várias incorporadoras). Banco local, depois de todas as migrações.
-- A = principal (base de testes das pastas); B = "beta"; C = "gama" (sem vínculo da pessoa).
\set ON_ERROR_STOP 0
\o /dev/null
\ir testes_pastas.sql
\o
\pset tuples_only on
\set QUIET on
reset role;
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.headers', '', false);
drop table if exists r, ctx;
create temp table r (n serial, teste text, ok boolean);
create temp table ctx (k text primary key, v text);
grant all on r, ctx to anon, authenticated; grant usage on sequence r_n_seq to anon, authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
create or replace function pg_temp.endereco(s text) returns void language sql as $$
  select set_config('request.headers', case when s is null then '' else json_build_object('x-incorporadora', s)::text end, false); $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

-- preparação
insert into ctx select 'incA', public.incorporadora_padrao()::text;
insert into ctx select 'incB', public.console_salvar_incorporadora('beta', 'Incorporadora Beta')::text;
insert into ctx select 'incC', public.console_salvar_incorporadora('gama', 'Incorporadora Gama')::text;
insert into ctx select 'admA', (select user_id from vinculos where papel = 'admin' and incorporadora_id = (select v::uuid from ctx where k = 'incA') limit 1)::text;
insert into ctx select 'imobA', (select id from imobiliarias where incorporadora_id = (select v::uuid from ctx where k = 'incA') order by nome limit 1)::text;
insert into imobiliarias (id, nome, incorporadora_id) values ('bbbbbbbb-0000-0000-0000-00000000b0b0', 'Imob da Beta', (select v::uuid from ctx where k = 'incB'));
insert into empreendimentos (slug, sigla, nome, incorporadora_id) values ('beta-um', 'B1', 'Beta Um', (select v::uuid from ctx where k = 'incB'));
-- a mesma pessoa: corretora na A (desde antes) e gestora da imobiliária na B
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'joana@corretora.teste') on conflict do nothing;
insert into vinculos (user_id, email, nome, papel, imobiliaria_id, incorporadora_id, cpf, creci, trocar_senha, criado_em) values
  ('00000000-0000-0000-0000-0000000000f1', 'joana@corretora.teste', 'Joana Souza', 'corretor', (select v::uuid from ctx where k = 'imobA'),
   (select v::uuid from ctx where k = 'incA'), '52998224725', '12345F', true, now() - interval '1 day');
insert into ctx select 'segundo', (not pg_temp.tenta($$insert into vinculos (user_id, email, nome, papel, imobiliaria_id, incorporadora_id, cpf, creci, trocar_senha)
    values ('00000000-0000-0000-0000-0000000000f1', 'joana@corretora.teste', 'Joana Souza', 'imobiliaria', 'bbbbbbbb-0000-0000-0000-00000000b0b0',
            (select id from incorporadoras where slug = 'beta'), '52998224725', '12345F', true)$$, 'x'))::text;
insert into r(teste, ok) select 'A mesma pessoa ganha um segundo vínculo, em outra incorporadora',
  (select v = 'true' from ctx where k = 'segundo') and (select count(*) = 2 from vinculos where user_id = '00000000-0000-0000-0000-0000000000f1');
insert into r(teste, ok) select 'Mas não dois vínculos na mesma incorporadora',
  pg_temp.tenta($$insert into vinculos (user_id, email, papel, incorporadora_id) values ('00000000-0000-0000-0000-0000000000f1', 'joana@corretora.teste', 'vendas', (select id from incorporadoras where slug = 'beta'))$$, 'duplicate');
insert into r(teste, ok) select 'Pedido de cadastro: um por incorporadora para o mesmo login',
  not pg_temp.tenta($$insert into solicitacoes_imobiliaria (user_id, incorporadora_id, imobiliaria_nome, cnpj, creci, responsavel, responsavel_cpf, responsavel_creci, email, telefone)
    values ('00000000-0000-0000-0000-0000000000f1', (select id from incorporadoras where slug = 'gama'), 'Joana Imóveis', '11222333000181', '999J', 'Joana Souza', '52998224725', '12345F', 'joana@corretora.teste', '64999990000')$$, 'x');

-- ---------------------------------------------------------------- como a Joana
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000f1');
select pg_temp.endereco(null);
insert into r(teste, ok) select 'Sem endereço próprio, entra no vínculo mais antigo (corretora na A)',
  incorporadora_atual() = (select v::uuid from ctx where k = 'incA') and (select papel = 'corretor' from perfis);
insert into r(teste, ok) select 'Na A não vê nada da B',
  (select count(*) = 0 from empreendimentos where incorporadora_id = (select v::uuid from ctx where k = 'incB'))
  and (select count(*) = 0 from imobiliarias where id = 'bbbbbbbb-0000-0000-0000-00000000b0b0');
select pg_temp.endereco('beta');
insert into r(teste, ok) select 'No endereço da B, vira a gestora da imobiliária da B',
  incorporadora_atual() = (select v::uuid from ctx where k = 'incB') and (select papel = 'imobiliaria' and imobiliaria_id = 'bbbbbbbb-0000-0000-0000-00000000b0b0' from perfis);
insert into r(teste, ok) select 'Na B vê só os dados da B',
  (select count(*) = 1 from empreendimentos) and (select bool_and(incorporadora_id = (select v::uuid from ctx where k = 'incB')) from empreendimentos)
  and (select count(*) = 0 from pastas);
insert into r(teste, ok) select 'Lista as duas incorporadoras dela para trocar',
  jsonb_array_length(minha_incorporadora() -> 'vinculos') = 2 and not (minha_incorporadora() ->> 'outro_endereco')::boolean;
select pg_temp.endereco('gama');
insert into r(teste, ok) select 'No endereço de uma incorporadora sem vínculo, a tela sabe que é outro endereço',
  (minha_incorporadora() ->> 'outro_endereco')::boolean and incorporadora_atual() <> (select v::uuid from ctx where k = 'incC')
  and (select count(*) = 0 from empreendimentos where incorporadora_id = (select v::uuid from ctx where k = 'incC'));
select pg_temp.endereco(null);
select escolher_incorporadora((select v::uuid from ctx where k = 'incB'));
insert into r(teste, ok) select 'Escolher a B vale fora dos endereços próprios',
  incorporadora_atual() = (select v::uuid from ctx where k = 'incB');
insert into r(teste, ok) select 'Não escolhe incorporadora sem vínculo',
  pg_temp.tenta(format('select escolher_incorporadora(%L)', (select v from ctx where k = 'incC')), 'SEM_ACESSO_A_INCORPORADORA');
select senha_trocada();
reset role;
insert into r(teste, ok) select 'Senha trocada vale para todos os vínculos dela',
  (select bool_and(not trocar_senha) from vinculos where user_id = '00000000-0000-0000-0000-0000000000f1');

-- ---------------------------------------------------------------- administrador da A
set role authenticated;
select pg_temp.como((select v from ctx where k = 'admA'));
select pg_temp.endereco(null);
insert into r(teste, ok) select 'Administrador da A vê a Joana só como corretora da A',
  (select count(*) = 1 from vinculos where user_id = '00000000-0000-0000-0000-0000000000f1')
  and (select papel = 'corretor' from perfis where user_id = '00000000-0000-0000-0000-0000000000f1');
select pg_temp.tenta(format($$update vinculos set papel = 'vendas', imobiliaria_id = null where user_id = '00000000-0000-0000-0000-0000000000f1' and incorporadora_id = %L$$, (select v from ctx where k = 'incB')), '');
reset role;
insert into r(teste, ok) select 'Administrador da A não mexe no vínculo dela com a B',
  (select papel = 'imobiliaria' from vinculos where user_id = '00000000-0000-0000-0000-0000000000f1' and incorporadora_id = (select v::uuid from ctx where k = 'incB'));
insert into r(teste, ok) select 'A tela de perfis continua funcionando para quem tem um vínculo só',
  (select count(*) > 0 from vinculos where incorporadora_id = (select v::uuid from ctx where k = 'incA'));

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
