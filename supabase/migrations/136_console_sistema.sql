-- 136: funções que o Console usa no sistema (só o servidor, com a chave secreta, chama).
--   console_resumo()                         — incorporadoras, empreendimentos, contratos de módulos e catálogo
--   console_criar_empreendimento(inc, dados) — cria o empreendimento do briefing (inativo, para conferir e ativar)

create or replace function public.console_resumo() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'incorporadoras', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'slug', i.slug, 'nome', i.nome, 'ativo', i.ativo,
        'plano_padrao', i.plano_padrao, 'plano_plataforma', i.plano_plataforma,
        'modulos', to_jsonb(public.modulos_da_incorporadora(i.id)),
        'usuarios', (select count(*) from public.vinculos v where v.incorporadora_id = i.id),
        'ultimo_acesso', (select max(u.last_sign_in_at) from public.vinculos v join auth.users u on u.id = v.user_id
                           where v.incorporadora_id = i.id)
      ) order by i.nome) from public.incorporadoras i), '[]'::jsonb),
    'empreendimentos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'incorporadora_id', e.incorporadora_id, 'nome', e.nome, 'slug', e.slug, 'sigla', e.sigla,
        'tipo', e.tipo, 'ativo', e.ativo, 'plano', e.plano, 'criado_em', e.criado_em,
        'modulos', to_jsonb(public.modulos_do_empreendimento(e.id)),
        'unidades', (select count(*) from public.unidades u where u.empreendimento_id = e.id),
        'vendidas', (select count(*) from public.unidades u where u.empreendimento_id = e.id and u.status = 'vendida'),
        'pastas_mes', (select count(*) from public.pastas p where p.empreendimento_id = e.id and p.criada_em >= date_trunc('month', now()))
      ) order by e.nome) from public.empreendimentos e), '[]'::jsonb),
    'ajustes', coalesce((select jsonb_agg(jsonb_build_object('incorporadora_id', a.incorporadora_id,
        'empreendimento_id', a.empreendimento_id, 'modulo', a.modulo, 'ligado', a.ligado)) from public.modulos_ajustes a), '[]'::jsonb),
    'modulos', coalesce((select jsonb_agg(jsonb_build_object('codigo', m.codigo, 'nome', m.nome, 'nivel', m.nivel) order by m.ordem)
        from public.modulos m), '[]'::jsonb),
    'planos', coalesce((select jsonb_agg(jsonb_build_object('codigo', p.codigo, 'nome', p.nome, 'nivel', p.nivel,
        'modulos', (select coalesce(jsonb_agg(pm.modulo), '[]'::jsonb) from public.plano_modulos pm where pm.plano = p.codigo)) order by p.ordem)
        from public.planos p), '[]'::jsonb));
$$;

-- dados: {nome, slug, sigla, tipo: vertical|horizontal, plano?, cidade?,
--         predio?: {primeiro, ultimo, por_andar, finais: [{area, tipologia}]}}
create or replace function public.console_criar_empreendimento(p_inc uuid, p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_tipo text := coalesce(p_dados ->> 'tipo', 'vertical');
  v_pre jsonb := p_dados -> 'predio'; a int; p int; f jsonb; v_ordem int;
begin
  if not exists (select 1 from public.incorporadoras where id = p_inc) then raise exception 'INCORPORADORA_NAO_ENCONTRADA'; end if;
  if v_tipo not in ('vertical', 'horizontal') then raise exception 'TIPO_INVALIDO'; end if;
  if coalesce(trim(p_dados ->> 'nome'), '') = '' or coalesce(p_dados ->> 'slug', '') !~ '^[a-z0-9][a-z0-9-]{1,59}$'
     or coalesce(trim(p_dados ->> 'sigla'), '') !~ '^[A-Z0-9]{1,6}$' then raise exception 'DADOS_INVALIDOS'; end if;
  select coalesce(max(ordem), 0) + 1 into v_ordem from public.empreendimentos where incorporadora_id = p_inc;
  begin
    insert into public.empreendimentos (incorporadora_id, nome, slug, sigla, tipo, ativo, ordem, plano)
    values (p_inc, trim(p_dados ->> 'nome'), p_dados ->> 'slug', upper(trim(p_dados ->> 'sigla')), v_tipo, false, v_ordem,
            nullif(p_dados ->> 'plano', ''))
    returning id into v_id;
  exception when unique_violation then raise exception 'ENDERECO_OU_SIGLA_EM_USO';
  end;
  insert into public.config (empreendimento_id, nome_empreendimento) values (v_id, trim(p_dados ->> 'nome')) on conflict do nothing;
  insert into public.comercial (empreendimento_id) values (v_id) on conflict do nothing;
  insert into public.fila_config (empreendimento_id) values (v_id) on conflict do nothing;
  perform public.sincronizar_modulos(v_id);

  if v_tipo = 'vertical' and v_pre is not null then
    if (v_pre ->> 'primeiro')::int is null or (v_pre ->> 'ultimo')::int < (v_pre ->> 'primeiro')::int
       or (v_pre ->> 'ultimo')::int - (v_pre ->> 'primeiro')::int > 120
       or (v_pre ->> 'por_andar')::int not between 1 and 30 then raise exception 'DIMENSOES_INVALIDAS'; end if;
    for a in (v_pre ->> 'primeiro')::int .. (v_pre ->> 'ultimo')::int loop
      for p in 1 .. (v_pre ->> 'por_andar')::int loop
        f := coalesce(v_pre -> 'finais' -> (p - 1), '{}');
        insert into public.unidades (empreendimento_id, numero, andar, posicao, area_privativa, tipologia)
        values (v_id, a::text || lpad(p::text, 2, '0'), a, p, nullif(f ->> 'area', '')::numeric, nullif(trim(f ->> 'tipologia'), ''));
      end loop;
    end loop;
  end if;
  return v_id;
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.console_resumo()', 'public.console_criar_empreendimento(uuid, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
