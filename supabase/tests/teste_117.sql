-- Testes da 117 (mudanças 049–062 do Duo Haus dentro da v2). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
create temp table r (n serial, teste text, ok boolean);
create or replace function pg_temp.def(f text) returns text language sql as $$ select pg_get_functiondef(f::regprocedure) $$;

insert into r(teste, ok) select 'Só existe a pv_proposta da v2 (tabela e data)',
  (select count(*) = 1 from pg_proc where proname = 'pv_proposta')
  and exists (select 1 from pg_proc where proname = 'pv_proposta' and pronargs = 5);

-- comissão da coordenação entra no cálculo
update tabelas_preco set vigente_desde = now() - interval '30 days';
update comercial set comissao_pct = 0.05, coordenacao_pct = 0 where empreendimento_id = empreendimento_padrao();
create temp table c0 as select (pv_proposta(id, '[]', null, null, '2026-11-21') ->> 'comissao')::numeric v from unidades where numero = '1704' and empreendimento_id = empreendimento_padrao();
update comercial set coordenacao_pct = 0.005 where empreendimento_id = empreendimento_padrao();
insert into r(teste, ok) select 'Comissão soma imobiliária (5%) + coordenação (0,5%)',
  (select abs((pv_proposta(id, '[]', null, null, '2026-11-21') ->> 'comissao')::numeric - round((select v from c0) * 0.055 / 0.05, 2)) <= 0.02 from unidades where numero = '1704' and empreendimento_id = empreendimento_padrao());

insert into r(teste, ok) select 'Envio: proposta conjunta vai pelo grupo, espelho marca "Proposta enviada" e tabela vigente',
  position('PROPOSTA_EM_GRUPO' in pg_temp.def('public.enviar_proposta(uuid)')) > 0
  and position('marcar_proposta_enviada' in pg_temp.def('public.enviar_proposta(uuid)')) > 0
  and position('TABELA_ENCERRADA' in pg_temp.def('public.enviar_proposta(uuid)')) > 0;
insert into r(teste, ok) select 'Envio do grupo confere tabela vigente e empreendimento da pasta',
  position('TABELA_ENCERRADA' in pg_temp.def('public.enviar_grupo(uuid)')) > 0
  and position('PASTA_DE_OUTRO_EMPREENDIMENTO' in pg_temp.def('public.enviar_grupo(uuid)')) > 0;
insert into r(teste, ok) select 'Nenhuma função lê os parâmetros comerciais fixos no id 1',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public' and p.prokind = 'f' and pg_get_functiondef(p.oid) ~* '\y(comercial|config)\s+where\s+id\s*=\s*1\y');
insert into r(teste, ok) select 'Contraproposta usa a tabela da proposta',
  position('v.tabela_id, v.data_proposta' in pg_temp.def('public.contrapropor(uuid, jsonb, text)')) > 0
  and position('v.tabela_id, v.data_proposta' in pg_temp.def('public.contrapropor_grupo(uuid, jsonb, text)')) > 0;

-- PJ com 2º representante: documento do 2º só é exigido quando ele existe
insert into imobiliarias (id, nome) values ('cdcdcdcd-1170-0000-0000-000000000001', 'Imob 117') on conflict do nothing;
set session_replication_role = replica;  -- grava direto, sem as validações de cadastro
insert into pastas (comprador_nome, comprador_cpf, tipo_pessoa, estado_civil, imobiliaria_id, empreendimento_id, codigo, empresa_razao_social, empresa_cnpj)
values ('PJ 117', '52998224725', 'pj', 'solteiro', 'cdcdcdcd-1170-0000-0000-000000000001', empreendimento_padrao(), 'T-117', 'Empresa 117 Ltda', '11222333000181');
set session_replication_role = origin;
create temp table falt as select recalcular_pasta((select id from pastas where comprador_nome = 'PJ 117')) s;
insert into r(teste, ok) select 'Recalcular pasta PJ sem 2º representante funciona', (select s in ('incompleta', 'pronta') from falt);
insert into r(teste, ok) select 'Recalcular considera o 2º representante e o Pix do empreendimento',
  position('representante2' in pg_temp.def('public.recalcular_pasta(uuid)')) > 0
  and position('pix_integrado(p_pasta)' in pg_temp.def('public.recalcular_pasta(uuid)')) > 0;

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
