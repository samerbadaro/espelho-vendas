-- Testes da 120 (proposta de lote, sem valor presente). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000001c1', 'admin-120@teste') on conflict do nothing;
insert into public.perfis (user_id, email, nome, papel) values ('00000000-0000-0000-0000-0000000001c1', 'admin-120@teste', 'Admin 120', 'admin') on conflict do nothing;
create temp table r (n serial, teste text, ok boolean);
create temp table ctx (k text primary key, v text);
grant all on r, ctx to anon, authenticated; grant usage on sequence r_n_seq to anon, authenticated;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000001c1', false);
insert into ctx select 'emp', (salvar_empreendimento(null, 'Lotes 120', 'lt120', 'LH', true, 11)).id::text;
select definir_tipo_empreendimento((select v::uuid from ctx where k = 'emp'), 'horizontal') \g /dev/null
select escolher_empreendimento((select v::uuid from ctx where k = 'emp')) \g /dev/null
insert into ctx select 'imp', importar_lotes('[{"quadra":"1","lote":"1","area":1000,"classificacao":2},{"quadra":"1","lote":"2","area":800,"classificacao":2}]')::text;
insert into ctx select 'tab', nova_tabela('Tabela 120', date_trunc('month', now())::date)::text;
select salvar_captacoes((select v::uuid from ctx where k = 'tab'), '[{"numero":1,"nome":"Plano","series":[{"rotulo":"Sinal","periodicidade":"Sinal","percentual":1,"qtd":1,"base":"venda","meses":0}]}]') \g /dev/null
insert into ctx select 'prc', precificar_por_classificacao((select v::uuid from ctx where k = 'tab'), '{"classes":{"2":{"nome":"Padrão","m2":800}},"fator":1}')::text;
insert into r(teste, ok) select 'Plano com saldo que não soma 100% é recusado',
  pg_temp.tenta(format('select salvar_planos(%L, %L)', (select v from ctx where k = 'tab'),
    '[{"id":"x","nome":"X","sinal_pct":0.1,"sinal_vezes":1,"saldo":[{"periodicidade":"Mensais","pct":0.5,"qtd":10}],"juros_am":0,"sistema":"sem_juros"}]'), 'SALDO_NAO_SOMA_100');
select salvar_planos((select v::uuid from ctx where k = 'tab'), '[
  {"id":"180x","nome":"Sinal 6x + 180","desconto":0,"sinal_pct":0.075,"sinal_vezes":6,"saldo":[{"periodicidade":"Mensais","pct":1,"qtd":180}],"juros_am":0.006434,"sistema":"price","carencia":true,"indice":"IPCA"},
  {"id":"vista","nome":"À vista","desconto":0.1,"sinal_pct":1,"sinal_vezes":1,"saldo":[],"juros_am":0,"sistema":"sem_juros","carencia":false,"indice":null}]') \g /dev/null
select ativar_tabela((select v::uuid from ctx where k = 'tab')) \g /dev/null
insert into ctx select 'tab2', nova_tabela('Tabela 120 b', date_trunc('month', now())::date)::text;
reset role;
insert into r(teste, ok) select 'Nova tabela herda os planos da anterior',
  (select jsonb_array_length(parametros -> 'planos') = 2 from tabelas_preco where id = (select v::uuid from ctx where k = 'tab2'));

-- propostas (gravadas direto, para testar só a regra)
update comercial set alcada_automatica = true, comissao_pct = 0.05, parte_sinal = 0.7, coordenacao_modo = 'nenhuma', comissao_meses_max = null
 where empreendimento_id = (select v::uuid from ctx where k = 'emp');
set session_replication_role = replica;
create or replace function pg_temp.prop(cod text, plano jsonb, sinal_pct numeric, vezes int) returns uuid language plpgsql as $$
declare v_id uuid; u uuid; p numeric;
begin
  select id into u from unidades where numero = 'QD01LT01' and empreendimento_id = (select v::uuid from ctx where k = 'emp');
  p := 800000 * (1 - coalesce((plano ->> 'desconto')::numeric, 0));
  insert into propostas (codigo, empreendimento_id, unidade_id, tabela_id, data_proposta, status, series, plano)
  values (cod, (select v::uuid from ctx where k = 'emp'), u, (select v::uuid from ctx where k = 'tab'), current_date, 'rascunho',
          jsonb_build_array(jsonb_build_object('qtd', vezes, 'periodicidade', 'Sinal', 'vencimento', current_date, 'valor', round(p * sinal_pct / vezes, 2)),
                            jsonb_build_object('qtd', 180, 'periodicidade', 'Mensais', 'vencimento', current_date + 200, 'valor', 7000)),
          plano) returning id into v_id;
  return v_id;
end $$;
insert into ctx select 'p1', pg_temp.prop('T120-1', '{"plano_id":"180x","desconto":0,"sinal_pct":0.075,"sinal_vezes":6,"qtds":[180],"juros_am":0.006434}', 0.075, 6)::text;
insert into ctx select 'p2', pg_temp.prop('T120-2', '{"plano_id":"180x","desconto":0,"sinal_pct":0.05,"sinal_vezes":6,"qtds":[180],"juros_am":0.006434}', 0.05, 6)::text;
insert into ctx select 'p3', pg_temp.prop('T120-3', '{"plano_id":"180x","desconto":0,"sinal_pct":0.075,"sinal_vezes":6,"qtds":[180],"juros_am":0.005}', 0.075, 6)::text;
insert into ctx select 'p4', pg_temp.prop('T120-4', '{"plano_id":"180x","desconto":0.1,"sinal_pct":0.075,"sinal_vezes":6,"qtds":[180],"juros_am":0.006434}', 0.075, 6)::text;
insert into ctx select 'p5', pg_temp.prop('T120-5', '{"plano_id":"180x","desconto":0,"sinal_pct":0.075,"sinal_vezes":6,"qtds":[200],"juros_am":0.006434}', 0.075, 6)::text;
insert into ctx select 'p6', pg_temp.prop('T120-6', '{"plano_id":"180x","desconto":0,"sinal_pct":0.075,"sinal_vezes":6,"qtds":[180],"juros_am":0.006434}', 0.03, 6)::text;
set session_replication_role = origin;
create or replace function pg_temp.reg(k text) returns jsonb language sql as $$ select regras_proposta_lote((select v::uuid from ctx where ctx.k = reg.k)) $$;

insert into r(teste, ok) select 'Dentro do plano: aprovação automática, comissão sobre o valor do lote',
  (select x ->> 'alcada' = 'automatica' and (x ->> 'comissao')::numeric = 40000 and (x ->> 'valor')::numeric = 800000 and x ->> 'pv_pct' is null from pg_temp.reg('p1') x);
insert into r(teste, ok) select 'Sinal abaixo do mínimo: Sec. Vendas', (select x ->> 'alcada' = 'vendas' and x -> 'motivos' ? 'sinal abaixo do mínimo' from pg_temp.reg('p2') x);
insert into r(teste, ok) select 'Juros abaixo do plano: administrador', (select x ->> 'alcada' = 'admin' from pg_temp.reg('p3') x);
insert into r(teste, ok) select 'Desconto acima do plano: administrador', (select x ->> 'alcada' = 'admin' and x -> 'motivos' ? 'desconto acima do plano' from pg_temp.reg('p4') x);
insert into r(teste, ok) select 'Prazo maior que o do plano: Sec. Vendas', (select x ->> 'alcada' = 'vendas' and x -> 'motivos' ? 'prazo maior que o do plano' from pg_temp.reg('p5') x);
insert into r(teste, ok) select 'Sinal que não bate com a escolha: administrador', (select x ->> 'alcada' = 'admin' and x -> 'motivos' ? 'parcelas do sinal não batem com o plano' from pg_temp.reg('p6') x);
update comercial set comissao_meses_max = 2 where empreendimento_id = (select v::uuid from ctx where k = 'emp');
insert into r(teste, ok) select 'Prazo da comissão curto: sinal não cobre, vai para a Sec. Vendas',
  (select x ->> 'alcada' = 'vendas' and not (x ->> 'comissao_coberta')::boolean from pg_temp.reg('p1') x);

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
