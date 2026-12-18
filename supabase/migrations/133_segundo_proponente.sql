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
