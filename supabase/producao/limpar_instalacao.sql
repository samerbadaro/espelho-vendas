-- Fim da instalação da PRODUÇÃO: tira os dados do Duo Haus que as migrações antigas trazem
-- (unidades, preços, configuração, treinamento). Os catálogos do sistema ficam.
-- Só roda em banco sem uso: para com erro se houver login, pasta, proposta ou outro empreendimento.
do $$
declare v_emp uuid; v_inc uuid;
begin
  if exists (select 1 from auth.users) or exists (select 1 from public.pastas) or exists (select 1 from public.propostas)
     or exists (select 1 from public.negociacoes) or (select count(*) from public.empreendimentos) <> 1
     or (select count(*) from public.incorporadoras) <> 1 then
    raise exception 'BANCO_EM_USO: a limpeza da instalação só roda em banco novo';
  end if;
  select id into strict v_emp from public.empreendimentos where slug = 'duohaus';
  select id into strict v_inc from public.incorporadoras where slug = 'principal';
  delete from public.tabelas_preco where empreendimento_id = v_emp;
  delete from public.historico where empreendimento_id = v_emp;
  delete from public.unidades where empreendimento_id = v_emp;
  delete from public.empreendimentos where id = v_emp;
  delete from public.treinamentos;
  delete from public.tabelas_series;
  delete from public.tabelas_venda;
  delete from public.precos_tipo;
  -- Reserva técnica: é para ela (vazia e inativa) que cai quem chega sem incorporadora definida,
  -- em vez de cair na primeira cliente cadastrada. Não apagar.
  update public.incorporadoras set nome = 'Reserva técnica (não usar)', slug = 'reserva-tecnica', ativo = false where id = v_inc;
end $$;
