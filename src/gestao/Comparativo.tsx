import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { Projeto, FotoRegistro } from './dados';
import { CLASSES, GRUPOS, type Fotografia, type Indicadores } from './motor';
import { mesCurto, numero, pct, real, realCurto, listaMeses } from './formatos';
import { GraficoBarras, GraficoLinhas, GraficoPonte } from './graficos';
import { exportarComparativo } from './exportar';

type Dados = Pick<Fotografia, 'meses' | 'linhas' | 'totais' | 'totaisGrupo'> & Partial<Pick<Fotografia, 'indicadores' | 'curvaAcumulada'>> & { resumo?: Record<string, unknown> | null };
export type FotoMontada = { foto: FotoRegistro; dados: Dados };

export const resultadoDe = (d: Dados) => d.totaisGrupo.receita + d.totaisGrupo.custo + d.totaisGrupo.financiamento;
export const indicadoresDe = (d: Dados): Partial<Indicadores> => (d.indicadores ?? (d.resumo as { indicadores?: Indicadores } | null)?.indicadores ?? {});
const curvaDe = (d: Dados): number[] => d.curvaAcumulada ?? ((d.resumo as { curvaAcumulada?: number[] } | null)?.curvaAcumulada ?? []);
export const rotuloFoto = (f: FotoRegistro) => (f.base ? 'Base 0' : f.data_corte ? mesCurto(f.data_corte) : f.nome);

type Variacao = 'nenhuma' | 'base' | 'anterior';

export function Comparativo({ projeto, fotos }: { projeto: Projeto; fotos: FotoMontada[] }) {
  const [ocultas, setOcultas] = useState<string[]>([]);
  const [variacao, setVariacao] = useState<Variacao>('base');
  const [aberta, setAberta] = useState<string | null>(null);
  const [soFechadas, setSoFechadas] = useState(false);
  const lista = fotos.filter((f) => !ocultas.includes(f.foto.id) && (!soFechadas || f.foto.status === 'fechada' || f.foto.base));
  if (!fotos.length) return <div className="cartao"><p className="sub">Crie a Base 0 e pelo menos um acompanhamento para comparar.</p></div>;
  const ref = (k: number) => (variacao === 'base' ? lista.find((x) => x.foto.base) ?? lista[0] : lista[k - 1]);
  const delta = (k: number, v: (d: Dados) => number) => {
    if (variacao === 'nenhuma' || k === 0) return null;
    const r = ref(k); if (!r || r === lista[k]) return null;
    return v(lista[k].dados) - v(r.dados);
  };
  const celulas = (v: (d: Dados) => number, sinal = 1, fmt: (x: number) => string = (x) => numero(x)) => lista.map((f, k) => {
    const d = delta(k, v);
    const val = sinal * v(f.dados);
    return [
      <td key={`v${k}`} className={`num ${val < 0 ? 'negativo' : ''}`}>{fmt(val)}</td>,
      variacao !== 'nenhuma' && k > 0 ? <td key={`d${k}`} className={`num delta ${d == null ? '' : sinal * d < 0 ? 'negativo' : 'positivo'}`}>{d == null || Math.abs(d) < 0.5 ? '' : `${sinal * d > 0 ? '+' : ''}${fmt(sinal * d)}`}</td> : null,
    ];
  });
  const indic = (nome: string, v: (i: Partial<Indicadores>) => string) => (
    <tr><td className="fixa">{nome}</td>{lista.map((f, k) => [<td key={`v${k}`} className="num">{v(indicadoresDe(f.dados))}</td>, variacao !== 'nenhuma' && k > 0 ? <td key={`d${k}`} /> : null])}</tr>
  );

  return (
    <>
      <div className="acoes-linha">
        <div className="filtros-status" role="group" aria-label="Fotografias no comparativo" style={{ margin: 0 }}>
          {fotos.map((f) => (
            <button key={f.foto.id} className={!ocultas.includes(f.foto.id) ? 'ativo' : ''} onClick={() => setOcultas((o) => (o.includes(f.foto.id) ? o.filter((x) => x !== f.foto.id) : [...o, f.foto.id]))}>
              {rotuloFoto(f.foto)}{f.foto.status === 'aberta' && !f.foto.base ? ' (em edição)' : ''}
            </button>
          ))}
        </div>
        <label className="marcador"><input type="checkbox" checked={soFechadas} onChange={(e) => setSoFechadas(e.target.checked)} /> Só fechadas</label>
        <label>Variação <select value={variacao} onChange={(e) => setVariacao(e.target.value as Variacao)}>
          <option value="base">contra a Base 0</option><option value="anterior">contra a anterior</option><option value="nenhuma">não mostrar</option>
        </select></label>
        <button className="botao" onClick={() => exportarComparativo(projeto, lista)}><Download size={16} /> Excel</button>
      </div>
      <div className="grade-gestao-rolagem">
        <table className="grade-gestao comparativo">
          <thead>
            <tr><th className="fixa">Resultados (R$)</th>{lista.map((f, k) => [<th key={`h${k}`}>{rotuloFoto(f.foto)}<span className="sub-th">{f.foto.nome}</span></th>, variacao !== 'nenhuma' && k > 0 ? <th key={`hd${k}`} className="delta">Δ</th> : null])}</tr>
          </thead>
          <tbody>
            {GRUPOS.map((g) => [
              <tr key={g.id} className="linha-grupo"><td className="fixa">{g.nome}</td>{celulas((d) => d.totaisGrupo[g.id])}</tr>,
              ...CLASSES.filter((c) => c.grupo === g.id).map((c) => (
                <tr key={c.id} className={`clicavel ${aberta === c.id ? 'selecionada' : ''}`} onClick={() => setAberta(aberta === c.id ? null : c.id)} title="Clique para ver o mês a mês">
                  <td className="fixa recuo">{c.nome}</td>{celulas((d) => d.totais[c.id] ?? 0, c.sinal)}
                </tr>
              )),
            ])}
            <tr className="linha-resultado"><td className="fixa">Resultado</td>{celulas(resultadoDe)}</tr>
            <tr><td className="fixa">Margem</td>{lista.map((f, k) => {
              const m = f.dados.totaisGrupo.receita ? (resultadoDe(f.dados) / f.dados.totaisGrupo.receita) * 100 : null;
              const r = k > 0 && variacao !== 'nenhuma' ? ref(k) : null;
              const mr = r && r.dados.totaisGrupo.receita ? (resultadoDe(r.dados) / r.dados.totaisGrupo.receita) * 100 : null;
              return [<td key={`v${k}`} className="num">{pct(m, 1)}</td>, variacao !== 'nenhuma' && k > 0 ? <td key={`d${k}`} className={`num delta ${m != null && mr != null && m - mr < 0 ? 'negativo' : 'positivo'}`}>{m != null && mr != null && Math.abs(m - mr) >= 0.05 ? `${m - mr > 0 ? '+' : ''}${numero(m - mr, 1)} p.p.` : ''}</td> : null];
            })}</tr>
            {indic('Exposição máxima de caixa', (i) => (i.exposicaoMaxima == null ? '—' : numero(i.exposicaoMaxima)))}
            {indic('TIR (a.a.)', (i) => (i.tirAa == null ? '—' : pct(i.tirAa, 1)))}
            {indic('VPL', (i) => (i.vpl == null ? '—' : numero(i.vpl)))}
            {indic('Payback', (i) => (i.payback ? mesCurto(i.payback) : '—'))}
            {indic('Obra realizada', (i) => (i.obraRealizada == null ? '—' : pct(i.obraRealizada, 1)))}
          </tbody>
        </table>
      </div>
      {aberta && <DetalheClasse classe={aberta} fotos={lista} projeto={projeto} />}
    </>
  );
}

function DetalheClasse({ classe, fotos, projeto }: { classe: string; fotos: FotoMontada[]; projeto: Projeto }) {
  const c = CLASSES.find((x) => x.id === classe)!;
  const meses = listaMeses(projeto.inicio, projeto.termino);
  const series = fotos.map((f, k) => {
    let a = 0;
    const mapa = new Map(f.dados.meses.map((m, i) => [m, f.dados.linhas[classe]?.[i] ?? 0]));
    return { nome: rotuloFoto(f.foto), valores: meses.map((m) => (a += mapa.get(m) ?? 0)), tracejada: f.foto.base && k === 0 };
  });
  return (
    <div className="cartao" style={{ marginTop: 16 }}>
      <h3>{c.nome}: acumulado mês a mês</h3>
      <GraficoLinhas rotulo={`${c.nome} acumulado por fotografia`} rotulos={meses.map(mesCurto)} series={series} formato={realCurto} detalhe={(v) => real(v)} />
    </div>
  );
}

export function Evolucao({ projeto, fotos }: { projeto: Projeto; fotos: FotoMontada[] }) {
  const lista = fotos;
  const base = lista.find((f) => f.foto.base);
  const ultima = lista[lista.length - 1];
  const ponte = useMemo(() => {
    if (!base || !ultima || base === ultima) return null;
    // receita e financiamento num passo cada; custos por classe (só as que mudaram)
    const passos: { nome: string; valor: number }[] = [{ nome: 'Receita', valor: ultima.dados.totaisGrupo.receita - base.dados.totaisGrupo.receita }];
    for (const c of CLASSES.filter((x) => x.grupo === 'custo')) {
      const v = c.sinal * ((ultima.dados.totais[c.id] ?? 0) - (base.dados.totais[c.id] ?? 0));
      if (Math.abs(v) >= 1) passos.push({ nome: c.nome, valor: v });
    }
    passos.push({ nome: 'Financiamento', valor: ultima.dados.totaisGrupo.financiamento - base.dados.totaisGrupo.financiamento });
    return passos.filter((p) => Math.abs(p.valor) >= 1);
  }, [base, ultima]);
  if (!lista.length) return <div className="cartao"><p className="sub">Sem fotografias.</p></div>;
  const meses = listaMeses(projeto.inicio, projeto.termino);
  const curvas = lista.map((f) => {
    const cv = curvaDe(f.dados);
    const mapa = new Map(f.dados.meses.map((m, i) => [m, cv[i]]));
    return { nome: rotuloFoto(f.foto), valores: meses.map((m) => (mapa.get(m) ?? null) as number | null), tracejada: f.foto.base };
  }).filter((s) => s.valores.some((v) => v));
  return (
    <>
      <div className="cartao">
        <h3>Resultado por fotografia</h3>
        <GraficoBarras rotulo="Resultado de cada fotografia" rotulos={lista.map((f) => rotuloFoto(f.foto))} valores={lista.map((f) => resultadoDe(f.dados))} formato={realCurto} />
      </div>
      <div className="cartao">
        <h3>Margem por fotografia</h3>
        <GraficoLinhas rotulo="Margem de cada fotografia" rotulos={lista.map((f) => rotuloFoto(f.foto))}
          series={[{ nome: 'Margem', valores: lista.map((f) => (f.dados.totaisGrupo.receita ? (resultadoDe(f.dados) / f.dados.totaisGrupo.receita) * 100 : null)) }]}
          formato={(v) => `${numero(v, 1)}%`} detalhe={(v) => pct(v, 1)} altura={200} />
      </div>
      {ponte && base && ultima && (
        <div className="cartao">
          <h3>O que mudou o resultado: Base 0 → {rotuloFoto(ultima.foto)}</h3>
          <GraficoPonte rotulo="Ponte do resultado da Base 0 até a última fotografia" inicio={{ nome: 'Base 0', valor: resultadoDe(base.dados) }} fim={{ nome: rotuloFoto(ultima.foto), valor: resultadoDe(ultima.dados) }} passos={ponte} formato={realCurto} />
          <p className="sub">Verde aumenta o resultado; vermelho reduz. Custo que subiu aparece em vermelho.</p>
        </div>
      )}
      {curvas.length > 0 && (
        <div className="cartao">
          <h3>Curva de obra acumulada</h3>
          <GraficoLinhas rotulo="Curvas de obra por fotografia" rotulos={meses.map(mesCurto)} series={curvas} formato={(v) => `${numero(v, 0)}%`} detalhe={(v) => pct(v, 1)} />
        </div>
      )}
    </>
  );
}
