-- Limite de unidades por pasta e aprovação sem Pix (rodar depois do teste_062/061)
\set ON_ERROR_STOP 0
do $$ begin
  raise notice '%  Funções do administrador fechadas para visitantes', case when not has_function_privilege('anon', 'public.aprovar_pasta_sem_pix(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.desfazer_aprovacao_sem_pix(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.negociacoes_limite_pasta()', 'execute') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Corretor não edita a aprovação sem Pix direto na tabela', case when not has_column_privilege('authenticated', 'public.pastas', 'aprovada_sem_pix_em', 'update') then 'OK    ' else 'FALHOU' end;
end $$;

do $$
declare
  pa uuid := (select id from pastas where comprador_cpf = '99900000028');
  u1 unidades; u2 unidades; u3 unidades;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  update pastas set status = 'aprovada' where id = pa;
  -- libera tudo da pasta para começar do zero
  update negociacoes set ativa = false where pasta_id = pa and ativa;
  update config set limite_unidades_pasta = 2 where id = 1;
  select * into u1 from unidades where status = 'disponivel' order by numero limit 1;
  select * into u2 from unidades where status = 'disponivel' and id <> u1.id order by numero limit 1;
  select * into u3 from unidades where status = 'disponivel' and id not in (u1.id, u2.id) order by numero limit 1;
  perform alterar_status(p_unidade_id => u1.id, p_status => 'reservada', p_versao => u1.versao, p_pasta => pa);
  perform alterar_status(p_unidade_id => u2.id, p_status => 'reservada', p_versao => u2.versao, p_pasta => pa);
  raise notice 'OK      Reservou 2 unidades com limite 2';
  begin
    perform alterar_status(p_unidade_id => u3.id, p_status => 'reservada', p_versao => u3.versao, p_pasta => pa);
    raise notice 'FALHOU  reservou a 3ª unidade acima do limite';
  exception when others then
    raise notice '%  3ª unidade bloqueada pelo limite (%)', case when sqlerrm = 'LIMITE_UNIDADES_PASTA' then 'OK    ' else 'FALHOU' end, sqlerrm;
  end;
  update config set limite_unidades_pasta = null where id = 1;
  perform alterar_status(p_unidade_id => u3.id, p_status => 'reservada', p_versao => u3.versao, p_pasta => pa);
  raise notice 'OK      Sem limite, a 3ª unidade reserva';
end $$;

do $$
declare
  inc uuid := (select id from pastas where comprador_cpf = '99900000029');
  v pastas;
begin
  update negociacoes set ativa = false where pasta_id = inc and ativa;
  update pastas set status = 'incompleta', aprovada_sem_pix_em = null where id = inc;
  -- corretor não aprova
  perform set_config('request.jwt.claim.sub', (select criado_por_id::text from pastas where id = inc), true);
  begin perform aprovar_pasta_sem_pix(inc, 'teste'); raise notice 'FALHOU  corretor aprovou sem Pix';
  exception when others then raise notice '%  Só o administrador aprova sem Pix', case when sqlerrm = 'SEM_PERMISSAO' then 'OK    ' else 'FALHOU' end; end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  v := aprovar_pasta_sem_pix(inc, 'Cliente paga o Pix amanhã');
  raise notice '%  Aprovada sem Pix: status %, código %', case when v.status = 'aprovada' and v.aprovada_sem_pix_em is not null and v.codigo_aprovacao is not null then 'OK    ' else 'FALHOU' end, v.status, v.codigo_aprovacao;
  perform recalcular_pasta(inc);
  raise notice '%  Recalcular mantém aprovada', case when (select status from pastas where id = inc) = 'aprovada' then 'OK    ' else 'FALHOU' end;
  v := desfazer_aprovacao_sem_pix(inc);
  raise notice '%  Desfazer volta ao status dos documentos (%)', case when v.status <> 'aprovada' and v.aprovada_sem_pix_em is null then 'OK    ' else 'FALHOU' end, v.status;
end $$;
