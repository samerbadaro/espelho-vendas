-- Atribuir proposta e reabrir proposta aprovada (rodar depois do teste_071)
\set ON_ERROR_STOP 0
do $$ begin
  raise notice '%  Gatilho de atribuição fechado para usuários', case when not has_function_privilege('authenticated', 'public.propostas_zz_atribuicao()', 'execute') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Visitante não atribui nem reabre', case when not has_function_privilege('anon', 'public.atribuir_proposta(uuid,uuid,uuid)', 'execute')
    and not has_function_privilege('anon', 'public.reabrir_proposta(uuid,text)', 'execute') then 'OK    ' else 'FALHOU' end;
end $$;

-- Atribuição: simulação do administrador passa para uma imobiliária / corretor
do $$
declare
  adm uuid := '00000000-0000-0000-0000-00000000000a';
  cor uuid; imob uuid; outra uuid; u uuid; p propostas; vista int; gestor uuid;
begin
  select user_id, imobiliaria_id into cor, imob from perfis where papel = 'corretor' and imobiliaria_id is not null limit 1;
  select id into outra from imobiliarias where id <> imob limit 1;
  select user_id into gestor from perfis where papel = 'imobiliaria' and imobiliaria_id = imob limit 1;
  select id into u from unidades where status = 'disponivel' order by numero limit 1;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  insert into propostas (unidade_id, imobiliaria_id) values (u, null) returning * into p;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', cor::text, true);
  select count(*) into vista from propostas where id = p.id;
  raise notice '%  Antes da atribuição o corretor não vê a simulação do administrador', case when vista = 0 then 'OK    ' else 'FALHOU' end;
  begin perform atribuir_proposta(p.id, imob, cor); raise notice 'FALHOU  corretor atribuiu proposta';
  exception when others then raise notice '%  Corretor não atribui (%)', case when sqlerrm = 'SEM_PERMISSAO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;

  perform set_config('request.jwt.claim.sub', adm::text, true);
  begin perform atribuir_proposta(p.id, outra, cor); raise notice 'FALHOU  aceitou corretor de outra imobiliária';
  exception when others then raise notice '%  Corretor precisa ser da imobiliária escolhida (%)', case when sqlerrm = 'CORRETOR_INVALIDO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  p := atribuir_proposta(p.id, imob, cor);
  raise notice '%  Atribuída: imobiliária e corretor gravados, nome do corretor na lista', case when p.imobiliaria_id = imob and p.criado_por_id = cor and p.criado_por_nome is not null then 'OK    ' else 'FALHOU' end;
  raise notice '%  Histórico registra a atribuição', case when exists (select 1 from historico_propostas where proposta_id = p.id and acao = 'Proposta atribuída' and detalhes ? 'atribuicao') then 'OK    ' else 'FALHOU' end;

  perform set_config('request.jwt.claim.sub', cor::text, true);
  select count(*) into vista from propostas where id = p.id;
  raise notice '%  O corretor passa a ver a proposta', case when vista = 1 then 'OK    ' else 'FALHOU' end;
  if gestor is not null then
    perform set_config('request.jwt.claim.sub', gestor::text, true);
    select count(*) into vista from propostas where id = p.id;
    raise notice '%  A imobiliária (gestor) também vê', case when vista = 1 then 'OK    ' else 'FALHOU' end;
  end if;

  -- só a imobiliária, sem corretor
  perform set_config('request.jwt.claim.sub', adm::text, true);
  p := atribuir_proposta(p.id, imob, null);
  raise notice '%  Atribuída só à imobiliária: fica sem corretor', case when p.imobiliaria_id = imob and p.criado_por_id is null then 'OK    ' else 'FALHOU' end;
  perform set_config('request.jwt.claim.sub', cor::text, true);
  select count(*) into vista from propostas where id = p.id;
  raise notice '%  Sem corretor, o corretor deixa de ver', case when vista = 0 then 'OK    ' else 'FALHOU' end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  delete from historico_propostas where proposta_id = p.id;
  delete from propostas where id = p.id;
end $$;

-- Reabrir proposta aprovada
do $$
declare
  adm uuid := '00000000-0000-0000-0000-00000000000a';
  p propostas; pa pastas; u unidades; st text; vendas uuid; c uuid;
begin
  select * into pa from pastas where status not in ('cancelada', 'devolucao_pix')
     and not exists (select 1 from negociacoes n where n.pasta_id = pastas.id and n.ativa) order by (status = 'aprovada') desc limit 1;
  if pa.id is not null and pa.status <> 'aprovada' then
    alter table pastas disable trigger user; update pastas set status = 'aprovada' where id = pa.id; alter table pastas enable trigger user;
  end if;
  select * into u from unidades where status = 'disponivel' and not exists (select 1 from negociacoes n where n.unidade_id = unidades.id and n.ativa) order by numero desc limit 1;
  if pa.id is null or u.id is null then raise notice 'OK      (sem pasta aprovada livre para testar)'; return; end if;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  insert into propostas (unidade_id, pasta_id, series, resumo)
  values (u.id, pa.id, jsonb_build_array(jsonb_build_object('qtd', 1, 'periodicidade', 'Unica', 'vencimento', current_date + 5, 'valor', 500000)),
          jsonb_build_object('total', 500000, 'pv_pct', 100)) returning * into p;
  perform set_config('propostas.funcao', 'sim', true);
  update propostas set status = 'enviada', enviada_em = now(), alcada = 'admin' where id = p.id;
  perform set_config('propostas.funcao', '', true);
  p := aprovar_proposta_interno(p.id, 'teste');
  perform confeccao_interno(p.id);
  insert into contratos (pasta_id, proposta_id, documento, nome, caminho) values (pa.id, p.id, 'quadro_resumo', 'Teste', pa.id || '/qr.pdf') returning id into c;
  insert into pagamento_contrato (proposta_id, pasta_id, conferido_em, conferido_por) values (p.id, pa.id, now(), 'teste');
  raise notice 'info: proposta % aprovada, unidade %', p.status, (select status from unidades where id = u.id);

  select user_id into vendas from perfis where papel = 'vendas' limit 1;
  if vendas is not null then
    perform set_config('request.jwt.claim.sub', vendas::text, true);
    begin perform reabrir_proposta(p.id, 'Ajuste'); raise notice 'FALHOU  Sec. Vendas reabriu';
    exception when others then raise notice '%  Só o administrador reabre (%)', case when sqlerrm = 'SEM_PERMISSAO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  end if;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  begin perform reabrir_proposta(p.id, ' '); raise notice 'FALHOU  reabriu sem motivo';
  exception when others then raise notice '%  Reabrir exige motivo', case when sqlerrm = 'MOTIVO_OBRIGATORIO' then 'OK    ' else 'FALHOU' end; end;

  -- envelope enviado bloqueia
  insert into envelopes (pasta_id, proposta_id, status) values (pa.id, p.id, 'enviado');
  begin perform reabrir_proposta(p.id, 'Ajuste'); raise notice 'FALHOU  reabriu com contrato enviado';
  exception when others then raise notice '%  Contrato enviado para assinatura impede a alteração (%)', case when sqlerrm = 'CONTRATO_ENVIADO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  delete from envelopes where proposta_id = p.id;

  p := reabrir_proposta(p.id, 'Cliente pediu outra data de vencimento');
  select status into st from unidades where id = u.id;
  raise notice '%  Reaberta: proposta "Devolvida", unidade volta para "Proposta enviada" (%)', case when p.status = 'devolvida' and st = 'proposta_enviada' then 'OK    ' else 'FALHOU' end, st;
  raise notice '%  Minuta emitida cancelada', case when (select cancelado_em from contratos where id = c) is not null then 'OK    ' else 'FALHOU' end;
  raise notice '%  Conferência do pagamento desfeita', case when (select conferido_em from pagamento_contrato where proposta_id = p.id) is null then 'OK    ' else 'FALHOU' end;
  raise notice '%  Histórico da proposta e da pasta registram a reabertura', case when exists (select 1 from historico_propostas where proposta_id = p.id and acao = 'Aprovação desfeita para alterar a proposta')
    and exists (select 1 from historico_pastas where pasta_id = pa.id and acao = 'Proposta reaberta para alteração') then 'OK    ' else 'FALHOU' end;

  -- o administrador altera o fluxo e a proposta volta a ser aprovada
  update propostas set series = jsonb_build_array(jsonb_build_object('qtd', 1, 'periodicidade', 'Unica', 'vencimento', current_date + 10, 'valor', 510000)),
                       resumo = jsonb_build_object('total', 510000, 'pv_pct', 101) where id = p.id;
  perform set_config('propostas.funcao', 'sim', true);
  update propostas set status = 'enviada', enviada_em = now() where id = p.id;
  perform set_config('propostas.funcao', '', true);
  p := aprovar_proposta_interno(p.id, 'teste');
  raise notice '%  Alterada e aprovada de novo: unidade em "Proposta aprovada" com o novo valor', case when p.status = 'aprovada'
    and (select status from unidades where id = u.id) = 'proposta'
    and (select valor_venda from negociacoes where unidade_id = u.id and ativa) = 510000 then 'OK    ' else 'FALHOU' end;

  begin perform reabrir_proposta(p.id, 'x'); perform reabrir_proposta(p.id, 'x'); raise notice 'FALHOU  reabriu proposta que não está aprovada';
  exception when others then raise notice '%  Só reabre proposta aprovada', case when sqlerrm = 'PROPOSTA_NAO_APROVADA' then 'OK    ' else 'FALHOU' end; end;
  raise exception 'desfazer';
exception when others then
  if sqlerrm <> 'desfazer' then raise notice 'FALHOU  erro inesperado: %', sqlerrm; end if;
end $$;
