-- Preços pela tela (rodar depois do teste_065)
\set ON_ERROR_STOP 0
do $$
declare u unidades; m2 numeric; n int;
begin
  raise notice '%  Visitante não chama as funções de preço', case when not has_function_privilege('anon', 'public.salvar_precos_m2(jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.salvar_ajustes_unidades(jsonb, text)', 'execute') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Unidades começam no preço da tabela (ajuste 1)', case when not exists (select 1 from unidades where ajuste_preco <> 1) then 'OK    ' else 'FALHOU' end;
  select * into u from unidades where tipo_preco is not null order by numero limit 1;
  select preco_m2 into m2 from precos_tipo where tipo = u.tipo_preco;

  -- quem não é administrador é barrado
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
  begin
    perform salvar_ajustes_unidades(jsonb_build_array(jsonb_build_object('id', u.id, 'ajuste', 2)));
    raise notice 'FALHOU  corretor mudou o preço';
  exception when others then raise notice '%  Corretor não muda preço (%)', case when sqlerrm = 'SEM_PERMISSAO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  n := salvar_ajustes_unidades(jsonb_build_array(jsonb_build_object('id', u.id, 'ajuste', 1.03)), 'teste');
  raise notice '%  Administrador ajusta a unidade (+3%%)', case when n = 1 and (select ajuste_preco from unidades where id = u.id) = 1.03 then 'OK    ' else 'FALHOU' end;
  perform salvar_precos_m2(jsonb_build_object(u.tipo_preco, m2 + 100));
  raise notice '%  Administrador muda o m² da tipologia', case when (select preco_m2 from precos_tipo where tipo = u.tipo_preco) = m2 + 100 then 'OK    ' else 'FALHOU' end;
  raise notice '%  Alterações ficam registradas', case when (select count(*) from precos_alteracoes) >= 2 then 'OK    ' else 'FALHOU' end;
  begin
    perform salvar_precos_m2(jsonb_build_object(u.tipo_preco, 0));
    raise notice 'FALHOU  aceitou m² zero';
  exception when others then raise notice '%  m² zero recusado', case when sqlerrm = 'PRECO_INVALIDO' then 'OK    ' else 'FALHOU' end; end;
  -- volta ao normal
  perform salvar_precos_m2(jsonb_build_object(u.tipo_preco, m2));
  perform salvar_ajustes_unidades(jsonb_build_array(jsonb_build_object('id', u.id, 'ajuste', 1)));
end $$;
