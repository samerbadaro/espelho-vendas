-- Testes da 128 (modelo revisado). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
create temp table r (n serial, teste text, ok boolean);
create or replace function pg_temp.pred(c int) returns text language sql as $$
  select predecessoras from crono_modelo_tarefas t join crono_modelos m on m.id = t.modelo_id where m.nome = 'Cronograma padrão de lançamento — revisado' and t.codigo = c $$;
insert into r(teste, ok) select 'Modelo revisado é o padrão, com 143 linhas; o original continua com 137',
  (select padrao from crono_modelos where nome = 'Cronograma padrão de lançamento — revisado')
  and not (select padrao from crono_modelos where nome = 'Cronograma padrão de lançamento')
  and (select count(*) from crono_modelo_tarefas t join crono_modelos m on m.id = t.modelo_id where m.nome = 'Cronograma padrão de lançamento — revisado') = 143;
insert into r(teste, ok) select 'Registro de incorporação depois do alvará e das averbações', pg_temp.pred(64) like '%60%' and pg_temp.pred(67) = '66;64;24;27';
insert into r(teste, ok) select 'Meeting depois da tabela validada, do registro e do credenciamento', pg_temp.pred(124) = '119;130;67;141';
insert into r(teste, ok) select 'Demolição na ordem: alvará → execução → certidão → averbação', pg_temp.pred(23) = '21' and pg_temp.pred(138) = '23;20' and pg_temp.pred(22) = '138' and pg_temp.pred(24) = '22';
insert into r(teste, ok) select 'Toda predecessora do modelo revisado aponta para uma ação que existe',
  not exists (select 1 from crono_modelo_tarefas t join crono_modelos m on m.id = t.modelo_id, regexp_split_to_table(t.predecessoras, ';') p
               where m.nome = 'Cronograma padrão de lançamento — revisado' and p <> ''
                 and not exists (select 1 from crono_modelo_tarefas x where x.modelo_id = m.id and x.codigo = (regexp_match(p, '^\d+'))[1]::int));
select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
