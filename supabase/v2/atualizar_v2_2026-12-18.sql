-- Atualização do banco de TESTES (espelho-v2) — 18/12/2026
-- Rodar uma vez no SQL Editor do projeto espelho-v2 (NUNCA no projeto do Duo Haus).
-- 129–133: melhorias do Duo Haus (homologação até 17/12) adaptadas para vários empreendimentos.
-- Tudo numa transação: se der erro, nada fica pela metade. No fim, a conferência deve vir com tudo true.
begin;

-- >>>>> 129_pastas_limite_pix_dados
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

-- >>>>> 130_propostas_simular_atribuir
-- =====================================================================
-- 130 — Propostas (vindo do Duo Haus: 067, 069, 070, 071, 072, 074 e 076)
--  * Corretor/imobiliária só simulam, por empreendimento (067); podem
--    simular também a unidade reservada para uma pasta deles (070).
--  * Módulo "Tabela de vendas para imobiliárias e corretores" (069).
--  * Proposta visível pela pasta vinculada (071).
--  * Equipe atribui a proposta a imobiliária/corretor; administrador
--    reabre a proposta aprovada, também a conjunta (072, 074).
--  * Financiamento direto só pelo administrador (076).
-- =====================================================================

-- ------------------------------------------------------------- 067
-- 067 — Proposta como simulador para corretores e imobiliárias (04/12/2026)
--   Com comercial.corretor_envia_proposta = false (padrão), corretor e imobiliária só simulam e salvam rascunho:
--   não enviam para análise, não vinculam pasta e só abrem proposta em unidade disponível.
--   O administrador (ou a Sec. Vendas) abre o rascunho, ajusta o fluxo, vincula a pasta e envia.
--   Liga e desliga em Propostas › Parâmetros da proposta.

-- v2: por empreendimento. Novos empreendimentos: o corretor envia (como antes); no Duo Haus, só simula (igual à produção).
alter table public.comercial add column if not exists corretor_envia_proposta boolean not null default true;
update public.comercial set corretor_envia_proposta = false
 where empreendimento_id in (select id from public.empreendimentos where slug = 'duohaus');

create or replace function public.corretor_envia_proposta(p_emp uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select corretor_envia_proposta from public.comercial where empreendimento_id = p_emp), true);
$$;
revoke all on function public.corretor_envia_proposta(uuid) from public, anon, authenticated;





-- ------------------------------------------------------------- 069
-- 069 — Tabela de vendas para imobiliárias e corretores (06/12/2026)
--   Liga e desliga em Empreendimento › Módulos. Começa desligado: só a equipe vê o menu “Tabela de vendas”.

alter table public.config add column if not exists modulo_tabela_parceiros boolean not null default false;
comment on column public.config.modulo_tabela_parceiros is 'Menu Tabela de vendas visível para imobiliárias e corretores';
grant update (modulo_tabela_parceiros) on public.config to authenticated;   -- política de config: só o administrador

-- ------------------------------------------------------------- 070
-- 070 — Corretor e imobiliária simulam também a unidade reservada para a pasta deles (07/12/2026)
--   No modo simulador (067) a proposta só aceitava unidade disponível. Agora aceita também a unidade reservada cuja
--   negociação ativa está ligada a uma pasta que o usuário enxerga (a do corretor que criou ou a da imobiliária).

create or replace function public.minhas_unidades_reservadas() returns setof uuid
language sql stable security definer set search_path = public as $$
  select n.unidade_id
    from public.negociacoes n
    join public.unidades u on u.id = n.unidade_id
    join public.pastas p on p.id = n.pasta_id
   where n.ativa and u.status = 'reservada' and public.acesso_pasta(p.imobiliaria_id, p.criado_por_id);
$$;
revoke all on function public.minhas_unidades_reservadas() from public, anon;
grant execute on function public.minhas_unidades_reservadas() to authenticated;   -- devolve só as reservas que o próprio usuário enxerga

create or replace function public.propostas_so_simulacao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.eh_equipe() or public.corretor_envia_proposta(new.empreendimento_id) then return new; end if;
  if new.status = 'enviada' and (tg_op = 'INSERT' or old.status is distinct from 'enviada') then
    raise exception 'SO_SIMULACAO' using hint = 'Corretores e imobiliárias só simulam e salvam o rascunho; a equipe de vendas dá sequência.';
  end if;
  if new.pasta_id is not null and (tg_op = 'INSERT' or old.pasta_id is distinct from new.pasta_id) then
    raise exception 'SO_SIMULACAO_PASTA' using hint = 'A pasta é vinculada pela equipe de vendas.';
  end if;
  if (tg_op = 'INSERT' or old.unidade_id is distinct from new.unidade_id)
     and coalesce((select status::text from public.unidades where id = new.unidade_id), '') <> 'disponivel'
     and new.unidade_id not in (select public.minhas_unidades_reservadas()) then
    raise exception 'UNIDADE_NAO_DISPONIVEL' using hint = 'A simulação é feita em unidades disponíveis ou reservadas para uma pasta sua.';
  end if;
  return new;
end;
$$;
revoke all on function public.propostas_so_simulacao() from public, anon, authenticated;

drop trigger if exists propostas_so_simulacao on public.propostas;
create trigger propostas_so_simulacao before insert or update on public.propostas
  for each row execute function public.propostas_so_simulacao();

-- ------------------------------------------------------------- 071
-- 071 — Proposta visível para quem enxerga a pasta vinculada (08/12/2026)
--   Quando a equipe cria a proposta e vincula a pasta de um corretor, o corretor (e a imobiliária) passam a vê-la.
--   Antes, a leitura olhava só a imobiliária e o autor da própria proposta.

drop policy if exists propostas_leitura on public.propostas;
create policy propostas_leitura on public.propostas for select
  using (public.acesso_pasta(imobiliaria_id, criado_por_id)
         or (pasta_id is not null and exists (select 1 from public.pastas pa where pa.id = pasta_id
                                               and public.acesso_pasta(pa.imobiliaria_id, pa.criado_por_id))));

drop policy if exists historico_propostas_leitura on public.historico_propostas;
create policy historico_propostas_leitura on public.historico_propostas for select
  using (exists (select 1 from public.propostas p where p.id = proposta_id));   -- vale a leitura da própria proposta (acima)

-- ------------------------------------------------------------- 072
-- 072 — Propostas: atribuir a uma imobiliária/corretor e reabrir proposta aprovada (09/12/2026)
--   * atribuir_proposta (equipe): a simulação feita no perfil da equipe passa a ser de uma imobiliária
--     (e, se escolhido, de um corretor dela), que a vê na lista. Com pasta vinculada, a imobiliária é a da pasta.
--   * reabrir_proposta (só administrador): a proposta aprovada volta para "Devolvida" para o fluxo ser alterado;
--     a unidade volta para "Proposta enviada", as minutas emitidas são canceladas e a conferência do pagamento
--     é desfeita. Não reabre se houver envelope montado, em assinatura ou assinado.
--     Depois de alterada, a proposta é enviada de novo e passa pela alçada (aprova sozinha se couber).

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

-- ------------------------------------------------------------- 074
-- 074 — Reabrir proposta aprovada também quando é conjunta (09/12/2026)
--   Na proposta conjunta, "Alterar proposta aprovada" reabre todas as unidades do grupo juntas:
--   todas voltam para "Devolvida", as unidades voltam para "Proposta enviada", as minutas emitidas
--   são canceladas e a conferência do pagamento é desfeita. Depois, "Enviar para análise" envia o grupo.
--   Continua bloqueado se qualquer unidade do grupo tiver contrato enviado ou envelope montado.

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

-- ------------------------------------------------------------- 076
-- 076 — Financiamento direto só pelo administrador (09/12/2026)
--   Financiamento com mais de uma parcela (parcelas mensais depois da entrega, pagas à vendedora) é
--   "financiamento direto". No PV, todas as parcelas do financiamento já contam no mês seguinte à entrega
--   (mês do financiamento da tabela), qualquer que seja o prazo — regra que já vale no cálculo (pv_proposta).
--   Aqui: só o administrador cria ou altera um financiamento direto.

create or replace function public.financiamento_direto_de(p_series jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(e order by e ->> 'vencimento'), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_series, '[]'::jsonb)) e
   where e ->> 'periodicidade' = 'Financiamento' and coalesce((e ->> 'qtd')::numeric, 1) > 1;
$$;
revoke all on function public.financiamento_direto_de(jsonb) from public, anon, authenticated;

create or replace function public.propostas_financiamento_direto() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_novo jsonb := public.financiamento_direto_de(new.series);
begin
  if v_novo = '[]'::jsonb or public.eh_admin() then return new; end if;
  if tg_op = 'UPDATE' and v_novo = public.financiamento_direto_de(old.series) then return new; end if;
  raise exception 'FINANCIAMENTO_DIRETO_SO_ADMIN'
    using hint = 'Financiamento direto (mais de uma parcela de financiamento) só pode ser montado pelo administrador.';
end;
$$;
revoke all on function public.propostas_financiamento_direto() from public, anon, authenticated;
drop trigger if exists propostas_financiamento_direto on public.propostas;
create trigger propostas_financiamento_direto before insert or update of series on public.propostas
  for each row execute function public.propostas_financiamento_direto();

-- ------------------------------------------------------------- v2
-- Empreendimento novo copia a configuração do primeiro. As regras que vieram do Duo Haus
-- (Pix opcional, limite por pasta, corretor só simula, tabela para parceiros) não são copiadas:
-- o novo nasce no padrão (Pix obrigatório, sem limite, corretor envia, tabela só para a equipe).
do $$
declare d text;
begin
  select pg_get_functiondef('public.salvar_empreendimento(uuid, text, text, text, boolean, int)'::regprocedure) into d;
  if d not like '%pix_obrigatorio%' then
    d := replace(d, '''modulo_tv'', false,',
      '''modulo_tv'', false, ''pix_obrigatorio'', true, ''limite_unidades_pasta'', null, ''modulo_tabela_parceiros'', false,');
    d := replace(d, '''vendedora_cnpj'', null,', '''vendedora_cnpj'', null, ''corretor_envia_proposta'', true,');
    if d not like '%pix_obrigatorio%' or d not like '%corretor_envia_proposta%' then
      raise exception 'salvar_empreendimento mudou: ajuste a 130';
    end if;
    execute d;
  end if;
end $$;

-- >>>>> 131_imobiliaria_responsavel_assinaturas
-- =====================================================================
-- 131 — Imobiliária e assinaturas (vindo do Duo Haus: 068, 075 e 078)
--  * Responsável que assina pela imobiliária (068).
--  * Envelope da D4Sign enviado manualmente, com vínculo (075).
--  * Imobiliária acompanha as assinaturas das suas pastas, só leitura (078).
-- =====================================================================

-- ------------------------------------------------------------- 068
-- 068 — Responsável da imobiliária (04/12/2026)
--   imobiliarias.responsavel_id: o login que assina pela imobiliária (carta proposta, intermediação e envelope).
--   Visto e trocado pelo administrador em Imobiliárias e logins › Dados. Começa com o gestor que o sistema já usava
--   (o primeiro login com perfil Imobiliária, pela ordem do e-mail).

alter table public.imobiliarias add column if not exists responsavel_id uuid references public.perfis (user_id) on delete set null;

update public.imobiliarias i set responsavel_id = (
  select p.user_id from public.perfis p where p.imobiliaria_id = i.id and p.papel = 'imobiliaria' order by p.email limit 1)
 where responsavel_id is null;

create or replace function public.definir_responsavel_imobiliaria(p_imobiliaria uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_user is not null and not exists (
    select 1 from public.perfis where user_id = p_user and imobiliaria_id = p_imobiliaria and papel in ('imobiliaria', 'corretor')
  ) then raise exception 'RESPONSAVEL_INVALIDO'; end if;
  update public.imobiliarias set responsavel_id = p_user where id = p_imobiliaria;
  if not found then raise exception 'IMOBILIARIA_INVALIDA'; end if;
end;
$$;
revoke all on function public.definir_responsavel_imobiliaria(uuid, uuid) from public, anon;
grant execute on function public.definir_responsavel_imobiliaria(uuid, uuid) to authenticated;   -- confere eh_admin() por dentro

-- ------------------------------------------------------------- 075
-- 075 — Envio manual pela D4Sign (09/12/2026)
--   A cota da API da D4Sign é de 10 chamadas por hora. No envio manual, o sistema gera o PDF único do envelope
--   (sem chamar a D4Sign), a equipe sobe e envia pelo painel da D4Sign e depois vincula o documento aqui
--   (1 chamada, para cadastrar o aviso automático). O acompanhamento das assinaturas vem pelos avisos.

alter table public.envelopes add column if not exists manual boolean not null default false;
alter table public.envelopes add column if not exists caminho_envio text;
alter table public.envelopes add column if not exists nome_envio text;

-- ------------------------------------------------------------- 078
-- 078 — Assinaturas visíveis para a imobiliária (11/12/2026)
--   A imobiliária (e o corretor) passa a ler os envelopes das pastas que ela já enxerga
--   (mesma regra das pastas: acesso_pasta), para acompanhar quem já assinou e quem falta.
--   Só leitura: enviar, cancelar, reenviar e atualizar com a D4Sign continuam só com a equipe.

drop policy if exists envelopes_parceiros on public.envelopes;
create policy envelopes_parceiros on public.envelopes for select to authenticated
  using (exists (select 1 from public.pastas pa where pa.id = envelopes.pasta_id and public.acesso_pasta(pa.imobiliaria_id, pa.criado_por_id)));

drop policy if exists envelope_assinantes_parceiros on public.envelope_assinantes;
create policy envelope_assinantes_parceiros on public.envelope_assinantes for select to authenticated
  using (exists (select 1 from public.envelopes e join public.pastas pa on pa.id = e.pasta_id
                  where e.id = envelope_assinantes.envelope_id and public.acesso_pasta(pa.imobiliaria_id, pa.criado_por_id)));

-- >>>>> 132_sugestoes
-- =====================================================================
-- 132 — Sugestões de melhoria (vindo do Duo Haus: 073)
--  Valem para o sistema todo (não por empreendimento): um responsável
--  recebe e responde; cada usuário acompanha as suas como chamado.
-- =====================================================================

-- ------------------------------------------------------------- 073
-- 073 — Sugestões de melhoria (09/12/2026)
--   Qualquer usuário envia uma sugestão (Melhoria, Erro ou Dúvida), com print opcional, e acompanha
--   as suas como um ticket (Nova → Em análise → Feita), com a resposta.
--   Só o responsável pelas sugestões (um usuário definido em sugestoes_config) vê todas e responde;
--   os demais administradores veem só as que eles mesmos enviaram.

-- Quem responde as sugestões (sem acesso direto de nenhum perfil)
create table if not exists public.sugestoes_config (
  id int primary key default 1 check (id = 1),
  responsavel_id uuid references auth.users(id) on delete set null
);
alter table public.sugestoes_config enable row level security;
revoke all on public.sugestoes_config from public, anon, authenticated;
insert into public.sugestoes_config (id) values (1) on conflict (id) do nothing;

create or replace function public.eh_responsavel_sugestoes() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from public.sugestoes_config where id = 1 and responsavel_id = auth.uid());
$$;
revoke all on function public.eh_responsavel_sugestoes() from public, anon;
grant execute on function public.eh_responsavel_sugestoes() to authenticated;

create table if not exists public.sugestoes (
  id uuid primary key default gen_random_uuid(),
  numero serial,
  criada_em timestamptz not null default now(),
  autor_id uuid default auth.uid() references auth.users(id) on delete set null,
  autor_nome text,
  autor_papel text,
  imobiliaria_nome text,
  tipo text not null check (tipo in ('melhoria', 'erro', 'duvida')),
  texto text not null check (length(trim(texto)) between 5 and 4000),
  tela text check (length(tela) <= 120),
  print_caminho text,
  status text not null default 'nova' check (status in ('nova', 'em_analise', 'feita')),
  resposta text check (length(resposta) <= 4000),
  respondida_em timestamptz,
  em_analise_em timestamptz,
  feita_em timestamptz,
  autor_viu boolean not null default true
);
create index if not exists sugestoes_autor on public.sugestoes (autor_id, criada_em desc);
create index if not exists sugestoes_status on public.sugestoes (status, criada_em desc);
alter table public.sugestoes enable row level security;

-- Na criação, o autor e os dados dele vêm do login; status e resposta começam vazios
create or replace function public.sugestoes_antes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.autor_id := auth.uid();
  select coalesce(nullif(p.nome, ''), p.email), p.papel, i.nome
    into new.autor_nome, new.autor_papel, new.imobiliaria_nome
    from public.perfis p left join public.imobiliarias i on i.id = p.imobiliaria_id
   where p.user_id = auth.uid();
  new.texto := trim(new.texto);
  new.status := 'nova'; new.resposta := null; new.respondida_em := null;
  new.em_analise_em := null; new.feita_em := null; new.autor_viu := true; new.criada_em := now();
  if new.print_caminho is not null and split_part(new.print_caminho, '/', 1) <> auth.uid()::text then
    new.print_caminho := null;
  end if;
  return new;
end;
$$;
revoke all on function public.sugestoes_antes() from public, anon, authenticated;
drop trigger if exists sugestoes_antes on public.sugestoes;
create trigger sugestoes_antes before insert on public.sugestoes for each row execute function public.sugestoes_antes();

drop policy if exists sugestoes_leitura on public.sugestoes;
create policy sugestoes_leitura on public.sugestoes for select to authenticated
  using (autor_id = auth.uid() or public.eh_responsavel_sugestoes());
drop policy if exists sugestoes_envio on public.sugestoes;
create policy sugestoes_envio on public.sugestoes for insert to authenticated
  with check (auth.uid() is not null);
revoke all on public.sugestoes from public, anon, authenticated;
grant select, insert on public.sugestoes to authenticated;
grant usage on sequence public.sugestoes_numero_seq to authenticated;

-- Responder: só o responsável muda o status e escreve a resposta (o autor passa a ver o aviso)
create or replace function public.responder_sugestao(p_id uuid, p_status text, p_resposta text)
returns public.sugestoes language plpgsql security definer set search_path = public as $$
declare v public.sugestoes;
begin
  if not public.eh_responsavel_sugestoes() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_status not in ('nova', 'em_analise', 'feita') then raise exception 'STATUS_INVALIDO'; end if;
  update public.sugestoes
     set status = p_status,
         resposta = nullif(trim(coalesce(p_resposta, '')), ''),
         respondida_em = case when nullif(trim(coalesce(p_resposta, '')), '') is distinct from resposta then now() else respondida_em end,
         em_analise_em = case when p_status = 'em_analise' and status <> 'em_analise' then now() else em_analise_em end,
         feita_em = case when p_status = 'feita' then coalesce(feita_em, now()) else null end,
         autor_viu = coalesce(autor_id = auth.uid(), true)
   where id = p_id
   returning * into v;
  if not found then raise exception 'SUGESTAO_NAO_ENCONTRADA'; end if;
  return v;
end;
$$;
revoke all on function public.responder_sugestao(uuid, text, text) from public, anon;
grant execute on function public.responder_sugestao(uuid, text, text) to authenticated;

-- O autor abriu "Minhas sugestões": some o aviso de resposta nova
create or replace function public.marcar_sugestoes_vistas() returns void
language sql security definer set search_path = public as $$
  update public.sugestoes set autor_viu = true where autor_id = auth.uid() and not autor_viu;
$$;
revoke all on function public.marcar_sugestoes_vistas() from public, anon;
grant execute on function public.marcar_sugestoes_vistas() to authenticated;

-- Print da sugestão: <autor_id>/<arquivo>; o autor envia e vê o seu; o responsável vê todos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sugestoes', 'sugestoes', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update set public = false;
drop policy if exists sugestoes_print_envio on storage.objects;
create policy sugestoes_print_envio on storage.objects for insert to authenticated
  with check (bucket_id = 'sugestoes' and split_part(name, '/', 1) = auth.uid()::text);
drop policy if exists sugestoes_print_leitura on storage.objects;
create policy sugestoes_print_leitura on storage.objects for select to authenticated
  using (bucket_id = 'sugestoes' and (split_part(name, '/', 1) = auth.uid()::text or public.eh_responsavel_sugestoes()));

-- >>>>> 133_segundo_proponente
-- =====================================================================
-- 133 — 2º proponente (vindo do Duo Haus: 079 e 080)
--  Proposta e contrato com dois compradores PF (50% cada), com a pasta
--  do 2º proponente; leitura com IA liberada para essa pasta.
-- =====================================================================

-- ------------------------------------------------------------- 079
-- 079 — 2º proponente (17/12/2026)
--   Um contrato com dois compradores pessoa física (50% cada): a proposta continua com a pasta principal
--   (pasta_id) e ganha a pasta do 2º proponente (pasta2_id). Cada pasta tem seus documentos, estado civil
--   e cônjuge. Aprovação, espelho, Pix e comissão seguem a proposta, como antes.
--   Regras:
--     * as duas pastas são de pessoa física e da mesma imobiliária;
--     * a proposta só é aprovada com a documentação das duas pastas aprovada;
--     * o contrato só é emitido com os dados das duas pastas conferidos.
--   pasta2_id fica sem chave estrangeira de propósito: uma segunda ligação propostas → pastas deixaria
--   ambíguas as consultas que já trazem "pastas(...)" junto com a proposta. A validação é feita no gatilho.

alter table public.propostas add column if not exists pasta2_id uuid;
alter table public.propostas drop constraint if exists propostas_pasta2_diferente;
alter table public.propostas add constraint propostas_pasta2_diferente check (pasta2_id is null or pasta2_id is distinct from pasta_id);
create index if not exists propostas_pasta2_idx on public.propostas (pasta2_id) where pasta2_id is not null;

create or replace function public.propostas_segundo_proponente() returns trigger
language plpgsql security definer set search_path = public as $$
declare p1 public.pastas; p2 public.pastas;
begin
  if new.pasta2_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.pasta2_id is not distinct from new.pasta2_id and old.pasta_id is not distinct from new.pasta_id
     and old.status is not distinct from new.status then
    return new;
  end if;
  if auth.uid() is not null and not public.eh_equipe() and not public.corretor_envia_proposta(new.empreendimento_id)
     and (tg_op = 'INSERT' or old.pasta2_id is distinct from new.pasta2_id) then
    raise exception 'SO_SIMULACAO_PASTA' using hint = 'A pasta é vinculada pela equipe de vendas.';
  end if;
  if new.pasta_id is null then
    raise exception 'PASTA2_SEM_PRINCIPAL' using hint = 'Vincule primeiro a pasta do 1º proponente.';
  end if;
  select * into p2 from public.pastas where id = new.pasta2_id;
  if not found or (auth.uid() is not null and not public.pode_ver_pasta(new.pasta2_id)) then
    raise exception 'PASTA_NAO_ENCONTRADA';
  end if;
  select * into p1 from public.pastas where id = new.pasta_id;
  if p1.tipo_pessoa <> 'pf' or p2.tipo_pessoa <> 'pf' then
    raise exception 'PASTA2_SO_PF' using hint = 'O 2º proponente vale só para pessoa física nas duas pastas.';
  end if;
  if p1.imobiliaria_id is distinct from p2.imobiliaria_id then
    raise exception 'PASTA2_OUTRA_IMOBILIARIA' using hint = 'As duas pastas precisam ser da mesma imobiliária.';
  end if;
  if new.status = 'aprovada' and (tg_op = 'INSERT' or old.status is distinct from 'aprovada') and p2.status <> 'aprovada' then
    raise exception 'PASTA_NAO_APROVADA' using hint = 'A pasta ' || coalesce(p2.codigo_aprovacao, p2.codigo) || ' (2º proponente) ainda não tem a documentação aprovada.';
  end if;
  return new;
end;
$$;
revoke all on function public.propostas_segundo_proponente() from public, anon, authenticated;

drop trigger if exists propostas_segundo_proponente on public.propostas;
create trigger propostas_segundo_proponente before insert or update on public.propostas
  for each row execute function public.propostas_segundo_proponente();

-- Emissão: os dados das duas pastas conferidos
create or replace function public.registrar_contrato(p_pasta uuid, p_proposta uuid, p_documento text, p_nome text, p_caminho text, p_dados jsonb, p_caminho_docx text default null)
returns public.contratos language plpgsql security definer set search_path = public as $$
declare v public.contratos; d public.dados_contrato; v_pasta2 uuid;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select pasta2_id into v_pasta2 from public.propostas where id = p_proposta and pasta_id = p_pasta and status = 'aprovada';
  if not found then raise exception 'PROPOSTA_NAO_APROVADA'; end if;
  select * into d from public.dados_contrato where pasta_id = p_pasta;
  if d.status is distinct from 'conferido' then raise exception 'DADOS_NAO_CONFERIDOS'; end if;
  if v_pasta2 is not null and coalesce((select status from public.dados_contrato where pasta_id = v_pasta2), '') <> 'conferido' then
    raise exception 'DADOS_NAO_CONFERIDOS' using hint = 'Confira os dados do 2º proponente.';
  end if;
  -- fluxo de pagamento conferido desta unidade (053)
  if not exists (select 1 from public.pagamento_contrato where proposta_id = p_proposta and conferido_em is not null) then
    raise exception 'PAGAMENTO_NAO_CONFERIDO';
  end if;
  if p_caminho !~ ('^' || p_pasta::text || '/') or (p_caminho_docx is not null and p_caminho_docx !~ ('^' || p_pasta::text || '/')) then
    raise exception 'CAMINHO_INVALIDO';
  end if;
  insert into public.contratos (pasta_id, proposta_id, documento, nome, caminho, caminho_docx, dados, gerado_por)
  values (p_pasta, p_proposta, p_documento, left(p_nome, 200), p_caminho, p_caminho_docx, p_dados, public.meu_email())
  returning * into v;
  insert into public.contrato_versoes (contrato_id, versao, caminho_pdf, caminho_docx, origem, criado_por)
  values (v.id, 1, p_caminho, p_caminho_docx, 'sistema', public.meu_email());
  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (p_pasta, 'Contrato emitido', jsonb_build_object('numero', v.numero, 'documento', v.nome), public.meu_email());
  return v;
end;
$$;
revoke all on function public.registrar_contrato(uuid, uuid, text, text, text, jsonb, text) from public, anon;
grant execute on function public.registrar_contrato(uuid, uuid, text, text, text, jsonb, text) to authenticated;

-- ------------------------------------------------------------- 080
-- 080 — Leitura com IA e conferência também para a pasta do 2º proponente (17/12/2026)
--   contrato_liberado (usada pela leitura com IA, pela gravação e pela conferência dos dados) passa a valer
--   para a pasta que é 2º proponente numa proposta aprovada, não só para a pasta principal.

create or replace function public.contrato_liberado(p_pasta uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.propostas where (pasta_id = p_pasta or pasta2_id = p_pasta) and status = 'aprovada');
$$;
revoke all on function public.contrato_liberado(uuid) from public, anon;
grant execute on function public.contrato_liberado(uuid) to authenticated;

commit;

-- conferência (tudo true)
select
  to_regprocedure('public.pix_exigido(uuid)') is not null                                   as pastas_129_ok,
  to_regprocedure('public.corretor_envia_proposta(uuid)') is not null                       as propostas_130_ok,
  exists (select 1 from information_schema.columns where table_name = 'envelopes' and column_name = 'manual') as assinaturas_131_ok,
  to_regclass('public.sugestoes') is not null                                               as sugestoes_132_ok,
  exists (select 1 from information_schema.columns where table_name = 'propostas' and column_name = 'pasta2_id') as segundo_proponente_133_ok,
  (select bool_and(case when e.slug = 'duohaus' then not c.pix_obrigatorio else c.pix_obrigatorio end)
     from public.config c join public.empreendimentos e on e.id = c.empreendimento_id)      as pix_por_empreendimento_ok;
