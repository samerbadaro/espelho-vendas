-- Complemento da atualização de 01/12 no banco de TESTES (espelho-v2).
-- A primeira tentativa gravou 049 a 060 e parou no 117; o 061 (novos status) já foi aplicado.
-- Este arquivo traz só o que faltou: 062 (fluxo de status da proposta) e 117 (ajustes da v2).
-- Rodar uma vez no SQL Editor do projeto espelho-v2 (NUNCA no projeto do Duo Haus).

-- >>>>> 062_fluxo_status_proposta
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


-- >>>>> 117_propostas_duohaus_multi
-- =====================================================================
-- 117 — Mudanças do Duo Haus de 049 a 062 dentro da v2
--  * pv_proposta: volta a ser só a da v2 (tabela com versões e data da
--    proposta), agora com a comissão da coordenação de vendas (052).
--  * enviar_proposta: versão da v2 (tabela vigente, mesmo empreendimento)
--    + proposta conjunta (055) + status "Proposta enviada" no espelho (062).
--  * enviar_grupo: as mesmas regras da v2 para cada proposta do grupo.
--  * contrapropor e contrapropor_grupo: parâmetros comerciais e tabela do
--    empreendimento da proposta.
--  * recalcular_pasta: 2º representante da PJ (049) com o Pix do empreendimento.
--  * paineis e vitrine: "Confecção de contrato" conta como venda (061).
-- =====================================================================
begin;

-- a versão antiga (3 parâmetros) volta com a 052 em bancos já instalados; a v2 usa só a de 5
drop function if exists public.pv_proposta(uuid, jsonb, numeric);

do $$
declare d text;
begin
  -- comissão = imobiliária (da proposta ou do parâmetro) + coordenação de vendas
  select pg_get_functiondef('public.pv_proposta(uuid, jsonb, numeric, uuid, date)'::regprocedure) into d;
  if position('coordenacao_pct' in d) = 0 then
    d := replace(d, 'v_com := round(v_total * coalesce(p_comissao, c.comissao_pct), 2);',
                    'v_com := round(v_total * (coalesce(p_comissao, c.comissao_pct) + coalesce(c.coordenacao_pct, 0)), 2);');
    if position('coordenacao_pct' in d) = 0 then raise exception 'pv_proposta: trecho da comissão não encontrado'; end if;
    execute d;
  end if;

  -- contraproposta: parâmetros e tabela do empreendimento da proposta
  select pg_get_functiondef('public.contrapropor(uuid, jsonb, text)'::regprocedure) into d;
  d := replace(d, 'select * into c from public.comercial where id = 1;', 'c := public.comercial_de(v.empreendimento_id);');
  d := replace(d, 'coalesce((p_dados ->> ''comissao_pct'')::numeric, v.comissao_pct));',
                  'coalesce((p_dados ->> ''comissao_pct'')::numeric, v.comissao_pct), v.tabela_id, v.data_proposta);');
  execute d;

  select pg_get_functiondef('public.contrapropor_grupo(uuid, jsonb, text)'::regprocedure) into d;
  d := replace(d, 'select * into c from public.comercial where id = 1;',
                  'c := public.comercial_de((select empreendimento_id from public.propostas where grupo_id = p_grupo limit 1));');
  d := replace(d, 'coalesce((item -> ''dados'' ->> ''comissao_pct'')::numeric, v.comissao_pct));',
                  'coalesce((item -> ''dados'' ->> ''comissao_pct'')::numeric, v.comissao_pct), v.tabela_id, v.data_proposta);');
  execute d;
end $$;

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
  if (select empreendimento_id from public.pastas where id = v.pasta_id) is distinct from v.empreendimento_id then
    raise exception 'PASTA_DE_OUTRO_EMPREENDIMENTO' using hint = 'A pasta pertence a outro empreendimento.';
  end if;
  if jsonb_array_length(v.series) = 0 then raise exception 'SERIES_INVALIDAS'; end if;
  if exists (select 1 from jsonb_array_elements(v.series) s where s ->> 'periodicidade' = 'Permuta')
     and length(trim(coalesce(v.observacoes, ''))) < 5 then
    raise exception 'PERMUTA_SEM_OBSERVACAO' using hint = 'Descreva a permuta nas observações da proposta.';
  end if;
  if v.tabela_id is distinct from public.tabela_vigente(v.empreendimento_id) then
    raise exception 'TABELA_ENCERRADA' using hint = 'A tabela desta proposta não está mais vigente. Atualize para a tabela vigente.';
  end if;

  c := public.comercial_de(v.empreendimento_id);
  r := public.pv_proposta(v.unidade_id, v.series, v.comissao_pct, v.tabela_id, v.data_proposta);
  v_alcada := case
    when c.alcada_automatica and (r ->> 'pv_pct')::numeric >= c.alcada_auto_pv and (r ->> 'comissao_coberta')::boolean then 'automatica'
    when (r ->> 'pv_pct')::numeric >= c.alcada_vendas_pv then 'vendas'
    else 'admin' end;

  -- unidade para "Proposta enviada" (e trava para outra pasta) antes de mexer na proposta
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

create or replace function public.enviar_grupo(p_grupo uuid) returns setof public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v   public.propostas;
  c   public.comercial;
  r   jsonb;
  v_emp uuid;
  v_vt numeric := 0; v_vp numeric := 0; v_sinal numeric := 0; v_com numeric := 0; v_n int := 0;
  v_pv numeric; v_alcada text;
begin
  for v in select * from public.propostas where grupo_id = p_grupo and status <> 'cancelada' order by codigo for update loop
    if not public.acesso_pasta(v.imobiliaria_id, v.criado_por_id) then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
    if v.status not in ('rascunho', 'devolvida') then raise exception 'PROPOSTA_BLOQUEADA'; end if;
    if v.pasta_id is null then raise exception 'PASTA_OBRIGATORIA' using hint = 'Vincule a pasta do comprador antes de enviar.'; end if;
    if v_emp is null then v_emp := v.empreendimento_id;
    elsif v.empreendimento_id is distinct from v_emp then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
    if (select empreendimento_id from public.pastas where id = v.pasta_id) is distinct from v.empreendimento_id then
      raise exception 'PASTA_DE_OUTRO_EMPREENDIMENTO' using hint = 'A pasta pertence a outro empreendimento.';
    end if;
    if jsonb_array_length(v.series) = 0 then raise exception 'SERIES_INVALIDAS'; end if;
    if exists (select 1 from jsonb_array_elements(v.series) s where s ->> 'periodicidade' = 'Permuta')
       and length(trim(coalesce(v.observacoes, ''))) < 5 then
      raise exception 'PERMUTA_SEM_OBSERVACAO' using hint = 'Descreva a permuta nas observações da proposta.';
    end if;
    if v.tabela_id is distinct from public.tabela_vigente(v.empreendimento_id) then
      raise exception 'TABELA_ENCERRADA' using hint = 'A tabela desta proposta não está mais vigente. Atualize para a tabela vigente.';
    end if;
    r := public.pv_proposta(v.unidade_id, v.series, v.comissao_pct, v.tabela_id, v.data_proposta);
    v_vt := v_vt + (r ->> 'vpl_tabela')::numeric;
    v_vp := v_vp + (r ->> 'vpl_proposta')::numeric;
    v_sinal := v_sinal + (r ->> 'sinal')::numeric;
    v_com := v_com + (r ->> 'comissao')::numeric;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  c := public.comercial_de(v_emp);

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
    r := public.pv_proposta(v.unidade_id, v.series, v.comissao_pct, v.tabela_id, v.data_proposta);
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

create or replace function public.recalcular_pasta(p_pasta uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_ec        public.estado_civil;
  v_tipo      text;
  v_conjuge   boolean;
  v_rep2      boolean;
  v_submetida boolean;
  v_integrado boolean := public.pix_integrado(p_pasta);
  v_status    text;
  v_faltando  int;
  v_recusado  int;
  v_analise   int;
  v_enviado   int;
begin
  select estado_civil, tipo_pessoa, public.conjuge_no_contrato(estado_civil, regime_bens, conjuge_participa, tipo_pessoa),
         representante2 is not null, codigo_aprovacao is not null
    into v_ec, v_tipo, v_conjuge, v_rep2, v_submetida from public.pastas where id = p_pasta;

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

  update public.pastas set status = v_status where id = p_pasta and status is distinct from v_status;
  return v_status;
end;
$$;
revoke all on function public.recalcular_pasta(uuid) from public, anon, authenticated;

-- Novos status (061): "Confecção de contrato" conta como venda nos painéis e na vitrine,
-- como "Proposta aprovada" e "Contrato em assinatura". A comparação é feita como texto:
-- o valor novo do enum ainda não está gravado quando tudo roda de uma vez no SQL Editor.
do $$
declare f text; d text;
begin
  foreach f in array array['public.paineis(boolean)', 'public.vitrine()'] loop
    select pg_get_functiondef(f::regprocedure) into d;
    if position('''confeccao''' in d) = 0 then
      d := regexp_replace(d, '([a-z_.]+) in \(([^)]*)''proposta'', ''contrato'', ''vendida''\)',
                             '\1::text in (\2''proposta'', ''confeccao'', ''contrato'', ''vendida'')', 'g');
      d := regexp_replace(d, '([a-z_.]+) in \(''contrato'', ''vendida''\)', '\1::text in (''confeccao'', ''contrato'', ''vendida'')', 'g');
      execute d;
    end if;
  end loop;
end $$;

commit;

-- >>>>> conferência (todas as colunas devem vir true)
select
  (select count(*) = 1 from pg_proc where proname = 'pv_proposta') as pv_proposta_ok,
  position('marcar_proposta_enviada' in pg_get_functiondef('public.enviar_proposta(uuid)'::regprocedure)) > 0
    and position('TABELA_ENCERRADA' in pg_get_functiondef('public.enviar_proposta(uuid)'::regprocedure)) > 0 as envio_ok,
  position('representante2' in pg_get_functiondef('public.recalcular_pasta(uuid)'::regprocedure)) > 0 as pasta_ok,
  exists (select 1 from information_schema.columns where table_name = 'propostas' and column_name = 'grupo_id') as conjunta_ok,
  exists (select 1 from information_schema.tables where table_name = 'pagamento_contrato') as contrato_ok,
  position('confeccao' in pg_get_functiondef('public.paineis(boolean)'::regprocedure)) > 0 as paineis_ok;
