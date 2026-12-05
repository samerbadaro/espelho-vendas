-- 066 — Preços pela tela (04/12/2026)
--   Preço da unidade = preço do m² da tipologia × área × peso ÷ peso médio da tipologia × ajuste da unidade.
--   unidades.ajuste_preco: multiplicador próprio da unidade (1 = preço da tabela). Permite mudar o preço de uma
--   unidade ou de um grupo sem mexer no peso (o peso entra na média da tipologia e mexeria nas outras).
--   Propostas já feitas guardam os próprios valores: a mudança vale para as novas simulações e a tabela em PDF.

alter table public.unidades add column if not exists ajuste_preco numeric(12, 8) not null default 1 check (ajuste_preco > 0);

create table if not exists public.precos_alteracoes (
  id         bigserial primary key,
  feita_em   timestamptz not null default now(),
  feita_por  text,
  descricao  text not null,
  detalhes   jsonb not null default '{}'
);
alter table public.precos_alteracoes enable row level security;
revoke all on public.precos_alteracoes from anon, authenticated;
grant select on public.precos_alteracoes to authenticated;
drop policy if exists precos_alteracoes_leitura on public.precos_alteracoes;
create policy precos_alteracoes_leitura on public.precos_alteracoes for select using (public.eh_admin());

-- preço do m² de cada tipologia: p_precos = {"I": 12000, "II": 12600}
create or replace function public.salvar_precos_m2(p_precos jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k text; v numeric; antes jsonb;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select coalesce(jsonb_object_agg(tipo, preco_m2), '{}') into antes from public.precos_tipo;
  for k, v in select key, value::numeric from jsonb_each_text(p_precos) loop
    if v is null or v <= 0 then raise exception 'PRECO_INVALIDO'; end if;
    update public.precos_tipo set preco_m2 = round(v, 2) where tipo = k;
    if not found then raise exception 'TIPOLOGIA_DESCONHECIDA'; end if;
  end loop;
  insert into public.precos_alteracoes (feita_por, descricao, detalhes)
  values (public.meu_email(), 'Preço do m² das tipologias', jsonb_build_object('antes', antes, 'depois', p_precos));
end;
$$;

-- ajuste de unidades: p_ajustes = [{"id": "...", "ajuste": 1.03}]
create or replace function public.salvar_ajustes_unidades(p_ajustes jsonb, p_descricao text default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if exists (select 1 from jsonb_array_elements(p_ajustes) a where (a->>'ajuste')::numeric is null or (a->>'ajuste')::numeric <= 0) then
    raise exception 'AJUSTE_INVALIDO';
  end if;
  insert into public.precos_alteracoes (feita_por, descricao, detalhes)
  select public.meu_email(), coalesce(nullif(trim(p_descricao), ''), 'Preço de unidades'),
         jsonb_build_object('unidades', jsonb_agg(jsonb_build_object('numero', u.numero, 'antes', u.ajuste_preco, 'depois', round((a->>'ajuste')::numeric, 8))))
    from jsonb_array_elements(p_ajustes) a join public.unidades u on u.id = (a->>'id')::uuid;
  update public.unidades u set ajuste_preco = round((a->>'ajuste')::numeric, 8)
    from jsonb_array_elements(p_ajustes) a where u.id = (a->>'id')::uuid;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.salvar_precos_m2(jsonb) from public, anon;
revoke all on function public.salvar_ajustes_unidades(jsonb, text) from public, anon;
grant execute on function public.salvar_precos_m2(jsonb) to authenticated;          -- conferem eh_admin() por dentro
grant execute on function public.salvar_ajustes_unidades(jsonb, text) to authenticated;
