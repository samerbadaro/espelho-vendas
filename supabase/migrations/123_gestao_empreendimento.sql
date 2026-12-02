-- 123: Gestão do Empreendimento — projetos gerenciais, fotografias (Base 0 e acompanhamentos),
-- valores mês a mês por classe e de-para dos relatórios do ERP. Só o administrador vê e altera.
--
-- O banco guarda os LANÇAMENTOS (realizado, carteira, ajustes à mão e a Base 0).
-- O a realizar é calculado na tela pelos parâmetros; ao fechar, a fotografia guarda o resultado
-- completo (classe × mês) e os indicadores, e fica travada: nada dela muda depois.

create table if not exists public.gestao_projetos (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null check (length(trim(nome)) >= 2),
  cidade            text,
  tipo              text not null default 'vertical' check (tipo in ('vertical', 'horizontal')),
  inicio            date not null check (extract(day from inicio) = 1),
  entrega           date not null check (extract(day from entrega) = 1),
  termino           date not null check (extract(day from termino) = 1),
  empreendimento_id uuid references public.empreendimentos (id) on delete set null,
  observacao        text,
  arquivado         boolean not null default false,
  criado_em         timestamptz not null default now(),
  criado_por        text default public.meu_email(),
  check (inicio <= entrega and entrega <= termino)
);

create table if not exists public.gestao_fotografias (
  id           uuid primary key default gen_random_uuid(),
  projeto_id   uuid not null references public.gestao_projetos (id) on delete cascade,
  nome         text not null check (length(trim(nome)) >= 2),
  base         boolean not null default false,          -- Base 0 (viabilidade)
  data_corte   date check (data_corte is null or extract(day from data_corte) = 1), -- último mês realizado; nula na Base 0
  status       text not null default 'aberta' check (status in ('aberta', 'fechada')),
  parametros   jsonb not null default '{}'::jsonb,
  curva        jsonb not null default '[]'::jsonb,       -- [{mes, realizado, previsto}] em % do mês
  resultado    jsonb,                                     -- ao fechar: {classe: {mes: valor}}
  resumo       jsonb,                                     -- ao fechar: totais e indicadores
  origem_id    uuid references public.gestao_fotografias (id) on delete set null,
  observacao   text,
  criada_em    timestamptz not null default now(),
  criada_por   text default public.meu_email(),
  fechada_em   timestamptz,
  fechada_por  text,
  check (base or data_corte is not null)
);
create unique index if not exists gestao_fotografias_uma_base on public.gestao_fotografias (projeto_id) where base;
create index if not exists gestao_fotografias_projeto_idx on public.gestao_fotografias (projeto_id, criada_em);

create table if not exists public.gestao_valores (
  fotografia_id uuid not null references public.gestao_fotografias (id) on delete cascade,
  classe        text not null check (classe ~ '^[a-z_]+$'),
  mes           date not null check (extract(day from mes) = 1),
  valor         numeric(16, 2) not null,
  primary key (fotografia_id, classe, mes)
);

create table if not exists public.gestao_depara (
  projeto_id uuid not null references public.gestao_projetos (id) on delete cascade,
  conta      text not null,
  classe     text not null check (classe ~ '^[a-z_]+$' or classe = 'ignorar'),
  primary key (projeto_id, conta)
);

alter table public.gestao_projetos enable row level security;
alter table public.gestao_fotografias enable row level security;
alter table public.gestao_valores enable row level security;
alter table public.gestao_depara enable row level security;

drop policy if exists gestao_projetos_admin on public.gestao_projetos;
create policy gestao_projetos_admin on public.gestao_projetos for all to authenticated using (public.eh_admin()) with check (public.eh_admin());
drop policy if exists gestao_fotografias_admin on public.gestao_fotografias;
create policy gestao_fotografias_admin on public.gestao_fotografias for all to authenticated using (public.eh_admin()) with check (public.eh_admin());
drop policy if exists gestao_valores_admin on public.gestao_valores;
create policy gestao_valores_admin on public.gestao_valores for all to authenticated using (public.eh_admin()) with check (public.eh_admin());
drop policy if exists gestao_depara_admin on public.gestao_depara;
create policy gestao_depara_admin on public.gestao_depara for all to authenticated using (public.eh_admin()) with check (public.eh_admin());

revoke all on public.gestao_projetos, public.gestao_fotografias, public.gestao_valores, public.gestao_depara from anon;
grant select, insert, update, delete on public.gestao_projetos, public.gestao_fotografias, public.gestao_valores, public.gestao_depara to authenticated;

-- Fotografia fechada não muda: nem ela, nem os valores dela. Só pode ser apagada a aberta.
create or replace function public.gestao_trava_fotografia() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'fechada' and exists (select 1 from public.gestao_projetos where id = old.projeto_id) then
      raise exception 'FOTOGRAFIA_FECHADA' using hint = 'Fotografia fechada não pode ser apagada.';
    end if;
    return old;
  end if;
  if old.status = 'fechada' then
    raise exception 'FOTOGRAFIA_FECHADA' using hint = 'Fotografia fechada não pode ser alterada. Crie uma nova a partir dela.';
  end if;
  if new.base is distinct from old.base or new.projeto_id is distinct from old.projeto_id then
    raise exception 'FOTOGRAFIA_IMUTAVEL';
  end if;
  return new;
end $$;
drop trigger if exists gestao_trava_fotografia on public.gestao_fotografias;
create trigger gestao_trava_fotografia before update or delete on public.gestao_fotografias
  for each row execute function public.gestao_trava_fotografia();

create or replace function public.gestao_trava_valores() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id uuid := coalesce(new.fotografia_id, old.fotografia_id);
begin
  if exists (select 1 from public.gestao_fotografias where id = v_id and status = 'fechada') then
    raise exception 'FOTOGRAFIA_FECHADA' using hint = 'Fotografia fechada não pode ser alterada.';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists gestao_trava_valores on public.gestao_valores;
create trigger gestao_trava_valores before insert or update or delete on public.gestao_valores
  for each row execute function public.gestao_trava_valores();

revoke all on function public.gestao_trava_fotografia() from public, anon, authenticated;
revoke all on function public.gestao_trava_valores() from public, anon, authenticated;

-- Nova fotografia a partir de outra (copia parâmetros, curva e lançamentos).
-- Sem origem: parte da última fechada do projeto (ou da Base 0).
create or replace function public.gestao_nova_fotografia(p_projeto uuid, p_nome text, p_corte date, p_origem uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_origem public.gestao_fotografias; v_id uuid;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_corte is null then raise exception 'CORTE_OBRIGATORIO'; end if;
  if p_origem is not null then
    select * into v_origem from public.gestao_fotografias where id = p_origem and projeto_id = p_projeto;
    if not found then raise exception 'ORIGEM_INVALIDA'; end if;
  else
    select * into v_origem from public.gestao_fotografias where projeto_id = p_projeto
     order by (status = 'fechada') desc, coalesce(data_corte, '1900-01-01') desc, criada_em desc limit 1;
  end if;
  insert into public.gestao_fotografias (projeto_id, nome, data_corte, parametros, curva, origem_id)
  values (p_projeto, trim(p_nome), date_trunc('month', p_corte)::date,
          coalesce(v_origem.parametros, '{}'::jsonb), coalesce(v_origem.curva, '[]'::jsonb), v_origem.id)
  returning id into v_id;
  if v_origem.id is not null then
    -- valores lançados: se a origem já estava fechada, parte do resultado completo dela
    -- (o projetado vira ponto de partida); se estava aberta, dos lançamentos.
    if v_origem.status = 'fechada' and v_origem.resultado is not null then
      insert into public.gestao_valores (fotografia_id, classe, mes, valor)
      select v_id, c.key, (m.key)::date, round((m.value)::text::numeric, 2)
        from jsonb_each(v_origem.resultado) c, jsonb_each(c.value) m
       where c.key ~ '^[a-z_]+$' and (m.value)::text::numeric <> 0;
    else
      insert into public.gestao_valores (fotografia_id, classe, mes, valor)
      select v_id, classe, mes, valor from public.gestao_valores where fotografia_id = v_origem.id;
    end if;
  end if;
  return v_id;
end $$;
revoke all on function public.gestao_nova_fotografia(uuid, text, date, uuid) from public, anon;
grant execute on function public.gestao_nova_fotografia(uuid, text, date, uuid) to authenticated;

-- Fecha a fotografia com o resultado calculado na tela.
create or replace function public.gestao_fechar_fotografia(p_id uuid, p_resultado jsonb, p_resumo jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if jsonb_typeof(p_resultado) is distinct from 'object' then raise exception 'RESULTADO_INVALIDO'; end if;
  update public.gestao_fotografias
     set status = 'fechada', resultado = p_resultado, resumo = p_resumo, fechada_em = now(), fechada_por = public.meu_email()
   where id = p_id and status = 'aberta';
  if not found then raise exception 'FOTOGRAFIA_FECHADA'; end if;
end $$;
revoke all on function public.gestao_fechar_fotografia(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.gestao_fechar_fotografia(uuid, jsonb, jsonb) to authenticated;

-- Estoque do empreendimento ligado: disponíveis, Reserva Técnica e bloqueadas, com o preço da tabela vigente
-- e as séries da captação 1 (para sugerir o fluxo de pagamento).
create or replace function public.gestao_estoque(p_emp uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_tab uuid; v jsonb;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  v_tab := public.tabela_vigente(p_emp);
  select jsonb_build_object(
    'tabela', (select jsonb_build_object('id', t.id, 'nome', t.nome, 'mes_referencia', t.mes_referencia) from public.tabelas_preco t where t.id = v_tab),
    'mes_entrega', (select mes_entrega from public.comercial c where c.empreendimento_id = p_emp limit 1),
    'unidades', coalesce((
      select jsonb_agg(jsonb_build_object('status', s.status, 'unidades', s.n, 'vgv', s.vgv, 'sem_preco', s.sem_preco))
        from (select u.status::text as status, count(*) as n, coalesce(sum(i.preco), 0) as vgv, count(*) filter (where i.preco is null) as sem_preco
                from public.unidades u left join public.tabelas_preco_itens i on i.tabela_id = v_tab and i.unidade_id = u.id
               where u.empreendimento_id = p_emp and u.status::text in ('disponivel', 'reserva_tecnica', 'bloqueada')
               group by u.status) s), '[]'::jsonb),
    'series', coalesce((
      select jsonb_agg(jsonb_build_object('rotulo', cs.rotulo, 'periodicidade', cs.periodicidade, 'percentual', cs.percentual,
                                          'qtd', cs.qtd, 'base', cs.base, 'meses', cs.meses, 'fim_meses', cs.fim_meses) order by cs.ordem)
        from public.captacoes_series cs where cs.tabela_id = v_tab and cs.captacao = 1), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke all on function public.gestao_estoque(uuid) from public, anon;
grant execute on function public.gestao_estoque(uuid) to authenticated;
