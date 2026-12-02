-- Testes da 118 (horizontal e assistente). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000001b1', 'admin-118@teste'), ('00000000-0000-0000-0000-0000000001b2', 'corretor-118@teste') on conflict do nothing;
insert into public.imobiliarias (id, nome) values ('cdcdcdcd-1180-0000-0000-000000000001', 'Imob 118') on conflict do nothing;
insert into public.perfis (user_id, email, nome, papel, imobiliaria_id) values
  ('00000000-0000-0000-0000-0000000001b1', 'admin-118@teste', 'Admin 118', 'admin', null),
  ('00000000-0000-0000-0000-0000000001b2', 'corretor-118@teste', 'Corretor 118', 'corretor', 'cdcdcdcd-1180-0000-0000-000000000001') on conflict do nothing;
create temp table r (n serial, teste text, ok boolean);
create temp table ctx (k text primary key, v text);
grant all on r, ctx to anon, authenticated; grant usage on sequence r_n_seq to anon, authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000001b1');
insert into ctx select 'lt', (salvar_empreendimento(null, 'Loteamento 118', 'lt118', 'LT', false, 9)).id::text;
select definir_tipo_empreendimento((select v::uuid from ctx where k = 'lt'), 'horizontal') \g /dev/null
select escolher_empreendimento((select v::uuid from ctx where k = 'lt')) \g /dev/null

insert into r(teste, ok) select 'Planilha com erro não grava nada e lista os erros',
  (select (x ->> 'ok')::boolean = false and jsonb_array_length(x -> 'erros') = 3
     from importar_lotes('[{"quadra":"1","lote":"1","area":500},{"quadra":"1","lote":"1","area":510},{"quadra":"2","lote":"","area":300},{"quadra":"2","lote":"5","area":0}]') x)
  and not exists (select 1 from unidades);
insert into ctx select 'imp1', importar_lotes('[{"quadra":"1","lote":"1","area":600.5,"classificacao":2,"esquina":true},
     {"quadra":"1","lote":"2","area":610,"classificacao":3},{"quadra":"2","lote":"1","area":700,"classificacao":2,"status":"vendida"},
     {"quadra":"A","lote":"7","area":450,"classificacao":1,"status":"bloqueada"}]')::text;
insert into r(teste, ok) select 'Lotes entram com quadra, lote, classificação e status inicial',
  (select (v::jsonb ->> 'novos')::int = 4 from ctx where k = 'imp1')
  and (select count(*) = 4 from unidades) and exists (select 1 from unidades where numero = 'QDALT07')
  and (select status = 'vendida' and numero = 'QD02LT01' from unidades where quadra = '2' and lote = '1')
  and (select esquina from unidades where numero = 'QD01LT01');
insert into ctx select 'imp2', importar_lotes('[{"quadra":"2","lote":"1","area":720,"classificacao":3,"status":"disponivel"}]')::text;
insert into r(teste, ok) select 'Enviar de novo atualiza medidas sem mexer no status',
  (select (v::jsonb ->> 'atualizados')::int = 1 from ctx where k = 'imp2')
  and (select area_privativa = 720 and classificacao = 3 and status = 'vendida' from unidades where numero = 'QD02LT01');
insert into r(teste, ok) select 'Tipo não muda com unidades cadastradas',
  pg_temp.tenta(format('select definir_tipo_empreendimento(%L, %L)', (select v from ctx where k = 'lt'), 'vertical'), 'TIPO_COM_UNIDADES');
insert into r(teste, ok) select 'Prédio não é gerado em loteamento', pg_temp.tenta('select gerar_unidades_predio(1, 2, 2, ''[]'')', 'EMPREENDIMENTO_NAO_VERTICAL');

-- tabela por classificação
insert into ctx select 'tab', nova_tabela('Tabela 118', date_trunc('month', now())::date)::text;
select salvar_captacoes((select v::uuid from ctx where k = 'tab'), '[{"numero":1,"nome":"Plano","series":[
  {"rotulo":"Sinal","periodicidade":"Sinal","percentual":0.075,"qtd":6,"base":"venda","meses":0},
  {"rotulo":"Mensais","periodicidade":"Mensais","percentual":0.925,"qtd":180,"base":"venda","meses":6}]}]') \g /dev/null
insert into ctx select 'prc', precificar_por_classificacao((select v::uuid from ctx where k = 'tab'),
       '{"classes":{"1":{"nome":"Médio","m2":669.68},"2":{"nome":"Padrão","m2":775},"3":{"nome":"Bom","m2":850}},"fator":1.0506}')::text;
insert into r(teste, ok) select 'Preço = área × R$/m² da classificação × fator',
  (select (v::jsonb ->> 'precificados')::int = 4 and (v::jsonb ->> 'sem_preco')::int = 0 from ctx where k = 'prc')
  and (select preco = round(600.5 * 775 * 1.0506, 2) from tabelas_preco_itens i join unidades u on u.id = i.unidade_id where u.numero = 'QD01LT01');
insert into r(teste, ok) select 'Situação aponta o que falta (implantação e tabela)',
  (select (s ->> 'unidades')::int = 4 and (s ->> 'quadras')::int = 3 and (s ->> 'lotes_sem_ponto')::int = 4
          and s ->> 'tabela_vigente' is null and s ->> 'tabela_rascunho' is not null and not (s ->> 'implantacao')::boolean
     from situacao_empreendimento() s);
insert into r(teste, ok) select 'Não ativa sem tabela vigente',
  pg_temp.tenta(format('select ativar_empreendimento(%L)', (select v from ctx where k = 'lt')), 'SEM_TABELA_VIGENTE');
select ativar_tabela((select v::uuid from ctx where k = 'tab')) \g /dev/null

-- implantação
select salvar_implantacao('https://exemplo/implantacao.jpg') \g /dev/null
select posicionar_lote((select id from unidades where numero = 'QD01LT01'), 0.25, 0.4) \g /dev/null
insert into r(teste, ok) select 'Ponto do lote salvo na implantação',
  (select mapa_x = 0.25 and mapa_y = 0.4 from unidades where numero = 'QD01LT01')
  and (select implantacao_url is not null from config);
insert into r(teste, ok) select 'Ponto fora da imagem é recusado',
  pg_temp.tenta(format('select posicionar_lote(%L, 1.2, 0.3)', (select id from unidades where numero = 'QD01LT02')), 'POSICAO_INVALIDA');

-- em preparação: corretor não vê; depois de ativar, vê
reset role;
insert into r(teste, ok) select 'Em preparação, o corretor não vê o empreendimento',
  not exists (select 1 from empreendimentos e where e.id = (select v::uuid from ctx where k = 'lt') and e.ativo);
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000001b1');
select ativar_empreendimento((select v::uuid from ctx where k = 'lt')) \g /dev/null
select pg_temp.como('00000000-0000-0000-0000-0000000001b2');
insert into r(teste, ok) select 'Ativado, o corretor passa a ver', (select count(*) = 1 from meus_empreendimentos() where sigla = 'LT');
insert into r(teste, ok) select 'Corretor não importa lotes', pg_temp.tenta('select importar_lotes(''[{"quadra":"9","lote":"9","area":1}]'')', 'SEM_PERMISSAO');

-- prédio: gerador
select pg_temp.como('00000000-0000-0000-0000-0000000001b1');
insert into ctx select 'pr', (salvar_empreendimento(null, 'Prédio 118', 'pr118', 'PR', false, 10)).id::text;
select escolher_empreendimento((select v::uuid from ctx where k = 'pr')) \g /dev/null
insert into ctx select 'ger', gerar_unidades_predio(2, 4, 3, '[{"area":80,"tipologia":"2 quartos"},{"area":95},{"area":120,"tipologia":"3 suítes"}]')::text;
insert into r(teste, ok) select 'Prédio: andares × finais com área e tipologia',
  (select v = '9' from ctx where k = 'ger')
  and (select area_privativa = 95 from unidades where numero = '302')
  and (select tipologia = '3 suítes' from unidades where numero = '403');
insert into r(teste, ok) select 'Prédio não é gerado duas vezes', pg_temp.tenta('select gerar_unidades_predio(1, 1, 1, ''[]'')', 'JA_TEM_UNIDADES');
reset role;

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
