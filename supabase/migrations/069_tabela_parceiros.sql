-- 069 — Tabela de vendas para imobiliárias e corretores (06/12/2026)
--   Liga e desliga em Empreendimento › Módulos. Começa desligado: só a equipe vê o menu “Tabela de vendas”.

alter table public.config add column if not exists modulo_tabela_parceiros boolean not null default false;
comment on column public.config.modulo_tabela_parceiros is 'Menu Tabela de vendas visível para imobiliárias e corretores';
grant update (modulo_tabela_parceiros) on public.config to authenticated;   -- política de config: só o administrador
