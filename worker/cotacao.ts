// Cotação do dólar e do euro para a simulação da proposta (GET /api/cotacao).
// Fonte principal: AwesomeAPI (atualiza ao longo do dia). Reserva: PTAX do Banco Central (boletins do dia).
// Guarda a resposta por 10 minutos para não estourar a cota das fontes.

export interface Cotacao { moeda: 'USD' | 'EUR'; valor: number; quando: string; fonte: string }

const cabecalhos = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=600' };

async function awesome(chave?: string): Promise<Cotacao[]> {
  // sem chave, a cota gratuita é dividida com todo mundo que usa o mesmo servidor (dá 429); com chave (cadastro gratuito), funciona
  const r = await fetch(`https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL${chave ? `?token=${encodeURIComponent(chave)}` : ''}`, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`AwesomeAPI ${r.status}`);
  const j = (await r.json()) as Record<string, { bid?: string; create_date?: string }>;
  const um = (k: string, moeda: 'USD' | 'EUR'): Cotacao => {
    const v = Number(j[k]?.bid);
    if (!(v > 0)) throw new Error('AwesomeAPI sem cotação');
    return { moeda, valor: v, quando: String(j[k]?.create_date ?? ''), fonte: 'AwesomeAPI (mercado)' };
  };
  return [um('USDBRL', 'USD'), um('EURBRL', 'EUR')];
}

async function ptax(moeda: 'USD' | 'EUR'): Promise<Cotacao> {
  const d = (n: number) => { const x = new Date(Date.now() - n * 864e5); return `${String(x.getUTCMonth() + 1).padStart(2, '0')}-${String(x.getUTCDate()).padStart(2, '0')}-${x.getUTCFullYear()}`; };
  const url = `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@moeda='${moeda}'&@dataInicial='${d(7)}'&@dataFinalCotacao='${d(0)}'&$format=json`;
  const r = await fetch(url, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`PTAX ${r.status}`);
  const j = (await r.json()) as { value?: { cotacaoVenda: number; dataHoraCotacao: string; tipoBoletim: string }[] };
  const ult = (j.value ?? []).at(-1);
  if (!ult) throw new Error('PTAX sem cotação');
  return { moeda, valor: ult.cotacaoVenda, quando: ult.dataHoraCotacao.slice(0, 16), fonte: `Banco Central (PTAX ${ult.tipoBoletim.toLowerCase()})` };
}

async function frankfurter(): Promise<Cotacao[]> {
  const um = async (moeda: 'USD' | 'EUR'): Promise<Cotacao> => {
    const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=${moeda}&symbols=BRL`, { headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(`Frankfurter ${r.status}`);
    const j = (await r.json()) as { rates?: { BRL?: number }; date?: string };
    if (!(Number(j.rates?.BRL) > 0)) throw new Error('Frankfurter sem cotação');
    return { moeda, valor: Number(j.rates!.BRL), quando: String(j.date ?? ''), fonte: 'Banco Central Europeu (referência do dia)' };
  };
  return Promise.all([um('USD'), um('EUR')]);
}

export async function apiCotacao(req: Request, env: { AWESOMEAPI_KEY?: string } = {}): Promise<Response> {
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const chave = new Request(new URL('/api/cotacao', req.url).toString(), { method: 'GET' });
  const diag = new URL(req.url).searchParams.has('diag');
  const guardada = cache && !diag ? await cache.match(chave) : undefined;
  if (guardada) return guardada;
  let cotacoes: Cotacao[] | null = null;
  const falhas: string[] = [];
  for (const fonte of [() => awesome(env.AWESOMEAPI_KEY), async () => Promise.all([ptax('USD'), ptax('EUR')]), frankfurter]) {
    try { cotacoes = await fonte(); if (!diag) break; } catch (e) { falhas.push((e as Error).message); }
  }
  if (!cotacoes) return new Response(JSON.stringify({ erro: 'Não foi possível buscar a cotação agora. Informe a cotação manualmente.', falhas }), { status: 502, headers: { 'content-type': 'application/json; charset=utf-8' } });
  if (diag) return new Response(JSON.stringify({ falhas }), { headers: { 'content-type': 'application/json; charset=utf-8' } });
  const resp = new Response(JSON.stringify({ cotacoes, buscada_em: new Date().toISOString() }), { headers: cabecalhos });
  if (cache) await cache.put(chave, resp.clone());
  return resp;
}
