-- 064 — Ajustes de 04/12/2026
--   * Dados cadastrais sempre iguais: o que muda na pasta (comprador, cônjuge, estado civil, regime) vai para os
--     dados conferidos do contrato, e o que a equipe corrige na conferência volta para a pasta. O nome do
--     cliente na reserva (negociação) acompanha a pasta.
--   * Alterar a imobiliária da pasta (equipe), levando junto o corretor, a reserva e as propostas em andamento.

-- ---------------------------------------------------------------------
-- Rótulos usados nos documentos e leitura dos rótulos de volta
-- ---------------------------------------------------------------------
create or replace function public.rotulo_estado_civil(p text) returns text
language sql immutable set search_path = public as $$
  select case p when 'solteiro' then 'Solteiro' when 'casado' then 'Casado' when 'uniao_estavel' then 'União estável'
                when 'divorciado' then 'Divorciado' when 'viuvo' then 'Viúvo' end;
$$;

create or replace function public.estado_civil_do_texto(p text) returns text
language sql immutable set search_path = public as $$
  select case
    when p is null or btrim(p) = '' then null
    when lower(p) like 'solteir%' then 'solteiro'
    when lower(p) like 'casad%' then 'casado'
    when lower(p) like 'uni%' or lower(p) like 'convivente%' then 'uniao_estavel'
    when lower(p) like 'divorc%' or lower(p) like 'separad%' then 'divorciado'
    when lower(p) like 'vi_v%' then 'viuvo'
  end;
$$;

create or replace function public.rotulo_regime(p text) returns text
language sql immutable set search_path = public as $$
  select case p when 'comunhao_parcial' then 'Comunhão Parcial de Bens' when 'comunhao_universal' then 'Comunhão Universal de Bens'
                when 'separacao_total' then 'Separação Total de Bens' when 'separacao_obrigatoria' then 'Separação Obrigatória de Bens'
                when 'participacao_aquestos' then 'Participação Final nos Aquestos' end;
$$;

create or replace function public.regime_do_texto(p text) returns text
language sql immutable set search_path = public as $$
  select case
    when p is null or btrim(p) = '' then null
    when lower(p) like '%parcial%' then 'comunhao_parcial'
    when lower(p) like '%universal%' then 'comunhao_universal'
    when lower(p) like '%obrigat%' or lower(p) like '%legal%' then 'separacao_obrigatoria'
    when lower(p) like '%separa%' or lower(p) like '%convencional%' then 'separacao_total'
    when lower(p) like '%aquest%' then 'participacao_aquestos'
  end;
$$;
revoke all on function public.rotulo_estado_civil(text), public.estado_civil_do_texto(text), public.rotulo_regime(text), public.regime_do_texto(text) from public, anon;

-- ---------------------------------------------------------------------
-- Pasta → dados conferidos (e nome na reserva)
-- ---------------------------------------------------------------------
/** Copia para um bloco dos dados (comprador ou cônjuge) os campos da pasta que mudaram. Mantém o resto (RG, endereço…). */
create or replace function public.mesclar_pessoa(p_atual jsonb, p_nome text, p_cpf text, p_nasc date, p_prof text, p_tel text, p_email text,
                                               p_ec text, p_regime text) returns jsonb
language plpgsql immutable set search_path = public as $$
declare v jsonb := coalesce(p_atual, '{}'::jsonb);
begin
  -- o nome só é trocado se for outra pessoa (a conferência pode ter acentos e maiúsculas melhores)
  if p_nome is not null and lower(btrim(p_nome)) is distinct from lower(btrim(v ->> 'nome')) then v := v || jsonb_build_object('nome', btrim(p_nome)); end if;
  if p_cpf is not null and regexp_replace(p_cpf, '\D', '', 'g') is distinct from regexp_replace(coalesce(v ->> 'cpf', ''), '\D', '', 'g') then v := v || jsonb_build_object('cpf', regexp_replace(p_cpf, '\D', '', 'g')); end if;
  if p_nasc is not null and p_nasc::text is distinct from (v ->> 'nascimento') then v := v || jsonb_build_object('nascimento', p_nasc::text); end if;
  if nullif(btrim(p_prof), '') is not null and lower(btrim(p_prof)) is distinct from lower(btrim(v ->> 'profissao')) then v := v || jsonb_build_object('profissao', btrim(p_prof)); end if;
  if p_tel is not null and regexp_replace(p_tel, '\D', '', 'g') is distinct from regexp_replace(coalesce(v ->> 'telefone', ''), '\D', '', 'g') then v := v || jsonb_build_object('telefone', regexp_replace(p_tel, '\D', '', 'g')); end if;
  if nullif(btrim(p_email), '') is not null and lower(btrim(p_email)) is distinct from lower(btrim(v ->> 'email')) then v := v || jsonb_build_object('email', lower(btrim(p_email))); end if;
  -- estado civil e regime: só troca se o texto conferido significar outra coisa ("Casada" continua "Casada")
  if p_ec is not null and public.estado_civil_do_texto(v ->> 'estado_civil') is distinct from p_ec then v := v || jsonb_build_object('estado_civil', public.rotulo_estado_civil(p_ec)); end if;
  if p_ec in ('casado', 'uniao_estavel') then
    if p_regime is not null and public.regime_do_texto(v ->> 'regime_bens') is distinct from p_regime then v := v || jsonb_build_object('regime_bens', public.rotulo_regime(p_regime)); end if;
  elsif nullif(v ->> 'regime_bens', '') is not null then v := v || jsonb_build_object('regime_bens', '');
  end if;
  return v;
end;
$$;
revoke all on function public.mesclar_pessoa(jsonb, text, text, date, text, text, text, text, text) from public, anon;

create or replace function public.pastas_sincroniza_dados() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  d  jsonb;
  d0 jsonb;
begin
  if current_setting('sincroniza.dados', true) = 'sim' then return new; end if;
  -- nome do cliente na reserva
  if new.comprador_nome is distinct from old.comprador_nome then
    update public.negociacoes set cliente = new.comprador_nome, atualizada_em = now() where pasta_id = new.id and ativa;
  end if;
  select dados into d0 from public.dados_contrato where pasta_id = new.id for update;
  if not found then return new; end if;
  d := d0;
  d := jsonb_set(d, '{comprador}', public.mesclar_pessoa(d -> 'comprador', new.comprador_nome, new.comprador_cpf, new.comprador_nascimento,
         new.comprador_profissao, new.comprador_telefone, new.comprador_email, new.estado_civil::text, new.regime_bens));
  if nullif(btrim(new.conjuge_nome), '') is not null then
    d := jsonb_set(d, '{conjuge}', public.mesclar_pessoa(d -> 'conjuge', new.conjuge_nome, new.conjuge_cpf, new.conjuge_nascimento,
           new.conjuge_profissao, new.conjuge_telefone, new.conjuge_email, new.estado_civil::text, new.regime_bens));
  end if;
  if d is distinct from d0 then
    perform set_config('sincroniza.dados', 'sim', true);
    update public.dados_contrato set dados = d, atualizado_em = now(), atualizado_por = coalesce(public.meu_email(), 'pasta') where pasta_id = new.id;
    perform set_config('sincroniza.dados', '', true);
    insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
    values (new.id, 'Dados do contrato atualizados pela pasta', jsonb_build_object('documento', 'Cadastro do comprador'), public.meu_email());
  end if;
  return new;
end;
$$;
revoke all on function public.pastas_sincroniza_dados() from public, anon, authenticated;
drop trigger if exists pastas_sincroniza_dados on public.pastas;
create trigger pastas_sincroniza_dados after update of comprador_nome, comprador_cpf, comprador_nascimento, comprador_profissao,
  comprador_telefone, comprador_email, conjuge_nome, conjuge_cpf, conjuge_nascimento, conjuge_profissao, conjuge_telefone,
  conjuge_email, estado_civil, regime_bens on public.pastas
  for each row execute function public.pastas_sincroniza_dados();

-- ---------------------------------------------------------------------
-- Dados conferidos → pasta
-- ---------------------------------------------------------------------
create or replace function public.dados_sincroniza_pasta() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c   jsonb := new.dados -> 'comprador';
  j   jsonb := new.dados -> 'conjuge';
  ec  text;
  rg  text;
  p   public.pastas;
  nasc date;
begin
  if current_setting('sincroniza.dados', true) = 'sim' then return new; end if;
  if tg_op = 'UPDATE' and new.dados is not distinct from old.dados then return new; end if;
  select * into p from public.pastas where id = new.pasta_id;
  if not found then return new; end if;
  ec := coalesce(public.estado_civil_do_texto(c ->> 'estado_civil'), p.estado_civil::text);
  rg := case when ec in ('casado', 'uniao_estavel') then coalesce(public.regime_do_texto(c ->> 'regime_bens'), p.regime_bens) end;
  perform set_config('sincroniza.dados', 'sim', true);
  update public.pastas set
    comprador_nome       = coalesce(nullif(btrim(c ->> 'nome'), ''), comprador_nome),
    comprador_cpf        = coalesce(nullif(regexp_replace(coalesce(c ->> 'cpf', ''), '\D', '', 'g'), ''), comprador_cpf),
    comprador_nascimento = case when (c ->> 'nascimento') ~ '^\d{4}-\d{2}-\d{2}$' then (c ->> 'nascimento')::date else comprador_nascimento end,
    comprador_profissao  = coalesce(nullif(btrim(c ->> 'profissao'), ''), comprador_profissao),
    comprador_telefone   = coalesce(nullif(regexp_replace(coalesce(c ->> 'telefone', ''), '\D', '', 'g'), ''), comprador_telefone),
    comprador_email      = coalesce(nullif(lower(btrim(c ->> 'email')), ''), comprador_email),
    estado_civil         = ec::public.estado_civil,
    regime_bens          = rg,
    conjuge_nome         = case when j is null then conjuge_nome else coalesce(nullif(btrim(j ->> 'nome'), ''), conjuge_nome) end,
    conjuge_cpf          = case when j is null then conjuge_cpf else coalesce(nullif(regexp_replace(coalesce(j ->> 'cpf', ''), '\D', '', 'g'), ''), conjuge_cpf) end,
    conjuge_nascimento   = case when (j ->> 'nascimento') ~ '^\d{4}-\d{2}-\d{2}$' then (j ->> 'nascimento')::date else conjuge_nascimento end,
    conjuge_profissao    = case when j is null then conjuge_profissao else coalesce(nullif(btrim(j ->> 'profissao'), ''), conjuge_profissao) end,
    conjuge_telefone     = case when j is null then conjuge_telefone else coalesce(nullif(regexp_replace(coalesce(j ->> 'telefone', ''), '\D', '', 'g'), ''), conjuge_telefone) end,
    conjuge_email        = case when j is null then conjuge_email else coalesce(nullif(lower(btrim(j ->> 'email')), ''), conjuge_email) end
  where id = new.pasta_id;
  -- nome do cliente na reserva acompanha
  update public.negociacoes n set cliente = x.comprador_nome, atualizada_em = now()
    from public.pastas x where x.id = new.pasta_id and n.pasta_id = x.id and n.ativa and n.cliente is distinct from x.comprador_nome;
  perform set_config('sincroniza.dados', '', true);
  return new;
end;
$$;
revoke all on function public.dados_sincroniza_pasta() from public, anon, authenticated;
drop trigger if exists dados_sincroniza_pasta on public.dados_contrato;
create trigger dados_sincroniza_pasta after insert or update of dados on public.dados_contrato
  for each row execute function public.dados_sincroniza_pasta();

-- ---------------------------------------------------------------------
-- Alterar a imobiliária da pasta (equipe)
-- ---------------------------------------------------------------------
create or replace function public.alterar_imobiliaria_pasta(p_pasta uuid, p_imobiliaria uuid, p_corretor uuid default null, p_motivo text default null)
returns public.pastas
language plpgsql security definer set search_path = public as $$
declare
  v public.pastas;
  v_antes text; v_depois text; v_corretor text;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select * into v from public.pastas where id = p_pasta for update;
  if not found then raise exception 'PASTA_NAO_ENCONTRADA'; end if;
  if v.status in ('devolucao_pix', 'cancelada') then raise exception 'JA_DESISTIU'; end if;
  if not exists (select 1 from public.imobiliarias where id = p_imobiliaria) then raise exception 'IMOBILIARIA_INVALIDA'; end if;
  if v.imobiliaria_id = p_imobiliaria then raise exception 'MESMA_IMOBILIARIA'; end if;
  if p_corretor is not null and not exists (
    select 1 from public.perfis where user_id = p_corretor and papel = 'corretor' and imobiliaria_id = p_imobiliaria
  ) then raise exception 'CORRETOR_INVALIDO'; end if;
  -- com envelope em assinatura ou assinado, a intermediação já tem a imobiliária: cancele antes
  if exists (select 1 from public.envelopes e join public.propostas pr on pr.id = e.proposta_id
              where pr.pasta_id = p_pasta and e.status in ('enviado', 'assinado')) then
    raise exception 'ENVELOPE_ATIVO' using hint = 'Há contrato em assinatura ou assinado para esta pasta: cancele o envelope antes de trocar a imobiliária.';
  end if;

  select nome into v_antes from public.imobiliarias where id = v.imobiliaria_id;
  select nome into v_depois from public.imobiliarias where id = p_imobiliaria;
  select coalesce(nullif(nome, ''), email) into v_corretor from public.perfis where user_id = p_corretor;

  update public.pastas set imobiliaria_id = p_imobiliaria, criado_por_id = p_corretor where id = p_pasta returning * into v;
  update public.negociacoes set imobiliaria = v_depois, corretor = v_corretor, atualizada_em = now() where pasta_id = p_pasta and ativa;
  -- propostas em andamento passam para a nova imobiliária (comissão e intermediação)
  perform set_config('propostas.funcao', 'sim', true);
  update public.propostas set imobiliaria_id = p_imobiliaria
   where pasta_id = p_pasta and status in ('rascunho', 'enviada', 'devolvida', 'aprovada');
  perform set_config('propostas.funcao', '', true);
  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (p_pasta, 'Imobiliária alterada',
          jsonb_strip_nulls(jsonb_build_object('documento', coalesce(v_antes, 'sem imobiliária') || ' → ' || v_depois,
                                               'corretor', coalesce(v_corretor, 'sem corretor'), 'motivo', nullif(btrim(p_motivo), ''))),
          public.meu_email());
  return v;
end;
$$;
revoke all on function public.alterar_imobiliaria_pasta(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.alterar_imobiliaria_pasta(uuid, uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Acerto inicial: a pasta (cadastro) prevalece sobre os dados conferidos que já divergem
-- (mesmo critério do gatilho: só troca o que tem outro significado; RG, endereço etc. ficam)
-- ---------------------------------------------------------------------
update public.pastas set comprador_nome = comprador_nome where id in (select pasta_id from public.dados_contrato);
