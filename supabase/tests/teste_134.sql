-- Testes da 134 (incorporadoras / multi-tenant e módulos por contrato). Banco local, depois de todas as migrações.
-- A = incorporadora principal (com a base de testes das pastas); B = incorporadora nova, criada pelo Console.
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
create temp table ctx (k text primary key, v text);
grant all on r, ctx to anon, authenticated; grant usage on sequence r_n_seq to anon, authenticated;
create or replace function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

-- ---------------------------------------------------------------- preparação (como o Console faria)
insert into ctx select 'incA', public.incorporadora_padrao()::text;
insert into ctx select 'empA', (select id from empreendimentos where incorporadora_id = public.incorporadora_padrao() order by ordem, criado_em limit 1)::text;
insert into ctx select 'slugA', (select slug from empreendimentos where id = (select v::uuid from ctx where k = 'empA'));
insert into ctx select 'siglaA', (select sigla from empreendimentos where id = (select v::uuid from ctx where k = 'empA'));
insert into ctx select 'admA', (select user_id from perfis where papel = 'admin' and incorporadora_id = public.incorporadora_padrao() limit 1)::text;
insert into ctx select 'pastaA', (select id from pastas order by criada_em limit 1)::text;
insert into ctx select 'statusA', (select status::text || '|' || coalesce(codigo_aprovacao, '') from pastas where id = (select v::uuid from ctx where k = 'pastaA'));
insert into ctx select 'unidA', (select id from unidades where empreendimento_id = (select v::uuid from ctx where k = 'empA') and status = 'disponivel' order by numero limit 1)::text;
insert into ctx select 'imobA', (select id from imobiliarias where incorporadora_id = public.incorporadora_padrao() limit 1)::text;
insert into ctx select 'incB', public.console_salvar_incorporadora('beta', 'Incorporadora Beta')::text;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b1', 'admin@beta.teste') on conflict do nothing;
insert into vinculos (user_id, email, nome, papel, incorporadora_id)
values ('00000000-0000-0000-0000-0000000000b1', 'admin@beta.teste', 'Admin Beta', 'admin', (select v::uuid from ctx where k = 'incB'));

insert into r(teste, ok) select 'Funções do Console fechadas para usuários',
  not has_function_privilege('authenticated', 'public.console_salvar_incorporadora(text, text, text, text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.console_ajustar_modulo(uuid, uuid, text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.sincronizar_modulos(uuid)', 'execute');
insert into r(teste, ok) select 'Dados existentes ficaram na incorporadora principal',
  (select count(*) = 0 from empreendimentos where incorporadora_id is null) and (select count(*) = 0 from perfis where incorporadora_id is null);
insert into r(teste, ok) select 'Perfil com imobiliária de outra incorporadora é recusado',
  pg_temp.tenta(format($$update vinculos set imobiliaria_id = %L, papel = 'corretor' where user_id = '00000000-0000-0000-0000-0000000000b1'$$,
                       (select v from ctx where k = 'imobA')), 'IMOBILIARIA_DE_OUTRA_INCORPORADORA');

create temp table visto (tabela text, n bigint);
create temp table regras as select * from incorporadora_regras where to_regclass('public.' || tabela) is not null;
grant all on visto, regras to authenticated;

-- ---------------------------------------------------------------- administrador da B
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
insert into ctx select 'criouB', (not pg_temp.tenta(format($$select salvar_empreendimento(null, 'Beta Residence', 'beta-residence', %L, true, 1)$$, (select v from ctx where k = 'siglaA')), 'x'))::text;
insert into r(teste, ok) select 'B cria o próprio empreendimento (mesma sigla da A é aceita)',
  (select v = 'true' from ctx where k = 'criouB') and exists (select 1 from empreendimentos where slug = 'beta-residence');
insert into ctx select 'empB', (select id from empreendimentos where slug = 'beta-residence')::text;
insert into r(teste, ok) select 'Empreendimento da B nasce com config própria, sem logo nem nome da A',
  (select count(*) = 1 from config where empreendimento_id = (select v::uuid from ctx where k = 'empB'))
  and (select nome_empreendimento = 'Beta Residence' and logo_url is null from config where empreendimento_id = (select v::uuid from ctx where k = 'empB'));
insert into r(teste, ok) select 'B vê só o próprio empreendimento',
  (select count(*) = 1 from empreendimentos) and (select count(*) = 0 from empreendimentos where id = (select v::uuid from ctx where k = 'empA'));
select set_config('request.headers', json_build_object('x-empreendimento', (select v from ctx where k = 'slugA'))::text, false);
insert into r(teste, ok) select 'Endereço de empreendimento da A não leva B para a A',
  empreendimento_atual() = (select v::uuid from ctx where k = 'empB');
select set_config('request.headers', '', false);
insert into r(teste, ok) select 'B não vê pastas, unidades, propostas, imobiliárias nem usuários da A',
  (select count(*) = 0 from pastas) and (select count(*) = 0 from unidades where empreendimento_id = (select v::uuid from ctx where k = 'empA'))
  and (select count(*) = 0 from propostas) and (select count(*) = 0 from imobiliarias) and (select count(*) = 1 from perfis);
insert into r(teste, ok) select 'B não lê a configuração nem os dados comerciais da A',
  (select count(*) = 0 from config where empreendimento_id = (select v::uuid from ctx where k = 'empA'))
  and comercial_de((select v::uuid from ctx where k = 'empA')) is null;
insert into r(teste, ok) select 'B não abre a pasta da A pelas funções do sistema',
  not pode_ver_pasta((select v::uuid from ctx where k = 'pastaA'));
insert into r(teste, ok) select 'B não aprova pasta da A',
  pg_temp.tenta(format($$select aprovar_pasta_sem_pix(%L, 'teste')$$, (select v from ctx where k = 'pastaA')), '');
insert into r(teste, ok) select 'B não muda status de unidade da A',
  pg_temp.tenta(format($$select alterar_status(%L, 'reservada', 1, 'teste', null, null, null, null, null, null)$$, (select v from ctx where k = 'unidA')), '');
insert into r(teste, ok) select 'B não grava unidade no empreendimento da A',
  pg_temp.tenta(format($$insert into unidades (empreendimento_id, numero, andar, posicao, status) values (%L, '9999', 99, 1, 'disponivel')$$, (select v from ctx where k = 'empA')), '');
insert into r(teste, ok) select 'B não altera o empreendimento da A',
  pg_temp.tenta(format($$select salvar_empreendimento(%L, 'Tomado', 'tomado', 'TM', true, 1)$$, (select v from ctx where k = 'empA')), '');
insert into r(teste, ok) select 'B não lê documentos da A para a leitura com IA',
  pg_temp.tenta(format($$select documentos_para_leitura(%L)$$, (select v from ctx where k = 'pastaA')), 'SEM_PERMISSAO');

-- varredura: em todas as tabelas com dono, B só enxerga linhas da B

do $$
declare t text;
begin
  for t in select tabela from regras loop
    begin
      execute format('insert into visto select %L, count(*) from public.%I', t, t);
    exception when insufficient_privilege then insert into visto values (t, 0);
    end;
  end loop;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);
create temp table esperado (tabela text, n bigint);
do $$
declare g record; v_b uuid := (select v::uuid from ctx where k = 'incB');
begin
  for g in select * from incorporadora_regras where to_regclass('public.' || tabela) is not null loop
    if g.kind = 'inc' then
      -- modelos e feriados comuns (sem dono) podem ser lidos por todas
      execute format('insert into esperado select %L, count(*) from public.%I where %I = $1 or (%L and %I is null)', g.tabela, g.tabela, g.col, g.comum_leitura, g.col) using v_b;
    elsif g.kind = 'modelo' then
      insert into esperado select g.tabela, count(*) from crono_modelo_tarefas t join crono_modelos m on m.id = t.modelo_id where m.incorporadora_id is null or m.incorporadora_id = v_b;
    elsif g.kind = 'emp' then
      execute format('insert into esperado select %L, count(*) from public.%I t join public.empreendimentos e on e.id = t.%I where e.incorporadora_id = $1', g.tabela, g.tabela, g.col) using v_b;
    else
      insert into esperado values (g.tabela, 0);  -- a B não tem linhas filhas
    end if;
  end loop;
end $$;
-- tabelas que já tinham regra própria mais fechada podem mostrar menos (nunca mais)
insert into r(teste, ok) select 'Varredura conferiu todas as tabelas com dono (' || (select count(*) from visto) || ')',
  (select count(*) from visto) = (select count(*) from regras) and (select count(*) from visto) > 50;
insert into r(teste, ok) select 'Varredura: nenhuma tabela mostra linha da A para a B ('
    || coalesce((select string_agg(v.tabela || ' ' || v.n || '>' || e.n, ', ') from visto v join esperado e using (tabela) where v.n > e.n), 'todas ok') || ')',
  not exists (select 1 from visto v join esperado e using (tabela) where v.n > e.n);
insert into r(teste, ok) select 'Pasta da A intacta depois das tentativas da B',
  (select status::text || '|' || coalesce(codigo_aprovacao, '') from pastas where id = (select v::uuid from ctx where k = 'pastaA'))
  = (select v from ctx where k = 'statusA')
  and (select status::text from unidades where id = (select v::uuid from ctx where k = 'unidA')) = 'disponivel';

-- ---------------------------------------------------------------- administrador da A continua normal
set role authenticated;
select pg_temp.como((select v from ctx where k = 'admA'));
insert into r(teste, ok) select 'A continua vendo as próprias pastas e não vê a B',
  (select count(*) > 0 from pastas) and (select count(*) = 0 from empreendimentos where id = (select v::uuid from ctx where k = 'empB'));

-- ---------------------------------------------------------------- visitante (sem login) pelo endereço da B
select pg_temp.como('');
select set_config('request.headers', json_build_object('x-incorporadora', 'beta')::text, false);
set role anon;
insert into r(teste, ok) select 'Visitante no endereço da B vê só empreendimentos da B',
  (select count(*) = 0 from empreendimentos where incorporadora_id <> (select v::uuid from ctx where k = 'incB'));
reset role;
select set_config('request.headers', '', false);

-- ---------------------------------------------------------------- módulos por contrato
select console_definir_plano((select v::uuid from ctx where k = 'empB'), 'essencial');
insert into r(teste, ok) select 'Plano Essencial: propostas, leads e funil desligados; pastas e portal mantidos',
  (select not modulo_propostas and not coalesce(modulo_leads, false) and not modulo_funil
          and 'pastas' = any (modulos_contratados) and not ('propostas' = any (modulos_contratados))
     from config where empreendimento_id = (select v::uuid from ctx where k = 'empB'));
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
update config set modulo_propostas = true, modulo_meeting = true where empreendimento_id = (select v::uuid from ctx where k = 'empB');
update config set modulo_portal = false where empreendimento_id = (select v::uuid from ctx where k = 'empB');
update config set modulos_contratados = array['leads'] where empreendimento_id = (select v::uuid from ctx where k = 'empB');
insert into r(teste, ok) select 'Administrador não liga módulo fora do contrato, mas desliga o contratado',
  (select not modulo_propostas and not modulo_meeting and not modulo_portal from config where empreendimento_id = (select v::uuid from ctx where k = 'empB'));
insert into r(teste, ok) select 'Administrador não altera a lista de módulos contratados',
  (select not ('leads' = any (modulos_contratados)) from config where empreendimento_id = (select v::uuid from ctx where k = 'empB'));
insert into r(teste, ok) select 'Cronograma e Gestão liberados pela plataforma',
  (minha_incorporadora() -> 'modulos') ? 'cronograma' and (minha_incorporadora() -> 'modulos') ? 'gestao';
reset role;
select set_config('request.jwt.claim.sub', '', false);
select console_ajustar_modulo((select v::uuid from ctx where k = 'incB'), (select v::uuid from ctx where k = 'empB'), 'propostas', true);
insert into r(teste, ok) select 'Ajuste do empreendimento libera Propostas e já liga a chave',
  (select modulo_propostas and 'propostas' = any (modulos_contratados) from config where empreendimento_id = (select v::uuid from ctx where k = 'empB'));
select console_ajustar_modulo((select v::uuid from ctx where k = 'incB'), null, 'propostas', false);
select console_ajustar_modulo((select v::uuid from ctx where k = 'incB'), (select v::uuid from ctx where k = 'empB'), 'propostas', true);  -- 143: o da empresa inteira retira os anteriores
insert into r(teste, ok) select 'Ajuste do empreendimento vence o da incorporadora',
  (select modulo_propostas from config where empreendimento_id = (select v::uuid from ctx where k = 'empB'));
select console_ajustar_modulo((select v::uuid from ctx where k = 'incB'), (select v::uuid from ctx where k = 'empB'), 'propostas', null);
insert into r(teste, ok) select 'Sem o ajuste do empreendimento, vale o da incorporadora (desligado)',
  (select not modulo_propostas and not ('propostas' = any (modulos_contratados)) from config where empreendimento_id = (select v::uuid from ctx where k = 'empB'));
select console_ajustar_modulo((select v::uuid from ctx where k = 'incB'), null, 'cronograma', false);
set role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
insert into r(teste, ok) select 'Cronograma desligado para a incorporadora',
  not ((minha_incorporadora() -> 'modulos') ? 'cronograma');
reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into r(teste, ok) select 'Console recusa empreendimento de outra incorporadora no ajuste',
  pg_temp.tenta(format($$select console_ajustar_modulo(%L, %L, 'leads', true)$$, (select v from ctx where k = 'incB'), (select v from ctx where k = 'empA')), 'EMPREENDIMENTO_DE_OUTRA_INCORPORADORA');
insert into r(teste, ok) select 'Empreendimentos da A seguem no plano Completo, com tudo contratado',
  (select bool_and(e.plano = 'completo' and 'leads' = any (c.modulos_contratados)) from empreendimentos e join config c on c.empreendimento_id = e.id
    where e.incorporadora_id = (select v::uuid from ctx where k = 'incA'));

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
