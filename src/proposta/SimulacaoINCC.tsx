// Simulação de INCC: corrige só o fluxo da proposta e mostra, mês a mês, quanto o cliente pagaria de correção.
// Compara essa correção (em valor presente) com o desconto não aplicado (o PV da proposta acima da tabela).
// O INCC corrige cada parcela desde o mês da tabela até o vencimento, parando no mês da entrega (habite-se).
import { useMemo, useState } from 'react';
import { fmtReal, mesesEntre, somarMeses, type ConfigEmpreendimento, type Parcela } from './motor';

const num = (t: string) => Number(String(t).trim().replace(/\s|%/g, '').replace(',', '.'));
const mesTxt = (m: string) => { const [a, mm] = m.split('-'); return `${mm}/${a}`; };

export function SimulacaoINCC({ cfg, proposta, unidade, pvSobra }: { cfg: ConfigEmpreendimento; proposta: Parcela[]; unidade: string; /** PV da proposta acima da tabela (o desconto não aplicado, em valor presente) */ pvSobra: number }) {
  const [inccTxt, setInccTxt] = useState('6');
  const incc = num(inccTxt);
  const valido = Number.isFinite(incc) && incc > -50 && incc < 100;
  const iMes = valido ? Math.pow(1 + incc / 100, 1 / 12) - 1 : 0;
  const entrega = mesesEntre(cfg.mesTabela, cfg.mesEntrega);

  const calc = useMemo(() => {
    const corr = (p: Parcela) => p.valor * Math.pow(1 + iMes, Math.max(0, Math.min(p.mes, entrega)));
    const vp = (valor: number, p: Parcela) => valor * Math.pow(1 + cfg.taxaVP, -p.mesVP);
    const meses = new Map<number, { valor: number; corrigido: number; vpCorrecao: number }>();
    for (const p of proposta) {
      const m = meses.get(p.mes) ?? { valor: 0, corrigido: 0, vpCorrecao: 0 };
      const c = corr(p);
      m.valor += p.valor; m.corrigido += c; m.vpCorrecao += vp(c - p.valor, p);
      meses.set(p.mes, m);
    }
    let acum = 0;
    const linhas = [...meses.entries()].sort((a, b) => a[0] - b[0]).map(([mes, v]) => {
      acum += v.corrigido - v.valor;
      return { mes: somarMeses(cfg.mesTabela, mes), ...v, correcao: v.corrigido - v.valor, acumulada: acum };
    });
    const total = linhas.reduce((t, l) => ({ valor: t.valor + l.valor, corrigido: t.corrigido + l.corrigido, vpCorrecao: t.vpCorrecao + l.vpCorrecao }), { valor: 0, corrigido: 0, vpCorrecao: 0 });
    return { linhas, total, correcao: total.corrigido - total.valor };
  }, [cfg, proposta, iMes, entrega]);

  const sobra = Math.max(0, pvSobra);
  const cobre = sobra + 0.005 >= calc.total.vpCorrecao;

  const baixar = () => {
    const n = (v: number) => v.toFixed(2).replace('.', ',');
    const cab = ['Mês', 'Parcela da proposta', `Valor corrigido (INCC ${inccTxt}% a.a.)`, 'Correção do mês', 'Correção acumulada'];
    const linhas = calc.linhas.map((l) => [mesTxt(l.mes), n(l.valor), n(l.corrigido), n(l.correcao), n(l.acumulada)]);
    const tot = ['Total', n(calc.total.valor), n(calc.total.corrigido), n(calc.correcao), ''];
    const vpl = [`Correção em valor presente (${(cfg.taxaVP * 100).toFixed(2).replace('.', ',')}% a.m.)`, '', '', n(calc.total.vpCorrecao), ''];
    const sob = ['Desconto não aplicado (PV acima da tabela)', '', '', n(sobra), ''];
    const csv = '\ufeff' + [cab, ...linhas, tot, vpl, sob].map((l) => l.join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `Fluxo ${unidade} - correcao INCC ${inccTxt.replace(',', '.')}%.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <details className="prop-bloco simulacao-incc">
      <summary><h2>Simulação de INCC</h2><span className="sub">quanto o cliente pagaria de correção nesta proposta</span></summary>
      <div className="incc-topo">
        <label>INCC estimado (% ao ano)
          <input inputMode="decimal" value={inccTxt} onChange={(e) => setInccTxt(e.target.value)} aria-label="INCC estimado ao ano" />
        </label>
        <span className="sub">Corrige cada parcela da proposta do mês da tabela até o vencimento, parando na entrega ({mesTxt(cfg.mesEntrega)}). Equivale a {(iMes * 100).toLocaleString('pt-BR', { maximumFractionDigits: 3 })}% ao mês.</span>
        <button type="button" className="botao" onClick={baixar} disabled={!valido}>Baixar planilha (Excel)</button>
      </div>
      {!valido ? <p className="erro">Informe o INCC em % ao ano, por exemplo 6 ou 5,5.</p> : (
        <>
          <table className="tabela incc-tabela">
            <tbody>
              <tr><td>Proposta sem correção</td><td className="dir mono">{fmtReal(calc.total.valor)}</td></tr>
              <tr><td>Proposta corrigida pelo INCC</td><td className="dir mono">{fmtReal(calc.total.corrigido)}</td></tr>
              <tr><td><strong>Correção que o cliente pagaria</strong></td><td className="dir mono"><strong>{fmtReal(calc.correcao)}</strong></td></tr>
              <tr className="sub"><td>A mesma correção em valor presente ({(cfg.taxaVP * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% a.m.)</td><td className="dir mono">{fmtReal(calc.total.vpCorrecao)}</td></tr>
              <tr><td>Desconto não aplicado (PV da proposta acima da tabela)</td><td className="dir mono">{fmtReal(sobra)}</td></tr>
            </tbody>
          </table>
          <p className={`incc-veredito ${cobre ? 'bom' : 'ruim'}`}>
            {cobre
              ? <>Cobre: o desconto não aplicado ({fmtReal(sobra)}) é maior que a correção em valor presente ({fmtReal(calc.total.vpCorrecao)}).</>
              : <>Não cobre: faltam {fmtReal(calc.total.vpCorrecao - sobra)} em valor presente para o desconto não aplicado cobrir a correção.</>}
          </p>
          <details className="incc-meses">
            <summary>Fluxo mês a mês ({calc.linhas.length} meses)</summary>
            <div className="tabela-rolagem">
              <table className="tabela">
                <thead><tr><th>Mês</th><th className="dir">Parcela da proposta</th><th className="dir">Valor corrigido</th><th className="dir">Correção do mês</th><th className="dir">Correção acumulada</th></tr></thead>
                <tbody>{calc.linhas.map((l) => (
                  <tr key={l.mes}><td>{mesTxt(l.mes)}</td><td className="dir mono">{fmtReal(l.valor)}</td><td className="dir mono">{fmtReal(l.corrigido)}</td><td className="dir mono">{fmtReal(l.correcao)}</td><td className="dir mono">{fmtReal(l.acumulada)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </details>
  );
}
