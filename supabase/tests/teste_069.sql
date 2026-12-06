-- Tabela de vendas para imobiliárias e corretores (rodar depois do teste_068)
do $$
begin
  raise notice '%  Começa desligado', case when (select not modulo_tabela_parceiros from config where id = 1) then 'OK    ' else 'FALHOU' end;
  raise notice '%  Administrador pode ligar (coluna liberada)', case when has_column_privilege('authenticated', 'public.config', 'modulo_tabela_parceiros', 'update') then 'OK    ' else 'FALHOU' end;
end $$;
