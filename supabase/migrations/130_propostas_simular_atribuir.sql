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
