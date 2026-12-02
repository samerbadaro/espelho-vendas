// Empreendimento horizontal: espelho em lista por quadra e na imagem da implantação.
import { useMemo, useRef, useState, type MouseEvent } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { type Unidade, rotuloStatus, formatarArea } from './dados';

const TEMPO_DESTAQUE = 6000;
export const ehLoteamento = (us: Unidade[]) => us.length > 0 && us.every((u) => !!u.quadra);
export const nomeLote = (u: Pick<Unidade, 'quadra' | 'lote' | 'numero'>) => (u.quadra ? `QD ${u.quadra} · LT ${u.lote}` : u.numero);
const ordemTexto = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true });
const dica = (u: Unidade) => `${nomeLote(u)}: ${rotuloStatus(u.status)}, ${formatarArea(u.area_privativa)}${u.esquina ? ', esquina' : ''}`;

interface Props { unidades: Unidade[]; recentes: Record<string, number>; aoSelecionar?: (u: Unidade) => void }

/** Lotes agrupados por quadra, em cartões pequenos com o número do lote e a área. */
export function ListaLotes({ unidades, recentes, aoSelecionar }: Props) {
  const quadras = useMemo(() => {
    const m = new Map<string, Unidade[]>();
    [...unidades].sort((a, b) => ordemTexto(a.quadra ?? '', b.quadra ?? '') || ordemTexto(a.lote ?? '', b.lote ?? ''))
      .forEach((u) => { const q = u.quadra ?? '—'; if (!m.has(q)) m.set(q, []); m.get(q)!.push(u); });
    return [...m.entries()];
  }, [unidades]);
  const agora = Date.now();
  return (
    <div className="quadras" aria-label="Lotes por quadra">
      {quadras.map(([q, lotes]) => {
        const livres = lotes.filter((u) => u.status === 'disponivel').length;
        return (
          <section className="quadra" key={q}>
            <header><strong>Quadra {q}</strong><span>{livres} de {lotes.length} disponíveis</span></header>
            <div className="quadra-lotes">
              {lotes.map((u) => {
                const destaque = recentes[u.id] && agora - recentes[u.id] < TEMPO_DESTAQUE;
                const comum = { className: `unidade lote s-${u.status}${destaque ? ' mudou' : ''}`, title: dica(u), 'aria-label': `Lote ${dica(u)}` };
                const conteudo = <><span className="numero">{u.lote}</span><span className="lote-area">{u.area_privativa?.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} m²</span></>;
                return aoSelecionar
                  ? <button key={u.id + (recentes[u.id] ?? '')} type="button" {...comum} onClick={() => aoSelecionar(u)}>{conteudo}</button>
                  : <div key={u.id + (recentes[u.id] ?? '')} {...comum}>{conteudo}</div>;
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/**
 * Imagem da implantação com um ponto por lote, na cor do status.
 * No modo marcar (assistente), o clique na imagem devolve a posição (x, y de 0 a 1).
 */
export function Implantacao({ unidades, recentes, aoSelecionar, url, aoMarcar, destacar }: Props & {
  url: string | null | undefined; aoMarcar?: (x: number, y: number) => void; destacar?: string | null;
}) {
  const [zoom, setZoom] = useState(1);
  // tamanho do ponto (px), guardado neste navegador
  const [ponto, setPonto] = useState(() => { try { return Number(localStorage.getItem('implantacao.ponto')) || 10; } catch { return 10; } });
  const mudarPonto = (v: number) => { setPonto(v); try { localStorage.setItem('implantacao.ponto', String(v)); } catch { /* sem armazenamento */ } };
  const img = useRef<HTMLDivElement>(null);
  if (!url) return <p className="vazio">A imagem da implantação ainda não foi enviada. O administrador envia e marca os lotes em “Montar empreendimento”.</p>;
  const comPonto = unidades.filter((u) => u.mapa_x != null && u.mapa_y != null);
  const agora = Date.now();
  const clicar = (e: MouseEvent<HTMLDivElement>) => {
    if (!aoMarcar || !img.current) return;
    if ((e.target as HTMLElement).closest('.pino')) return;
    const r = img.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) aoMarcar(x, y);
  };
  return (
    <div className="implantacao">
      <div className="implantacao-barra">
        <span className="sub">{comPonto.length} de {unidades.length} lotes no mapa</span>
        <div className="botoes-linha">
          <label className="tamanho-ponto" title="Tamanho dos pontos">
            <span>Pontos</span>
            <input type="range" min={6} max={28} step={1} value={ponto} onChange={(e) => mudarPonto(Number(e.target.value))} aria-label="Tamanho dos pontos" />
          </label>
          <button type="button" className="icone-botao" aria-label="Diminuir" onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))}><ZoomOut size={16} /></button>
          <span className="mono">{Math.round(zoom * 100)}%</span>
          <button type="button" className="icone-botao" aria-label="Aumentar" onClick={() => setZoom((z) => Math.min(5, +(z + 0.5).toFixed(1)))}><ZoomIn size={16} /></button>
        </div>
      </div>
      <div className="implantacao-rolagem">
        <div ref={img} className={`implantacao-imagem${aoMarcar ? ' marcando' : ''}${ponto < 11 ? ' sem-numero' : ''}`} style={{ width: `${zoom * 100}%`, ['--pino' as string]: `${ponto}px` }} onClick={clicar}>
          <img src={url} alt="Implantação do empreendimento" draggable={false} />
          {comPonto.map((u) => {
            const destaque = (recentes[u.id] && agora - recentes[u.id] < TEMPO_DESTAQUE) || destacar === u.id;
            const estilo = { left: `${Number(u.mapa_x) * 100}%`, top: `${Number(u.mapa_y) * 100}%` };
            const cls = `pino s-${u.status}${destaque ? ' mudou' : ''}`;
            return aoSelecionar
              ? <button key={u.id} type="button" className={cls} style={estilo} title={dica(u)} aria-label={`Lote ${dica(u)}`} onClick={() => aoSelecionar(u)}><span>{u.lote}</span></button>
              : <span key={u.id} className={cls} style={estilo} title={dica(u)}><span>{u.lote}</span></span>;
          })}
        </div>
      </div>
    </div>
  );
}
