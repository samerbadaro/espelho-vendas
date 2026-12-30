-- 143: funções ligadas e desligadas uma a uma, por incorporadora ou por empreendimento, no Console.
--
-- * 13 funções que vinham junto de outras ganham chave própria (contratos, assinatura, leitura com IA, índices…).
--   Entram nos planos que já tinham a função de origem: ninguém ganha nem perde nada com esta migração.
-- * modulos.depende: função que só funciona com outra ligada (ex.: assinatura depende de contratos).
-- * Ligar ou desligar para a incorporadora inteira vale para todos os empreendimentos dela
--   (os ajustes que cada um tinha para aquela função são retirados).
-- * O banco também recusa registro novo de função desligada; o que já existe continua guardado.

alter table public.modulos add column if not exists depende text references public.modulos (codigo);
alter table public.modulos add column if not exists grupo text not null default 'Outras';
alter table public.modulos add column if not exists descricao text;

insert into public.modulos (codigo, nome, nivel, coluna_config, ordem) values
  ('espelho_3d', 'Espelho em 3D', 'empreendimento', null, 40),
  ('pix_sistema', 'Pix do sinal gerado pelo sistema', 'empreendimento', null, 41),
  ('contratos', 'Contratos', 'empreendimento', null, 42),
  ('assinatura', 'Assinatura eletrônica (D4Sign)', 'empreendimento', null, 43),
  ('leitura_ia', 'Leitura de documentos com IA', 'empreendimento', null, 44),
  ('simulacao_incc', 'Simulação de INCC na proposta', 'empreendimento', null, 45),
  ('simulacao_moeda', 'Simulação em dólar e euro na proposta', 'empreendimento', null, 46),
  ('fluxo', 'Fluxo consolidado', 'empreendimento', null, 47),
  ('simulador', 'Simulador de parcelas', 'empreendimento', null, 48),
  ('sorteio', 'Sorteio do Meeting', 'empreendimento', null, 49),
  ('indices', 'Índices de mercado', 'incorporadora', null, 50),
  ('assistente', 'Montar empreendimento (passo a passo)', 'incorporadora', null, 51),
  ('sugestoes', 'Sugestões de melhoria', 'incorporadora', null, 52)
on conflict (codigo) do nothing;

update public.modulos m set nome = x.nome, grupo = x.grupo, ordem = x.ordem, depende = x.depende, descricao = x.descricao
  from (values
  ('espelho',           'Espelho de vendas',                       'Empreendimento',  1, null,         'Menu Espelho, com o status de cada unidade.'),
  ('espelho_3d',        'Espelho em 3D',                           'Empreendimento',  2, 'espelho',    'Botão “3D” no espelho, com o prédio em três dimensões.'),
  ('espelho_parceiros', 'Espelho para imobiliárias e corretores',  'Empreendimento',  3, 'espelho',    'Desligado, só a equipe da empresa vê o espelho.'),
  ('tv',                'Modo TV',                                 'Empreendimento',  4, 'espelho',    'Tela cheia do espelho para o plantão e o stand.'),
  ('escolha',           'Escolha de unidades (fila)',              'Empreendimento',  5, 'pastas',     'Fila de escolha no lançamento.'),
  ('pastas',            'Pastas de compradores',                   'Vendas',         10, null,         'Cadastro do comprador e documentos. É a base de propostas, contratos e funil.'),
  ('pix_sistema',       'Pix do sinal gerado pelo sistema',        'Vendas',         11, 'pastas',     'Desligado, o corretor anexa o comprovante do Pix.'),
  ('funil',             'Funil de vendas',                         'Vendas',         12, 'pastas',     'Quadro com as reservas e vendas por etapa.'),
  ('leads',             'Leads das campanhas',                     'Vendas',         13, null,         'Leads com rodízio por imobiliária e corretor.'),
  ('propostas',         'Propostas',                               'Vendas',         14, 'pastas',     'Montagem, análise e carta da proposta.'),
  ('tabela',            'Tabela de vendas',                        'Vendas',         15, 'propostas',  'Tabela de preços e PDF para a equipe.'),
  ('tabela_parceiros',  'Tabela para imobiliárias e corretores',   'Vendas',         16, 'tabela',     'Desligado, só a equipe da empresa vê a tabela.'),
  ('simulacao_incc',    'Simulação de INCC na proposta',           'Vendas',         17, 'propostas',  'Quadro recolhido na proposta, visível só para o administrador.'),
  ('simulacao_moeda',   'Simulação em dólar e euro na proposta',   'Vendas',         18, 'propostas',  'Quadro recolhido na proposta, para comprador estrangeiro.'),
  ('contratos',         'Contratos',                               'Contratos',      20, 'propostas',  'Emissão do Quadro Resumo, das Normas e da carta.'),
  ('leitura_ia',        'Leitura de documentos com IA',            'Contratos',      21, 'contratos',  'Desligado, a leitura automática dos documentos do comprador some do contrato.'),
  ('assinatura',        'Assinatura eletrônica (D4Sign)',          'Contratos',      22, 'contratos',  'Envelope, fila de envio e tela Assinaturas.'),
  ('portal',            'Portal do Corretor',                      'Canal de vendas', 30, null,        'Materiais de venda para imobiliárias e corretores.'),
  ('simulador',         'Simulador de parcelas',                   'Canal de vendas', 31, 'portal',    'Simulador dentro do Portal do Corretor.'),
  ('treinamentos',      'Treinamentos',                            'Canal de vendas', 32, null,        'Agenda de horários, inscrição e presença.'),
  ('rodadas',           'Rodadas de negócios',                     'Canal de vendas', 33, null,        'Inscrição de clientes nas rodadas.'),
  ('meeting',           'Meeting',                                 'Canal de vendas', 34, null,        'Convidados e presença na entrada do evento.'),
  ('sorteio',           'Sorteio do Meeting',                      'Canal de vendas', 35, 'meeting',   'Sorteio entre os presentes.'),
  ('cadastro',          'Cadastro de imobiliárias pelo site',      'Canal de vendas', 36, null,        'Página em que a imobiliária pede o acesso.'),
  ('paineis',           'Painéis',                                 'Relatórios',     40, null,         'Gráficos de vendas, rankings e carteira.'),
  ('fluxo',             'Fluxo consolidado',                       'Relatórios',     41, 'propostas',  'Recebimentos de todas as propostas, só para o administrador.'),
  ('cronograma',        'Cronograma de incorporação',              'Incorporação',   50, null,         'Etapas do empreendimento, prazos e avisos.'),
  ('gestao',            'Gestão do empreendimento',                'Incorporação',   51, null,         'Fotografias, comparativo e curva de obra.'),
  ('indices',           'Índices de mercado',                      'Incorporação',   52, null,         'Tela de INCC, IPCA e demais índices.'),
  ('assistente',        'Montar empreendimento (passo a passo)',   'Geral',          60, null,         'Assistente que o administrador da empresa usa para montar um empreendimento.'),
  ('sugestoes',         'Sugestões de melhoria',                   'Geral',          61, null,         'Botão “Sugerir melhoria” e a lista de sugestões.')
  ) as x(codigo, nome, grupo, ordem, depende, descricao)
 where m.codigo = x.codigo;

-- cada função nova entra nos planos em que a função de origem já estava
insert into public.plano_modulos (plano, modulo)
select pm.plano, x.novo from public.plano_modulos pm
  join (values ('espelho', 'espelho_3d'), ('pastas', 'pix_sistema'), ('propostas', 'contratos'), ('propostas', 'assinatura'),
               ('propostas', 'leitura_ia'), ('propostas', 'simulacao_incc'), ('propostas', 'simulacao_moeda'), ('propostas', 'fluxo'),
               ('portal', 'simulador'), ('meeting', 'sorteio'), ('gestao', 'indices')) as x(origem, novo) on x.origem = pm.modulo
on conflict do nothing;
insert into public.plano_modulos (plano, modulo)
select p.codigo, m from public.planos p, unnest(array['assistente', 'sugestoes']) m where p.nivel = 'incorporadora'
on conflict do nothing;

-- quem já tinha ajuste na função de origem mantém o mesmo efeito nas que dela saíram
insert into public.modulos_ajustes (incorporadora_id, empreendimento_id, modulo, ligado)
select a.incorporadora_id, a.empreendimento_id, x.novo, a.ligado from public.modulos_ajustes a
  join (values ('espelho', 'espelho_3d'), ('pastas', 'pix_sistema'), ('propostas', 'contratos'), ('propostas', 'assinatura'),
               ('propostas', 'leitura_ia'), ('propostas', 'simulacao_incc'), ('propostas', 'simulacao_moeda'), ('propostas', 'fluxo'),
               ('portal', 'simulador'), ('meeting', 'sorteio'), ('gestao', 'indices')) as x(origem, novo) on x.origem = a.modulo
 where a.ligado or x.origem = 'gestao'   -- desligada: a dependência já resolve
on conflict do nothing;

-- ============================================================ o que está valendo
-- ajuste do empreendimento > ajuste da incorporadora > plano; e a função de que ela depende também precisa estar ligada
create or replace function public.modulos_do_empreendimento(p_emp uuid) returns text[]
language sql stable security definer set search_path = public as $$
  with recursive ligadas as (
    select m.codigo, m.depende, m.ordem from public.modulos m, public.empreendimentos e
     where e.id = p_emp and m.nivel = 'empreendimento'
       and coalesce(
         (select a.ligado from public.modulos_ajustes a where a.empreendimento_id = e.id and a.modulo = m.codigo),
         (select a.ligado from public.modulos_ajustes a where a.incorporadora_id = e.incorporadora_id and a.empreendimento_id is null and a.modulo = m.codigo),
         exists (select 1 from public.plano_modulos pm where pm.plano = e.plano and pm.modulo = m.codigo))
  ), valendo as (
    select codigo, ordem from ligadas where depende is null
    union
    select l.codigo, l.ordem from ligadas l join valendo v on v.codigo = l.depende
  )
  select coalesce(array_agg(codigo order by ordem), '{}') from valendo;
$$;

-- a função está ligada neste empreendimento? (sem contrato gravado = sem restrição)
create or replace function public.funcao_ligada(p_emp uuid, p_modulo text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p_modulo = any (c.modulos_contratados) from public.config c
                    where c.empreendimento_id = p_emp and c.modulos_contratados is not null limit 1), true);
$$;
create or replace function public.funcao_ligada_pasta(p_pasta uuid, p_modulo text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.funcao_ligada((select p.empreendimento_id from public.pastas p where p.id = p_pasta), p_modulo);
$$;

-- Pix gerado pelo sistema desligado: volta para o comprovante anexado (senão a pasta ficaria esperando um Pix que não existe)
create or replace function public.config_respeita_contrato() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record; v_j jsonb := '{}';
begin
  if coalesce(current_setting('app.sincronizando_modulos', true), '') <> 'sim' then
    if tg_op = 'UPDATE' then new.modulos_contratados := old.modulos_contratados;
    else new.modulos_contratados := public.modulos_do_empreendimento(new.empreendimento_id); end if;
  end if;
  if new.modulos_contratados is null then return new; end if;
  for m in select codigo, coluna_config from public.modulos where coluna_config is not null and nivel = 'empreendimento' loop
    if not (m.codigo = any (new.modulos_contratados)) then v_j := v_j || jsonb_build_object(m.coluna_config, false); end if;
  end loop;
  if not ('pix_sistema' = any (new.modulos_contratados)) then v_j := v_j || '{"pix_modo": "comprovante"}'; end if;
  if v_j <> '{}' then new := jsonb_populate_record(new, v_j); end if;
  return new;
end $$;

-- ============================================================ registro novo de função desligada é recusado
create or replace function public.guarda_funcao() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_emp uuid; v_id uuid := (to_jsonb(new) ->> tg_argv[1])::uuid;
begin
  if tg_argv[1] = 'empreendimento_id' then v_emp := v_id;
  elsif tg_argv[1] = 'pasta_id' then select empreendimento_id into v_emp from public.pastas where id = v_id;
  elsif tg_argv[1] = 'evento_id' then select empreendimento_id into v_emp from public.recepcao_eventos where id = v_id;
  end if;
  if v_emp is not null and not public.funcao_ligada(v_emp, tg_argv[0]) then
    raise exception 'FUNCAO_DESLIGADA' using errcode = '42501';
  end if;
  return new;
end $$;
do $$
declare r record;
begin
  for r in select * from (values ('propostas', 'propostas', 'empreendimento_id'), ('contratos', 'contratos', 'pasta_id'),
                                 ('envelopes', 'assinatura', 'pasta_id'), ('cobrancas_pix', 'pix_sistema', 'pasta_id'),
                                 ('meeting_sorteios', 'sorteio', 'evento_id'),
                                 ('recepcao_participantes', 'meeting', 'evento_id')) as x(tabela, modulo, col) loop
    execute format('drop trigger if exists guarda_funcao on public.%I', r.tabela);
    execute format('create trigger guarda_funcao before insert on public.%I for each row execute function public.guarda_funcao(%L, %L)', r.tabela, r.modulo, r.col);
  end loop;
end $$;

do $$
declare v text; n text;
begin
  select pg_get_functiondef('public.documentos_para_leitura(uuid)'::regprocedure) into v;
  if v not like '%FUNCAO_DESLIGADA%' then
    n := regexp_replace(v, '(raise exception ''SEM_PERMISSAO''[^;]*; end if;)',
      E'\\1\n  if not public.funcao_ligada_pasta(p_pasta, ''leitura_ia'') then raise exception ''FUNCAO_DESLIGADA''; end if;');
    if n = v then raise exception 'documentos_para_leitura mudou: ajuste a 143'; end if;
    execute n;
  end if;
end $$;

-- rotinas e páginas sem login também obedecem: Meeting desligado sai do ar; Leads desligado não redistribui, não avisa
-- e não recebe (a planilha guarda as linhas e manda de novo quando religar)
do $$
declare v text; n text;
begin
  select pg_get_functiondef(oid) into v from pg_proc where proname = 'meeting_publico' and pronamespace = 'public'::regnamespace;
  if v not like '%funcao_ligada%' then
    n := replace(v, 'where e.slug = lower(trim(p_slug))', 'where e.slug = lower(trim(p_slug)) and public.funcao_ligada(e.empreendimento_id, ''meeting'')');
    if n = v then raise exception 'meeting_publico mudou: ajuste a 143'; end if;
    execute n;
  end if;
  select pg_get_functiondef(oid) into v from pg_proc where proname = 'receber_leads' and pronamespace = 'public'::regnamespace;
  if v not like '%funcao_ligada%' then
    n := replace(v, 'if v_emp is null then raise exception ''CHAVE_INVALIDA''; end if;',
                    'if v_emp is null then raise exception ''CHAVE_INVALIDA''; end if;
  if not public.funcao_ligada(v_emp, ''leads'') then raise exception ''FUNCAO_DESLIGADA''; end if;');
    if n = v then raise exception 'receber_leads mudou: ajuste a 143'; end if;
    execute n;
  end if;
  select pg_get_functiondef(oid) into v from pg_proc where proname = 'processar_leads' and pronamespace = 'public'::regnamespace;
  if v not like '%funcao_ligada%' then
    n := replace(v, 'prazo_aceite_em < now() order by', 'prazo_aceite_em < now() and public.funcao_ligada(empreendimento_id, ''leads'') order by');
    if n = v then raise exception 'processar_leads mudou: ajuste a 143'; end if;
    v := n;
    n := replace(v, 'and x.primeiro_contato_em is null', 'and x.primeiro_contato_em is null and public.funcao_ligada(x.empreendimento_id, ''leads'')');
    if n = v then raise exception 'processar_leads mudou: ajuste a 143'; end if;
    execute n;
  end if;
end $$;

-- ============================================================ funções do Console (só o servidor)
-- p_emp nulo = a incorporadora inteira: vale para todos os empreendimentos dela, inclusive os que vierem depois.
-- p_ligado nulo = tira o ajuste (volta a valer a incorporadora ou o plano).
create or replace function public.console_ajustar_modulo(p_inc uuid, p_emp uuid, p_modulo text, p_ligado boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_col text; v_nivel text;
begin
  select coluna_config, nivel into v_col, v_nivel from public.modulos where codigo = p_modulo;
  if v_nivel is null or (v_nivel = 'incorporadora' and p_emp is not null) then raise exception 'MODULO_INVALIDO'; end if;
  if p_emp is not null and not exists (select 1 from public.empreendimentos where id = p_emp and incorporadora_id = p_inc) then
    raise exception 'EMPREENDIMENTO_DE_OUTRA_INCORPORADORA';
  end if;
  if p_emp is null then
    delete from public.modulos_ajustes where incorporadora_id = p_inc and empreendimento_id is not null and modulo = p_modulo;
  end if;
  if p_ligado is null then
    delete from public.modulos_ajustes where incorporadora_id = p_inc and empreendimento_id is not distinct from p_emp and modulo = p_modulo;
  else
    insert into public.modulos_ajustes (incorporadora_id, empreendimento_id, modulo, ligado)
    values (p_inc, p_emp, p_modulo, p_ligado)
    on conflict (incorporadora_id, empreendimento_id, modulo) do update set ligado = excluded.ligado, atualizado_em = now();
  end if;
  -- ligada pelo Console: liga também a chave de dentro do painel, que a empresa pode ter desligado
  if p_ligado and v_col is not null then
    execute format('update public.config c set %I = true from public.empreendimentos e
                     where e.id = c.empreendimento_id and e.incorporadora_id = $1 and ($2 is null or e.id = $2)
                       and $3 = any (c.modulos_contratados) and not c.%I', v_col, v_col) using p_inc, p_emp, p_modulo;
  end if;
end $$;

create or replace function public.console_resumo() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'incorporadoras', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'slug', i.slug, 'nome', i.nome, 'ativo', i.ativo,
        'plano_padrao', i.plano_padrao, 'plano_plataforma', i.plano_plataforma,
        'modulos', to_jsonb(public.modulos_da_incorporadora(i.id)),
        'usuarios', (select count(*) from public.vinculos v where v.incorporadora_id = i.id),
        'ultimo_acesso', (select max(u.last_sign_in_at) from public.vinculos v join auth.users u on u.id = v.user_id
                           where v.incorporadora_id = i.id)
      ) order by i.nome) from public.incorporadoras i), '[]'::jsonb),
    'empreendimentos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'incorporadora_id', e.incorporadora_id, 'nome', e.nome, 'slug', e.slug, 'sigla', e.sigla,
        'tipo', e.tipo, 'ativo', e.ativo, 'plano', e.plano, 'criado_em', e.criado_em,
        'modulos', to_jsonb(public.modulos_do_empreendimento(e.id)),
        -- ligadas no Console, mas desligadas pela própria empresa em Empreendimentos › Módulos
        'desligados_pela_empresa', coalesce((select jsonb_agg(m.codigo order by m.ordem) from public.modulos m, public.config c
            where c.empreendimento_id = e.id and m.coluna_config is not null and m.codigo = any (c.modulos_contratados)
              and to_jsonb(c) ->> m.coluna_config = 'false'), '[]'::jsonb),
        'unidades', (select count(*) from public.unidades u where u.empreendimento_id = e.id),
        'vendidas', (select count(*) from public.unidades u where u.empreendimento_id = e.id and u.status = 'vendida'),
        'pastas_mes', (select count(*) from public.pastas p where p.empreendimento_id = e.id and p.criada_em >= date_trunc('month', now()))
      ) order by e.nome) from public.empreendimentos e), '[]'::jsonb),
    'ajustes', coalesce((select jsonb_agg(jsonb_build_object('incorporadora_id', a.incorporadora_id,
        'empreendimento_id', a.empreendimento_id, 'modulo', a.modulo, 'ligado', a.ligado)) from public.modulos_ajustes a), '[]'::jsonb),
    'modulos', coalesce((select jsonb_agg(jsonb_build_object('codigo', m.codigo, 'nome', m.nome, 'nivel', m.nivel,
        'grupo', m.grupo, 'descricao', m.descricao, 'depende', m.depende) order by m.ordem)
        from public.modulos m), '[]'::jsonb),
    'planos', coalesce((select jsonb_agg(jsonb_build_object('codigo', p.codigo, 'nome', p.nome, 'nivel', p.nivel,
        'modulos', (select coalesce(jsonb_agg(pm.modulo), '[]'::jsonb) from public.plano_modulos pm where pm.plano = p.codigo)) order by p.ordem)
        from public.planos p), '[]'::jsonb));
$$;

revoke all on function public.funcao_ligada(uuid, text), public.funcao_ligada_pasta(uuid, text), public.guarda_funcao() from public, anon, authenticated;
grant execute on function public.funcao_ligada(uuid, text), public.funcao_ligada_pasta(uuid, text) to service_role;

-- grava as funções novas no contrato de cada empreendimento (sem mexer no que já estava ligado)
select public.sincronizar_modulos(id) from public.empreendimentos;
