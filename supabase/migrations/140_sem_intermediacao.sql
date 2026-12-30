-- 140: contrato sem intermediação (a 081 do Duo Haus, com a conferência da incorporadora).
--   Marcação por unidade (proposta): venda sem coordenação e sem comissão. A comissão sai com traço no
--   Quadro Resumo e na Carta Proposta, e a Intermediação Imobiliária não é emitida.
alter table public.pagamento_contrato add column if not exists sem_intermediacao boolean not null default false;

create or replace function public.definir_sem_intermediacao(p_proposta uuid, p_sem boolean)
returns public.pagamento_contrato language plpgsql security definer set search_path = public as $$
declare v public.pagamento_contrato; v_pasta uuid; v_sem boolean := coalesce(p_sem, false);
begin
  if not public.eh_equipe() or not public.proposta_da_minha(p_proposta) then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select pasta_id into v_pasta from public.propostas where id = p_proposta and status = 'aprovada' and pasta_id is not null for update;
  if v_pasta is null then raise exception 'PROPOSTA_NAO_APROVADA'; end if;
  -- os documentos ativos têm de dizer a mesma coisa: para mudar, cancela-se antes o que foi emitido
  if exists (select 1 from public.contratos where proposta_id = p_proposta and cancelado_em is null) then
    raise exception 'DOCUMENTOS_EMITIDOS';
  end if;
  insert into public.pagamento_contrato as x (proposta_id, pasta_id, sem_intermediacao, atualizado_em, atualizado_por)
  values (p_proposta, v_pasta, v_sem, now(), public.meu_email())
  on conflict (proposta_id) do update set sem_intermediacao = excluded.sem_intermediacao,
     -- ao voltar a ter intermediação, a comissão precisa ser conferida de novo
     conferido_em = case when v_sem then x.conferido_em end, conferido_por = case when v_sem then x.conferido_por end,
     atualizado_em = now(), atualizado_por = public.meu_email()
  returning * into v;
  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (v_pasta, case when v_sem then 'Contrato marcado sem intermediação' else 'Contrato marcado com intermediação' end,
          jsonb_build_object('proposta', (select codigo from public.propostas where id = p_proposta)), public.meu_email());
  return v;
end;
$$;
revoke all on function public.definir_sem_intermediacao(uuid, boolean) from public, anon;
grant execute on function public.definir_sem_intermediacao(uuid, boolean) to authenticated;

-- sem intermediação, o banco recusa o instrumento de intermediação
create or replace function public.contratos_sem_intermediacao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.documento = 'intermediacao' and exists (
    select 1 from public.pagamento_contrato where proposta_id = new.proposta_id and sem_intermediacao) then
    raise exception 'SEM_INTERMEDIACAO';
  end if;
  return new;
end;
$$;
revoke all on function public.contratos_sem_intermediacao() from public, anon, authenticated;
drop trigger if exists contratos_sem_intermediacao on public.contratos;
create trigger contratos_sem_intermediacao before insert on public.contratos
  for each row execute function public.contratos_sem_intermediacao();

