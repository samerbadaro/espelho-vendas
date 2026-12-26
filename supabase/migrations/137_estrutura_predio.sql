-- 137: estrutura do prédio por empreendimento (pavimentos sem unidades e lazer).
-- config.estrutura (jsonb), vazio = desenho antigo (Rooftop, Garagem, Térreo, Subsolo):
--   { "subsolos": 0..10, "terreo": true|false, "mezaninos": 0..10, "garagens": 0..20,
--     "lazer": [{"nome": "Rooftop", "posicao": "topo"|"base"}],          -- pavimentos inteiros de lazer
--     "lazer_parcial": [{"andar": 5, "unidades": 10}] }                   -- andar com unidades e lazer
-- O briefing do Console grava a estrutura e, nos andares de lazer parcial, gera só a quantidade de unidades informada.

alter table public.config add column if not exists estrutura jsonb;
alter table public.config drop constraint if exists config_estrutura_valida;
alter table public.config add constraint config_estrutura_valida check (
  estrutura is null or (
    jsonb_typeof(estrutura) = 'object'
    and coalesce((estrutura ->> 'subsolos')::int, 0) between 0 and 10
    and coalesce((estrutura ->> 'mezaninos')::int, 0) between 0 and 10
    and coalesce((estrutura ->> 'garagens')::int, 0) between 0 and 20
    and coalesce(jsonb_typeof(estrutura -> 'lazer'), 'array') = 'array'
    and coalesce(jsonb_typeof(estrutura -> 'lazer_parcial'), 'array') = 'array'
    and length(estrutura::text) < 4000
  )
);

create or replace function public.console_criar_empreendimento(p_inc uuid, p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_tipo text := coalesce(p_dados ->> 'tipo', 'vertical');
  v_pre jsonb := p_dados -> 'predio'; v_est jsonb := p_dados -> 'estrutura';
  a int; p int; n int; f jsonb; v_ordem int;
begin
  if not exists (select 1 from public.incorporadoras where id = p_inc) then raise exception 'INCORPORADORA_NAO_ENCONTRADA'; end if;
  if v_tipo not in ('vertical', 'horizontal') then raise exception 'TIPO_INVALIDO'; end if;
  if coalesce(trim(p_dados ->> 'nome'), '') = '' or coalesce(p_dados ->> 'slug', '') !~ '^[a-z0-9][a-z0-9-]{1,59}$'
     or coalesce(trim(p_dados ->> 'sigla'), '') !~ '^[A-Z0-9]{1,6}$' then raise exception 'DADOS_INVALIDOS'; end if;
  if v_est is not null and jsonb_typeof(v_est) <> 'object' then raise exception 'DADOS_INVALIDOS'; end if;
  select coalesce(max(ordem), 0) + 1 into v_ordem from public.empreendimentos where incorporadora_id = p_inc;
  begin
    insert into public.empreendimentos (incorporadora_id, nome, slug, sigla, tipo, ativo, ordem, plano)
    values (p_inc, trim(p_dados ->> 'nome'), p_dados ->> 'slug', upper(trim(p_dados ->> 'sigla')), v_tipo, false, v_ordem,
            nullif(p_dados ->> 'plano', ''))
    returning id into v_id;
  exception when unique_violation then raise exception 'ENDERECO_OU_SIGLA_EM_USO';
  end;
  begin
    insert into public.config (empreendimento_id, nome_empreendimento, estrutura)
    values (v_id, trim(p_dados ->> 'nome'), case when v_tipo = 'vertical' then v_est end) on conflict do nothing;
  exception when check_violation then raise exception 'ESTRUTURA_INVALIDA';
  end;
  insert into public.comercial (empreendimento_id) values (v_id) on conflict do nothing;
  insert into public.fila_config (empreendimento_id) values (v_id) on conflict do nothing;
  perform public.sincronizar_modulos(v_id);

  if v_tipo = 'vertical' and v_pre is not null then
    if (v_pre ->> 'primeiro')::int is null or (v_pre ->> 'ultimo')::int < (v_pre ->> 'primeiro')::int
       or (v_pre ->> 'ultimo')::int - (v_pre ->> 'primeiro')::int > 120
       or (v_pre ->> 'por_andar')::int not between 1 and 30 then raise exception 'DIMENSOES_INVALIDAS'; end if;
    for a in (v_pre ->> 'primeiro')::int .. (v_pre ->> 'ultimo')::int loop
      -- andar de lazer parcial: só as primeiras N posições recebem unidade
      select least((x ->> 'unidades')::int, (v_pre ->> 'por_andar')::int) into n
        from jsonb_array_elements(coalesce(v_est -> 'lazer_parcial', '[]')) x where (x ->> 'andar')::int = a limit 1;
      for p in 1 .. coalesce(n, (v_pre ->> 'por_andar')::int) loop
        f := coalesce(v_pre -> 'finais' -> (p - 1), '{}');
        insert into public.unidades (empreendimento_id, numero, andar, posicao, area_privativa, tipologia)
        values (v_id, a::text || lpad(p::text, 2, '0'), a, p, nullif(trim(f ->> 'area'), '')::numeric, nullif(trim(f ->> 'tipologia'), ''));
      end loop;
      n := null;
    end loop;
  end if;
  return v_id;
end $$;

revoke all on function public.console_criar_empreendimento(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.console_criar_empreendimento(uuid, jsonb) to service_role;
