-- Testes da 143 (funções ligadas e desligadas uma a uma). Banco local, depois de todas as migrações.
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
create temp table ctx (k text primary key, v uuid);
create or replace function pg_temp.c(p text) returns uuid language sql as $$ select v from ctx where k = p; $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;
create or replace function pg_temp.tem(e text, m text) returns boolean language sql as $$
  select m = any (modulos_contratados) and m = any (modulos_do_empreendimento(pg_temp.c(e))) from config where empreendimento_id = pg_temp.c(e); $$;
create or replace function pg_temp.aj(e text, m text, l boolean) returns void language sql as $$
  select console_ajustar_modulo(pg_temp.c('inc'), case when e is null then null else pg_temp.c(e) end, m, l); $$;

insert into ctx select 'inc', console_salvar_incorporadora('f143', 'Funções 143', 'completo');
insert into ctx select 'a', console_criar_empreendimento(pg_temp.c('inc'), '{"nome": "Torre A", "slug": "a-143", "sigla": "FA", "tipo": "vertical"}');
insert into ctx select 'b', console_criar_empreendimento(pg_temp.c('inc'), '{"nome": "Torre B", "slug": "b-143", "sigla": "FB", "tipo": "vertical"}');

insert into r(teste, ok) select 'Completo tem todas as funções de empreendimento',
  (select count(*) from modulos where nivel = 'empreendimento') = cardinality(modulos_do_empreendimento(pg_temp.c('a')));
insert into r(teste, ok) select 'Plataforma tem todas as funções da incorporadora',
  (select count(*) from modulos where nivel = 'incorporadora') = cardinality(modulos_da_incorporadora(pg_temp.c('inc')));
insert into r(teste, ok) select 'Toda função tem grupo e explicação', not exists (select 1 from modulos where descricao is null or grupo = 'Outras');
insert into r(teste, ok) select 'A função de que outra depende está no mesmo nível e nos mesmos planos (menos Tabela no Essencial)',
  not exists (select 1 from modulos m join modulos d on d.codigo = m.depende where d.nivel <> m.nivel)
  and not exists (select 1 from plano_modulos pm join modulos m on m.codigo = pm.modulo where m.depende is not null and (pm.plano, pm.modulo) <> ('essencial', 'tabela')
                     and not exists (select 1 from plano_modulos x where x.plano = pm.plano and x.modulo = m.depende));

select pg_temp.aj('a', 'assinatura', false);
insert into r(teste, ok) select 'Desligar num empreendimento não mexe no outro', not pg_temp.tem('a', 'assinatura') and pg_temp.tem('b', 'assinatura') and pg_temp.tem('a', 'contratos');
select pg_temp.aj(null, 'assinatura', true);
insert into r(teste, ok) select 'Ligar na empresa inteira retira o ajuste do empreendimento', pg_temp.tem('a', 'assinatura')
  and (select count(*) = 1 from modulos_ajustes where incorporadora_id = pg_temp.c('inc') and modulo = 'assinatura');
select pg_temp.aj(null, 'propostas', false);
insert into r(teste, ok) select 'Desligar Propostas desliga o que depende dela',
  not pg_temp.tem('a', 'propostas') and not pg_temp.tem('a', 'contratos') and not pg_temp.tem('b', 'assinatura') and not pg_temp.tem('b', 'tabela_parceiros') and pg_temp.tem('b', 'pastas');
insert into ctx select 'c', console_criar_empreendimento(pg_temp.c('inc'), '{"nome": "Torre C", "slug": "c-143", "sigla": "FC", "tipo": "vertical"}');
insert into r(teste, ok) select 'Empreendimento novo já nasce com a escolha da empresa', not pg_temp.tem('c', 'propostas') and pg_temp.tem('c', 'pastas');
select pg_temp.aj(null, 'propostas', null);
insert into r(teste, ok) select 'Voltar ao plano religa tudo', pg_temp.tem('a', 'assinatura') and pg_temp.tem('c', 'propostas');

update config set modulo_portal = false where empreendimento_id = pg_temp.c('a');
insert into r(teste, ok) select 'Console mostra o que a empresa desligou por dentro', exists (select 1 from jsonb_array_elements(console_resumo() -> 'empreendimentos') e
  where e ->> 'slug' = 'a-143' and e -> 'desligados_pela_empresa' ? 'portal' and e -> 'modulos' ? 'portal');
select pg_temp.aj('a', 'portal', true);
insert into r(teste, ok) select 'Ligar pelo Console religa também a chave de dentro', (select modulo_portal from config where empreendimento_id = pg_temp.c('a'));
select pg_temp.aj('b', 'portal', false);
update config set modulo_portal = true where empreendimento_id = pg_temp.c('b');
insert into r(teste, ok) select 'A empresa não religa o que o Console desligou', (select not modulo_portal from config where empreendimento_id = pg_temp.c('b'));

update config set pix_modo = 'integrado' where empreendimento_id = pg_temp.c('a');
select pg_temp.aj('a', 'pix_sistema', false);
insert into r(teste, ok) select 'Sem o Pix do sistema, volta para o comprovante anexado', (select pix_modo = 'comprovante' from config where empreendimento_id = pg_temp.c('a'));

-- registro novo de função desligada (empreendimento de testes, da incorporadora padrão)
insert into ctx select 'pasta', id from pastas order by criada_em limit 1;
insert into ctx select 'emp', empreendimento_id from pastas where id = pg_temp.c('pasta');
insert into ctx select 'inc2', incorporadora_id from empreendimentos where id = pg_temp.c('emp');
select console_ajustar_modulo(pg_temp.c('inc2'), pg_temp.c('emp'), 'propostas', false);
insert into r(teste, ok) select 'Banco recusa contrato, envelope e cobrança Pix de função desligada',
  pg_temp.tenta('insert into contratos (pasta_id) values (pg_temp.c(''pasta''))', 'FUNCAO_DESLIGADA')
  and pg_temp.tenta('insert into envelopes (pasta_id) values (pg_temp.c(''pasta''))', 'FUNCAO_DESLIGADA')
  and pg_temp.tenta('insert into propostas (empreendimento_id) values (pg_temp.c(''emp''))', 'FUNCAO_DESLIGADA')
  and not pg_temp.tenta('insert into cobrancas_pix (pasta_id) values (pg_temp.c(''pasta''))', 'FUNCAO_DESLIGADA');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
insert into r(teste, ok) select 'Leitura com IA recusada no servidor', pg_temp.tenta('select documentos_para_leitura(pg_temp.c(''pasta''))', 'FUNCAO_DESLIGADA');
select set_config('request.jwt.claim.sub', '', false);
select console_ajustar_modulo(pg_temp.c('inc2'), pg_temp.c('emp'), 'propostas', null);
insert into r(teste, ok) select 'Religada, o banco volta a aceitar', not pg_temp.tenta('insert into contratos (pasta_id) values (pg_temp.c(''pasta''))', 'FUNCAO_DESLIGADA');

insert into leads_chave (empreendimento_id, chave) values (pg_temp.c('emp'), 'chave-143') on conflict (empreendimento_id) do update set chave = excluded.chave;
insert into recepcao_eventos (nome, slug, empreendimento_id) values ('Evento 143', 'evento-143', pg_temp.c('emp'));
insert into r(teste, ok) select 'Meeting ligado aparece na página pública', meeting_publico('evento-143') ->> 'nome' = 'Evento 143';
insert into leads (empreendimento_id, meta_id, status, prazo_aceite_em) values (pg_temp.c('emp'), 'm143', 'aguardando_aceite', now() - interval '1 day');
select console_ajustar_modulo(pg_temp.c('inc2'), pg_temp.c('emp'), 'leads', false);
select console_ajustar_modulo(pg_temp.c('inc2'), pg_temp.c('emp'), 'meeting', false);
insert into r(teste, ok) select 'Meeting desligado sai da página pública', meeting_publico('evento-143') is null;
insert into r(teste, ok) select 'Leads desligado não recebe da planilha nem redistribui',
  pg_temp.tenta('select receber_leads(''chave-143'', ''[]''::jsonb, ''planilha'', null)', 'FUNCAO_DESLIGADA') and processar_leads() = 0;
select console_ajustar_modulo(pg_temp.c('inc2'), pg_temp.c('emp'), 'leads', null);
select console_ajustar_modulo(pg_temp.c('inc2'), pg_temp.c('emp'), 'meeting', null);
insert into r(teste, ok) select 'Leads religado volta a receber e redistribuir',
  not pg_temp.tenta('select receber_leads(''chave-143'', ''[]''::jsonb, ''planilha'', null)', 'FUNCAO_DESLIGADA') and processar_leads() = 1;
insert into r(teste, ok) select 'Função que não existe, ou da empresa pedida num empreendimento, é recusada',
  pg_temp.tenta('select pg_temp.aj(null, ''nao_existe'', true)', 'MODULO_INVALIDO') and pg_temp.tenta('select pg_temp.aj(''a'', ''sugestoes'', false)', 'MODULO_INVALIDO');
select pg_temp.aj(null, 'indices', false);
insert into r(teste, ok) select 'Índices desliga sem mexer na Gestão', (select not 'indices' = any (x) and 'gestao' = any (x) from modulos_da_incorporadora(pg_temp.c('inc')) x);
insert into r(teste, ok) select 'Funções novas fechadas para usuários e visitantes',
  not has_function_privilege('authenticated', 'public.funcao_ligada(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.funcao_ligada_pasta(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.console_ajustar_modulo(uuid, uuid, text, boolean)', 'execute')
  and has_function_privilege('service_role', 'public.funcao_ligada_pasta(uuid, text)', 'execute');

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
