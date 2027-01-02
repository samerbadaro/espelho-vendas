-- 085 — Fila da D4Sign: envio interrompido continua sozinho e pode ser cancelado (02/01/2027)
--   Antes, um envio que parasse no meio (página fechada, servidor interrompido) ficava 10 minutos em "Enviando",
--   travava a fila e não dava para cancelar. Agora:
--   * passo / batimento: o que o servidor está fazendo e quando deu o último sinal. Sem sinal por 3 minutos, volta para
--     a fila e continua de onde parou (até 3 vezes; depois vira erro, dizendo em que passo parou);
--   * tentativa: numera cada início, para um envio antigo que "acorde" não mexer no que já foi retomado;
--   * "tirar" vale também durante o envio, menos no último passo (o convite aos assinantes), enquanto ele estiver ativo.
begin;

alter table public.envelope_fila
  add column if not exists passo         text check (passo in ('preparando', 'subir', 'aviso', 'assinantes', 'posicoes', 'enviar')),
  add column if not exists batimento     timestamptz,
  add column if not exists tentativa     int not null default 0,
  add column if not exists interrupcoes  int not null default 0;

create or replace function public.fila_d4sign_proximo(p_envelope uuid default null)
returns setof public.envelope_fila language plpgsql security definer set search_path = public as $$
declare c public.fila_d4sign_config; f public.envelope_fila; v_hora int; v_usadas int;
begin
  select * into c from public.fila_d4sign_config where id = 1 for update;   -- dois pedidos ao mesmo tempo: um espera o outro
  delete from public.d4sign_chamadas where em < now() - interval '2 days';
  -- sem sinal há 3 minutos: continua de onde parou; na 3ª interrupção, para e avisa
  update public.envelope_fila set
      interrupcoes = interrupcoes + 1,
      situacao = case when interrupcoes < 2 then 'aguardando' else 'erro' end,
      erro = case when interrupcoes < 2 then null else 'O envio foi interrompido 3 vezes no passo "' || case passo
        when 'preparando' then 'preparar o arquivo' when 'subir' then 'subir o arquivo' when 'aviso' then 'ligar o aviso de assinaturas'
        when 'assinantes' then 'cadastrar os assinantes' when 'posicoes' then 'posicionar as assinaturas' else 'enviar aos assinantes' end
        || '". Confira no painel da D4Sign antes de tentar de novo.' end
   where situacao = 'enviando' and passo is not null and coalesce(batimento, iniciado_em) < now() - interval '3 minutes';
  -- envio sem passo registrado (versão anterior do servidor): não repete sozinho, para não duplicar
  update public.envelope_fila set situacao = 'erro', erro = 'O envio foi interrompido no meio. Confira no painel da D4Sign se o documento já foi enviado antes de tentar de novo.'
   where situacao = 'enviando' and passo is null and iniciado_em < now() - interval '10 minutes';
  update public.envelope_fila x set situacao = 'retirado' from public.envelopes e
   where e.id = x.envelope_id and x.situacao = 'aguardando' and e.status <> 'preparado';
  if c.pausada or c.pausa_ate > now() then return; end if;
  if exists (select 1 from public.envelope_fila where situacao = 'enviando') then return; end if;
  select * into f from public.envelope_fila where situacao = 'aguardando' order by ordem limit 1 for update;
  if f.envelope_id is null or (p_envelope is not null and f.envelope_id <> p_envelope) then return; end if;
  -- fora do horário só sai o que foi pedido agora na tela ou o que já tinha começado
  if p_envelope is null and f.interrupcoes = 0 then
    v_hora := extract(hour from now() at time zone 'America/Sao_Paulo');
    if v_hora < c.hora_inicio or v_hora >= c.hora_fim then return; end if;
  end if;
  select count(*) into v_usadas from public.d4sign_chamadas where em > now() - interval '1 hour';
  if c.limite_hora - v_usadas < public.fila_d4sign_faltam(f.etapa) then return; end if;
  -- "passo" continua com o valor da tentativa anterior: o servidor usa para conferir o que ficou no ar
  return query update public.envelope_fila set situacao = 'enviando', iniciado_em = now(), batimento = now(), tentativa = tentativa + 1, erro = null
    where envelope_id = f.envelope_id returning *;
end;
$$;
revoke all on function public.fila_d4sign_proximo(uuid) from public, anon, authenticated;
grant execute on function public.fila_d4sign_proximo(uuid) to service_role;

create or replace function public.fila_d4sign_mudar(p_envelope uuid, p_acao text) returns void
language plpgsql security definer set search_path = public as $$
declare v_pasta uuid; f public.envelope_fila;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  select * into f from public.envelope_fila where envelope_id = p_envelope for update;
  if p_acao = 'tirar' then
    -- no último passo o convite pode já ter saído; sem passo (versão anterior do servidor), não dá para saber
    if f.situacao = 'enviando' and (f.passo is null or f.passo = 'enviar') and coalesce(f.batimento, f.iniciado_em) > now() - interval '3 minutes' then
      raise exception 'ENVIO_NO_FIM';
    end if;
    update public.envelope_fila set situacao = 'retirado' where envelope_id = p_envelope and situacao in ('aguardando', 'erro', 'enviando');
  elsif p_acao = 'frente' then
    update public.envelope_fila set ordem = (select min(ordem) - 1 from public.envelope_fila) where envelope_id = p_envelope and situacao = 'aguardando';
  else raise exception 'ACAO_INVALIDA'; end if;
  if not found then raise exception 'FORA_DA_FILA'; end if;
  select pasta_id into v_pasta from public.envelopes where id = p_envelope;
  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (v_pasta, case when p_acao = 'frente' then 'Envelope passado para a frente da fila de envio'
      when f.situacao = 'enviando' then 'Envio para a D4Sign cancelado no meio' else 'Envelope retirado da fila de envio' end,
    jsonb_strip_nulls(jsonb_build_object('passo', case when f.situacao = 'enviando' then f.passo end)), public.meu_email());
end;
$$;
revoke all on function public.fila_d4sign_mudar(uuid, text) from public, anon;
grant execute on function public.fila_d4sign_mudar(uuid, text) to authenticated;

commit;
