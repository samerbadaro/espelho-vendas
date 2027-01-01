-- 144: parcela de sinal sem destaque de comissão (no Duo Haus, 084). Resultado na mensagem do erro final; tudo é desfeito.
do $$
declare
  adm uuid; inc uuid; pa uuid; u unidades; c comercial; preco numeric; pct numeric; par numeric; r text := ''; a jsonb; b jsonb; d jsonb; l jsonb; p propostas; x propostas;
  s1 jsonb; s2 jsonb;
begin
  select un.* into u from unidades un join empreendimentos e on e.id = un.empreendimento_id
   where un.status = 'disponivel' and e.tipo <> 'horizontal' and preco_tabela_unidade(un.id, tabela_vigente(e.id)) is not null
     and exists (select 1 from pastas pt where pt.empreendimento_id = e.id)
     and not exists (select 1 from negociacoes n where n.unidade_id = un.id and n.ativa) and not exists (select 1 from propostas pr where pr.unidade_id = un.id) limit 1;
  select incorporadora_id into inc from empreendimentos where id = u.empreendimento_id;
  select user_id into adm from vinculos where incorporadora_id = inc and papel = 'admin' limit 1;
  select id into pa from pastas where empreendimento_id = u.empreendimento_id and status not in ('cancelada', 'devolucao_pix')
     and not exists (select 1 from negociacoes n where n.pasta_id = pastas.id and n.ativa) limit 1;
  if adm is null or pa is null or u.id is null then raise exception 'RESULTADO: FALHOU (faltam dados: admin %, pasta %, unidade %)', adm, pa, u.id; end if;
  alter table pastas disable trigger user; update pastas set status = 'aprovada' where id = pa; alter table pastas enable trigger user;
  update comercial set comissao_meses_max = null, alcada_automatica = true, alcada_auto_pv = 1, alcada_vendas_pv = 1 where empreendimento_id = u.empreendimento_id;
  c := comercial_de(u.empreendimento_id);
  perform set_config('request.jwt.claim.sub', adm::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-empreendimento', (select slug from empreendimentos where id = u.empreendimento_id), 'x-incorporadora', (select slug from incorporadoras where id = inc))::text, true);
  preco := preco_tabela_unidade(u.id, tabela_vigente(u.empreendimento_id));
  pct := c.comissao_pct + case when c.coordenacao_modo = 'destaque' then coalesce(c.coordenacao_pct, 0) else 0 end;
  par := round(preco * pct / c.parte_sinal / 2 * 1.05, 2);  -- 2 parcelas iguais cobrem a comissão com folga de 5%; uma só não cobre
  s1 := jsonb_build_array(jsonb_build_object('qtd', 2, 'periodicidade', 'Sinal', 'vencimento', current_date + 5, 'valor', par),
        jsonb_build_object('qtd', 1, 'periodicidade', 'Unica', 'vencimento', current_date + 6, 'valor', round(preco - 2 * par, 2)));
  s2 := jsonb_set(s1, '{0,sem_comissao}', '[1]');
  a := pv_proposta(u.id, s1); b := pv_proposta(u.id, s2); d := pv_proposta(u.id, jsonb_set(s1, '{0,sem_comissao}', '[]'));
  r := r || format(E'\n%s sem a marca, cobre a comissão como antes', case when (a ->> 'comissao_coberta')::boolean and (a ->> 'sinal')::numeric = 2 * par and a = d then 'OK    ' else 'FALHOU' end);
  r := r || format(E'\n%s parcela marcada não conta para cobrir', case when not (b ->> 'comissao_coberta')::boolean and (b ->> 'sinal')::numeric = par then 'OK    ' else 'FALHOU' end);
  r := r || format(E'\n%s comissão total, valor e PV não mudam', case when (a - 'sinal' - 'comissao_coberta') = (b - 'sinal' - 'comissao_coberta') then 'OK    ' else 'FALHOU' end);
  insert into propostas (empreendimento_id, unidade_id, pasta_id, series, resumo) values (u.empreendimento_id, u.id, pa, s2, '{}') returning * into p;
  -- regra dos lotes: a mesma proposta, com e sem a marca
  l := regras_proposta_lote(p.id);
  update propostas set series = s1 where id = p.id; a := regras_proposta_lote(p.id); update propostas set series = s2 where id = p.id;
  r := r || format(E'\n%s lotes: a marca tira a cobertura e o sinal do plano não muda', case when (a ->> 'comissao_coberta')::boolean and not (l ->> 'comissao_coberta')::boolean and a ->> 'sinal' = l ->> 'sinal' then 'OK    ' else 'FALHOU' end);
  p := enviar_proposta(p.id);
  r := r || format(E'\n%s marcada e sem cobrir: não aprova sozinha (%s, %s)', case when p.status = 'enviada' and p.alcada <> 'automatica' then 'OK    ' else 'FALHOU' end, p.status, p.alcada);
  r := r || format(E'\n%s a marca fica gravada na proposta', case when p.series -> 0 -> 'sem_comissao' = '[1]' then 'OK    ' else 'FALHOU' end);
  perform analisar_proposta(p.id, 'cancelada', 'teste');
  perform alterar_status(p_unidade_id => u.id, p_status => 'disponivel', p_versao => (select versao from unidades where id = u.id), p_motivo => 'teste');
  insert into propostas (empreendimento_id, unidade_id, pasta_id, series, resumo) values (u.empreendimento_id, u.id, pa, s1, '{}') returning * into x;
  x := enviar_proposta(x.id);
  r := r || format(E'\n%s sem marca e cobrindo: aprova sozinha (%s, %s)', case when x.alcada = 'automatica' then 'OK    ' else 'FALHOU' end, x.status, x.alcada);
  r := r || format(E'\n%s visitante não executa pv_proposta, e ninguém de fora executa a regra dos lotes', case when not has_function_privilege('anon', 'public.pv_proposta(uuid,jsonb,numeric,uuid,date)', 'execute')
    and not has_function_privilege('authenticated', 'public.regras_proposta_lote(uuid)', 'execute') then 'OK    ' else 'FALHOU' end);
  raise exception 'RESULTADO:%', r;
end $$;
