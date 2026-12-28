-- 139: travas entre incorporadoras que faltavam depois da 134/135.
--   1. Arquivos: contratos, portal, convites e documentos só abrem para quem tem vínculo na incorporadora dona.
--   2. Funções que respondiam sobre registro de outra incorporadora passam a conferir o dono.
--   3. Tabelas de venda antigas (sem dono) fechadas para usuários: a tela usa tabelas_preco desde a 114.
-- Sem login (servidor e rotinas automáticas) nada muda.

-- ---------------------------------------------------------------- apoio
create or replace function public.emp_visivel(p_emp uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null or public.emp_da_minha(p_emp);
$$;
revoke all on function public.emp_visivel(uuid) from public, anon;
grant execute on function public.emp_visivel(uuid) to authenticated;

-- ---------------------------------------------------------------- 1. arquivos
create or replace function public.uuid_ou_nulo(p text) returns uuid
language sql immutable set search_path = public as $$
  select case when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end;
$$;

-- Incorporadora dona do arquivo; nulo quando nenhum registro aponta para ele.
create or replace function public.arquivo_incorporadora(p_bucket text, p_nome text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_emp uuid; v_id uuid; v_nome text;
begin
  if p_bucket = 'contratos' then
    v_id := public.uuid_ou_nulo(split_part(p_nome, '/', 1));                 -- <pasta>/<arquivo>
    if v_id is not null then select empreendimento_id into v_emp from public.pastas where id = v_id;
    elsif p_nome like 'modelos/%' then select empreendimento_id into v_emp from public.modelos_contrato where caminho = p_nome limit 1;
    elsif p_nome like 'fixos/%' then select empreendimento_id into v_emp from public.contrato_anexos_fixos where caminho = p_nome limit 1;
    end if;
  elsif p_bucket = 'documentos' then                                         -- <imobiliária>/<pasta>/<arquivo>
    select empreendimento_id into v_emp from public.pastas where id = public.uuid_ou_nulo(split_part(p_nome, '/', 2));
  elsif p_bucket = 'rodadas' then                                            -- <rodada>/<arquivo>
    select empreendimento_id into v_emp from public.rodadas where id = public.uuid_ou_nulo(split_part(p_nome, '/', 1));
  elsif p_bucket = 'portal' then                                             -- original ou versão leve (.mini.webp, .media.webp)
    v_nome := regexp_replace(p_nome, '\.(mini|media)\.webp$', '');
    select empreendimento_id into v_emp from public.portal_itens where caminho in (p_nome, v_nome) limit 1;
  end if;
  return (select incorporadora_id from public.empreendimentos where id = v_emp);
end $$;

-- Quem está logado tem um destes perfis na incorporadora? Confere o vínculo, e não a incorporadora da vez:
-- o armazenamento pode não receber o endereço, e o mesmo login pode ter acesso a várias.
create or replace function public.tenho_papel_em(p_inc uuid, p_papeis text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select p_inc is not null and exists (
    select 1 from public.vinculos v join public.incorporadoras i on i.id = v.incorporadora_id
     where v.user_id = auth.uid() and v.incorporadora_id = p_inc and i.ativo and v.papel = any (p_papeis)
       and (v.papel not in ('imobiliaria', 'corretor')
            or exists (select 1 from public.imobiliarias m where m.id = v.imobiliaria_id and m.ativa)));
$$;

create or replace function public.pode_ler_arquivo(p_bucket text, p_nome text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.tenho_papel_em(public.arquivo_incorporadora(p_bucket, p_nome),
    case p_bucket when 'portal' then array['admin', 'vendas', 'imobiliaria', 'corretor'] else array['admin', 'vendas'] end);
$$;

-- Envio: o arquivo da pasta ou da rodada tem de ser da incorporadora; modelo, anexo e item do portal sobem antes do registro.
create or replace function public.pode_enviar_arquivo(p_bucket text, p_nome text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_bucket = 'contratos' and split_part(p_nome, '/', 1) in ('modelos', 'fixos') or p_bucket = 'portal' then
      public.arquivo_incorporadora(p_bucket, p_nome) is null and exists (
        select 1 from public.vinculos v join public.incorporadoras i on i.id = v.incorporadora_id
         where v.user_id = auth.uid() and i.ativo and v.papel in ('admin', 'vendas'))
      or public.tenho_papel_em(public.arquivo_incorporadora(p_bucket, p_nome), array['admin', 'vendas'])
    when p_bucket = 'rodadas' then public.tenho_papel_em(public.arquivo_incorporadora(p_bucket, p_nome), array['admin'])
    else public.tenho_papel_em(public.arquivo_incorporadora(p_bucket, p_nome), array['admin', 'vendas'])
  end;
$$;

-- Arquivo do portal já sem registro (item removido ou envio que falhou): a equipe de quem enviou pode apagar.
create or replace function public.portal_sem_dono_da_equipe(p_nome text, p_enviado_por uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.arquivo_incorporadora('portal', p_nome) is null and p_enviado_por is not null and exists (
    select 1 from public.vinculos de join public.vinculos eu on eu.incorporadora_id = de.incorporadora_id
     where de.user_id = p_enviado_por and eu.user_id = auth.uid()
       and de.papel in ('admin', 'vendas') and eu.papel in ('admin', 'vendas'));
$$;

do $$
declare f text;
begin
  foreach f in array array['uuid_ou_nulo(text)', 'arquivo_incorporadora(text, text)', 'tenho_papel_em(uuid, text[])',
      'pode_ler_arquivo(text, text)', 'pode_enviar_arquivo(text, text)', 'portal_sem_dono_da_equipe(text, uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.pode_ler_arquivo(text, text), public.pode_enviar_arquivo(text, text),
  public.portal_sem_dono_da_equipe(text, uuid) to authenticated;

drop policy if exists contratos_leitura on storage.objects;
create policy contratos_leitura on storage.objects for select to authenticated
  using (bucket_id = 'contratos' and public.pode_ler_arquivo(bucket_id, name));
drop policy if exists contratos_envio on storage.objects;
create policy contratos_envio on storage.objects for insert to authenticated
  with check (bucket_id = 'contratos' and public.pode_enviar_arquivo(bucket_id, name));

drop policy if exists portal_arquivos_leitura on storage.objects;
create policy portal_arquivos_leitura on storage.objects for select to authenticated
  using (bucket_id = 'portal' and (public.pode_ler_arquivo(bucket_id, name) or public.portal_sem_dono_da_equipe(name, owner)));
drop policy if exists portal_arquivos_envio on storage.objects;
create policy portal_arquivos_envio on storage.objects for insert to authenticated
  with check (bucket_id = 'portal' and public.pode_enviar_arquivo(bucket_id, name));
drop policy if exists portal_arquivos_remocao on storage.objects;
create policy portal_arquivos_remocao on storage.objects for delete to authenticated
  using (bucket_id = 'portal' and (public.portal_sem_dono_da_equipe(name, owner)
    or (public.pode_ler_arquivo(bucket_id, name) and public.pode_enviar_arquivo(bucket_id, name))));

drop policy if exists rodadas_convite_envio on storage.objects;
create policy rodadas_convite_envio on storage.objects for insert to authenticated
  with check (bucket_id = 'rodadas' and public.pode_enviar_arquivo(bucket_id, name));
drop policy if exists rodadas_convite_remocao on storage.objects;
create policy rodadas_convite_remocao on storage.objects for delete to authenticated
  using (bucket_id = 'rodadas' and public.pode_enviar_arquivo(bucket_id, name));

create or replace function public.pode_acessar_arquivo(p_caminho text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_imob uuid; v_pasta uuid;
begin
  v_imob  := split_part(p_caminho, '/', 1)::uuid;
  v_pasta := split_part(p_caminho, '/', 2)::uuid;
  return exists (
    select 1 from public.pastas p join public.empreendimentos e on e.id = p.empreendimento_id
     where p.id = v_pasta and p.imobiliaria_id = v_imob
       and exists (select 1 from public.vinculos v join public.incorporadoras i on i.id = v.incorporadora_id
                    where v.user_id = auth.uid() and v.incorporadora_id = e.incorporadora_id and i.ativo
                      and (v.papel in ('admin', 'vendas')
                           or (v.imobiliaria_id = p.imobiliaria_id
                               and exists (select 1 from public.imobiliarias m where m.id = v.imobiliaria_id and m.ativa)
                               and (v.papel = 'imobiliaria' or (v.papel = 'corretor' and p.criado_por_id = auth.uid()))))));
exception when others then
  return false;
end $$;

-- ---------------------------------------------------------------- 2. funções
create or replace function public.preco_tabela_unidade(p_unidade uuid, p_tabela uuid default null) returns numeric
language sql stable security definer set search_path = public as $$
  select i.preco from public.unidades u
    join public.tabelas_preco_itens i on i.unidade_id = u.id
                                     and i.tabela_id = coalesce(p_tabela, public.tabela_vigente(u.empreendimento_id))
   where u.id = p_unidade and public.emp_visivel(u.empreendimento_id);
$$;
create or replace function public.tabela_vigente(p_emp uuid default null) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.tabelas_preco
   where empreendimento_id = coalesce(p_emp, public.empreendimento_padrao()) and vigente_desde <= now()
     and public.emp_visivel(empreendimento_id)
   order by vigente_desde desc, criada_em desc limit 1;
$$;
create or replace function public.tabela_proxima(p_emp uuid default null) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.tabelas_preco
   where empreendimento_id = coalesce(p_emp, public.empreendimento_padrao()) and vigente_desde > now()
     and public.emp_visivel(empreendimento_id)
   order by vigente_desde limit 1;
$$;
create or replace function public.situacao_tabela(p_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when t.vigente_desde is null then 'rascunho'
              when t.vigente_desde > now() then 'agendada'
              when t.id = public.tabela_vigente(t.empreendimento_id) then 'vigente'
              else 'encerrada' end
    from public.tabelas_preco t where t.id = p_id and public.emp_visivel(t.empreendimento_id);
$$;
create or replace function public.mes_venda_tabela(p_tabela uuid, p_data date) returns date
language sql stable security definer set search_path = public as $$
  select greatest(t.mes_referencia, date_trunc('month', coalesce(p_data, public.hoje_brasilia()))::date)
    from public.tabelas_preco t where t.id = p_tabela and public.emp_visivel(t.empreendimento_id);
$$;
create or replace function public.fila_liberadas(p_emp uuid default null) returns integer
language sql stable security definer set search_path = public as $$
  select case when not f.ativa or f.inicio is null or now() < f.inicio then 0
              else f.lote * (floor(extract(epoch from now() - f.inicio) / (f.intervalo_min * 60))::int + 1) end
    from public.fila_config f where f.empreendimento_id = coalesce(p_emp, public.empreendimento_atual())
     and public.emp_visivel(f.empreendimento_id);
$$;
create or replace function public.fila_libera_em(p_posicao integer, p_emp uuid default null) returns timestamptz
language sql stable security definer set search_path = public as $$
  select f.inicio + make_interval(mins => ((p_posicao - 1) / f.lote) * f.intervalo_min)
    from public.fila_config f where f.empreendimento_id = coalesce(p_emp, public.empreendimento_atual())
     and public.emp_visivel(f.empreendimento_id);
$$;
create or replace function public.treinamento_vagas(p_treinamento uuid)
returns table (horario_id uuid, inscritos integer, presentes integer)
language sql stable security definer set search_path = public as $$
  select h.id, count(i.id)::int, count(i.id) filter (where i.presente)::int
    from public.treinamento_horarios h
    left join public.treinamento_inscricoes i on i.horario_id = h.id
   where h.treinamento_id = p_treinamento and auth.uid() is not null and public.treinamento_da_minha(p_treinamento)
   group by h.id;
$$;
create or replace function public.rodada_liberada(p_rodada uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.rodada_da_minha(p_rodada) and (public.eh_equipe() or exists (
    select 1 from public.rodadas r
     where r.id = p_rodada
       and public.minha_imobiliaria() is not null
       and (r.todas_imobiliarias
            or exists (select 1 from public.rodadas_imobiliarias ri
                        where ri.rodada_id = r.id and ri.imobiliaria_id = public.minha_imobiliaria()))));
$$;
-- usada no armazenamento: confere o vínculo na incorporadora da rodada
create or replace function public.pode_baixar_convite(p_rodada uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.rodadas r join public.empreendimentos e on e.id = r.empreendimento_id
      join public.vinculos v on v.incorporadora_id = e.incorporadora_id and v.user_id = auth.uid()
      join public.incorporadoras inc on inc.id = v.incorporadora_id and inc.ativo
     where r.id = p_rodada
       and (v.papel in ('admin', 'vendas')
            or exists (select 1 from public.rodada_inscricoes i join public.imobiliarias m on m.id = i.imobiliaria_id and m.ativa
                        where i.rodada_id = r.id and not i.cancelada and i.imobiliaria_id = v.imobiliaria_id
                          and (v.papel = 'imobiliaria' or i.corretor_id = auth.uid()))));
$$;
create or replace function public.em_envelope_ativo(p_contrato uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or public.contrato_da_minha(p_contrato))
     and exists (select 1 from public.envelopes e, jsonb_array_elements(e.documentos) d
                  where e.status in ('preparado', 'enviado') and d ->> 'tipo' = 'contrato' and d ->> 'id' = p_contrato::text);
$$;
create or replace function public.contrato_liberado(p_pasta uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or public.pasta_da_minha(p_pasta))
     and exists (select 1 from public.propostas where (pasta_id = p_pasta or pasta2_id = p_pasta) and status = 'aprovada');
$$;
create or replace function public.pix_pago(p_pasta uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or public.pasta_da_minha(p_pasta))
     and exists (select 1 from public.cobrancas_pix where pasta_id = p_pasta and status = 'pago');
$$;

CREATE OR REPLACE FUNCTION public.situacao_empreendimento(p_emp uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_emp uuid := coalesce(p_emp, public.empreendimento_atual()); e public.empreendimentos; c public.config; co public.comercial;
  v_tab uuid; v_rasc uuid; v_un int; v_lotes_sem_ponto int; v_sem_preco int; v_sem_area int; v_sem_classe int;
begin
  if not public.eh_equipe() or not public.emp_visivel(v_emp) then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select * into e from public.empreendimentos where id = v_emp;
  select * into c from public.config where empreendimento_id = v_emp;
  co := public.comercial_de(v_emp);
  v_tab := public.tabela_vigente(v_emp);
  select id into v_rasc from public.tabelas_preco where empreendimento_id = v_emp and vigente_desde is null order by criada_em desc limit 1;
  select count(*), count(*) filter (where quadra is not null and mapa_x is null), count(*) filter (where area_privativa is null),
         count(*) filter (where quadra is not null and classificacao is null)
    into v_un, v_lotes_sem_ponto, v_sem_area, v_sem_classe from public.unidades where empreendimento_id = v_emp;
  select count(*) into v_sem_preco from public.unidades u where u.empreendimento_id = v_emp
     and not exists (select 1 from public.tabelas_preco_itens i where i.tabela_id = coalesce(v_tab, v_rasc) and i.unidade_id = u.id);
  return jsonb_build_object(
    'id', e.id, 'nome', e.nome, 'sigla', e.sigla, 'tipo', e.tipo, 'ativo', e.ativo, 'slug', e.slug,
    'fachada', e.fachada_url is not null, 'cidade', e.cidade, 'logo', c.logo_url is not null,
    'unidades', v_un, 'sem_area', v_sem_area, 'sem_classificacao', v_sem_classe,
    'quadras', (select count(distinct quadra) from public.unidades where empreendimento_id = v_emp and quadra is not null),
    'implantacao', c.implantacao_url is not null, 'implantacao_url', c.implantacao_url, 'lotes_sem_ponto', v_lotes_sem_ponto,
    'tabela_vigente', v_tab, 'tabela_rascunho', v_rasc, 'sem_preco', v_sem_preco,
    'parametros', (select parametros from public.tabelas_preco where id = coalesce(v_rasc, v_tab)),
    'vgv', (select coalesce(sum(i.preco), 0) from public.tabelas_preco_itens i where i.tabela_id = coalesce(v_tab, v_rasc)),
    'comissao_pct', co.comissao_pct, 'mes_entrega', co.mes_entrega,
    'imobiliarias', (select count(*) from public.imobiliarias i where i.ativa and public.acesso_empreendimento_imob(i.id, v_emp))
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.leads_prazo(p_inicio timestamp with time zone, p_minutos integer, p_emp uuid DEFAULT NULL::uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.leads_config; t timestamp; resto numeric := p_minutos; abre timestamp; fecha timestamp; dispo numeric; i int := 0;
begin
  select * into c from public.leads_config where empreendimento_id = coalesce(p_emp, public.empreendimento_atual())
     and public.emp_visivel(empreendimento_id);
  if c.id is null or c.plantao_24h or coalesce(array_length(c.dias_semana, 1), 0) = 0 or c.hora_fim <= c.hora_inicio then
    return p_inicio + make_interval(mins => p_minutos);
  end if;
  t := p_inicio at time zone 'America/Sao_Paulo';
  loop
    i := i + 1;
    exit when i > 40;
    if extract(isodow from t)::int = any (c.dias_semana) then
      abre := date_trunc('day', t) + c.hora_inicio;
      fecha := date_trunc('day', t) + c.hora_fim;
      if t < abre then t := abre; end if;
      if t < fecha then
        dispo := extract(epoch from (fecha - t)) / 60;
        if resto <= dispo then return (t + make_interval(secs => resto * 60)) at time zone 'America/Sao_Paulo'; end if;
        resto := resto - dispo;
      end if;
    end if;
    t := date_trunc('day', t) + interval '1 day';
  end loop;
  return p_inicio + make_interval(mins => p_minutos);
end;
$function$;

CREATE OR REPLACE FUNCTION public.crono_salvar_modelo(p_projeto uuid, p_nome text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid;
begin
  if not public.eh_admin() or not public.crono_projeto_da_minha(p_projeto) then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  insert into public.crono_modelos (nome) values (trim(p_nome)) returning id into v_id;
  insert into public.crono_modelo_tarefas (modelo_id, codigo, pai, ordem, nome, nivel, grupo, duracao, predecessoras)
  select v_id, codigo, pai, ordem, nome, nivel, grupo, duracao, predecessoras from public.crono_tarefas where projeto_id = p_projeto and aplica;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.registrar_download_portal(p_item uuid, p_modo text, p_titulo text DEFAULT NULL::text, p_categoria text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q record; it public.portal_itens;
begin
  select * into q from public.quem_sou();
  if not found then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_item is not null then select * into it from public.portal_itens where id = p_item and public.emp_da_minha(empreendimento_id); end if;
  insert into public.portal_downloads (nome, email, papel, imobiliaria, item_id, categoria, titulo, modo)
  values (q.nome, q.email, q.papel, q.imobiliaria, it.id, coalesce(it.categoria, p_categoria),
          left(coalesce(it.titulo, p_titulo, 'Arquivo'), 200), case when p_modo in ('arquivo','link','visualizar','zip') then p_modo else 'arquivo' end);
end;
$function$;

CREATE OR REPLACE FUNCTION public.tabela_para_editar(p_tabela uuid)
 RETURNS tabelas_preco
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t public.tabelas_preco;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select * into t from public.tabelas_preco where id = p_tabela and public.emp_da_minha(empreendimento_id) for update;
  if not found then raise exception 'TABELA_NAO_ENCONTRADA'; end if;
  if t.vigente_desde is not null and t.vigente_desde <= now() then
    raise exception 'TABELA_JA_VIGENTE' using hint = 'Tabela vigente ou encerrada não muda. Crie uma nova tabela.';
  end if;
  return t;
end;
$function$;

CREATE OR REPLACE FUNCTION public.series_tabela(p_tabela uuid, p_unidade uuid, p_data date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with i as (select * from public.tabelas_preco_itens where tabela_id = p_tabela and unidade_id = p_unidade
              and exists (select 1 from public.tabelas_preco t where t.id = p_tabela and public.emp_visivel(t.empreendimento_id))),
       m as (select public.mes_venda_tabela(p_tabela, p_data) as venda,
                    (select c.mes_entrega from public.comercial c join public.tabelas_preco t on t.empreendimento_id = c.empreendimento_id where t.id = p_tabela) as entrega),
       s as (
         select cs.*, i.preco,
                ((case cs.base when 'venda' then m.venda else m.entrega end) + make_interval(months => cs.meses))::date as inicio,
                m.entrega
           from public.captacoes_series cs join i on cs.tabela_id = i.tabela_id and cs.captacao = i.captacao, m
       ),
       q as (
         select s.*, coalesce(s.qtd, greatest(1,
                  floor(public.meses_entre(s.inicio, (s.entrega + make_interval(months => s.fim_meses))::date)::numeric
                        / public.passo_meses(s.periodicidade))::int + 1)) as n
           from s
       )
  select coalesce(jsonb_agg(jsonb_build_object('rotulo', rotulo, 'qtd', n, 'periodicidade', periodicidade,
                                               'vencimento', inicio, 'valor', percentual * preco / n) order by ordem), '[]')
    from q;
$function$;

-- ---------------------------------------------------------------- 3. tabelas de venda antigas, sem dono
drop policy if exists precos_edicao on public.precos_tipo;
drop policy if exists precos_leitura on public.precos_tipo;
drop policy if exists tabelas_edicao on public.tabelas_venda;
drop policy if exists tabelas_leitura on public.tabelas_venda;
drop policy if exists series_edicao on public.tabelas_series;
drop policy if exists series_leitura on public.tabelas_series;
revoke all on public.precos_tipo, public.tabelas_venda, public.tabelas_series from anon, authenticated;
revoke all on function public.salvar_tabela_venda(text, jsonb) from public, anon, authenticated;
