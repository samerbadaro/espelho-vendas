-- 072 — Propostas: atribuir a uma imobiliária/corretor e reabrir proposta aprovada (09/12/2026)
--   * atribuir_proposta (equipe): a simulação feita no perfil da equipe passa a ser de uma imobiliária
--     (e, se escolhido, de um corretor dela), que a vê na lista. Com pasta vinculada, a imobiliária é a da pasta.
--   * reabrir_proposta (só administrador): a proposta aprovada volta para "Devolvida" para o fluxo ser alterado;
--     a unidade volta para "Proposta enviada", as minutas emitidas são canceladas e a conferência do pagamento
--     é desfeita. Não reabre se houver envelope montado, em assinatura ou assinado.
--     Depois de alterada, a proposta é enviada de novo e passa pela alçada (aprova sozinha se couber).
begin;

-- Histórico: ação com nome próprio quando a função informar (atribuição, reabertura)
create or replace function public.propostas_depois() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.historico_propostas (proposta_id, acao, detalhes, usuario_email)
  values (new.id,
          coalesce(nullif(current_setting('propostas.acao', true), ''),
                   case when tg_op = 'INSERT' then 'Proposta criada'
                        when new.status <> old.status then 'Status: ' || new.status
                        else 'Proposta editada' end),
          jsonb_strip_nulls(jsonb_build_object(
            'total', new.resumo -> 'total', 'pv', new.resumo -> 'pv_pct', 'motivo', new.motivo_analise,
            'atribuicao', nullif(current_setting('propostas.atribuicao_txt', true), ''))),
          (select email from public.perfis where user_id = auth.uid()));
  return new;
end;
$$;
revoke all on function public.propostas_depois() from public, anon, authenticated;

-- Novo dono da proposta: só pela função atribuir_proposta (roda depois dos outros gatilhos, que preservam o autor)
create or replace function public.propostas_zz_atribuicao() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_dono uuid;
begin
  if current_setting('propostas.atribuir', true) is distinct from 'sim' then return new; end if;
  v_dono := nullif(current_setting('propostas.dono', true), '')::uuid;
  new.criado_por_id := v_dono;
  select email, coalesce(nullif(nome, ''), email) into new.criado_por, new.criado_por_nome from public.perfis where user_id = v_dono;
  if v_dono is null then new.criado_por := null; new.criado_por_nome := null; end if;
  new.imobiliaria_id := nullif(current_setting('propostas.imob', true), '')::uuid;
  return new;
end;
$$;
revoke all on function public.propostas_zz_atribuicao() from public, anon, authenticated;
drop trigger if exists propostas_zz_atribuicao on public.propostas;
create trigger propostas_zz_atribuicao before update on public.propostas
  for each row execute function public.propostas_zz_atribuicao();

-- ---------------------------------------------------------------------
-- Atribuir a proposta (e as demais do grupo) a uma imobiliária e, opcionalmente, a um corretor dela
-- ---------------------------------------------------------------------
create or replace function public.atribuir_proposta(p_id uuid, p_imobiliaria uuid, p_corretor uuid default null)
returns public.propostas language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  v_imob_pasta uuid;
  v_antes text;
  v_depois text;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select * into v from public.propostas where id = p_id for update;
  if not found then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if v.status = 'cancelada' then raise exception 'PROPOSTA_CANCELADA'; end if;
  if p_imobiliaria is null or not exists (select 1 from public.imobiliarias where id = p_imobiliaria) then
    raise exception 'IMOBILIARIA_INVALIDA';
  end if;
  if p_corretor is not null and not exists (
    select 1 from public.perfis where user_id = p_corretor and papel = 'corretor' and imobiliaria_id = p_imobiliaria
  ) then raise exception 'CORRETOR_INVALIDO'; end if;
  -- com pasta vinculada, a proposta fica com a imobiliária da pasta
  if v.pasta_id is not null then
    select imobiliaria_id into v_imob_pasta from public.pastas where id = v.pasta_id;
    if v_imob_pasta is not null and v_imob_pasta <> p_imobiliaria then
      raise exception 'IMOBILIARIA_DIFERENTE_DA_PASTA'
        using hint = 'A proposta está vinculada a uma pasta de outra imobiliária: escolha a imobiliária da pasta ou desvincule a pasta.';
    end if;
  end if;
  if exists (select 1 from public.envelopes e
              where e.status in ('preparado', 'enviado', 'assinado')
                and (e.proposta_id = p_id or e.proposta_id in (select id from public.propostas where v.grupo_id is not null and grupo_id = v.grupo_id))) then
    raise exception 'ENVELOPE_ATIVO' using hint = 'Há contrato em assinatura para esta proposta.';
  end if;

  select coalesce(i.nome, 'Direto') || coalesce(' / ' || v.criado_por_nome, '') into v_antes
    from (select 1) x left join public.imobiliarias i on i.id = v.imobiliaria_id;
  select i.nome || coalesce(' / ' || (select coalesce(nullif(nome, ''), email) from public.perfis where user_id = p_corretor), ' (sem corretor)')
    into v_depois from public.imobiliarias i where i.id = p_imobiliaria;

  perform set_config('propostas.atribuir', 'sim', true);
  perform set_config('propostas.dono', coalesce(p_corretor::text, ''), true);
  perform set_config('propostas.imob', p_imobiliaria::text, true);
  perform set_config('propostas.acao', 'Proposta atribuída', true);
  perform set_config('propostas.atribuicao_txt', v_antes || ' → ' || v_depois, true);
  update public.propostas set atualizada_em = now()
   where id = p_id or (v.grupo_id is not null and grupo_id = v.grupo_id and status <> 'cancelada');
  perform set_config('propostas.atribuir', '', true);
  perform set_config('propostas.dono', '', true);
  perform set_config('propostas.imob', '', true);
  perform set_config('propostas.acao', '', true);
  perform set_config('propostas.atribuicao_txt', '', true);

  select * into v from public.propostas where id = p_id;
  return v;
end;
$$;
revoke all on function public.atribuir_proposta(uuid, uuid, uuid) from public, anon;
grant execute on function public.atribuir_proposta(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Reabrir proposta aprovada para alteração do fluxo (só administrador)
-- ---------------------------------------------------------------------
create or replace function public.reabrir_proposta(p_id uuid, p_motivo text) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  u public.unidades;
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_email text := (select email from public.perfis where user_id = auth.uid());
  v_minutas int;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if v_motivo is null then raise exception 'MOTIVO_OBRIGATORIO'; end if;
  select * into v from public.propostas where id = p_id for update;
  if not found then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if v.status <> 'aprovada' then raise exception 'PROPOSTA_NAO_APROVADA'; end if;
  if v.grupo_id is not null then
    raise exception 'PROPOSTA_EM_GRUPO' using hint = 'Proposta conjunta: a reabertura ainda não está disponível para o grupo.';
  end if;
  if exists (select 1 from public.envelopes e where e.proposta_id = p_id and e.status in ('enviado', 'assinado'))
     or exists (select 1 from public.contratos c where c.proposta_id = p_id and c.cancelado_em is null and c.assinatura in ('enviado', 'assinado')) then
    raise exception 'CONTRATO_ENVIADO' using hint = 'O contrato já foi enviado para assinatura: a proposta não pode ser alterada.';
  end if;
  if exists (select 1 from public.envelopes e where e.proposta_id = p_id and e.status = 'preparado') then
    raise exception 'ENVELOPE_ATIVO' using hint = 'Há envelope montado na D4Sign: cancele o envelope em Contratos antes de alterar a proposta.';
  end if;
  select * into u from public.unidades where id = v.unidade_id for update;
  if u.status in ('contrato', 'vendida') then
    raise exception 'CONTRATO_ENVIADO' using hint = 'A unidade já está em assinatura ou vendida no espelho.';
  end if;

  -- minutas emitidas e conferência do pagamento: valem para o fluxo antigo
  update public.contratos set cancelado_em = now(), cancelado_por = v_email where proposta_id = p_id and cancelado_em is null;
  get diagnostics v_minutas = row_count;
  update public.pagamento_contrato set conferido_em = null, conferido_por = null, atualizado_em = now(), atualizado_por = v_email
   where proposta_id = p_id and conferido_em is not null;

  -- unidade: de "Proposta aprovada" / "Confecção de contrato" de volta para "Proposta enviada"
  if u.status in ('proposta', 'confeccao') then
    perform set_config('espelho.sistema', 'sim', true);
    perform public.alterar_status(p_unidade_id => u.id, p_status => 'proposta_enviada', p_versao => u.versao, p_pasta => v.pasta_id);
    perform set_config('espelho.sistema', '', true);
  end if;

  perform set_config('propostas.funcao', 'sim', true);
  perform set_config('propostas.acao', 'Aprovação desfeita para alterar a proposta', true);
  update public.propostas
     set status = 'devolvida', motivo_analise = 'Reaberta pelo administrador: ' || v_motivo,
         analisada_por = v_email, analisada_em = now(), contraproposta = null, proposta_original = null
   where id = p_id returning * into v;
  perform set_config('propostas.funcao', '', true);
  perform set_config('propostas.acao', '', true);

  if v.pasta_id is not null then
    insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
    values (v.pasta_id, 'Proposta reaberta para alteração',
            jsonb_strip_nulls(jsonb_build_object('unidade', u.numero, 'proposta', v.codigo, 'motivo', v_motivo,
              'documento', case when v_minutas > 0 then v_minutas || ' minuta(s) cancelada(s)' end)), v_email);
  end if;
  return v;
end;
$$;
revoke all on function public.reabrir_proposta(uuid, text) from public, anon;
grant execute on function public.reabrir_proposta(uuid, text) to authenticated;

commit;
