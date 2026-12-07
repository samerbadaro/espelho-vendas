// Simulação de INCC: compara a proposta sem correção com o fluxo corrigido pelo INCC até a entrega.
// Pergunta que responde: “se eu vender sem correção, o que ganho no PV cobre a correção de que abro mão?”
// O INCC corrige cada parcela desde o mês da tabela até o vencimento, parando no mês da entrega (habite-se).
import { useMemo, useState } from 'react';
import { fmtReal, mesesEntre, somarMeses, type ConfigEmpreendimento, type Parcela } from './motor';

const num = (t: string) => Number(String(t).trim().replace(/\s|%/g, '').replace(',', '.'));
const pct = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
const mesTxt = (m: string) => { const [a, mm] = m.split('-'); return `${mm}/${a}`; };

export function SimulacaoINCC({ cfg, tabela, proposta, unidade }: { cfg: ConfigEmpreendimento; tabela: Parcela[]; proposta: Parcela[]; unidade: string }) {
  const [inccTxt, setInccTxt] = useState('6');
  const incc = num(inccTxt);
  const valido = Number.isFinite(incc) && incc > -50 && incc < 100;
  const iMes = valido ? Math.pow(1 + incc / 100, 1 / 12) - 1 : 0;
  const entrega = mesesEntre(cfg.mesTabela, cfg.mesEntrega);

  const calc = useMemo(() => {
    const corr = (p: Parcela) => p.valor * Math.pow(1 + iMes, Math.max(0, Math.min(p.mes, entrega)));
    const vp = (valor: number, p: Parcela) => valor * Math.pow(1 + cfg.taxaVP, -p.mesVP);
    const soma = (ps: Parcela[], f: (p: Parcela) => number) => ps.reduce((t, p) => t + f(p), 0);
    const r = {
      tabela: { nominal: soma(tabela, (p) => p.valor), vpl: soma(tabela, (p) => vp(p.valor, p)) },
      tabelaIncc: { nominal: soma(tabela, corr), vpl: soma(tabela, (p) => vp(corr(p), p)) },
      proposta: { nominal: soma(proposta, (p) => p.valor), vpl: soma(proposta, (p) => vp(p.valor, p)) },
      propostaIncc: { nominal: soma(proposta, corr), vpl: soma(proposta, (p) => vp(corr(p), p)) },
    };
    // mês a mês
    const meses = new Map<number, { t: number; ti: number; p: number; pi: number }>();
    const add = (ps: Parcela[], k1: 't' | 'p', k2: 'ti' | 'pi') => ps.forEach((p) => {
      const m = meses.get(p.mes) ?? { t: 0, ti: 0, p: 0, pi: 0 };
      m[k1] += p.valor; m[k2] += corr(p); meses.set(p.mes, m);
    });
    add(tabela, 't', 'ti'); add(proposta, 'p', 'pi');
    const linhas = [...meses.entries()].sort((a, b) => a[0] - b[0]).map(([mes, v]) => ({ mes: somarMeses(cfg.mesTabela, mes), ...v }));
    return { ...r, linhas };
  }, [cfg, tabela, proposta, iMes, entrega]);

  const difVpl = calc.proposta.vpl - calc.tabelaIncc.vpl;
  const difNom = calc.proposta.nominal - calc.tabelaIncc.nominal;

  const baixar = () => {
    const n = (v: number) => v.toFixed(2).replace('.', ',');
    const cab = ['Mês', 'Tabela', `Tabela com INCC ${inccTxt}% a.a.`, 'Proposta sem correção', `Proposta com INCC ${inccTxt}% a.a.`];
    const linhas = calc.linhas.map((l) => [mesTxt(l.mes), n(l.t), n(l.ti), n(l.p), n(l.pi)]);
    const tot = ['Total', n(calc.tabela.nominal), n(calc.tabelaIncc.nominal), n(calc.proposta.nominal), n(calc.propostaIncc.nominal)];
    const vplL = [`VPL (${(cfg.taxaVP * 100).toFixed(2).replace('.', ',')}% a.m.)`, n(calc.tabela.vpl), n(calc.tabelaIncc.vpl), n(calc.proposta.vpl), n(calc.propostaIncc.vpl)];
    const csv = '﻿' + [cab, ...linhas, tot, vplL].map((l) => l.join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `Fluxo ${unidade} - simulacao INCC ${inccTxt.replace(',', '.')}%.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <details className="prop-bloco simulacao-incc">
      <summary><h2>Simulação de INCC</h2><span className="sub">a proposta sem correção cobre a correção da tabela?</span></summary>
      <div className="incc-topo">
        <label>INCC estimado (% ao ano)
          <input inputMode="decimal" value={inccTxt} onChange={(e) => setInccTxt(e.target.value)} aria-label="INCC estimado ao ano" />
        </label>
        <span className="sub">Corrige cada parcela do mês da tabela até o vencimento, parando na entrega ({mesTxt(cfg.mesEntrega)}). Equivale a {(iMes * 100).toLocaleString('pt-BR', { maximumFractionDigits: 3 })}% ao mês.</span>
        <button type="button" className="botao" onClick={baixar} disabled={!valido}>Baixar planilha (Excel)</button>
      </div>
      {!valido ? <p className="erro">Informe o INCC em % ao ano, por exemplo 6 ou 5,5.</p> : (
        <>
          <p className={`incc-veredito ${difVpl >= -0.005 ? 'bom' : 'ruim'}`}>
            {difVpl >= -0.005
              ? <>Cobre: vendendo sem correção, o VPL da proposta fica <strong>{fmtReal(difVpl)}</strong> acima da tabela corrigida pelo INCC.</>
              : <>Não cobre: vendendo sem correção, o VPL da proposta fica <strong>{fmtReal(-difVpl)}</strong> abaixo da tabela corrigida pelo INCC.</>}
            {' '}Em valor nominal, a diferença é de {fmtReal(difNom)}.
          </p>
          <table className="tabela incc-tabela">
            <thead><tr><th></th><th className="dir">Tabela</th><th className="dir">Tabela com INCC</th><th className="dir">Proposta sem correção</th><th className="dir">Proposta com INCC</th></tr></thead>
            <tbody>
              <tr><td>Valor total</td><td className="dir mono">{fmtReal(calc.tabela.nominal)}</td><td className="dir mono">{fmtReal(calc.tabelaIncc.nominal)}</td><td className="dir mono"><strong>{fmtReal(calc.proposta.nominal)}</strong></td><td className="dir mono">{fmtReal(calc.propostaIncc.nominal)}</td></tr>
              <tr><td>VPL ({(cfg.taxaVP * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% a.m.)</td><td className="dir mono">{fmtReal(calc.tabela.vpl)}</td><td className="dir mono">{fmtReal(calc.tabelaIncc.vpl)}</td><td className="dir mono"><strong>{fmtReal(calc.proposta.vpl)}</strong></td><td className="dir mono">{fmtReal(calc.propostaIncc.vpl)}</td></tr>
              <tr className="sub"><td>Proposta sem correção × coluna</td><td className="dir">{pct(calc.proposta.vpl / calc.tabela.vpl - 1)}</td><td className="dir">{pct(calc.proposta.vpl / calc.tabelaIncc.vpl - 1)}</td><td></td><td className="dir">{pct(calc.proposta.vpl / calc.propostaIncc.vpl - 1)}</td></tr>
            </tbody>
          </table>
          <details className="incc-meses">
            <summary>Fluxo mês a mês ({calc.linhas.length} meses)</summary>
            <div className="tabela-rolagem">
              <table className="tabela">
                <thead><tr><th>Mês</th><th className="dir">Tabela</th><th className="dir">Tabela com INCC</th><th className="dir">Proposta sem correção</th><th className="dir">Proposta com INCC</th></tr></thead>
                <tbody>{calc.linhas.map((l) => (
                  <tr key={l.mes}><td>{mesTxt(l.mes)}</td><td className="dir mono">{l.t ? fmtReal(l.t) : ''}</td><td className="dir mono">{l.ti ? fmtReal(l.ti) : ''}</td><td className="dir mono">{l.p ? fmtReal(l.p) : ''}</td><td className="dir mono">{l.pi ? fmtReal(l.pi) : ''}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </details>
  );
}
