-- 126: o Cronograma de incorporação vira um módulo próprio (antes do lançamento), separado da
-- Gestão do empreendimento (depois do lançamento). Cada cronograma tem o seu cadastro (crono_projetos);
-- o vínculo com um projeto da Gestão é opcional. Cronogramas já criados mudam de dono sem perder nada.

create table if not exists public.crono_projetos (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null check (length(trim(nome)) >= 2),
  cidade            text,
  empreendimento_id uuid references public.empreendimentos (id) on delete set null,
  gestao_projeto_id uuid references public.gestao_projetos (id) on delete set null,
  inicio            date,
  base_em           timestamptz,
  observacao        text,
  arquivado         boolean not null default false,
  criado_em         timestamptz not null default now(),
  criado_por        text default public.meu_email()
);
alter table public.crono_projetos enable row level security;
drop policy if exists crono_projetos_admin on public.crono_projetos;
create policy crono_projetos_admin on public.crono_projetos for all to authenticated using (public.eh_admin()) with check (public.eh_admin());
revoke all on public.crono_projetos from anon;
grant select, insert, update, delete on public.crono_projetos to authenticated;

-- cronogramas que já estavam em projetos da Gestão: mesmo id, agora em crono_projetos
insert into public.crono_projetos (id, nome, cidade, empreendimento_id, gestao_projeto_id, inicio, base_em)
select g.id, g.nome, g.cidade, g.empreendimento_id, g.id, g.crono_inicio, g.crono_base_em
  from public.gestao_projetos g
 where g.crono_inicio is not null or exists (select 1 from public.crono_tarefas t where t.projeto_id = g.id)
on conflict (id) do nothing;

-- tarefas e histórico passam a apontar para crono_projetos
do $$
declare r record;
begin
  for r in select c.conname, c.conrelid::regclass::text as tabela from pg_constraint c
            where c.contype = 'f' and c.conrelid in ('public.crono_tarefas'::regclass, 'public.crono_eventos'::regclass)
              and c.confrelid = 'public.gestao_projetos'::regclass
  loop
    execute format('alter table %s drop constraint %I', r.tabela, r.conname);
  end loop;
end $$;
alter table public.crono_tarefas add constraint crono_tarefas_projeto_fk foreign key (projeto_id) references public.crono_projetos (id) on delete cascade;
alter table public.crono_eventos add constraint crono_eventos_projeto_fk foreign key (projeto_id) references public.crono_projetos (id) on delete cascade;
alter table public.gestao_projetos drop column if exists crono_inicio;
alter table public.gestao_projetos drop column if exists crono_base_em;

create or replace function public.crono_criar(p_projeto uuid, p_modelo uuid, p_inicio date)
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_inicio is null then raise exception 'INICIO_OBRIGATORIO'; end if;
  if not exists (select 1 from public.crono_projetos where id = p_projeto) then raise exception 'PROJETO_INEXISTENTE'; end if;
  if exists (select 1 from public.crono_tarefas where projeto_id = p_projeto and status <> 'nao_iniciada') then
    raise exception 'CRONOGRAMA_INICIADO' using hint = 'O cronograma já tem ações iniciadas ou concluídas.';
  end if;
  delete from public.crono_tarefas where projeto_id = p_projeto;
  insert into public.crono_tarefas (projeto_id, codigo, pai, ordem, nome, nivel, grupo, duracao, predecessoras)
  select p_projeto, codigo, pai, ordem, nome, nivel, grupo, duracao, predecessoras from public.crono_modelo_tarefas where modelo_id = p_modelo;
  get diagnostics v_n = row_count;
  update public.crono_projetos set inicio = p_inicio, base_em = null where id = p_projeto;
  insert into public.crono_eventos (projeto_id, o_que) values (p_projeto, 'Criou o cronograma a partir do modelo (' || v_n || ' linhas)');
  return v_n;
end $$;

create or replace function public.crono_gravar_base(p_projeto uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  update public.crono_tarefas set inicio_base = inicio_prev, fim_base = fim_prev where projeto_id = p_projeto;
  update public.crono_projetos set base_em = now() where id = p_projeto;
  insert into public.crono_eventos (projeto_id, o_que) values (p_projeto, 'Gravou a linha de base');
end $$;
revoke all on function public.crono_criar(uuid, uuid, date) from public, anon;
revoke all on function public.crono_gravar_base(uuid) from public, anon;
grant execute on function public.crono_criar(uuid, uuid, date) to authenticated;
grant execute on function public.crono_gravar_base(uuid) to authenticated;
