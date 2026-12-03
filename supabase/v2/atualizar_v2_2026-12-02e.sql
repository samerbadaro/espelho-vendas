-- Atualização do banco de TESTES (espelho-v2) — 02/12/2026 (5ª)
-- Rodar uma vez no SQL Editor do projeto espelho-v2 (NUNCA no projeto do Duo Haus).
-- 125: cronograma de incorporação (modelo padrão da planilha, cronograma por projeto, feriados, linha de base).
-- (A 124 — índices pelo Ipeadata — já foi aplicada pelo conector.)

-- >>>>> 125_cronograma
-- 125: Cronograma de incorporação (desenvolvimento do empreendimento, da análise do terreno ao lançamento).
-- Modelo padrão (vindo do "CRONOGRAMA PADRÃO" da planilha), cronograma de cada projeto da Gestão,
-- feriados (nacionais e locais) para contar dias úteis, linha de base e histórico do que foi feito.
-- As datas previstas, a folga e o caminho crítico são calculados na tela e gravados aqui (para avisos e relatórios).
-- Só o administrador acessa.

-- ---------------------------------------------------------------- feriados
create table if not exists public.feriados (
  id     uuid primary key default gen_random_uuid(),
  data   date not null,
  nome   text not null,
  cidade text,                                  -- nulo = nacional; preenchido = feriado local daquela cidade
  unique (data, cidade)
);
create unique index if not exists feriados_nacional_unico on public.feriados (data) where cidade is null;
alter table public.feriados enable row level security;
drop policy if exists feriados_leitura on public.feriados;
create policy feriados_leitura on public.feriados for select to authenticated using (public.eh_equipe());
drop policy if exists feriados_admin on public.feriados;
create policy feriados_admin on public.feriados for all to authenticated using (public.eh_admin()) with check (public.eh_admin());
revoke all on public.feriados from anon;
grant select, insert, update, delete on public.feriados to authenticated;

-- feriados nacionais de 2024 a 2035 (os móveis pela data da Páscoa)
do $$
declare a int; g int; c int; h int; i int; j int; l int; m int; mes int; dia int; pascoa date;
begin
  for a in 2024..2035 loop
    g := a % 19; c := a / 100; h := (c - c / 4 - (8 * c + 13) / 25 + 19 * g + 15) % 30;
    i := h - (h / 28) * (1 - (h / 28) * (29 / (h + 1)) * ((21 - g) / 11));
    j := (a + a / 4 + i + 2 - c + c / 4) % 7; l := i - j;
    mes := 3 + (l + 40) / 44; dia := l + 28 - 31 * (mes / 4);
    pascoa := make_date(a, mes, dia);
    insert into public.feriados (data, nome) values
      (make_date(a, 1, 1), 'Confraternização Universal'), (pascoa - 48, 'Carnaval'), (pascoa - 47, 'Carnaval'),
      (pascoa - 2, 'Paixão de Cristo'), (make_date(a, 4, 21), 'Tiradentes'), (make_date(a, 5, 1), 'Dia do Trabalho'),
      (pascoa + 60, 'Corpus Christi'), (make_date(a, 9, 7), 'Independência do Brasil'), (make_date(a, 10, 12), 'Nossa Senhora Aparecida'),
      (make_date(a, 11, 2), 'Finados'), (make_date(a, 11, 15), 'Proclamação da República'), (make_date(a, 11, 20), 'Consciência Negra'),
      (make_date(a, 12, 25), 'Natal')
    on conflict do nothing;
  end loop;
end $$;

-- ---------------------------------------------------------------- modelos
create table if not exists public.crono_modelos (
  id        uuid primary key default gen_random_uuid(),
  nome      text not null unique,
  padrao    boolean not null default false,
  criado_em timestamptz not null default now()
);
create table if not exists public.crono_modelo_tarefas (
  modelo_id     uuid not null references public.crono_modelos (id) on delete cascade,
  codigo        int not null,
  pai           int,
  ordem         int not null,
  nome          text not null,
  nivel         int not null default 0,
  grupo         boolean not null default false,
  duracao       int not null default 0 check (duracao >= 0),
  predecessoras text not null default '',
  primary key (modelo_id, codigo)
);

-- ---------------------------------------------------------------- cronograma de cada projeto
alter table public.gestao_projetos add column if not exists crono_inicio date;
alter table public.gestao_projetos add column if not exists crono_base_em timestamptz;

create table if not exists public.crono_tarefas (
  id              uuid primary key default gen_random_uuid(),
  projeto_id      uuid not null references public.gestao_projetos (id) on delete cascade,
  codigo          int not null,
  pai             int,
  ordem           int not null,
  nome            text not null check (length(trim(nome)) >= 2),
  nivel           int not null default 0,
  grupo           boolean not null default false,
  aplica          boolean not null default true,      -- "Sim/Não": a ação vale para este projeto?
  duracao         int not null default 0 check (duracao >= 0),   -- dias úteis
  predecessoras   text not null default '' check (predecessoras ~ '^[0-9A-Za-z;+\- ]*$'),
  responsavel     text,
  emails          text[] not null default '{}',      -- quem recebe e-mail quando a ação é concluída, liberada ou vence
  status          text not null default 'nao_iniciada' check (status in ('nao_iniciada', 'em_andamento', 'concluida')),
  pct             int not null default 0 check (pct between 0 and 100),
  impedimento     text,                               -- preenchido = ação travada por um impedimento
  impedimento_desde date,
  inicio_real     date,
  fim_real        date,
  inicio_prev     date,                               -- calculado na tela
  fim_prev        date,
  folga           int,
  critica         boolean not null default false,
  inicio_base     date,                               -- linha de base
  fim_base        date,
  observacao      text,
  ultimo_aviso    date,
  atualizado_em   timestamptz not null default now(),
  atualizado_por  text default public.meu_email(),
  unique (projeto_id, codigo)
);
create index if not exists crono_tarefas_projeto_idx on public.crono_tarefas (projeto_id, ordem);

create table if not exists public.crono_eventos (
  id         bigserial primary key,
  projeto_id uuid not null references public.gestao_projetos (id) on delete cascade,
  tarefa_id  uuid references public.crono_tarefas (id) on delete cascade,
  quando     timestamptz not null default now(),
  quem       text default public.meu_email(),
  o_que      text not null
);
create index if not exists crono_eventos_projeto_idx on public.crono_eventos (projeto_id, quando desc);

alter table public.crono_modelos enable row level security;
alter table public.crono_modelo_tarefas enable row level security;
alter table public.crono_tarefas enable row level security;
alter table public.crono_eventos enable row level security;
drop policy if exists crono_modelos_admin on public.crono_modelos;
create policy crono_modelos_admin on public.crono_modelos for all to authenticated using (public.eh_admin()) with check (public.eh_admin());
drop policy if exists crono_modelo_tarefas_admin on public.crono_modelo_tarefas;
create policy crono_modelo_tarefas_admin on public.crono_modelo_tarefas for all to authenticated using (public.eh_admin()) with check (public.eh_admin());
drop policy if exists crono_tarefas_admin on public.crono_tarefas;
create policy crono_tarefas_admin on public.crono_tarefas for all to authenticated using (public.eh_admin()) with check (public.eh_admin());
drop policy if exists crono_eventos_admin on public.crono_eventos;
create policy crono_eventos_admin on public.crono_eventos for select to authenticated using (public.eh_admin());
revoke all on public.crono_modelos, public.crono_modelo_tarefas, public.crono_tarefas, public.crono_eventos from anon;
grant select, insert, update, delete on public.crono_modelos, public.crono_modelo_tarefas, public.crono_tarefas to authenticated;
grant select on public.crono_eventos to authenticated;

-- Situação: datas reais e % acompanham o status; cada mudança vira um evento no histórico.
create or replace function public.crono_tarefa_antes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'concluida' then
    new.pct := 100; new.fim_real := coalesce(new.fim_real, current_date); new.inicio_real := coalesce(new.inicio_real, new.fim_real);
    new.impedimento := null; new.impedimento_desde := null;
  elsif new.status = 'em_andamento' then
    new.inicio_real := coalesce(new.inicio_real, current_date); new.fim_real := null;
    if new.pct >= 100 then new.pct := 95; end if;
  else
    if tg_op = 'UPDATE' and old.status <> 'nao_iniciada' then new.inicio_real := null; new.fim_real := null; new.pct := 0; end if;
  end if;
  if new.impedimento is not null and trim(new.impedimento) = '' then new.impedimento := null; end if;
  if new.impedimento is not null and (tg_op = 'INSERT' or old.impedimento is null) then new.impedimento_desde := coalesce(new.impedimento_desde, current_date); end if;
  if new.impedimento is null then new.impedimento_desde := null; end if;
  if tg_op = 'UPDATE' and (new.status, new.pct, new.impedimento, new.responsavel, new.nome, new.duracao, new.predecessoras, new.aplica, new.inicio_real, new.fim_real, new.observacao, new.emails)
       is distinct from (old.status, old.pct, old.impedimento, old.responsavel, old.nome, old.duracao, old.predecessoras, old.aplica, old.inicio_real, old.fim_real, old.observacao, old.emails) then
    new.atualizado_em := now(); new.atualizado_por := public.meu_email();
  end if;
  return new;
end $$;
drop trigger if exists crono_tarefa_antes on public.crono_tarefas;
create trigger crono_tarefa_antes before insert or update on public.crono_tarefas for each row execute function public.crono_tarefa_antes();

create or replace function public.crono_tarefa_depois() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if new.status is distinct from old.status then
    v := case new.status when 'concluida' then 'Concluiu' when 'em_andamento' then 'Iniciou' else 'Voltou para não iniciada' end;
    insert into public.crono_eventos (projeto_id, tarefa_id, o_que) values (new.projeto_id, new.id, v || ': ' || new.nome);
  end if;
  if new.impedimento is distinct from old.impedimento then
    insert into public.crono_eventos (projeto_id, tarefa_id, o_que) values (new.projeto_id, new.id,
      case when new.impedimento is null then 'Resolveu o impedimento: ' || new.nome else 'Impedimento em ' || new.nome || ': ' || new.impedimento end);
  end if;
  if new.pct is distinct from old.pct and new.status = 'em_andamento' and new.status = old.status then
    insert into public.crono_eventos (projeto_id, tarefa_id, o_que) values (new.projeto_id, new.id, new.nome || ': ' || new.pct || '% concluído');
  end if;
  return new;
end $$;
drop trigger if exists crono_tarefa_depois on public.crono_tarefas;
create trigger crono_tarefa_depois after update on public.crono_tarefas for each row execute function public.crono_tarefa_depois();
revoke all on function public.crono_tarefa_antes() from public, anon, authenticated;
revoke all on function public.crono_tarefa_depois() from public, anon, authenticated;

-- Cria o cronograma do projeto a partir de um modelo (substitui, se ainda não houver nada iniciado).
create or replace function public.crono_criar(p_projeto uuid, p_modelo uuid, p_inicio date)
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_inicio is null then raise exception 'INICIO_OBRIGATORIO'; end if;
  if exists (select 1 from public.crono_tarefas where projeto_id = p_projeto and status <> 'nao_iniciada') then
    raise exception 'CRONOGRAMA_INICIADO' using hint = 'O cronograma já tem ações iniciadas ou concluídas.';
  end if;
  delete from public.crono_tarefas where projeto_id = p_projeto;
  insert into public.crono_tarefas (projeto_id, codigo, pai, ordem, nome, nivel, grupo, duracao, predecessoras)
  select p_projeto, codigo, pai, ordem, nome, nivel, grupo, duracao, predecessoras from public.crono_modelo_tarefas where modelo_id = p_modelo;
  get diagnostics v_n = row_count;
  update public.gestao_projetos set crono_inicio = p_inicio, crono_base_em = null where id = p_projeto;
  insert into public.crono_eventos (projeto_id, o_que) values (p_projeto, 'Criou o cronograma a partir do modelo (' || v_n || ' linhas)');
  return v_n;
end $$;

-- Grava a previsão calculada na tela (datas, folga, caminho crítico).
create or replace function public.crono_salvar_previsao(p_projeto uuid, p_linhas jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  update public.crono_tarefas t
     set inicio_prev = (x ->> 'inicio')::date, fim_prev = (x ->> 'fim')::date, folga = (x ->> 'folga')::int, critica = coalesce((x ->> 'critica')::boolean, false)
    from jsonb_array_elements(p_linhas) x
   where t.projeto_id = p_projeto and t.codigo = (x ->> 'codigo')::int
     and (t.inicio_prev, t.fim_prev, t.folga, t.critica) is distinct from ((x ->> 'inicio')::date, (x ->> 'fim')::date, (x ->> 'folga')::int, coalesce((x ->> 'critica')::boolean, false));
end $$;

-- Linha de base: congela as datas previstas de agora para comparar o andamento.
create or replace function public.crono_gravar_base(p_projeto uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  update public.crono_tarefas set inicio_base = inicio_prev, fim_base = fim_prev where projeto_id = p_projeto;
  update public.gestao_projetos set crono_base_em = now() where id = p_projeto;
  insert into public.crono_eventos (projeto_id, o_que) values (p_projeto, 'Gravou a linha de base');
end $$;

-- Transforma o cronograma de um projeto em modelo (para reaproveitar em outros projetos).
create or replace function public.crono_salvar_modelo(p_projeto uuid, p_nome text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  insert into public.crono_modelos (nome) values (trim(p_nome)) returning id into v_id;
  insert into public.crono_modelo_tarefas (modelo_id, codigo, pai, ordem, nome, nivel, grupo, duracao, predecessoras)
  select v_id, codigo, pai, ordem, nome, nivel, grupo, duracao, predecessoras from public.crono_tarefas where projeto_id = p_projeto and aplica;
  return v_id;
end $$;

revoke all on function public.crono_criar(uuid, uuid, date) from public, anon;
revoke all on function public.crono_salvar_previsao(uuid, jsonb) from public, anon;
revoke all on function public.crono_gravar_base(uuid) from public, anon;
revoke all on function public.crono_salvar_modelo(uuid, text) from public, anon;
grant execute on function public.crono_criar(uuid, uuid, date) to authenticated;
grant execute on function public.crono_salvar_previsao(uuid, jsonb) to authenticated;
grant execute on function public.crono_gravar_base(uuid) to authenticated;
grant execute on function public.crono_salvar_modelo(uuid, text) to authenticated;

-- ---------------------------------------------------------------- modelo padrão (planilha "CRONOGRAMA PADRÃO")
insert into public.crono_modelos (nome, padrao) values ('Cronograma padrão de lançamento', true) on conflict (nome) do nothing;
insert into public.crono_modelo_tarefas (modelo_id, ordem, codigo, pai, nome, nivel, grupo, duracao, predecessoras)
select (select id from public.crono_modelos where nome = 'Cronograma padrão de lançamento'), v.*
  from (values
  (1, 1, null, 'Cronograma Global Processos Projetos', 0, true, 0, ''),
  (2, 2, 1, 'Cronograma de Lançamento', 1, true, 0, ''),
  (3, 3, 2, 'Viabilidade e Terreno', 2, true, 0, ''),
  (4, 4, 3, 'Estudo de Viabilidade (EV)', 3, true, 0, ''),
  (5, 5, 4, 'Aprovação da compra do terreno', 4, false, 0, ''),
  (6, 6, 4, 'Homologação do EV de compra do terreno', 4, false, 0, '5'),
  (7, 7, 4, 'Viabilidade Estudos de Massas', 4, false, 0, '6'),
  (8, 8, 4, 'Aprovação da Viabilidade Estudos de Massa', 4, false, 0, '7'),
  (9, 9, 4, 'Briefing e PDE preenchido', 4, false, 8, '8'),
  (10, 10, 3, 'Aquisição do Terreno', 3, true, 0, ''),
  (11, 11, 10, 'Termo Contrato de Intenções de Compra e Venda', 4, false, 0, '5'),
  (12, 12, 10, 'Assinatura do Termo de Contrato de Intenções de Compra e Venda', 4, false, 0, '11'),
  (13, 13, 10, 'Solicitar Documentação do proprietário', 4, false, 0, '5II'),
  (14, 14, 10, 'Solicitar Laudo ISTI Prefeitura', 4, false, 0, '11'),
  (15, 15, 10, 'Consultar IPTU', 4, false, 0, '13'),
  (16, 16, 10, 'Solicitar Certidão de Matricula', 4, false, 0, '5II'),
  (17, 17, 10, 'Elaboração e Registro Contrato de Compra e Venda', 4, false, 0, '14;15;16;13'),
  (18, 18, 10, 'Registrar Escritura', 4, false, 33, '17'),
  (19, 19, 3, 'Demolições e Remembramentos', 3, true, 0, ''),
  (20, 20, 19, 'Desocupar Imovel', 4, false, 0, '18II'),
  (21, 21, 19, 'Solicitar Alvara de demolição', 4, false, 20, '18'),
  (22, 22, 19, 'Solicitar certidão de demolição', 4, false, 10, '23'),
  (23, 23, 19, 'Alvará de Demolição de imovel', 4, false, 45, ''),
  (24, 24, 19, 'Averbar a Demolição no Cartório', 4, false, 110, '23'),
  (25, 25, 19, 'Desenvolver o Projeto de Remembramento', 4, false, 20, '18'),
  (26, 26, 19, 'Decreto / Certidão / Aprovação de remembramento', 4, false, 45, '25'),
  (27, 27, 19, 'Averbar remembramento', 4, false, 57, '26'),
  (28, 28, 2, 'Projetos', 2, true, 0, ''),
  (29, 29, 28, 'Ante Projeto', 3, true, 0, ''),
  (30, 30, 29, 'Sondagem do Terreno', 4, false, 10, ''),
  (31, 31, 29, 'Levantamento Topográfico', 4, false, 7, '30'),
  (32, 32, 29, 'Ante Projeto de Arquitetura - Tipos', 4, false, 11, '9'),
  (33, 33, 29, 'Lançamento Estrutural - Tipos', 4, false, 2, '39'),
  (34, 34, 29, 'Compatibilização Arquitetura x Estrutura - Tipos', 4, false, 5, '32;33'),
  (35, 35, 29, 'Ante de Projeto de Arquitetura Embasamento', 4, false, 10, '34;31'),
  (36, 36, 29, 'Ante Projeto de Espaços Técnicos - Instalações', 4, false, 5, '40'),
  (37, 37, 29, 'Ante projeto de Estrutura - Embasamento', 4, false, 11, '40'),
  (38, 38, 29, 'Compatibilização Arquitetura x Estrutura - Embasamento', 4, false, 7, '37'),
  (39, 39, 29, 'Validação da planta Tipo', 4, false, 15, '32'),
  (40, 40, 29, 'Validação da Arquitetura - Embasamento', 4, false, 5, '35'),
  (41, 41, 29, 'Validação Espaços Técnicos - Instalações', 4, false, 8, '36'),
  (42, 42, 29, 'Apresentação de Fachada', 4, false, 4, '41'),
  (43, 43, 29, 'Validação de Fachada', 4, false, 20, '42'),
  (44, 44, 29, 'Contratar Projetista de Paisagismo', 4, false, 3, '43'),
  (45, 45, 29, 'Contratar Projetista de Interiores e Decorado', 4, false, 12, '43'),
  (46, 46, 29, 'Conceito de Interiores', 4, false, 15, '45'),
  (47, 47, 29, 'Conceito de Paisagismo', 4, false, 15, '45'),
  (48, 48, 29, 'Ante Projeto de Interiores', 4, false, 20, '46'),
  (49, 49, 29, 'Ante Projeto de Paisagismo', 4, false, 20, '47'),
  (50, 50, 28, 'Projeto Legal', 3, true, 0, ''),
  (51, 51, 50, 'Arquitetura desenvolve Projeto Legal', 4, false, 15, '39;40;41;43'),
  (52, 52, 50, 'Protocolo Projeto Legal na Prefeitura', 4, false, 10, '51'),
  (53, 53, 50, 'Despacho da Prefeitura', 4, false, 40, '52'),
  (54, 54, 50, 'Elaborar Projeto de Incendio', 4, false, 20, '53;59'),
  (55, 55, 50, 'Pagar taxa Bombeiros', 4, false, 7, '54'),
  (56, 56, 50, 'Aprovação dos Bombeiros', 4, false, 30, '55'),
  (57, 57, 50, 'Aprovar Outorga Onerosa', 4, false, 10, '53'),
  (58, 58, 50, 'Pagar Outorga Onerosa', 4, false, 5, '57'),
  (59, 59, 50, 'Correções do Despacho', 4, false, 5, '53'),
  (60, 60, 50, 'Emissão do Alvara de Contrução e Projeto Aprovado', 4, false, 15, '58;59'),
  (61, 61, 28, 'Registro de Incorporação', 3, true, 0, ''),
  (62, 62, 61, 'Contratar quadros de incorporação', 4, false, 7, '53'),
  (63, 63, 61, 'Vinculação de Vagas', 4, false, 10, '62'),
  (64, 64, 61, 'Elaborar Quadros de Incorporação', 4, false, 20, '62;63;53'),
  (65, 65, 61, 'Regulamento interno e Manual do Proprietário', 4, false, 15, '64II'),
  (66, 66, 61, 'Minuta da futura Convenção de Condomínio', 4, false, 15, '64II'),
  (67, 67, 61, 'Registro de Incorporação e Patrimonio de Afetação', 4, false, 15, '66'),
  (68, 68, 28, 'Stand de Vendas / Decorados', 3, true, 0, ''),
  (69, 69, 68, 'Projetos', 4, true, 0, ''),
  (70, 70, 69, 'Ante projetos', 5, true, 0, ''),
  (71, 71, 70, 'Contratar Projetista de Stand de Vendas', 6, false, 6, '43'),
  (72, 72, 70, 'Ante Projeto Projeto de Arquitetura do Stand', 6, false, 10, '71'),
  (73, 73, 70, 'Validação do Projeto de Arquitetura do Stand', 6, false, 7, '72'),
  (74, 74, 70, 'Contratar projetista de Interiores do Stand', 6, false, 6, '71II'),
  (75, 75, 70, 'Ante projeto de Interiores do Stand de Vendas', 6, false, 10, '74'),
  (76, 76, 70, 'Validação do Ante projeto de Interiores do Stand de Vendas', 6, false, 5, '75'),
  (77, 77, 70, 'Ante Projeto de Instalações Complementares', 6, false, 10, '76'),
  (78, 78, 70, 'Validação do Ante projeto de Instalações Complementares', 6, false, 10, '77'),
  (79, 79, 69, 'Projetos Executivos', 5, true, 0, ''),
  (80, 80, 79, 'Projeto Executivo de Arquitetura do Stand de Vendas', 6, false, 10, '73'),
  (81, 81, 79, 'Projeto Executivo de Arquitetura do Decorado', 6, false, 10, '73'),
  (82, 82, 79, 'Projetos Executivos Complementares do Stand de Vendas', 6, false, 10, '78'),
  (83, 83, 79, 'Projeto Executivo de Fundações e Estrutura', 6, false, 10, '73'),
  (84, 84, 79, 'Projeto Executivo de Interiores Stand de Vendas', 6, false, 10, '76'),
  (85, 85, 79, 'Projeto Executivo de Interiores Decorado', 6, false, 15, '73'),
  (86, 86, 69, 'Projeto Legal', 5, true, 0, ''),
  (87, 87, 86, 'Aprovar projeto legal do Stand', 6, false, 30, '73'),
  (88, 88, 68, 'Orçamentos', 4, true, 0, ''),
  (89, 89, 88, 'Proposta para armários Decorado', 5, false, 7, '84;85'),
  (90, 90, 88, 'Proposta para mobília Stand/Decorado', 5, false, 7, '84;85'),
  (91, 91, 88, 'Aprovação da proposta de armários Stand/Decorado', 5, false, 7, '89'),
  (92, 92, 88, 'Aprovação da proposta de mobília Stand/Decorado', 5, false, 7, '90'),
  (93, 93, 68, 'Construção e Montagem', 4, true, 0, ''),
  (94, 94, 93, 'Construção do Stand de Vendas', 5, false, 0, '80'),
  (95, 95, 93, 'Construção do Decorado', 5, false, 22, '81'),
  (96, 96, 93, 'Montar Armários Stand e Decorado', 5, false, 22, '91;95'),
  (97, 97, 93, 'Montar Mobília Stand e Decorado', 5, false, 13, '96'),
  (98, 98, 28, 'Marketing', 3, true, 0, ''),
  (99, 99, 98, 'Maquetes', 4, true, 0, ''),
  (100, 100, 99, 'Física', 5, true, 0, ''),
  (101, 101, 100, 'Contratar Maquete Fisica', 6, false, 4, '53'),
  (102, 102, 100, 'Desenvolver Maquete Fisica', 6, false, 70, '101'),
  (103, 103, 100, 'Transporte Maquete Física', 6, false, 0, '102'),
  (104, 104, 99, 'Eletrônica', 5, true, 0, ''),
  (105, 105, 104, 'Contratar Maquete Eletrônica', 6, false, 4, '101II'),
  (106, 106, 104, 'Shade de Imagens', 6, false, 7, '105'),
  (107, 107, 104, 'Validação dos Shades de Imagens', 6, false, 3, '106'),
  (108, 108, 104, '1° Tiro de Imagens', 6, false, 7, '81;107'),
  (109, 109, 104, 'Análise do 1° Tiro de Imagens', 6, false, 3, '108'),
  (110, 110, 104, '2° Tiro de Imagens', 6, false, 7, '109'),
  (111, 111, 104, 'Análise do 2° Tiro de Imagens', 6, false, 3, '110'),
  (112, 112, 104, '3° Tiro de Imagens', 6, false, 7, '111'),
  (113, 113, 98, 'Agencia', 4, true, 0, ''),
  (114, 114, 113, 'Contratar Agencia / Assessoria de Imprensa', 5, false, 0, '51'),
  (115, 115, 113, 'Definir Conceito, Público Alvo e Nome', 5, false, 0, '114'),
  (116, 116, 113, 'Aprovar nome do empreendimento e conceito', 5, false, 0, '115'),
  (117, 117, 113, 'Desenvolver campanha publicitária', 5, false, 15, '108'),
  (118, 118, 113, 'Aprovar campanha publicitária', 5, false, 5, '117'),
  (119, 119, 113, 'Desenvolver material publicitário - etapa pré-lançamento (prospecção)', 5, false, 10, '108'),
  (120, 120, 113, 'Aprovar material publicitário - etapa pré-lançamento (prospecção)', 5, false, 5, '119'),
  (121, 121, 113, 'Desenvolver material publicitário - etapa lançamento (caderno do corretor)', 5, false, 10, '112;120'),
  (122, 122, 113, 'Comunicação do Stand para o lançamento', 5, false, 10, '112'),
  (123, 123, 98, 'Meeting', 4, true, 0, ''),
  (124, 124, 123, 'Preparar Meeting (Brindes e Convites e apresentação)', 5, false, 10, '119'),
  (125, 125, 123, 'Data do Meeting', 5, false, 1, '124'),
  (126, 126, 123, 'Preparar evento de lançamento', 5, false, 15, '125'),
  (127, 127, 98, 'Comercial', 4, true, 0, ''),
  (128, 128, 127, 'Definição de Tabela de Vendas', 5, false, 7, '118'),
  (129, 129, 127, 'Definição de premiação', 5, false, 5, '118'),
  (130, 130, 127, 'Validação da Tabela de Vendas e premiação dos corretores', 5, false, 5, '128;129'),
  (131, 131, 127, 'Treinar equipe de vendas', 5, false, 1, '121;130'),
  (132, 132, 98, 'Secretaria de Vendas', 4, true, 0, ''),
  (133, 133, 132, 'Elaboração do Modelo de Contrato de Compra e Venda', 5, false, 10, '67'),
  (134, 134, 132, 'Aprovação do Contrato de Compra e Venda', 5, false, 7, '133'),
  (135, 135, 132, 'Lançamento das Unidades no Sistema', 5, false, 7, '124;134'),
  (136, 136, 28, 'Lançamento do Empreendimento', 3, true, 0, ''),
  (137, 137, 136, 'Lançamento do Empreendimento', 4, false, 1, '121;67;128;93;132')
  ) as v(ordem, codigo, pai, nome, nivel, grupo, duracao, predecessoras)
on conflict do nothing;

-- >>>>> conferência (todas as colunas devem vir true)
select
  (select count(*) = 137 from public.crono_modelo_tarefas) as modelo_ok,
  (select count(*) >= 150 from public.feriados where cidade is null) as feriados_ok,
  exists (select 1 from information_schema.columns where table_name = 'gestao_projetos' and column_name = 'crono_inicio') as projeto_ok,
  not has_function_privilege('anon', 'public.crono_criar(uuid, uuid, date)', 'execute') as protegido_ok;
