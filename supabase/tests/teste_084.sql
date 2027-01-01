-- 084: parcela de sinal sem destaque de comissão. Resultado na mensagem do erro final; tudo é desfeito.
do $$
declare
  adm uuid; pa uuid; u unidades; preco numeric; com numeric; pct numeric; ps numeric; par numeric; r text := ''; a jsonb; b jsonb; d jsonb; p propostas; x propostas;
  s1 jsonb; s2 jsonb;
begin
  select user_id into adm from perfis where papel = 'admin' limit 1;
  select id into pa from pastas where status not in ('cancelada', 'devolucao_pix') and not exists (select 1 from negociacoes n where n.pasta_id = pastas.id and n.ativa) limit 1;
  select * into u from unidades un where status = 'disponivel' and tabela is not null and preco_tabela_unidade(id) is not null and not exists (select 1 from negociacoes n where n.unidade_id = un.id and n.ativa) and not exists (select 1 from propostas pr where pr.unidade_id = un.id) limit 1;
  if adm is null or pa is null or u.id is null then raise exception 'RESULTADO: FALHOU (faltam dados para o teste)'; end if;
  alter table pastas disable trigger user; update pastas set status = 'aprovada' where id = pa; alter table pastas enable trigger user;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  preco := preco_tabela_unidade(u.id);
  select parte_sinal, comissao_pct + coalesce(coordenacao_pct, 0) into ps, pct from comercial where id = 1;
  com := preco * pct;
  par := round(com / ps / 2 * 1.05, 2);  -- 2 parcelas iguais cobrem a comissão com folga de 5%; uma só não cobre
  s1 := jsonb_build_array(jsonb_build_object('qtd', 2, 'periodicidade', 'Sinal', 'vencimento', current_date + 5, 'valor', par),
        jsonb_build_object('qtd', 1, 'periodicidade', 'Unica', 'vencimento', current_date + 6, 'valor', round(preco - 2 * par, 2)));
  s2 := jsonb_set(s1, '{0,sem_comissao}', '[1]');
  a := pv_proposta(u.id, s1); b := pv_proposta(u.id, s2); d := pv_proposta(u.id, jsonb_set(s1, '{0,sem_comissao}', '[]'));
  r := r || format(E'\n%s sem a marca, cobre a comissão como antes', case when (a ->> 'comissao_coberta')::boolean and (a ->> 'sinal')::numeric = 2 * par and a = d then 'OK    ' else 'FALHOU' end);
  r := r || format(E'\n%s parcela marcada não conta para cobrir', case when not (b ->> 'comissao_coberta')::boolean and (b ->> 'sinal')::numeric = par then 'OK    ' else 'FALHOU' end);
  r := r || format(E'\n%s comissão total, valor e PV não mudam', case when (a - 'sinal' - 'comissao_coberta') = (b - 'sinal' - 'comissao_coberta') then 'OK    ' else 'FALHOU' end);
  update comercial set alcada_automatica = true, alcada_auto_pv = 1 where id = 1;
  insert into propostas (unidade_id, pasta_id, series, resumo) values (u.id, pa, s2, '{}') returning * into p;
  p := enviar_proposta(p.id);
  r := r || format(E'\n%s marcada e sem cobrir: não aprova sozinha (%s, %s)', case when p.status = 'enviada' and p.alcada <> 'automatica' then 'OK    ' else 'FALHOU' end, p.status, p.alcada);
  r := r || format(E'\n%s a marca fica gravada na proposta', case when p.series -> 0 -> 'sem_comissao' = '[1]' then 'OK    ' else 'FALHOU' end);
  perform analisar_proposta(p.id, 'cancelada', 'teste');
  perform alterar_status(p_unidade_id => u.id, p_status => 'disponivel', p_versao => (select versao from unidades where id = u.id), p_motivo => 'teste');
  insert into propostas (unidade_id, pasta_id, series, resumo) values (u.id, pa, s1, '{}') returning * into x;
  x := enviar_proposta(x.id);
  r := r || format(E'\n%s sem marca e cobrindo: aprova sozinha (%s, %s)', case when x.alcada = 'automatica' then 'OK    ' else 'FALHOU' end, x.status, x.alcada);
  r := r || format(E'\n%s visitante não executa pv_proposta', case when not has_function_privilege('anon', 'public.pv_proposta(uuid,jsonb,numeric)', 'execute') then 'OK    ' else 'FALHOU' end);
  raise exception 'RESULTADO:%', r;
end $$;
