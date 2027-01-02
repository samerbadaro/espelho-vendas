-- 085: envio interrompido continua sozinho e pode ser cancelado. O resultado vem na mensagem do erro final ("RESULTADO: ...") e tudo é desfeito.
-- Precisa de uma pasta e de um usuário administrador.
do $$
declare pa uuid; adm uuid; a uuid; b uuid; f envelope_fila; r text := ''; ok boolean; t int;
begin
  select id into pa from pastas limit 1;
  select user_id into adm from perfis where papel = 'admin' and user_id is not null limit 1;
  if pa is null or adm is null then raise exception 'RESULTADO: FALHOU (faltam dados para o teste)'; end if;
  update envelope_fila set situacao = 'retirado'; delete from d4sign_chamadas;
  update fila_d4sign_config set limite_hora = 10, hora_inicio = 0, hora_fim = 24, pausada = false, pausa_ate = null;
  insert into envelopes (pasta_id) values (pa) returning id into a;
  insert into envelopes (pasta_id) values (pa) returning id into b;
  insert into envelope_fila (envelope_id, origem) values (a, 'x'); insert into envelope_fila (envelope_id, origem) values (b, 'x');
  perform set_config('request.jwt.claim.sub', adm::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);

  select * into f from fila_d4sign_proximo(); t := f.tentativa;
  update envelope_fila set passo = 'subir', batimento = now() - interval '2 minutes' where envelope_id = a;
  select * into f from fila_d4sign_proximo();
  r := r || format(E'\n%s com sinal há 2 minutos, não mexe', case when f.envelope_id is null and (select situacao from envelope_fila where envelope_id = a) = 'enviando' then 'OK    ' else 'FALHOU' end);
  update envelope_fila set batimento = now() - interval '4 minutes' where envelope_id = a;
  select * into f from fila_d4sign_proximo();
  r := r || format(E'\n%s sem sinal há 4 minutos, retoma o mesmo envelope', case when f.envelope_id = a and f.tentativa = t + 1 and f.passo = 'subir' and f.interrupcoes = 1 then 'OK    ' else 'FALHOU' end);
  update envelope_fila set batimento = now() - interval '4 minutes' where envelope_id = a; perform fila_d4sign_proximo();
  update envelope_fila set batimento = now() - interval '4 minutes' where envelope_id = a;
  select * into f from fila_d4sign_proximo();
  r := r || format(E'\n%s na 3a interrupção vira erro, diz o passo e a fila anda', case when f.envelope_id = b and (select situacao = 'erro' and erro like '%subir o arquivo%' from envelope_fila where envelope_id = a) then 'OK    ' else 'FALHOU' end);

  update envelope_fila set passo = 'assinantes' where envelope_id = b;
  perform fila_d4sign_mudar(b, 'tirar');
  r := r || format(E'\n%s cancela durante o envio e registra no histórico', case when (select situacao from envelope_fila where envelope_id = b) = 'retirado'
    and exists (select 1 from historico_pastas where pasta_id = pa and acao = 'Envio para a D4Sign cancelado no meio' and detalhes ->> 'passo' = 'assinantes') then 'OK    ' else 'FALHOU' end);
  update envelope_fila set situacao = 'enviando', passo = 'enviar', batimento = now() where envelope_id = b;
  begin perform fila_d4sign_mudar(b, 'tirar'); ok := false; exception when others then ok := sqlerrm like '%ENVIO_NO_FIM%'; end;
  update envelope_fila set batimento = now() - interval '4 minutes' where envelope_id = b;
  perform fila_d4sign_mudar(b, 'tirar');
  r := r || format(E'\n%s último passo: recusa enquanto ativo, aceita se travou', case when ok and (select situacao from envelope_fila where envelope_id = b) = 'retirado' then 'OK    ' else 'FALHOU' end);

  -- envio travado pela versão anterior do servidor (sem passo)
  update envelope_fila set situacao = 'enviando', passo = null, batimento = null, iniciado_em = now() - interval '5 minutes' where envelope_id = b;
  perform fila_d4sign_proximo();
  ok := (select situacao from envelope_fila where envelope_id = b) = 'enviando';
  perform fila_d4sign_mudar(b, 'tirar');
  ok := ok and (select situacao from envelope_fila where envelope_id = b) = 'retirado';
  update envelope_fila set situacao = 'enviando', iniciado_em = now() - interval '11 minutes' where envelope_id = b;
  perform fila_d4sign_proximo();
  r := r || format(E'\n%s travado na versão anterior: dá para cancelar e não repete sozinho', case when ok and (select situacao from envelope_fila where envelope_id = b) = 'erro' then 'OK    ' else 'FALHOU' end);

  update envelope_fila set situacao = 'enviando' where envelope_id = b;
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '{}', true);
  begin perform fila_d4sign_mudar(b, 'tirar'); ok := false; exception when others then ok := sqlerrm like '%SEM_PERMISSAO%'; end;
  r := r || format(E'\n%s segurança das funções', case when ok and not has_function_privilege('authenticated', 'public.fila_d4sign_proximo(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.fila_d4sign_proximo(uuid)', 'execute') and has_function_privilege('service_role', 'public.fila_d4sign_proximo(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.fila_d4sign_mudar(uuid,text)', 'execute') and has_function_privilege('authenticated', 'public.fila_d4sign_mudar(uuid,text)', 'execute') then 'OK    ' else 'FALHOU' end);
  raise exception 'RESULTADO:%', r;
end $$;
