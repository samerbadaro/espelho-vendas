-- 138: empreendimento novo nasce com o simulador vazio.
-- O padrão da coluna (migração 026) trazia os preços e os cenários do Duo Haus.
-- Não altera empreendimentos que já existem.
alter table public.config alter column simulador set default jsonb_build_object('cenarios', '[]'::jsonb);
