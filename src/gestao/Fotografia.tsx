import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { ArrowLeft, Lock, Trash2, Download, Search, Wand2 } from 'lucide-react';
import { supabase } from '../dados';
import { useDialogos } from '../ui';
import { ir } from '../util';
import { lerProjeto, listarFotografias, lerLancados, gravarCelulas, mensagem, type Projeto, type FotoRegistro } from './dados';
import {
  CLASSES, CLASSE, GRUPOS, calcular, normalizarParametros, paraResultado, deResultado, fluxoDaTabela,
  type Fotografia, type Lancados, type Parametros, type PontoCurva, type Parcela,
} from './motor';
import { listaMeses, mesCurto, mesLongo, numero, pct, real, realCurto, somarMeses, difMeses, mesAtual } from './formatos';
import { fatorAcumulado, comVariacao, type LinhaIndice } from './indicesCalc';
import { GraficoLinhas } from './graficos';
import { ImportarRelatorio } from './Importar';
import { exportarFotografia } from './exportar';

type Aba = 'resumo' | 'grade' | 'parametros' | 'curva' | 'financiamento' | 'importar';
const ABAS: { k: Aba; r: string }[] = [
  { k: 'resumo', r: 'Resumo' }, { k: 'grade', r: 'Mês a mês' }, { k: 'parametros', r: 'Parâmetros' },
  { k: 'curva', r: 'Curva de obra' }, { k: 'financiamento', r: 'Financiamento' }, { k: 'importar', r: 'Importar relatório' },
];
const lerNum = (t: string) => {
  const s = t.replace(/[R$\s%]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!s) return null;
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(n) ? n : null;
};

export function FotografiaEditor({ projetoId, fotoId }: { projetoId: string; fotoId: string }) {
  const { avisar, confirmar } = useDialogos();
  const [projeto, setProjeto] = useState<Projeto | null>(null);
  const [foto, setFoto] = useState<FotoRegistro | null>(null);
  const [base, setBase] = useState<FotoRegistro | null>(null);
  const [lancados, setLancados] = useState<Lancados>({});
  const [aba, setAba] = useState<Aba>('resumo');
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [p, fs] = await Promise.all([lerProjeto(projetoId), listarFotografias(projetoId)]);
      const f = fs.find((x) => x.id === fotoId) ?? null;
      setProjeto(p); setFoto(f); setBase(fs.find((x) => x.base && x.id !== fotoId) ?? null);
      if (f && f.status === 'aberta') setLancados(await lerLancados(f.id));
      if (f?.status === 'aberta' && !f.base && f.data_corte) setAba((a) => a);
    } catch { setErro('Não foi possível abrir a fotografia.'); }
  }, [projetoId, fotoId]);
  useEffect(() => { carregar(); }, [carregar]);

  const aberta = foto?.status === 'aberta';
  const parametros = useMemo(() => normalizarParametros(foto?.parametros), [foto?.parametros]);
  const resultado: Fotografia | null = useMemo(() => {
    if (!projeto || !foto) return null;
    if (!aberta && foto.resultado) {
      const r = deResultado(projeto.inicio, projeto.termino, foto.resultado);
      const resumo = (foto.resumo ?? {}) as Partial<Fotografia>;
      return {
        ...r, origem: Object.fromEntries(CLASSES.map((c) => [c.id, r.meses.map(() => 'calculado' as const)])),
        caixa: resumo.caixa ?? r.meses.map(() => 0), acumulado: resumo.acumulado ?? r.meses.map(() => 0),
        vendasUnidades: resumo.vendasUnidades ?? [], saldoDevedor: resumo.saldoDevedor ?? r.meses.map(() => 0),
        curvaAcumulada: resumo.curvaAcumulada ?? [], indicadores: resumo.indicadores!, avisos: resumo.avisos ?? [],
      } as Fotografia;
    }
    return calcular({ inicio: projeto.inicio, entrega: projeto.entrega, termino: projeto.termino, corte: foto.base ? null : foto.data_corte, lancados, parametros, curva: foto.curva ?? [] });
  }, [projeto, foto, lancados, parametros, aberta]);

  // salva parâmetros/curva com um pequeno atraso (várias mudanças seguidas viram uma gravação)
  const pendente = useRef<Partial<FotoRegistro> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const salvarFoto = useCallback((campos: Partial<FotoRegistro>) => {
    setFoto((f) => (f ? { ...f, ...campos } : f));
    pendente.current = { ...(pendente.current ?? {}), ...campos };
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const c = pendente.current; pendente.current = null;
      if (!c) return;
      const { error } = await supabase.from('gestao_fotografias').update(c).eq('id', fotoId);
      if (error) avisar(mensagem(error), 'erro');
    }, 600);
  }, [fotoId, avisar]);
  useEffect(() => () => {
    clearTimeout(timer.current);
    if (pendente.current) void supabase.from('gestao_fotografias').update(pendente.current).eq('id', fotoId);
  }, [fotoId]);
  const mudarParametros = (p: Partial<Parametros>) => salvarFoto({ parametros: { ...parametros, ...p } });

  const gravar = useCallback(async (celulas: { classe: string; mes: string; valor: number | null }[]) => {
    setLancados((l) => {
      const n: Lancados = { ...l };
      for (const c of celulas) {
        n[c.classe] = { ...(n[c.classe] ?? {}) };
        if (c.valor == null) delete n[c.classe][c.mes]; else n[c.classe][c.mes] = c.valor;
      }
      return n;
    });
    try { await gravarCelulas(fotoId, celulas); } catch (e) { avisar(mensagem(e), 'erro'); carregar(); }
  }, [fotoId, avisar, carregar]);

  async function fechar() {
    if (!resultado || !foto) return;
    if (!(await confirmar({ titulo: 'Fechar a fotografia?', texto: 'Ela fica travada como está e entra no comparativo. Para corrigir depois, crie uma nova fotografia a partir dela.', confirmar: 'Fechar fotografia' }))) return;
    clearTimeout(timer.current);
    if (pendente.current) { await supabase.from('gestao_fotografias').update(pendente.current).eq('id', fotoId); pendente.current = null; }
    const resumo = {
      indicadores: resultado.indicadores, totais: resultado.totais, totaisGrupo: resultado.totaisGrupo, caixa: resultado.caixa, acumulado: resultado.acumulado,
      saldoDevedor: resultado.saldoDevedor, curvaAcumulada: resultado.curvaAcumulada, vendasUnidades: resultado.vendasUnidades, avisos: resultado.avisos,
    };
    const { error } = await supabase.rpc('gestao_fechar_fotografia', { p_id: fotoId, p_resultado: paraResultado(resultado), p_resumo: resumo });
    if (error) { avisar(mensagem(error), 'erro'); return; }
    avisar('Fotografia fechada.');
    carregar();
  }
  async function excluir() {
    if (!(await confirmar({ titulo: 'Excluir esta fotografia?', texto: 'Os valores lançados nela são apagados. As outras fotografias não mudam.', confirmar: 'Excluir', perigo: true }))) return;
    const { error } = await supabase.from('gestao_fotografias').delete().eq('id', fotoId);
    if (error) { avisar(mensagem(error), 'erro'); return; }
    ir(`/painel/gestao/${projetoId}`);
  }

  if (erro) return <section className="secao"><p>{erro}</p></section>;
  if (!projeto || !foto || !resultado) return <section className="secao"><p className="sub">Carregando…</p></section>;
  const corte = foto.base ? null : foto.data_corte;

  return (
    <section className="secao secao-larga">
      <a className="voltar" href={`/painel/gestao/${projetoId}`} onClick={(e) => { e.preventDefault(); ir(`/painel/gestao/${projetoId}`); }}><ArrowLeft size={16} /> {projeto.nome}</a>
      <div className="secao-topo">
        <div>
          <h2>{foto.nome} {foto.base && <span className="etiqueta">Base 0</span>} {!aberta && <span className="etiqueta fechada"><Lock size={12} /> Fechada</span>}</h2>
          <p className="sub">{corte ? `Realizado até ${mesLongo(corte)}; a realizar de ${mesLongo(somarMeses(corte, 1))} até ${mesLongo(projeto.termino)}.` : `Viabilidade: ${mesLongo(projeto.inicio)} a ${mesLongo(projeto.termino)}, tudo projetado.`}{!aberta && foto.fechada_em ? ` Fechada em ${new Date(foto.fechada_em).toLocaleDateString('pt-BR')} por ${foto.fechada_por ?? '—'}.` : ''}</p>
        </div>
        <div className="acoes-topo">
          <button className="botao" onClick={() => exportarFotografia(projeto, foto, resultado)}><Download size={16} /> Excel</button>
          {aberta && <button className="botao" onClick={excluir}><Trash2 size={16} /> Excluir</button>}
          {aberta && <button className="botao principal" onClick={fechar}><Lock size={16} /> Fechar fotografia</button>}
        </div>
      </div>
      {aberta && !foto.base && (
        <label className="campo-corte">Nome <input value={foto.nome} onChange={(e) => salvarFoto({ nome: e.target.value })} />
          Data de corte <input type="month" value={foto.data_corte?.slice(0, 7) ?? ''} onChange={(e) => e.target.value && salvarFoto({ data_corte: `${e.target.value}-01` })} /></label>
      )}
      <div className="abas-pagina" role="tablist">
        {ABAS.filter((a) => aberta || a.k !== 'importar').map((a) => (
          <button key={a.k} type="button" role="tab" aria-selected={aba === a.k} className={aba === a.k ? 'ativa' : ''} onClick={() => setAba(a.k)}>{a.r}</button>
        ))}
      </div>

      {aba === 'resumo' && <Resumo f={resultado} parametros={parametros} corte={corte} />}
      {aba === 'grade' && <Grade f={resultado} corte={corte} editavel={aberta} lancados={lancados} gravar={gravar} curva={foto.curva ?? []} />}
      {aba === 'parametros' && <AbaParametros p={parametros} editavel={aberta} mudar={mudarParametros} projeto={projeto} corte={corte} />}
      {aba === 'curva' && <AbaCurva projeto={projeto} corte={corte} curva={foto.curva ?? []} curvaBase={base?.curva ?? null} p={parametros} editavel={aberta}
        mudar={(curva) => salvarFoto({ curva })} mudarParametros={mudarParametros} />}
      {aba === 'financiamento' && <AbaFinanciamento f={resultado} p={parametros} projeto={projeto} />}
      {aba === 'importar' && aberta && <ImportarRelatorio projeto={projeto} corte={corte} gravar={gravar} />}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
function Resumo({ f, parametros, corte }: { f: Fotografia; parametros: Parametros; corte: string | null }) {
  const ind = f.indicadores;
  if (!ind) return <p className="sub">Sem indicadores.</p>;
  return (
    <>
      {f.avisos.length > 0 && <div className="alerta-indices">{f.avisos.map((a, i) => <p key={i}>{a}</p>)}</div>}
      <div className="kpis">
        <div className="kpi"><span className="kpi-rotulo">Resultado</span><span className={`kpi-valor ${ind.resultado < 0 ? 'negativo' : ''}`}>{realCurto(ind.resultado)}</span><span className="kpi-detalhe">{real(ind.resultado)} · margem {ind.margem == null ? '—' : pct(ind.margem * 100, 1)}</span></div>
        <div className="kpi"><span className="kpi-rotulo">Receita</span><span className="kpi-valor">{realCurto(ind.receita)}</span><span className="kpi-detalhe">Custos {real(ind.custo)}</span></div>
        <div className="kpi"><span className="kpi-rotulo">Exposição máxima de caixa</span><span className="kpi-valor negativo">{realCurto(ind.exposicaoMaxima)}</span><span className="kpi-detalhe">{ind.mesExposicao ? `em ${mesLongo(ind.mesExposicao)}` : 'o caixa não fica negativo'}</span></div>
        <div className="kpi"><span className="kpi-rotulo">TIR</span><span className="kpi-valor">{ind.tirAa == null ? '—' : pct(ind.tirAa, 1)}</span><span className="kpi-detalhe">ao ano · VPL a {numero(parametros.taxa_desconto_aa, 1)}% a.a.: {real(ind.vpl)}</span></div>
      </div>
      <div className="kpis" style={{ marginTop: 12 }}>
        <div className="kpi"><span className="kpi-rotulo">Payback</span><span className="kpi-valor">{ind.payback ? mesCurto(ind.payback) : '—'}</span><span className="kpi-detalhe">quando o caixa acumulado fica positivo de vez</span></div>
        <div className="kpi"><span className="kpi-rotulo">Estoque a vender</span><span className="kpi-valor">{numero(ind.unidadesEstoque, 0)}</span><span className="kpi-detalhe">{real(ind.vgvEstoque)}{ind.mesFimVendas ? ` · vendido até ${mesCurto(ind.mesFimVendas)}` : ''}</span></div>
        <div className="kpi"><span className="kpi-rotulo">Obra</span><span className="kpi-valor">{pct(ind.obraRealizada, 1)}</span><span className="kpi-detalhe">realizado{corte ? ` até ${mesCurto(corte)}` : ''} · curva soma {pct(ind.obraPrevistaTotal, 1)}</span></div>
        <div className="kpi"><span className="kpi-rotulo">Financiamento</span><span className="kpi-valor">{realCurto(ind.saldoDevedorMax)}</span><span className="kpi-detalhe">maior saldo devedor{parametros.atraso_informado ? ` · em atraso hoje: ${real(parametros.atraso_informado)}` : ''}</span></div>
      </div>
      <div className="cartao" style={{ marginTop: 16 }}>
        <h3>Caixa acumulado</h3>
        <GraficoLinhas rotulo="Caixa acumulado mês a mês" rotulos={f.meses.map(mesCurto)} series={[{ nome: 'Caixa acumulado', valores: f.acumulado }]} formato={realCurto} detalhe={(v) => real(v)} />
      </div>
      <TabelaGrupos f={f} />
    </>
  );
}

function TabelaGrupos({ f }: { f: Fotografia }) {
  return (
    <table className="tabela tabela-resultado">
      <thead><tr><th>Classe</th><th className="num">Total</th></tr></thead>
      <tbody>
        {GRUPOS.map((g) => (
          <FragmentGrupo key={g.id} titulo={g.nome} total={f.totaisGrupo[g.id]}>
            {CLASSES.filter((c) => c.grupo === g.id && (f.totais[c.id] || !['inadimplencia', 'premiacoes'].includes(c.id))).map((c) => (
              <tr key={c.id}><td className="recuo">{c.nome}</td><td className={`num ${c.sinal < 0 ? 'negativo' : ''}`}>{real(c.sinal * f.totais[c.id])}</td></tr>
            ))}
          </FragmentGrupo>
        ))}
        <tr className="linha-resultado"><td>Resultado</td><td className="num">{real(f.totaisGrupo.receita + f.totaisGrupo.custo + f.totaisGrupo.financiamento)}</td></tr>
      </tbody>
    </table>
  );
}
function FragmentGrupo({ titulo, total, children }: { titulo: string; total: number; children: React.ReactNode }) {
  return (<><tr className="linha-grupo"><td>{titulo}</td><td className={`num ${total < 0 ? 'negativo' : ''}`}>{real(total)}</td></tr>{children}</>);
}

// ---------------------------------------------------------------------------------------------
function Grade({ f, corte, editavel, lancados, gravar, curva }: {
  f: Fotografia; corte: string | null; editavel: boolean; lancados: Lancados; curva: PontoCurva[];
  gravar: (c: { classe: string; mes: string; valor: number | null }[]) => Promise<void>;
}) {
  const [porAno, setPorAno] = useState(false);
  const [editando, setEditando] = useState<{ classe: string; i: number } | null>(null);
  const [texto, setTexto] = useState('');
  const [distribuir, setDistribuir] = useState<string | null>(null);
  const meses = f.meses;
  const iCorte = corte ? meses.indexOf(corte) : -1;
  const colunas = useMemo(() => {
    if (!porAno) return meses.map((m, i) => ({ rot: mesCurto(m), idx: [i] }));
    const anos = new Map<string, number[]>();
    meses.forEach((m, i) => { const a = m.slice(0, 4); anos.set(a, [...(anos.get(a) ?? []), i]); });
    return [...anos].map(([a, idx]) => ({ rot: a, idx }));
  }, [meses, porAno]);
  const val = (c: string, idx: number[]) => idx.reduce((s, i) => s + (f.linhas[c][i] ?? 0), 0);
  const grupo = (g: string, idx: number[]) => CLASSES.filter((c) => c.grupo === g).reduce((s, c) => s + c.sinal * val(c.id, idx), 0);

  async function confirmarEdicao() {
    if (!editando) return;
    const mes = meses[editando.i];
    const t = texto.trim();
    const v = t === '' ? null : lerNum(t);
    setEditando(null);
    if (t !== '' && v == null) return;
    const antes = lancados[editando.classe]?.[mes];
    if ((v ?? null) === (antes ?? null)) return;
    await gravar([{ classe: editando.classe, mes, valor: v == null ? null : Math.abs(v) }]);
  }
  async function colar(e: ClipboardEvent, classe: string, i: number) {
    const dados = e.clipboardData.getData('text');
    if (!dados.includes('\t') && !dados.includes('\n')) return;
    e.preventDefault();
    const linhas = dados.replace(/\r/g, '').split('\n').filter((l) => l.length);
    const ordem = CLASSES.map((c) => c.id);
    const r0 = ordem.indexOf(classe);
    const cel: { classe: string; mes: string; valor: number | null }[] = [];
    linhas.forEach((l, dr) => l.split('\t').forEach((t, dc) => {
      const c = ordem[r0 + dr], m = meses[i + dc];
      if (!c || !m) return;
      const v = lerNum(t);
      cel.push({ classe: c, mes: m, valor: t.trim() === '' ? null : v == null ? null : Math.abs(v) });
    }));
    setEditando(null);
    await gravar(cel);
  }

  return (
    <>
      <div className="acoes-linha">
        <div className="filtros-status" role="group" aria-label="Agrupar" style={{ margin: 0 }}>
          <button className={!porAno ? 'ativo' : ''} onClick={() => setPorAno(false)}>Por mês</button>
          <button className={porAno ? 'ativo' : ''} onClick={() => setPorAno(true)}>Por ano</button>
        </div>
        <span className="legenda-grade"><i className="realizado" /> Realizado <i className="manual" /> Lançado à mão <i className="calculado" /> Calculado</span>
      </div>
      {editavel && !porAno && <p className="sub">Clique numa célula para lançar. Apagar o valor de um mês futuro volta ao cálculo. Dá para colar um bloco copiado do Excel.</p>}
      <div className="grade-gestao-rolagem">
        <table className="grade-gestao">
          <thead>
            <tr><th className="fixa">Classe</th><th className="total">Total</th>{colunas.map((c, k) => <th key={k} className={!porAno && c.idx[0] <= iCorte ? 'realizado' : ''}>{c.rot}</th>)}</tr>
          </thead>
          <tbody>
            {GRUPOS.map((g) => (
              <FragmentLinhas key={g.id}>
                <tr className="linha-grupo"><td className="fixa">{g.nome}</td><td className="total num">{numero(f.totaisGrupo[g.id])}</td>{colunas.map((c, k) => <td key={k} className="num">{numero(grupo(g.id, c.idx))}</td>)}</tr>
                {CLASSES.filter((c) => c.grupo === g.id).map((c) => (
                  <tr key={c.id}>
                    <td className="fixa recuo" title={c.ajuda}>
                      {c.nome}
                      {editavel && <button className="icone-mini" title="Distribuir um total" aria-label={`Distribuir um total em ${c.nome}`} onClick={() => setDistribuir(c.id)}><Wand2 size={12} /></button>}
                    </td>
                    <td className={`total num ${c.sinal < 0 ? 'negativo' : ''}`}>{numero(c.sinal * f.totais[c.id])}</td>
                    {colunas.map((col, k) => {
                      const i = col.idx[0];
                      const v = val(c.id, col.idx);
                      const o = porAno ? '' : f.origem[c.id]?.[i] ?? '';
                      if (editavel && !porAno && editando?.classe === c.id && editando.i === i) {
                        return <td key={k} className="editando"><input autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={confirmarEdicao}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditando(null); }} onPaste={(e) => colar(e, c.id, i)} /></td>;
                      }
                      return (
                        <td key={k} className={`num ${o} ${c.sinal < 0 && v ? 'negativo' : ''} ${editavel && !porAno ? 'editavel' : ''}`}
                          onClick={() => { if (!editavel || porAno) return; setEditando({ classe: c.id, i }); setTexto(lancados[c.id]?.[meses[i]] != null ? String(lancados[c.id][meses[i]]).replace('.', ',') : ''); }}>
                          {v ? numero(c.sinal * v) : ''}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </FragmentLinhas>
            ))}
            <tr className="linha-resultado"><td className="fixa">Resultado</td><td className="total num">{numero(f.totaisGrupo.receita + f.totaisGrupo.custo + f.totaisGrupo.financiamento)}</td>{colunas.map((c, k) => <td key={k} className="num">{numero(GRUPOS.reduce((s, g) => s + grupo(g.id, c.idx), 0))}</td>)}</tr>
            <tr className="linha-caixa"><td className="fixa">Caixa do mês</td><td className="total num">{numero(f.caixa.reduce((a, b) => a + b, 0))}</td>{colunas.map((c, k) => <td key={k} className="num">{numero(c.idx.reduce((s, i) => s + (f.caixa[i] ?? 0), 0))}</td>)}</tr>
            <tr className="linha-caixa"><td className="fixa">Caixa acumulado</td><td className="total num" />{colunas.map((c, k) => { const v = f.acumulado[c.idx[c.idx.length - 1]] ?? 0; return <td key={k} className={`num ${v < 0 ? 'negativo' : ''}`}>{numero(v)}</td>; })}</tr>
          </tbody>
        </table>
      </div>
      {distribuir && <DialogoDistribuir classe={distribuir} meses={meses} corte={corte} curva={curva} aoFechar={() => setDistribuir(null)} gravar={gravar} lancados={lancados} />}
    </>
  );
}
function FragmentLinhas({ children }: { children: React.ReactNode }) { return <>{children}</>; }

function DialogoDistribuir({ classe, meses, corte, curva, lancados, aoFechar, gravar }: {
  classe: string; meses: string[]; corte: string | null; curva: PontoCurva[]; lancados: Lancados; aoFechar: () => void;
  gravar: (c: { classe: string; mes: string; valor: number | null }[]) => Promise<void>;
}) {
  const primeiro = corte ? somarMeses(corte, 1) : meses[0];
  const [d, setD] = useState({ total: '', de: primeiro, ate: meses[meses.length - 1], metodo: 'igual' as 'igual' | 'curva' | 'limpar' });
  async function aplicar() {
    const alvo = listaMeses(d.de, d.ate).filter((m) => meses.includes(m));
    if (!alvo.length) return;
    if (d.metodo === 'limpar') {
      await gravar(alvo.filter((m) => lancados[classe]?.[m] != null).map((m) => ({ classe, mes: m, valor: null })));
      aoFechar(); return;
    }
    const total = Math.abs(lerNum(d.total) ?? NaN);
    if (!Number.isFinite(total)) return;
    const mapa = new Map(curva.map((c) => [c.mes, Number(c.previsto ?? c.realizado ?? 0)]));
    let pesos = alvo.map((m) => (d.metodo === 'curva' ? mapa.get(m) ?? 0 : 1));
    if (pesos.reduce((a, b) => a + b, 0) <= 0) pesos = alvo.map(() => 1);
    const s = pesos.reduce((a, b) => a + b, 0);
    let acum = 0;
    const cel = alvo.map((m, k) => {
      const v = k === alvo.length - 1 ? Math.round((total - acum) * 100) / 100 : Math.round(((total * pesos[k]) / s) * 100) / 100;
      acum += v; return { classe, mes: m, valor: v };
    });
    await gravar(cel); aoFechar();
  }
  return (
    <div className="fundo-dialogo" onClick={aoFechar}>
      <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="dist-titulo" onClick={(e) => e.stopPropagation()}>
        <h2 id="dist-titulo">{CLASSE[classe].nome}: distribuir valores</h2>
        <div className="grade-campos">
          <label>O que fazer<select value={d.metodo} onChange={(e) => setD({ ...d, metodo: e.target.value as typeof d.metodo })}>
            <option value="igual">Distribuir um total igual por mês</option>
            <option value="curva">Distribuir um total pela curva de obra</option>
            <option value="limpar">Apagar os lançamentos (volta ao cálculo)</option>
          </select></label>
          {d.metodo !== 'limpar' && <label>Total (R$)<input inputMode="decimal" value={d.total} onChange={(e) => setD({ ...d, total: e.target.value })} autoFocus /></label>}
          <label>De<input type="month" value={d.de.slice(0, 7)} onChange={(e) => e.target.value && setD({ ...d, de: `${e.target.value}-01` })} /></label>
          <label>Até<input type="month" value={d.ate.slice(0, 7)} onChange={(e) => e.target.value && setD({ ...d, ate: `${e.target.value}-01` })} /></label>
        </div>
        <p className="sub">Os valores entram como lançados à mão nos meses escolhidos e substituem o que estava neles.</p>
        <div className="dialogo-acoes"><button className="botao" onClick={aoFechar}>Cancelar</button><button className="botao principal" onClick={aplicar}>Aplicar</button></div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
const INDICES_CORRECAO = [
  { k: '', r: 'Sem correção' }, { k: 'incc_di', r: 'INCC-DI' }, { k: 'incc_m', r: 'INCC-M' }, { k: 'cub_go', r: 'CUB-GO' }, { k: 'ipca', r: 'IPCA' }, { k: 'igpm', r: 'IGP-M' },
];
type Estoque = { tabela: { nome: string; mes_referencia: string } | null; mes_entrega: string | null; unidades: { status: string; unidades: number; vgv: number; sem_preco: number }[]; series: Parameters<typeof fluxoDaTabela>[0] };

function Campo({ rotulo, valor, mudar, editavel, sufixo, casas = 2 }: { rotulo: string; valor: number; mudar: (v: number) => void; editavel: boolean; sufixo?: string; casas?: number }) {
  const [t, setT] = useState(numero(valor, casas));
  useEffect(() => { setT(numero(valor, casas)); }, [valor, casas]);
  return (
    <label>{rotulo}
      <span className="campo-sufixo">
        <input inputMode="decimal" value={t} disabled={!editavel} onChange={(e) => setT(e.target.value)}
          onBlur={() => { const v = lerNum(t); if (v != null && v !== valor) mudar(v); else setT(numero(valor, casas)); }} />
        {sufixo && <span>{sufixo}</span>}
      </span>
    </label>
  );
}

function AbaParametros({ p, editavel, mudar, projeto, corte }: { p: Parametros; editavel: boolean; mudar: (p: Partial<Parametros>) => void; projeto: Projeto; corte: string | null }) {
  const { avisar } = useDialogos();
  const [estoque, setEstoque] = useState<Estoque | null>(null);
  const [buscando, setBuscando] = useState(false);
  const calculadas = CLASSES.filter((c) => c.calculada);

  async function buscarEstoque(correcao = p.estoque.correcao ?? 'incc_di') {
    if (!projeto.empreendimento_id) { avisar('Ligue o projeto a um empreendimento (Editar projeto) para buscar o estoque.', 'erro'); return; }
    setBuscando(true);
    const { data, error } = await supabase.rpc('gestao_estoque', { p_emp: projeto.empreendimento_id });
    if (error || !data) { setBuscando(false); avisar('Não foi possível buscar o estoque.', 'erro'); return; }
    const e = data as Estoque;
    setEstoque(e);
    const unidades = e.unidades.reduce((a, x) => a + Number(x.unidades), 0);
    const vgvTabela = e.unidades.reduce((a, x) => a + Number(x.vgv), 0);
    let fator: number | null = 1;
    const ate = corte ?? mesAtual();
    if (correcao && e.tabela?.mes_referencia) {
      const de = somarMeses(e.tabela.mes_referencia.slice(0, 7) + '-01', 1);
      if (de <= ate) {
        const { data: linhas } = await supabase.from('indices').select('mes, variacao, valor').eq('codigo', correcao).gte('mes', somarMeses(de, -1)).lte('mes', ate);
        const ls = comVariacao(((linhas ?? []) as LinhaIndice[]).map((l) => ({ ...l, variacao: l.variacao == null ? null : Number(l.variacao), valor: l.valor == null ? null : Number(l.valor) })));
        // índice ainda não divulgado nos últimos meses: corrige até o último mês com dado
        let fim = ate;
        while (fim >= de && !ls.some((l) => l.mes === fim && l.variacao != null)) fim = somarMeses(fim, -1);
        fator = fim >= de ? fatorAcumulado(ls, de, fim) : 1;
        if (fator == null) { avisar('Faltam meses do índice escolhido: o preço ficou sem correção.', 'erro'); fator = 1; }
        else if (fim < ate) avisar(`Índice disponível até ${mesCurto(fim)}: o preço foi corrigido até esse mês.`);
      }
    }
    setBuscando(false);
    mudar({ estoque: { origem: 'ferramenta', unidades, vgv: Math.round(vgvTabela * (fator ?? 1) * 100) / 100, vgv_tabela: vgvTabela, fator_correcao: fator, correcao: correcao || null } });
    if (e.unidades.some((x) => x.sem_preco > 0)) avisar('Há unidades do estoque sem preço na tabela vigente: elas entram com valor zero.', 'erro');
  }
  async function usarFluxoTabela() {
    let e = estoque;
    if (!e) {
      if (!projeto.empreendimento_id) { avisar('Ligue o projeto a um empreendimento para usar o fluxo da tabela.', 'erro'); return; }
      const { data } = await supabase.rpc('gestao_estoque', { p_emp: projeto.empreendimento_id });
      e = data as Estoque; setEstoque(e);
    }
    if (!e?.series?.length) { avisar('A tabela vigente não tem fluxo cadastrado.', 'erro'); return; }
    mudar({ fluxo: fluxoDaTabela(e.series) });
  }
  const mudarParcela = (i: number, c: Partial<Parcela>) => mudar({ fluxo: p.fluxo.map((x, k) => (k === i ? { ...x, ...c } : x)) });
  const somaFluxo = p.fluxo.reduce((a, x) => a + (Number(x.pct) || 0), 0);

  return (
    <div className="parametros-gestao">
      <div className="cartao">
        <h3>Estoque e vendas</h3>
        <div className="grade-campos">
          <label>Origem<select value={p.estoque.origem} disabled={!editavel} onChange={(e) => mudar({ estoque: { ...p.estoque, origem: e.target.value as 'manual' | 'ferramenta' } })}>
            <option value="manual">Informado à mão</option><option value="ferramenta">Buscar do empreendimento</option>
          </select></label>
          <Campo rotulo="Unidades em estoque" valor={p.estoque.unidades} casas={0} editavel={editavel && p.estoque.origem === 'manual'} mudar={(v) => mudar({ estoque: { ...p.estoque, unidades: v } })} />
          <Campo rotulo="VGV do estoque (R$)" valor={p.estoque.vgv} editavel={editavel && p.estoque.origem === 'manual'} mudar={(v) => mudar({ estoque: { ...p.estoque, vgv: v } })} />
          <label>Velocidade de vendas<select value={p.velocidade.tipo} disabled={!editavel} onChange={(e) => mudar({ velocidade: { ...p.velocidade, tipo: e.target.value as 'unidades' | 'pct' } })}>
            <option value="unidades">Unidades por mês</option><option value="pct">% do estoque por mês</option>
          </select></label>
          <Campo rotulo={p.velocidade.tipo === 'pct' ? '% do estoque por mês' : 'Unidades por mês'} valor={p.velocidade.valor} editavel={editavel} mudar={(v) => mudar({ velocidade: { ...p.velocidade, valor: v } })} />
          <label>Início das vendas<input type="month" disabled={!editavel} value={p.inicio_vendas?.slice(0, 7) ?? ''} onChange={(e) => mudar({ inicio_vendas: e.target.value ? `${e.target.value}-01` : null })} /></label>
        </div>
        {p.estoque.origem === 'ferramenta' && (
          <div className="estoque-ferramenta">
            <label>Corrigir o preço da tabela até {mesCurto(corte ?? mesAtual())} por
              <select value={p.estoque.correcao ?? ''} disabled={!editavel} onChange={(e) => buscarEstoque(e.target.value)}>
                {INDICES_CORRECAO.map((x) => <option key={x.k} value={x.k}>{x.r}</option>)}
              </select>
            </label>
            {editavel && <button className="botao" onClick={() => buscarEstoque()} disabled={buscando}><Search size={16} /> {buscando ? 'Buscando…' : 'Buscar estoque agora'}</button>}
            <p className="sub">
              Disponíveis, Reserva Técnica e bloqueadas, com o preço da tabela vigente{estoque?.tabela ? ` (${estoque.tabela.nome}, ref. ${mesCurto(estoque.tabela.mes_referencia.slice(0, 7) + '-01')})` : ''}.
              {p.estoque.vgv_tabela ? ` Tabela: ${real(p.estoque.vgv_tabela)} · fator ${numero(p.estoque.fator_correcao ?? 1, 4)} · corrigido: ${real(p.estoque.vgv)}.` : ''}
            </p>
            {estoque && <p className="sub">{estoque.unidades.map((u) => `${u.unidades} ${u.status === 'disponivel' ? 'disponíveis' : u.status === 'reserva_tecnica' ? 'em reserva técnica' : 'bloqueadas'} (${real(Number(u.vgv))})`).join(' · ') || 'Nenhuma unidade em estoque.'}</p>}
          </div>
        )}
        <p className="sub">{p.inicio_vendas ? '' : corte ? `As vendas do estoque começam em ${mesCurto(somarMeses(corte, 1))}.` : `As vendas começam em ${mesCurto(projeto.inicio)}.`}</p>
      </div>

      <div className="cartao">
        <div className="cartao-topo"><h3>Fluxo de pagamento das vendas futuras</h3>{editavel && <button className="botao" onClick={usarFluxoTabela}>Usar o fluxo da tabela</button>}</div>
        <table className="tabela compacta">
          <thead><tr><th>Série</th><th className="num">% do preço</th><th className="num">Parcelas</th><th className="num">A cada (meses)</th><th>Conta a partir</th><th className="num">1ª após (meses)</th>{editavel && <th />}</tr></thead>
          <tbody>
            {p.fluxo.map((x, i) => (
              <tr key={i}>
                <td><input value={x.rotulo} disabled={!editavel} onChange={(e) => mudarParcela(i, { rotulo: e.target.value })} /></td>
                <td><input className="num" inputMode="decimal" disabled={!editavel} defaultValue={numero(x.pct, 2)} onBlur={(e) => { const v = lerNum(e.target.value); if (v != null) mudarParcela(i, { pct: v }); }} /></td>
                <td><input className="num" inputMode="numeric" disabled={!editavel} placeholder="até a entrega" defaultValue={x.qtd ?? ''} onBlur={(e) => mudarParcela(i, { qtd: e.target.value ? Math.max(1, Number(e.target.value)) : null })} /></td>
                <td><input className="num" inputMode="numeric" disabled={!editavel} defaultValue={x.intervalo} onBlur={(e) => mudarParcela(i, { intervalo: Math.max(1, Number(e.target.value) || 1) })} /></td>
                <td><select value={x.base} disabled={!editavel} onChange={(e) => mudarParcela(i, { base: e.target.value as 'venda' | 'entrega' })}><option value="venda">da venda</option><option value="entrega">da entrega</option></select></td>
                <td><input className="num" inputMode="numeric" disabled={!editavel} defaultValue={x.meses} onBlur={(e) => mudarParcela(i, { meses: Number(e.target.value) || 0 })} /></td>
                {editavel && <td><button className="icone-botao" aria-label="Remover série" onClick={() => mudar({ fluxo: p.fluxo.filter((_, k) => k !== i) })}><Trash2 size={14} /></button></td>}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="acoes-linha">
          {editavel && <button className="botao" onClick={() => mudar({ fluxo: [...p.fluxo, { rotulo: 'Nova série', pct: 0, qtd: 1, intervalo: 1, base: 'venda', meses: 1 }] })}>Adicionar série</button>}
          <span className={Math.abs(somaFluxo - 100) > 0.01 ? 'texto-erro' : 'sub'}>Soma: {pct(somaFluxo, 2)}{Math.abs(somaFluxo - 100) > 0.01 ? ' (o esperado é 100%)' : ''}</span>
        </div>
        <p className="sub">Parcelas vazias = mensais até a entrega. Venda feita depois da data de uma série: o que já venceu é recebido no mês da venda.</p>
      </div>

      <div className="cartao">
        <h3>Percentuais</h3>
        <div className="grade-campos">
          <Campo rotulo="Comissão sobre as vendas futuras" sufixo="%" valor={p.comissao_pct} editavel={editavel} mudar={(v) => mudar({ comissao_pct: v })} />
          <Campo rotulo="Premiações sobre as vendas futuras" sufixo="%" valor={p.premiacao_pct} editavel={editavel} mudar={(v) => mudar({ premiacao_pct: v })} />
          <Campo rotulo="Impostos sobre a receita recebida" sufixo="%" valor={p.impostos_pct} editavel={editavel} mudar={(v) => mudar({ impostos_pct: v })} />
          <Campo rotulo="Inadimplência prevista" sufixo="%" valor={p.inadimplencia_pct} editavel={editavel} mudar={(v) => mudar({ inadimplencia_pct: v })} />
          <Campo rotulo="Valor em atraso hoje (informativo)" valor={p.atraso_informado} editavel={editavel} mudar={(v) => mudar({ atraso_informado: v })} />
          <Campo rotulo="Taxa de desconto do VPL" sufixo="% a.a." valor={p.taxa_desconto_aa} editavel={editavel} mudar={(v) => mudar({ taxa_desconto_aa: v })} />
        </div>
        <p className="sub">Impostos: 4% é o RET do vertical; no horizontal e com a reforma tributária, ajuste aqui.</p>
      </div>

      <div className="cartao">
        <h3>Construção</h3>
        <div className="grade-campos">
          <Campo rotulo="Custo total previsto da obra (R$)" valor={p.construcao.orcamento} editavel={editavel} mudar={(v) => mudar({ construcao: { ...p.construcao, orcamento: v } })} />
          <label>Distribuir o saldo<select value={p.construcao.modo} disabled={!editavel} onChange={(e) => mudar({ construcao: { ...p.construcao, modo: e.target.value as 'curva' | 'manual' } })}>
            <option value="curva">Pela curva de obra</option><option value="manual">Por % informado mês a mês (aba Curva de obra)</option>
          </select></label>
        </div>
        <p className="sub">O saldo (custo total menos o já gasto e o lançado à mão) vira o novo 100% e é distribuído nos meses que faltam. Com o custo total zerado, a construção futura é só o que for lançado.</p>
      </div>

      <div className="cartao">
        <h3>Financiamento à produção</h3>
        <div className="grade-campos">
          <Campo rotulo="Valor contratado (R$)" valor={p.financiamento.contratado} editavel={editavel} mudar={(v) => mudar({ financiamento: { ...p.financiamento, contratado: v } })} />
          <Campo rotulo="Taxa de juros" sufixo="% a.a." valor={p.financiamento.taxa_aa} editavel={editavel} mudar={(v) => mudar({ financiamento: { ...p.financiamento, taxa_aa: v } })} />
          <Campo rotulo="Indexador projetado (TR, IPCA…)" sufixo="% a.a." valor={p.financiamento.indexador_aa} editavel={editavel} mudar={(v) => mudar({ financiamento: { ...p.financiamento, indexador_aa: v } })} />
          <Campo rotulo="Prazo de amortização após a entrega" sufixo="parcelas" casas={0} valor={p.financiamento.prazo} editavel={editavel} mudar={(v) => mudar({ financiamento: { ...p.financiamento, prazo: Math.max(1, Math.round(v)) } })} />
          <label>Liberações<select value={p.financiamento.liberacao.modo} disabled={!editavel} onChange={(e) => mudar({ financiamento: { ...p.financiamento, liberacao: { ...p.financiamento.liberacao, modo: e.target.value as 'curva' | 'manual' } } })}>
            <option value="curva">Acompanham a curva de obra</option><option value="manual">Por % informado mês a mês (aba Curva de obra)</option>
          </select></label>
        </div>
        <p className="sub">Até a entrega, os juros somam ao saldo devedor. Depois da entrega, o saldo é pago no prazo informado, com juros sobre o que resta. Valores em R$ podem ser lançados direto na aba Mês a mês.</p>
      </div>

      <div className="cartao">
        <h3>Classes lançadas à mão</h3>
        <p className="sub">Marque as classes que você prefere lançar à mão no futuro, sem cálculo.</p>
        <div className="marcadores">
          {calculadas.map((c) => (
            <label key={c.id} className="marcador"><input type="checkbox" disabled={!editavel} checked={p.manuais.includes(c.id)}
              onChange={(e) => mudar({ manuais: e.target.checked ? [...p.manuais, c.id] : p.manuais.filter((x) => x !== c.id) })} /> {c.nome}</label>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function AbaCurva({ projeto, corte, curva, curvaBase, p, editavel, mudar, mudarParametros }: {
  projeto: Projeto; corte: string | null; curva: PontoCurva[]; curvaBase: PontoCurva[] | null; p: Parametros; editavel: boolean;
  mudar: (c: PontoCurva[]) => void; mudarParametros: (p: Partial<Parametros>) => void;
}) {
  const meses = listaMeses(projeto.inicio, projeto.termino);
  const mapa = new Map(curva.map((c) => [c.mes, c]));
  const iCorte = corte ? difMeses(projeto.inicio, corte) : -1;
  const realizado = meses.slice(0, iCorte + 1).reduce((s, m) => s + Number(mapa.get(m)?.realizado ?? 0), 0);
  const previsto = meses.slice(iCorte + 1).reduce((s, m) => s + Number(mapa.get(m)?.previsto ?? 0), 0);
  const definir = (mes: string, campo: 'realizado' | 'previsto', v: number | null) => {
    const outros = curva.filter((c) => c.mes !== mes);
    const atual = { ...(mapa.get(mes) ?? { mes }), [campo]: v };
    mudar([...outros, atual].filter((c) => c.realizado != null || c.previsto != null).sort((a, b) => a.mes.localeCompare(b.mes)));
  };
  // o saldo da obra vira o novo 100%: escala o previsto dos meses futuros para somar 100 − realizado
  function ajustarAoSaldo() {
    const alvo = Math.max(0, 100 - realizado);
    const futuros = meses.slice(iCorte + 1);
    const soma = futuros.reduce((s, m) => s + Number(mapa.get(m)?.previsto ?? 0), 0);
    if (soma <= 0) { distribuirIgual(); return; }
    mudar(meses.map((m, i) => {
      const c = mapa.get(m) ?? { mes: m };
      return i <= iCorte ? { ...c, previsto: null } : { ...c, previsto: Math.round(((Number(c.previsto ?? 0) * alvo) / soma) * 10000) / 10000 };
    }).filter((c) => c.realizado != null || c.previsto));
  }
  function distribuirIgual() {
    const fim = difMeses(projeto.inicio, projeto.entrega);
    const n = Math.max(1, fim - iCorte);
    const alvo = Math.max(0, 100 - realizado);
    mudar(meses.map((m, i) => ({ ...(mapa.get(m) ?? { mes: m }), previsto: i > iCorte && i <= fim ? Math.round((alvo / n) * 10000) / 10000 : null }))
      .filter((c) => c.realizado != null || c.previsto));
  }
  let acum = 0, acumBase = 0;
  const mapaBase = new Map((curvaBase ?? []).map((c) => [c.mes, c]));
  const serie = meses.map((m, i) => { acum += Number((i <= iCorte ? mapa.get(m)?.realizado : mapa.get(m)?.previsto) ?? 0); return Math.round(acum * 100) / 100; });
  const serieBase = curvaBase ? meses.map((m) => { acumBase += Number(mapaBase.get(m)?.previsto ?? mapaBase.get(m)?.realizado ?? 0); return Math.round(acumBase * 100) / 100; }) : null;
  const manualC = p.construcao.modo === 'manual', manualL = p.financiamento.liberacao.modo === 'manual';
  const setPct = (qual: 'construcao' | 'liberacao', mes: string, v: number | null) => {
    if (qual === 'construcao') {
      const pm = { ...(p.construcao.pct_manual ?? {}) }; if (v == null) delete pm[mes]; else pm[mes] = v;
      mudarParametros({ construcao: { ...p.construcao, pct_manual: pm } });
    } else {
      const pm = { ...(p.financiamento.liberacao.pct_manual ?? {}) }; if (v == null) delete pm[mes]; else pm[mes] = v;
      mudarParametros({ financiamento: { ...p.financiamento, liberacao: { ...p.financiamento.liberacao, pct_manual: pm } } });
    }
  };
  return (
    <>
      <div className="kpis">
        <div className="kpi"><span className="kpi-rotulo">Realizado</span><span className="kpi-valor">{pct(realizado, 1)}</span><span className="kpi-detalhe">{corte ? `até ${mesCurto(corte)}` : 'Base 0: tudo previsto'}</span></div>
        <div className="kpi"><span className="kpi-rotulo">Previsto</span><span className="kpi-valor">{pct(previsto, 1)}</span><span className="kpi-detalhe">dos meses que faltam</span></div>
        <div className="kpi"><span className="kpi-rotulo">Total</span><span className={`kpi-valor ${Math.abs(realizado + previsto - 100) > 0.5 ? 'negativo' : ''}`}>{pct(realizado + previsto, 1)}</span><span className="kpi-detalhe">o esperado é 100%</span></div>
      </div>
      <div className="cartao" style={{ marginTop: 16 }}>
        <div className="cartao-topo">
          <h3>Curva física acumulada</h3>
          {editavel && <div className="acoes-topo"><button className="botao" onClick={ajustarAoSaldo}>Ajustar o previsto ao saldo</button><button className="botao" onClick={distribuirIgual}>Distribuir igual até a entrega</button></div>}
        </div>
        <GraficoLinhas rotulo="Curva de obra acumulada" rotulos={meses.map(mesCurto)} formato={(v) => `${numero(v, 0)}%`} detalhe={(v) => pct(v, 1)}
          series={[{ nome: 'Esta fotografia', valores: serie }, ...(serieBase ? [{ nome: 'Base 0', valores: serieBase, tracejada: true }] : [])]} />
        <p className="sub">"Ajustar o previsto ao saldo" mantém o formato da curva que faltava e faz o saldo da obra virar o novo 100%.</p>
      </div>
      <div className="tabela-rolagem alta">
        <table className="tabela compacta">
          <thead><tr><th>Mês</th><th className="num">Realizado (%)</th><th className="num">Previsto (%)</th><th className="num">Acumulado</th>{manualC && <th className="num">Construção (% do saldo)</th>}{manualL && <th className="num">Liberação (% do saldo)</th>}</tr></thead>
          <tbody>
            {meses.map((m, i) => (
              <tr key={m} className={i <= iCorte ? 'mes-realizado' : ''}>
                <td>{mesLongo(m)}{m === projeto.entrega ? ' · entrega' : ''}</td>
                <td className="num">{i <= iCorte ? <CelulaPct valor={mapa.get(m)?.realizado ?? null} editavel={editavel} mudar={(v) => definir(m, 'realizado', v)} /> : ''}</td>
                <td className="num">{i > iCorte ? <CelulaPct valor={mapa.get(m)?.previsto ?? null} editavel={editavel} mudar={(v) => definir(m, 'previsto', v)} /> : ''}</td>
                <td className="num">{pct(serie[i], 1)}</td>
                {manualC && <td className="num">{i > iCorte ? <CelulaPct valor={p.construcao.pct_manual?.[m] ?? null} editavel={editavel} mudar={(v) => setPct('construcao', m, v)} /> : ''}</td>}
                {manualL && <td className="num">{i > iCorte ? <CelulaPct valor={p.financiamento.liberacao.pct_manual?.[m] ?? null} editavel={editavel} mudar={(v) => setPct('liberacao', m, v)} /> : ''}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
function CelulaPct({ valor, editavel, mudar }: { valor: number | null; editavel: boolean; mudar: (v: number | null) => void }) {
  const [t, setT] = useState(valor == null ? '' : numero(valor, 2));
  useEffect(() => { setT(valor == null ? '' : numero(valor, 2)); }, [valor]);
  if (!editavel) return <>{valor == null ? '' : numero(valor, 2)}</>;
  return <input className="num celula-pct" inputMode="decimal" value={t} onChange={(e) => setT(e.target.value)}
    onBlur={() => { const v = t.trim() === '' ? null : lerNum(t); if (v !== valor) mudar(v); }} />;
}

// ---------------------------------------------------------------------------------------------
function AbaFinanciamento({ f, p, projeto }: { f: Fotografia; p: Parametros; projeto: Projeto }) {
  const linhas = f.meses.map((m, i) => ({ m, lib: f.linhas.fin_liberacao[i], juros: f.linhas.fin_juros[i], amort: f.linhas.fin_amortizacao[i], saldo: f.saldoDevedor[i] }))
    .filter((x) => x.lib || x.juros || x.amort || x.saldo);
  return (
    <>
      <div className="kpis">
        <div className="kpi"><span className="kpi-rotulo">Contratado</span><span className="kpi-valor">{realCurto(p.financiamento.contratado)}</span><span className="kpi-detalhe">{numero(p.financiamento.taxa_aa, 2)}% a.a.{p.financiamento.indexador_aa ? ` + ${numero(p.financiamento.indexador_aa, 2)}% a.a. de indexador` : ''}</span></div>
        <div className="kpi"><span className="kpi-rotulo">Liberado no total</span><span className="kpi-valor">{realCurto(f.totais.fin_liberacao)}</span><span className="kpi-detalhe">{p.financiamento.liberacao.modo === 'curva' ? 'pela curva de obra' : 'por % informado'}</span></div>
        <div className="kpi"><span className="kpi-rotulo">Juros</span><span className="kpi-valor negativo">{realCurto(f.totais.fin_juros)}</span><span className="kpi-detalhe">capitalizados até {mesCurto(projeto.entrega)}</span></div>
        <div className="kpi"><span className="kpi-rotulo">Maior saldo devedor</span><span className="kpi-valor">{realCurto(f.indicadores?.saldoDevedorMax ?? 0)}</span><span className="kpi-detalhe">pago em {p.financiamento.prazo} parcelas após a entrega</span></div>
      </div>
      {linhas.length === 0 ? <p className="sub" style={{ marginTop: 16 }}>Sem financiamento nesta fotografia. Informe o valor contratado em Parâmetros.</p> : (
        <div className="tabela-rolagem alta" style={{ marginTop: 16 }}>
          <table className="tabela compacta">
            <thead><tr><th>Mês</th><th className="num">Liberação</th><th className="num">Juros</th><th className="num">Amortização</th><th className="num">Saldo devedor</th></tr></thead>
            <tbody>{linhas.map((x) => (
              <tr key={x.m}><td>{mesLongo(x.m)}{x.m === projeto.entrega ? ' · entrega' : ''}</td><td className="num">{numero(x.lib)}</td><td className="num negativo">{x.juros ? numero(-x.juros) : ''}</td><td className="num negativo">{x.amort ? numero(-x.amort) : ''}</td><td className="num">{numero(x.saldo)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
