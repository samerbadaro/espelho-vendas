-- Testes da 119 (coordenação e prazo da comissão por empreendimento; só unidade livre em proposta).
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
create temp table r (n serial, teste text, ok boolean);
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;
update tabelas_preco set vigente_desde = now() - interval '30 days' where empreendimento_id = empreendimento_padrao();
create temp table u0 as select id from unidades where empreendimento_id = empreendimento_padrao() and numero = '1704';
-- sinal de 6 parcelas mensais de 1,25% (7,5%) a partir de 2026-12-01
create temp table p0 as select (pv_proposta((select id from u0), '[]', null, null, '2026-11-21') ->> 'preco_tabela')::numeric as preco;
create temp table s0 as select jsonb_build_array(
  jsonb_build_object('qtd', 6, 'periodicidade', 'Sinal', 'vencimento', '2026-12-01', 'valor', round((select preco from p0) * 0.0125, 2)),
  jsonb_build_object('qtd', 1, 'periodicidade', 'Unica', 'vencimento', '2027-12-01', 'valor', round((select preco from p0) * 0.925, 2))) as s;

update comercial set comissao_pct = 0.05, coordenacao_pct = 0.005, coordenacao_modo = 'destaque', comissao_meses_max = null, parte_sinal = 0.7
 where empreendimento_id = empreendimento_padrao();
create temp table a as select pv_proposta((select id from u0), (select s from s0), null, null, '2026-11-21') x;
update comercial set coordenacao_modo = 'a_parte' where empreendimento_id = empreendimento_padrao();
create temp table b as select pv_proposta((select id from u0), (select s from s0), null, null, '2026-11-21') x;
update comercial set coordenacao_modo = 'nenhuma', coordenacao_pct = 0 where empreendimento_id = empreendimento_padrao();
create temp table c0 as select pv_proposta((select id from u0), (select s from s0), null, null, '2026-11-21') x;
insert into r(teste, ok) select 'Coordenação que sai do sinal soma na comissão destacada; à parte e sem coordenação, não',
  (select (x ->> 'comissao')::numeric from a) > (select (x ->> 'comissao')::numeric from b)
  and (select x ->> 'comissao' from b) = (select x ->> 'comissao' from c0);

update comercial set comissao_meses_max = 2 where empreendimento_id = empreendimento_padrao();
create temp table d as select pv_proposta((select id from u0), (select s from s0), null, null, '2026-11-21') x;
update comercial set comissao_meses_max = null where empreendimento_id = empreendimento_padrao();
create temp table e as select pv_proposta((select id from u0), (select s from s0), null, null, '2026-11-21') x;
insert into r(teste, ok) select 'Com prazo de 2 meses o sinal não cobre a comissão; sem prazo, cobre',
  not (select (x ->> 'comissao_coberta')::boolean from d) and (select (x ->> 'comissao_coberta')::boolean from e);

insert into r(teste, ok) select 'Prazo fora de 1 a 120 meses é recusado',
  pg_temp.tenta('update comercial set comissao_meses_max = 0 where empreendimento_id = empreendimento_padrao()', 'check');

-- proposta só com unidade Disponível ou Reservada
set session_replication_role = replica;
update unidades set status = 'bloqueada' where numero = '1705' and empreendimento_id = empreendimento_padrao();
update unidades set status = 'permutante' where numero = '1706' and empreendimento_id = empreendimento_padrao();
update unidades set status = 'reservada' where numero = '1707' and empreendimento_id = empreendimento_padrao();
set session_replication_role = origin;
insert into r(teste, ok) select 'Unidade bloqueada ou em permuta não entra em proposta',
  pg_temp.tenta(format('insert into propostas (unidade_id, series) values (%L, %L)',
    (select id from unidades where numero = '1705' and empreendimento_id = empreendimento_padrao()), '[]'), 'UNIDADE_NAO_SIMULAVEL')
  and pg_temp.tenta(format('insert into propostas (unidade_id, series) values (%L, %L)',
    (select id from unidades where numero = '1706' and empreendimento_id = empreendimento_padrao()), '[]'), 'UNIDADE_NAO_SIMULAVEL');
insert into r(teste, ok) select 'Unidade reservada não é barrada pela regra de status',
  not pg_temp.tenta(format('insert into propostas (unidade_id, series) values (%L, %L)',
    (select id from unidades where numero = '1707' and empreendimento_id = empreendimento_padrao()), '[]'), 'UNIDADE_NAO_SIMULAVEL');
insert into r(teste, ok) select 'Trocar a unidade de uma proposta para uma vendida é barrado',
  pg_temp.tenta(format('update propostas set unidade_id = %L where id = (select id from propostas limit 1)',
    (select id from unidades where numero = '1705' and empreendimento_id = empreendimento_padrao())), 'UNIDADE_NAO_SIMULAVEL')
  or not exists (select 1 from propostas);

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
