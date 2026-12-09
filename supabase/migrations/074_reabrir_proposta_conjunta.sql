-- 074 — Reabrir proposta aprovada também quando é conjunta (09/12/2026)
--   Na proposta conjunta, "Alterar proposta aprovada" reabre todas as unidades do grupo juntas:
--   todas voltam para "Devolvida", as unidades voltam para "Proposta enviada", as minutas emitidas
--   são canceladas e a conferência do pagamento é desfeita. Depois, "Enviar para análise" envia o grupo.
--   Continua bloqueado se qualquer unidade do grupo tiver contrato enviado ou envelope montado.
begin;

create or replace function public.reabrir_proposta(p_id uuid, p_motivo text) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  x public.propostas;
  u public.unidades;
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_email text := (select email from public.perfis where user_id = auth.uid());
  v_ids uuid[];
  v_minutas int;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if v_motivo is null then raise exception 'MOTIVO_OBRIGATORIO'; end if;
  select * into v from public.propostas where id = p_id for update;
  if not found then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if v.status <> 'aprovada' then raise exception 'PROPOSTA_NAO_APROVADA'; end if;

  -- proposta conjunta: o grupo inteiro (sem as canceladas) volta junto
  if v.grupo_id is null then v_ids := array[v.id];
  else
    select array_agg(id order by codigo) into v_ids from public.propostas where grupo_id = v.grupo_id and status <> 'cancelada';
    perform 1 from public.propostas where id = any(v_ids) for update;
    if exists (select 1 from public.propostas where id = any(v_ids) and status <> 'aprovada') then
      raise exception 'PROPOSTA_NAO_APROVADA' using hint = 'Nem todas as unidades da proposta conjunta estão aprovadas.';
    end if;
  end if;

  -- verificações de todas as unidades antes de mudar qualquer coisa
  if exists (select 1 from public.envelopes e where e.proposta_id = any(v_ids) and e.status in ('enviado', 'assinado'))
     or exists (select 1 from public.contratos c where c.proposta_id = any(v_ids) and c.cancelado_em is null and c.assinatura in ('enviado', 'assinado')) then
    raise exception 'CONTRATO_ENVIADO' using hint = 'O contrato já foi enviado para assinatura: a proposta não pode ser alterada.';
  end if;
  if exists (select 1 from public.envelopes e where e.proposta_id = any(v_ids) and e.status = 'preparado') then
    raise exception 'ENVELOPE_ATIVO' using hint = 'Há envelope montado na D4Sign: cancele o envelope em Contratos antes de alterar a proposta.';
  end if;
  if exists (select 1 from public.propostas p join public.unidades un on un.id = p.unidade_id
              where p.id = any(v_ids) and un.status in ('contrato', 'vendida')) then
    raise exception 'CONTRATO_ENVIADO' using hint = 'A unidade já está em assinatura ou vendida no espelho.';
  end if;

  for x in select * from public.propostas where id = any(v_ids) order by codigo loop
    update public.contratos set cancelado_em = now(), cancelado_por = v_email where proposta_id = x.id and cancelado_em is null;
    get diagnostics v_minutas = row_count;
    update public.pagamento_contrato set conferido_em = null, conferido_por = null, atualizado_em = now(), atualizado_por = v_email
     where proposta_id = x.id and conferido_em is not null;

    select * into u from public.unidades where id = x.unidade_id for update;
    if u.status in ('proposta', 'confeccao') then
      perform set_config('espelho.sistema', 'sim', true);
      perform public.alterar_status(p_unidade_id => u.id, p_status => 'proposta_enviada', p_versao => u.versao, p_pasta => x.pasta_id);
      perform set_config('espelho.sistema', '', true);
    end if;

    perform set_config('propostas.funcao', 'sim', true);
    perform set_config('propostas.acao', 'Aprovação desfeita para alterar a proposta', true);
    update public.propostas
       set status = 'devolvida', motivo_analise = 'Reaberta pelo administrador: ' || v_motivo,
           analisada_por = v_email, analisada_em = now(), contraproposta = null, proposta_original = null
     where id = x.id returning * into x;
    perform set_config('propostas.funcao', '', true);
    perform set_config('propostas.acao', '', true);

    if x.pasta_id is not null then
      insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
      values (x.pasta_id, 'Proposta reaberta para alteração',
              jsonb_strip_nulls(jsonb_build_object('unidade', u.numero, 'proposta', x.codigo, 'motivo', v_motivo,
                'documento', case when v_minutas > 0 then v_minutas || ' minuta(s) cancelada(s)' end)), v_email);
    end if;
  end loop;

  select * into v from public.propostas where id = p_id;
  return v;
end;
$$;
revoke all on function public.reabrir_proposta(uuid, text) from public, anon;
grant execute on function public.reabrir_proposta(uuid, text) to authenticated;

commit;
