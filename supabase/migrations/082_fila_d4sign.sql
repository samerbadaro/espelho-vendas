-- 082 — Fila de envio automático para a D4Sign (30/12/2026)
--   A D4Sign limita as chamadas por hora (10 na conta atual; cada contrato gasta 5). Todo envio passa pela fila:
--   sai na hora se houver cota; senão, o servidor envia sozinho, em ordem, quando a cota abrir (rotina de 1 em 1 minuto).
--   * d4sign_chamadas: registro das chamadas feitas (só o horário e a etapa), para contar a última hora.
--   * envelope_fila: assinantes conferidos, posição e em que etapa o envio está (para continuar sem repetir).
--   * fila_d4sign_config: limite por hora, horário de envio automático e pausa.
begin;

create table if not exists public.fila_d4sign_config (
  id          int primary key default 1 check (id = 1),
  limite_hora int not null default 10 check (limite_hora between 5 and 1000),
  hora_inicio int not null default 7 check (hora_inicio between 0 and 23),
  hora_fim    int not null default 22 check (hora_fim between 1 and 24),
  pausada     boolean not null default false,
  pausa_ate   timestamptz,                       -- a própria D4Sign avisou que o limite acabou
  check (hora_fim > hora_inicio)
);
insert into public.fila_d4sign_config (id) values (1) on conflict (id) do nothing;

create table if not exists public.d4sign_chamadas (
  id    bigint generated always as identity primary key,
  em    timestamptz not null default now(),
  etapa text
);
create index if not exists d4sign_chamadas_em_idx on public.d4sign_chamadas (em);

create table if not exists public.envelope_fila (
  envelope_id uuid primary key references public.envelopes(id) on delete cascade,
  ordem       bigint not null default (extract(epoch from clock_timestamp()) * 1000000)::bigint,
  situacao    text not null default 'aguardando' check (situacao in ('aguardando', 'enviando', 'erro', 'enviado', 'retirado')),
  etapa       text check (etapa in ('subiu', 'aviso', 'assinantes', 'posicoes')),   -- última etapa concluída na D4Sign
  assinantes  jsonb not null default '[]'::jsonb,
  em_ordem    boolean not null default true,
  mensagem    text,
  origem      text not null,                     -- endereço do site, para o aviso automático da D4Sign
  erro        text,
  entrou_em   timestamptz not null default now(),
  entrou_por  text,
  iniciado_em timestamptz,
  enviado_em  timestamptz
);
create index if not exists envelope_fila_situacao_idx on public.envelope_fila (situacao, ordem);

alter table public.fila_d4sign_config enable row level security;
alter table public.d4sign_chamadas enable row level security;
alter table public.envelope_fila enable row level security;
revoke all on public.fila_d4sign_config, public.d4sign_chamadas, public.envelope_fila from public, anon, authenticated;
grant select on public.envelope_fila to authenticated;
drop policy if exists envelope_fila_equipe on public.envelope_fila;
create policy envelope_fila_equipe on public.envelope_fila for select to authenticated using (public.eh_equipe());
grant all on public.fila_d4sign_config, public.d4sign_chamadas, public.envelope_fila to service_role;

-- Quantas chamadas ainda faltam para o envelope sair (5 ao todo)
create or replace function public.fila_d4sign_faltam(p_etapa text) returns int
language sql immutable set search_path = public as $$
  select 5 - coalesce(array_position(array['subiu', 'aviso', 'assinantes', 'posicoes'], p_etapa), 0);
$$;
revoke all on function public.fila_d4sign_faltam(text) from public, anon, authenticated;

-- Só o servidor: reserva o próximo da fila, um por vez, se houver cota para concluir o envio.
-- p_envelope: envio pedido agora na tela (vale fora do horário automático, mas não fura a fila).
create or replace function public.fila_d4sign_proximo(p_envelope uuid default null)
returns setof public.envelope_fila language plpgsql security definer set search_path = public as $$
declare c public.fila_d4sign_config; f public.envelope_fila; v_hora int; v_usadas int;
begin
  select * into c from public.fila_d4sign_config where id = 1 for update;   -- dois pedidos ao mesmo tempo: um espera o outro
  delete from public.d4sign_chamadas where em < now() - interval '2 days';
  -- envio que parou no meio (servidor interrompido): não repete sozinho, para não duplicar
  update public.envelope_fila set situacao = 'erro', erro = 'O envio foi interrompido no meio. Confira no painel da D4Sign se o documento já foi enviado antes de tentar de novo.'
   where situacao = 'enviando' and iniciado_em < now() - interval '10 minutes';
  update public.envelope_fila x set situacao = 'retirado' from public.envelopes e
   where e.id = x.envelope_id and x.situacao = 'aguardando' and e.status <> 'preparado';
  if c.pausada or c.pausa_ate > now() then return; end if;
  if exists (select 1 from public.envelope_fila where situacao = 'enviando') then return; end if;
  if p_envelope is null then
    v_hora := extract(hour from now() at time zone 'America/Sao_Paulo');
    if v_hora < c.hora_inicio or v_hora >= c.hora_fim then return; end if;
  end if;
  select * into f from public.envelope_fila where situacao = 'aguardando' order by ordem limit 1 for update;
  if f.envelope_id is null or (p_envelope is not null and f.envelope_id <> p_envelope) then return; end if;
  select count(*) into v_usadas from public.d4sign_chamadas where em > now() - interval '1 hour';
  if c.limite_hora - v_usadas < public.fila_d4sign_faltam(f.etapa) then return; end if;
  return query update public.envelope_fila set situacao = 'enviando', iniciado_em = now(), erro = null
    where envelope_id = f.envelope_id returning *;
end;
$$;
revoke all on function public.fila_d4sign_proximo(uuid) from public, anon, authenticated;
grant execute on function public.fila_d4sign_proximo(uuid) to service_role;

-- Equipe: a fila, a cota usada e a configuração (a tela calcula a previsão)
create or replace function public.fila_d4sign_situacao() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  return jsonb_build_object(
    'config', (select to_jsonb(c) from public.fila_d4sign_config c where id = 1),
    'chamadas', (select coalesce(jsonb_agg(em order by em), '[]') from public.d4sign_chamadas where em > now() - interval '1 hour'),
    'itens', (select coalesce(jsonb_agg(jsonb_build_object(
        'envelope', f.envelope_id, 'proposta', e.proposta_id, 'situacao', f.situacao, 'faltam', public.fila_d4sign_faltam(f.etapa),
        'erro', f.erro, 'entrou_em', f.entrou_em, 'entrou_por', f.entrou_por, 'unidade', u.numero, 'codigo', p.codigo,
        'cliente', case when pa.tipo_pessoa = 'pj' then pa.empresa_razao_social else pa.comprador_nome end)
        order by case f.situacao when 'enviando' then 0 when 'aguardando' then 1 else 2 end, f.ordem), '[]')
      from public.envelope_fila f join public.envelopes e on e.id = f.envelope_id join public.pastas pa on pa.id = e.pasta_id
      left join public.propostas p on p.id = e.proposta_id left join public.unidades u on u.id = p.unidade_id
      where f.situacao in ('aguardando', 'enviando', 'erro') and e.status = 'preparado'));
end;
$$;
revoke all on function public.fila_d4sign_situacao() from public, anon;
grant execute on function public.fila_d4sign_situacao() to authenticated;

-- Equipe: tirar da fila ou passar para a frente
create or replace function public.fila_d4sign_mudar(p_envelope uuid, p_acao text) returns void
language plpgsql security definer set search_path = public as $$
declare v_pasta uuid;
begin
  if not public.eh_equipe() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_acao = 'tirar' then
    update public.envelope_fila set situacao = 'retirado' where envelope_id = p_envelope and situacao in ('aguardando', 'erro');
  elsif p_acao = 'frente' then
    update public.envelope_fila set ordem = (select min(ordem) - 1 from public.envelope_fila) where envelope_id = p_envelope and situacao = 'aguardando';
  else raise exception 'ACAO_INVALIDA'; end if;
  if not found then raise exception 'FORA_DA_FILA'; end if;
  select pasta_id into v_pasta from public.envelopes where id = p_envelope;
  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (v_pasta, case p_acao when 'tirar' then 'Envelope retirado da fila de envio' else 'Envelope passado para a frente da fila de envio' end, '{}'::jsonb, public.meu_email());
end;
$$;
revoke all on function public.fila_d4sign_mudar(uuid, text) from public, anon;
grant execute on function public.fila_d4sign_mudar(uuid, text) to authenticated;

-- Administrador: limite por hora, horário e pausa
create or replace function public.fila_d4sign_configurar(p_limite int, p_inicio int, p_fim int, p_pausada boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  update public.fila_d4sign_config set limite_hora = p_limite, hora_inicio = p_inicio, hora_fim = p_fim, pausada = coalesce(p_pausada, false) where id = 1;
end;
$$;
revoke all on function public.fila_d4sign_configurar(int, int, int, boolean) from public, anon;
grant execute on function public.fila_d4sign_configurar(int, int, int, boolean) to authenticated;

commit;
