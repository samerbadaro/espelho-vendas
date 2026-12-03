-- Testes da 125 (cronograma de incorporação; cadastro próprio desde a 126). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000001f1', 'admin-125@teste'), ('00000000-0000-0000-0000-0000000001f2', 'vendas-125@teste') on conflict do nothing;
insert into public.perfis (user_id, email, nome, papel, imobiliaria_id) values
  ('00000000-0000-0000-0000-0000000001f1', 'admin-125@teste', 'Admin 125', 'admin', null),
  ('00000000-0000-0000-0000-0000000001f2', 'vendas-125@teste', 'Vendas 125', 'vendas', null) on conflict do nothing;
create temp table r (n serial, teste text, ok boolean);
create temp table ctx (k text primary key, v text);
grant all on r, ctx to anon, authenticated; grant usage on sequence r_n_seq to anon, authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

insert into r(teste, ok) select 'Modelo padrão com as 137 linhas da planilha', (select count(*) from crono_modelo_tarefas t join crono_modelos m on m.id = t.modelo_id where m.nome = 'Cronograma padrão de lançamento') = 137;
insert into r(teste, ok) select 'Feriados nacionais com Carnaval e Corpus Christi de 2027 (Páscoa em 28/03)',
  exists (select 1 from feriados where data = '2027-02-08' and cidade is null) and exists (select 1 from feriados where data = '2027-05-27' and cidade is null);

set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000001f1');
insert into crono_projetos (nome, cidade) values ('Projeto 125', 'Rio Verde');
insert into ctx select 'p', id::text from crono_projetos where nome = 'Projeto 125';
insert into ctx select 'n', crono_criar((select v::uuid from ctx where k = 'p'), (select id from crono_modelos where nome = 'Cronograma padrão de lançamento'), '2026-10-07')::text;
insert into r(teste, ok) select 'Cronograma criado a partir do modelo', (select v from ctx where k = 'n') = '137' and (select inicio from crono_projetos where id = (select v::uuid from ctx where k = 'p')) = '2026-10-07';

update crono_tarefas set status = 'em_andamento' where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 9;
insert into r(teste, ok) select 'Iniciar preenche o início real', (select inicio_real = current_date from crono_tarefas where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 9);
update crono_tarefas set status = 'concluida' where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 9;
insert into r(teste, ok) select 'Concluir marca 100% e o término real',
  (select pct = 100 and fim_real = current_date from crono_tarefas where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 9);
update crono_tarefas set impedimento = 'Aguardando prefeitura' where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 26;
insert into r(teste, ok) select 'Impedimento guarda a data e entra no histórico',
  (select impedimento_desde = current_date from crono_tarefas where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 26)
  and (select count(*) from crono_eventos where projeto_id = (select v::uuid from ctx where k = 'p') and (o_que like 'Concluiu%' or o_que like 'Iniciou%' or o_que like 'Impedimento%')) = 3;
insert into r(teste, ok) select 'Recriar do modelo é bloqueado depois de iniciado',
  pg_temp.tenta(format('select crono_criar(%L, %L, ''2026-10-07'')', (select v from ctx where k = 'p'), (select id from crono_modelos where padrao limit 1)), 'CRONOGRAMA_INICIADO');
select crono_salvar_previsao((select v::uuid from ctx where k = 'p'), '[{"codigo": 137, "inicio": "2027-08-24", "fim": "2027-08-25", "folga": 0, "critica": true}]') \g /dev/null
select crono_gravar_base((select v::uuid from ctx where k = 'p')) \g /dev/null
insert into r(teste, ok) select 'Previsão e linha de base gravadas',
  (select fim_base = '2027-08-25' and critica from crono_tarefas where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 137)
  and (select base_em is not null from crono_projetos where id = (select v::uuid from ctx where k = 'p'));
insert into r(teste, ok) select 'Predecessora com texto inválido é recusada',
  pg_temp.tenta(format('update crono_tarefas set predecessoras = ''5);'' where projeto_id = %L and codigo = 6', (select v from ctx where k = 'p')), 'check');
insert into feriados (data, nome, cidade) values ('2026-08-05', 'Aniversário de Rio Verde', 'Rio Verde');
insert into r(teste, ok) select 'Administrador cadastra feriado local', exists (select 1 from feriados where cidade = 'Rio Verde');

select pg_temp.como('00000000-0000-0000-0000-0000000001f2');
insert into r(teste, ok) select 'Sec. Vendas não vê o cronograma', (select count(*) from crono_tarefas) = 0 and (select count(*) from crono_eventos) = 0;
insert into r(teste, ok) select 'Sec. Vendas não cria cronograma nem feriado',
  pg_temp.tenta(format('select crono_criar(%L, %L, ''2026-10-07'')', (select v from ctx where k = 'p'), (select id from crono_modelos limit 1)), 'SEM_PERMISSAO')
  and pg_temp.tenta('insert into feriados (data, nome, cidade) values (''2026-09-09'', ''x'', ''Jataí'')', 'row-level security');
reset role;
set role anon;
insert into r(teste, ok) select 'Sem login não acessa', pg_temp.tenta('select * from crono_tarefas', 'permission denied');
reset role;
select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
