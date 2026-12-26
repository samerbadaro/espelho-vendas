// Estrutura do prédio (137): pavimentos sem unidades (subsolos, térreo, mezaninos, garagens, lazer)
// e andares com lazer parcial. Usado no espelho (fachada), na tela Empreendimentos e no briefing do Console.
import { Plus, Trash2 } from 'lucide-react';

export interface Estrutura {
  subsolos?: number;
  terreo?: boolean;
  mezaninos?: number;
  garagens?: number;
  lazer?: { nome: string; posicao: 'topo' | 'base' }[];
  lazer_parcial?: { andar: number; unidades: number }[];
}

export const ESTRUTURA_NOVA: Estrutura = { subsolos: 0, terreo: true, mezaninos: 0, garagens: 0, lazer: [], lazer_parcial: [] };

/** Faixas acima e abaixo dos andares com unidades, de cima para baixo. Sem estrutura, o desenho antigo. */
export function faixasDoPredio(e: Estrutura | null | undefined): { topo: string[]; base: string[] } {
  if (!e) return { topo: ['Rooftop'], base: ['Garagem', 'Térreo', 'Subsolo'] };
  const lazer = e.lazer ?? [];
  const base: string[] = [];
  lazer.filter((l) => l.posicao === 'base').forEach((l) => base.push(l.nome || 'Lazer'));
  const g = e.garagens ?? 0;
  for (let i = g; i >= 1; i--) base.push(g === 1 ? 'Garagem' : `Garagem ${i}`);
  const m = e.mezaninos ?? 0;
  for (let i = m; i >= 1; i--) base.push(m === 1 ? 'Mezanino' : `Mezanino ${i}`);
  if (e.terreo !== false) base.push('Térreo');
  const s = e.subsolos ?? 0;
  for (let i = 1; i <= s; i++) base.push(s === 1 ? 'Subsolo' : `Subsolo ${i}`);
  return { topo: lazer.filter((l) => l.posicao === 'topo').map((l) => l.nome || 'Lazer'), base };
}

/** Andares em que as posições sem unidade são lazer. Sem estrutura: o andar mais baixo (desenho antigo). */
export function andaresComLazer(e: Estrutura | null | undefined, menorAndar: number): Set<number> {
  if (!e) return new Set([menorAndar]);
  return new Set((e.lazer_parcial ?? []).map((l) => l.andar));
}

const inteiro = (v: string, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

/** Campos para editar a estrutura (mesmo formulário no sistema e no Console). */
export function CamposEstrutura({ valor, aoMudar, desativado, porAndar }: {
  valor: Estrutura; aoMudar: (e: Estrutura) => void; desativado?: boolean; porAndar?: number;
}) {
  const e = { ...ESTRUTURA_NOVA, ...valor };
  const muda = (p: Partial<Estrutura>) => aoMudar({ ...e, ...p });
  const lazer = e.lazer ?? [];
  const parcial = e.lazer_parcial ?? [];
  return (
    <div className="campos-estrutura">
      <div className="grade-estrutura">
        <label>Subsolos<input type="number" min={0} max={10} value={e.subsolos ?? 0} disabled={desativado} onChange={(x) => muda({ subsolos: inteiro(x.target.value, 10) })} /></label>
        <label>Térreo<select value={e.terreo === false ? 'nao' : 'sim'} disabled={desativado} onChange={(x) => muda({ terreo: x.target.value === 'sim' })}><option value="sim">Sim</option><option value="nao">Não</option></select></label>
        <label>Mezaninos<input type="number" min={0} max={10} value={e.mezaninos ?? 0} disabled={desativado} onChange={(x) => muda({ mezaninos: inteiro(x.target.value, 10) })} /></label>
        <label>Pavimentos de garagem<input type="number" min={0} max={20} value={e.garagens ?? 0} disabled={desativado} onChange={(x) => muda({ garagens: inteiro(x.target.value, 20) })} /></label>
      </div>

      <h4>Pavimentos inteiros de lazer</h4>
      {lazer.map((l, i) => (
        <div className="linha-estrutura" key={i}>
          <input value={l.nome} placeholder="Ex.: Rooftop, Lazer, Pavimento de lazer" maxLength={40} disabled={desativado}
            onChange={(x) => muda({ lazer: lazer.map((y, j) => (j === i ? { ...y, nome: x.target.value } : y)) })} />
          <select value={l.posicao} disabled={desativado} onChange={(x) => muda({ lazer: lazer.map((y, j) => (j === i ? { ...y, posicao: x.target.value as 'topo' | 'base' } : y)) })}>
            <option value="topo">Acima das unidades (cobertura)</option>
            <option value="base">Abaixo das unidades</option>
          </select>
          {!desativado && <button type="button" className="icone-botao" aria-label="Remover" onClick={() => muda({ lazer: lazer.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>}
        </div>
      ))}
      {!desativado && lazer.length < 6 && <button type="button" className="botao" onClick={() => muda({ lazer: [...lazer, { nome: '', posicao: 'topo' }] })}><Plus size={16} /> Pavimento de lazer</button>}

      <h4>Andares com lazer parcial</h4>
      <p className="dica">Andares que têm unidades e lazer no mesmo pavimento. As posições sem unidade aparecem como “Lazer” no espelho.</p>
      {parcial.map((l, i) => (
        <div className="linha-estrutura" key={i}>
          <label>Andar<input type="number" value={l.andar || ''} disabled={desativado}
            onChange={(x) => muda({ lazer_parcial: parcial.map((y, j) => (j === i ? { ...y, andar: Math.floor(Number(x.target.value) || 0) } : y)) })} /></label>
          <label>Unidades nesse andar<input type="number" min={0} max={porAndar || 30} value={l.unidades ?? ''} disabled={desativado}
            onChange={(x) => muda({ lazer_parcial: parcial.map((y, j) => (j === i ? { ...y, unidades: inteiro(x.target.value, porAndar || 30) } : y)) })} /></label>
          {!desativado && <button type="button" className="icone-botao" aria-label="Remover" onClick={() => muda({ lazer_parcial: parcial.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>}
        </div>
      ))}
      {!desativado && parcial.length < 20 && <button type="button" className="botao" onClick={() => muda({ lazer_parcial: [...parcial, { andar: 0, unidades: 0 }] })}><Plus size={16} /> Andar com lazer parcial</button>}

      <p className="dica">No espelho, de cima para baixo: {[...faixasDoPredio(e).topo, 'andares com unidades', ...faixasDoPredio(e).base].join(' · ')}</p>
    </div>
  );
}
