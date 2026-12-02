-- Testes da 121 (status Reserva Técnica). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
create temp table r (n serial, teste text, ok boolean);
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

insert into r(teste, ok) select 'O status reserva_tecnica existe no espelho',
  exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'status_unidade' and e.enumlabel = 'reserva_tecnica');
insert into r(teste, ok) select 'Funções que tratam bloqueada/permuta como fora de venda incluem a Reserva Técnica',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.proname in ('alterar_status', 'mover_etapa', 'unidade_trava_liberacao', 'marcar_proposta_enviada')
      and pg_get_functiondef(p.oid) like '%reserva_tecnica%') = 4;

set session_replication_role = replica;
update unidades set status = 'reserva_tecnica' where numero = '1708' and empreendimento_id = empreendimento_padrao();
set session_replication_role = origin;
insert into r(teste, ok) select 'Unidade em Reserva Técnica não entra em proposta',
  pg_temp.tenta(format('insert into propostas (unidade_id, series) values (%L, %L)',
    (select id from unidades where numero = '1708' and empreendimento_id = empreendimento_padrao()), '[]'), 'UNIDADE_NAO_SIMULAVEL');

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
