-- Simular unidade reservada para a pasta do próprio corretor (rodar depois do teste_069)
\set ON_ERROR_STOP 0
update public.comercial set corretor_envia_proposta = false where id = 1;
do $$
declare u_minha uuid; u_outra uuid; pa_minha uuid; pa_outra uuid; p uuid;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
  select id into pa_minha from pastas where acesso_pasta(imobiliaria_id, criado_por_id) and status not in ('cancelada', 'devolucao_pix') limit 1;
  select id into pa_outra from pastas where not acesso_pasta(imobiliaria_id, criado_por_id) limit 1;
  perform set_config('request.jwt.claim.sub', '', true);
  select id into u_minha from unidades where status = 'disponivel' and id not in (select unidade_id from negociacoes where ativa) order by numero limit 1;
  select id into u_outra from unidades where status = 'disponivel' and id not in (select unidade_id from negociacoes where ativa) and id <> u_minha order by numero desc limit 1;
  perform set_config('espelho.sistema', 'sim', true);
  update unidades set status = 'reservada' where id in (u_minha, u_outra);
  insert into negociacoes (unidade_id, pasta_id, ativa) values (u_minha, pa_minha, true), (u_outra, pa_outra, true);
  perform set_config('espelho.sistema', '', true);

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
  raise notice '%  Corretor vê só a própria reserva', case when u_minha in (select minhas_unidades_reservadas()) and u_outra not in (select minhas_unidades_reservadas()) then 'OK    ' else 'FALHOU' end;
  insert into propostas (unidade_id) values (u_minha) returning id into p;
  raise notice 'OK      Corretor simula a unidade reservada para a pasta dele';
  begin
    insert into propostas (unidade_id) values (u_outra);
    raise notice 'FALHOU  simulou a reserva de outra pasta';
  exception when others then raise notice '%  Reserva de outra pasta continua bloqueada (%)', case when sqlerrm = 'UNIDADE_NAO_DISPONIVEL' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  perform set_config('request.jwt.claim.sub', '', true);
  delete from propostas where id = p;
  delete from negociacoes where unidade_id in (u_minha, u_outra) and ativa;
  perform set_config('espelho.sistema', 'sim', true);
  update unidades set status = 'disponivel' where id in (u_minha, u_outra);
  perform set_config('espelho.sistema', '', true);
end $$;
update public.comercial set corretor_envia_proposta = true where id = 1;
