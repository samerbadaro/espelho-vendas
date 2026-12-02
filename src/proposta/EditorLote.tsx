// Editor da proposta de lote: escolha do plano da tabela e ajustes dentro dele, sem valor presente.
import { useEffect, useMemo, useState } from 'react';
import { fmtData, fmtReal, type ConfigEmpreendimento, type Unidade } from './motor';
import { escolhaPadrao, resultadoLote, seriesDoPlano, ROTULO_SISTEMA, type EscolhaLote, type Plano } from './lote';
import type { EstadoEditor } from './Proposta';

const pctTxt = (v: number, casas = 2) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: casas })}%`;
const lerPct = (t: string) => { const n = Number(t.replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n / 100 : null; };
const ROTULO_ALC = { automatica: 'Automática', vendas: 'Sec. Vendas', admin: 'Administrador' } as const;

export function EditorLote({ cfg, unidade, planos, dataBase, dias, escolhaInicial, somenteLeitura, podeAjustarCondicoes, automatica, aoMudar }: {
  cfg: ConfigEmpreendimento; unidade: Unidade; planos: Plano[]; dataBase: string; dias: number[];
  escolhaInicial?: EscolhaLote | null; somenteLeitura: boolean; podeAjustarCondicoes: boolean; automatica: boolean;
  aoMudar: (e: EstadoEditor & { plano: EscolhaLote }) => void;
}) {
  const [esc, setEsc] = useState<EscolhaLote>(() => {
    const p = planos.find((x) => x.id === escolhaInicial?.plano_id) ?? planos[0];
    return escolhaInicial && p ? { ...escolhaPadrao(p), ...escolhaInicial } : escolhaPadrao(p);
  });
  const [dia, setDia] = useState(dias.includes(10) ? 10 : dias[0] ?? 10);
  const [txt, setTxt] = useState({ sinal: '', desconto: '', juros: '' });
  const plano = planos.find((x) => x.id === esc.plano_id) ?? planos[0];
  useEffect(() => setTxt({ sinal: pctTxt(esc.sinal_pct).replace('%', ''), desconto: pctTxt(esc.desconto).replace('%', ''), juros: pctTxt(esc.juros_am, 4).replace('%', '') }), [esc.plano_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const series = useMemo(() => seriesDoPlano(plano, esc, unidade.preco ?? 0, dataBase, dia), [plano, esc, unidade.preco, dataBase, dia]);
  const r = useMemo(() => resultadoLote(cfg, unidade, plano, esc, series, { dataMinima: dataBase, automatica }), [cfg, unidade, plano, esc, series, dataBase, automatica]);
  useEffect(() => {
    aoMudar({ series, comissaoPct: cfg.comissao.percentual, parteSinal: cfg.comissao.parteDoSinal, coordenacaoPct: cfg.comissao.coordenacao ?? 0,
      coordenacaoParcelas: cfg.comissao.coordenacaoParcelas ?? 2, resultado: r, plano: r.escolha });
  }, [r]); // eslint-disable-line react-hooks/exhaustive-deps

  const escolherPlano = (id: string) => { const p = planos.find((x) => x.id === id); if (p) setEsc(escolhaPadrao(p)); };
  const muda = (k: keyof EscolhaLote, v: number) => setEsc((e) => ({ ...e, [k]: v }));
  const previa = (p: Plano) => {
    const e = escolhaPadrao(p);
    const s = seriesDoPlano(p, e, unidade.preco ?? 0, dataBase, dia);
    return s.filter((x) => x.periodicidade !== 'Sinal').map((x) => `${x.qtd}× ${fmtReal(x.valor)}`).join(' + ') || 'tudo no sinal';
  };

  return (
    <div className="prop-bloco lote-editor">
      <h2>Plano de pagamento</h2>
      <div className="planos-lote" role="radiogroup" aria-label="Planos da tabela">
        {planos.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={p.id === plano.id} className={`plano-lote${p.id === plano.id ? ' ativo' : ''}`}
            disabled={somenteLeitura} onClick={() => escolherPlano(p.id)}>
            <strong>{p.nome}</strong>
            <span>{p.desconto ? `${pctTxt(p.desconto)} de desconto · ` : ''}sinal {pctTxt(p.sinal_pct)} em até {p.sinal_vezes}x</span>
            <span className="sub">{previa(p)}</span>
            <span className="sub">{p.sistema === 'price' ? `${pctTxt(p.juros_am, 4)} a.m. · ${ROTULO_SISTEMA[p.sistema]}` : 'Sem juros'}{p.indice ? ` · correção ${p.indice}` : ' · fixas'}</span>
          </button>
        ))}
      </div>

      <div className="grade-campos lote-ajustes">
        <label>Sinal (%)<input inputMode="decimal" value={txt.sinal} disabled={somenteLeitura}
          onChange={(e) => { setTxt({ ...txt, sinal: e.target.value }); const v = lerPct(e.target.value); if (v != null && v > 0 && v <= 1) muda('sinal_pct', v); }} /></label>
        <label>Sinal em (vezes)<input type="number" min={1} max={60} value={esc.sinal_vezes} disabled={somenteLeitura}
          onChange={(e) => muda('sinal_vezes', Math.max(1, Math.min(60, Number(e.target.value) || 1)))} /></label>
        {plano.saldo.map((s, k) => (
          <label key={k}>{s.periodicidade} ({pctTxt(s.pct, 0)} do saldo)<input type="number" min={1} max={480} value={esc.qtds[k] ?? s.qtd} disabled={somenteLeitura}
            onChange={(e) => setEsc((x) => { const q = [...x.qtds]; q[k] = Math.max(1, Math.min(480, Number(e.target.value) || 1)); return { ...x, qtds: q }; })} /></label>
        ))}
        <label>Vencimento (dia)
          <select value={dia} disabled={somenteLeitura} onChange={(e) => setDia(Number(e.target.value))}>{dias.map((d) => <option key={d} value={d}>{d}</option>)}</select>
        </label>
        {podeAjustarCondicoes && <>
          <label>Desconto (%)<input inputMode="decimal" value={txt.desconto} disabled={somenteLeitura}
            onChange={(e) => { setTxt({ ...txt, desconto: e.target.value }); const v = lerPct(e.target.value); if (v != null && v >= 0 && v < 1) muda('desconto', v); }} /></label>
          {plano.sistema === 'price' && <label>Juros (% a.m.)<input inputMode="decimal" value={txt.juros} disabled={somenteLeitura}
            onChange={(e) => { setTxt({ ...txt, juros: e.target.value }); const v = lerPct(e.target.value); if (v != null && v >= 0 && v < 0.05) muda('juros_am', v); }} /></label>}
        </>}
      </div>

      <div className="grade-numeros lote-numeros">
        <div><span>Preço de tabela</span><strong>{fmtReal(r.preco)}</strong></div>
        <div><span>Valor do lote{esc.desconto ? ` (−${pctTxt(esc.desconto)})` : ''}</span><strong>{fmtReal(r.escolha.valor)}</strong></div>
        <div><span>Total das parcelas</span><strong>{fmtReal(r.proposta.total)}</strong></div>
        <div><span>Comissão destacada</span><strong>{fmtReal(r.comissao.destacada)}</strong></div>
        <div><span>Aprovação</span><strong>{ROTULO_ALC[r.escolha.alcada ?? 'vendas']}</strong></div>
      </div>

      <table className="tabela lote-parcelas">
        <thead><tr><th>Série</th><th className="dir">Parcelas</th><th>Vencimentos</th><th className="dir">Valor</th><th className="dir">Total</th></tr></thead>
        <tbody>{series.map((s) => (
          <tr key={s.id}><td>{s.periodicidade}</td><td className="dir">{s.qtd}</td><td>{fmtData(s.vencimento)}{s.qtd > 1 ? ' em diante' : ''}</td>
            <td className="dir mono">{fmtReal(s.valor)}</td><td className="dir mono">{fmtReal(s.valor * s.qtd)}</td></tr>
        ))}</tbody>
      </table>
      <p className="dica">{plano.sistema === 'price' ? `Saldo pela Tabela Price a ${pctTxt(esc.juros_am, 4)} ao mês${plano.carencia ? ', com juros durante o sinal' : ''}.` : 'Saldo sem juros.'}{plano.indice ? ` Parcelas corrigidas pelo ${plano.indice}.` : ' Parcelas fixas.'} No loteamento não há cálculo de valor presente: a aprovação segue o plano.</p>
      {r.avisos.length > 0 && <div className="alerta">{r.avisos.map((a, i) => <p key={i} className={a.nivel === 'erro' ? 'erro' : ''}>{a.texto}</p>)}</div>}
    </div>
  );
}
