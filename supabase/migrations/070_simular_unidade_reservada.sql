-- 070 — Corretor e imobiliária simulam também a unidade reservada para a pasta deles (07/12/2026)
--   No modo simulador (067) a proposta só aceitava unidade disponível. Agora aceita também a unidade reservada cuja
--   negociação ativa está ligada a uma pasta que o usuário enxerga (a do corretor que criou ou a da imobiliária).

create or replace function public.minhas_unidades_reservadas() returns setof uuid
language sql stable security definer set search_path = public as $$
  select n.unidade_id
    from public.negociacoes n
    join public.unidades u on u.id = n.unidade_id
    join public.pastas p on p.id = n.pasta_id
   where n.ativa and u.status = 'reservada' and public.acesso_pasta(p.imobiliaria_id, p.criado_por_id);
$$;
revoke all on function public.minhas_unidades_reservadas() from public, anon;
grant execute on function public.minhas_unidades_reservadas() to authenticated;   -- devolve só as reservas que o próprio usuário enxerga

create or replace function public.propostas_so_simulacao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.eh_equipe() or public.corretor_envia_proposta() then return new; end if;
  if new.status = 'enviada' and (tg_op = 'INSERT' or old.status is distinct from 'enviada') then
    raise exception 'SO_SIMULACAO' using hint = 'Corretores e imobiliárias só simulam e salvam o rascunho; a equipe de vendas dá sequência.';
  end if;
  if new.pasta_id is not null and (tg_op = 'INSERT' or old.pasta_id is distinct from new.pasta_id) then
    raise exception 'SO_SIMULACAO_PASTA' using hint = 'A pasta é vinculada pela equipe de vendas.';
  end if;
  if (tg_op = 'INSERT' or old.unidade_id is distinct from new.unidade_id)
     and coalesce((select status::text from public.unidades where id = new.unidade_id), '') <> 'disponivel'
     and new.unidade_id not in (select public.minhas_unidades_reservadas()) then
    raise exception 'UNIDADE_NAO_DISPONIVEL' using hint = 'A simulação é feita em unidades disponíveis ou reservadas para uma pasta sua.';
  end if;
  return new;
end;
$$;
revoke all on function public.propostas_so_simulacao() from public, anon, authenticated;
