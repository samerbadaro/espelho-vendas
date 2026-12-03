-- 127: desmarcar uma ação concluída volta exatamente ao estado anterior (antes, ficava "em andamento 95%"
-- com início real de hoje, o que puxava o lançamento para antes). As datas automáticas usam o dia de
-- Brasília (antes era o dia em UTC: depois das 21h, gravava o dia seguinte).

alter table public.crono_tarefas add column if not exists antes_concluir jsonb;

create or replace function public.crono_hoje() returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;
revoke all on function public.crono_hoje() from public, anon;
grant execute on function public.crono_hoje() to authenticated;

create or replace function public.crono_tarefa_antes() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_hoje date := public.crono_hoje();
begin
  if new.status = 'concluida' then
    if tg_op = 'UPDATE' and old.status <> 'concluida' then
      new.antes_concluir := jsonb_build_object('status', old.status, 'pct', old.pct, 'inicio_real', old.inicio_real);
    end if;
    new.pct := 100; new.fim_real := coalesce(new.fim_real, v_hoje); new.inicio_real := coalesce(new.inicio_real, new.fim_real);
    new.impedimento := null; new.impedimento_desde := null;
  elsif tg_op = 'UPDATE' and old.status = 'concluida' and new.antes_concluir is not null
        and new.inicio_real is not distinct from old.inicio_real and new.pct is not distinct from old.pct then
    -- desfazer a conclusão sem dizer como: volta ao que era antes de concluir
    new.status := coalesce(new.antes_concluir ->> 'status', 'nao_iniciada');
    if new.status = 'concluida' then new.status := 'nao_iniciada'; end if;
    new.pct := coalesce((new.antes_concluir ->> 'pct')::int, 0);
    new.inicio_real := (new.antes_concluir ->> 'inicio_real')::date;
    new.fim_real := null; new.antes_concluir := null;
    if new.status = 'nao_iniciada' then new.pct := 0; new.inicio_real := null; end if;
  elsif new.status = 'em_andamento' then
    new.inicio_real := coalesce(new.inicio_real, v_hoje); new.fim_real := null;
    if new.pct >= 100 then new.pct := 95; end if;
    if tg_op = 'UPDATE' and old.status = 'concluida' then new.antes_concluir := null; end if;
  else
    if tg_op = 'UPDATE' and old.status <> 'nao_iniciada' then new.inicio_real := null; new.fim_real := null; new.pct := 0; new.antes_concluir := null; end if;
  end if;
  if new.impedimento is not null and trim(new.impedimento) = '' then new.impedimento := null; end if;
  if new.impedimento is not null and (tg_op = 'INSERT' or old.impedimento is null) then new.impedimento_desde := coalesce(new.impedimento_desde, v_hoje); end if;
  if new.impedimento is null then new.impedimento_desde := null; end if;
  if tg_op = 'UPDATE' and (new.status, new.pct, new.impedimento, new.responsavel, new.nome, new.duracao, new.predecessoras, new.aplica, new.inicio_real, new.fim_real, new.observacao, new.emails)
       is distinct from (old.status, old.pct, old.impedimento, old.responsavel, old.nome, old.duracao, old.predecessoras, old.aplica, old.inicio_real, old.fim_real, old.observacao, old.emails) then
    new.atualizado_em := now(); new.atualizado_por := public.meu_email();
  end if;
  return new;
end $$;

create or replace function public.crono_tarefa_depois() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if new.status is distinct from old.status then
    v := case when old.status = 'concluida' then 'Desfez a conclusão'
              when new.status = 'concluida' then 'Concluiu' when new.status = 'em_andamento' then 'Iniciou' else 'Voltou para não iniciada' end;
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
revoke all on function public.crono_tarefa_antes() from public, anon, authenticated;
revoke all on function public.crono_tarefa_depois() from public, anon, authenticated;
