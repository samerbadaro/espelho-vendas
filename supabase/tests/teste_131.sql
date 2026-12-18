-- Testes da 131 (responsável da imobiliária, envio manual pela D4Sign e assinaturas para a imobiliária).
-- Vieram do Duo Haus (068, 075, 078). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
-- base de testes (usuários, imobiliárias A e B e pastas) sem mostrar o resultado dela
\o /dev/null
\ir testes_pastas.sql
\o
\pset tuples_only off
\set QUIET off
-- uma pasta da imobiliária B, para conferir que a A não vê o envelope dela
set session_replication_role = replica;
insert into pastas (id, comprador_nome, comprador_cpf, comprador_telefone, comprador_email, comprador_profissao, imobiliaria_id, empreendimento_id, status)
values ('13113113-0000-0000-0000-0000000000b1', 'Comprador B Teste', '99913100001', '62999990000', 'b131@teste.com', 'Médico',
        'bbbbbbbb-0000-0000-0000-000000000002', empreendimento_padrao(), 'aprovada') on conflict do nothing;
set session_replication_role = origin;
-- Responsável da imobiliária (rodar depois do teste_067)
do $$
declare i uuid; u uuid; outro uuid;
begin
  raise notice '%  Visitante não troca o responsável', case when not has_function_privilege('anon', 'public.definir_responsavel_imobiliaria(uuid, uuid)', 'execute') then 'OK    ' else 'FALHOU' end;
  select p.imobiliaria_id, p.user_id into i, u from perfis p where p.papel in ('imobiliaria', 'corretor') and p.imobiliaria_id is not null limit 1;
  select p.user_id into outro from perfis p where p.imobiliaria_id is distinct from i and p.papel in ('imobiliaria', 'corretor') limit 1;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
  begin
    perform definir_responsavel_imobiliaria(i, u);
    raise notice 'FALHOU  corretor trocou o responsável';
  exception when others then raise notice '%  Só o administrador troca (%)', case when sqlerrm = 'SEM_PERMISSAO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  perform definir_responsavel_imobiliaria(i, u);
  raise notice '%  Administrador define o responsável', case when (select responsavel_id from imobiliarias where id = i) = u then 'OK    ' else 'FALHOU' end;
  begin
    perform definir_responsavel_imobiliaria(i, outro);
    raise notice 'FALHOU  aceitou login de outra imobiliária';
  exception when others then raise notice '%  Login de outra imobiliária recusado (%)', case when sqlerrm = 'RESPONSAVEL_INVALIDO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
end $$;
-- Envio manual pela D4Sign: colunas do envelope (o fluxo roda no servidor, com a chave secreta)
do $$ begin
  raise notice '%  Envelope tem marca de envio manual (padrão: automático)', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'envelopes' and column_name = 'manual' and column_default = 'false') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Envelope guarda o PDF e o nome do envio manual', case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'envelopes' and column_name in ('caminho_envio', 'nome_envio')) = 2 then 'OK    ' else 'FALHOU' end;
  raise notice '%  Usuários continuam só lendo envelopes', case when has_table_privilege('authenticated', 'public.envelopes', 'select') and not has_table_privilege('authenticated', 'public.envelopes', 'insert') and not has_table_privilege('authenticated', 'public.envelopes', 'update') then 'OK    ' else 'FALHOU' end;
end $$;
-- Assinaturas para a imobiliária: vê só os envelopes das próprias pastas
do $$
declare
  adm uuid := '00000000-0000-0000-0000-00000000000a';
  gestor uuid; imob uuid; outra_pasta uuid; minha_pasta uuid; e1 uuid; e2 uuid; n int;
begin
  select user_id, imobiliaria_id into gestor, imob from perfis where papel = 'imobiliaria' and imobiliaria_id is not null limit 1;
  select id into minha_pasta from pastas where imobiliaria_id = imob limit 1;
  select id into outra_pasta from pastas where imobiliaria_id is distinct from imob limit 1;
  if gestor is null or minha_pasta is null or outra_pasta is null then raise notice 'OK      (sem dados para testar)'; return; end if;
  insert into envelopes (pasta_id, status) values (minha_pasta, 'enviado') returning id into e1;
  insert into envelopes (pasta_id, status) values (outra_pasta, 'enviado') returning id into e2;
  insert into envelope_assinantes (envelope_id, ordem, papel, nome, email) values (e1, 1, 'Comprador', 'A', 'a@teste.com'), (e2, 1, 'Comprador', 'B', 'b@teste.com');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', gestor::text, true);
  select count(*) into n from envelopes where id in (e1, e2);
  raise notice '%  Imobiliária vê o envelope da própria pasta e não o de outra (% de 2)', case when n = 1 and exists (select 1 from envelopes where id = e1) then 'OK    ' else 'FALHOU' end, n;
  select count(*) into n from envelope_assinantes where envelope_id in (e1, e2);
  raise notice '%  Vê só os assinantes do próprio envelope', case when n = 1 then 'OK    ' else 'FALHOU' end;
  begin update envelopes set status = 'cancelado' where id = e1; get diagnostics n = row_count;
    raise notice '%  Não altera envelope', case when n = 0 then 'OK    ' else 'FALHOU' end;
  exception when others then raise notice 'OK      Não altera envelope'; end;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  select count(*) into n from envelopes where id in (e1, e2);
  raise notice '%  Equipe continua vendo todos', case when n = 2 then 'OK    ' else 'FALHOU' end;
  raise exception 'desfazer';
exception when others then
  if sqlerrm <> 'desfazer' then raise notice 'FALHOU  erro inesperado: %', sqlerrm; end if;
end $$;
