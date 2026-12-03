-- Testes da 127 (desfazer a conclusão volta ao estado anterior; data de Brasília). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000271', 'admin-127@teste') on conflict do nothing;
insert into public.perfis (user_id, email, nome, papel, imobiliaria_id) values ('00000000-0000-0000-0000-000000000271', 'admin-127@teste', 'Admin 127', 'admin', null) on conflict do nothing;
create temp table r (n serial, teste text, ok boolean);
create temp table ctx (k text primary key, v text);
grant all on r, ctx to authenticated; grant usage on sequence r_n_seq to authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-000000000271');
insert into crono_projetos (nome) values ('Cronograma 127');
insert into ctx select 'p', id::text from crono_projetos where nome = 'Cronograma 127';
select crono_criar((select v::uuid from ctx where k = 'p'), (select id from crono_modelos where padrao limit 1), '2027-01-04') \g /dev/null
-- não iniciada → concluída → desmarcada (como a tela faz)
update crono_tarefas set status = 'concluida' where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 30;
update crono_tarefas set status = 'nao_iniciada', pct = 0, inicio_real = null where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 30;
insert into r(teste, ok) select 'Desmarcar volta para não iniciada, sem datas reais',
  (select status = 'nao_iniciada' and pct = 0 and inicio_real is null and fim_real is null and antes_concluir is null from crono_tarefas where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 30);
-- em andamento 40% → concluída → desfeita só trocando o status
update crono_tarefas set status = 'em_andamento', pct = 40, inicio_real = '2027-01-10' where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 31;
update crono_tarefas set status = 'concluida' where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 31;
update crono_tarefas set status = 'em_andamento' where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 31;
insert into r(teste, ok) select 'Desfazer a conclusão de uma em andamento volta ao % e ao início de antes',
  (select status = 'em_andamento' and pct = 40 and inicio_real = '2027-01-10' and fim_real is null from crono_tarefas where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 31);
insert into r(teste, ok) select 'Histórico registra "Desfez a conclusão"',
  exists (select 1 from crono_eventos where projeto_id = (select v::uuid from ctx where k = 'p') and o_que like 'Desfez a conclusão%');
update crono_tarefas set status = 'concluida' where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 32;
insert into r(teste, ok) select 'Data automática é o dia de Brasília',
  (select fim_real = (now() at time zone 'America/Sao_Paulo')::date from crono_tarefas where projeto_id = (select v::uuid from ctx where k = 'p') and codigo = 32);
reset role;
select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
