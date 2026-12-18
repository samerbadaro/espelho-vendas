-- Testes da 132 (sugestões de melhoria). Vieram do Duo Haus (073). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
-- base de testes (usuários, imobiliárias A e B e pastas) sem mostrar o resultado dela
\o /dev/null
\ir testes_pastas.sql
\o
\pset tuples_only off
\set QUIET off
-- Sugestões de melhoria: cada um vê as suas; só o responsável vê todas e responde
do $$ begin
  raise notice '%  Configuração do responsável fechada para usuários', case when not has_table_privilege('authenticated', 'public.sugestoes_config', 'select') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Gatilho interno fechado', case when not has_function_privilege('authenticated', 'public.sugestoes_antes()', 'execute') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Visitante não envia nem lê', case when not has_table_privilege('anon', 'public.sugestoes', 'select') and not has_table_privilege('anon', 'public.sugestoes', 'insert') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Ninguém altera ou apaga direto', case when not has_table_privilege('authenticated', 'public.sugestoes', 'update') and not has_table_privilege('authenticated', 'public.sugestoes', 'delete') then 'OK    ' else 'FALHOU' end;
end $$;

do $$
declare
  adm uuid := '00000000-0000-0000-0000-00000000000a';
  outro_adm uuid; cor uuid; cor2 uuid; s sugestoes; n int; vis boolean;
begin
  select user_id into cor from perfis where papel = 'corretor' order by user_id limit 1;
  select user_id into cor2 from perfis where papel = 'corretor' and user_id <> cor order by user_id limit 1;
  select user_id into outro_adm from perfis where papel in ('admin', 'vendas') and user_id <> adm limit 1;
  update sugestoes_config set responsavel_id = adm where id = 1;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', cor::text, true);
  insert into sugestoes (tipo, texto, tela, autor_id, status, resposta, print_caminho)
  values ('melhoria', '  Mostrar o INCC na carta  ', 'Propostas', adm, 'feita', 'forjada', 'outro/print.png') returning * into s;
  raise notice '%  Envio: autor vem do login, começa como Nova, sem resposta, texto limpo', case when s.autor_id = cor and s.status = 'nova' and s.resposta is null
    and s.texto = 'Mostrar o INCC na carta' and s.autor_nome is not null and s.autor_papel = 'corretor' then 'OK    ' else 'FALHOU' end;
  raise notice '%  Print de outra pessoa é descartado', case when s.print_caminho is null then 'OK    ' else 'FALHOU' end;
  begin insert into sugestoes (tipo, texto) values ('melhoria', 'oi'); raise notice 'FALHOU  aceitou texto curto';
  exception when others then raise notice 'OK      Texto curto demais é recusado'; end;

  select eh_responsavel_sugestoes() into vis;
  raise notice '%  Corretor não é responsável', case when not vis then 'OK    ' else 'FALHOU' end;
  begin perform responder_sugestao(s.id, 'feita', 'x'); raise notice 'FALHOU  corretor respondeu';
  exception when others then raise notice '%  Corretor não responde (%)', case when sqlerrm = 'SEM_PERMISSAO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;

  if cor2 is not null then
    perform set_config('request.jwt.claim.sub', cor2::text, true);
    select count(*) into n from sugestoes where id = s.id;
    raise notice '%  Outro corretor não vê a sugestão', case when n = 0 then 'OK    ' else 'FALHOU' end;
  end if;
  if outro_adm is not null then
    perform set_config('request.jwt.claim.sub', outro_adm::text, true);
    select count(*) into n from sugestoes where id = s.id;
    raise notice '%  Outro administrador/equipe não vê as sugestões dos outros', case when n = 0 then 'OK    ' else 'FALHOU' end;
    begin perform responder_sugestao(s.id, 'feita', 'x'); raise notice 'FALHOU  outro administrador respondeu';
    exception when others then raise notice 'OK      Outro administrador não responde'; end;
  end if;

  perform set_config('request.jwt.claim.sub', adm::text, true);
  select count(*) into n from sugestoes where id = s.id;
  raise notice '%  O responsável vê todas', case when n = 1 then 'OK    ' else 'FALHOU' end;
  s := responder_sugestao(s.id, 'em_analise', 'Vamos avaliar com o time.');
  raise notice '%  Em análise: data marcada, resposta gravada e aviso para o autor', case when s.status = 'em_analise' and s.em_analise_em is not null
    and s.resposta = 'Vamos avaliar com o time.' and not s.autor_viu then 'OK    ' else 'FALHOU' end;
  s := responder_sugestao(s.id, 'feita', 'Entrou na versão de hoje.');
  raise notice '%  Feita: data da conclusão marcada', case when s.status = 'feita' and s.feita_em is not null and s.em_analise_em is not null then 'OK    ' else 'FALHOU' end;
  begin perform responder_sugestao(s.id, 'recusada', null); raise notice 'FALHOU  aceitou status inválido';
  exception when others then raise notice 'OK      Só Nova, Em análise e Feita'; end;

  perform set_config('request.jwt.claim.sub', cor::text, true);
  select count(*) into n from sugestoes where autor_id = cor and not autor_viu;
  raise notice '%  Autor tem resposta nova para ver', case when n = 1 then 'OK    ' else 'FALHOU' end;
  perform marcar_sugestoes_vistas();
  select count(*) into n from sugestoes where autor_id = cor and not autor_viu;
  raise notice '%  Ao abrir, o aviso some', case when n = 0 then 'OK    ' else 'FALHOU' end;
  raise exception 'desfazer';
exception when others then
  if sqlerrm <> 'desfazer' then raise notice 'FALHOU  erro inesperado: %', sqlerrm; end if;
end $$;
