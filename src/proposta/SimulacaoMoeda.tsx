// Simulação em moeda estrangeira: a proposta continua em reais; aqui ela aparece convertida
// pela cotação do dia (buscada sozinha, Banco Central Europeu) ou por uma cotação informada.
import { useEffect, useMemo, useState } from 'react';
import { dataDaParcela, type Resultado, type Serie } from './motor';
import { IDIOMAS, TEXTOS, idiomaDaMoeda, type Idioma } from './idiomasMoeda';

interface Cotacao { moeda: string; valor: number; quando: string; fonte: string }

const RAPIDAS = ['USD', 'EUR'];
const nomesMoeda = (() => { try { return new Intl.DisplayNames(['pt-BR'], { type: 'currency' }); } catch { return null; } })();
const nomeMoeda = (m: string) => { const n = nomesMoeda?.of(m); return n && n !== m ? n : m; };
const simbolo = (m: string) => {
  try {
    const p = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: m, currencyDisplay: 'symbol' }).formatToParts(1).find((x) => x.type === 'currency')?.value;
    return p && p !== m ? p : m;
  } catch { return m; }
};
const fmtMoeda = (v: number, m: string, loc = 'pt-BR') => { try { return new Intl.NumberFormat(loc, { style: 'currency', currency: m }).format(v); } catch { return `${m} ${v.toFixed(2)}`; } };
const fmtReais = (v: number, loc: string) => new Intl.NumberFormat(loc, { style: 'currency', currency: 'BRL' }).format(v);
const fmtDataLoc = (iso: string, loc: string) => (iso ? new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)) : '—');
const lerTaxa = (t: string) => { const x = String(t).trim().replace(/\s|R\$/g, ''); return Number(x.includes(',') ? x.replace(/\./g, '').replace(',', '.') : x); };
const fmtTaxa = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 6 });
const quandoTxt = (q: string) => {
  const h = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(q);
  if (h) return `${h[3]}/${h[2]} às ${h[4]}h${h[5]}`;
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(q);
  return d ? `${d[3]}/${d[2]}/${d[1]}` : q;
};

// guardadas na sessão: a mesma moeda não é buscada de novo por 10 minutos
const guardadas = new Map<string, { c: Cotacao; em: number }>();
let listaMoedas: string[] | null = null;

export function SimulacaoMoeda({ series, resultado }: { series: Serie[]; resultado: Resultado }) {
  const [moeda, setMoeda] = useState<string | null>(null);
  const [moedas, setMoedas] = useState<string[]>(listaMoedas ?? RAPIDAS);
  const [cotacao, setCotacao] = useState<Cotacao | null>(null);
  const [erro, setErro] = useState('');
  const [manual, setManual] = useState<Record<string, string>>({});
  const [aberto, setAberto] = useState(false);
  const [idioma, setIdioma] = useState<Idioma>('pt-BR');

  // lista de moedas com cotação automática (só quando o quadro é aberto)
  useEffect(() => {
    if (!aberto || listaMoedas) return;
    fetch('/api/cotacao/moedas').then((r) => r.json()).then((j: { moedas?: string[] }) => {
      if (j.moedas?.length) { listaMoedas = j.moedas; setMoedas(j.moedas); }
    }).catch(() => undefined);
  }, [aberto]);

  const buscar = async (m: string, forcar = false) => {
    const g = guardadas.get(m);
    if (!forcar && g && Date.now() - g.em < 10 * 60 * 1000) { setCotacao(g.c); setErro(''); return; }
    setCotacao(null); setErro('');
    try {
      const r = await fetch(`/api/cotacao?moeda=${m}`);
      const j = (await r.json()) as { cotacao?: Cotacao; erro?: string };
      if (!j.cotacao) throw new Error(j.erro);
      guardadas.set(m, { c: j.cotacao, em: Date.now() });
      setCotacao(j.cotacao);
    } catch { setErro('Não há cotação automática para essa moeda agora. Digite a cotação.'); }
  };
  const escolher = (m: string) => { if (!m) return; setMoeda(m); setIdioma(idiomaDaMoeda(m)); buscar(m); };

  const outras = useMemo(() => moedas.filter((m) => !RAPIDAS.includes(m)).sort((a, b) => nomeMoeda(a).localeCompare(nomeMoeda(b), 'pt-BR')), [moedas]);
  const auto = cotacao && cotacao.moeda === moeda ? cotacao : null;
  const txtManual = moeda ? manual[moeda] ?? '' : '';
  const digitada = lerTaxa(txtManual);
  const usandoManual = !!moeda && txtManual.trim() !== '' && digitada > 0;
  const taxa = usandoManual ? digitada : auto?.valor ?? 0;
  const conv = (v: number) => (taxa > 0 ? v / taxa : 0);
  const T = TEXTOS[idioma];
  const nomeNoIdioma = (m: string) => { try { return new Intl.DisplayNames([idioma], { type: 'currency' }).of(m) ?? m; } catch { return m; } };
  const rotulo = (s: Serie) => (s.periodicidade === 'Financiamento' && s.qtd > 1 ? T.finDireto : T.per[s.periodicidade] ?? s.periodicidade);

  return (
    <details className="prop-bloco simulacao-moeda" onToggle={(e) => setAberto((e.target as HTMLDetailsElement).open)}>
      <summary><h2>Simulação em moeda estrangeira</h2><span className="sub">a proposta convertida pela cotação do dia ou por uma cotação informada</span></summary>
      <div className="moeda-topo">
        <div className="moeda-escolha" role="radiogroup" aria-label="Moeda">
          {RAPIDAS.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={moeda === m} className={moeda === m ? 'ativo' : ''} onClick={() => escolher(m)}>{simbolo(m)} {nomeMoeda(m).toLowerCase()}</button>
          ))}
          <label className="moeda-outra">Outra moeda
            <select value={moeda && !RAPIDAS.includes(moeda) ? moeda : ''} onChange={(e) => escolher(e.target.value)}>
              <option value="">Escolha…</option>
              {outras.map((m) => <option key={m} value={m}>{nomeMoeda(m)} ({m})</option>)}
            </select>
          </label>
        </div>
        {moeda && (
          <div className="moeda-cotacao">
            <label>Cotação ({simbolo(moeda)} 1 = R$)
              <input inputMode="decimal" value={txtManual} placeholder={auto ? fmtTaxa(auto.valor) : '0,0000'}
                onChange={(e) => setManual({ ...manual, [moeda]: e.target.value })} />
            </label>
            <span className="sub">
              {usandoManual
                ? <>Cotação informada por você. <button type="button" className="mini" onClick={() => setManual({ ...manual, [moeda]: '' })}>Usar a do dia</button></>
                : auto ? <>Cotação de {quandoTxt(auto.quando)} · {auto.fonte}. <button type="button" className="mini" onClick={() => buscar(moeda, true)}>Atualizar</button></>
                  : erro || 'Buscando a cotação…'}
            </span>
            <label>Idioma da tabela
              <select value={idioma} onChange={(e) => setIdioma(e.target.value as Idioma)}>
                {IDIOMAS.map((i) => <option key={i.v} value={i.v}>{i.r}</option>)}
              </select>
            </label>
          </div>
        )}
      </div>
      {moeda && taxa > 0 && (
        <div className="tabela-rolagem">
          <table className="tabela moeda-tabela" lang={idioma}>
            <thead><tr><th>{T.serie}</th><th className="dir">{T.parc}</th><th>{T.vencimentos}</th><th className="dir">{T.parcela} ({simbolo(moeda)})</th><th className="dir">{T.total} ({simbolo(moeda)})</th><th className="dir">{T.totalReais}</th></tr></thead>
            <tbody>
              {series.filter((s) => s.qtd > 0).map((s) => (
                <tr key={s.id}>
                  <td>{rotulo(s)}</td>
                  <td className="dir mono">{s.qtd}</td>
                  <td className="mono">{s.vencimento ? (s.qtd > 1 ? `${fmtDataLoc(s.vencimento, idioma)} ${T.a} ${fmtDataLoc(dataDaParcela(s, s.qtd - 1), idioma)}` : fmtDataLoc(s.vencimento, idioma)) : '—'}</td>
                  <td className="dir mono">{fmtMoeda(conv(s.valor), moeda, idioma)}</td>
                  <td className="dir mono">{fmtMoeda(conv(s.valor * s.qtd), moeda, idioma)}</td>
                  <td className="dir mono">{fmtReais(s.valor * s.qtd, idioma)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={4}><strong>{T.totalProposta}</strong></td><td className="dir mono"><strong>{fmtMoeda(conv(resultado.proposta.total), moeda, idioma)}</strong></td><td className="dir mono">{fmtReais(resultado.proposta.total, idioma)}</td></tr>
              <tr><td colSpan={4}>{T.pv}</td><td className="dir mono">{fmtMoeda(conv(resultado.proposta.vpl), moeda, idioma)}</td><td className="dir mono">{fmtReais(resultado.proposta.vpl, idioma)}</td></tr>
              <tr><td colSpan={4}>{T.precoTabela}</td><td className="dir mono">{fmtMoeda(conv(resultado.preco), moeda, idioma)}</td><td className="dir mono">{fmtReais(resultado.preco, idioma)}</td></tr>
            </tfoot>
          </table>
          <p className="dica" lang={idioma}>{T.nota(nomeNoIdioma(moeda))}</p>
        </div>
      )}
    </details>
  );
}
