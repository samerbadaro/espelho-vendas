-- Reabrir proposta conjunta aprovada (rodar depois do teste_073)
\set ON_ERROR_STOP 0
do $$
declare
  adm uuid := '00000000-0000-0000-0000-00000000000a';
  pa pastas; u1 unidades; u2 unidades; g uuid := gen_random_uuid(); p1 propostas; p2 propostas; st1 text; st2 text;
begin
  select * into pa from pastas where status not in ('cancelada', 'devolucao_pix')
     and not exists (select 1 from negociacoes n where n.pasta_id = pastas.id and n.ativa) limit 1;
  select * into u1 from unidades where status = 'disponivel' and not exists (select 1 from negociacoes n where n.unidade_id = unidades.id and n.ativa) order by numero desc limit 1;
  select * into u2 from unidades where status = 'disponivel' and id <> u1.id and not exists (select 1 from negociacoes n where n.unidade_id = unidades.id and n.ativa) order by numero desc limit 1;
  if pa.id is null or u2.id is null then raise notice 'OK      (sem dados livres para testar)'; return; end if;
  alter table pastas disable trigger user; update pastas set status = 'aprovada' where id = pa.id; alter table pastas enable trigger user;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  insert into propostas (unidade_id, pasta_id, grupo_id, series, resumo)
  values (u1.id, pa.id, g, jsonb_build_array(jsonb_build_object('qtd', 1, 'periodicidade', 'Unica', 'vencimento', current_date + 5, 'valor', 400000)), jsonb_build_object('total', 400000, 'pv_pct', 100)) returning * into p1;
  insert into propostas (unidade_id, pasta_id, grupo_id, series, resumo)
  values (u2.id, pa.id, g, jsonb_build_array(jsonb_build_object('qtd', 1, 'periodicidade', 'Unica', 'vencimento', current_date + 5, 'valor', 410000)), jsonb_build_object('total', 410000, 'pv_pct', 100)) returning * into p2;
  perform set_config('propostas.funcao', 'sim', true);
  update propostas set status = 'enviada', enviada_em = now(), alcada = 'admin' where grupo_id = g;
  perform set_config('propostas.funcao', '', true);
  perform aprovar_proposta_interno(p1.id, 'teste');
  perform aprovar_proposta_interno(p2.id, 'teste');
  perform confeccao_interno(p1.id);
  insert into contratos (pasta_id, proposta_id, documento, nome, caminho) values (pa.id, p2.id, 'quadro_resumo', 'Teste', pa.id || '/qr2.pdf');
  raise notice 'info: grupo % / %, unidades % / %', (select status from propostas where id = p1.id), (select status from propostas where id = p2.id),
    (select status from unidades where id = u1.id), (select status from unidades where id = u2.id);

  -- envelope enviado em uma das unidades bloqueia o grupo inteiro
  insert into envelopes (pasta_id, proposta_id, status) values (pa.id, p2.id, 'enviado');
  begin perform reabrir_proposta(p1.id, 'Ajuste'); raise notice 'FALHOU  reabriu grupo com contrato enviado';
  exception when others then raise notice '%  Contrato enviado em qualquer unidade bloqueia o grupo (%)', case when sqlerrm = 'CONTRATO_ENVIADO' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  delete from envelopes where proposta_id = p2.id;

  p1 := reabrir_proposta(p1.id, 'Cliente pediu outro fluxo');
  select status into st1 from unidades where id = u1.id;
  select status into st2 from unidades where id = u2.id;
  raise notice '%  Conjunta reaberta: as duas propostas "Devolvida" e as duas unidades em "Proposta enviada" (% / %)',
    case when (select count(*) from propostas where grupo_id = g and status = 'devolvida') = 2 and st1 = 'proposta_enviada' and st2 = 'proposta_enviada' then 'OK    ' else 'FALHOU' end, st1, st2;
  raise notice '%  Minuta da outra unidade do grupo cancelada', case when not exists (select 1 from contratos where proposta_id = p2.id and cancelado_em is null) then 'OK    ' else 'FALHOU' end;

  -- o grupo volta a ser enviado e aprovado
  perform enviar_grupo(g);
  raise notice '%  Depois de reaberta, o grupo é enviado de novo', case when (select count(*) from propostas where grupo_id = g and status in ('enviada', 'aprovada')) = 2 then 'OK    ' else 'FALHOU' end;
  raise exception 'desfazer';
exception when others then
  if sqlerrm <> 'desfazer' then raise notice 'FALHOU  erro inesperado: %', sqlerrm; end if;
end $$;
