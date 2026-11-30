-- Liberar a unidade cancela as propostas em andamento
\set ON_ERROR_STOP 0
do $$ begin
  raise notice '%  Função interna fechada para usuários', case when not has_function_privilege('authenticated', 'public.cancelar_propostas_ao_liberar()', 'execute') then 'OK    ' else 'FALHOU' end;
end $$;

-- uma proposta aprovada (unidade em "proposta") e a liberação pelo administrador
do $$
declare p propostas; u unidades;
begin
  select x.* into p from propostas x join unidades y on y.id = x.unidade_id where x.status = 'aprovada' and y.status = 'proposta' limit 1;
  if p.id is null then raise notice 'OK      (sem proposta aprovada para testar)'; return; end if;
  select * into u from unidades where id = p.unidade_id;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  perform alterar_status(p_unidade_id => u.id, p_status => 'disponivel', p_versao => u.versao, p_motivo => 'Cliente desistiu');
  raise notice '%  Unidade liberada cancela a proposta aprovada (%)', case when (select status from propostas where id = p.id) = 'cancelada'
    and (select motivo_analise from propostas where id = p.id) like 'Reserva cancelada no espelho%' then 'OK    ' else 'FALHOU' end,
    (select status || ' / ' || coalesce(motivo_analise, '') from propostas where id = p.id);
end $$;
