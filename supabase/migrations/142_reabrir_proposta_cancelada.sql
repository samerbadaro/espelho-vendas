-- 142: reabrir proposta cancelada (a 083 do Duo Haus, com a conferência da incorporadora).
--   A equipe retoma uma proposta cancelada (direto ou por "Cancelar contrato"), com o mesmo código, fluxo e pasta.
--   * unidade ainda com a mesma pasta (proposta enviada, aprovada ou confecção): volta para "Proposta enviada" e a
--     proposta fica "Devolvida", pronta para ajustar e enviar;
--   * unidade livre, com outro cliente ou em outra etapa: a proposta volta como "Rascunho", sem mexer no espelho
--     nem segurar a unidade; o envio confere a unidade de novo.
--   * proposta conjunta: voltam juntas as que foram canceladas juntas. Unidade cancelada sozinha volta separada.
--   * documentos cancelados continuam cancelados; a conferência do pagamento é refeita.
--   Contrato que já tinha sido assinado por todos (distrato) não reabre: é uma venda nova.
create or replace function public.reabrir_proposta_cancelada(p_id uuid, p_motivo text) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  x public.propostas;
  u public.unidades;
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_email text := (select email from public.perfis where user_id = auth.uid());
  v_ids uuid[];
  v_grupo uuid;
  v_nossas int;
  v_status text;
begin
  if not public.eh_equipe() or not public.proposta_da_minha(p_id) then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if v_motivo is null then raise exception 'MOTIVO_OBRIGATORIO'; end if;
  select * into v from public.propostas where id = p_id for update;
  if not found then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if v.status <> 'cancelada' then raise exception 'PROPOSTA_NAO_CANCELADA'; end if;

  -- conjunta: canceladas na mesma decisão (mesma hora exata)
  v_ids := array[v.id];
  if v.grupo_id is not null then
    select array_agg(id order by codigo) into v_ids from public.propostas
     where grupo_id = v.grupo_id and status = 'cancelada' and (id = v.id or analisada_em = v.analisada_em);
    perform 1 from public.propostas where id = any(v_ids) order by id for update;
  end if;
  if cardinality(v_ids) > 1 then
    v_grupo := case when exists (select 1 from public.propostas where grupo_id = v.grupo_id and status <> 'cancelada')
                    then gen_random_uuid() else v.grupo_id end;
  end if;

  if exists (select 1 from public.envelopes e where e.proposta_id = any(v_ids) and e.status = 'assinado') then
    raise exception 'CONTRATO_JA_ASSINADO' using hint = 'O contrato desta proposta foi assinado por todos antes do cancelamento. Faça uma proposta nova.';
  end if;
  if exists (select 1 from public.envelopes e where e.proposta_id = any(v_ids) and e.status in ('preparado', 'enviado')) then
    raise exception 'ENVELOPE_ATIVO';
  end if;

  -- unidades que continuam com a mesma pasta e sem outra proposta em andamento
  perform 1 from public.unidades where id in (select unidade_id from public.propostas where id = any(v_ids)) order by id for update;
  select count(*) into v_nossas
    from public.propostas p join public.unidades un on un.id = p.unidade_id
    join public.negociacoes n on n.unidade_id = un.id and n.ativa and n.pasta_id = p.pasta_id
    join public.pastas pa on pa.id = p.pasta_id and pa.status not in ('devolucao_pix', 'cancelada')
   where p.id = any(v_ids) and un.status in ('proposta_enviada', 'proposta', 'confeccao')
     and not exists (select 1 from public.propostas o where o.unidade_id = un.id and o.id <> p.id and o.status in ('enviada', 'devolvida', 'aprovada'));
  v_status := case when v_nossas = cardinality(v_ids) then 'devolvida' else 'rascunho' end;

  for x in select * from public.propostas where id = any(v_ids) order by codigo loop
    select * into u from public.unidades where id = x.unidade_id;
    if v_status = 'devolvida' and u.status in ('proposta', 'confeccao') then
      perform set_config('espelho.sistema', 'sim', true);
      perform public.alterar_status(p_unidade_id => u.id, p_status => 'proposta_enviada', p_versao => u.versao, p_pasta => x.pasta_id);
      perform set_config('espelho.sistema', '', true);
    end if;
    update public.pagamento_contrato set conferido_em = null, conferido_por = null, atualizado_em = now(), atualizado_por = v_email
     where proposta_id = x.id and conferido_em is not null;

    perform set_config('propostas.funcao', 'sim', true);
    perform set_config('propostas.acao', 'Proposta cancelada reaberta', true);
    update public.propostas
       set status = v_status, motivo_analise = 'Reaberta depois do cancelamento: ' || v_motivo, analisada_por = v_email, analisada_em = now(),
           enviada_em = null, alcada = null, grupo_id = v_grupo, resumo = resumo - 'pv_pct_grupo', contraproposta = null, proposta_original = null,
           contrato_cancelado_em = null, contrato_cancelado_por = null, contrato_cancelado_motivo = null
     where id = x.id;
    perform set_config('propostas.funcao', '', true);
    perform set_config('propostas.acao', '', true);

    if x.pasta_id is not null then
      insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
      values (x.pasta_id, 'Proposta cancelada reaberta', jsonb_build_object('unidade', u.numero, 'proposta', x.codigo, 'motivo', v_motivo), v_email);
    end if;
  end loop;

  select * into v from public.propostas where id = p_id;
  return v;
end;
$$;
revoke all on function public.reabrir_proposta_cancelada(uuid, text) from public, anon;
grant execute on function public.reabrir_proposta_cancelada(uuid, text) to authenticated;

