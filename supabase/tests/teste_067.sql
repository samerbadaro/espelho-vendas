-- Proposta só como simulação para corretor e imobiliária (rodar depois do teste_066)
\set ON_ERROR_STOP 0
update public.comercial set corretor_envia_proposta = false where id = 1;
do $$
declare u uuid; p propostas; pa uuid;
begin
  raise notice '%  Função interna fechada', case when not has_function_privilege('authenticated', 'public.corretor_envia_proposta()', 'execute') then 'OK    ' else 'FALHOU' end;
  select id into u from unidades where status = 'disponivel' order by numero limit 1;
  select id into pa from pastas order by codigo limit 1;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);   -- corretor
  select id into pa from pastas where acesso_pasta(imobiliaria_id, criado_por_id) order by codigo limit 1;
  insert into propostas (unidade_id) values (u) returning * into p;
  raise notice 'OK      Corretor salva o rascunho da simulação';
  begin
    update propostas set status = 'enviada' where id = p.id;
    raise notice '%  Corretor não envia direto na tabela', case when (select status from propostas where id = p.id) = 'rascunho' then 'OK    ' else 'FALHOU' end;
  exception when others then raise notice '%  Corretor não envia (%)', case when sqlerrm = 'SO_SIMULACAO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  begin
    perform enviar_proposta(p.id);
    raise notice 'FALHOU  corretor enviou pela função';
  exception when others then raise notice '%  Corretor não envia pela função (%)', case when sqlerrm in ('SO_SIMULACAO', 'PASTA_OBRIGATORIA') then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  begin
    update propostas set pasta_id = pa where id = p.id;
    raise notice 'FALHOU  corretor vinculou a pasta';
  exception when others then raise notice '%  Corretor não vincula pasta (%)', case when sqlerrm = 'SO_SIMULACAO_PASTA' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  begin
    insert into propostas (unidade_id) values ((select id from unidades where status <> 'disponivel' limit 1));
    raise notice 'FALHOU  corretor simulou unidade indisponível';
  exception when others then raise notice '%  Só unidade disponível (%)', case when sqlerrm = 'UNIDADE_NAO_DISPONIVEL' then 'OK    ' else 'FALHOU' end, sqlerrm; end;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);   -- administrador
  update propostas set observacoes = 'ajuste do admin' where id = p.id;
  raise notice '%  Administrador abre e ajusta o rascunho do corretor', case when (select observacoes from propostas where id = p.id) = 'ajuste do admin' then 'OK    ' else 'FALHOU' end;
  update propostas set status = 'cancelada' where id = p.id;
end $$;
update public.comercial set corretor_envia_proposta = true where id = 1;
