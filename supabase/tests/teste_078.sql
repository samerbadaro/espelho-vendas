-- Assinaturas para a imobiliária: vê só os envelopes das próprias pastas
\set ON_ERROR_STOP 0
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
