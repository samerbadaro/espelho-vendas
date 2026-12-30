-- Testes da 141 (fila de envio da D4Sign). Veio do Duo Haus (082). Banco local, depois de todas as migrações.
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
declare pa uuid; adm uuid; a uuid; b uuid; c uuid; d uuid; inc uuid; eb uuid; f envelope_fila; s jsonb; r text := ''; ok boolean; n int;
begin
  select id into pa from pastas order by criada_em limit 1;
  select user_id into adm from perfis where papel = 'admin' and user_id is not null limit 1;
  if pa is null or adm is null then raise exception 'RESULTADO: FALHOU (faltam dados para o teste)'; end if;
  update envelope_fila set situacao = 'retirado'; delete from d4sign_chamadas;
  select e.incorporadora_id into inc from pastas p join empreendimentos e on e.id = p.empreendimento_id where p.id = pa;
  insert into fila_d4sign_config values (inc, 0, 24, false) on conflict (incorporadora_id) do update set hora_inicio = 0, hora_fim = 24, pausada = false;
  update d4sign_conta set limite_hora = 10, pausa_ate = null;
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
  update d4sign_conta set pausa_ate = now() + interval '5 minutes';
  select count(*) into n from fila_d4sign_proximo();
  update d4sign_conta set pausa_ate = null; update fila_d4sign_config set pausada = true;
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
  begin perform fila_d4sign_configurar(7, 22, false); ok := false; exception when others then ok := ok and sqlerrm like '%SEM_PERMISSAO%'; end;
  r := r || format(E'\n%s só a equipe vê e muda a fila', case when ok then 'OK    ' else 'FALHOU' end);
  perform set_config('request.jwt.claim.sub', adm::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  update envelope_fila set situacao = 'aguardando' where envelope_id = b;
  perform fila_d4sign_mudar(c, 'frente'); s := fila_d4sign_situacao();
  r := r || format(E'\n%s passa para a frente', case when s #>> '{itens,0,envelope}' = c::text and jsonb_array_length(s -> 'itens') = 2 then 'OK    ' else 'FALHOU' end);
  perform fila_d4sign_mudar(c, 'tirar'); s := fila_d4sign_situacao();
  r := r || format(E'\n%s tira da fila', case when jsonb_array_length(s -> 'itens') = 1 then 'OK    ' else 'FALHOU' end);
  perform fila_d4sign_configurar(8, 20, true); s := fila_d4sign_situacao();
  r := r || format(E'\n%s administrador muda o horário e pausa', case when s #>> '{config,hora_inicio}' = '8' and s #>> '{config,pausada}' = 'true' then 'OK    ' else 'FALHOU' end);
  r := r || format(E'\n%s segurança das funções e tabelas', case when not has_function_privilege('authenticated', 'public.fila_d4sign_proximo(uuid)', 'execute')
    and has_function_privilege('service_role', 'public.fila_d4sign_proximo(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.fila_d4sign_situacao()', 'execute') and not has_function_privilege('anon', 'public.fila_d4sign_mudar(uuid,text)', 'execute')
    and not has_function_privilege('anon', 'public.fila_d4sign_configurar(int,int,boolean)', 'execute')
    and not has_table_privilege('authenticated', 'public.envelope_fila', 'insert, update, delete') and not has_table_privilege('authenticated', 'public.d4sign_chamadas', 'select')
    and not has_table_privilege('anon', 'public.envelope_fila', 'select') then 'OK    ' else 'FALHOU' end);
  -- outra incorporadora, com administrador próprio
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '{}', true);
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000001401', 'adm-b@140');
  insert into vinculos (user_id, email, nome, papel, incorporadora_id) values ('00000000-0000-0000-0000-000000001401', 'adm-b@140', 'Adm B', 'admin', console_salvar_incorporadora('beta140', 'Beta 140'));
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000001401', true);
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001401","role":"authenticated"}', true);
  s := fila_d4sign_situacao();
  r := r || format(E'\n%s outra incorporadora não vê a fila nem a configuração da primeira', case when jsonb_array_length(s -> 'itens') = 0 and s #>> '{config,pausada}' = 'false' and s #>> '{config,hora_inicio}' = '7' then 'OK    ' else 'FALHOU' end);
  begin perform fila_d4sign_mudar(b, 'tirar'); ok := false; exception when others then ok := sqlerrm like '%SEM_PERMISSAO%'; end;
  r := r || format(E'\n%s outra incorporadora não mexe na fila da primeira', case when ok then 'OK    ' else 'FALHOU' end);
  perform fila_d4sign_configurar(0, 24, false);
  r := r || format(E'\n%s cada uma com a sua configuração', case when (select count(*) from fila_d4sign_config) = 2 and (select pausada from fila_d4sign_config where incorporadora_id = inc) then 'OK    ' else 'FALHOU' end);
  -- pausa de uma não segura a outra
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '{}', true);
  delete from d4sign_chamadas; update envelope_fila set situacao = 'aguardando' where envelope_id = b; update envelopes set status = 'preparado' where id = b;
  insert into empreendimentos (slug, sigla, nome, incorporadora_id) select 'beta-140', 'B140', 'Beta 140', id from incorporadoras where slug = 'beta140' returning id into eb;
  alter table pastas disable trigger user;
  insert into pastas (id, empreendimento_id, imobiliaria_id, criado_por_id, criado_por, comprador_nome, comprador_cpf, status)
    select gen_random_uuid(), eb, imobiliaria_id, criado_por_id, criado_por, 'Cliente B', comprador_cpf, 'aprovada' from pastas where id = pa returning id into pa;
  alter table pastas enable trigger user;
  insert into envelopes (pasta_id) values (pa) returning id into d; insert into envelope_fila (envelope_id, origem) values (d, 'x');
  select * into f from fila_d4sign_proximo();
  r := r || format(E'\n%s a fila pausada de uma não segura o envio da outra', case when f.envelope_id = d then 'OK    ' else 'FALHOU' end);
  raise exception 'RESULTADO:%', r;
end $$;
