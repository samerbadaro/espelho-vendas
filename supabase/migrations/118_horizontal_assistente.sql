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
