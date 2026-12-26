-- Testes da 137 (estrutura do prédio). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\o /dev/null
\ir testes_pastas.sql
\o
\pset tuples_only on
\set QUIET on
reset role;
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.headers', '', false);
drop table if exists r;
create temp table r (n serial, teste text, ok boolean);
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

select console_salvar_incorporadora('sim', 'SIM Incorporadora', 'comercial');
select console_criar_empreendimento((select id from incorporadoras where slug = 'sim'),
  '{"nome": "Stud", "slug": "stud", "sigla": "ST", "tipo": "vertical",
    "estrutura": {"subsolos": 0, "terreo": true, "mezaninos": 2, "lazer": [{"nome": "Rooftop", "posicao": "topo"}], "lazer_parcial": [{"andar": 5, "unidades": 3}]},
    "predio": {"primeiro": 5, "ultimo": 8, "por_andar": 6, "finais": [{"area": " 43.88"}, {"area": "22.02"}]}}');
insert into r(teste, ok) select 'Estrutura do prédio gravada na configuração',
  (select (estrutura ->> 'mezaninos')::int = 2 and estrutura -> 'lazer' -> 0 ->> 'nome' = 'Rooftop'
     from config where empreendimento_id = (select id from empreendimentos where slug = 'stud'));
insert into r(teste, ok) select 'Andar de lazer parcial recebe só as unidades informadas (5º: 3; demais: 6)',
  (select count(*) filter (where andar = 5) = 3 and count(*) filter (where andar = 6) = 6 and count(*) = 21
          and max(area_privativa) filter (where numero = '501') = 43.88
     from unidades where empreendimento_id = (select id from empreendimentos where slug = 'stud'));
insert into r(teste, ok) select 'Estrutura fora dos limites é recusada',
  pg_temp.tenta($$select console_criar_empreendimento((select id from incorporadoras where slug = 'sim'), '{"nome": "Xis Teste", "slug": "x-sim", "sigla": "XS", "tipo": "vertical", "estrutura": {"subsolos": 50}}')$$, 'ESTRUTURA_INVALIDA');
insert into r(teste, ok) select 'Estrutura inválida não deixa empreendimento pela metade',
  not exists (select 1 from empreendimentos where slug = 'x-sim');
insert into r(teste, ok) select 'Sem estrutura, o empreendimento antigo continua com o desenho padrão',
  (select count(*) = count(*) filter (where estrutura is null) from config c join empreendimentos e on e.id = c.empreendimento_id where e.slug <> 'stud');
-- administrador do empreendimento (via sistema) edita a estrutura; a regra do banco barra valores absurdos
insert into r(teste, ok) select 'Atualização com lista no lugar errado é recusada',
  pg_temp.tenta($$update config set estrutura = '{"lazer": "Rooftop"}' where empreendimento_id = (select id from empreendimentos where slug = 'stud')$$, 'config_estrutura_valida');

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
