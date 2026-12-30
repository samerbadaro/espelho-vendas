-- 082: fila de envio para a D4Sign. O resultado vem na mensagem do erro final ("RESULTADO: ...") e tudo é desfeito.
-- Precisa de uma pasta e de um usuário administrador.
do $$
declare pa uuid; adm uuid; a uuid; b uuid; c uuid; f envelope_fila; s jsonb; r text := ''; ok boolean; n int;
begin
  select id into pa from pastas limit 1;
  select user_id into adm from perfis where papel = 'admin' and user_id is not null limit 1;
  if pa is null or adm is null then raise exception 'RESULTADO: FALHOU (faltam dados para o teste)'; end if;
  update envelope_fila set situacao = 'retirado'; delete from d4sign_chamadas;
  update fila_d4sign_config set limite_hora = 10, hora_inicio = 0, hora_fim = 24, pausada = false, pausa_ate = null;
  insert into envelopes (pasta_id) values (pa) returning id into a;
  insert into envelopes (pasta_id) values (pa) returning id into b;
  insert into envelopes (pasta_id) values (pa) returning id into c;
  insert into envelope_fila (envelope_id, origem) values (a, 'x'); insert into envelope_fila (envelope_id, origem) values (b, 'x'); insert into envelope_fila (envelope_id, origem) values (c, 'x');

  select * into f from fila_d4sign_proximo(b);
  r := r || format(E'\n%s envio pela tela não fura a fila', case when f.envelope_id is null then 'OK    ' else 'FALHOU' end);
  select * into f from fila_d4sign_proximo();
  r := r || format(E'\n%s sai o primeiro da fila', case when f.envelope_id = a and f.situacao = 'enviando' then 'OK    ' else 'FALHOU' end);
  select count(*) into n from fila_d4sign_proximo();
  r := r || format(E'\n%s um envio por vez', case when n = 0 then 'OK    ' else 'FALHOU' end);
  update envelope_fila set situacao = 'enviado' where envelope_id = a;
  insert into d4sign_chamadas (etapa) select 't' from generate_series(1, 6);
  select count(*) into n from fila_d4sign_proximo();
  r := r || format(E'\n%s sem cota para o envio inteiro, espera', case when n = 0 then 'OK    ' else 'FALHOU' end);
  update envelope_fila set etapa = 'subiu' where envelope_id = b;
  select * into f from fila_d4sign_proximo();
  r := r || format(E'\n%s envio começado usa só o que falta', case when f.envelope_id = b then 'OK    ' else 'FALHOU' end);
  update envelope_fila set iniciado_em = now() - interval '11 minutes' where envelope_id = b;
  update d4sign_chamadas set em = now() - interval '61 minutes';
  select * into f from fila_d4sign_proximo();
  r := r || format(E'\n%s passada 1 hora, a cota volta e o interrompido vira erro', case when f.envelope_id = c and (select situacao from envelope_fila where envelope_id = b) = 'erro' then 'OK    ' else 'FALHOU' end);
  update envelope_fila set situacao = 'aguardando' where envelope_id = c;
  update fila_d4sign_config set pausa_ate = now() + interval '5 minutes';
  select count(*) into n from fila_d4sign_proximo();
  update fila_d4sign_config set pausa_ate = null, pausada = true;
  select n + count(*) into n from fila_d4sign_proximo();
  r := r || format(E'\n%s respeita a pausa', case when n = 0 then 'OK    ' else 'FALHOU' end);
  n := extract(hour from now() at time zone 'America/Sao_Paulo');
  update fila_d4sign_config set pausada = false, hora_inicio = case when n < 12 then 22 else 0 end, hora_fim = case when n < 12 then 23 else 1 end;
  select count(*) into n from fila_d4sign_proximo();
  r := r || format(E'\n%s fora do horário não sai sozinho', case when n = 0 then 'OK    ' else 'FALHOU' end);
  select * into f from fila_d4sign_proximo(c);
  r := r || format(E'\n%s fora do horário, pedido na tela sai', case when f.envelope_id = c then 'OK    ' else 'FALHOU' end);
  update envelope_fila set situacao = 'aguardando' where envelope_id in (a, c);
  update envelopes set status = 'cancelado' where id = a;
  perform fila_d4sign_proximo();
  r := r || format(E'\n%s envelope cancelado sai da fila', case when (select situacao from envelope_fila where envelope_id = a) = 'retirado' then 'OK    ' else 'FALHOU' end);

  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '{}', true);
  begin perform fila_d4sign_situacao(); ok := false; exception when others then ok := sqlerrm like '%SEM_PERMISSAO%'; end;
  begin perform fila_d4sign_mudar(c, 'tirar'); ok := false; exception when others then ok := ok and sqlerrm like '%SEM_PERMISSAO%'; end;
  begin perform fila_d4sign_configurar(10, 7, 22, false); ok := false; exception when others then ok := ok and sqlerrm like '%SEM_PERMISSAO%'; end;
  r := r || format(E'\n%s só a equipe vê e muda a fila', case when ok then 'OK    ' else 'FALHOU' end);
  perform set_config('request.jwt.claim.sub', adm::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  update envelope_fila set situacao = 'aguardando' where envelope_id = b;
  perform fila_d4sign_mudar(c, 'frente'); s := fila_d4sign_situacao();
  r := r || format(E'\n%s passa para a frente', case when s #>> '{itens,0,envelope}' = c::text and jsonb_array_length(s -> 'itens') = 2 then 'OK    ' else 'FALHOU' end);
  perform fila_d4sign_mudar(c, 'tirar'); s := fila_d4sign_situacao();
  r := r || format(E'\n%s tira da fila', case when jsonb_array_length(s -> 'itens') = 1 then 'OK    ' else 'FALHOU' end);
  perform fila_d4sign_configurar(20, 8, 20, true); s := fila_d4sign_situacao();
  r := r || format(E'\n%s administrador muda o limite', case when s #>> '{config,limite_hora}' = '20' then 'OK    ' else 'FALHOU' end);
  r := r || format(E'\n%s segurança das funções e tabelas', case when not has_function_privilege('authenticated', 'public.fila_d4sign_proximo(uuid)', 'execute')
    and has_function_privilege('service_role', 'public.fila_d4sign_proximo(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.fila_d4sign_situacao()', 'execute') and not has_function_privilege('anon', 'public.fila_d4sign_mudar(uuid,text)', 'execute')
    and not has_function_privilege('anon', 'public.fila_d4sign_configurar(int,int,int,boolean)', 'execute')
    and not has_table_privilege('authenticated', 'public.envelope_fila', 'insert, update, delete') and not has_table_privilege('authenticated', 'public.d4sign_chamadas', 'select')
    and not has_table_privilege('anon', 'public.envelope_fila', 'select') then 'OK    ' else 'FALHOU' end);
  raise exception 'RESULTADO:%', r;
end $$;
