// Cotação do dólar e do euro para a simulação da proposta (GET /api/cotacao).
// Fonte principal: AwesomeAPI (atualiza ao longo do dia). Reserva: PTAX do Banco Central (boletins do dia).
// Guarda a resposta por 10 minutos para não estourar a cota das fontes.

export interface Cotacao { moeda: 'USD' | 'EUR'; valor: number; quando: string; fonte: string }

const cabecalhos = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=600' };

async function awesome(): Promise<Cotacao[]> {
  const r = await fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL', { headers: { accept: 'application/json' } });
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

export async function apiCotacao(req: Request): Promise<Response> {
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const chave = new Request(new URL('/api/cotacao', req.url).toString(), { method: 'GET' });
  const guardada = cache ? await cache.match(chave) : undefined;
  if (guardada) return guardada;
  let cotacoes: Cotacao[] | null = null;
  try { cotacoes = await awesome(); } catch { /* tenta a reserva */ }
  if (!cotacoes) {
    try { cotacoes = await Promise.all([ptax('USD'), ptax('EUR')]); } catch { /* sem fonte */ }
  }
  if (!cotacoes) return new Response(JSON.stringify({ erro: 'Não foi possível buscar a cotação agora. Informe a cotação manualmente.' }), { status: 502, headers: { 'content-type': 'application/json; charset=utf-8' } });
  const resp = new Response(JSON.stringify({ cotacoes, buscada_em: new Date().toISOString() }), { headers: cabecalhos });
  if (cache) await cache.put(chave, resp.clone());
  return resp;
}
