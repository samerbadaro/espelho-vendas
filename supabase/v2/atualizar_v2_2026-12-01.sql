-- Atualização do banco de TESTES (espelho-v2) — 01/12/2026
-- Rodar uma vez no SQL Editor do projeto espelho-v2 (NUNCA no projeto do Duo Haus).
-- Traz do Duo Haus 049 a 062: 2º representante da PJ, cliente desistiu, espelho acompanhando o contrato,
-- comissão com coordenação de vendas, contrato e envelope por unidade, proposta conjunta, contraproposta,
-- intermediação, nome da proposta, unidade travada com processo, novos status e fluxo da proposta.
-- E da v2: 117 (essas regras com tabela de vendas com versões e vários empreendimentos).

-- >>>>> 049_pj_representantes
-- =====================================================================
-- 049 · Pessoa jurídica: comprovante de estado civil do representante e
--        segundo representante legal (opcional), com os documentos dele.
--        No PJ o cônjuge do representante não entra (já era assim).
-- =====================================================================
begin;

-- Segundo representante: dados em um único campo (nome, cpf, nascimento, telefone, email, profissao, estado_civil)
alter table public.pastas add column if not exists representante2 jsonb;
alter table public.pastas drop constraint if exists pastas_representante2_pj;
alter table public.pastas add constraint pastas_representante2_pj check (representante2 is null or tipo_pessoa = 'pj');
grant insert (representante2), update (representante2) on public.pastas to authenticated;

-- Documentos do segundo representante
alter table public.tipos_documento drop constraint if exists tipos_documento_pessoa_check;
alter table public.tipos_documento add constraint tipos_documento_pessoa_check check (pessoa in ('comprador', 'conjuge', 'geral', 'representante2'));

insert into public.tipos_documento (nome, pessoa, aplica_a, obrigatorio_pj, ordem, sigla)
select v.nome, v.pessoa, 'pj', v.obrig, v.ordem, v.sigla
  from (values
    ('Comprovante de estado civil do representante', 'comprador', true, 35, 'ESTADO_CIVIL'),
    ('RG ou CNH do 2º representante', 'representante2', true, 46, 'IDENTIFICACAO'),
    ('CPF do 2º representante (se não constar no RG/CNH)', 'representante2', false, 47, 'CPF'),
    ('Comprovante de endereço do 2º representante', 'representante2', true, 48, 'ENDERECO'),
    ('Comprovante de estado civil do 2º representante', 'representante2', true, 49, 'ESTADO_CIVIL')
  ) as v(nome, pessoa, obrig, ordem, sigla)
 where not exists (select 1 from public.tipos_documento t where t.nome = v.nome);

-- Limpa o segundo representante quando a pasta volta para PF
create or replace function public.pastas_limpa_representante2() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.tipo_pessoa = 'pf' then new.representante2 := null; end if;
  if new.representante2 is not null and nullif(trim(coalesce(new.representante2->>'nome', '')), '') is null then new.representante2 := null; end if;
  return new;
end;
$$;
drop trigger if exists pastas_limpa_representante2 on public.pastas;
create trigger pastas_limpa_representante2 before insert or update on public.pastas
  for each row execute function public.pastas_limpa_representante2();
revoke all on function public.pastas_limpa_representante2() from public, anon, authenticated;

-- Recalcula o status quando entra ou sai o segundo representante
create or replace function public.pastas_recalcula_representante2() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.representante2 is null) is distinct from (old.representante2 is null) then
    perform public.recalcular_pasta(new.id);
  end if;
  return null;
end;
$$;
drop trigger if exists pastas_recalcula_representante2 on public.pastas;
create trigger pastas_recalcula_representante2 after update of representante2 on public.pastas
  for each row execute function public.pastas_recalcula_representante2();
revoke all on function public.pastas_recalcula_representante2() from public, anon, authenticated;

-- Documentos obrigatórios: os do 2º representante só contam quando ele existe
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

-- Envio da pasta: dados mínimos do 2º representante
create or replace function public.pastas_valida_representante2() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.representante2 is not null and (
       length(trim(coalesce(new.representante2->>'nome', ''))) < 3
    or length(regexp_replace(coalesce(new.representante2->>'cpf', ''), '\D', '', 'g')) <> 11
    or length(trim(coalesce(new.representante2->>'profissao', ''))) < 2
    or coalesce(new.representante2->>'estado_civil', '') not in ('solteiro', 'casado', 'uniao_estavel', 'divorciado', 'viuvo')) then
    raise exception 'DADOS_REPRESENTANTE2_INCOMPLETOS' using hint = 'Informe nome, CPF, profissão e estado civil do 2º representante.';
  end if;
  return new;
end;
$$;
drop trigger if exists pastas_valida_representante2 on public.pastas;
create trigger pastas_valida_representante2 before insert or update of representante2 on public.pastas
  for each row execute function public.pastas_valida_representante2();
revoke all on function public.pastas_valida_representante2() from public, anon, authenticated;

-- Download (.zip): nome do 2º representante nos arquivos dele
create or replace function public.registrar_download(p_pasta uuid)
returns table (caminho text, nome_arquivo text, sigla text, pessoa text, nome_pessoa text, codigo text, cliente text)
language plpgsql security definer set search_path = public as $$
declare v_pasta public.pastas;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select * into v_pasta from public.pastas where id = p_pasta;
  if not found then raise exception 'PASTA_NAO_ENCONTRADA'; end if;

  insert into public.historico_pastas (pasta_id, acao, usuario_email)
  values (p_pasta, 'Download de todos os documentos', public.meu_email());

  return query
    select d.caminho, d.nome_arquivo, coalesce(t.sigla, 'DOCUMENTO'), t.pessoa,
           case when t.pessoa = 'conjuge' then coalesce(v_pasta.conjuge_nome, 'CONJUGE')
                when t.pessoa = 'representante2' then coalesce(v_pasta.representante2->>'nome', 'REPRESENTANTE2')
                else v_pasta.comprador_nome end,
           coalesce(v_pasta.codigo_aprovacao, v_pasta.codigo), v_pasta.comprador_nome
      from public.documentos d join public.tipos_documento t on t.id = d.tipo_id
     where d.pasta_id = p_pasta and d.atual
     order by t.ordem, d.enviado_em;
end;
$$;
revoke all on function public.registrar_download(uuid) from public, anon;
grant execute on function public.registrar_download(uuid) to authenticated;

-- Leitura com IA: manda também os dados digitados do 2º representante
create or replace function public.documentos_para_leitura(p_pasta uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if not public.contrato_liberado(p_pasta) then raise exception 'PROPOSTA_NAO_APROVADA'; end if;
  select jsonb_build_object(
    'pasta', jsonb_build_object('codigo', p.codigo, 'tipo_pessoa', p.tipo_pessoa, 'estado_civil', p.estado_civil, 'regime_bens', p.regime_bens,
      'conjuge_no_contrato', public.conjuge_no_contrato(p.estado_civil, p.regime_bens, p.conjuge_participa, p.tipo_pessoa),
      'empresa', case when p.tipo_pessoa = 'pj' then jsonb_build_object('razao_social', p.empresa_razao_social, 'cnpj', p.empresa_cnpj) end,
      'representante2', p.representante2,
      'comprador', jsonb_build_object('nome', p.comprador_nome, 'cpf', p.comprador_cpf, 'nascimento', p.comprador_nascimento,
                                      'email', p.comprador_email, 'telefone', p.comprador_telefone, 'profissao', p.comprador_profissao),
      'conjuge', jsonb_build_object('nome', p.conjuge_nome, 'cpf', p.conjuge_cpf, 'nascimento', p.conjuge_nascimento,
                                    'email', p.conjuge_email, 'telefone', p.conjuge_telefone, 'profissao', p.conjuge_profissao)),
    'documentos', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'caminho', d.caminho, 'arquivo', d.nome_arquivo,
                                 'mime', d.mime, 'tipo', t.nome, 'pessoa', t.pessoa) order by t.ordem, d.enviado_em)
                              from public.documentos d join public.tipos_documento t on t.id = d.tipo_id
                             where d.pasta_id = p.id and d.atual and d.status <> 'recusado'), '[]'::jsonb))
    into v from public.pastas p where p.id = p_pasta;
  if v is null then raise exception 'PASTA_NAO_ENCONTRADA'; end if;
  return v;
end;
$$;

-- pastas PJ ainda não enviadas: recalcula (passa a exigir o comprovante de estado civil do representante).
-- As já enviadas só mudam se algum documento delas mudar.
do $$ declare r record; begin
  for r in select id from public.pastas where tipo_pessoa = 'pj' and codigo_aprovacao is null loop perform public.recalcular_pasta(r.id); end loop;
end $$;

commit;

-- >>>>> 050_desistencia
-- =====================================================================
-- 050 · Desistência do cliente
--   "Cliente desistiu": com Pix cadastrado a pasta vai para "Devolução de Pix";
--   sem Pix, direto para "Cliente cancelado". Depois de devolver o Pix,
--   a equipe confirma e a pasta passa a "Cliente cancelado".
-- =====================================================================
begin;

alter table public.pastas drop constraint if exists pastas_status_check;
alter table public.pastas add constraint pastas_status_check
  check (status in ('incompleta', 'pronta', 'aguardando_analise', 'em_analise', 'pendente_correcao', 'aprovada', 'devolucao_pix', 'cancelada'));

alter table public.pastas add column if not exists desistencia_em timestamptz;
alter table public.pastas add column if not exists desistencia_por text;
alter table public.pastas add column if not exists desistencia_motivo text;
alter table public.pastas add column if not exists status_antes_desistencia text;
alter table public.pastas add column if not exists pix_devolvido_em timestamptz;
alter table public.pastas add column if not exists pix_devolvido_por text;
alter table public.pastas add column if not exists pix_devolucao_obs text;

-- Pasta de cliente que desistiu não muda mais de status sozinha (documentos, recálculos, submissão)
create or replace function public.pastas_trava_desistencia() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.status in ('devolucao_pix', 'cancelada')
     and new.status not in ('devolucao_pix', 'cancelada')
     and coalesce(current_setting('app.desistencia', true), '') <> 'ok' then
    new.status := old.status;
  end if;
  return new;
end;
$$;
drop trigger if exists pastas_trava_desistencia on public.pastas;
create trigger pastas_trava_desistencia before update of status on public.pastas
  for each row execute function public.pastas_trava_desistencia();
revoke all on function public.pastas_trava_desistencia() from public, anon, authenticated;

-- Não aceita documentos novos em pasta de cliente que desistiu
create or replace function public.documentos_trava_desistencia() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from public.pastas where id = new.pasta_id and status in ('devolucao_pix', 'cancelada')) then
    raise exception 'PASTA_CANCELADA' using hint = 'O cliente desistiu: a pasta não recebe documentos.';
  end if;
  return new;
end;
$$;
drop trigger if exists documentos_trava_desistencia on public.documentos;
create trigger documentos_trava_desistencia before insert on public.documentos
  for each row execute function public.documentos_trava_desistencia();
revoke all on function public.documentos_trava_desistencia() from public, anon, authenticated;

-- Tem Pix cadastrado? (comprovante anexado ou cobrança Pix paga)
create or replace function public.pasta_tem_pix(p_pasta uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.documentos d join public.tipos_documento t on t.id = d.tipo_id
                  where d.pasta_id = p_pasta and d.atual and t.eh_pix and d.status <> 'recusado')
      or public.pix_pago(p_pasta);
$$;
revoke all on function public.pasta_tem_pix(uuid) from public, anon, authenticated;

-- Botão "Cliente desistiu": a imobiliária dona da pasta ou a equipe
create or replace function public.cliente_desistiu(p_pasta uuid, p_motivo text) returns public.pastas
language plpgsql security definer set search_path = public as $$
declare v public.pastas; v_pix boolean; v_novo text; v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
begin
  select * into v from public.pastas where id = p_pasta for update;
  if not found then raise exception 'PASTA_NAO_ENCONTRADA'; end if;
  if not public.acesso_pasta(v.imobiliaria_id, v.criado_por_id) then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if v.status in ('devolucao_pix', 'cancelada') then raise exception 'JA_DESISTIU'; end if;
  if v_motivo is null then raise exception 'MOTIVO_OBRIGATORIO'; end if;
  if exists (select 1 from public.negociacoes where pasta_id = p_pasta and ativa) then
    raise exception 'UNIDADE_VINCULADA' using hint = 'Libere a unidade no espelho antes de registrar a desistência.';
  end if;

  v_pix := public.pasta_tem_pix(p_pasta);
  v_novo := case when v_pix then 'devolucao_pix' else 'cancelada' end;

  perform set_config('app.desistencia', 'ok', true);
  update public.pastas
     set status = v_novo, status_antes_desistencia = v.status,
         desistencia_em = now(), desistencia_por = public.meu_email(), desistencia_motivo = left(v_motivo, 500)
   where id = p_pasta
  returning * into v;
  perform set_config('app.desistencia', '', true);

  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (p_pasta, 'Cliente desistiu',
          jsonb_build_object('motivo', v_motivo, 'pix_cadastrado', v_pix, 'status_anterior', v.status_antes_desistencia),
          public.meu_email());
  return v;
end;
$$;
revoke all on function public.cliente_desistiu(uuid, text) from public, anon;
grant execute on function public.cliente_desistiu(uuid, text) to authenticated;

-- Equipe confirma que devolveu o Pix: a pasta passa a "Cliente cancelado"
create or replace function public.confirmar_devolucao_pix(p_pasta uuid, p_obs text default null) returns public.pastas
language plpgsql security definer set search_path = public as $$
declare v public.pastas;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select * into v from public.pastas where id = p_pasta for update;
  if not found then raise exception 'PASTA_NAO_ENCONTRADA'; end if;
  if v.status <> 'devolucao_pix' then raise exception 'NAO_ESTA_NA_DEVOLUCAO'; end if;

  perform set_config('app.desistencia', 'ok', true);
  update public.pastas
     set status = 'cancelada', pix_devolvido_em = now(), pix_devolvido_por = public.meu_email(),
         pix_devolucao_obs = left(nullif(trim(coalesce(p_obs, '')), ''), 500)
   where id = p_pasta
  returning * into v;
  perform set_config('app.desistencia', '', true);

  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (p_pasta, 'Pix devolvido: cliente cancelado', jsonb_build_object('observacao', nullif(trim(coalesce(p_obs, '')), '')), public.meu_email());
  return v;
end;
$$;
revoke all on function public.confirmar_devolucao_pix(uuid, text) from public, anon;
grant execute on function public.confirmar_devolucao_pix(uuid, text) to authenticated;

commit;

-- >>>>> 051_contrato_espelho
-- =====================================================================
-- 051 · Espelho acompanha o envelope de assinatura
--   envelope enviado   → unidade "Contrato em assinatura"
--   todos assinaram    → unidade "Vendida"
--   envelope cancelado → unidade volta para "Proposta recebida"
--   Chamada só pelo servidor (service_role), depois de cada evento da D4Sign.
-- =====================================================================
begin;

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
    when p_evento = 'enviado'   and v_uni.status in ('reservada', 'proposta')             then 'contrato'::public.status_unidade
    when p_evento = 'assinado'  and v_uni.status in ('reservada', 'proposta', 'contrato') then 'vendida'::public.status_unidade
    when p_evento = 'cancelado' and v_uni.status = 'contrato' then
      case when exists (select 1 from public.negociacoes n where n.unidade_id = v_uni.id and n.ativa and n.valor_venda is not null and n.pv_aprovado is not null)
           then 'proposta'::public.status_unidade else 'reservada'::public.status_unidade end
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

commit;

-- >>>>> 052_comissao_coordenacao
-- =====================================================================
-- 052 · Comissão com coordenação de vendas
--   comissao_pct passa a ser só a da imobiliária (5%); a coordenação de vendas
--   (Kavaná, 0,5%) é paga com o sinal, dividida em 1 a 3 parcelas (padrão 2).
--   O sinal precisa cobrir as duas (5,5% ÷ 70% = 7,86% do valor).
-- =====================================================================
begin;

alter table public.comercial
  add column if not exists coordenacao_pct       numeric(8, 6) not null default 0.005 check (coordenacao_pct >= 0 and coordenacao_pct < 0.05),
  add column if not exists coordenacao_parcelas  int not null default 2 check (coordenacao_parcelas between 1 and 3),
  add column if not exists coordenacao_documento text;

-- 5,25% (regra antiga, total) vira 5% da imobiliária + 0,5% da coordenação
update public.comercial set comissao_pct = 0.05 where id = 1 and comissao_pct = 0.0525;

alter table public.propostas
  add column if not exists coordenacao_pct      numeric(8, 6) check (coordenacao_pct >= 0 and coordenacao_pct < 0.05),
  add column if not exists coordenacao_parcelas int check (coordenacao_parcelas between 1 and 3);

create or replace function public.pv_proposta(p_unidade uuid, p_series jsonb, p_comissao numeric default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c        public.comercial;
  u        public.unidades;
  v_preco  numeric;
  v_mes_sec int;
  v_vpl_t  numeric := 0;
  v_vpl_p  numeric := 0;
  v_total  numeric := 0;
  v_sinal  numeric := 0;
  v_com    numeric;
  s        record;
  k        int;
  v_mes    int;
  v_base   date;
begin
  select * into c from public.comercial where id = 1;
  select * into u from public.unidades where id = p_unidade;
  v_preco := public.preco_tabela_unidade(p_unidade);
  if v_preco is null or u.tabela is null then raise exception 'UNIDADE_SEM_PRECO'; end if;
  v_mes_sec := public.meses_entre(c.mes_tabela, c.mes_entrega) + 1;   -- financiamento: mês seguinte à entrega

  -- tabela
  for s in select * from public.tabelas_series where tabela = u.tabela loop
    v_base := case s.base when 'venda' then c.mes_tabela else c.mes_entrega end;
    for k in 0 .. s.qtd - 1 loop
      v_mes := case when s.periodicidade = 'Financiamento' then v_mes_sec
                    else public.meses_entre(c.mes_tabela, (v_base + make_interval(months => s.meses + k * public.passo_meses(s.periodicidade)))::date) end;
      v_vpl_t := v_vpl_t + (s.percentual * v_preco / s.qtd) / power(1 + c.taxa_vp, v_mes);
    end loop;
  end loop;

  -- proposta
  for s in select (e ->> 'qtd')::int as qtd, e ->> 'periodicidade' as periodicidade, (e ->> 'vencimento')::date as vencimento,
                  round((e ->> 'valor')::numeric, 2) as valor
             from jsonb_array_elements(p_series) e loop
    for k in 0 .. s.qtd - 1 loop
      v_mes := case when s.periodicidade = 'Financiamento' then v_mes_sec
                    else public.meses_entre(c.mes_tabela, (s.vencimento + make_interval(months => k * public.passo_meses(s.periodicidade)))::date) end;
      v_vpl_p := v_vpl_p + s.valor / power(1 + c.taxa_vp, v_mes);
      v_total := v_total + s.valor;
      if s.periodicidade = 'Sinal' then v_sinal := v_sinal + s.valor; end if;
    end loop;
  end loop;

  -- comissão = imobiliária (da proposta ou do parâmetro) + coordenação de vendas (052)
  v_com := round(v_total * (coalesce(p_comissao, c.comissao_pct) + coalesce(c.coordenacao_pct, 0)), 2);
  return jsonb_build_object(
    'preco_tabela', round(v_preco, 2), 'total', round(v_total, 2),
    'vpl_tabela', round(v_vpl_t, 2), 'vpl_proposta', round(v_vpl_p, 2),
    'diferenca_vpl', round(v_vpl_p - v_vpl_t, 2),
    'pv_pct', round(v_vpl_p / nullif(v_vpl_t, 0) * 100, 2),
    'sinal', round(v_sinal, 2), 'comissao', v_com,
    'comissao_coberta', v_sinal * c.parte_sinal + 0.01 >= v_com,
    'calculado_pelo_banco', true);
end;
$$;

commit;

-- >>>>> 053_contrato_por_unidade
-- =====================================================================
-- 053 · Contrato por unidade (proposta), não por pasta
--   Um cliente pode comprar mais de uma unidade na mesma pasta, e cada uma
--   anda no seu ritmo. A conferência do fluxo de pagamento e da comissão
--   passa a ser por proposta (antes era uma só por pasta). A conferência
--   das partes (dados_contrato) continua por pasta: é o mesmo comprador.
-- =====================================================================
begin;

create table if not exists public.pagamento_contrato (
  proposta_id   uuid primary key references public.propostas(id) on delete cascade,
  pasta_id      uuid not null references public.pastas(id) on delete cascade,
  comissao      jsonb not null default '[]',
  conferido_em  timestamptz,
  conferido_por text,
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
alter table public.pagamento_contrato enable row level security;
drop policy if exists pagamento_contrato_equipe on public.pagamento_contrato;
create policy pagamento_contrato_equipe on public.pagamento_contrato for select using (public.eh_equipe());
grant select on public.pagamento_contrato to authenticated;

-- leva a conferência que estava na pasta para a(s) proposta(s) a que ela se referia:
-- a proposta que já tem documento emitido, ou a única proposta aprovada da pasta
insert into public.pagamento_contrato (proposta_id, pasta_id, comissao, conferido_em, conferido_por, atualizado_em, atualizado_por)
select p.id, d.pasta_id, coalesce(d.comissao, '[]'), d.pagamento_conferido_em, d.pagamento_conferido_por, coalesce(d.atualizado_em, now()), d.atualizado_por
  from public.dados_contrato d
  join public.propostas p on p.pasta_id = d.pasta_id and p.status = 'aprovada'
 where (d.pagamento_conferido_em is not null or jsonb_array_length(coalesce(d.comissao, '[]')) > 0)
   and (exists (select 1 from public.contratos c where c.proposta_id = p.id)
        or (select count(*) from public.propostas q where q.pasta_id = d.pasta_id and q.status = 'aprovada') = 1)
on conflict (proposta_id) do nothing;

drop function if exists public.conferir_pagamento(uuid, jsonb, boolean);
create function public.conferir_pagamento(p_proposta uuid, p_comissao jsonb, p_conferido boolean)
returns public.pagamento_contrato language plpgsql security definer set search_path = public as $$
declare v public.pagamento_contrato; v_pasta uuid;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select pasta_id into v_pasta from public.propostas where id = p_proposta and status = 'aprovada' and pasta_id is not null;
  if v_pasta is null then raise exception 'PROPOSTA_NAO_APROVADA'; end if;
  insert into public.pagamento_contrato as x (proposta_id, pasta_id, comissao, conferido_em, conferido_por, atualizado_em, atualizado_por)
  values (p_proposta, v_pasta, coalesce(p_comissao, '[]'), case when p_conferido then now() end, case when p_conferido then public.meu_email() end, now(), public.meu_email())
  on conflict (proposta_id) do update set comissao = excluded.comissao,
     conferido_em = excluded.conferido_em, conferido_por = excluded.conferido_por,
     atualizado_em = now(), atualizado_por = public.meu_email()
  returning * into v;
  if p_conferido then
    insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
    values (v_pasta, 'Fluxo de pagamento conferido para o contrato',
            jsonb_build_object('proposta', (select codigo from public.propostas where id = p_proposta)), public.meu_email());
  end if;
  return v;
end;
$$;
revoke all on function public.conferir_pagamento(uuid, jsonb, boolean) from public, anon;
grant execute on function public.conferir_pagamento(uuid, jsonb, boolean) to authenticated;

create or replace function public.registrar_contrato(p_pasta uuid, p_proposta uuid, p_documento text, p_nome text, p_caminho text, p_dados jsonb, p_caminho_docx text default null)
returns public.contratos language plpgsql security definer set search_path = public as $$
declare v public.contratos; d public.dados_contrato;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if not exists (select 1 from public.propostas where id = p_proposta and pasta_id = p_pasta and status = 'aprovada') then
    raise exception 'PROPOSTA_NAO_APROVADA';
  end if;
  select * into d from public.dados_contrato where pasta_id = p_pasta;
  if d.status is distinct from 'conferido' then raise exception 'DADOS_NAO_CONFERIDOS'; end if;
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

commit;

-- >>>>> 054_envelope_por_unidade
-- =====================================================================
-- 054 · Um envelope em andamento por unidade (proposta), não por pasta
--   O índice da 046 deixava só um envelope ativo por pasta: com duas
--   unidades do mesmo cliente, o envelope da segunda não era gravado.
-- =====================================================================
begin;
drop index if exists public.envelopes_um_ativo;
create unique index envelopes_um_ativo on public.envelopes (proposta_id) where status in ('preparado', 'enviado');
commit;

-- >>>>> 055_proposta_conjunta
-- 055 — Proposta conjunta: o cliente escolhe várias unidades numa simulação só.
-- Cada unidade continua com a sua proposta (e depois o seu contrato e a sua assinatura);
-- as propostas ficam ligadas por grupo_id e são enviadas e analisadas juntas.
-- A alçada é calculada sobre o conjunto (soma dos valores presentes), para nenhuma
-- unidade cair de alçada sozinha por causa de centavos da divisão.
begin;

alter table public.propostas add column if not exists grupo_id uuid;
create index if not exists propostas_grupo_idx on public.propostas (grupo_id) where grupo_id is not null;

-- ---------------------------------------------------------------------
-- Envio individual: proposta de grupo só vai pelo envio do grupo
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- Análise individual: proposta de grupo só se analisa pelo grupo
-- (o cancelamento de uma unidade só continua permitido: desistência de uma delas)
-- ---------------------------------------------------------------------
create or replace function public.analisar_proposta(p_id uuid, p_decisao text, p_motivo text default null) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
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
    return public.aprovar_proposta_interno(p_id, (select email from public.perfis where user_id = auth.uid()));
  end if;

  perform set_config('propostas.funcao', 'sim', true);
  update public.propostas
     set status = p_decisao, motivo_analise = v_motivo,
         analisada_por = (select email from public.perfis where user_id = auth.uid()), analisada_em = now()
   where id = p_id returning * into v;
  perform set_config('propostas.funcao', '', true);
  return v;
end;
$$;
revoke all on function public.analisar_proposta(uuid, text, text) from public, anon;
grant execute on function public.analisar_proposta(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Análise do grupo: a mesma decisão para todas, tudo ou nada
-- ---------------------------------------------------------------------
create or replace function public.analisar_grupo(p_grupo uuid, p_decisao text, p_motivo text default null) returns setof public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  v_n int := 0;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  perform set_config('propostas.grupo', 'sim', true);
  for v in select * from public.propostas where grupo_id = p_grupo and status <> 'cancelada' order by codigo for update loop
    perform public.analisar_proposta(v.id, p_decisao, p_motivo);
    v_n := v_n + 1;
  end loop;
  perform set_config('propostas.grupo', '', true);
  if v_n = 0 then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  return query select * from public.propostas where grupo_id = p_grupo order by codigo;
end;
$$;
revoke all on function public.analisar_grupo(uuid, text, text) from public, anon;
grant execute on function public.analisar_grupo(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Tirar uma unidade da simulação conjunta (só rascunho ou devolvida, por quem edita)
-- ---------------------------------------------------------------------
create or replace function public.retirar_do_grupo(p_id uuid) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
begin
  select * into v from public.propostas where id = p_id for update;
  if not found or not public.acesso_pasta(v.imobiliaria_id, v.criado_por_id) then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if v.status not in ('rascunho', 'devolvida') then raise exception 'PROPOSTA_BLOQUEADA'; end if;
  perform set_config('propostas.funcao', 'sim', true);
  update public.propostas
     set status = 'cancelada', motivo_analise = 'Unidade retirada da proposta conjunta',
         analisada_por = (select email from public.perfis where user_id = auth.uid()), analisada_em = now()
   where id = p_id returning * into v;
  perform set_config('propostas.funcao', '', true);
  return v;
end;
$$;
revoke all on function public.retirar_do_grupo(uuid) from public, anon;
grant execute on function public.retirar_do_grupo(uuid) to authenticated;

commit;

-- >>>>> 056_contraproposta
-- 056 — Contraproposta: quem analisa devolve a proposta já alterada.
-- Fica guardada a versão enviada pelo corretor (proposta_original) e a da equipe (contraproposta),
-- para comparar. Se o corretor aceitar a contraproposta sem mexer, ela é aprovada na hora
-- (quem contrapropôs já tinha alçada para aquele PV).
begin;

alter table public.propostas
  add column if not exists proposta_original jsonb,
  add column if not exists contraproposta jsonb;

-- ---------------------------------------------------------------------
-- Contrapropor uma proposta em análise
-- p_dados: { series, resumo, comissao_pct, parte_sinal, coordenacao_pct, coordenacao_parcelas }
-- ---------------------------------------------------------------------
create or replace function public.contrapropor(p_id uuid, p_dados jsonb, p_motivo text) returns public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  c public.comercial;
  r jsonb;
  v_email text := (select email from public.perfis where user_id = auth.uid());
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_grupo boolean := coalesce(current_setting('propostas.grupo', true), '') = 'sim';
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select * into v from public.propostas where id = p_id for update;
  if not found then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if v.grupo_id is not null and not v_grupo then raise exception 'PROPOSTA_EM_GRUPO' using hint = 'Proposta conjunta: contraproponha pelo grupo.'; end if;
  if v.status <> 'enviada' then raise exception 'PROPOSTA_NAO_ENVIADA'; end if;
  if v_motivo is null then raise exception 'MOTIVO_OBRIGATORIO'; end if;
  if jsonb_typeof(p_dados -> 'series') <> 'array' or jsonb_array_length(p_dados -> 'series') = 0 then raise exception 'SERIES_INVALIDAS'; end if;

  select * into c from public.comercial where id = 1;
  r := public.pv_proposta(v.unidade_id, p_dados -> 'series', coalesce((p_dados ->> 'comissao_pct')::numeric, v.comissao_pct));
  -- a Sec. Vendas só contrapropõe dentro da sua alçada (no grupo, a conferência é feita sobre o conjunto)
  if not v_grupo and not public.eh_admin() and (r ->> 'pv_pct')::numeric < c.alcada_vendas_pv then
    raise exception 'ALCADA_ADMIN' using hint = 'PV abaixo do limite da Sec. Vendas: só o administrador faz esta contraproposta.';
  end if;

  perform set_config('propostas.funcao', 'sim', true);
  update public.propostas
     set proposta_original = jsonb_build_object(
           'series', v.series, 'resumo', v.resumo, 'comissao_pct', v.comissao_pct, 'parte_sinal', v.parte_sinal,
           'coordenacao_pct', v.coordenacao_pct, 'coordenacao_parcelas', v.coordenacao_parcelas, 'enviada_em', v.enviada_em),
         contraproposta = jsonb_build_object('series', p_dados -> 'series', 'por', v_email, 'em', now(), 'motivo', v_motivo),
         series = p_dados -> 'series',
         resumo = coalesce(p_dados -> 'resumo', '{}') || r,
         comissao_pct = coalesce((p_dados ->> 'comissao_pct')::numeric, v.comissao_pct),
         parte_sinal = coalesce((p_dados ->> 'parte_sinal')::numeric, v.parte_sinal),
         coordenacao_pct = coalesce((p_dados ->> 'coordenacao_pct')::numeric, v.coordenacao_pct),
         coordenacao_parcelas = coalesce((p_dados ->> 'coordenacao_parcelas')::int, v.coordenacao_parcelas),
         status = 'devolvida', motivo_analise = v_motivo, analisada_por = v_email, analisada_em = now()
   where id = p_id returning * into v;
  perform set_config('propostas.funcao', '', true);
  return v;
end;
$$;
revoke all on function public.contrapropor(uuid, jsonb, text) from public, anon;
grant execute on function public.contrapropor(uuid, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------
-- Contraproposta de uma proposta conjunta: uma entrada por proposta do grupo
-- p_itens: [{ id, dados }]
-- ---------------------------------------------------------------------
create or replace function public.contrapropor_grupo(p_grupo uuid, p_itens jsonb, p_motivo text) returns setof public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v public.propostas;
  c public.comercial;
  r jsonb;
  item jsonb;
  v_vt numeric := 0; v_vp numeric := 0; v_n int := 0;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select * into c from public.comercial where id = 1;
  for v in select * from public.propostas where grupo_id = p_grupo and status <> 'cancelada' order by codigo for update loop
    select x into item from jsonb_array_elements(p_itens) x where x ->> 'id' = v.id::text;
    if item is null then raise exception 'GRUPO_INCOMPLETO' using hint = 'A contraproposta precisa trazer todas as unidades do grupo.'; end if;
    r := public.pv_proposta(v.unidade_id, item -> 'dados' -> 'series', coalesce((item -> 'dados' ->> 'comissao_pct')::numeric, v.comissao_pct));
    v_vt := v_vt + (r ->> 'vpl_tabela')::numeric;
    v_vp := v_vp + (r ->> 'vpl_proposta')::numeric;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  if not public.eh_admin() and round(v_vp / nullif(v_vt, 0) * 100, 2) < c.alcada_vendas_pv then
    raise exception 'ALCADA_ADMIN' using hint = 'PV abaixo do limite da Sec. Vendas: só o administrador faz esta contraproposta.';
  end if;

  perform set_config('propostas.grupo', 'sim', true);
  for item in select * from jsonb_array_elements(p_itens) loop
    perform public.contrapropor((item ->> 'id')::uuid, item -> 'dados', p_motivo);
  end loop;
  perform set_config('propostas.grupo', '', true);
  return query select * from public.propostas where grupo_id = p_grupo order by codigo;
end;
$$;
revoke all on function public.contrapropor_grupo(uuid, jsonb, text) from public, anon;
grant execute on function public.contrapropor_grupo(uuid, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------
-- Aceitar a contraproposta sem alterar: aprova na hora (a proposta inteira, se for conjunta)
-- ---------------------------------------------------------------------
create or replace function public.aceitar_contraproposta(p_id uuid) returns setof public.propostas
language plpgsql security definer set search_path = public as $$
declare
  v0 public.propostas;
  v  public.propostas;
begin
  select * into v0 from public.propostas where id = p_id;
  if not found or not public.acesso_pasta(v0.imobiliaria_id, v0.criado_por_id) then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
  for v in select * from public.propostas
            where (id = p_id or (v0.grupo_id is not null and grupo_id = v0.grupo_id)) and status <> 'cancelada'
            order by codigo for update loop
    if not public.acesso_pasta(v.imobiliaria_id, v.criado_por_id) then raise exception 'PROPOSTA_NAO_ENCONTRADA'; end if;
    if v.status <> 'devolvida' or v.contraproposta is null then raise exception 'SEM_CONTRAPROPOSTA'; end if;
    if v.series is distinct from v.contraproposta -> 'series' then
      raise exception 'CONTRAPROPOSTA_ALTERADA' using hint = 'A proposta foi alterada depois da contraproposta: envie para análise.';
    end if;
    if v.pasta_id is null then raise exception 'PASTA_OBRIGATORIA' using hint = 'Vincule a pasta do comprador antes de aceitar.'; end if;
  end loop;

  for v in select * from public.propostas
            where (id = p_id or (v0.grupo_id is not null and grupo_id = v0.grupo_id)) and status <> 'cancelada'
            order by codigo loop
    perform set_config('propostas.funcao', 'sim', true);
    update public.propostas set status = 'enviada', enviada_em = now(), motivo_analise = null where id = v.id;
    perform set_config('propostas.funcao', '', true);
    perform public.aprovar_proposta_interno(v.id, 'Contraproposta aceita (feita por ' || coalesce(v.contraproposta ->> 'por', 'equipe') || ')');
  end loop;
  return query select * from public.propostas
                where (id = p_id or (v0.grupo_id is not null and grupo_id = v0.grupo_id)) order by codigo;
end;
$$;
revoke all on function public.aceitar_contraproposta(uuid) from public, anon;
grant execute on function public.aceitar_contraproposta(uuid) to authenticated;

commit;

-- >>>>> 057_intermediacao
-- 057 — Instrumento de intermediação imobiliária como documento do contrato
-- (emitido em Contratos e assinado no mesmo envelope, entre a Carta Proposta e o Quadro Resumo).
begin;
alter table public.contratos drop constraint if exists contratos_documento_check;
alter table public.contratos add constraint contratos_documento_check
  check (documento in ('quadro_resumo', 'normas', 'carta_proposta', 'intermediacao'));
commit;

-- >>>>> 058_nome_proposta
-- 058 — Nome da proposta (da simulação), dado por quem cria, para achar rascunhos e tratativas.
-- Ex.: "Samer – Lote do Parque do Cerrado".
begin;
alter table public.propostas add column if not exists nome text;
alter table public.propostas drop constraint if exists propostas_nome_tamanho;
alter table public.propostas add constraint propostas_nome_tamanho check (nome is null or length(nome) <= 120);
commit;

-- >>>>> 059_tabelas_venda_editaveis
-- 059 — Tabelas de venda editáveis pelo administrador (Propostas › Parâmetros da proposta).
-- Salva as séries de uma tabela de uma vez (tudo ou nada), conferindo que os percentuais somam 100%.
begin;

create or replace function public.salvar_tabela_venda(p_tabela text, p_series jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_soma numeric;
  v_n int;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if not exists (select 1 from public.tabelas_venda where nome = p_tabela) then raise exception 'TABELA_NAO_ENCONTRADA'; end if;
  if jsonb_typeof(p_series) <> 'array' or jsonb_array_length(p_series) = 0 then raise exception 'SERIES_INVALIDAS'; end if;
  select sum((s ->> 'percentual')::numeric), count(*) into v_soma, v_n from jsonb_array_elements(p_series) s;
  if abs(v_soma - 1) > 0.000001 then
    raise exception 'TABELA_SOMA_INVALIDA' using hint = 'Os percentuais da tabela precisam somar 100% (hoje: ' || round(v_soma * 100, 4) || '%).';
  end if;
  if (select count(*) from jsonb_array_elements(p_series) s where s ->> 'periodicidade' = 'Financiamento') > 1 then
    raise exception 'TABELA_FINANCIAMENTO_DUPLICADO' using hint = 'A tabela só pode ter uma série de financiamento.';
  end if;

  delete from public.tabelas_series where tabela = p_tabela;
  insert into public.tabelas_series (tabela, ordem, rotulo, periodicidade, qtd, percentual, base, meses)
  select p_tabela, row_number() over (order by o), coalesce(nullif(trim(s ->> 'rotulo'), ''), s ->> 'periodicidade'), s ->> 'periodicidade',
         (s ->> 'qtd')::int, (s ->> 'percentual')::numeric, s ->> 'base', (s ->> 'meses')::int
    from jsonb_array_elements(p_series) with ordinality as x(s, o);
  return v_n;
end;
$$;
revoke all on function public.salvar_tabela_venda(text, jsonb) from public, anon;
grant execute on function public.salvar_tabela_venda(text, jsonb) to authenticated;

commit;

-- >>>>> 060_unidade_travada_por_processo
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

-- >>>>> 061_status_novos
-- 061 — Novos status da unidade no espelho (29/11/2026).
-- Fica em arquivo separado porque o Postgres só deixa usar um valor novo de enum depois de gravado.
--   proposta_enviada : proposta enviada (em análise, devolvida, contraproposta ou recusada)
--   proposta         : passa a se chamar "Proposta aprovada" (nada muda nas unidades que já estão nele)
--   confeccao        : contrato em confecção (a Sec. Vendas iniciou)
alter type public.status_unidade add value if not exists 'proposta_enviada' before 'proposta';
alter type public.status_unidade add value if not exists 'confeccao' after 'proposta';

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
