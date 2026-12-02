-- 121: status "Reserva Técnica" no espelho.
-- Fica fora de venda, como Bloqueada: não entra em proposta, não é simulável e
-- conta no estoque da Gestão do Empreendimento (disponíveis + Reserva Técnica + bloqueadas).
-- O valor novo do enum não é usado neste arquivo (o SQL Editor roda tudo numa transação só).

alter type public.status_unidade add value if not exists 'reserva_tecnica' after 'bloqueada';

-- Onde as funções tratam "bloqueada / permutante" como fora de venda, a Reserva Técnica entra junto.
do $$
declare r record; v_def text; v_novo text;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and (pg_get_functiondef(p.oid) like '%''bloqueada'', ''permutante''%'
            or pg_get_functiondef(p.oid) like '%when ''permutante'' then ''em permuta''%')
       and pg_get_functiondef(p.oid) not like '%reserva_tecnica%'
  loop
    v_def := pg_get_functiondef(r.oid);
    v_novo := replace(v_def, '''bloqueada'', ''permutante''', '''bloqueada'', ''permutante'', ''reserva_tecnica''');
    v_novo := replace(v_novo, 'when ''permutante'' then ''em permuta''', 'when ''permutante'' then ''em permuta'' when ''reserva_tecnica'' then ''em reserva técnica''');
    if v_novo <> v_def then execute v_novo; end if;
  end loop;
end $$;
