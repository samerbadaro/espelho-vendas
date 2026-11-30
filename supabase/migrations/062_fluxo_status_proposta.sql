-- 062 — Fluxo da unidade com os novos status (rodar DEPOIS da 061, em outra execução):
--   envio da proposta          → Proposta enviada (fica nela em análise, devolvida, contraproposta e recusa)
--   aprovação                  → Proposta aprovada
--   Sec. Vendas inicia o contrato (botão, conferência do pagamento ou 1ª emissão) → Confecção de contrato
--   envelope enviado na D4Sign → Contrato em assinatura; todos assinaram → Vendida
--   envelope cancelado         → volta para Confecção de contrato
-- A unidade nunca volta sozinha para disponível (060).

create or replace function public.alterar_status(
  p_unidade_id  uuid,
  p_status      public.status_unidade,
  p_versao      int,
  p_motivo      text    default null,
  p_imobiliaria text    default null,
  p_corretor    text    default null,
  p_cliente     text    default null,
  p_valor       numeric default null,
  p_pv          numeric default null,
  p_pasta       uuid    default null
) returns public.unidades
language plpgsql security definer set search_path = public as $$
declare
  v_unidade  public.unidades;
  v_neg      public.negociacoes;
  v_pasta    public.pastas;
  v_email    text;
  v_anterior public.status_unidade;
  v_motivo   text := nullif(trim(coalesce(p_motivo, '')), '');
  v_imob     text;
  v_corretor text;
  v_cliente  text;
  v_valor    numeric;
  v_pv       numeric;
  v_detalhes jsonb;
  v_rotulo   text;
  v_codigo   text;
begin
  -- equipe, ou o próprio sistema (aprovação automática da proposta, reserva pela fila)
  if not public.eh_equipe() and current_setting('espelho.sistema', true) is distinct from 'sim' then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;

  select * into v_unidade from public.unidades where id = p_unidade_id for update;
  if not found then raise exception 'UNIDADE_NAO_ENCONTRADA'; end if;
  if v_unidade.versao <> p_versao then
    raise exception 'CONFLITO' using hint = 'A unidade foi alterada por outra pessoa. Recarregue.';
  end if;
  if v_unidade.status = p_status then return v_unidade; end if;

  v_anterior := v_unidade.status;
  select email into v_email from public.perfis where user_id = auth.uid();
  select * into v_neg from public.negociacoes where unidade_id = p_unidade_id and ativa for update;

  if p_status in ('disponivel', 'bloqueada', 'permutante') then
    if v_anterior not in ('disponivel', 'bloqueada', 'permutante') and v_motivo is null then
      raise exception 'MOTIVO_OBRIGATORIO';
    end if;
    if v_neg.id is not null then
      update public.negociacoes
         set ativa = false, encerrada_em = now(), motivo_encerramento = v_motivo, atualizada_em = now()
       where id = v_neg.id;
      if v_neg.pasta_id is not null then
        update public.pastas set etapa_atualizada_em = now() where id = v_neg.pasta_id;
        insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
        values (v_neg.pasta_id, 'Unidade liberada no espelho',
                jsonb_strip_nulls(jsonb_build_object('unidade', v_unidade.numero, 'motivo', v_motivo)), v_email);
      end if;
    end if;
    v_detalhes := null;
  else
    if v_neg.pasta_id is not null then
      if p_pasta is not null and p_pasta <> v_neg.pasta_id then
        raise exception 'UNIDADE_COM_OUTRA_PASTA';
      end if;
      select * into v_pasta from public.pastas where id = v_neg.pasta_id for update;
      -- a negociação pode ter nascido com a proposta enviada (pasta ainda em análise):
      -- reservar ou aprovar a proposta continua exigindo a documentação aprovada
      if p_status in ('reservada', 'proposta') and v_pasta.status <> 'aprovada' then
        raise exception 'PASTA_NAO_APROVADA' using hint = 'A pasta ' || coalesce(v_pasta.codigo_aprovacao, v_pasta.codigo) || ' ainda não tem a documentação aprovada.';
      end if;
    else
      if p_pasta is null then raise exception 'PASTA_OBRIGATORIA'; end if;
      select * into v_pasta from public.pastas where id = p_pasta for update;
      if not found then raise exception 'PASTA_NAO_ENCONTRADA'; end if;
      -- proposta enviada pode ter a documentação ainda em análise; as demais etapas exigem a pasta aprovada
      if v_pasta.status <> 'aprovada' and (p_status <> 'proposta_enviada' or v_pasta.status in ('devolucao_pix', 'cancelada')) then
        raise exception 'PASTA_NAO_APROVADA';
      end if;
    end if;

    select i.nome into v_imob from public.imobiliarias i where i.id = v_pasta.imobiliaria_id;
    select coalesce(nullif(pf.nome, ''), pf.email) into v_corretor from public.perfis pf where pf.user_id = v_pasta.criado_por_id;
    v_imob     := coalesce(v_imob, v_neg.imobiliaria);
    v_corretor := coalesce(v_corretor, v_pasta.criado_por, v_neg.corretor);
    v_cliente  := coalesce(v_pasta.comprador_nome, v_neg.cliente);
    v_valor    := coalesce(p_valor, v_neg.valor_venda);
    v_pv       := coalesce(p_pv, v_neg.pv_aprovado);
    v_codigo   := coalesce(v_pasta.codigo_aprovacao, v_pasta.codigo);

    if p_status = 'proposta' and (v_valor is null or v_pv is null) then
      raise exception 'DADOS_PROPOSTA_OBRIGATORIOS';
    end if;
    if v_valor is not null and v_valor <= 0 then raise exception 'VALOR_INVALIDO'; end if;
    if v_pv is not null and v_pv < 0 then raise exception 'PV_INVALIDO'; end if;

    if v_neg.id is null then
      insert into public.negociacoes (unidade_id, pasta_id, imobiliaria, corretor, cliente, valor_venda, pv_aprovado, criado_por)
      values (p_unidade_id, v_pasta.id, v_imob, v_corretor, v_cliente, v_valor, v_pv, v_email);
      insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
      values (v_pasta.id, 'Unidade vinculada', jsonb_build_object('unidade', v_unidade.numero), v_email);
    else
      update public.negociacoes
         set pasta_id = v_pasta.id, imobiliaria = v_imob, corretor = v_corretor, cliente = v_cliente,
             valor_venda = v_valor, pv_aprovado = v_pv, atualizada_em = now()
       where id = v_neg.id;
    end if;

    v_rotulo := case p_status when 'reservada' then 'Reserva' when 'proposta_enviada' then 'Proposta enviada'
                              when 'proposta' then 'Proposta aprovada' when 'confeccao' then 'Confecção de contrato'
                              when 'contrato' then 'Contrato em assinatura' else 'Assinado / Vendido' end;
    update public.pastas set etapa_atualizada_em = now() where id = v_pasta.id;
    insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
    values (v_pasta.id, 'Etapa da venda alterada',
            jsonb_build_object('documento', v_rotulo || ' (pelo espelho)', 'unidade', v_unidade.numero), v_email);

    v_detalhes := jsonb_strip_nulls(jsonb_build_object(
      'pasta', v_codigo, 'cliente', v_cliente, 'imobiliaria', v_imob, 'corretor', v_corretor,
      'valor_venda', p_valor, 'pv_aprovado', p_pv));
  end if;

  update public.unidades
     set status = p_status, versao = versao + 1, atualizado_em = now()
   where id = p_unidade_id
  returning * into v_unidade;

  insert into public.historico (unidade_id, numero, status_anterior, status_novo, motivo, usuario_id, usuario_email, detalhes)
  values (v_unidade.id, v_unidade.numero, v_anterior, p_status, v_motivo, auth.uid(), v_email, v_detalhes);

  return v_unidade;
end;
$$;

revoke all on function public.alterar_status(uuid, public.status_unidade, int, text, text, text, text, numeric, numeric, uuid) from public, anon;
grant execute on function public.alterar_status(uuid, public.status_unidade, int, text, text, text, text, numeric, numeric, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Envio: a unidade vai para "Proposta enviada" (com a pasta da proposta)
-- ---------------------------------------------------------------------
create or replace function public.marcar_proposta_enviada(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  u public.unidades;
  n public.negociacoes;
  v_rot text;
begin
  select * into v from public.propostas where id = p_id;
  select * into u from public.unidades where id = v.unidade_id for update;
  select * into n from public.negociacoes where unidade_id = u.id and ativa;
  if u.status in ('disponivel', 'reservada') then
    if n.pasta_id is not null and n.pasta_id <> v.pasta_id then
      raise exception 'UNIDADE_COM_OUTRA_PASTA' using hint = 'A unidade ' || u.numero || ' está reservada para outra pasta: reserve com a pasta da proposta.';
    end if;
    perform set_config('espelho.sistema', 'sim', true);
    perform public.alterar_status(p_unidade_id => u.id, p_status => 'proposta_enviada', p_versao => u.versao, p_pasta => v.pasta_id);
    perform set_config('espelho.sistema', '', true);
  elsif u.status = 'proposta_enviada' then
    if n.pasta_id is distinct from v.pasta_id then
      raise exception 'UNIDADE_COM_OUTRA_PASTA' using hint = 'A unidade ' || u.numero || ' já tem proposta enviada de outra pasta.';
    end if;
  else
    v_rot := case u.status when 'proposta' then 'com proposta aprovada' when 'confeccao' then 'em confecção de contrato'
                           when 'contrato' then 'com contrato em assinatura' when 'vendida' then 'vendida'
                           when 'bloqueada' then 'bloqueada' when 'permutante' then 'em permuta' else u.status::text end;
    raise exception 'UNIDADE_INDISPONIVEL' using hint = 'A unidade ' || u.numero || ' está ' || v_rot || ' no espelho.';
  end if;
end;
$$;
revoke all on function public.marcar_proposta_enviada(uuid) from public, anon, authenticated;

create or replace function public.enviar_proposta(p_id uuid) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v   public.propostas;
  c   public.comercial;
  r   jsonb;
  v_alcada text;
begin
  select * into v from public.propostas where id = p_id for update;
  if not found or not public.acesso_pasta(v.imobiliaria_id, v.criado_por_id) then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if v.grupo_id is not null then raise exception 'PROPOSTA_EM_GRUPO' using hint = 'Proposta conjunta: envie pelo grupo.'; end if;
  if v.status not in ('rascunho', 'devolvida') then raise exception 'PROPOSTA_BLOQUEADA'; end if;
  if v.pasta_id is null then raise exception 'PASTA_OBRIGATORIA' using hint = 'Vincule a pasta do comprador antes de enviar.'; end if;
  if jsonb_array_length(v.series) = 0 then raise exception 'SERIES_INVALIDAS'; end if;
  if exists (select 1 from jsonb_array_elements(v.series) s where s ->> 'periodicidade' = 'Permuta')
     and length(trim(coalesce(v.observacoes, ''))) < 5 then
    raise exception 'PERMUTA_SEM_OBSERVACAO' using hint = 'Descreva a permuta nas observações da proposta.';
  end if;

  select * into c from public.comercial where id = 1;
  r := public.pv_proposta(v.unidade_id, v.series, v.comissao_pct);
  v_alcada := case
    when c.alcada_automatica and (r ->> 'pv_pct')::numeric >= c.alcada_auto_pv and (r ->> 'comissao_coberta')::boolean then 'automatica'
    when (r ->> 'pv_pct')::numeric >= c.alcada_vendas_pv then 'vendas'
    else 'admin' end;

  perform public.marcar_proposta_enviada(p_id);
  perform set_config('propostas.funcao', 'sim', true);
  update public.propostas
     set status = 'enviada', enviada_em = now(), motivo_analise = null, alcada = v_alcada,
         resumo = coalesce(resumo, '{}') || r
   where id = p_id returning * into v;
  perform set_config('propostas.funcao', '', true);

  if v_alcada = 'automatica' then
    v := public.aprovar_proposta_interno(p_id, 'Aprovação automática (PV ' || (r ->> 'pv_pct') || '%)');
  end if;
  return v;
end;
$$;
revoke all on function public.enviar_proposta(uuid) from public, anon;
grant execute on function public.enviar_proposta(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Envio do grupo: valida todas, calcula a alçada do conjunto e envia juntas
-- ---------------------------------------------------------------------
create or replace function public.enviar_grupo(p_grupo uuid) returns setof public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v   public.propostas;
  c   public.comercial;
  r   jsonb;
  v_vt numeric := 0; v_vp numeric := 0; v_sinal numeric := 0; v_com numeric := 0; v_n int := 0;
  v_pv numeric; v_alcada text;
begin
  select * into c from public.comercial where id = 1;
  for v in select * from public.propostas where grupo_id = p_grupo and status <> 'cancelada' order by codigo for update loop
    if not public.acesso_pasta(v.imobiliaria_id, v.criado_por_id) then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
    if v.status not in ('rascunho', 'devolvida') then raise exception 'PROPOSTA_BLOQUEADA'; end if;
    if v.pasta_id is null then raise exception 'PASTA_OBRIGATORIA' using hint = 'Vincule a pasta do comprador antes de enviar.'; end if;
    if jsonb_array_length(v.series) = 0 then raise exception 'SERIES_INVALIDAS'; end if;
    if exists (select 1 from jsonb_array_elements(v.series) s where s ->> 'periodicidade' = 'Permuta')
       and length(trim(coalesce(v.observacoes, ''))) < 5 then
      raise exception 'PERMUTA_SEM_OBSERVACAO' using hint = 'Descreva a permuta nas observações da proposta.';
    end if;
    r := public.pv_proposta(v.unidade_id, v.series, v.comissao_pct);
    v_vt := v_vt + (r ->> 'vpl_tabela')::numeric;
    v_vp := v_vp + (r ->> 'vpl_proposta')::numeric;
    v_sinal := v_sinal + (r ->> 'sinal')::numeric;
    v_com := v_com + (r ->> 'comissao')::numeric;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;

  v_pv := round(v_vp / nullif(v_vt, 0) * 100, 2);
  v_alcada := case
    when c.alcada_automatica and v_pv >= c.alcada_auto_pv and v_sinal * c.parte_sinal + 0.01 * v_n >= v_com then 'automatica'
    when v_pv >= c.alcada_vendas_pv then 'vendas'
    else 'admin' end;

  -- unidades primeiro (para em erro antes de mexer nas propostas)
  for v in select * from public.propostas where grupo_id = p_grupo and status <> 'cancelada' order by codigo loop
    perform public.marcar_proposta_enviada(v.id);
  end loop;
  perform set_config('propostas.funcao', 'sim', true);
  for v in select * from public.propostas where grupo_id = p_grupo and status <> 'cancelada' order by codigo loop
    r := public.pv_proposta(v.unidade_id, v.series, v.comissao_pct);
    update public.propostas
       set status = 'enviada', enviada_em = now(), motivo_analise = null, alcada = v_alcada,
           resumo = coalesce(resumo, '{}') || r || jsonb_build_object('pv_pct_grupo', v_pv)
     where id = v.id;
  end loop;
  perform set_config('propostas.funcao', '', true);

  if v_alcada = 'automatica' then
    for v in select * from public.propostas where grupo_id = p_grupo and status = 'enviada' order by codigo loop
      perform public.aprovar_proposta_interno(v.id, 'Aprovação automática (PV do conjunto ' || v_pv || '%)');
    end loop;
  end if;
  return query select * from public.propostas where grupo_id = p_grupo order by codigo;
end;
$$;
revoke all on function public.enviar_grupo(uuid) from public, anon;
grant execute on function public.enviar_grupo(uuid) to authenticated;

revoke all on function public.enviar_proposta(uuid) from public, anon;
grant execute on function public.enviar_proposta(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Aprovação: de "Proposta enviada" (ou disponível/reservada) para "Proposta aprovada"
-- ---------------------------------------------------------------------
create or replace function public.aprovar_proposta_interno(p_id uuid, p_aprovador text) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  u public.unidades;
begin
  select * into v from public.propostas where id = p_id for update;
  if exists (select 1 from public.propostas where unidade_id = v.unidade_id and status = 'aprovada' and id <> v.id) then
    raise exception 'UNIDADE_COM_PROPOSTA_APROVADA';
  end if;
  select * into u from public.unidades where id = v.unidade_id;
  perform set_config('espelho.sistema', 'sim', true);
  if u.status in ('disponivel', 'reservada', 'proposta_enviada') then
    perform public.alterar_status(u.id, 'proposta', u.versao, null, null, null, null,
      (v.resumo ->> 'total')::numeric, round((v.resumo ->> 'pv_pct')::numeric, 2), v.pasta_id);
  elsif u.status <> 'proposta' then
    perform set_config('espelho.sistema', '', true);
    raise exception 'UNIDADE_INDISPONIVEL' using hint = 'A unidade está em outra etapa no espelho.';
  end if;
  perform set_config('propostas.funcao', 'sim', true);
  update public.propostas
     set status = 'aprovada', motivo_analise = null, analisada_por = p_aprovador, analisada_em = now()
   where id = p_id returning * into v;
  perform set_config('propostas.funcao', '', true);
  perform set_config('espelho.sistema', '', true);
  return v;
end;
$$;
revoke all on function public.aprovar_proposta_interno(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Confecção de contrato: a Sec. Vendas inicia (botão) ou começa a conferir o pagamento / emitir
-- ---------------------------------------------------------------------
create or replace function public.confeccao_interno(p_proposta uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  u public.unidades;
  v_pasta uuid;
begin
  select p.pasta_id into v_pasta from public.propostas p where p.id = p_proposta and p.status = 'aprovada';
  if v_pasta is null then return false; end if;
  select u0.* into u from public.unidades u0 join public.propostas p on p.unidade_id = u0.id where p.id = p_proposta for update of u0;
  if u.id is null or u.status <> 'proposta' then return false; end if;
  perform set_config('espelho.sistema', 'sim', true);
  perform public.alterar_status(p_unidade_id => u.id, p_status => 'confeccao', p_versao => u.versao, p_pasta => v_pasta);
  perform set_config('espelho.sistema', '', true);
  return true;
end;
$$;
revoke all on function public.confeccao_interno(uuid) from public, anon, authenticated;

create or replace function public.iniciar_confeccao(p_proposta uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  return public.confeccao_interno(p_proposta);
end;
$$;
revoke all on function public.iniciar_confeccao(uuid) from public, anon;
grant execute on function public.iniciar_confeccao(uuid) to authenticated;

create or replace function public.confeccao_automatica() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.proposta_id is not null then
    begin
      perform public.confeccao_interno(new.proposta_id);
    exception when others then null;  -- nunca impede a conferência ou a emissão
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.confeccao_automatica() from public, anon, authenticated;

drop trigger if exists pagamento_contrato_confeccao on public.pagamento_contrato;
create trigger pagamento_contrato_confeccao after insert or update on public.pagamento_contrato
  for each row execute function public.confeccao_automatica();
drop trigger if exists contratos_confeccao on public.contratos;
create trigger contratos_confeccao after insert on public.contratos
  for each row execute function public.confeccao_automatica();

-- ---------------------------------------------------------------------
-- Envelope da D4Sign → espelho
-- ---------------------------------------------------------------------
create or replace function public.contrato_espelho(p_envelope uuid, p_evento text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_env  public.envelopes;
  v_uni  public.unidades;
  v_novo public.status_unidade;
begin
  if p_evento not in ('enviado', 'assinado', 'cancelado') then raise exception 'EVENTO_INVALIDO'; end if;
  select * into v_env from public.envelopes where id = p_envelope;
  if not found or v_env.proposta_id is null then return 'sem proposta'; end if;
  select u.* into v_uni from public.unidades u join public.propostas p on p.unidade_id = u.id where p.id = v_env.proposta_id;
  if not found then return 'sem unidade'; end if;

  v_novo := case
    when p_evento = 'enviado'   and v_uni.status in ('reservada', 'proposta_enviada', 'proposta', 'confeccao') then 'contrato'::public.status_unidade
    when p_evento = 'assinado'  and v_uni.status in ('reservada', 'proposta_enviada', 'proposta', 'confeccao', 'contrato') then 'vendida'::public.status_unidade
    when p_evento = 'cancelado' and v_uni.status = 'contrato' then
      case when exists (select 1 from public.negociacoes n where n.unidade_id = v_uni.id and n.ativa and n.valor_venda is not null and n.pv_aprovado is not null)
           then 'confeccao'::public.status_unidade else 'reservada'::public.status_unidade end
  end;
  if v_novo is null then return 'sem mudança (' || v_uni.status || ')'; end if;

  perform set_config('espelho.sistema', 'sim', true);
  perform public.alterar_status(v_uni.id, v_novo, v_uni.versao,
    case p_evento when 'cancelado' then 'Envelope de assinatura cancelado' end,
    null, null, null, null, null, v_env.pasta_id);
  perform set_config('espelho.sistema', '', true);
  return v_uni.status || ' → ' || v_novo;
end;
$$;
revoke all on function public.contrato_espelho(uuid, text) from public, anon, authenticated;
grant execute on function public.contrato_espelho(uuid, text) to service_role;

-- Funil: colunas novas (Proposta enviada, Proposta aprovada, Confecção de contrato)
create or replace function public.mover_etapa(p_pasta uuid, p_etapa text, p_unidade uuid default null) returns public.pastas
language plpgsql security definer set search_path = public as $fn$
declare
  v_pasta    public.pastas;
  v_unidade  public.unidades;
  v_neg      public.negociacoes;
  v_novo     public.status_unidade;
  v_anterior public.status_unidade;
  v_email    text := public.meu_email();
  v_rotulo   text;
  v_imob     text;
  v_corretor text;
  v_codigo   text;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_etapa not in ('aprovada', 'reserva', 'proposta_enviada', 'proposta_aprovada', 'contrato_confeccao', 'enviado_assinatura', 'assinado') then
    raise exception 'ETAPA_INVALIDA';
  end if;
  select * into v_pasta from public.pastas where id = p_pasta for update;
  if not found then raise exception 'PASTA_NAO_ENCONTRADA'; end if;
  if v_pasta.status <> 'aprovada' then raise exception 'PASTA_NAO_APROVADA'; end if;
  if p_unidade is null then raise exception 'SEM_UNIDADE'; end if;

  v_codigo := coalesce(v_pasta.codigo_aprovacao, v_pasta.codigo);
  v_rotulo := case p_etapa
    when 'aprovada' then 'Pasta aprovada' when 'reserva' then 'Reserva' when 'proposta_enviada' then 'Proposta enviada'
    when 'proposta_aprovada' then 'Proposta aprovada' when 'contrato_confeccao' then 'Confecção de contrato'
    when 'enviado_assinatura' then 'Contrato em assinatura' else 'Assinado / Vendido' end;
  v_novo := case p_etapa
    when 'aprovada' then 'disponivel' when 'reserva' then 'reservada' when 'proposta_enviada' then 'proposta_enviada'
    when 'proposta_aprovada' then 'proposta' when 'contrato_confeccao' then 'confeccao'
    when 'enviado_assinatura' then 'contrato' else 'vendida' end;

  select * into v_unidade from public.unidades where id = p_unidade for update;
  if not found then raise exception 'UNIDADE_NAO_ENCONTRADA'; end if;
  select * into v_neg from public.negociacoes where unidade_id = p_unidade and ativa for update;

  -- ---------- volta para "Pasta aprovada": libera esta unidade ----------
  if p_etapa = 'aprovada' then
    if v_neg.pasta_id is distinct from p_pasta then raise exception 'UNIDADE_DE_OUTRA_PASTA'; end if;
    v_anterior := v_unidade.status;
    update public.negociacoes set ativa = false, encerrada_em = now(), atualizada_em = now(),
           motivo_encerramento = 'Card voltou para "Pasta aprovada" no funil de vendas'
     where id = v_neg.id;
    update public.unidades set status = 'disponivel', versao = versao + 1, atualizado_em = now()
     where id = p_unidade returning * into v_unidade;
    insert into public.historico (unidade_id, numero, status_anterior, status_novo, motivo, usuario_id, usuario_email, detalhes)
    values (v_unidade.id, v_unidade.numero, v_anterior, 'disponivel', 'Card voltou para "Pasta aprovada" no funil de vendas',
            auth.uid(), v_email, jsonb_build_object('pasta', v_codigo));
    insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
    values (p_pasta, 'Unidade liberada', jsonb_build_object('unidade', v_unidade.numero, 'documento', 'Funil de vendas'), v_email);
    select * into v_pasta from public.pastas where id = p_pasta;
    return v_pasta;
  end if;

  -- ---------- demais etapas ----------
  if v_unidade.status in ('bloqueada', 'permutante')
     or (v_unidade.status <> 'disponivel' and v_neg.pasta_id is distinct from p_pasta) then
    raise exception 'UNIDADE_OCUPADA' using hint = v_unidade.numero;
  end if;

  select i.nome into v_imob from public.imobiliarias i where i.id = v_pasta.imobiliaria_id;
  select coalesce(nullif(pf.nome, ''), pf.email) into v_corretor from public.perfis pf where pf.user_id = v_pasta.criado_por_id;

  if v_neg.id is null then
    insert into public.negociacoes (unidade_id, pasta_id, imobiliaria, corretor, cliente, criado_por)
    values (p_unidade, p_pasta, v_imob, coalesce(v_corretor, v_pasta.criado_por), v_pasta.comprador_nome, v_email);
    insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
    values (p_pasta, 'Unidade vinculada', jsonb_build_object('unidade', v_unidade.numero), v_email);
  else
    update public.negociacoes set atualizada_em = now() where id = v_neg.id;
  end if;

  if v_unidade.status <> v_novo then
    v_anterior := v_unidade.status;
    update public.unidades set status = v_novo, versao = versao + 1, atualizado_em = now()
     where id = p_unidade returning * into v_unidade;
    insert into public.historico (unidade_id, numero, status_anterior, status_novo, motivo, usuario_id, usuario_email, detalhes)
    values (v_unidade.id, v_unidade.numero, v_anterior, v_novo, 'Funil de vendas: ' || v_rotulo, auth.uid(), v_email,
            jsonb_build_object('pasta', v_codigo, 'cliente', v_pasta.comprador_nome));
  end if;

  update public.pastas set etapa_atualizada_em = now() where id = p_pasta;
  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (p_pasta, 'Etapa da venda alterada', jsonb_build_object('documento', v_rotulo, 'unidade', v_unidade.numero), v_email);
  select * into v_pasta from public.pastas where id = p_pasta;
  return v_pasta;
end;
$fn$;
revoke all on function public.mover_etapa(uuid, text, uuid) from public, anon;
grant execute on function public.mover_etapa(uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Propostas já em análise ou devolvidas: a unidade passa para "Proposta enviada"
-- (as que não puderem, por estarem em outra etapa ou com outra pasta, ficam como estão)
-- ---------------------------------------------------------------------
do $$
declare p record;
begin
  for p in select id from public.propostas where status in ('enviada', 'devolvida') order by enviada_em nulls last loop
    begin
      perform public.marcar_proposta_enviada(p.id);
    exception when others then null;
    end;
  end loop;
end $$;

