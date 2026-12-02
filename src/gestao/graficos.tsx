import { useState } from 'react';

/** Cores das séries, em ordem fixa (a mesma série tem sempre a mesma cor). */
export const CORES_SERIE = ['#2F6B4F', '#C27C2C', '#3D6FB6', '#8A4F9E', '#B5473A', '#5E8C8A', '#7A7A2E', '#4B4B4B'];

export type Serie = { nome: string; cor?: string; valores: (number | null)[]; tracejada?: boolean };

const curtoPadrao = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} bi`;
  if (a >= 1e6) return `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (a >= 1e3) return `${(v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
  return v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
};

/** Gráfico de linhas (uma ou mais séries) com eixo único, rótulos espaçados e leitura ao passar o mouse. */
export function GraficoLinhas({ rotulos, series, formato = curtoPadrao, detalhe = formato, altura = 260, rotulo }: {
  rotulos: string[]; series: Serie[]; formato?: (v: number) => string; detalhe?: (v: number) => string; altura?: number; rotulo: string;
}) {
  const [sobre, setSobre] = useState<number | null>(null);
  const W = 760, H = altura, e = 64, d = 16, t = 14, b = 30;
  const todos = series.flatMap((s) => s.valores.filter((v): v is number => v != null && Number.isFinite(v)));
  if (!rotulos.length || !todos.length) return <p className="sub">Sem dados para o gráfico.</p>;
  let min = Math.min(0, ...todos), max = Math.max(...todos);
  if (min === max) { max = max + 1; }
  const folga = (max - min) * 0.06; max += folga; if (min < 0) min -= folga;
  const n = rotulos.length;
  const x = (i: number) => e + (n === 1 ? (W - e - d) / 2 : (i * (W - e - d)) / (n - 1));
  const y = (v: number) => t + (H - t - b) * (1 - (v - min) / (max - min));
  const marcas = [0, 0.25, 0.5, 0.75, 1].map((k) => min + (max - min) * k);
  const cada = Math.max(1, Math.ceil(n / 10));
  const caminho = (vals: (number | null)[]) => {
    let p = ''; let caneta = false;
    vals.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) { caneta = false; return; }
      p += `${caneta ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; caneta = true;
    });
    return p;
  };
  return (
    <div className="grafico-gestao">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={rotulo} onMouseLeave={() => setSobre(null)}>
        {marcas.map((m, i) => (
          <g key={i}>
            <line x1={e} x2={W - d} y1={y(m)} y2={y(m)} className="grade" />
            <text x={e - 6} y={y(m) + 4} textAnchor="end" className="eixo">{formato(m)}</text>
          </g>
        ))}
        {min < 0 && <line x1={e} x2={W - d} y1={y(0)} y2={y(0)} className="zero" />}
        {rotulos.map((r, i) => (i % cada === 0 || i === n - 1) && <text key={i} x={x(i)} y={H - 10} textAnchor="middle" className="eixo">{r}</text>)}
        {series.map((s, k) => (
          <path key={s.nome} d={caminho(s.valores)} fill="none" stroke={s.cor ?? CORES_SERIE[k % CORES_SERIE.length]} strokeWidth={2}
            strokeDasharray={s.tracejada ? '6 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {series.map((s, k) => s.valores.map((v, i) => v != null && (n <= 40 || i === sobre) && (
          <circle key={`${k}-${i}`} cx={x(i)} cy={y(v)} r={i === sobre ? 4.5 : 3} fill={s.cor ?? CORES_SERIE[k % CORES_SERIE.length]} stroke="var(--superficie)" strokeWidth={2} />
        )))}
        {sobre != null && <line x1={x(sobre)} x2={x(sobre)} y1={t} y2={H - b} className="cursor" />}
        {rotulos.map((_, i) => (
          <rect key={i} x={x(i) - (W - e - d) / Math.max(1, n - 1) / 2} y={t} width={(W - e - d) / Math.max(1, n - 1)} height={H - t - b} fill="transparent" onMouseEnter={() => setSobre(i)} />
        ))}
      </svg>
      <div className="grafico-legenda">
        {series.length > 1 && series.map((s, k) => (
          <span key={s.nome}><i style={{ background: s.cor ?? CORES_SERIE[k % CORES_SERIE.length] }} />{s.nome}</span>
        ))}
        {sobre != null && (
          <strong>{rotulos[sobre]}: {series.map((s) => (s.valores[sobre] != null ? `${series.length > 1 ? s.nome + ' ' : ''}${detalhe(s.valores[sobre] as number)}` : null)).filter(Boolean).join(' · ')}</strong>
        )}
      </div>
    </div>
  );
}

/** Barras verticais de um valor por item (pode ter negativos), com rótulo no topo. */
export function GraficoBarras({ rotulos, valores, formato = curtoPadrao, rotulo, cor = CORES_SERIE[0] }: {
  rotulos: string[]; valores: number[]; formato?: (v: number) => string; rotulo: string; cor?: string;
}) {
  const W = 760, H = 240, e = 64, d = 16, t = 22, b = 30;
  if (!valores.length) return null;
  let min = Math.min(0, ...valores), max = Math.max(0, ...valores);
  if (min === max) max = 1;
  const y = (v: number) => t + (H - t - b) * (1 - (v - min) / (max - min));
  const passo = (W - e - d) / valores.length, bw = Math.min(56, passo * 0.6);
  return (
    <div className="grafico-gestao">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={rotulo}>
        <line x1={e} x2={W - d} y1={y(0)} y2={y(0)} className="zero" />
        {valores.map((v, i) => {
          const cx = e + passo * i + passo / 2;
          const y0 = y(Math.max(0, v)), h = Math.abs(y(v) - y(0));
          return (
            <g key={i}>
              <rect x={cx - bw / 2} y={y0} width={bw} height={Math.max(1, h)} rx={3} fill={v < 0 ? '#B5473A' : cor}><title>{`${rotulos[i]}: ${formato(v)}`}</title></rect>
              <text x={cx} y={v < 0 ? y(v) + 14 : y(v) - 6} textAnchor="middle" className="eixo valor">{formato(v)}</text>
              <text x={cx} y={H - 10} textAnchor="middle" className="eixo">{rotulos[i]}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Ponte (cascata): do valor inicial ao final, passo a passo. */
export function GraficoPonte({ inicio, fim, passos, formato = curtoPadrao, rotulo }: {
  inicio: { nome: string; valor: number }; fim: { nome: string; valor: number }; passos: { nome: string; valor: number }[]; formato?: (v: number) => string; rotulo: string;
}) {
  const W = 760, H = 280, e = 64, d = 16, t = 22, b = 54;
  const colunas: { nome: string; de: number; ate: number; tipo: 'total' | 'sobe' | 'desce' }[] = [{ nome: inicio.nome, de: 0, ate: inicio.valor, tipo: 'total' }];
  let acum = inicio.valor;
  for (const p of passos) { colunas.push({ nome: p.nome, de: acum, ate: acum + p.valor, tipo: p.valor >= 0 ? 'sobe' : 'desce' }); acum += p.valor; }
  colunas.push({ nome: fim.nome, de: 0, ate: fim.valor, tipo: 'total' });
  const vals = colunas.flatMap((c) => [c.de, c.ate]);
  let min = Math.min(0, ...vals), max = Math.max(0, ...vals);
  if (min === max) max = 1;
  const y = (v: number) => t + (H - t - b) * (1 - (v - min) / (max - min));
  const passo = (W - e - d) / colunas.length, bw = Math.min(52, passo * 0.62);
  const cor = { total: '#4B4B4B', sobe: CORES_SERIE[0], desce: '#B5473A' };
  return (
    <div className="grafico-gestao">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={rotulo}>
        <line x1={e} x2={W - d} y1={y(0)} y2={y(0)} className="zero" />
        {colunas.map((c, i) => {
          const cx = e + passo * i + passo / 2;
          const topo = y(Math.max(c.de, c.ate)), h = Math.abs(y(c.de) - y(c.ate));
          const delta = c.tipo === 'total' ? c.ate : c.ate - c.de;
          return (
            <g key={i}>
              <rect x={cx - bw / 2} y={topo} width={bw} height={Math.max(1, h)} rx={2} fill={cor[c.tipo]}><title>{`${c.nome}: ${formato(delta)}`}</title></rect>
              {i < colunas.length - 1 && <line x1={cx + bw / 2} x2={cx + passo - bw / 2} y1={y(c.ate)} y2={y(c.ate)} className="grade" />}
              <text x={cx} y={topo - 6} textAnchor="middle" className="eixo valor">{c.tipo === 'total' ? formato(delta) : `${delta >= 0 ? '+' : ''}${formato(delta)}`}</text>
              <text x={cx} y={H - b + 16} textAnchor="middle" className="eixo">{c.nome.length > 12 ? c.nome.slice(0, 11) + '…' : c.nome}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
