-- Testes da 136 (funções do Console no sistema). Banco local, depois de todas as migrações.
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

insert into r(teste, ok) select 'Funções do Console fechadas para usuários e visitantes',
  not has_function_privilege('authenticated', 'public.console_resumo()', 'execute')
  and not has_function_privilege('anon', 'public.console_criar_empreendimento(uuid, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.console_criar_empreendimento(uuid, jsonb)', 'execute');

select console_salvar_incorporadora('sim', 'SIM Incorporadora', 'comercial');
select console_criar_empreendimento((select id from incorporadoras where slug = 'sim'),
  '{"nome": "Stud", "slug": "stud", "sigla": "ST", "tipo": "vertical",
    "predio": {"primeiro": 2, "ultimo": 11, "por_andar": 4, "finais": [{"area": 32.5, "tipologia": "Studio"}, {"area": 32.5, "tipologia": "Studio"}, {"area": 48, "tipologia": "1 quarto"}, {"area": 48, "tipologia": "1 quarto"}]}}');
insert into r(teste, ok) select 'Briefing cria o empreendimento inativo, no plano padrão da incorporadora',
  (select not ativo and plano = 'comercial' and tipo = 'vertical' from empreendimentos where slug = 'stud');
insert into r(teste, ok) select 'Unidades do prédio geradas (10 andares × 4) com área e tipologia',
  (select count(*) = 40 and count(*) filter (where tipologia = 'Studio' and area_privativa = 32.5) = 20
     from unidades where empreendimento_id = (select id from empreendimentos where slug = 'stud'))
  and exists (select 1 from unidades where empreendimento_id = (select id from empreendimentos where slug = 'stud') and numero = '1104');
insert into r(teste, ok) select 'Configuração e contrato de módulos do novo empreendimento',
  (select nome_empreendimento = 'Stud' and 'propostas' = any (modulos_contratados) and not ('leads' = any (modulos_contratados))
     from config where empreendimento_id = (select id from empreendimentos where slug = 'stud'))
  and exists (select 1 from comercial where empreendimento_id = (select id from empreendimentos where slug = 'stud'));
insert into r(teste, ok) select 'Endereço repetido é recusado',
  pg_temp.tenta($$select console_criar_empreendimento((select id from incorporadoras where slug = 'sim'), '{"nome": "Outro", "slug": "stud", "sigla": "OU", "tipo": "vertical"}')$$, 'ENDERECO_OU_SIGLA_EM_USO');
insert into r(teste, ok) select 'Dados inválidos são recusados',
  pg_temp.tenta($$select console_criar_empreendimento((select id from incorporadoras where slug = 'sim'), '{"nome": "", "slug": "x y", "sigla": "??"}')$$, 'DADOS_INVALIDOS');
insert into r(teste, ok) select 'Loteamento nasce sem unidades (lotes entram pela implantação)',
  not pg_temp.tenta($$select console_criar_empreendimento((select id from incorporadoras where slug = 'sim'), '{"nome": "Jardins", "slug": "jardins-sim", "sigla": "JS", "tipo": "horizontal"}')$$, 'x');
insert into r(teste, ok) select 'Resumo traz incorporadoras, empreendimentos com contagens e catálogo',
  (select jsonb_array_length(console_resumo() -> 'incorporadoras') = 2
      and exists (select 1 from jsonb_array_elements(console_resumo() -> 'empreendimentos') e where e ->> 'slug' = 'stud' and (e ->> 'unidades')::int = 40)
      and jsonb_array_length(console_resumo() -> 'planos') = 4 and jsonb_array_length(console_resumo() -> 'modulos') >= 18);

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
