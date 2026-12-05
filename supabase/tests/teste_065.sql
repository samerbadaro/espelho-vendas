-- Pix do sinal opcional (rodar depois do teste_064)
\set ON_ERROR_STOP 0
do $$
declare
  inc uuid := (select id from pastas where comprador_cpf = '99900000029');
  pix int := (select id from tipos_documento where eh_pix limit 1);
  st1 text; st2 text;
begin
  raise notice '%  Função interna fechada', case when not has_function_privilege('authenticated', 'public.pix_exigido()', 'execute') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Pix fica opcional depois da migração', case when (select not pix_obrigatorio from config where id = 1) then 'OK    ' else 'FALHOU' end;
  -- pasta com todos os documentos, menos o Pix
  update pastas set aprovada_sem_pix_em = null, codigo_aprovacao = null where id = inc;
  delete from documentos where pasta_id = inc and tipo_id = pix;
  update config set pix_obrigatorio = true where id = 1;
  st1 := recalcular_pasta(inc);
  update config set pix_obrigatorio = false where id = 1;
  st2 := recalcular_pasta(inc);
  raise notice '%  Sem o Pix: obrigatório = % ; opcional = %', case when st1 = 'incompleta' and st2 in ('pronta', 'incompleta') and (st2 = 'pronta' or st1 = st2) then 'OK    ' else 'FALHOU' end, st1, st2;
  -- no modo integrado, opcional também dispensa o Pix pago
  update config set pix_modo = 'integrado' where id = 1;
  raise notice '%  Integrado e opcional: o Pix pago não é exigido (%)', case when recalcular_pasta(inc) = st2 then 'OK    ' else 'FALHOU' end, recalcular_pasta(inc);
  update config set pix_modo = 'comprovante' where id = 1;
end $$;
