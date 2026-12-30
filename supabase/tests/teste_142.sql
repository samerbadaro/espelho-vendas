-- Testes da 142 (reabrir proposta cancelada). Veio do Duo Haus (083). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
-- base de testes (usuários, imobiliárias A e B e pastas) sem mostrar o resultado dela
\o /dev/null
\ir testes_pastas.sql
\o
\pset tuples_only off
\set QUIET off
reset role;
select set_config('request.jwt.claim.sub', '', false);
do $$
declare
  adm uuid; pa uuid; pb uuid; u1 uuid; u2 uuid; a propostas; b propostas; c propostas; g uuid := gen_random_uuid(); r text := ''; ok boolean; st text;
  s jsonb := jsonb_build_array(jsonb_build_object('qtd', 1, 'periodicidade', 'Unica', 'vencimento', current_date + 5, 'valor', 400000));
begin
  select user_id into adm from perfis where papel = 'admin' limit 1;
  select id into pa from pastas where status not in ('cancelada', 'devolucao_pix') and not exists (select 1 from negociacoes n where n.pasta_id = pastas.id and n.ativa) limit 1;
  select id into u1 from unidades un where status = 'disponivel' and not exists (select 1 from negociacoes n where n.unidade_id = un.id and n.ativa) and not exists (select 1 from propostas p where p.unidade_id = un.id) limit 1;
  select id into u2 from unidades un where status = 'disponivel' and id <> u1 and not exists (select 1 from negociacoes n where n.unidade_id = un.id and n.ativa) and not exists (select 1 from propostas p where p.unidade_id = un.id) limit 1;
  if adm is null or pa is null or u2 is null then raise exception 'RESULTADO: FALHOU (faltam dados para o teste)'; end if;
  alter table pastas disable trigger user; update pastas set status = 'aprovada' where id = pa; alter table pastas enable trigger user;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);

  -- aprovada, em confecção, contrato cancelado: a unidade continua com o cliente
  insert into propostas (unidade_id, pasta_id, series, resumo) values (u1, pa, s, '{"total":400000,"pv_pct":100}') returning * into a;
  begin perform reabrir_proposta_cancelada(a.id, 'x'); ok := false; exception when others then ok := sqlerrm = 'PROPOSTA_NAO_CANCELADA'; end;
  r := r || format(E'\n%s só reabre proposta cancelada', case when ok then 'OK    ' else 'FALHOU' end);
  perform aprovar_proposta_interno(a.id, 'teste'); perform confeccao_interno(a.id); perform conferir_pagamento(a.id, '[]', true);
  perform cancelar_contrato(a.id, 'desistiu');
  begin perform reabrir_proposta_cancelada(a.id, ' '); ok := false; exception when others then ok := sqlerrm = 'MOTIVO_OBRIGATORIO'; end;
  r := r || format(E'\n%s exige o motivo', case when ok then 'OK    ' else 'FALHOU' end);
  a := reabrir_proposta_cancelada(a.id, 'cliente voltou');
  select status into st from unidades where id = u1;
  r := r || format(E'\n%s contrato cancelado: proposta "Devolvida" e unidade em "Proposta enviada" (%s / %s)', case when a.status = 'devolvida' and st = 'proposta_enviada' and a.contrato_cancelado_em is null
    and not exists (select 1 from pagamento_contrato where proposta_id = a.id and conferido_em is not null) then 'OK    ' else 'FALHOU' end, a.status, st);
  perform set_config('propostas.funcao', 'sim', true); update propostas set status = 'enviada' where id = a.id; perform set_config('propostas.funcao', '', true);
  a := aprovar_proposta_interno(a.id, 'teste');
  r := r || format(E'\n%s depois de reaberta, segue até a aprovação', case when a.status = 'aprovada' and (select status from unidades where id = u1) = 'proposta' then 'OK    ' else 'FALHOU' end);

  -- cancelada e unidade ocupada por outra proposta da mesma pasta: não derruba a outra
  -- (proposta nova em unidade já com proposta só existe em dado anterior à regra da 119: a trava sai só neste teste)
  alter table propostas disable trigger propostas_unidade_livre;
  perform analisar_proposta(a.id, 'cancelada', 'troca');
  insert into propostas (unidade_id, pasta_id, series, resumo) values (u1, pa, s, '{"total":400000,"pv_pct":100}') returning * into b;
  perform aprovar_proposta_interno(b.id, 'teste');
  a := reabrir_proposta_cancelada(a.id, 'voltou');
  r := r || format(E'\n%s com outra proposta aprovada na unidade: volta rascunho e não mexe nela', case when a.status = 'rascunho' and (select status from unidades where id = u1) = 'proposta'
    and (select status from propostas where id = b.id) = 'aprovada' then 'OK    ' else 'FALHOU' end);
  perform analisar_proposta(b.id, 'cancelada', 'fim'); perform analisar_proposta(a.id, 'cancelada', 'fim');
  perform alterar_status(p_unidade_id => u1, p_status => 'disponivel', p_versao => (select versao from unidades where id = u1), p_motivo => 'teste');
  a := reabrir_proposta_cancelada(a.id, 'voltou');
  r := r || format(E'\n%s unidade liberada: volta rascunho e a unidade continua disponível', case when a.status = 'rascunho' and (select status from unidades where id = u1) = 'disponivel' then 'OK    ' else 'FALHOU' end);

  -- contrato assinado e depois cancelado
  perform analisar_proposta(a.id, 'cancelada', 'fim');
  insert into envelopes (pasta_id, proposta_id, status) values (pa, a.id, 'assinado');
  begin perform reabrir_proposta_cancelada(a.id, 'x'); ok := false; exception when others then ok := sqlerrm = 'CONTRATO_JA_ASSINADO'; end;
  r := r || format(E'\n%s contrato já assinado não reabre', case when ok then 'OK    ' else 'FALHOU' end);

  -- conjunta (as horas de cancelamento são fixadas aqui porque now() não muda dentro do teste)
  insert into propostas (unidade_id, pasta_id, grupo_id, series, resumo) values (u1, pa, g, s, '{"total":400000}') returning * into b;
  insert into propostas (unidade_id, pasta_id, grupo_id, series, resumo) values (u2, pa, g, s, '{"total":400000}') returning * into c;
  insert into propostas (unidade_id, pasta_id, grupo_id, series, resumo) values (u2, pa, g, s, '{"total":400000}') returning * into a;
  perform set_config('propostas.funcao', 'sim', true);
  update propostas set status = 'cancelada', analisada_em = now() - interval '1 day' where id = a.id;
  update propostas set status = 'cancelada', analisada_em = now() - interval '1 hour' where id in (b.id, c.id);
  perform set_config('propostas.funcao', '', true);
  b := reabrir_proposta_cancelada(b.id, 'voltou');
  r := r || format(E'\n%s conjunta volta junta, sem a unidade retirada antes', case when b.status = 'rascunho' and b.grupo_id = g and (select status = 'rascunho' and grupo_id = g from propostas where id = c.id)
    and (select status from propostas where id = a.id) = 'cancelada' then 'OK    ' else 'FALHOU' end);
  a := reabrir_proposta_cancelada(a.id, 'voltou');
  r := r || format(E'\n%s unidade cancelada sozinha volta como proposta separada', case when a.status = 'rascunho' and a.grupo_id is null and (select count(*) from propostas where grupo_id = g) = 2 then 'OK    ' else 'FALHOU' end);
  r := r || format(E'\n%s fica no histórico', case when exists (select 1 from historico_propostas where proposta_id = a.id and acao = 'Proposta cancelada reaberta') then 'OK    ' else 'FALHOU' end);

  perform analisar_proposta(a.id, 'cancelada', 'fim');
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '{}', true);
  begin perform reabrir_proposta_cancelada(a.id, 'x'); ok := false; exception when others then ok := sqlerrm like '%SEM_PERMISSAO%'; end;
  r := r || format(E'\n%s só a equipe reabre', case when ok and not has_function_privilege('anon', 'public.reabrir_proposta_cancelada(uuid,text)', 'execute') then 'OK    ' else 'FALHOU' end);
  -- outra incorporadora, com administrador próprio
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '{}', true);
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000001401', 'adm-b@140');
  insert into vinculos (user_id, email, nome, papel, incorporadora_id) values ('00000000-0000-0000-0000-000000001401', 'adm-b@140', 'Adm B', 'admin', console_salvar_incorporadora('beta140', 'Beta 140'));
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000001401', true);
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001401","role":"authenticated"}', true);
  begin perform reabrir_proposta_cancelada(a.id, 'x'); ok := false; exception when others then ok := sqlerrm like '%SEM_PERMISSAO%'; end;
  r := r || format(E'\n%s outra incorporadora não reabre', case when ok then 'OK    ' else 'FALHOU' end);
  raise exception 'RESULTADO:%', r;
end $$;
