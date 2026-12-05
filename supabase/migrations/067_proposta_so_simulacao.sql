-- 067 — Proposta como simulador para corretores e imobiliárias (04/12/2026)
--   Com comercial.corretor_envia_proposta = false (padrão), corretor e imobiliária só simulam e salvam rascunho:
--   não enviam para análise, não vinculam pasta e só abrem proposta em unidade disponível.
--   O administrador (ou a Sec. Vendas) abre o rascunho, ajusta o fluxo, vincula a pasta e envia.
--   Liga e desliga em Propostas › Parâmetros da proposta.

alter table public.comercial add column if not exists corretor_envia_proposta boolean not null default false;

create or replace function public.corretor_envia_proposta() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select corretor_envia_proposta from public.comercial where id = 1), true);
$$;
revoke all on function public.corretor_envia_proposta() from public, anon, authenticated;

create or replace function public.propostas_so_simulacao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- equipe, servidor (sem login) e o modo antigo passam direto
  if auth.uid() is null or public.eh_equipe() or public.corretor_envia_proposta() then return new; end if;
  if new.status = 'enviada' and (tg_op = 'INSERT' or old.status is distinct from 'enviada') then
    raise exception 'SO_SIMULACAO' using hint = 'Corretores e imobiliárias só simulam e salvam o rascunho; a equipe de vendas dá sequência.';
  end if;
  if new.pasta_id is not null and (tg_op = 'INSERT' or old.pasta_id is distinct from new.pasta_id) then
    raise exception 'SO_SIMULACAO_PASTA' using hint = 'A pasta é vinculada pela equipe de vendas.';
  end if;
  if (tg_op = 'INSERT' or old.unidade_id is distinct from new.unidade_id)
     and coalesce((select status::text from public.unidades where id = new.unidade_id), '') <> 'disponivel' then
    raise exception 'UNIDADE_NAO_DISPONIVEL' using hint = 'A simulação é feita só em unidades disponíveis.';
  end if;
  return new;
end;
$$;
revoke all on function public.propostas_so_simulacao() from public, anon, authenticated;

drop trigger if exists propostas_so_simulacao on public.propostas;
create trigger propostas_so_simulacao before insert or update on public.propostas
  for each row execute function public.propostas_so_simulacao();
