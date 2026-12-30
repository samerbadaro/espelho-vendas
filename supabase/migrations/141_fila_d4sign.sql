-- 141: fila de envio automático para a D4Sign (a 082 do Duo Haus, para várias incorporadoras).
--   A D4Sign limita as chamadas por hora (10 na conta atual; cada contrato gasta 5). Todo envio passa pela fila:
--   sai na hora se houver cota; senão, o servidor envia sozinho, em ordem, quando a cota abrir (rotina de 1 em 1 minuto).
--   * d4sign_conta e d4sign_chamadas: a cota é da conta da D4Sign, que hoje é uma só para o sistema. Só o servidor usa.
--   * fila_d4sign_config: horário de envio automático e pausa, de cada incorporadora (sem linha = 7h às 22h, ligada).
--   * envelope_fila: assinantes conferidos, posição e em que etapa o envio está (para continuar sem repetir).
--   Cada incorporadora vê e muda só os próprios contratos na fila; a pausa de uma não segura as outras.
create table if not exists public.d4sign_conta (
  id          int primary key default 1 check (id = 1),
  limite_hora int not null default 10 check (limite_hora between 5 and 1000),
  pausa_ate   timestamptz                        -- a própria D4Sign avisou que o limite acabou
);
insert into public.d4sign_conta (id) values (1) on conflict (id) do nothing;

create table if not exists public.fila_d4sign_config (
  incorporadora_id uuid primary key references public.incorporadoras (id) on delete cascade,
  hora_inicio int not null default 7 check (hora_inicio between 0 and 23),
  hora_fim    int not null default 22 check (hora_fim between 1 and 24),
  pausada     boolean not null default false,
  check (hora_fim > hora_inicio)
);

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

alter table public.d4sign_conta enable row level security;
alter table public.fila_d4sign_config enable row level security;
alter table public.d4sign_chamadas enable row level security;
alter table public.envelope_fila enable row level security;
revoke all on public.d4sign_conta, public.fila_d4sign_config, public.d4sign_chamadas, public.envelope_fila from public, anon, authenticated;
grant select on public.envelope_fila to authenticated;
drop policy if exists envelope_fila_equipe on public.envelope_fila;
create policy envelope_fila_equipe on public.envelope_fila for select to authenticated using (public.eh_equipe());
grant all on public.d4sign_conta, public.fila_d4sign_config, public.d4sign_chamadas, public.envelope_fila to service_role;

-- regra da incorporadora (134) nas tabelas novas
insert into public.incorporadora_regras (tabela, kind, col) values
  ('envelope_fila', 'envelope', 'envelope_id'), ('fila_d4sign_config', 'inc', 'incorporadora_id')
on conflict (tabela) do nothing;
do $$
declare r record; v text;
begin
  for r in select * from public.incorporadora_regras where tabela in ('envelope_fila', 'fila_d4sign_config') loop
    v := case r.kind when 'inc' then format('%I = public.incorporadora_atual()', r.col) else format('public.linha_da_minha(%L, %I)', r.kind, r.col) end;
    execute format('drop policy if exists %I on public.%I', r.tabela || '_da_incorporadora_ler', r.tabela);
    execute format('drop policy if exists %I on public.%I', r.tabela || '_da_incorporadora_incluir', r.tabela);
    execute format('drop policy if exists %I on public.%I', r.tabela || '_da_incorporadora_alterar', r.tabela);
    execute format('drop policy if exists %I on public.%I', r.tabela || '_da_incorporadora_excluir', r.tabela);
    execute format('create policy %I on public.%I as restrictive for select using (%s)', r.tabela || '_da_incorporadora_ler', r.tabela, v);
    execute format('create policy %I on public.%I as restrictive for insert with check (%s)', r.tabela || '_da_incorporadora_incluir', r.tabela, v);
    execute format('create policy %I on public.%I as restrictive for update using (%s) with check (%s)', r.tabela || '_da_incorporadora_alterar', r.tabela, v, v);
    execute format('create policy %I on public.%I as restrictive for delete using (%s)', r.tabela || '_da_incorporadora_excluir', r.tabela, v);
    execute format('drop trigger if exists guarda_incorporadora on public.%I', r.tabela);
    execute format('create trigger guarda_incorporadora before insert or update or delete on public.%I for each row execute function public.guarda_incorporadora(%L, %L)',
                   r.tabela, r.kind, r.col);
  end loop;
end $$;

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
declare c public.d4sign_conta; f public.envelope_fila; v_hora int := extract(hour from now() at time zone 'America/Sao_Paulo'); v_usadas int;
begin
  select * into c from public.d4sign_conta where id = 1 for update;   -- dois pedidos ao mesmo tempo: um espera o outro
  delete from public.d4sign_chamadas where em < now() - interval '2 days';
  -- envio que parou no meio (servidor interrompido): não repete sozinho, para não duplicar
  update public.envelope_fila set situacao = 'erro', erro = 'O envio foi interrompido no meio. Confira no painel da D4Sign se o documento já foi enviado antes de tentar de novo.'
   where situacao = 'enviando' and iniciado_em < now() - interval '10 minutes';
  update public.envelope_fila x set situacao = 'retirado' from public.envelopes e
   where e.id = x.envelope_id and x.situacao = 'aguardando' and e.status <> 'preparado';
  if c.pausa_ate > now() then return; end if;
  if exists (select 1 from public.envelope_fila where situacao = 'enviando') then return; end if;
  -- o primeiro da fila, sem contar as incorporadoras com a fila pausada ou fora do horário delas
  select q.* into f from public.envelope_fila q
    join public.envelopes e on e.id = q.envelope_id join public.pastas pa on pa.id = e.pasta_id
    join public.empreendimentos emp on emp.id = pa.empreendimento_id
    left join public.fila_d4sign_config cf on cf.incorporadora_id = emp.incorporadora_id
   where q.situacao = 'aguardando' and not coalesce(cf.pausada, false)
     and ((v_hora >= coalesce(cf.hora_inicio, 7) and v_hora < coalesce(cf.hora_fim, 22))
          or emp.incorporadora_id = (select e2.incorporadora_id from public.envelopes ev join public.pastas p2 on p2.id = ev.pasta_id
                                       join public.empreendimentos e2 on e2.id = p2.empreendimento_id where ev.id = p_envelope))
   order by q.ordem limit 1 for update of q;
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
    'config', (select jsonb_build_object('limite_hora', c.limite_hora, 'pausa_ate', c.pausa_ate, 'pausada', coalesce(cf.pausada, false),
                 'hora_inicio', coalesce(cf.hora_inicio, 7), 'hora_fim', coalesce(cf.hora_fim, 22))
               from public.d4sign_conta c left join public.fila_d4sign_config cf on cf.incorporadora_id = public.incorporadora_atual() where c.id = 1),
    'chamadas', (select coalesce(jsonb_agg(em order by em), '[]') from public.d4sign_chamadas where em > now() - interval '1 hour'),
    'itens', (select coalesce(jsonb_agg(jsonb_build_object(
        'envelope', f.envelope_id, 'proposta', e.proposta_id, 'situacao', f.situacao, 'faltam', public.fila_d4sign_faltam(f.etapa),
        'erro', f.erro, 'entrou_em', f.entrou_em, 'entrou_por', f.entrou_por, 'unidade', u.numero, 'codigo', p.codigo,
        'cliente', case when pa.tipo_pessoa = 'pj' then pa.empresa_razao_social else pa.comprador_nome end)
        order by case f.situacao when 'enviando' then 0 when 'aguardando' then 1 else 2 end, f.ordem), '[]')
      from public.envelope_fila f join public.envelopes e on e.id = f.envelope_id join public.pastas pa on pa.id = e.pasta_id
      left join public.propostas p on p.id = e.proposta_id left join public.unidades u on u.id = p.unidade_id
      where f.situacao in ('aguardando', 'enviando', 'erro') and e.status = 'preparado' and public.emp_da_minha(pa.empreendimento_id)));
end;
$$;
revoke all on function public.fila_d4sign_situacao() from public, anon;
grant execute on function public.fila_d4sign_situacao() to authenticated;

-- Equipe: tirar da fila ou passar para a frente
create or replace function public.fila_d4sign_mudar(p_envelope uuid, p_acao text) returns void
language plpgsql security definer set search_path = public as $$
declare v_pasta uuid;
begin
  if not public.eh_equipe() or not public.envelope_da_minha(p_envelope) then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if p_acao = 'tirar' then
    update public.envelope_fila set situacao = 'retirado' where envelope_id = p_envelope and situacao in ('aguardando', 'erro');
  elsif p_acao = 'frente' then
    update public.envelope_fila set ordem = (select min(o.ordem) - 1 from public.envelope_fila o
        where o.situacao = 'aguardando' and public.envelope_da_minha(o.envelope_id)) where envelope_id = p_envelope and situacao = 'aguardando';
  else raise exception 'ACAO_INVALIDA'; end if;
  if not found then raise exception 'FORA_DA_FILA'; end if;
  select pasta_id into v_pasta from public.envelopes where id = p_envelope;
  insert into public.historico_pastas (pasta_id, acao, detalhes, usuario_email)
  values (v_pasta, case p_acao when 'tirar' then 'Envelope retirado da fila de envio' else 'Envelope passado para a frente da fila de envio' end, '{}'::jsonb, public.meu_email());
end;
$$;
revoke all on function public.fila_d4sign_mudar(uuid, text) from public, anon;
grant execute on function public.fila_d4sign_mudar(uuid, text) to authenticated;

-- Administrador: horário e pausa da incorporadora (o limite por hora é da conta da D4Sign, igual para todas)
create or replace function public.fila_d4sign_configurar(p_inicio int, p_fim int, p_pausada boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  insert into public.fila_d4sign_config (incorporadora_id, hora_inicio, hora_fim, pausada)
  values (public.incorporadora_atual(), p_inicio, p_fim, coalesce(p_pausada, false))
  on conflict (incorporadora_id) do update set hora_inicio = excluded.hora_inicio, hora_fim = excluded.hora_fim, pausada = excluded.pausada;
end;
$$;
revoke all on function public.fila_d4sign_configurar(int, int, boolean) from public, anon;
grant execute on function public.fila_d4sign_configurar(int, int, boolean) to authenticated;
