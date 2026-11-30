-- 060 — Unidade liberada no espelho (volta para disponível, bloqueada ou permutante) cancela as
-- propostas dela que ainda estavam em andamento (em análise, devolvida ou aprovada).
-- O espelho avisa antes, na tela de mudar o status.
begin;

create or replace function public.cancelar_propostas_ao_liberar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_email text := (select email from public.perfis where user_id = auth.uid());
begin
  if new.status in ('disponivel', 'bloqueada', 'permutante') and old.status not in ('disponivel', 'bloqueada', 'permutante') then
    perform set_config('propostas.funcao', 'sim', true);
    update public.propostas
       set status = 'cancelada',
           motivo_analise = 'Reserva cancelada no espelho (unidade ' || new.numero || ' liberada)',
           analisada_por = coalesce(v_email, analisada_por), analisada_em = now()
     where unidade_id = new.id and status in ('enviada', 'devolvida', 'aprovada');
    perform set_config('propostas.funcao', '', true);
  end if;
  return new;
end;
$$;
revoke all on function public.cancelar_propostas_ao_liberar() from public, anon, authenticated;

drop trigger if exists unidades_liberar_cancela_propostas on public.unidades;
create trigger unidades_liberar_cancela_propostas after update of status on public.unidades
  for each row execute function public.cancelar_propostas_ao_liberar();

commit;
