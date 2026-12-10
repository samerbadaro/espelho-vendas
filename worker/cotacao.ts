// Cotação de moedas estrangeiras para a simulação da proposta.
//   GET /api/cotacao?moeda=USD  → { cotacao: { moeda, valor (R$ por 1 unidade), quando, fonte } }
//   GET /api/cotacao/moedas     → { moedas: ['AUD', 'CAD', ...] }  (as que têm cotação automática)
// Fonte: Banco Central Europeu (via Frankfurter), referência do dia, sem chave.
// Se o segredo AWESOMEAPI_KEY existir, a AwesomeAPI (cotação ao longo do dia) é tentada primeiro.
// As respostas ficam guardadas por 10 minutos.

export interface Cotacao { moeda: string; valor: number; quando: string; fonte: string }

const JSON_CT = { 'content-type': 'application/json; charset=utf-8' };
const resposta = (dados: unknown, status = 200, cache = false) =>
  new Response(JSON.stringify(dados), { status, headers: { ...JSON_CT, ...(cache ? { 'cache-control': 'public, max-age=600' } : {}) } });

async function awesome(moeda: string, chave: string): Promise<Cotacao> {
  const r = await fetch(`https://economia.awesomeapi.com.br/json/last/${moeda}-BRL?token=${encodeURIComponent(chave)}`, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`AwesomeAPI ${r.status}`);
  const j = (await r.json()) as Record<string, { bid?: string; create_date?: string }>;
  const c = j[`${moeda}BRL`];
  const v = Number(c?.bid);
  if (!(v > 0)) throw new Error('AwesomeAPI sem cotação');
  return { moeda, valor: v, quando: String(c?.create_date ?? ''), fonte: 'AwesomeAPI (mercado)' };
}

async function bce(moeda: string): Promise<Cotacao> {
  const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=${moeda}&symbols=BRL`, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`BCE ${r.status}`);
  const j = (await r.json()) as { rates?: { BRL?: number }; date?: string };
  const v = Number(j.rates?.BRL);
  if (!(v > 0)) throw new Error('BCE sem cotação');
  return { moeda, valor: v, quando: String(j.date ?? ''), fonte: 'Banco Central Europeu (referência do dia)' };
}

async function comCache(req: Request, chave: string, gerar: () => Promise<Response>): Promise<Response> {
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const k = new Request(new URL(chave, req.url).toString(), { method: 'GET' });
  const guardada = cache ? await cache.match(k) : undefined;
  if (guardada) return guardada;
  const r = await gerar();
  if (cache && r.ok) await cache.put(k, r.clone());
  return r;
}

export async function apiCotacao(req: Request, env: { AWESOMEAPI_KEY?: string } = {}, rota = '/api/cotacao'): Promise<Response> {
  if (rota === '/api/cotacao/moedas') {
    return comCache(req, '/api/cotacao/moedas', async () => {
      const r = await fetch('https://api.frankfurter.dev/v1/currencies', { headers: { accept: 'application/json' } });
      if (!r.ok) return resposta({ erro: 'Não foi possível buscar a lista de moedas.' }, 502);
      const j = (await r.json()) as Record<string, string>;
      return resposta({ moedas: Object.keys(j).filter((m) => m !== 'BRL').sort() }, 200, true);
    });
  }
  const moeda = (new URL(req.url).searchParams.get('moeda') || 'USD').toUpperCase();
  if (!/^[A-Z]{3}$/.test(moeda) || moeda === 'BRL') return resposta({ erro: 'Moeda inválida.' }, 400);
  return comCache(req, `/api/cotacao?moeda=${moeda}`, async () => {
    const falhas: string[] = [];
    const fontes = [...(env.AWESOMEAPI_KEY ? [() => awesome(moeda, env.AWESOMEAPI_KEY!)] : []), () => bce(moeda)];
    for (const f of fontes) {
      try { return resposta({ cotacao: await f(), buscada_em: new Date().toISOString() }, 200, true); }
      catch (e) { falhas.push((e as Error).message); }
    }
    return resposta({ erro: 'Não há cotação automática para essa moeda agora. Informe a cotação manualmente.', falhas }, 502);
  });
}
