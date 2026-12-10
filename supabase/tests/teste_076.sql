-- Financiamento direto: só o administrador monta; PV conta tudo no mês seguinte à entrega
\set ON_ERROR_STOP 0
do $$ begin
  raise notice '%  Funções internas fechadas', case when not has_function_privilege('authenticated', 'public.propostas_financiamento_direto()', 'execute')
    and not has_function_privilege('authenticated', 'public.financiamento_direto_de(jsonb)', 'execute') then 'OK    ' else 'FALHOU' end;
end $$;

do $$
declare
  adm uuid := '00000000-0000-0000-0000-00000000000a';
  cor uuid; u uuid; p propostas; fin1 jsonb; fin60 jsonb; pv1 numeric; pv60 numeric; mes_sec date;
begin
  select user_id into cor from perfis where papel = 'corretor' limit 1;
  select id into u from unidades where status = 'disponivel' order by numero limit 1;
  select (mes_entrega + interval '1 month')::date into mes_sec from comercial where id = 1;
  fin1  := jsonb_build_array(jsonb_build_object('qtd', 1,  'periodicidade', 'Financiamento', 'vencimento', mes_sec, 'valor', 300000));
  fin60 := jsonb_build_array(jsonb_build_object('qtd', 60, 'periodicidade', 'Financiamento', 'vencimento', mes_sec, 'valor', 5000));
  select (pv_proposta(u, fin1) ->> 'vpl_proposta')::numeric, (pv_proposta(u, fin60) ->> 'vpl_proposta')::numeric into pv1, pv60;
  raise notice '%  PV: 60 parcelas de 5 mil = 1 parcela de 300 mil no mês do financiamento (% × %)',
    case when pv1 is not null and abs(pv1 - pv60) < 0.01 then 'OK    ' else 'FALHOU' end, round(pv1, 2), round(pv60, 2);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', cor::text, true);
  begin insert into propostas (unidade_id, series) values (u, fin60); raise notice 'FALHOU  corretor criou financiamento direto';
  exception when others then raise notice '%  Corretor não monta financiamento direto (%)', case when sqlerrm = 'FINANCIAMENTO_DIRETO_SO_ADMIN' then 'OK    ' else 'FALHOU' end, sqlerrm; end;
  begin insert into propostas (unidade_id, series) values (u, fin1) returning * into p; raise notice 'OK      Corretor continua usando financiamento em parcela única';
  exception when others then raise notice 'FALHOU  financiamento único recusado: %', sqlerrm; end;

  perform set_config('request.jwt.claim.sub', adm::text, true);
  begin insert into propostas (unidade_id, series) values (u, fin60) returning * into p; raise notice 'OK      Administrador monta financiamento direto';
  exception when others then raise notice 'FALHOU  administrador recusado: %', sqlerrm; end;
  raise exception 'desfazer';
exception when others then
  if sqlerrm <> 'desfazer' then raise notice 'FALHOU  erro inesperado: %', sqlerrm; end if;
end $$;
