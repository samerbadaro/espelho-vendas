/**
 * Índices de mercado: busca no Banco Central (SGS) e grava em public.indices com a chave do servidor.
 * Roda no cron (a cada 6 horas) e pelo botão "Atualizar agora" da tela Índices.
 * Cada fonte guarda a última consulta, o último sucesso e o último erro, que a tela mostra ao usuário.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface EnvIndices {
  SUPABASE_URL: string;
  SUPABASE_SECRET_KEY?: string;
}

type Fonte = { codigo: string; fonte: string; serie: string | null; ultimo_ok: string | null };
type Linha = { codigo: string; mes: string; variacao: number | null; valor: number | null };

const ddmmaaaa = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;

/** SGS em janelas de até 10 anos (limite da API do Banco Central). */
async function buscarSgs(serie: string, desde: Date): Promise<{ mes: string; variacao: number }[]> {
  const fim = new Date();
  const saida: { mes: string; variacao: number }[] = [];
  let ini = new Date(desde);
  while (ini <= fim) {
    const ate = new Date(Date.UTC(ini.getUTCFullYear() + 9, 11, 31));
    const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${serie}/dados?formato=json&dataInicial=${ddmmaaaa(ini)}&dataFinal=${ddmmaaaa(ate < fim ? ate : fim)}`;
    const r = await fetch(url, { headers: { accept: 'application/json' } });
    if (r.status === 404) { ini = new Date(Date.UTC(ate.getUTCFullYear() + 1, 0, 1)); continue; } // janela sem dados
    if (!r.ok) throw new Error(r.status === 403 ? 'O Banco Central recusou a consulta do servidor: use "Atualizar agora" (o navegador busca e grava).' : `Banco Central respondeu ${r.status}`);
    const dados = (await r.json()) as { data: string; valor: string }[];
    if (!Array.isArray(dados)) throw new Error('Resposta inesperada do Banco Central');
    for (const d of dados) {
      const [, mm, aaaa] = d.data.split('/');
      const v = Number(String(d.valor).replace(',', '.'));
      if (mm && aaaa && Number.isFinite(v)) saida.push({ mes: `${aaaa}-${mm}-01`, variacao: v });
    }
    ini = new Date(Date.UTC(ate.getUTCFullYear() + 1, 0, 1));
  }
  return saida;
}

/** Ipeadata (OData): série inteira; filtra a partir de 'desde'. */
async function buscarIpeadata(serie: string, desde: Date): Promise<{ mes: string; variacao: number }[]> {
  const r = await fetch(`http://www.ipeadata.gov.br/api/odata4/ValoresSerie(SERCODIGO='${encodeURIComponent(serie)}')`, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`Ipeadata respondeu ${r.status}`);
  const j = (await r.json()) as { value?: { VALDATA: string; VALVALOR: number | null }[] };
  if (!Array.isArray(j.value)) throw new Error('Resposta inesperada do Ipeadata');
  const corte = desde.toISOString().slice(0, 7);
  return j.value
    .filter((v) => v.VALVALOR != null && Number.isFinite(Number(v.VALVALOR)) && String(v.VALDATA).slice(0, 7) >= corte)
    .map((v) => ({ mes: `${String(v.VALDATA).slice(0, 7)}-01`, variacao: Number(v.VALVALOR) }));
}

async function atualizarFonte(adm: SupabaseClient, f: Fonte) {
  const agora = new Date().toISOString();
  try {
    if ((f.fonte === 'bcb' || f.fonte === 'ipeadata') && f.serie) {
      // primeira carga: desde 2000; depois, os últimos 6 meses (as fontes às vezes revisam)
      const desde = f.ultimo_ok ? new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 6, 1)) : new Date(Date.UTC(2000, 0, 1));
      const dados = f.fonte === 'ipeadata' ? await buscarIpeadata(f.serie, desde) : await buscarSgs(f.serie, desde);
      if (!dados.length) throw new Error('Nenhum dado retornado pela fonte');
      const linhas: Linha[] = dados.map((d) => ({ codigo: f.codigo, mes: d.mes, variacao: d.variacao, valor: null }));
      for (let i = 0; i < linhas.length; i += 500) {
        const { error } = await adm.from('indices').upsert(linhas.slice(i, i + 500).map((l) => ({ ...l, manual: false, atualizado_em: agora })), { onConflict: 'codigo,mes' });
        if (error) throw new Error(error.message);
      }
    } else {
      throw new Error('Fonte automática ainda não disponível: lance o valor do mês manualmente.');
    }
    await adm.from('indices_fontes').update({ ultima_consulta: agora, ultimo_ok: agora, ultimo_erro: null }).eq('codigo', f.codigo);
  } catch (e) {
    await adm.from('indices_fontes').update({ ultima_consulta: agora, ultimo_erro: String((e as Error).message || e).slice(0, 300) }).eq('codigo', f.codigo);
  }
}

/** Atualiza todas as fontes ativas. Com `seVencido`, só roda se a última consulta tiver mais de 6 horas. */
export async function atualizarIndices(env: EnvIndices, seVencido = false) {
  if (!env.SUPABASE_SECRET_KEY) return { ok: false, erro: 'Servidor sem chave configurada.' };
  const adm = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: fontes, error } = await adm.from('indices_fontes').select('codigo, fonte, serie, ultimo_ok, ultima_consulta').eq('ativo', true);
  if (error || !fontes) return { ok: false, erro: error?.message ?? 'Sem fontes' };
  if (seVencido) {
    const ultima = Math.max(0, ...fontes.map((f) => (f.ultima_consulta ? Date.parse(f.ultima_consulta) : 0)));
    if (Date.now() - ultima < 6 * 3600_000) return { ok: true, pulado: true };
  }
  for (const f of fontes) await atualizarFonte(adm, f as Fonte);
  return { ok: true };
}
