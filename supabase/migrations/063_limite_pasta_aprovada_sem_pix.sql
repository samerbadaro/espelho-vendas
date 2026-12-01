-- 063 — Ajustes de 01/12/2026
--   * limite de unidades por pasta (Empreendimento), conferido em toda reserva, proposta e funil
--   * aprovação da pasta sem o Pix pelo administrador ("Aprovada sem Pix"), sem passar pela submissão

-- ---------------------------------------------------------------------
-- 1) Limite de unidades por pasta (vazio = sem limite)
-- ---------------------------------------------------------------------
alter table public.config add column if not exists limite_unidades_pasta int
  check (limite_unidades_pasta is null or limite_unidades_pasta between 1 and 50);
grant update (limite_unidades_pasta) on public.config to authenticated;  -- política config_edicao: só o administrador

create or replace function public.negociacoes_limite_pasta() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_lim int := (select limite_unidades_pasta from public.config where id = 1);
  v_n   int;
  v_cod text;
begin
  if v_lim is null or not new.ativa or new.pasta_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.ativa and old.pasta_id is not distinct from new.pasta_id then return new; end if;
  select count(*) into v_n from public.negociacoes where pasta_id = new.pasta_id and ativa and id <> new.id;
  if v_n >= v_lim then
    select coalesce(codigo_aprovacao, codigo) into v_cod from public.pastas where id = new.pasta_id;
    raise exception 'LIMITE_UNIDADES_PASTA' using hint = 'A pasta ' || v_cod || ' já está com ' || v_n || ' unidade' ||
      case when v_n > 1 then 's' else '' end || ' e o limite do empreendimento é ' || v_lim || ' por pasta.';
  end if;
  return new;
end;
$$;
revoke all on function public.negociacoes_limite_pasta() from public, anon, authenticated;
drop trigger if exists negociacoes_limite_pasta on public.negociacoes;
create trigger negociacoes_limite_pasta before insert or update of pasta_id, ativa on public.negociacoes
  for each row execute function public.negociacoes_limite_pasta();

-- ---------------------------------------------------------------------
-- 2) Aprovada sem Pix (somente administrador)
-- ---------------------------------------------------------------------
alter table public.pastas add column if not exists aprovada_sem_pix_em timestamptz;
alter table public.pastas add column if not exists aprovada_sem_pix_por text;
alter table public.pastas add column if not exists aprovada_sem_pix_motivo text;

create or replace function public.recalcular_pasta(p_pasta uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_ec        public.estado_civil;
  v_tipo      text;
  v_conjuge   boolean;
  v_rep2      boolean;
  v_submetida boolean;
  v_integrado boolean := coalesce((select pix_modo = 'integrado' from public.config where id = 1), false);
  v_status    text;
  v_faltando  int;
  v_recusado  int;
  v_analise   int;
  v_enviado   int;
  v_sem_pix   boolean;
begin
  select estado_civil, tipo_pessoa, public.conjuge_no_contrato(estado_civil, regime_bens, conjuge_participa, tipo_pessoa),
         representante2 is not null, codigo_aprovacao is not null, aprovada_sem_pix_em is not null
    into v_ec, v_tipo, v_conjuge, v_rep2, v_submetida, v_sem_pix from public.pastas where id = p_pasta;

  select count(*) into v_faltando
    from public.tipos_documento t
   where t.ativo
     and not (v_integrado and t.eh_pix)
     and case when v_tipo = 'pj' then t.aplica_a in ('pj', 'ambos') and t.obrigatorio_pj and (t.pessoa <> 'representante2' or v_rep2)
              else t.aplica_a in ('pf', 'ambos') and v_ec = any (t.obrigatorio_para) and (t.pessoa <> 'conjuge' or v_conjuge) end
     and not exists (select 1 from public.documentos d where d.pasta_id = p_pasta and d.tipo_id = t.id and d.atual);
  if v_integrado and not public.pix_pago(p_pasta) then v_faltando := v_faltando + 1; end if;
  select count(*) into v_recusado from public.documentos where pasta_id = p_pasta and atual and status = 'recusado';
  select count(*) into v_analise  from public.documentos where pasta_id = p_pasta and atual and status = 'em_analise';
  select count(*) into v_enviado  from public.documentos where pasta_id = p_pasta and atual and status = 'enviado';

  if not v_submetida then
    v_status := case when v_faltando > 0 then 'incompleta' else 'pronta' end;
  else
    v_status := case
      when v_recusado > 0 then 'pendente_correcao'
      when v_faltando > 0 then 'incompleta'
      when v_analise > 0 then 'em_analise'
      when v_enviado > 0 then 'aguardando_analise'
      else 'aprovada' end;
  end if;

  -- aprovada pelo administrador sem o Pix: continua aprovada; quando tudo se regulariza, vira aprovação normal
  if v_sem_pix then
    if v_status = 'aprovada' then
      update public.pastas set aprovada_sem_pix_em = null, aprovada_sem_pix_por = null, aprovada_sem_pix_motivo = null where id = p_pasta;
      insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
      values (p_pasta, 'Pasta regularizada', jsonb_build_object('documento', 'Pix e documentos aprovados'), public.meu_email());
    end if;
    v_status := 'aprovada';
  end if;

  update public.pastas set status = v_status where id = p_pasta and status is distinct from v_status;
  return v_status;
end;
$$;

create or replace function public.aprovar_pasta_sem_pix(p_pasta uuid, p_motivo text) returns public.pastas
language plpgsql security definer set search_path = public as $$
declare v public.pastas;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'MOTIVO_OBRIGATORIO'; end if;
  select * into v from public.pastas where id = p_pasta for update;
  if not found then raise exception 'PASTA_NAO_ENCONTRADA'; end if;
  if v.status in ('devolucao_pix', 'cancelada') then raise exception 'JA_DESISTIU'; end if;
  if v.status = 'aprovada' then raise exception 'JA_APROVADA'; end if;
  update public.pastas
     set aprovada_sem_pix_em = now(), aprovada_sem_pix_por = public.meu_email(), aprovada_sem_pix_motivo = trim(p_motivo),
         codigo_aprovacao = coalesce(codigo_aprovacao, public.formatar_codigo('PA', nextval('public.pastas_aprovacao_seq'))),
         submetida_em = coalesce(submetida_em, now()), submetida_por = coalesce(submetida_por, public.meu_email())
   where id = p_pasta;
  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (p_pasta, 'Aprovada sem Pix pelo administrador', jsonb_build_object('motivo', trim(p_motivo)), public.meu_email());
  perform public.recalcular_pasta(p_pasta);
  select * into v from public.pastas where id = p_pasta;
  return v;
end;
$$;
revoke all on function public.aprovar_pasta_sem_pix(uuid, text) from public, anon;
grant execute on function public.aprovar_pasta_sem_pix(uuid, text) to authenticated;

create or replace function public.desfazer_aprovacao_sem_pix(p_pasta uuid) returns public.pastas
language plpgsql security definer set search_path = public as $$
declare v public.pastas;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select * into v from public.pastas where id = p_pasta for update;
  if v.aprovada_sem_pix_em is null then raise exception 'NAO_APROVADA_SEM_PIX'; end if;
  if exists (select 1 from public.negociacoes where pasta_id = p_pasta and ativa) then
    raise exception 'PASTA_COM_UNIDADE' using hint = 'Libere as unidades da pasta antes de desfazer a aprovação.';
  end if;
  update public.pastas set aprovada_sem_pix_em = null, aprovada_sem_pix_por = null, aprovada_sem_pix_motivo = null where id = p_pasta;
  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (p_pasta, 'Aprovação sem Pix desfeita', '{}'::jsonb, public.meu_email());
  perform public.recalcular_pasta(p_pasta);
  select * into v from public.pastas where id = p_pasta;
  return v;
end;
$$;
revoke all on function public.desfazer_aprovacao_sem_pix(uuid) from public, anon;
grant execute on function public.desfazer_aprovacao_sem_pix(uuid) to authenticated;
