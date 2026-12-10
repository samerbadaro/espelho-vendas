-- Reserva técnica: igual a bloqueada (fora da venda, sem reserva nem proposta)
\set ON_ERROR_STOP 0
do $$
declare
  adm uuid := '00000000-0000-0000-0000-00000000000a';
  u unidades; pa pastas; p propostas;
begin
  select * into u from unidades where status = 'disponivel' and not exists (select 1 from negociacoes n where n.unidade_id = unidades.id and n.ativa) order by numero limit 1;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  perform alterar_status(p_unidade_id => u.id, p_status => 'reserva_tecnica', p_versao => u.versao);
  select * into u from unidades where id = u.id;
  raise notice '%  Administrador coloca a unidade em reserva técnica', case when u.status = 'reserva_tecnica' then 'OK    ' else 'FALHOU' end;
  raise notice '%  Histórico registra a mudança', case when exists (select 1 from historico where unidade_id = u.id and status_novo = 'reserva_tecnica') then 'OK    ' else 'FALHOU' end;

  -- não aceita proposta enviada (igual a bloqueada)
  select * into pa from pastas where status = 'aprovada' limit 1;
  if pa.id is not null then
    insert into propostas (unidade_id, pasta_id, series, resumo)
    values (u.id, pa.id, jsonb_build_array(jsonb_build_object('qtd', 1, 'periodicidade', 'Unica', 'vencimento', current_date + 5, 'valor', 400000)), '{}'::jsonb) returning * into p;
    begin perform marcar_proposta_enviada(p.id); raise notice 'FALHOU  aceitou proposta em reserva técnica';
    exception when others then raise notice '%  Proposta não pode ser enviada (% · %)', case when sqlerrm = 'UNIDADE_INDISPONIVEL' then 'OK    ' else 'FALHOU' end, sqlerrm, 'em reserva técnica'; end;
  end if;

  select * into u from unidades where id = u.id;
  perform alterar_status(p_unidade_id => u.id, p_status => 'disponivel', p_versao => u.versao);
  raise notice '%  Volta para disponível sem pedir motivo', case when (select status from unidades where id = u.id) = 'disponivel' then 'OK    ' else 'FALHOU' end;
  raise exception 'desfazer';
exception when others then
  if sqlerrm <> 'desfazer' then raise notice 'FALHOU  erro inesperado: %', sqlerrm; end if;
end $$;
