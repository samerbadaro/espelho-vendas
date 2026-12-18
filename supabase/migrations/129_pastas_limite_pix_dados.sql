-- =====================================================================
-- 129 — Pastas (vindo do Duo Haus: 063, 064 e 065), por empreendimento
--  * Limite de unidades por pasta (Empreendimento › Módulos) e aprovação
--    da pasta sem o Pix pelo administrador, com motivo (063).
--  * Dados do comprador sincronizados entre a pasta e a conferência do
--    contrato; troca da imobiliária da pasta (064).
--  * Pix do sinal opcional por empreendimento (065). No Duo Haus fica
--    desligado (pedido de 04/12/2026); nos outros, continua obrigatório.
-- Na v2, a configuração é a do empreendimento da pasta (não a linha 1).
-- =====================================================================

-- ------------------------------------------------------------- 063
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
  v_lim int := (select c.limite_unidades_pasta from public.config c join public.unidades u on u.empreendimento_id = c.empreendimento_id
                 where u.id = new.unidade_id);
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
         codigo_aprovacao = coalesce(codigo_aprovacao, public.proximo_codigo(v.empreendimento_id, 'PA')),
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

-- ------------------------------------------------------------- 064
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

-- ------------------------------------------------------------- 065
-- 065 — Pix do sinal opcional para submeter a pasta (04/12/2026)
--   config.pix_obrigatorio (Pix do sinal): quando desligado, o comprovante do Pix (ou o Pix gerado, no modo integrado)
--   deixa de contar como pendência; continua podendo ser anexado ou gerado. Liga e desliga em Pix do sinal.

alter table public.config add column if not exists pix_obrigatorio boolean not null default true;
grant update (pix_obrigatorio) on public.config to authenticated;   -- política config_edicao: só o administrador
-- pedido de 04/12/2026 (Duo Haus): o Pix não é mais obrigatório. Os outros empreendimentos continuam exigindo.
update public.config set pix_obrigatorio = false
 where empreendimento_id in (select id from public.empreendimentos where slug = 'duohaus');

create or replace function public.pix_exigido(p_pasta uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select c.pix_obrigatorio from public.config c join public.pastas p on p.empreendimento_id = c.empreendimento_id
                    where p.id = p_pasta), true);
$$;
revoke all on function public.pix_exigido(uuid) from public, anon, authenticated;

create or replace function public.recalcular_pasta(p_pasta uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_ec        public.estado_civil;
  v_tipo      text;
  v_conjuge   boolean;
  v_rep2      boolean;
  v_submetida boolean;
  v_integrado boolean := public.pix_integrado(p_pasta);
  v_exige_pix boolean := public.pix_exigido(p_pasta);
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
  if public.pix_exigido(p_pasta) and public.pix_integrado(p_pasta) and not public.pix_pago(p_pasta) then
    raise exception 'PIX_PENDENTE';
  end if;
  if public.recalcular_pasta(p_pasta) <> 'pronta' then raise exception 'DOCUMENTOS_FALTANDO'; end if;

  update public.pastas
     set codigo_aprovacao = public.proximo_codigo(v_pasta.empreendimento_id, 'PA'),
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
