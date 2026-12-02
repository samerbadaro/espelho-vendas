-- Atualização do banco de TESTES (espelho-v2) — 02/12/2026
-- Rodar uma vez no SQL Editor do projeto espelho-v2 (NUNCA no projeto do Duo Haus).
-- 118: empreendimento horizontal (lotes, quadras, implantação), tabela por classificação
--      e o assistente "Montar empreendimento".
-- Depois: o Vale dos Buritis hipotético (391 lotes, status fictícios), em preparação.

-- >>>>> 118_horizontal_assistente
-- =====================================================================
-- 118 — Empreendimento horizontal e assistente de novo empreendimento
--  * Empreendimento vertical ou horizontal.
--  * Lote: quadra, lote, frente, fundos, esquina, classificação e posição
--    na imagem da implantação (de 0 a 1, para valer em qualquer tamanho).
--  * Importação de lotes por planilha e geração das unidades do prédio
--    (andares × unidades por andar), sem depender de SQL.
--  * Tabela por classificação: preço = área × R$/m² da classe × fator.
--  * Situação do empreendimento (o que falta) e ativação. Empreendimento
--    inativo = em preparação: só a equipe vê.
-- =====================================================================
begin;

alter table public.empreendimentos add column if not exists tipo text not null default 'vertical'
  check (tipo in ('vertical', 'horizontal'));
alter table public.config add column if not exists implantacao_url text;
alter table public.unidades add column if not exists quadra text;
alter table public.unidades add column if not exists lote text;
alter table public.unidades add column if not exists frente numeric(8, 2);
alter table public.unidades add column if not exists fundos numeric(8, 2);
alter table public.unidades add column if not exists esquina boolean not null default false;
alter table public.unidades add column if not exists classificacao smallint check (classificacao between 1 and 9);
alter table public.unidades add column if not exists mapa_x numeric(7, 6) check (mapa_x between 0 and 1);
alter table public.unidades add column if not exists mapa_y numeric(7, 6) check (mapa_y between 0 and 1);
alter table public.tabelas_preco add column if not exists parametros jsonb not null default '{}';

-- ---------------------------------------------------------------------
create or replace function public.definir_tipo_empreendimento(p_emp uuid, p_tipo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_tipo not in ('vertical', 'horizontal') then raise exception 'TIPO_INVALIDO'; end if;
  if exists (select 1 from public.unidades where empreendimento_id = p_emp)
     and (select tipo from public.empreendimentos where id = p_emp) <> p_tipo then
    raise exception 'TIPO_COM_UNIDADES' using hint = 'O empreendimento já tem unidades: o tipo não muda.';
  end if;
  update public.empreendimentos set tipo = p_tipo where id = p_emp;
end;
$$;

create or replace function public.salvar_implantacao(p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  update public.config set implantacao_url = nullif(trim(p_url), '') where empreendimento_id = public.empreendimento_atual();
end;
$$;

/** Ponto do lote na implantação (x, y de 0 a 1). Vazio tira o ponto. */
create or replace function public.posicionar_lote(p_unidade uuid, p_x numeric, p_y numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if (p_x is null) <> (p_y is null) or p_x not between 0 and 1 or p_y not between 0 and 1 then raise exception 'POSICAO_INVALIDA'; end if;
  update public.unidades set mapa_x = round(p_x, 6), mapa_y = round(p_y, 6)
   where id = p_unidade and empreendimento_id = public.empreendimento_atual();
  if not found then raise exception 'UNIDADE_NAO_ENCONTRADA'; end if;
end;
$$;

/** QD01LT07: quadra e lote numéricos com dois dígitos; letras ficam como vieram (QDALT07). */
create or replace function public.numero_lote(p_quadra text, p_lote text) returns text
language sql immutable as $$
  select 'QD' || case when p_quadra ~ '^\d+$' then lpad(p_quadra, 2, '0') else p_quadra end
      || 'LT' || case when p_lote ~ '^\d+$' then lpad(p_lote, 2, '0') else p_lote end;
$$;

/**
 * Lotes por planilha: [{quadra, lote, area, classificacao?, frente?, fundos?, esquina?, status?}]
 * Lote novo entra com o status informado (padrão: disponível); lote existente só atualiza medidas
 * e classificação (o status segue pelo espelho). Com p_remover, tira os lotes que não estão no
 * arquivo, desde que estejam disponíveis ou bloqueados e sem negociação.
 */
create or replace function public.importar_lotes(p_linhas jsonb, p_remover boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid := public.empreendimento_atual();
  erros text[] := '{}';
  l record; v_num text; v_andar int; v_pos int; v_novos int := 0; v_atual int := 0; v_rem int := 0; i int := 0;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if (select tipo from public.empreendimentos where id = v_emp) <> 'horizontal' then raise exception 'EMPREENDIMENTO_NAO_HORIZONTAL'; end if;
  if jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) = 0 then raise exception 'PLANILHA_VAZIA'; end if;

  drop table if exists _l;
  create temp table _l on commit drop as
  select row_number() over () as linha, upper(trim(x.quadra)) as quadra, upper(trim(x.lote)) as lote, x.area, x.classificacao,
         x.frente, x.fundos, coalesce(x.esquina, false) as esquina, lower(coalesce(nullif(trim(x.status), ''), 'disponivel')) as status
    from jsonb_to_recordset(p_linhas) as x(quadra text, lote text, area numeric, classificacao int, frente numeric, fundos numeric, esquina boolean, status text);

  for l in select * from _l order by linha loop
    if coalesce(l.quadra, '') = '' or coalesce(l.lote, '') = '' then erros := erros || ('Linha ' || l.linha || ': quadra e lote são obrigatórios');
    elsif l.area is null or l.area <= 0 then erros := erros || ('QD ' || l.quadra || ' LT ' || l.lote || ': área inválida');
    elsif l.classificacao is not null and l.classificacao not between 1 and 9 then erros := erros || ('QD ' || l.quadra || ' LT ' || l.lote || ': classificação de 1 a 9');
    elsif l.status not in ('disponivel', 'bloqueada', 'permutante', 'reservada', 'vendida') then
      erros := erros || ('QD ' || l.quadra || ' LT ' || l.lote || ': status "' || l.status || '" não aceito (use disponivel, bloqueada, permutante, reservada ou vendida)');
    end if;
  end loop;
  if exists (select 1 from _l group by quadra, lote having count(*) > 1) then
    erros := erros || (select string_agg('QD ' || quadra || ' LT ' || lote || ' repetido', '; ') from (select quadra, lote from _l group by 1, 2 having count(*) > 1) d);
  end if;
  if array_length(erros, 1) > 0 then return jsonb_build_object('ok', false, 'erros', to_jsonb(erros[1:30]), 'total_erros', array_length(erros, 1)); end if;

  for l in select * from _l order by linha loop
    i := i + 1;
    v_num := public.numero_lote(l.quadra, l.lote);
    if exists (select 1 from public.unidades where empreendimento_id = v_emp and numero = v_num) then
      update public.unidades set quadra = l.quadra, lote = l.lote, area_privativa = l.area, classificacao = l.classificacao,
             frente = l.frente, fundos = l.fundos, esquina = l.esquina, tipologia = 'Lote', atualizado_em = now()
       where empreendimento_id = v_emp and numero = v_num;
      v_atual := v_atual + 1;
    else
      -- andar = quadra e posição = lote quando são números; senão, uma faixa reservada
      v_andar := coalesce(nullif(regexp_replace(l.quadra, '\D', '', 'g'), '')::int, 9000 + i);
      v_pos := coalesce(nullif(regexp_replace(l.lote, '\D', '', 'g'), '')::int, 9000 + i);
      if exists (select 1 from public.unidades where empreendimento_id = v_emp and andar = v_andar and posicao = v_pos) then
        v_andar := 9000 + i; v_pos := 9000 + i;
      end if;
      insert into public.unidades (empreendimento_id, numero, andar, posicao, area_privativa, tipologia, status,
                                   quadra, lote, classificacao, frente, fundos, esquina)
      values (v_emp, v_num, v_andar, v_pos, l.area, 'Lote', l.status::public.status_unidade,
              l.quadra, l.lote, l.classificacao, l.frente, l.fundos, l.esquina);
      v_novos := v_novos + 1;
    end if;
  end loop;

  if p_remover then
    delete from public.unidades u
     where u.empreendimento_id = v_emp and u.quadra is not null
       and u.status in ('disponivel', 'bloqueada')
       and not exists (select 1 from _l where public.numero_lote(_l.quadra, _l.lote) = u.numero)
       and not exists (select 1 from public.negociacoes n where n.unidade_id = u.id)
       and not exists (select 1 from public.propostas p where p.unidade_id = u.id);
    get diagnostics v_rem = row_count;
  end if;
  return jsonb_build_object('ok', true, 'novos', v_novos, 'atualizados', v_atual, 'removidos', v_rem);
end;
$$;

/** Prédio: andares × unidades por andar, com área e tipologia por final. Só em empreendimento sem unidades. */
create or replace function public.gerar_unidades_predio(p_primeiro int, p_ultimo int, p_por_andar int, p_finais jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_emp uuid := public.empreendimento_atual(); a int; p int; n int := 0; f jsonb;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if (select tipo from public.empreendimentos where id = v_emp) <> 'vertical' then raise exception 'EMPREENDIMENTO_NAO_VERTICAL'; end if;
  if exists (select 1 from public.unidades where empreendimento_id = v_emp) then raise exception 'JA_TEM_UNIDADES'; end if;
  if p_primeiro is null or p_ultimo is null or p_ultimo < p_primeiro or p_ultimo - p_primeiro > 120
     or p_por_andar is null or p_por_andar not between 1 and 30 then raise exception 'DIMENSOES_INVALIDAS'; end if;
  for a in p_primeiro .. p_ultimo loop
    for p in 1 .. p_por_andar loop
      f := coalesce(p_finais -> (p - 1), '{}');
      insert into public.unidades (empreendimento_id, numero, andar, posicao, area_privativa, tipologia)
      values (v_emp, a::text || lpad(p::text, 2, '0'), a, p, nullif(f ->> 'area', '')::numeric, nullif(trim(f ->> 'tipologia'), ''));
      n := n + 1;
    end loop;
  end loop;
  return n;
end;
$$;

/**
 * Preço dos lotes pela classificação: área × R$/m² da classe × fator.
 * p = {classes: {"1": {"nome": "Médio", "m2": 669.68}, ...}, fator: 1.0506, captacao: 1}
 */
create or replace function public.precificar_por_classificacao(p_tabela uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.tabelas_preco; v_fator numeric := coalesce((p ->> 'fator')::numeric, 1); v_cap smallint := coalesce((p ->> 'captacao')::smallint, 1);
        v_n int; v_sem int;
begin
  t := public.tabela_para_editar(p_tabela);
  if v_fator <= 0 then raise exception 'FATOR_INVALIDO'; end if;
  if not exists (select 1 from public.captacoes where tabela_id = p_tabela and numero = v_cap) then raise exception 'CAPTACAO_INEXISTENTE'; end if;
  if exists (select 1 from jsonb_each(coalesce(p -> 'classes', '{}')) c where coalesce((c.value ->> 'm2')::numeric, 0) <= 0) then
    raise exception 'VALOR_M2_INVALIDO';
  end if;
  insert into public.tabelas_preco_itens (tabela_id, unidade_id, preco, captacao)
  select p_tabela, u.id, round(u.area_privativa * (p -> 'classes' -> u.classificacao::text ->> 'm2')::numeric * v_fator, 2), v_cap
    from public.unidades u
   where u.empreendimento_id = t.empreendimento_id and u.area_privativa > 0
     and p -> 'classes' ? u.classificacao::text
  on conflict (tabela_id, unidade_id) do update set preco = excluded.preco, captacao = excluded.captacao;
  get diagnostics v_n = row_count;
  select count(*) into v_sem from public.unidades u
   where u.empreendimento_id = t.empreendimento_id
     and not exists (select 1 from public.tabelas_preco_itens i where i.tabela_id = p_tabela and i.unidade_id = u.id);
  update public.tabelas_preco set parametros = jsonb_build_object('classes', p -> 'classes', 'fator', v_fator, 'captacao', v_cap), atualizada_em = now()
   where id = p_tabela;
  return jsonb_build_object('precificados', v_n, 'sem_preco', v_sem);
end;
$$;

/** O que falta para o empreendimento ir ao ar (para o assistente). */
create or replace function public.situacao_empreendimento(p_emp uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_emp uuid := coalesce(p_emp, public.empreendimento_atual()); e public.empreendimentos; c public.config; co public.comercial;
  v_tab uuid; v_rasc uuid; v_un int; v_lotes_sem_ponto int; v_sem_preco int; v_sem_area int; v_sem_classe int;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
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
$$;

create or replace function public.acesso_empreendimento_imob(p_imob uuid, p_emp uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.imobiliarias_bloqueios b where b.imobiliaria_id = p_imob and b.empreendimento_id = p_emp);
$$;

create or replace function public.ativar_empreendimento(p_emp uuid, p_ativo boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare s jsonb;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_ativo then
    s := public.situacao_empreendimento(p_emp);
    if (s ->> 'unidades')::int = 0 then raise exception 'SEM_UNIDADES'; end if;
    if s ->> 'tabela_vigente' is null then raise exception 'SEM_TABELA_VIGENTE'; end if;
  end if;
  update public.empreendimentos set ativo = p_ativo where id = p_emp;
end;
$$;

revoke all on function public.acesso_empreendimento_imob(uuid, uuid), public.numero_lote(text, text) from public, anon, authenticated;
revoke all on function public.definir_tipo_empreendimento(uuid, text), public.salvar_implantacao(text), public.posicionar_lote(uuid, numeric, numeric),
  public.importar_lotes(jsonb, boolean), public.gerar_unidades_predio(int, int, int, jsonb), public.precificar_por_classificacao(uuid, jsonb),
  public.situacao_empreendimento(uuid), public.ativar_empreendimento(uuid, boolean) from public, anon;
grant execute on function public.definir_tipo_empreendimento(uuid, text), public.salvar_implantacao(text), public.posicionar_lote(uuid, numeric, numeric),
  public.importar_lotes(jsonb, boolean), public.gerar_unidades_predio(int, int, int, jsonb), public.precificar_por_classificacao(uuid, jsonb),
  public.situacao_empreendimento(uuid), public.ativar_empreendimento(uuid, boolean) to authenticated;

commit;

-- >>>>> seed_vale_dos_buritis
-- =====================================================================
-- Empreendimento horizontal hipotético (só no projeto de testes): Vale dos Buritis (VB)
--  391 lotes em 19 quadras: quadra, lote, área e classificação vêm da tabela de vendas
--  enviada como exemplo; os status são sorteados (fictícios). Nenhum dado de cliente,
--  corretor ou imobiliária.
--  Preço = área × R$/m² da classificação × 1,03 × 1,02 (1 Médio 669,68 · 2 Padrão 775 ·
--  3 Bom 850 · 4 Excelente 875,73). Plano: sinal 7,5% em 6x + saldo em 180 mensais.
--  Fica em preparação (inativo): a implantação e a ativação são feitas no assistente.
--  Pode rodar mais de uma vez: se o VB já existir, não faz nada.
-- =====================================================================
do $$
declare
  v_emp uuid; v_base uuid := public.empreendimento_padrao(); v_tab uuid;
  v_par jsonb := '{"classes": {"1": {"nome": "Médio", "m2": 669.68}, "2": {"nome": "Padrão", "m2": 775}, "3": {"nome": "Bom", "m2": 850}, "4": {"nome": "Excelente", "m2": 875.73}}, "fator": 1.0506, "captacao": 1}';
begin
  if exists (select 1 from public.empreendimentos where sigla = 'VB') then return; end if;

  insert into public.empreendimentos (slug, sigla, nome, ativo, ordem, tipo, fase, cidade)
  values ('vale-dos-buritis', 'VB', 'Vale dos Buritis', false, 2, 'horizontal', 'lancamento', 'Rio Verde, GO') returning id into v_emp;

  insert into public.config
  select (jsonb_populate_record(null::public.config, to_jsonb(c) || jsonb_build_object(
            'id', nextval('public.config_id_seq'), 'empreendimento_id', v_emp, 'nome_empreendimento', 'Vale dos Buritis',
            'cidade', 'Rio Verde, GO', 'logo_url', null, 'logo_escuro_url', null, 'imagem_login_url', null, 'implantacao_url', null,
            'publico_ativo', false, 'modulo_pastas', true, 'modulo_funil', true, 'modulo_portal', true, 'modulo_rodadas', false,
            'modulo_meeting', false, 'modulo_tv', false, 'cor_primaria', '#2F4A2C', 'cor_destaque', '#C9A43D', 'cor_apoio', '#E7EDE3',
            'atualizado_em', now()))).*
    from public.config c where c.empreendimento_id = v_base;

  insert into public.comercial
  select (jsonb_populate_record(null::public.comercial, to_jsonb(c) || jsonb_build_object(
            'id', nextval('public.comercial_id_seq'), 'empreendimento_id', v_emp,
            'mes_tabela', date_trunc('month', now())::date, 'mes_entrega', '2028-12-01',
            'vendedora', 'Vale dos Buritis SPE Ltda. (hipotética)', 'vendedora_cnpj', null, 'atualizado_em', now()))).*
    from public.comercial c where c.empreendimento_id = v_base;
  insert into public.fila_config (empreendimento_id) values (v_emp) on conflict do nothing;

  insert into public.unidades (empreendimento_id, numero, andar, posicao, area_privativa, tipologia, status, quadra, lote, classificacao)
  select v_emp, 'QD' || lpad(q::text, 2, '0') || 'LT' || lpad(l::text, 2, '0'), q, l, a, 'Lote', s::public.status_unidade,
         lpad(q::text, 2, '0'), lpad(l::text, 2, '0'), t
    from (values (1,1,1459.89,2,'reservada'),(1,2,1378.63,2,'vendida'),(1,3,1443.06,2,'bloqueada'),(1,4,660.27,2,'disponivel'),(1,5,667.43,2,'vendida'),(1,6,640.77,2,'bloqueada'),(1,7,644.11,2,'disponivel'),(1,8,650.82,2,'disponivel'),(1,9,693.03,2,'disponivel'),(1,10,776.35,2,'disponivel'),(1,11,833.56,2,'vendida'),(1,12,854.62,3,'reservada'),(1,13,874.27,3,'vendida'),(1,14,875.94,2,'disponivel'),(1,15,884.39,2,'disponivel'),(1,16,887.41,2,'bloqueada'),(1,17,868.19,2,'disponivel'),(1,18,841.48,2,'disponivel'),(1,19,878.85,2,'vendida'),(1,20,838.67,2,'vendida'),(1,21,1721.10,2,'reservada'),(1,22,1294.11,2,'disponivel'),(1,23,1293.62,2,'vendida'),(1,24,1377.53,2,'disponivel'),(1,25,705.59,2,'disponivel'),(1,26,705.59,3,'disponivel'),(1,27,688.77,3,'disponivel'),(1,28,688.77,2,'disponivel'),(1,29,1373.33,2,'disponivel'),(1,30,1328.81,2,'disponivel'),(1,31,1214.02,2,'vendida'),(1,32,1216.41,2,'disponivel'),(2,1,1370.13,3,'disponivel'),(2,2,1256.19,3,'disponivel'),(2,3,1252.93,3,'vendida'),(2,4,1524.43,3,'disponivel'),(2,5,1200.65,2,'bloqueada'),(2,6,1204.06,2,'vendida'),(2,7,1200.15,2,'disponivel'),(2,8,1200.10,2,'vendida'),(2,9,1200.10,2,'vendida'),(2,10,1209.35,2,'disponivel'),(2,11,1200.10,2,'disponivel'),(2,12,1200.10,2,'disponivel'),(2,13,1200.10,2,'disponivel'),(2,14,1200.10,2,'disponivel'),(2,15,1565.81,2,'contrato'),(2,16,642.73,2,'bloqueada'),(2,17,711.17,3,'disponivel'),(2,18,671.60,3,'disponivel'),(2,19,1028.47,3,'bloqueada'),(2,20,1038.94,3,'disponivel'),(2,21,1039.12,3,'disponivel'),(2,22,1067.10,3,'disponivel'),(2,23,1019.77,3,'disponivel'),(2,24,1019.65,3,'proposta'),(2,25,1588.82,3,'disponivel'),(2,26,1553.26,4,'disponivel'),(2,27,1553.26,4,'disponivel'),(2,28,1101.57,4,'reservada'),(2,29,1121.27,4,'vendida'),(2,30,1266.28,4,'disponivel'),(3,1,766.00,2,'vendida'),(3,2,753.83,2,'reservada'),(3,3,1469.64,2,'disponivel'),(3,4,1274.90,3,'vendida'),(3,5,948.77,3,'contrato'),(3,6,799.87,3,'disponivel'),(4,1,1550.24,2,'vendida'),(4,2,1213.26,2,'reservada'),(4,3,1207.19,2,'vendida'),(4,4,1215.78,2,'vendida'),(4,5,1552.06,2,'disponivel'),(4,6,900.10,2,'vendida'),(4,7,942.96,2,'bloqueada'),(4,8,998.77,2,'bloqueada'),(4,9,1365.13,2,'disponivel'),(4,10,605.45,3,'disponivel'),(4,11,611.56,3,'vendida'),(4,12,604.56,3,'disponivel'),(4,13,608.85,3,'bloqueada'),(4,14,660.20,3,'disponivel'),(4,15,703.10,3,'disponivel'),(4,16,829.78,3,'disponivel'),(4,17,822.63,3,'disponivel'),(4,18,1053.75,3,'reservada'),(5,1,608.40,3,'disponivel'),(5,2,784.81,3,'disponivel'),(5,3,1019.65,3,'bloqueada'),(5,4,1215.06,2,'bloqueada'),(5,5,1215.06,2,'disponivel'),(5,6,1307.09,2,'disponivel'),(5,7,1209.00,2,'disponivel'),(5,8,1212.10,2,'vendida'),(5,9,1279.63,2,'vendida'),(5,10,670.78,2,'disponivel'),(5,11,737.68,2,'bloqueada'),(5,12,1032.47,2,'disponivel'),(5,13,625.31,2,'disponivel'),(5,14,633.45,2,'disponivel'),(5,15,632.83,2,'disponivel'),(5,16,635.97,2,'vendida'),(5,17,639.96,2,'vendida'),(5,18,640.25,2,'disponivel'),(5,19,636.29,2,'disponivel'),(5,20,627.95,2,'disponivel'),(5,21,628.21,3,'disponivel'),(6,1,639.75,2,'disponivel'),(6,2,1200.18,2,'disponivel'),(6,3,725.02,2,'reservada'),(6,4,605.26,2,'disponivel'),(6,5,605.46,2,'disponivel'),(6,6,605.48,2,'disponivel'),(6,7,1400.74,2,'vendida'),(6,8,1221.24,2,'disponivel'),(6,9,1221.24,2,'reservada'),(6,10,1201.30,2,'disponivel'),(6,11,1211.39,2,'vendida'),(6,12,1812.15,4,'disponivel'),(6,13,1523.53,4,'disponivel'),(6,14,1671.92,4,'disponivel'),(6,15,1665.49,4,'disponivel'),(6,16,1665.49,4,'disponivel'),(6,17,2463.39,4,'vendida'),(6,18,603.20,4,'vendida'),(6,19,608.44,4,'vendida'),(7,1,617.21,1,'disponivel'),(7,2,627.00,1,'disponivel'),(7,3,604.29,1,'vendida'),(7,4,600.07,1,'disponivel'),(7,5,600.16,1,'disponivel'),(7,6,615.32,1,'bloqueada'),(7,7,627.90,1,'contrato'),(7,8,637.55,1,'disponivel'),(7,9,644.32,1,'disponivel'),(7,10,648.20,1,'disponivel'),(7,11,649.21,1,'disponivel'),(7,12,647.33,1,'bloqueada'),(7,13,643.14,1,'proposta'),(7,14,639.17,1,'bloqueada'),(7,15,707.58,1,'bloqueada'),(7,16,726.54,1,'disponivel'),(7,17,1123.01,1,'disponivel'),(8,1,763.76,1,'disponivel'),(8,2,1213.64,1,'disponivel'),(8,3,603.82,1,'disponivel'),(8,4,651.09,1,'disponivel'),(9,1,771.64,1,'vendida'),(9,2,677.74,2,'disponivel'),(9,3,677.74,2,'vendida'),(9,4,677.74,2,'reservada'),(9,5,677.74,2,'disponivel'),(9,6,677.74,2,'vendida'),(9,7,677.74,2,'bloqueada'),(9,8,673.12,2,'vendida'),(9,9,898.92,3,'disponivel'),(9,10,1552.02,3,'disponivel'),(9,11,927.03,3,'disponivel'),(9,12,838.39,3,'disponivel'),(9,13,716.12,3,'disponivel'),(9,14,759.37,1,'disponivel'),(9,15,688.20,1,'vendida'),(9,16,679.05,1,'disponivel'),(9,17,789.09,1,'vendida'),(9,18,790.15,1,'vendida'),(9,19,790.50,1,'reservada'),(9,20,801.47,1,'bloqueada'),(9,21,801.47,1,'disponivel'),(9,22,801.47,1,'disponivel'),(9,23,1195.57,1,'vendida'),(10,1,2125.99,3,'disponivel'),(10,2,1200.00,2,'disponivel'),(10,3,1200.00,2,'disponivel'),(10,4,1200.00,2,'disponivel'),(10,5,1200.00,2,'disponivel'),(10,6,1756.41,2,'vendida'),(10,7,685.00,2,'disponivel'),(10,8,760.00,2,'disponivel'),(10,9,1258.71,2,'vendida'),(10,10,1258.71,2,'disponivel'),(10,11,1258.71,2,'disponivel'),(10,12,1258.71,2,'contrato'),(10,13,786.00,3,'disponivel'),(10,14,780.00,3,'disponivel'),(11,1,1818.50,2,'disponivel'),(11,2,1200.00,2,'disponivel'),(11,3,1200.00,2,'disponivel'),(11,4,778.80,2,'disponivel'),(11,5,778.80,2,'disponivel'),(11,6,778.80,2,'disponivel'),(11,7,778.80,2,'disponivel'),(11,8,778.80,2,'vendida'),(11,9,1054.05,1,'disponivel'),(11,10,604.22,1,'vendida'),(11,11,659.81,2,'vendida'),(11,12,777.72,2,'vendida'),(11,13,826.16,2,'vendida'),(11,14,826.16,2,'disponivel'),(11,15,826.16,2,'reservada'),(11,16,826.16,2,'vendida'),(11,17,826.16,2,'reservada'),(11,18,893.64,2,'bloqueada'),(11,19,826.16,2,'disponivel'),(11,20,826.16,2,'bloqueada'),(11,21,1477.13,2,'disponivel'),(12,1,665.72,3,'bloqueada'),(12,2,740.60,3,'bloqueada'),(12,3,789.52,3,'disponivel'),(12,4,636.78,3,'vendida'),(12,5,823.16,3,'disponivel'),(12,6,728.42,2,'bloqueada'),(12,7,1200.00,2,'vendida'),(12,8,797.00,2,'contrato'),(12,9,797.00,2,'disponivel'),(12,10,797.00,2,'disponivel'),(12,11,797.00,2,'disponivel'),(12,12,797.00,2,'disponivel'),(12,13,797.00,2,'disponivel'),(12,14,797.00,2,'disponivel'),(12,15,786.67,2,'disponivel'),(12,16,729.52,2,'disponivel'),(12,17,784.45,2,'disponivel'),(12,18,840.80,2,'bloqueada'),(12,19,840.80,2,'disponivel'),(12,20,840.80,2,'disponivel'),(12,21,840.80,2,'disponivel'),(12,22,840.80,2,'bloqueada'),(12,23,840.80,2,'vendida'),(12,24,1265.94,2,'disponivel'),(13,1,762.58,3,'disponivel'),(13,2,786.98,2,'disponivel'),(13,3,786.98,2,'disponivel'),(13,4,786.98,2,'contrato'),(13,5,786.98,2,'disponivel'),(13,6,786.98,2,'disponivel'),(13,7,786.98,2,'vendida'),(13,8,786.98,2,'disponivel'),(13,9,786.98,2,'disponivel'),(13,10,786.98,2,'disponivel'),(13,11,658.79,1,'disponivel'),(13,12,669.77,1,'disponivel'),(13,13,741.54,1,'vendida'),(13,14,787.59,1,'vendida'),(13,15,808.92,1,'disponivel'),(13,16,842.60,1,'disponivel'),(13,17,829.11,2,'disponivel'),(13,18,829.11,2,'disponivel'),(13,19,829.11,2,'disponivel'),(13,20,829.11,2,'vendida'),(13,21,829.11,2,'disponivel'),(13,22,829.11,2,'disponivel'),(13,23,829.11,2,'disponivel'),(13,24,829.11,2,'bloqueada'),(13,25,829.11,2,'reservada'),(13,26,698.56,3,'disponivel'),(13,27,720.56,3,'bloqueada'),(13,28,720.82,3,'disponivel'),(13,29,725.21,3,'vendida'),(13,30,733.75,3,'disponivel'),(14,1,604.03,2,'disponivel'),(14,2,624.22,3,'disponivel'),(14,3,706.44,3,'vendida'),(14,4,673.71,3,'contrato'),(14,5,676.86,3,'disponivel'),(14,6,728.32,3,'bloqueada'),(14,7,825.85,2,'disponivel'),(14,8,1200.00,2,'disponivel'),(14,9,1200.00,2,'disponivel'),(14,10,800.22,2,'reservada'),(14,11,800.22,2,'vendida'),(14,12,799.55,2,'bloqueada'),(14,13,619.85,1,'disponivel'),(14,14,610.11,1,'vendida'),(14,15,602.19,1,'disponivel'),(14,16,602.81,1,'bloqueada'),(14,17,604.02,1,'disponivel'),(14,18,849.65,2,'disponivel'),(14,19,850.37,2,'disponivel'),(14,20,850.37,2,'disponivel'),(14,21,850.37,2,'disponivel'),(14,22,850.37,2,'disponivel'),(14,23,849.65,2,'vendida'),(14,24,877.59,2,'reservada'),(15,1,761.20,3,'bloqueada'),(15,2,793.44,2,'disponivel'),(15,3,793.44,2,'disponivel'),(15,4,793.44,2,'contrato'),(15,5,793.44,2,'bloqueada'),(15,6,793.44,2,'disponivel'),(15,7,793.44,2,'disponivel'),(15,8,793.44,2,'disponivel'),(15,9,793.44,2,'disponivel'),(15,10,793.44,2,'disponivel'),(15,11,793.44,2,'disponivel'),(15,12,793.44,2,'disponivel'),(15,13,793.44,2,'bloqueada'),(15,14,793.44,2,'disponivel'),(15,15,793.44,2,'contrato'),(15,16,840.15,1,'disponivel'),(15,17,1874.95,1,'disponivel'),(15,18,831.37,2,'vendida'),(15,19,831.37,2,'disponivel'),(15,20,831.37,2,'disponivel'),(15,21,831.37,2,'vendida'),(15,22,831.37,2,'reservada'),(15,23,831.37,2,'disponivel'),(15,24,831.37,2,'bloqueada'),(15,25,831.37,2,'proposta'),(15,26,831.37,2,'vendida'),(15,27,831.37,2,'proposta'),(15,28,831.37,2,'proposta'),(15,29,802.74,3,'disponivel'),(15,30,693.22,3,'contrato'),(16,1,1122.44,2,'vendida'),(16,2,778.72,2,'disponivel'),(16,3,778.72,2,'vendida'),(16,4,778.72,2,'disponivel'),(16,5,778.72,2,'reservada'),(16,6,778.72,2,'disponivel'),(16,7,778.72,2,'disponivel'),(16,8,778.72,2,'disponivel'),(16,9,778.72,2,'disponivel'),(16,10,690.30,3,'vendida'),(16,11,616.57,3,'disponivel'),(16,12,651.92,3,'disponivel'),(16,13,808.23,3,'disponivel'),(16,14,642.38,2,'reservada'),(16,15,835.48,2,'disponivel'),(16,16,835.48,2,'disponivel'),(16,17,835.48,2,'disponivel'),(16,18,835.48,2,'bloqueada'),(16,19,835.48,2,'bloqueada'),(16,20,835.48,2,'reservada'),(16,21,835.48,2,'disponivel'),(16,22,835.48,2,'disponivel'),(16,23,855.06,2,'reservada'),(17,1,792.18,2,'reservada'),(17,2,792.18,2,'vendida'),(17,3,721.92,2,'vendida'),(17,4,619.13,2,'disponivel'),(17,5,602.45,2,'contrato'),(17,6,601.60,2,'contrato'),(17,7,807.77,2,'proposta'),(17,8,808.40,2,'disponivel'),(17,9,808.40,2,'disponivel'),(17,10,808.40,2,'contrato'),(17,11,808.40,2,'disponivel'),(17,12,808.40,2,'disponivel'),(17,13,808.40,2,'disponivel'),(17,14,873.05,3,'contrato'),(17,15,627.50,3,'vendida'),(17,16,625.65,3,'disponivel'),(17,17,600.35,3,'bloqueada'),(17,18,606.32,3,'contrato'),(17,19,1200.00,2,'disponivel'),(17,20,1200.00,2,'bloqueada'),(17,21,1200.00,2,'bloqueada'),(17,22,1200.00,2,'disponivel'),(18,1,887.24,3,'vendida'),(18,2,1200.00,2,'disponivel'),(18,3,1200.00,2,'bloqueada'),(18,4,1200.00,2,'disponivel'),(18,5,782.48,3,'contrato'),(18,6,771.88,2,'disponivel'),(18,7,603.12,2,'vendida'),(18,8,605.52,2,'disponivel'),(18,9,603.19,2,'disponivel'),(18,10,624.46,2,'vendida'),(18,11,604.37,2,'disponivel'),(18,12,900.10,2,'vendida'),(18,13,632.48,2,'reservada'),(18,14,605.90,2,'contrato'),(18,15,694.72,2,'vendida'),(19,1,2437.21,2,'disponivel'),(19,2,1711.00,2,'disponivel'),(19,3,1421.00,2,'vendida'),(19,4,947.33,2,'vendida'),(19,5,947.33,2,'disponivel'),(19,6,947.33,2,'disponivel'),(19,7,1366.93,2,'disponivel'),(19,8,836.75,2,'disponivel'),(19,9,832.79,2,'disponivel'),(19,10,816.72,2,'disponivel'),(19,11,1329.16,2,'disponivel'),(19,12,918.63,3,'vendida'),(19,13,935.51,3,'disponivel'),(19,14,960.98,3,'disponivel'),(19,15,995.09,3,'contrato'),(19,16,670.42,3,'disponivel'),(19,17,630.63,2,'disponivel'),(19,18,823.35,2,'disponivel')) x(q, l, a, t, s);

  insert into public.tabelas_preco (empreendimento_id, nome, mes_referencia, vigente_desde, origem, criada_por, ativada_por, parametros)
  values (v_emp, 'Tabela ' || to_char(now(), 'MM/YYYY'), date_trunc('month', now())::date, now(), 'inicial', 'sistema', 'sistema', v_par)
  returning id into v_tab;
  insert into public.captacoes (tabela_id, numero, nome) values (v_tab, 1, 'Sinal 6x + 180 mensais');
  insert into public.captacoes_series (tabela_id, captacao, ordem, rotulo, periodicidade, percentual, qtd, base, meses, fim_meses) values
    (v_tab, 1, 1, 'Sinal (6x)', 'Sinal', 0.075, 6, 'venda', 0, null),
    (v_tab, 1, 2, 'Mensais (180x)', 'Mensais', 0.925, 180, 'venda', 6, null);
  insert into public.tabelas_preco_itens (tabela_id, unidade_id, preco, captacao)
  select v_tab, u.id, round(u.area_privativa * (v_par -> 'classes' -> u.classificacao::text ->> 'm2')::numeric * 1.0506, 2), 1
    from public.unidades u where u.empreendimento_id = v_emp;
end $$;

-- >>>>> conferência (todas as colunas devem vir true)
select
  exists (select 1 from information_schema.columns where table_name = 'unidades' and column_name = 'mapa_x') as lotes_ok,
  exists (select 1 from pg_proc where proname = 'situacao_empreendimento') as assistente_ok,
  (select count(*) = 391 from public.unidades u join public.empreendimentos e on e.id = u.empreendimento_id where e.sigla = 'VB') as vale_ok,
  (select tipo = 'horizontal' and not ativo from public.empreendimentos where sigla = 'VB') as preparacao_ok;
