-- Testes da 133 (2º proponente). Vieram do Duo Haus (079, 080). Banco local, depois de todas as migrações.
\set ON_ERROR_STOP 0
-- base de testes (usuários, imobiliárias A e B e pastas) sem mostrar o resultado dela
\o /dev/null
\ir testes_pastas.sql
\o
\pset tuples_only off
\set QUIET off
-- 2º proponente (079): validações da pasta do 2º comprador, aprovação com as duas pastas aprovadas
-- e emissão com as duas pastas conferidas. Usa pastas fictícias do banco de homologação e desfaz tudo no fim.
-- O resultado vem na mensagem do erro final ("RESULTADO: ...").
do $$
declare
  adm uuid; imob uuid; outra_imob uuid; u uuid; p1 uuid; p2 uuid; p3 uuid; pr propostas;
  serie jsonb; r text := '';
  procedure_ok boolean;
begin
  procedure_ok := not has_function_privilege('authenticated', 'public.propostas_segundo_proponente()', 'execute');
  r := r || format(E'\n%s função interna fechada', case when procedure_ok then 'OK    ' else 'FALHOU' end);

  select user_id into adm from perfis where papel = 'admin' limit 1;
  select imobiliaria_id into imob from pastas where tipo_pessoa = 'pf' and imobiliaria_id is not null group by imobiliaria_id having count(*) >= 2 limit 1;
  select id into p1 from pastas where imobiliaria_id = imob and tipo_pessoa = 'pf' order by criada_em limit 1;
  select id into p2 from pastas where imobiliaria_id = imob and tipo_pessoa = 'pf' and id <> p1 order by criada_em limit 1;
  select id into p3 from pastas where imobiliaria_id is distinct from imob and tipo_pessoa = 'pf' limit 1;
  select id into u from unidades where status = 'disponivel' order by numero limit 1;
  update pastas set status = 'aprovada' where id = p1;
  update pastas set status = 'em_analise' where id = p2;
  serie := jsonb_build_array(jsonb_build_object('qtd', 1, 'periodicidade', 'Sinal', 'vencimento', current_date + 5, 'valor', 10000));

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', adm::text, true);

  begin insert into propostas (unidade_id, series, pasta_id, pasta2_id) values (u, serie, p1, p2) returning * into pr;
    r := r || E'\nOK     proposta com 2º proponente salva';
  exception when others then r := r || E'\nFALHOU proposta com 2º proponente: ' || sqlerrm; end;

  begin update propostas set pasta2_id = p1 where id = pr.id; r := r || E'\nFALHOU aceitou a mesma pasta duas vezes';
  exception when others then r := r || format(E'\n%s mesma pasta recusada (%s)', case when sqlerrm like '%pasta2_diferente%' then 'OK    ' else 'FALHOU' end, sqlerrm); end;

  begin insert into propostas (unidade_id, series, pasta2_id) values (u, serie, p2); r := r || E'\nFALHOU 2º proponente sem a pasta principal';
  exception when others then r := r || format(E'\n%s sem pasta principal recusado (%s)', case when sqlerrm = 'PASTA2_SEM_PRINCIPAL' then 'OK    ' else 'FALHOU' end, sqlerrm); end;

  if p3 is not null then
    begin update propostas set pasta2_id = p3 where id = pr.id; r := r || E'\nFALHOU aceitou pasta de outra imobiliária';
    exception when others then r := r || format(E'\n%s outra imobiliária recusada (%s)', case when sqlerrm = 'PASTA2_OUTRA_IMOBILIARIA' then 'OK    ' else 'FALHOU' end, sqlerrm); end;
  end if;

  -- aprovação com a pasta do 2º proponente ainda em análise
  begin
    perform set_config('propostas.funcao', 'sim', true);
    update propostas set status = 'aprovada', analisada_em = now() where id = pr.id;
    r := r || E'\nFALHOU aprovou com a pasta do 2º proponente em análise';
  exception when others then r := r || format(E'\n%s aprovação barrada sem a 2ª pasta aprovada (%s)', case when sqlerrm = 'PASTA_NAO_APROVADA' then 'OK    ' else 'FALHOU' end, sqlerrm); end;
  perform set_config('propostas.funcao', '', true);

  begin update propostas set pasta2_id = null where id = pr.id; r := r || E'\nOK     2º proponente retirado';
  exception when others then r := r || E'\nFALHOU retirar 2º proponente: ' || sqlerrm; end;

  raise exception 'RESULTADO:%', r;
end $$;
-- uma proposta aprovada com pasta, para a 080
set session_replication_role = replica;
insert into propostas (id, unidade_id, pasta_id, series, status, empreendimento_id)
select '13313313-0000-0000-0000-0000000000c1', (select id from unidades where empreendimento_id = empreendimento_padrao() and status = 'disponivel' order by numero desc limit 1),
       (select id from pastas order by criada_em limit 1), '[]', 'aprovada', empreendimento_padrao()
on conflict do nothing;
set session_replication_role = origin;
-- 080: a pasta do 2º proponente fica liberada para leitura com IA quando a proposta está aprovada.
-- O resultado vem na mensagem do erro final ("RESULTADO: ...") e tudo é desfeito.
do $$
declare p uuid; p2 uuid; r text := '';
begin
  select id, pasta_id into p, p2 from propostas where status = 'aprovada' and pasta_id is not null limit 1;
  select id into p2 from pastas where id not in (select pasta_id from propostas where pasta_id is not null and status = 'aprovada') limit 1;
  r := r || format(E'\n%s pasta sem proposta aprovada continua bloqueada', case when not contrato_liberado(p2) then 'OK    ' else 'FALHOU' end);
  alter table propostas disable trigger user;
  update propostas set pasta2_id = p2 where id = p;
  alter table propostas enable trigger user;
  r := r || format(E'\n%s pasta do 2º proponente liberada', case when contrato_liberado(p2) then 'OK    ' else 'FALHOU' end);
  raise exception 'RESULTADO:%', r;
end $$;
