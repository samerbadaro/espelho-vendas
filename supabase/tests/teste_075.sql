-- Envio manual pela D4Sign: colunas do envelope (o fluxo roda no servidor, com a chave secreta)
\set ON_ERROR_STOP 0
do $$ begin
  raise notice '%  Envelope tem marca de envio manual (padrão: automático)', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'envelopes' and column_name = 'manual' and column_default = 'false') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Envelope guarda o PDF e o nome do envio manual', case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'envelopes' and column_name in ('caminho_envio', 'nome_envio')) = 2 then 'OK    ' else 'FALHOU' end;
  raise notice '%  Usuários continuam só lendo envelopes', case when has_table_privilege('authenticated', 'public.envelopes', 'select') and not has_table_privilege('authenticated', 'public.envelopes', 'insert') and not has_table_privilege('authenticated', 'public.envelopes', 'update') then 'OK    ' else 'FALHOU' end;
end $$;
