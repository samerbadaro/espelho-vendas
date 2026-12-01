-- 060 — Premissas do espelho (29/11/2026):
--  * A unidade só volta para disponível, bloqueada ou permutante quando não houver processo em andamento:
--    proposta em análise, devolvida ou aprovada; contrato emitido; envelope montado ou em assinatura.
--    Para liberar, cancele antes o processo (proposta ou contrato).
--  * Cancelar proposta ou contrato NÃO devolve a unidade para disponível: quem libera é sempre o
--    administrador ou a Sec. Vendas, pelo espelho.
--  * "Cancelar contrato" (cliente desistiu): cancela os documentos emitidos e a proposta da unidade.
-- Substitui a versão anterior da 060 (que cancelava as propostas ao liberar), que só foi para a homologação.
begin;

drop trigger if exists unidades_liberar_cancela_propostas on public.unidades;
drop function if exists public.cancelar_propostas_ao_liberar();

alter table public.propostas
  add column if not exists contrato_cancelado_em timestamptz,
  add column if not exists contrato_cancelado_por text,
  add column if not exists contrato_cancelado_motivo text;

-- ---------------------------------------------------------------------
-- O que impede liberar a unidade (texto para a mensagem; null = nada)
-- ---------------------------------------------------------------------
create or replace function public.processos_da_unidade(p_unidade uuid) returns text
language sql stable security definer set search_path = public as $$
  select nullif(concat_ws('; ',
    (select string_agg('proposta ' || p.codigo || ' ' || case p.status when 'enviada' then 'em análise' when 'devolvida' then 'devolvida para ajuste' else 'aprovada' end, ', ' order by p.codigo)
       from public.propostas p where p.unidade_id = p_unidade and p.status in ('enviada', 'devolvida', 'aprovada')),
    (select string_agg('envelope ' || case e.status when 'preparado' then 'montado na D4Sign' else 'em assinatura' end, ', ')
       from public.envelopes e join public.propostas p on p.id = e.proposta_id
      where p.unidade_id = p_unidade and e.status in ('preparado', 'enviado')),
    (select 'contrato emitido'
       from public.contratos c join public.propostas p on p.id = c.proposta_id
      where p.unidade_id = p_unidade and c.cancelado_em is null having count(*) > 0)
  ), '');
$$;
revoke all on function public.processos_da_unidade(uuid) from public, anon, authenticated;

create or replace function public.unidade_trava_liberacao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v text;
begin
  if new.status in ('disponivel', 'bloqueada', 'permutante') and old.status not in ('disponivel', 'bloqueada', 'permutante') then
    v := public.processos_da_unidade(new.id);
    if v is not null then
      raise exception 'UNIDADE_COM_PROCESSO' using hint = 'A unidade ' || new.numero || ' tem ' || v || '. Cancele antes para poder liberar.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.unidade_trava_liberacao() from public, anon, authenticated;

drop trigger if exists unidades_trava_liberacao on public.unidades;
create trigger unidades_trava_liberacao before update of status on public.unidades
  for each row execute function public.unidade_trava_liberacao();

-- ---------------------------------------------------------------------
-- Cancelar proposta: não com envelope montado ou em assinatura (cancele o envelope antes);
-- os documentos emitidos da proposta são cancelados junto. A unidade não muda.
-- ---------------------------------------------------------------------
create or replace function public.analisar_proposta(p_id uuid, p_decisao text, p_motivo text default null) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_email text := (select email from public.perfis where user_id = auth.uid());
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_decisao not in ('aprovada', 'recusada', 'devolvida', 'cancelada') then raise exception 'DECISAO_INVALIDA'; end if;
  select * into v from public.propostas where id = p_id for update;
  if not found then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if v.grupo_id is not null and p_decisao <> 'cancelada' and coalesce(current_setting('propostas.grupo', true), '') <> 'sim' then
    raise exception 'PROPOSTA_EM_GRUPO' using hint = 'Proposta conjunta: analise pelo grupo.';
  end if;
  if p_decisao in ('recusada', 'devolvida', 'cancelada') and v_motivo is null then raise exception 'MOTIVO_OBRIGATORIO'; end if;
  if p_decisao in ('aprovada', 'recusada', 'devolvida') and v.status <> 'enviada' then raise exception 'PROPOSTA_NAO_ENVIADA'; end if;

  if p_decisao = 'aprovada' then
    if v.alcada = 'admin' and not public.eh_admin() then
      raise exception 'ALCADA_ADMIN' using hint = 'PV abaixo do limite da Sec. Vendas: só o administrador aprova.';
    end if;
    return public.aprovar_proposta_interno(p_id, v_email);
  end if;

  if p_decisao = 'cancelada' then
    if exists (select 1 from public.envelopes e where e.proposta_id = p_id and e.status in ('preparado', 'enviado')) then
      raise exception 'ENVELOPE_ATIVO' using hint = 'Há envelope montado ou em assinatura: use “Cancelar contrato” em Contratos.';
    end if;
    update public.contratos set cancelado_em = now(), cancelado_por = v_email where proposta_id = p_id and cancelado_em is null;
  end if;

  perform set_config('propostas.funcao', 'sim', true);
  update public.propostas
     set status = p_decisao, motivo_analise = v_motivo, analisada_por = v_email, analisada_em = now()
   where id = p_id returning * into v;
  perform set_config('propostas.funcao', '', true);
  return v;
end;
$$;
revoke all on function public.analisar_proposta(uuid, text, text) from public, anon;
grant execute on function public.analisar_proposta(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Cancelar contrato (cliente desistiu): documentos e proposta da unidade.
-- O envelope montado ou em assinatura é cancelado antes, na D4Sign (pela tela).
-- Contrato já assinado (distrato): cancela documentos e proposta; o envelope assinado fica no histórico.
-- ---------------------------------------------------------------------
create or replace function public.cancelar_contrato(p_proposta uuid, p_motivo text) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_email text := (select email from public.perfis where user_id = auth.uid());
  v_unidade text;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if v_motivo is null then raise exception 'MOTIVO_OBRIGATORIO'; end if;
  select * into v from public.propostas where id = p_proposta for update;
  if not found then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if v.status <> 'aprovada' then raise exception 'CONTRATO_SEM_PROPOSTA_APROVADA'; end if;
  if exists (select 1 from public.envelopes e where e.proposta_id = p_proposta and e.status in ('preparado', 'enviado')) then
    raise exception 'ENVELOPE_ATIVO' using hint = 'Cancele antes o envelope na D4Sign.';
  end if;

  update public.contratos set cancelado_em = now(), cancelado_por = v_email where proposta_id = p_proposta and cancelado_em is null;

  perform set_config('propostas.funcao', 'sim', true);
  update public.propostas
     set status = 'cancelada', motivo_analise = 'Contrato cancelado: ' || v_motivo, analisada_por = v_email, analisada_em = now(),
         contrato_cancelado_em = now(), contrato_cancelado_por = v_email, contrato_cancelado_motivo = v_motivo
   where id = p_proposta returning * into v;
  perform set_config('propostas.funcao', '', true);

  select numero into v_unidade from public.unidades where id = v.unidade_id;
  if v.pasta_id is not null then
    insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
    values (v.pasta_id, 'Contrato cancelado', jsonb_build_object('unidade', v_unidade, 'proposta', v.codigo, 'motivo', v_motivo), v_email);
  end if;
  return v;
end;
$$;
revoke all on function public.cancelar_contrato(uuid, text) from public, anon;
grant execute on function public.cancelar_contrato(uuid, text) to authenticated;

commit;
