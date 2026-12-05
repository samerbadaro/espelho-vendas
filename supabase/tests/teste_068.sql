-- Responsável da imobiliária (rodar depois do teste_067)
\set ON_ERROR_STOP 0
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
