-- Testes da 140 (contrato sem intermediação). Veio do Duo Haus (081). Banco local, depois de todas as migrações.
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
declare p uuid; pa uuid; adm uuid; x pagamento_contrato; r text := ''; ok boolean;
begin
  select id, pasta_id into p, pa from propostas where status = 'aprovada' and pasta_id is not null
    and not exists (select 1 from contratos c where c.proposta_id = propostas.id and c.cancelado_em is null) limit 1;
  select user_id into adm from perfis where papel = 'admin' and user_id is not null limit 1;
  if p is null then
    select id into pa from pastas where imobiliaria_id is not null limit 1;
    set local session_replication_role = replica;
    insert into propostas (codigo, empreendimento_id, status, unidade_id, pasta_id, series, resumo) values ('PR-T140', (select empreendimento_id from pastas where id = pa), 'aprovada', (select id from unidades where status = 'disponivel' limit 1), pa, '[]', '{"total":1}') returning id into p;
    set local session_replication_role = origin;
  end if;
  if p is null or adm is null then raise exception 'RESULTADO: FALHOU (faltam dados para o teste)'; end if;
  delete from pagamento_contrato where proposta_id = p;

  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '{}', true);
  begin perform definir_sem_intermediacao(p, true); ok := false; exception when others then ok := sqlerrm like '%SEM_PERMISSAO%'; end;
  r := r || format(E'\n%s só a equipe muda', case when ok then 'OK    ' else 'FALHOU' end);

  perform set_config('request.jwt.claim.sub', adm::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  x := definir_sem_intermediacao(p, true);
  r := r || format(E'\n%s marca sem conferência anterior', case when x.sem_intermediacao and x.conferido_em is null then 'OK    ' else 'FALHOU' end);
  x := conferir_pagamento(p, '[]', true);
  r := r || format(E'\n%s conferir o pagamento mantém a marcação', case when x.sem_intermediacao and x.conferido_em is not null then 'OK    ' else 'FALHOU' end);
  x := definir_sem_intermediacao(p, true);
  r := r || format(E'\n%s marcar mantém a conferência', case when x.conferido_em is not null then 'OK    ' else 'FALHOU' end);
  begin insert into contratos (pasta_id, proposta_id, documento, nome, caminho) values (pa, p, 'intermediacao', 'teste', pa || '/x.pdf'); ok := false;
  exception when others then ok := sqlerrm like '%SEM_INTERMEDIACAO%'; end;
  r := r || format(E'\n%s recusa a Intermediação Imobiliária', case when ok then 'OK    ' else 'FALHOU' end);
  x := definir_sem_intermediacao(p, false);
  r := r || format(E'\n%s desmarcar pede nova conferência', case when not x.sem_intermediacao and x.conferido_em is null then 'OK    ' else 'FALHOU' end);
  insert into contratos (pasta_id, proposta_id, documento, nome, caminho) values (pa, p, 'intermediacao', 'teste', pa || '/x.pdf');
  begin perform definir_sem_intermediacao(p, true); ok := false; exception when others then ok := sqlerrm like '%DOCUMENTOS_EMITIDOS%'; end;
  r := r || format(E'\n%s não muda com documento emitido', case when ok then 'OK    ' else 'FALHOU' end);
  update contratos set cancelado_em = now() where proposta_id = p;
  x := definir_sem_intermediacao(p, true);
  r := r || format(E'\n%s muda depois de cancelar os documentos', case when x.sem_intermediacao then 'OK    ' else 'FALHOU' end);
  r := r || format(E'\n%s segurança das funções', case when not has_function_privilege('anon', 'public.definir_sem_intermediacao(uuid,boolean)', 'execute')
    and has_function_privilege('authenticated', 'public.definir_sem_intermediacao(uuid,boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public.contratos_sem_intermediacao()', 'execute') then 'OK    ' else 'FALHOU' end);
  -- outra incorporadora, com administrador próprio
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '{}', true);
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000001401', 'adm-b@140');
  insert into vinculos (user_id, email, nome, papel, incorporadora_id) values ('00000000-0000-0000-0000-000000001401', 'adm-b@140', 'Adm B', 'admin', console_salvar_incorporadora('beta140', 'Beta 140'));
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000001401', true);
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001401","role":"authenticated"}', true);
  begin perform definir_sem_intermediacao(p, false); ok := false; exception when others then ok := sqlerrm like '%SEM_PERMISSAO%'; end;
  r := r || format(E'\n%s outra incorporadora não muda', case when ok then 'OK    ' else 'FALHOU' end);
  raise exception 'RESULTADO:%', r;
end $$;
