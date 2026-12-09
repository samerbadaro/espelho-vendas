-- Proposta visível pela pasta vinculada (rodar depois do teste_070)
\set ON_ERROR_STOP 0
do $$
declare pa uuid; u uuid; p uuid; vista int; outro uuid;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
  select id into pa from pastas where criado_por_id = '00000000-0000-0000-0000-0000000000c1' limit 1;
  perform set_config('request.jwt.claim.sub', '', true);
  select user_id into outro from perfis where papel = 'corretor' and imobiliaria_id is distinct from (select imobiliaria_id from pastas where id = pa) limit 1;
  select id into u from unidades where status = 'disponivel' order by numero limit 1;
  -- proposta criada pela equipe, sem imobiliária, com a pasta do corretor
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  insert into propostas (unidade_id, pasta_id) values (u, pa) returning id into p;
  update propostas set imobiliaria_id = null where id = p;
  raise notice 'info: pasta %, imobiliária da proposta %', pa, (select imobiliaria_id from propostas where id = p);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
  select count(*) into vista from propostas where id = p;
  raise notice '%  Corretor vê a proposta da equipe ligada à pasta dele', case when vista = 1 then 'OK    ' else 'FALHOU' end;
  perform set_config('request.jwt.claim.sub', outro::text, true);
  select count(*) into vista from propostas where id = p;
  raise notice '%  Corretor de outra imobiliária não vê', case when outro is null or vista = 0 then 'OK    ' else 'FALHOU' end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  delete from propostas where id = p;
end $$;
