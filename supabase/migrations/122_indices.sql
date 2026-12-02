-- 122: índices de mercado (IPCA, IGP-M, INCC, CUB-GO...) atualizados sozinhos pelo servidor.
-- O Worker busca no Banco Central (SGS) e grava com a chave do servidor; a equipe só lê.

create table if not exists public.indices_fontes (
  codigo text primary key,
  nome text not null,
  fonte text not null,              -- 'bcb' (SGS do Banco Central) ou 'sinduscon_go'
  serie text,                       -- código da série no SGS
  unidade text not null default '%',-- '%' = variação mensal; 'R$/m²' = valor
  descricao text,
  ordem int not null default 0,
  ativo boolean not null default true,
  ultima_consulta timestamptz,
  ultimo_ok timestamptz,
  ultimo_erro text
);

create table if not exists public.indices (
  codigo text not null references public.indices_fontes(codigo) on delete cascade,
  mes date not null check (extract(day from mes) = 1),
  variacao numeric,                 -- % no mês
  valor numeric,                    -- valor (CUB em R$/m²); nulo nas séries em %
  manual boolean not null default false,
  atualizado_em timestamptz not null default now(),
  primary key (codigo, mes)
);

alter table public.indices_fontes enable row level security;
alter table public.indices enable row level security;
drop policy if exists indices_fontes_leitura on public.indices_fontes;
create policy indices_fontes_leitura on public.indices_fontes for select to authenticated using (public.eh_equipe());
drop policy if exists indices_leitura on public.indices;
create policy indices_leitura on public.indices for select to authenticated using (public.eh_equipe());
revoke all on public.indices_fontes, public.indices from anon;
grant select on public.indices_fontes, public.indices to authenticated;

insert into public.indices_fontes (codigo, nome, fonte, serie, unidade, descricao, ordem) values
  ('incc_di', 'INCC-DI', 'bcb', '192',  '%', 'Custo da construção (FGV)', 1),
  ('incc_m',  'INCC-M',  'bcb', '7456', '%', 'Custo da construção, coleta até o dia 20 (FGV)', 2),
  ('cub_go',  'CUB-GO',  'sinduscon_go', null, 'R$/m²', 'Custo Unitário Básico de Goiás, R8-N (Sinduscon-GO)', 3),
  ('ipca',    'IPCA',    'bcb', '433',  '%', 'Inflação oficial (IBGE)', 4),
  ('igpm',    'IGP-M',   'bcb', '189',  '%', 'Índice geral de preços do mercado (FGV)', 5),
  ('igpdi',   'IGP-DI',  'bcb', '190',  '%', 'Índice geral de preços (FGV)', 6),
  ('inpc',    'INPC',    'bcb', '188',  '%', 'Inflação das famílias de menor renda (IBGE)', 7),
  ('selic',   'Selic',   'bcb', '4390', '%', 'Selic acumulada no mês', 8),
  ('cdi',     'CDI',     'bcb', '4391', '%', 'CDI acumulado no mês', 9),
  ('tr',      'TR',      'bcb', '7811', '%', 'Taxa Referencial do mês', 10)
on conflict (codigo) do nothing;

-- Lançamento manual (só administrador), para quando uma fonte falhar.
create or replace function public.salvar_indice_manual(p_codigo text, p_mes date, p_variacao numeric, p_valor numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if not exists (select 1 from public.indices_fontes where codigo = p_codigo) then raise exception 'INDICE_INEXISTENTE'; end if;
  insert into public.indices (codigo, mes, variacao, valor, manual)
  values (p_codigo, date_trunc('month', p_mes)::date, p_variacao, p_valor, true)
  on conflict (codigo, mes) do update set variacao = excluded.variacao, valor = excluded.valor, manual = true, atualizado_em = now();
end $$;
revoke all on function public.salvar_indice_manual(text, date, numeric, numeric) from public, anon;
grant execute on function public.salvar_indice_manual(text, date, numeric, numeric) to authenticated;
