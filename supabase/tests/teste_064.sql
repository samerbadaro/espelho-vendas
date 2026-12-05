-- Dados sincronizados (pasta ↔ conferência) e troca de imobiliária da pasta (rodar depois do teste_063)
\set ON_ERROR_STOP 0
do $$ begin
  raise notice '%  Gatilhos internos fechados', case when not has_function_privilege('authenticated', 'public.pastas_sincroniza_dados()', 'execute')
    and not has_function_privilege('authenticated', 'public.dados_sincroniza_pasta()', 'execute') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Visitante não troca imobiliária', case when not has_function_privilege('anon', 'public.alterar_imobiliaria_pasta(uuid, uuid, uuid, text)', 'execute') then 'OK    ' else 'FALHOU' end;
  raise notice '%  Leitura dos rótulos', case when estado_civil_do_texto('Casada') = 'casado' and estado_civil_do_texto('Viúva') = 'viuvo'
    and regime_do_texto('Separação Obrigatória de Bens (Art. 1.641)') = 'separacao_obrigatoria' and regime_do_texto('Separação Total de Bens') = 'separacao_total'
    and regime_do_texto('Comunhão parcial') = 'comunhao_parcial' then 'OK    ' else 'FALHOU' end;
end $$;

do $$
declare
  pa uuid := (select id from pastas where comprador_cpf = '99900000028');
  d jsonb;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  update pastas set estado_civil = 'solteiro', regime_bens = null, conjuge_nome = null where id = pa;
  insert into dados_contrato (pasta_id, dados, status) values (pa, '{"comprador":{"nome":"FULANO","estado_civil":"Solteira","rg":"123"}}', 'conferido')
    on conflict (pasta_id) do update set dados = excluded.dados;

  -- pasta: casou, com cônjuge e regime
  update pastas set estado_civil = 'casado', regime_bens = 'separacao_total', conjuge_participa = true,
         conjuge_nome = 'Beltrana Teste', conjuge_cpf = '11122233344', comprador_telefone = '64999990000' where id = pa;
  select dados into d from dados_contrato where pasta_id = pa;
  raise notice '%  Pasta → conferência: estado civil, regime e cônjuge (%, %, %)',
    case when d -> 'comprador' ->> 'estado_civil' = 'Casado' and d -> 'comprador' ->> 'regime_bens' = 'Separação Total de Bens'
      and d -> 'conjuge' ->> 'nome' = 'Beltrana Teste' and d -> 'conjuge' ->> 'cpf' = '11122233344' and d -> 'comprador' ->> 'rg' = '123'
      and d -> 'comprador' ->> 'telefone' = '64999990000' then 'OK    ' else 'FALHOU' end,
    d -> 'comprador' ->> 'estado_civil', d -> 'comprador' ->> 'regime_bens', d -> 'conjuge' ->> 'nome';

  -- "Casada" na conferência continua (mesmo significado)
  update dados_contrato set dados = jsonb_set(dados, '{comprador,estado_civil}', '"Casada"') where pasta_id = pa;
  update pastas set comprador_profissao = 'Engenheira' where id = pa;
  raise notice '%  Rótulo da conferência com o mesmo sentido não é trocado', case when (select dados -> 'comprador' ->> 'estado_civil' from dados_contrato where pasta_id = pa) = 'Casada' then 'OK    ' else 'FALHOU' end;

  -- conferência → pasta
  perform salvar_dados_contrato(pa, (select jsonb_set(jsonb_set(dados, '{comprador,email}', '"novo@teste.com"'), '{conjuge,profissao}', '"Médica"') from dados_contrato where pasta_id = pa), true);
  raise notice '%  Conferência → pasta (e-mail do comprador e profissão do cônjuge)',
    case when (select comprador_email = 'novo@teste.com' and conjuge_profissao = 'Médica' and estado_civil = 'casado' and regime_bens = 'separacao_total' from pastas where id = pa) then 'OK    ' else 'FALHOU' end;

  -- nome na reserva acompanha
  update pastas set comprador_nome = 'Fulano Renomeado' where id = pa;
  raise notice '%  Nome do cliente na reserva acompanha a pasta', case when not exists (select 1 from negociacoes where pasta_id = pa and ativa and cliente is distinct from 'Fulano Renomeado') then 'OK    ' else 'FALHOU' end;
end $$;

do $$
declare
  pa uuid := (select id from pastas where comprador_cpf = '99900000028');
  imob_a uuid := (select imobiliaria_id from pastas where comprador_cpf = '99900000028');
  imob_b uuid := (select id from imobiliarias where id <> (select imobiliaria_id from pastas where comprador_cpf = '99900000028') order by nome limit 1);
  v pastas;
begin
  update envelopes set status = 'cancelado' where pasta_id = pa;
  -- corretor não troca
  perform set_config('request.jwt.claim.sub', (select criado_por_id::text from pastas where id = pa), true);
  begin perform alterar_imobiliaria_pasta(pa, imob_b); raise notice 'FALHOU  corretor trocou a imobiliária';
  exception when others then raise notice '%  Só a equipe troca a imobiliária', case when sqlerrm = 'SEM_PERMISSAO' then 'OK    ' else 'FALHOU' end; end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
  begin perform alterar_imobiliaria_pasta(pa, imob_b, (select user_id from perfis where papel = 'corretor' and imobiliaria_id = imob_a limit 1)); raise notice 'FALHOU  aceitou corretor de outra imobiliária';
  exception when others then raise notice '%  Corretor precisa ser da nova imobiliária', case when sqlerrm = 'CORRETOR_INVALIDO' then 'OK    ' else 'FALHOU' end; end;
  v := alterar_imobiliaria_pasta(pa, imob_b, null, 'Cliente migrou de imobiliária');
  raise notice '%  Imobiliária trocada; propostas e reserva acompanham', case when v.imobiliaria_id = imob_b and v.criado_por_id is null
    and not exists (select 1 from propostas where pasta_id = pa and status in ('rascunho', 'enviada', 'devolvida', 'aprovada') and imobiliaria_id <> imob_b)
    and not exists (select 1 from negociacoes where pasta_id = pa and ativa and imobiliaria is distinct from (select nome from imobiliarias where id = imob_b)) then 'OK    ' else 'FALHOU' end;
  perform alterar_imobiliaria_pasta(pa, imob_a);
end $$;
