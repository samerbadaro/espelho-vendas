-- Conferência da instalação: todas as colunas *_ok devem ser true.
select
  (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r') = __TABELAS__ as tabelas_ok,
  not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity) as seguranca_ligada_ok,
  (select count(*) from public.empreendimentos) = 0 and (select count(*) from public.unidades) = 0 as sem_dados_antigos_ok,
  (select count(*) from public.incorporadoras) = 1 and (select not ativo from public.incorporadoras) as reserva_tecnica_ok,
  (select count(*) from public.tipos_documento) = 21 and (select count(*) from public.modulos) = 18
    and (select count(*) from public.planos) = 4 as catalogos_ok,
  (select count(*) from storage.buckets where id in ('documentos', 'marca', 'portal', 'rodadas', 'contratos', 'sugestoes')) = 6 as arquivos_ok,
  not has_function_privilege('authenticated', 'public.console_resumo()', 'execute')
    and has_function_privilege('service_role', 'public.console_resumo()', 'execute') as console_fechado_ok,
  (select column_default not like '%405576%' from information_schema.columns
    where table_schema = 'public' and table_name = 'config' and column_name = 'simulador') as simulador_vazio_ok,
  (select count(*) from pg_policies where schemaname = 'storage' and coalesce(qual, '') || coalesce(with_check, '') ~ '(pode_ler_arquivo|pode_enviar_arquivo)') = 7
    and not has_table_privilege('authenticated', 'public.tabelas_series', 'select') as travas_incorporadora_ok;
