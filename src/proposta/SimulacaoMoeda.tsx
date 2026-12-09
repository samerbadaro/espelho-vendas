// Simulação em dólar e euro: a proposta continua em reais; aqui ela aparece convertida
// pela cotação do momento (buscada sozinha) ou por uma cotação informada.
import { useEffect, useState } from 'react';
import { PERIODICIDADES, dataDaParcela, fmtData, fmtReal, type Resultado, type Serie } from './motor';

type Moeda = 'USD' | 'EUR';
interface Cotacao { moeda: Moeda; valor: number; quando: string; fonte: string }

const SIMBOLO: Record<Moeda, string> = { USD: 'US$', EUR: '€' };
const NOME: Record<Moeda, string> = { USD: 'dólar', EUR: 'euro' };
const fmtMoeda = (v: number, m: Moeda) => `${SIMBOLO[m]} ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const lerTaxa = (t: string) => Number(String(t).trim().replace(/\s|R\$/g, '').replace(/\./g, (m, i, s) => (s.includes(',') ? '' : m)).replace(',', '.'));
const fmtTaxa = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const quandoTxt = (q: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(q);
  return m ? `${m[3]}/${m[2]} às ${m[4]}h${m[5]}` : q;
};

let guardadas: { cotacoes: Cotacao[]; em: number } | null = null;

export function SimulacaoMoeda({ series, resultado }: { series: Serie[]; resultado: Resultado }) {
  const [moeda, setMoeda] = useState<Moeda | null>(null);
  const [cotacoes, setCotacoes] = useState<Cotacao[] | null>(guardadas?.cotacoes ?? null);
  const [erro, setErro] = useState('');
  const [manual, setManual] = useState<Record<Moeda, string>>({ USD: '', EUR: '' });

  const buscar = async (forcar = false) => {
    if (!forcar && guardadas && Date.now() - guardadas.em < 10 * 60 * 1000) { setCotacoes(guardadas.cotacoes); return; }
    setErro('');
    try {
      const r = await fetch('/api/cotacao');
      const j = (await r.json()) as { cotacoes?: Cotacao[]; erro?: string };
      if (!j.cotacoes) throw new Error(j.erro || 'sem cotação');
      guardadas = { cotacoes: j.cotacoes, em: Date.now() };
      setCotacoes(j.cotacoes);
    } catch { setErro('Não foi possível buscar a cotação agora. Informe a cotação abaixo.'); }
  };
  useEffect(() => { if (moeda && !cotacoes) buscar(); }, [moeda]); // eslint-disable-line react-hooks/exhaustive-deps

  const auto = moeda ? cotacoes?.find((c) => c.moeda === moeda) : undefined;
  const digitada = moeda ? lerTaxa(manual[moeda]) : NaN;
  const usandoManual = !!moeda && manual[moeda].trim() !== '' && digitada > 0;
  const taxa = usandoManual ? digitada : auto?.valor ?? 0;
  const conv = (v: number) => (taxa > 0 ? v / taxa : 0);
  const rotulo = (s: Serie) => (s.periodicidade === 'Financiamento' && s.qtd > 1 ? 'Financiamento direto' : PERIODICIDADES.find((p) => p.valor === s.periodicidade)?.rotulo ?? s.periodicidade);

  return (
    <details className="prop-bloco simulacao-moeda">
      <summary><h2>Simulação em dólar e euro</h2><span className="sub">a proposta convertida pela cotação do momento ou por uma cotação informada</span></summary>
      <div className="moeda-topo">
        <div className="moeda-escolha" role="radiogroup" aria-label="Moeda">
          {(['USD', 'EUR'] as Moeda[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={moeda === m} className={moeda === m ? 'ativo' : ''} onClick={() => setMoeda(m)}>{SIMBOLO[m]} {NOME[m]}</button>
          ))}
        </div>
        {moeda && (
          <div className="moeda-cotacao">
            <label>Cotação ({SIMBOLO[moeda]} 1 = R$)
              <input inputMode="decimal" value={manual[moeda]} placeholder={auto ? fmtTaxa(auto.valor) : '5,4000'}
                onChange={(e) => setManual({ ...manual, [moeda]: e.target.value })} />
            </label>
            <span className="sub">
              {usandoManual
                ? <>Cotação informada por você. <button type="button" className="mini" onClick={() => setManual({ ...manual, [moeda]: '' })}>Usar a de agora</button></>
                : auto ? <>Cotação de {quandoTxt(auto.quando)} · {auto.fonte}. <button type="button" className="mini" onClick={() => buscar(true)}>Atualizar</button></>
                  : erro || 'Buscando a cotação…'}
            </span>
          </div>
        )}
      </div>
      {moeda && taxa > 0 && (
        <div className="tabela-rolagem">
          <table className="tabela moeda-tabela">
            <thead><tr><th>Série</th><th className="dir">Parc.</th><th>Vencimentos</th><th className="dir">Parcela ({SIMBOLO[moeda]})</th><th className="dir">Total ({SIMBOLO[moeda]})</th><th className="dir">Total (R$)</th></tr></thead>
            <tbody>
              {series.filter((s) => s.qtd > 0).map((s) => (
                <tr key={s.id}>
                  <td>{rotulo(s)}</td>
                  <td className="dir mono">{s.qtd}</td>
                  <td className="mono">{s.vencimento ? (s.qtd > 1 ? `${fmtData(s.vencimento)} a ${fmtData(dataDaParcela(s, s.qtd - 1))}` : fmtData(s.vencimento)) : '—'}</td>
                  <td className="dir mono">{fmtMoeda(conv(s.valor), moeda)}</td>
                  <td className="dir mono">{fmtMoeda(conv(s.valor * s.qtd), moeda)}</td>
                  <td className="dir mono">{fmtReal(s.valor * s.qtd)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={4}><strong>Total da proposta</strong></td><td className="dir mono"><strong>{fmtMoeda(conv(resultado.proposta.total), moeda)}</strong></td><td className="dir mono">{fmtReal(resultado.proposta.total)}</td></tr>
              <tr><td colSpan={4}>Valor presente (PV) da proposta</td><td className="dir mono">{fmtMoeda(conv(resultado.proposta.vpl), moeda)}</td><td className="dir mono">{fmtReal(resultado.proposta.vpl)}</td></tr>
              <tr><td colSpan={4}>Preço de tabela da unidade</td><td className="dir mono">{fmtMoeda(conv(resultado.preco), moeda)}</td><td className="dir mono">{fmtReal(resultado.preco)}</td></tr>
            </tfoot>
          </table>
          <p className="dica">Simulação: o contrato e os boletos são sempre em reais. Os valores em {NOME[moeda]} mudam com a cotação.</p>
        </div>
      )}
    </details>
  );
}
