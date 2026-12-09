-- 075 — Envio manual pela D4Sign (09/12/2026)
--   A cota da API da D4Sign é de 10 chamadas por hora. No envio manual, o sistema gera o PDF único do envelope
--   (sem chamar a D4Sign), a equipe sobe e envia pelo painel da D4Sign e depois vincula o documento aqui
--   (1 chamada, para cadastrar o aviso automático). O acompanhamento das assinaturas vem pelos avisos.
begin;

alter table public.envelopes add column if not exists manual boolean not null default false;
alter table public.envelopes add column if not exists caminho_envio text;
alter table public.envelopes add column if not exists nome_envio text;

commit;
