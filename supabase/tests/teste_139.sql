-- Testes da 139 (travas entre incorporadoras). Banco local, depois de todas as migrações.
-- Parte 1 vale para o futuro: falha se nascer tabela, função ou depósito de arquivos sem a regra de incorporadora.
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
create or replace function pg_temp.c(p text) returns uuid language sql as $$ select v::uuid from ctx where k = p; $$;
grant execute on function pg_temp.c(text) to authenticated;
create or replace function pg_temp.tenta(sql text, esperado text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return sqlerrm like '%' || esperado || '%'; end $$;

-- ================================================================ 1. varredura da estrutura
-- Tabelas sem dono de propósito: catálogos do sistema e tabelas internas. Tabela nova entra em
-- incorporadora_regras (com o gatilho e as regras) ou, se for mesmo comum a todas, nesta lista.
create temp table comuns (t text primary key);
insert into comuns values ('d4sign_chamadas'), ('d4sign_conta'), ('incorporadora_escolhida'), ('incorporadora_regras'), ('incorporadoras'), ('indices'), ('indices_fontes'),
  ('modulos'), ('modulos_ajustes'), ('plano_modulos'), ('planos'), ('precos_tipo'), ('sugestoes_config'), ('tabelas_series'),
  ('tabelas_venda'), ('tipos_documento');
create temp table sem_regra as
  select c.relname::text as t from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname not in (select t from comuns)
     and (not c.relrowsecurity
          or not exists (select 1 from incorporadora_regras i where i.tabela = c.relname)
          or not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'guarda_incorporadora' and g.tgenabled <> 'D')
          or not exists (select 1 from pg_policy p where p.polrelid = c.oid and not p.polpermissive and p.polcmd = 'r'));
insert into r(teste, ok) select 'Toda tabela tem a regra de incorporadora (' || coalesce((select string_agg(t, ', ') from sem_regra), 'todas ok') || ')',
  not exists (select 1 from sem_regra);
insert into r(teste, ok) select 'Tabelas comuns: usuário só lê, nunca grava (' || coalesce(string_agg(distinct tablename, ', '), 'todas ok') || ')', count(*) = 0
  from pg_policies where schemaname = 'public' and tablename in (select t from comuns) and cmd <> 'SELECT';
insert into r(teste, ok) select 'Visões respeitam as regras de quem consulta (' || coalesce(string_agg(relname, ', '), 'todas ok') || ')', count(*) = 0
  from pg_class where relnamespace = 'public'::regnamespace and relkind in ('v', 'm')
   and not coalesce(reloptions::text like '%security_invoker=true%', false);

-- Funções que rodam com poder total, abertas a usuários e que recebem código de registro: ou conferem o dono no próprio
-- texto, ou estão nesta lista porque só GRAVAM em tabela com o gatilho guarda_incorporadora (que barra), ou são da própria regra.
create temp table revisadas (f text primary key);
insert into revisadas values
  ('aceitar_contraproposta'), ('acesso_empreendimento'), ('acesso_pasta'), ('adicionar_horarios_treinamento'),
  ('ajustar_limite_horario'), ('ajustar_treinamento'), ('alterar_imobiliaria_pasta'), ('alterar_status'),
  ('analisar_documento'), ('analisar_grupo'), ('analisar_proposta'), ('aprovar_pasta_sem_pix'), ('aprovar_solicitacao'),
  ('assumir_lead'), ('ativar_empreendimento'), ('ativar_tabela'), ('atribuir_corretor'), ('atribuir_proposta'),
  ('bloquear_empreendimento'), ('cancelar_agendamento'), ('cancelar_cliente_rodada'), ('cancelar_contrato'),
  ('cancelar_inscricao_treinamento'), ('cliente_desistiu'), ('conferir_pagamento'), ('confirmar_cliente_rodada'),
  ('confirmar_devolucao_pix'), ('contrapropor'), ('contrapropor_grupo'), ('crono_criar'), ('crono_gravar_base'),
  ('crono_salvar_previsao'), ('definir_convite_rodada'), ('definir_item_tabela'), ('definir_responsavel_imobiliaria'),
  ('definir_tipo_empreendimento'), ('desfazer_aprovacao_sem_pix'), ('editar_cliente_rodada'), ('editar_item_portal'),
  ('editar_participante'), ('enviar_grupo'), ('enviar_proposta'), ('enviar_versao_contrato'), ('excluir_rodada'),
  ('excluir_tabela'), ('gestao_fechar_fotografia'), ('gestao_nova_fotografia'), ('gravar_leitura_ia'), ('importar_tabela'),
  ('incluir_participante'), ('iniciar_confeccao'), ('inscrever_treinamento'), ('marcar_presenca'), ('mover_etapa'),
  ('mover_lead'), ('mover_na_fila'), ('precificar_por_classificacao'), ('presenca_treinamento'), ('proximo_codigo'),
  ('pv_proposta'), ('reabrir_proposta'), ('reajustar_tabela'), ('recusar_solicitacao'), ('redistribuir_lead'),
  ('registrar_contato_lead'), ('registrar_contrato'), ('registrar_documento'), ('registrar_download'), ('remover_da_fila'),
  ('remover_horario_treinamento'), ('remover_inscricao'), ('remover_item_portal'), ('reservar_pela_fila'),
  ('responder_sugestao'), ('retirar_do_grupo'), ('salvar_captacoes'), ('salvar_dados_contrato'),
  ('salvar_dados_imobiliaria'), ('salvar_dados_login'), ('salvar_dados_tabela'), ('salvar_empreendimento'),
  ('salvar_meeting'), ('salvar_rodada'), ('salvar_vitrine'), ('simular_pagamento_pix'), ('sorteio_ausente'),
  ('submeter_pasta'), ('validar_contrato'), ('vincular_pasta_lead'), ('vincular_unidade');
create temp table sem_dono as
  select p.proname::text as f from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prorettype <> 'trigger'::regtype
     and has_function_privilege('authenticated', p.oid, 'execute')
     and pg_get_function_identity_arguments(p.oid) ~ 'uuid'
     and p.prosrc !~ '(_da_minha|emp_visivel|incorporadora_atual|empreendimento_atual\(\)|pode_usar_empreendimento|pode_ver_pasta|pode_ver_lead|tenho_papel_em|vinculos)'
     and p.proname not in (select f from revisadas);
insert into r(teste, ok) select 'Função nova que recebe código de registro confere a incorporadora (' || coalesce((select string_agg(distinct f, ', ') from sem_dono), 'todas ok') || ')',
  not exists (select 1 from sem_dono);
insert into r(teste, ok) select 'Arquivos: nenhuma regra libera depósito só pelo perfil (' || coalesce(string_agg(policyname, ', '), 'todas ok') || ')', count(*) = 0
  from pg_policies where schemaname = 'storage' and policyname not in ('marca_envio', 'sugestoes_print_envio', 'sugestoes_print_leitura')
   and coalesce(qual, '') || coalesce(with_check, '') !~ '(pode_ler_arquivo|pode_enviar_arquivo|pode_acessar_arquivo|convite_liberado)';

-- ================================================================ 2. duas incorporadoras de verdade
insert into ctx select 'incA', incorporadora_padrao()::text;
insert into ctx select 'empA', (select id from empreendimentos where incorporadora_id = pg_temp.c('incA') order by ordem, criado_em limit 1)::text;
insert into ctx select 'pastaA', (select id from pastas order by criada_em limit 1)::text;
insert into ctx select 'imobA', (select imobiliaria_id from pastas where id = pg_temp.c('pastaA'))::text;
insert into ctx select 'tabA', tabela_vigente(pg_temp.c('empA'))::text;
insert into ctx select 'unidA', (select unidade_id from tabelas_preco_itens where tabela_id = pg_temp.c('tabA') limit 1)::text;
insert into ctx select 'treinA', (select id from treinamentos where incorporadora_id = pg_temp.c('incA') limit 1)::text;
insert into ctx select 'incB', console_salvar_incorporadora('beta139', 'Beta 139')::text;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000001391', 'adm-a@139'), ('00000000-0000-0000-0000-000000001392', 'adm-b@139'),
  ('00000000-0000-0000-0000-000000001393', 'duas@139'), ('00000000-0000-0000-0000-000000001394', 'corretor-a@139');
insert into vinculos (user_id, email, nome, papel, incorporadora_id, imobiliaria_id) values
  ('00000000-0000-0000-0000-000000001391', 'adm-a@139', 'Adm A', 'admin', pg_temp.c('incA'), null),
  ('00000000-0000-0000-0000-000000001392', 'adm-b@139', 'Adm B', 'admin', pg_temp.c('incB'), null),
  ('00000000-0000-0000-0000-000000001393', 'duas@139', 'Duas', 'admin', pg_temp.c('incA'), null),
  ('00000000-0000-0000-0000-000000001394', 'corretor-a@139', 'Corretor A', 'corretor', pg_temp.c('incA'), pg_temp.c('imobA'));
insert into vinculos (user_id, email, nome, papel, incorporadora_id, criado_em) values
  ('00000000-0000-0000-0000-000000001393', 'duas@139', 'Duas', 'vendas', pg_temp.c('incB'), now() - interval '1 year');
insert into empreendimentos (slug, sigla, nome, incorporadora_id) values ('beta-139', 'B139', 'Beta 139', pg_temp.c('incB'));
insert into ctx select 'empB', (select id from empreendimentos where slug = 'beta-139')::text;
insert into ctx select 'rodA', gen_random_uuid()::text;
insert into rodadas (id, nome, data_hora, empreendimento_id) values (pg_temp.c('rodA'), 'Rodada A', now() + interval '5 days', pg_temp.c('empA'));
insert into crono_projetos (nome, incorporadora_id) values ('Projeto secreto A', pg_temp.c('incA'));
insert into ctx select 'cronoA', (select id from crono_projetos where nome = 'Projeto secreto A')::text;
insert into portal_itens (categoria, titulo, caminho, empreendimento_id) values ('plantas', 'Planta A', 'plantas/a139.png', pg_temp.c('empA'));
insert into ctx select 'itemA', (select id from portal_itens where caminho = 'plantas/a139.png')::text;
insert into modelos_contrato (documento, nome, caminho, empreendimento_id) values ('quadro_resumo', 'Modelo A', 'modelos/quadro_resumo/a139.docx', pg_temp.c('empA'));
insert into storage.objects (bucket_id, name) select 'contratos', pg_temp.c('pastaA') || '/contrato.pdf' union all select 'contratos', 'modelos/quadro_resumo/a139.docx'
  union all select 'contratos', 'fixos/sem-registro.pdf';
insert into storage.objects (bucket_id, name) values ('portal', 'plantas/a139.png'), ('portal', 'plantas/a139.png.mini.webp');
insert into storage.objects (bucket_id, name) select 'rodadas', pg_temp.c('rodA') || '/convite.pdf';
insert into storage.objects (bucket_id, name, owner) values ('portal', 'plantas/orfao139.png', '00000000-0000-0000-0000-000000001391');
grant delete on storage.objects to authenticated;

set role authenticated;
-- ---------------------------------------------------------------- administrador da B
select pg_temp.como('00000000-0000-0000-0000-000000001392');
insert into r(teste, ok) select 'B não lista nem abre arquivos da A (contratos, portal, convites)', (select count(*) = 0 from storage.objects);
insert into r(teste, ok) select 'B não envia contrato para pasta da A',
  pg_temp.tenta(format($$insert into storage.objects (bucket_id, name) values ('contratos', '%s/x.pdf')$$, pg_temp.c('pastaA')), 'row-level security');
insert into r(teste, ok) select 'B não envia documento para pasta da A',
  pg_temp.tenta(format($$insert into storage.objects (bucket_id, name) values ('documentos', '%s/%s/x.pdf')$$, pg_temp.c('imobA'), pg_temp.c('pastaA')), 'row-level security');
insert into r(teste, ok) select 'B não envia convite para rodada da A',
  pg_temp.tenta(format($$insert into storage.objects (bucket_id, name) values ('rodadas', '%s/x.pdf')$$, pg_temp.c('rodA')), 'row-level security');
insert into r(teste, ok) select 'B envia o próprio modelo e o próprio item do portal',
  not pg_temp.tenta($$insert into storage.objects (bucket_id, name) values ('contratos', 'modelos/quadro_resumo/b139.docx'), ('portal', 'plantas/b139.png')$$, '');
delete from storage.objects where bucket_id in ('portal', 'rodadas');
insert into r(teste, ok) select 'Tabela e preços da A não respondem para a B',
  tabela_vigente(pg_temp.c('empA')) is null and tabela_proxima(pg_temp.c('empA')) is null and situacao_tabela(pg_temp.c('tabA')) is null
  and mes_venda_tabela(pg_temp.c('tabA'), null) is null and preco_tabela_unidade(pg_temp.c('unidA'), pg_temp.c('tabA')) is null
  and series_tabela(pg_temp.c('tabA'), pg_temp.c('unidA')) = '[]'::jsonb;
insert into r(teste, ok) select 'Situação do empreendimento da A recusada para a B',
  pg_temp.tenta(format('select situacao_empreendimento(%L)', pg_temp.c('empA')), 'SEM_PERMISSAO');
insert into r(teste, ok) select 'Cálculo de proposta em unidade da A recusado para a B',
  pg_temp.tenta(format($$select pv_proposta(%L, '[]')$$, pg_temp.c('unidA')), 'UNIDADE_SEM_PRECO');
insert into r(teste, ok) select 'Fila, treinamento e rodada da A não respondem para a B',
  fila_liberadas(pg_temp.c('empA')) is null and not exists (select 1 from treinamento_vagas(pg_temp.c('treinA')))
  and not rodada_liberada(pg_temp.c('rodA')) and not pode_baixar_convite(pg_temp.c('rodA'));
insert into r(teste, ok) select 'B não copia o cronograma da A como modelo',
  pg_temp.tenta(format($$select crono_salvar_modelo(%L, 'Copiado')$$, pg_temp.c('cronoA')), 'SEM_PERMISSAO');
insert into r(teste, ok) select 'Tabelas de venda antigas fechadas para usuários',
  pg_temp.tenta('select 1 from precos_tipo', 'permission denied') and pg_temp.tenta('select 1 from tabelas_venda', 'permission denied')
  and pg_temp.tenta('select 1 from tabelas_series', 'permission denied');

-- ---------------------------------------------------------------- administrador da A continua normal
select pg_temp.como('00000000-0000-0000-0000-000000001391');
insert into r(teste, ok) select 'A abre os próprios arquivos (contrato, modelo, portal com miniatura, convite)',
  (select count(*) = 2 from storage.objects where bucket_id = 'contratos') and (select count(*) = 3 from storage.objects where bucket_id = 'portal')
  and (select count(*) = 1 from storage.objects where bucket_id = 'rodadas');
insert into r(teste, ok) select 'A envia contrato, documento, convite e versão leve do portal',
  not pg_temp.tenta(format($$insert into storage.objects (bucket_id, name) values ('contratos', '%1$s/y.pdf'), ('documentos', '%2$s/%1$s/y.pdf'),
    ('rodadas', '%3$s/y.pdf'), ('portal', 'plantas/a139.png.media.webp')$$, pg_temp.c('pastaA'), pg_temp.c('imobA'), pg_temp.c('rodA')), '');
insert into r(teste, ok) select 'Preços, série e situação da A continuam respondendo para a A',
  tabela_vigente(pg_temp.c('empA')) = pg_temp.c('tabA') and preco_tabela_unidade(pg_temp.c('unidA')) > 0
  and jsonb_array_length(series_tabela(pg_temp.c('tabA'), pg_temp.c('unidA'))) > 0
  and situacao_empreendimento(pg_temp.c('empA')) ->> 'nome' is not null;
delete from storage.objects where name = 'plantas/orfao139.png';
insert into r(teste, ok) select 'A apaga arquivo do portal que ficou sem registro', not exists (select 1 from storage.objects where name = 'plantas/orfao139.png');

-- ---------------------------------------------------------------- corretor da A
select pg_temp.como('00000000-0000-0000-0000-000000001394');
insert into r(teste, ok) select 'Corretor da A vê o portal, mas não os contratos nem o convite sem inscrição',
  (select count(*) >= 2 from storage.objects where bucket_id = 'portal') and (select count(*) = 0 from storage.objects where bucket_id in ('contratos', 'rodadas'));

-- ---------------------------------------------------------------- mesmo login nas duas (o vínculo mais antigo é na B)
select pg_temp.como('00000000-0000-0000-0000-000000001393');
insert into r(teste, ok) select 'Login das duas incorporadoras abre os contratos da A sem depender do endereço',
  (select count(*) > 0 from storage.objects where bucket_id = 'contratos' and name like pg_temp.c('pastaA') || '/%');
reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into r(teste, ok) select 'Servidor (sem login) continua lendo a tabela vigente', tabela_vigente(pg_temp.c('empA')) = pg_temp.c('tabA');

select format('%s %s', case when ok then 'OK   ' else 'FALHA' end, teste) from r order by n;
select format('%s de %s testes passaram', count(*) filter (where ok), count(*)) from r;
