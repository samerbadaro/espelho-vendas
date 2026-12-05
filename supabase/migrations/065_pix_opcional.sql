-- 065 — Pix do sinal opcional para submeter a pasta (04/12/2026)
--   config.pix_obrigatorio (Pix do sinal): quando desligado, o comprovante do Pix (ou o Pix gerado, no modo integrado)
--   deixa de contar como pendência; continua podendo ser anexado ou gerado. Liga e desliga em Pix do sinal.

alter table public.config add column if not exists pix_obrigatorio boolean not null default true;
grant update (pix_obrigatorio) on public.config to authenticated;   -- política config_edicao: só o administrador
update public.config set pix_obrigatorio = false where id = 1;      -- pedido de 04/12/2026: o Pix não é mais obrigatório

create or replace function public.pix_exigido() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select pix_obrigatorio from public.config where id = 1), true);
$$;
revoke all on function public.pix_exigido() from public, anon, authenticated;

create or replace function public.recalcular_pasta(p_pasta uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_ec        public.estado_civil;
  v_tipo      text;
  v_conjuge   boolean;
  v_rep2      boolean;
  v_submetida boolean;
  v_integrado boolean := coalesce((select pix_modo = 'integrado' from public.config where id = 1), false);
  v_exige_pix boolean := public.pix_exigido();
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
     and not ((v_integrado or not v_exige_pix) and t.eh_pix)
     and case when v_tipo = 'pj' then t.aplica_a in ('pj', 'ambos') and t.obrigatorio_pj and (t.pessoa <> 'representante2' or v_rep2)
              else t.aplica_a in ('pf', 'ambos') and v_ec = any (t.obrigatorio_para) and (t.pessoa <> 'conjuge' or v_conjuge) end
     and not exists (select 1 from public.documentos d where d.pasta_id = p_pasta and d.tipo_id = t.id and d.atual);
  if v_integrado and v_exige_pix and not public.pix_pago(p_pasta) then v_faltando := v_faltando + 1; end if;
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

create or replace function public.submeter_pasta(p_pasta uuid) returns public.pastas
language plpgsql security definer set search_path = public as $$
declare v_pasta public.pastas;
begin
  select * into v_pasta from public.pastas where id = p_pasta for update;
  if not found or not public.acesso_pasta(v_pasta.imobiliaria_id, v_pasta.criado_por_id) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if v_pasta.codigo_aprovacao is not null then raise exception 'JA_SUBMETIDA'; end if;
  if length(trim(coalesce(v_pasta.comprador_telefone, ''))) < 10
     or length(trim(coalesce(v_pasta.comprador_email, ''))) <= 3
     or length(trim(coalesce(v_pasta.comprador_profissao, ''))) <= 1 then
    raise exception 'DADOS_INCOMPLETOS';
  end if;
  if v_pasta.tipo_pessoa = 'pf' and v_pasta.estado_civil in ('casado', 'uniao_estavel') and v_pasta.regime_bens is null then
    raise exception 'REGIME_NAO_INFORMADO';
  end if;
  if public.conjuge_no_contrato(v_pasta.estado_civil, v_pasta.regime_bens, v_pasta.conjuge_participa, v_pasta.tipo_pessoa)
     and (length(trim(coalesce(v_pasta.conjuge_nome, ''))) <= 1
          or v_pasta.conjuge_cpf is null
          or length(trim(coalesce(v_pasta.conjuge_profissao, ''))) <= 1) then
    raise exception 'DADOS_CONJUGE_INCOMPLETOS';
  end if;
  if public.pix_exigido() and coalesce((select pix_modo = 'integrado' from public.config where id = 1), false) and not public.pix_pago(p_pasta) then
    raise exception 'PIX_PENDENTE';
  end if;
  if public.recalcular_pasta(p_pasta) <> 'pronta' then raise exception 'DOCUMENTOS_FALTANDO'; end if;

  update public.pastas
     set codigo_aprovacao = public.formatar_codigo('PA', nextval('public.pastas_aprovacao_seq')),
         submetida_em = now(), submetida_por = public.meu_email()
   where id = p_pasta
  returning * into v_pasta;

  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (p_pasta, 'Pasta submetida ao incorporador', jsonb_build_object('codigo', v_pasta.codigo_aprovacao), public.meu_email());

  perform public.recalcular_pasta(p_pasta);
  select * into v_pasta from public.pastas where id = p_pasta;
  return v_pasta;
end;
$$;

-- pastas que só esperavam o Pix passam a "pronta" (ou seguem o status dos documentos)
do $$
declare p record;
begin
  for p in select id from public.pastas where status not in ('devolucao_pix', 'cancelada') loop
    perform public.recalcular_pasta(p.id);
  end loop;
end $$;
