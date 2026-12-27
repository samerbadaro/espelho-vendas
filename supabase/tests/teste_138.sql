-- Testes da 138 (simulador vazio em empreendimento novo). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
begin;
reset role;
select set_config('request.jwt.claim.sub', '', false);
create temp table r (n serial, teste text, ok boolean);
create temp table antes as select id, simulador from config;
select console_salvar_incorporadora('sim-138', 'SIM 138', 'comercial');
select console_criar_empreendimento((select id from incorporadoras where slug = 'sim-138'),
  '{"nome": "Novo 138", "slug": "novo-138", "sigla": "N138", "tipo": "vertical", "predio": {"primeiro": 1, "ultimo": 1, "por_andar": 1}}');
insert into r(teste, ok) select 'Empreendimento novo nasce sem cenários nem preços no simulador',
  (select simulador = '{"cenarios": []}'::jsonb from config where empreendimento_id = (select id from empreendimentos where slug = 'novo-138'));
insert into r(teste, ok) select 'Simulador dos empreendimentos existentes não muda',
  not exists (select 1 from antes a join config c using (id) where a.simulador is distinct from c.simulador);
select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
rollback;
