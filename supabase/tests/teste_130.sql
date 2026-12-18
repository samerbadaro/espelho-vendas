-- Testes da 130 (propostas: corretor só simula por empreendimento, tabela para parceiros, visibilidade pela pasta,
-- atribuir/reabrir e financiamento direto). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000130001', 'admin-130@teste'), ('00000000-0000-0000-0000-000000130002', 'corretor-130@teste'), ('00000000-0000-0000-0000-000000130003', 'vendas-130@teste') on conflict do nothing;
insert into public.imobiliarias (id, nome) values ('13013013-0000-0000-0000-000000000001', 'Imob 130') on conflict do nothing;
insert into public.perfis (user_id, email, nome, papel, imobiliaria_id) values
  ('00000000-0000-0000-0000-000000130001', 'admin-130@teste', 'Admin 130', 'admin', null),
  ('00000000-0000-0000-0000-000000130002', 'corretor-130@teste', 'Corretor 130', 'corretor', '13013013-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000130003', 'vendas-130@teste', 'Vendas 130', 'vendas', null) on conflict do nothing;
create temp table r (n serial, teste text, ok boolean);
create temp table ctx (k text primary key, v text);
grant all on r, ctx to anon, authenticated; grant usage on sequence r_n_seq to anon, authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;
create or replace function pg_temp.erro(sql text) returns text language plpgsql as $$
begin execute sql; return null; exception when others then return sqlerrm; end $$;

insert into r(teste, ok) select 'Funções internas fechadas e as de equipe/administrador fechadas para visitantes',
  not has_function_privilege('authenticated', 'public.corretor_envia_proposta(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.propostas_so_simulacao()', 'execute')
  and not has_function_privilege('authenticated', 'public.propostas_financiamento_direto()', 'execute')
  and not has_function_privilege('anon', 'public.atribuir_proposta(uuid, uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.reabrir_proposta(uuid, text)', 'execute');

set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-000000130001');
insert into ctx select 'dh', empreendimento_padrao()::text;
insert into ctx select 'te', (salvar_empreendimento(null, 'Teste 130', 'teste130', 'T3', true, 6)).id::text;
reset role;
update config set modulo_propostas = true, modulo_pastas = true where empreendimento_id = (select v::uuid from ctx where k = 'te');
insert into unidades (numero, andar, posicao, status, area_privativa, empreendimento_id)
select (300 + f)::text, 3, f, 'disponivel', 50, (select v::uuid from ctx where k = 'te') from generate_series(1, 3) f;

insert into r(teste, ok) select 'Duo Haus: corretor só simula; empreendimento novo nasce com o corretor enviando e a tabela só para a equipe',
  (select corretor_envia_proposta from comercial where empreendimento_id = (select v::uuid from ctx where k = 'dh')) = false
  and (select corretor_envia_proposta from comercial where empreendimento_id = (select v::uuid from ctx where k = 'te')) = true
  and (select modulo_tabela_parceiros from config where empreendimento_id = (select v::uuid from ctx where k = 'te')) = false;

-- corretor no Duo Haus: salva o rascunho, não envia nem vincula pasta
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-000000130002');
insert into propostas (unidade_id, series)
values ((select id from unidades where status = 'disponivel' and empreendimento_id = empreendimento_padrao() order by numero limit 1), '[]')
returning id as p1 \gset
reset role;
insert into ctx values ('p1', :'p1');
insert into r(teste, ok) select 'Corretor salva o rascunho da simulação no Duo Haus', exists (select 1 from propostas where id = (select v::uuid from ctx where k = 'p1'));
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-000000130002');
select coalesce(pg_temp.erro(format('update propostas set status = %L where id = %L', 'enviada', (select v from ctx where k = 'p1'))), '') as e1 \gset
insert into r(teste, ok) select 'No Duo Haus o corretor não envia a proposta (nem direto na tabela, nem pela função)',
  (coalesce(:'e1', '') like 'SO_SIMULACAO%' or (select status from propostas where id = (select v::uuid from ctx where k = 'p1')) = 'rascunho')
  and coalesce(pg_temp.erro(format('select enviar_proposta(%L)', (select v from ctx where k = 'p1'))), '') ~ '^(SO_SIMULACAO|PASTA_OBRIGATORIA)';
insert into r(teste, ok) select 'Financiamento direto (várias parcelas de financiamento) só pelo administrador',
  pg_temp.tenta(format('update propostas set series = %L where id = %L',
    '[{"periodicidade": "Financiamento", "qtd": 12, "valor": 1000, "vencimento": "2028-01-10"}]', (select v from ctx where k = 'p1')), 'FINANCIAMENTO_DIRETO_SO_ADMIN');
insert into r(teste, ok) select 'Corretor não atribui proposta', pg_temp.tenta(format('select atribuir_proposta(%L, %L)', (select v from ctx where k = 'p1'), '13013013-0000-0000-0000-000000000001'), 'SEM_PERMISSAO');
select escolher_empreendimento((select v::uuid from ctx where k = 'te')) \g /dev/null
insert into r(teste, ok) select 'No empreendimento novo a regra do Duo Haus não vale: o bloqueio de simulação não dispara',
  coalesce(pg_temp.erro(format('insert into propostas (unidade_id, series, status) values (%L, %L, %L)',
    (select id from unidades where numero = '301' and empreendimento_id = (select v::uuid from ctx where k = 'te')), '[]', 'enviada')), '') not like 'SO_SIMULACAO%';
select escolher_empreendimento((select v::uuid from ctx where k = 'dh')) \g /dev/null

-- equipe atribui; só o administrador reabre
select pg_temp.como('00000000-0000-0000-0000-000000130003');
select atribuir_proposta((select v::uuid from ctx where k = 'p1'), '13013013-0000-0000-0000-000000000001') \g /dev/null
reset role;
insert into r(teste, ok) select 'Sec. Vendas atribui a proposta à imobiliária',
  (select imobiliaria_id from propostas where id = (select v::uuid from ctx where k = 'p1')) = '13013013-0000-0000-0000-000000000001';
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-000000130003');
insert into r(teste, ok) select 'Sec. Vendas não reabre proposta aprovada', pg_temp.tenta(format('select reabrir_proposta(%L, %L)', (select v from ctx where k = 'p1'), 'teste'), 'SEM_PERMISSAO');
reset role;

insert into r(teste, ok) select 'Proposta visível pela pasta vinculada (política nova)',
  (select pg_get_expr(polqual, polrelid) like '%pastas pa%' from pg_policy where polrelid = 'public.propostas'::regclass and polname = 'propostas_leitura')
  and exists (select 1 from pg_policy where polrelid = 'public.propostas'::regclass and polname = 'propostas_do_empreendimento' and not polpermissive);

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
