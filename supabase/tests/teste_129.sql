-- Testes da 129 (limite por pasta, aprovação sem Pix, Pix opcional e dados sincronizados, por empreendimento).
-- Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
\pset tuples_only on
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000129001', 'admin-129@teste'), ('00000000-0000-0000-0000-000000129002', 'corretor-129@teste') on conflict do nothing;
insert into public.imobiliarias (id, nome) values ('12912912-0000-0000-0000-000000000001', 'Imob 129') on conflict do nothing;
insert into public.perfis (user_id, email, nome, papel, imobiliaria_id) values
  ('00000000-0000-0000-0000-000000129001', 'admin-129@teste', 'Admin 129', 'admin', null),
  ('00000000-0000-0000-0000-000000129002', 'corretor-129@teste', 'Corretor 129', 'corretor', '12912912-0000-0000-0000-000000000001') on conflict do nothing;
create temp table r (n serial, teste text, ok boolean);
create temp table ctx (k text primary key, v text);
grant all on r, ctx to anon, authenticated; grant usage on sequence r_n_seq to anon, authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

insert into r(teste, ok) select 'Funções internas fechadas (limite, Pix exigido) e do administrador fechadas para visitantes',
  not has_function_privilege('authenticated', 'public.negociacoes_limite_pasta()', 'execute')
  and not has_function_privilege('authenticated', 'public.pix_exigido(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.aprovar_pasta_sem_pix(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.alterar_imobiliaria_pasta(uuid, uuid, uuid, text)', 'execute');
insert into r(teste, ok) select 'Corretor não grava a aprovação sem Pix direto na tabela',
  not has_column_privilege('authenticated', 'public.pastas', 'aprovada_sem_pix_em', 'update');

-- segundo empreendimento, para provar que a regra é por empreendimento
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-000000129001');
insert into ctx select 'dh', empreendimento_padrao()::text;
insert into ctx select 'te', (salvar_empreendimento(null, 'Teste 129', 'teste129', 'T9', true, 5)).id::text;
reset role;
insert into unidades (numero, andar, posicao, status, area_privativa, empreendimento_id)
select (900 + f)::text, 9, f, 'disponivel', 50, (select v::uuid from ctx where k = 'te') from generate_series(1, 4) f;

insert into r(teste, ok) select 'Pix opcional no Duo Haus e obrigatório nos outros empreendimentos',
  (select pix_obrigatorio from config where empreendimento_id = (select v::uuid from ctx where k = 'dh')) = false
  and (select pix_obrigatorio from config where empreendimento_id = (select v::uuid from ctx where k = 'te')) = true;

-- pastas aprovadas nos dois empreendimentos (gravadas direto, sem os gatilhos que recalculam o status)
set session_replication_role = replica;
insert into pastas (id, comprador_telefone, comprador_email, comprador_profissao, comprador_nome, comprador_cpf, imobiliaria_id, criado_por_id, empreendimento_id, status, codigo_aprovacao)
values ('12912912-0000-0000-0000-0000000000a1', '62999990000', 'c1@teste.com', 'Engenheiro', 'Comprador Um Teste', '99912900001', '12912912-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000129002', (select v::uuid from ctx where k = 'dh'), 'aprovada', 'DH-PA-129'),
       ('12912912-0000-0000-0000-0000000000a2', '62999990000', 'c2@teste.com', 'Engenheiro', 'Comprador Dois Teste', '99912900002', '12912912-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000129002', (select v::uuid from ctx where k = 'te'), 'aprovada', 'T9-PA-129');
set session_replication_role = origin;
insert into r(teste, ok) select 'Pix exigido segue o empreendimento da pasta',
  pix_exigido('12912912-0000-0000-0000-0000000000a1') = false and pix_exigido('12912912-0000-0000-0000-0000000000a2') = true;

update config set limite_unidades_pasta = 2 where empreendimento_id = (select v::uuid from ctx where k = 'dh');
update config set limite_unidades_pasta = null where empreendimento_id = (select v::uuid from ctx where k = 'te');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-000000129001');
do $$
declare pa uuid := '12912912-0000-0000-0000-0000000000a1'; u unidades; k int := 0; ok3 boolean := false;
begin
  for u in select * from unidades where status = 'disponivel' and empreendimento_id = empreendimento_padrao() order by numero limit 3 loop
    k := k + 1;
    begin
      perform alterar_status(p_unidade_id => u.id, p_status => 'reservada', p_versao => u.versao, p_pasta => pa);
    exception when others then
      ok3 := (k = 3 and sqlerrm = 'LIMITE_UNIDADES_PASTA');
    end;
  end loop;
  insert into r(teste, ok) values ('Duo Haus com limite 2: reserva 2 unidades e a 3ª é barrada', ok3
    and (select count(*) from negociacoes where pasta_id = pa and ativa) = 2);
end $$;
reset role;
-- no outro empreendimento (sem limite) a pasta leva 3 unidades: a reserva é feita direto, sem o fluxo de tela
do $$
declare pa uuid := '12912912-0000-0000-0000-0000000000a2'; u unidades; erro text := null;
begin
  for u in select * from unidades where numero::int between 901 and 903 and status = 'disponivel'
             and empreendimento_id = (select v::uuid from ctx where k = 'te') loop
    begin
      insert into negociacoes (unidade_id, pasta_id, ativa) values (u.id, pa, true);
    exception when others then erro := sqlerrm;
    end;
  end loop;
  insert into r(teste, ok) values ('Empreendimento sem limite aceita 3 unidades na mesma pasta (o limite do Duo Haus não vale nele)',
    erro is null and (select count(*) from negociacoes where pasta_id = pa and ativa) = 3);
end $$;

-- aprovação sem Pix: só o administrador; código no padrão do empreendimento
insert into pastas (id, comprador_telefone, comprador_email, comprador_profissao, comprador_nome, comprador_cpf, imobiliaria_id, criado_por_id, empreendimento_id, status)
values ('12912912-0000-0000-0000-0000000000a3', '62999990000', 'c3@teste.com', 'Engenheiro', 'Comprador Tres Teste', '99912900003', '12912912-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000129002', (select v::uuid from ctx where k = 'te'), 'incompleta');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-000000129002');
insert into r(teste, ok) select 'Corretor não aprova sem Pix', pg_temp.tenta($q$select aprovar_pasta_sem_pix('12912912-0000-0000-0000-0000000000a3', 'teste')$q$, 'SEM_PERMISSAO');
select pg_temp.como('00000000-0000-0000-0000-000000129001');
insert into r(teste, ok) select 'Administrador precisa informar o motivo', pg_temp.tenta($q$select aprovar_pasta_sem_pix('12912912-0000-0000-0000-0000000000a3', ' ')$q$, 'MOTIVO_OBRIGATORIO');
select aprovar_pasta_sem_pix('12912912-0000-0000-0000-0000000000a3', 'Pix combinado por fora') \g /dev/null
reset role;
insert into r(teste, ok) select 'Aprovada sem Pix: fica aprovada, com código da sequência do empreendimento (T9-PA-…) e histórico',
  (select status = 'aprovada' and codigo_aprovacao like 'T9-PA-%' and aprovada_sem_pix_motivo = 'Pix combinado por fora'
     from pastas where id = '12912912-0000-0000-0000-0000000000a3')
  and exists (select 1 from historico_pastas where pasta_id = '12912912-0000-0000-0000-0000000000a3' and acao = 'Aprovada sem Pix pelo administrador');
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-000000129001');
select desfazer_aprovacao_sem_pix('12912912-0000-0000-0000-0000000000a3') \g /dev/null
reset role;
insert into r(teste, ok) select 'Desfazer a aprovação sem Pix volta a pasta para a análise normal',
  (select aprovada_sem_pix_em is null and status <> 'aprovada' from pastas where id = '12912912-0000-0000-0000-0000000000a3');

insert into r(teste, ok) select 'Rótulos e leitura de estado civil e regime (dados sincronizados)',
  rotulo_estado_civil('casado') is not null and estado_civil_do_texto(rotulo_estado_civil('casado')) = 'casado'
  and regime_do_texto(rotulo_regime('comunhao_parcial')) = 'comunhao_parcial';

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
