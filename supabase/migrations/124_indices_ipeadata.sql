-- 124: índices pelo Ipeadata (governo federal, consulta aberta), porque o Banco Central recusa (403)
-- as consultas vindas do servidor. A TR, que não está no Ipeadata, continua no Banco Central e é
-- atualizada pelo navegador do administrador (botão "Atualizar agora"), que grava por salvar_indices_lote.

update public.indices_fontes f set fonte = 'ipeadata', serie = v.serie, ultimo_erro = null
  from (values ('incc_di', 'IGP12_INCCG12'), ('incc_m', 'IGP12_INCCMG12'), ('igpm', 'IGP12_IGPMG12'), ('igpdi', 'IGP12_IGPDIG12'),
               ('ipca', 'PRECOS12_IPCAG12'), ('inpc', 'PRECOS12_INPCBR12'), ('selic', 'BM12_TJOVER12'), ('cdi', 'BM12_TJCDI12')) as v(codigo, serie)
 where f.codigo = v.codigo;

-- Gravação em lote pelo navegador do administrador (reserva quando o servidor não consegue consultar a fonte).
create or replace function public.salvar_indices_lote(p_codigo text, p_linhas jsonb, p_erro text default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_n int := 0;
begin
  if not public.eh_admin() then raise exception 'SEM_PERMISSAO' using errcode = '42501'; end if;
  if not exists (select 1 from public.indices_fontes where codigo = p_codigo) then raise exception 'INDICE_INEXISTENTE'; end if;
  if p_erro is not null then
    update public.indices_fontes set ultima_consulta = now(), ultimo_erro = left(p_erro, 300) where codigo = p_codigo;
    return 0;
  end if;
  insert into public.indices (codigo, mes, variacao, manual, atualizado_em)
  select p_codigo, date_trunc('month', (x ->> 'mes')::date)::date, (x ->> 'variacao')::numeric, false, now()
    from jsonb_array_elements(coalesce(p_linhas, '[]'::jsonb)) x
   where (x ->> 'mes') is not null and (x ->> 'variacao') is not null
  on conflict (codigo, mes) do update set variacao = excluded.variacao, manual = false, atualizado_em = now();
  get diagnostics v_n = row_count;
  update public.indices_fontes set ultima_consulta = now(), ultimo_ok = now(), ultimo_erro = null where codigo = p_codigo;
  return v_n;
end $$;
revoke all on function public.salvar_indices_lote(text, jsonb, text) from public, anon;
grant execute on function public.salvar_indices_lote(text, jsonb, text) to authenticated;
