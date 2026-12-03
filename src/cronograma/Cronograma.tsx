import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, AlertOctagon, Flag, Search, Plus, Download, Save, CalendarDays, ChevronRight, ChevronDown, Mail, Copy } from 'lucide-react';
import { supabase } from '../dados';
import { useDialogos } from '../ui';
import { chamarApi, ir } from '../util';
import { calcularCronograma, Calendario, lerPredecessoras, type Cronograma as Calc, type Situacao, type Status, type TarefaCalculada } from './motor';
import { lerTarefas, lerEventos, lerModelos, lerFeriados, atualizarTarefa, ROTULO_STATUS, mensagemCrono, type Tarefa, type Evento, type Modelo } from './dados';

type Aba = 'resumo' | 'gantt' | 'quadro' | 'lista' | 'responsaveis';
const ABAS: { k: Aba; r: string }[] = [
  { k: 'resumo', r: 'Resumo' }, { k: 'gantt', r: 'Linha do tempo' }, { k: 'quadro', r: 'Quadro' }, { k: 'lista', r: 'Lista' }, { k: 'responsaveis', r: 'Por responsável' },
];
const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const br = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '—');
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const ROTULO_SITUACAO: Record<Situacao, string> = {
  concluida: 'Concluída', em_andamento: 'Em andamento', impedida: 'Com impedimento', liberada: 'Liberada para começar', aguardando: 'Aguardando predecessora', nao_aplica: 'Não se aplica',
};

/** Dados do cronograma que a tela usa (cadastro em crono_projetos). */
export type ProjetoCrono = { id: string; nome: string; cidade: string | null; crono_inicio: string | null; crono_base_em: string | null };
type Projeto = ProjetoCrono;

/** Cronograma de incorporação de um projeto (antes do lançamento). */
export function Cronograma({ projeto, aoMudarProjeto }: { projeto: ProjetoCrono; aoMudarProjeto: () => void }) {
  const { avisar, confirmar } = useDialogos();
  const [tarefas, setTarefas] = useState<Tarefa[] | null>(null);
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [feriados, setFeriados] = useState<string[]>([]);
  const [aba, setAba] = useState<Aba>('resumo');
  const [editar, setEditar] = useState<Tarefa | { nova: true; pai: number | null } | null>(null);
  const [filtro, setFiltro] = useState({ busca: '', responsavel: '', pendentes: false, criticas: false, naoAplica: false });
  const hoje = hojeIso();

  const carregar = useCallback(async () => {
    const [ts, evs, fs] = await Promise.all([lerTarefas(projeto.id), lerEventos(projeto.id), lerFeriados(projeto.cidade)]);
    setTarefas(ts); setEventos(evs); setFeriados(fs.map((f) => f.data));
  }, [projeto.id, projeto.cidade]);
  useEffect(() => { carregar().catch(() => setTarefas([])); }, [carregar]);

  const calc = useMemo(() => (tarefas && tarefas.length && projeto.crono_inicio ? calcularCronograma(tarefas, projeto.crono_inicio, feriados, hoje) : null), [tarefas, projeto.crono_inicio, feriados, hoje]);

  // grava a previsão calculada (datas, folga, caminho crítico) para os avisos e relatórios
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (!calc || !tarefas) return;
    const mudou = tarefas.filter((t) => {
      const c = calc.tarefas.get(t.codigo); if (!c) return false;
      return t.inicio_prev !== c.inicio || t.fim_prev !== c.fim || (t.folga ?? null) !== (c.folga ?? null) || t.critica !== c.critica;
    }).map((t) => { const c = calc.tarefas.get(t.codigo)!; return { codigo: t.codigo, inicio: c.inicio, fim: c.fim, folga: c.folga, critica: c.critica }; });
    if (!mudou.length) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const { error } = await supabase.rpc('crono_salvar_previsao', { p_projeto: projeto.id, p_linhas: mudou });
      if (!error) setTarefas((ts) => ts && ts.map((t) => { const m = mudou.find((x) => x.codigo === t.codigo); return m ? { ...t, inicio_prev: m.inicio, fim_prev: m.fim, folga: m.folga, critica: m.critica } : t; }));
    }, 1500);
    return () => clearTimeout(timer.current);
  }, [calc, tarefas, projeto.id]);

  const salvar = useCallback(async (t: Tarefa, campos: Partial<Tarefa>) => {
    const antes = tarefas;
    const novo = (tarefas ?? []).map((x) => (x.id === t.id ? { ...x, ...campos } : x));
    // concluir: descobre o que ficou liberado para avisar por e-mail
    let liberadas: number[] = [];
    if (campos.status === 'concluida' && calc && projeto.crono_inicio) {
      const depois = calcularCronograma(novo, projeto.crono_inicio, feriados, hoje);
      liberadas = novo.filter((x) => !x.grupo && depois.tarefas.get(x.codigo)?.liberada && !calc.tarefas.get(x.codigo)?.liberada).map((x) => x.codigo);
    }
    setTarefas(novo);
    try {
      await atualizarTarefa(t.id, campos);
      const [ts, evs] = await Promise.all([lerTarefas(projeto.id), lerEventos(projeto.id)]);
      setTarefas(ts); setEventos(evs);
      if (campos.status === 'concluida') {
        const temEmail = [t, ...novo.filter((x) => liberadas.includes(x.codigo))].some((x) => x.emails?.length);
        if (temEmail) {
          const r = await chamarApi('/api/cronograma/avisar', { projeto_id: projeto.id, concluida: t.codigo, liberadas });
          const d = (r as { dados?: { enviados?: number; motivo?: string } }).dados ?? (r as { enviados?: number; motivo?: string });
          if ((d as { motivo?: string })?.motivo) avisar(`E-mails não enviados: ${(d as { motivo: string }).motivo}`, 'erro');
          else if ((d as { enviados?: number })?.enviados) avisar(`Concluída. ${(d as { enviados: number }).enviados} aviso(s) por e-mail enviado(s).`);
        }
        if (liberadas.length) avisar(`${liberadas.length === 1 ? '1 ação ficou liberada' : `${liberadas.length} ações ficaram liberadas`} para começar.`);
      }
    } catch (e) { setTarefas(antes); avisar(mensagemCrono(e), 'erro'); }
  }, [tarefas, calc, projeto.id, projeto.crono_inicio, feriados, hoje, avisar]);

  // desmarcar volta exatamente ao que era antes de concluir (o banco guarda esse estado)
  const alternarConcluida = (t: Tarefa) => {
    if (t.status !== 'concluida') return salvar(t, { status: 'concluida' });
    const a = t.antes_concluir;
    const st: Status = a && a.status !== 'concluida' ? a.status : 'nao_iniciada';
    return salvar(t, st === 'em_andamento' ? { status: st, pct: Math.min(99, a?.pct ?? 0), inicio_real: a?.inicio_real ?? null } : { status: 'nao_iniciada', pct: 0, inicio_real: null });
  };

  async function gravarBase() {
    if (!(await confirmar({ titulo: projeto.crono_base_em ? 'Regravar a linha de base?' : 'Gravar a linha de base?', texto: 'As datas previstas de agora passam a ser a referência para medir atrasos. A linha de base anterior é substituída.', confirmar: 'Gravar' }))) return;
    clearTimeout(timer.current);
    if (calc) await supabase.rpc('crono_salvar_previsao', { p_projeto: projeto.id, p_linhas: [...calc.tarefas.values()].map((c) => ({ codigo: c.codigo, inicio: c.inicio, fim: c.fim, folga: c.folga, critica: c.critica })) });
    const { error } = await supabase.rpc('crono_gravar_base', { p_projeto: projeto.id });
    if (error) { avisar(mensagemCrono(error), 'erro'); return; }
    aoMudarProjeto(); await carregar(); avisar('Linha de base gravada.');
  }
  async function salvarModelo() {
    const nome = window.prompt('Nome do modelo (para usar em outros projetos):', `Modelo — ${projeto.nome}`);
    if (!nome || nome.trim().length < 3) return;
    const { error } = await supabase.rpc('crono_salvar_modelo', { p_projeto: projeto.id, p_nome: nome.trim() });
    avisar(error ? mensagemCrono(error) : 'Modelo salvo.', error ? 'erro' : undefined);
  }

  if (tarefas == null) return <p className="sub">Carregando…</p>;
  if (!tarefas.length || !projeto.crono_inicio) return <CriarCronograma projeto={projeto} aoCriar={() => { aoMudarProjeto(); carregar(); }} />;
  if (!calc) return <p className="sub">Carregando…</p>;

  const responsaveis = [...new Set(tarefas.map((t) => t.responsavel?.trim()).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const passa = (t: Tarefa) => {
    const c = calc.tarefas.get(t.codigo)!;
    if (!filtro.naoAplica && !t.aplica) return false;
    if (filtro.pendentes && c.situacao === 'concluida') return false;
    if (filtro.criticas && !c.critica) return false;
    if (filtro.responsavel && (t.responsavel ?? '') !== filtro.responsavel) return false;
    if (filtro.busca && !`${t.codigo} ${t.nome} ${t.responsavel ?? ''}`.toLowerCase().includes(filtro.busca.toLowerCase())) return false;
    return true;
  };

  return (
    <div className="crono">
      <div className="acoes-linha crono-topo">
        <div className="abas-pagina crono-abas" role="tablist">
          {ABAS.map((a) => <button key={a.k} type="button" role="tab" aria-selected={aba === a.k} className={aba === a.k ? 'ativa' : ''} onClick={() => setAba(a.k)}>{a.r}</button>)}
        </div>
        <span className="espaco" />
        <button className="botao" onClick={gravarBase} title={projeto.crono_base_em ? `Linha de base de ${new Date(projeto.crono_base_em).toLocaleDateString('pt-BR')}` : 'Ainda sem linha de base'}><Save size={16} /> {projeto.crono_base_em ? 'Regravar linha de base' : 'Gravar linha de base'}</button>
        <button className="botao" onClick={() => exportar(projeto, tarefas, calc)}><Download size={16} /> Excel</button>
        <button className="botao" onClick={salvarModelo}><Copy size={16} /> Salvar como modelo</button>
        <button className="botao" onClick={() => ir('/painel/cronograma/feriados')}><CalendarDays size={16} /> Feriados</button>
      </div>
      {calc.avisos.length > 0 && <div className="alerta-indices"><AlertOctagon size={18} /><div>{calc.avisos.slice(0, 6).map((a, i) => <p key={i}>{a}</p>)}</div></div>}
      {aba !== 'resumo' && (
        <div className="acoes-linha crono-filtros">
          <label className="busca-crono"><Search size={15} /><input placeholder="Buscar ação ou responsável" value={filtro.busca} onChange={(e) => setFiltro({ ...filtro, busca: e.target.value })} /></label>
          <select value={filtro.responsavel} onChange={(e) => setFiltro({ ...filtro, responsavel: e.target.value })}><option value="">Todos os responsáveis</option>{responsaveis.map((r) => <option key={r}>{r}</option>)}</select>
          <label className="marcador"><input type="checkbox" checked={filtro.pendentes} onChange={(e) => setFiltro({ ...filtro, pendentes: e.target.checked })} /> Só pendentes</label>
          <label className="marcador"><input type="checkbox" checked={filtro.criticas} onChange={(e) => setFiltro({ ...filtro, criticas: e.target.checked })} /> Só caminho crítico</label>
          <label className="marcador"><input type="checkbox" checked={filtro.naoAplica} onChange={(e) => setFiltro({ ...filtro, naoAplica: e.target.checked })} /> Mostrar as que não se aplicam</label>
        </div>
      )}
      {aba === 'resumo' && <Resumo projeto={projeto} tarefas={tarefas} calc={calc} eventos={eventos} hoje={hoje} abrir={setEditar} concluir={alternarConcluida} />}
      {aba === 'gantt' && <Gantt tarefas={tarefas} calc={calc} hoje={hoje} passa={passa} abrir={setEditar} concluir={alternarConcluida} filtrando={!!(filtro.busca || filtro.responsavel || filtro.pendentes || filtro.criticas)} />}
      {aba === 'quadro' && <Quadro tarefas={tarefas.filter((t) => !t.grupo && passa(t))} calc={calc} abrir={setEditar} concluir={alternarConcluida} />}
      {aba === 'lista' && <Lista tarefas={tarefas} calc={calc} passa={passa} abrir={setEditar} concluir={alternarConcluida} salvar={salvar} novo={(pai) => setEditar({ nova: true, pai })} />}
      {aba === 'responsaveis' && <PorResponsavel tarefas={tarefas.filter((t) => !t.grupo && t.aplica && passa(t))} calc={calc} abrir={setEditar} concluir={alternarConcluida} />}
      {editar && <DialogoAcao alvo={editar} tarefas={tarefas} calc={calc} projeto={projeto} responsaveis={responsaveis} feriados={feriados}
        aoFechar={() => setEditar(null)} salvar={async (t, campos) => { await salvar(t, campos); setEditar(null); }}
        aposMudar={async () => { setEditar(null); await carregar(); }} />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
function CriarCronograma({ projeto, aoCriar }: { projeto: Projeto; aoCriar: () => void }) {
  const { avisar } = useDialogos();
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [m, setM] = useState('');
  const [inicio, setInicio] = useState(hojeIso());
  const [criando, setCriando] = useState(false);
  useEffect(() => { lerModelos().then((ms) => { setModelos(ms); setM(ms[0]?.id ?? ''); }); }, []);
  async function criar() {
    if (!m || !inicio) { avisar('Escolha o modelo e a data de início.', 'erro'); return; }
    setCriando(true);
    const { error } = await supabase.rpc('crono_criar', { p_projeto: projeto.id, p_modelo: m, p_inicio: inicio });
    setCriando(false);
    if (error) { avisar(mensagemCrono(error), 'erro'); return; }
    aoCriar();
  }
  return (
    <div className="cartao vazio-gestao">
      <h3>Criar o cronograma de incorporação</h3>
      <p className="sub">Parte do modelo com todas as ações, da análise do terreno ao lançamento, com durações em dias úteis e predecessoras. Depois você marca o que não se aplica, define responsáveis e acompanha.</p>
      <div className="grade-campos" style={{ maxWidth: 560, margin: '16px auto 0', textAlign: 'left' }}>
        <label>Modelo<select value={m} onChange={(e) => setM(e.target.value)}>{modelos.map((x) => <option key={x.id} value={x.id}>{x.nome}{x.padrao ? ' (padrão)' : ''}</option>)}</select></label>
        <label>Data de início<input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></label>
      </div>
      <div className="dialogo-acoes" style={{ justifyContent: 'center' }}><button className="botao principal" disabled={criando} onClick={criar}>{criando ? 'Criando…' : 'Criar cronograma'}</button></div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
const corSituacao = (c: TarefaCalculada) => (c.situacao === 'concluida' ? 'ok' : c.situacao === 'impedida' ? 'imp' : (c.atraso ?? 0) > 0 || c.vencida ? 'atr' : c.critica ? 'cri' : c.situacao === 'em_andamento' ? 'and' : c.situacao === 'nao_aplica' ? 'na' : 'nin');
const ROTULO_COR: Record<string, string> = { ok: 'Concluída', imp: 'Com impedimento', atr: 'Atrasada', cri: 'Caminho crítico', and: 'Em andamento', nin: 'Não iniciada', na: 'Não se aplica' };

function Marcar({ t, c, concluir }: { t: Tarefa; c: TarefaCalculada; concluir: (t: Tarefa) => void }) {
  if (!t.aplica || t.grupo) return <span className="marcar vazio" />;
  const feita = c.situacao === 'concluida';
  return (
    <button type="button" className={`marcar ${feita ? 'feita' : ''}`} aria-pressed={feita} aria-label={feita ? `Desmarcar ${t.nome}` : `Marcar ${t.nome} como concluída`}
      title={feita ? 'Concluída: clique para desfazer' : 'Marcar como concluída'} onClick={(e) => { e.stopPropagation(); concluir(t); }}>
      {feita && <Check size={14} strokeWidth={3} />}
    </button>
  );
}

function Resumo({ projeto, tarefas, calc, eventos, hoje, abrir, concluir }: {
  projeto: Projeto; tarefas: Tarefa[]; calc: Calc; eventos: Evento[]; hoje: string;
  abrir: (t: Tarefa) => void; concluir: (t: Tarefa) => void;
}) {
  const folhas = tarefas.filter((t) => !t.grupo && t.aplica);
  const c = (t: Tarefa) => calc.tarefas.get(t.codigo)!;
  const n = (s: Situacao) => folhas.filter((t) => c(t).situacao === s).length;
  const raiz = tarefas.filter((t) => t.grupo).sort((a, b) => a.nivel - b.nivel)[0];
  const pctGeral = raiz ? calc.tarefas.get(raiz.codigo)!.pct : 0;
  const cal = new Calendario([]);
  const daqui15 = cal.somar(hoje, 15);
  const atrasadas = folhas.filter((t) => c(t).situacao !== 'concluida' && ((c(t).atraso ?? 0) > 0 || c(t).vencida));
  const impedidas = folhas.filter((t) => c(t).situacao === 'impedida');
  const proximas = folhas.filter((t) => ['liberada', 'em_andamento'].includes(c(t).situacao) && c(t).fim <= daqui15).sort((a, b) => c(a).fim.localeCompare(c(b).fim));
  // fases: o primeiro nível com pelo menos 4 grupos (macro)
  const grupos = tarefas.filter((t) => t.grupo);
  const niveis = [...new Set(grupos.map((g) => g.nivel))].sort((a, b) => a - b);
  const nivelFase = niveis.find((nv) => grupos.filter((g) => g.nivel === nv).length >= 4) ?? niveis[niveis.length - 1];
  const fases = grupos.filter((g) => g.nivel === nivelFase && calc.tarefas.get(g.codigo)?.situacao !== 'nao_aplica');
  const nomeDe = new Map(tarefas.map((t) => [t.codigo, t]));
  const porPai = new Map<number | null, Tarefa[]>();
  for (const f of fases) porPai.set(f.pai, [...(porPai.get(f.pai) ?? []), f]);
  const dias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

  return (
    <>
      <div className="kpis crono-kpis">
        <div className="kpi"><span className="kpi-rotulo">Andamento geral</span><span className="kpi-valor">{pctGeral}%</span><div className="barra-crono"><i style={{ width: `${pctGeral}%` }} /></div><span className="kpi-detalhe">{n('concluida')} de {folhas.length} ações concluídas</span></div>
        <div className="kpi"><span className="kpi-rotulo">Lançamento previsto</span><span className="kpi-valor">{br(calc.fim)}</span>
          <span className={`kpi-detalhe ${(calc.atraso ?? 0) > 0 ? 'negativo' : ''}`}>{calc.fimBase ? ((calc.atraso ?? 0) > 0 ? `${calc.atraso} dias úteis depois da linha de base (${br(calc.fimBase)})` : (calc.atraso ?? 0) < 0 ? `${-calc.atraso!} dias úteis antes da linha de base` : 'Na data da linha de base') : 'Grave a linha de base para medir atrasos'}</span>
          <span className="kpi-detalhe">{calc.fim >= hoje ? `faltam ${dias(hoje, calc.fim)} dias` : ''}</span></div>
        <div className="kpi"><span className="kpi-rotulo">Agora</span><span className="kpi-valor">{n('em_andamento') + n('impedida')}</span><span className="kpi-detalhe">em andamento · {n('liberada')} liberadas para começar · {n('aguardando')} aguardando</span></div>
        <div className="kpi"><span className="kpi-rotulo">Atenção</span><span className={`kpi-valor ${atrasadas.length + impedidas.length ? 'negativo' : ''}`}>{atrasadas.length + impedidas.length}</span><span className="kpi-detalhe">{atrasadas.length} atrasadas · {impedidas.length} com impedimento · {folhas.filter((t) => c(t).critica).length} no caminho crítico</span></div>
      </div>

      <h3 className="titulo-crono">Visão macro</h3>
      <div className="legenda-crono">{['ok', 'and', 'cri', 'atr', 'imp', 'nin'].map((k) => <span key={k}><i className={`s-${k}`} />{ROTULO_COR[k]}</span>)}</div>
      {[...porPai].map(([pai, fs]) => (
        <div key={String(pai)} className="fases-crono-bloco">
          {pai != null && nomeDe.get(pai) && nomeDe.get(pai)!.nivel > 0 && <h4>{nomeDe.get(pai)!.nome}</h4>}
          <div className="fases-crono">
            {fs.map((f) => {
              const r = calc.tarefas.get(f.codigo)!;
              const cor = corSituacao(r);
              const internas = tarefas.filter((t) => !t.grupo && t.aplica && ehDescendente(t, f.codigo, nomeDe));
              const feitas = internas.filter((t) => c(t).situacao === 'concluida').length;
              return (
                <div key={f.codigo} className={`fase-crono s-${cor}`}>
                  <div className="fase-topo"><strong>{f.nome}</strong><span className={`selo s-${cor}`}>{ROTULO_COR[cor]}</span></div>
                  <div className="barra-crono"><i style={{ width: `${r.pct}%` }} /></div>
                  <div className="fase-rodape"><span>{r.pct}% · {feitas}/{internas.length}</span><span>{br(r.inicio)} → {br(r.fim)}</span></div>
                  {(r.atraso ?? 0) > 0 && <div className="fase-alerta">{r.atraso} dias úteis atrás da base</div>}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <div className="listas-crono">
        <ListaCurta titulo="Com impedimento" vazio="Nenhum impedimento." itens={impedidas} c={c} abrir={abrir} concluir={concluir}
          detalhe={(t) => `${t.impedimento}${t.impedimento_desde ? ` · parado há ${dias(t.impedimento_desde, hoje)} dias` : ''}${c(t).critica ? ' · empurra o lançamento' : ''}`} tom="imp" />
        <ListaCurta titulo="Atrasadas" vazio="Nada atrasado." itens={atrasadas} c={c} abrir={abrir} concluir={concluir}
          detalhe={(t) => `${t.responsavel ?? 'Sem responsável'} · ${c(t).vencida ? `devia ter terminado` : `${c(t).atraso} dias úteis atrás da base`} · previsto ${br(c(t).fim)}`} tom="atr" />
        <ListaCurta titulo="Próximos 15 dias" vazio="Nada vence nos próximos 15 dias." itens={proximas} c={c} abrir={abrir} concluir={concluir}
          detalhe={(t) => `${t.responsavel ?? 'Sem responsável'} · ${ROTULO_SITUACAO[c(t).situacao].toLowerCase()} · até ${br(c(t).fim)}`} tom="and" />
        <div className="cartao lista-curta">
          <h4>Feito recentemente</h4>
          {eventos.length === 0 ? <p className="sub">Sem movimentações ainda.</p> : (
            <ul className="eventos-crono">{eventos.slice(0, 12).map((e) => (
              <li key={e.id}><span className={e.o_que.startsWith('Concluiu') ? 'ev-ok' : e.o_que.startsWith('Impedimento') ? 'ev-imp' : ''}>{e.o_que}</span><small>{new Date(e.quando).toLocaleDateString('pt-BR')}{e.quem ? ` · ${e.quem}` : ''}</small></li>
            ))}</ul>
          )}
        </div>
      </div>
    </>
  );
}
function ehDescendente(t: Tarefa, grupo: number, mapa: Map<number, Tarefa>) {
  let p = t.pai; let guarda = 0;
  while (p != null && guarda++ < 20) { if (p === grupo) return true; p = mapa.get(p)?.pai ?? null; }
  return false;
}
function ListaCurta({ titulo, vazio, itens, c, abrir, concluir, detalhe, tom }: {
  titulo: string; vazio: string; itens: Tarefa[]; c: (t: Tarefa) => TarefaCalculada; abrir: (t: Tarefa) => void; concluir: (t: Tarefa) => void; detalhe: (t: Tarefa) => string; tom: string;
}) {
  return (
    <div className={`cartao lista-curta t-${tom}`}>
      <h4>{titulo} <span className="contador">{itens.length}</span></h4>
      {itens.length === 0 ? <p className="sub">{vazio}</p> : (
        <ul>{itens.slice(0, 10).map((t) => (
          <li key={t.id} onClick={() => abrir(t)}><Marcar t={t} c={c(t)} concluir={concluir} /><div><strong>{t.nome}</strong>{c(t).critica && <span className="selo s-cri">crítica</span>}<small>{detalhe(t)}</small></div></li>
        ))}{itens.length > 10 && <li className="sub">e mais {itens.length - 10}…</li>}</ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
function linhasHierarquia(tarefas: Tarefa[], fechados: Set<number>, passa: (t: Tarefa) => boolean, abrirTudo: boolean) {
  const filhos = new Map<number | null, Tarefa[]>();
  for (const t of tarefas) filhos.set(t.pai, [...(filhos.get(t.pai) ?? []), t]);
  for (const l of filhos.values()) l.sort((a, b) => a.ordem - b.ordem);
  const vis = new Map<number, boolean>();
  const visivel = (t: Tarefa): boolean => {
    if (vis.has(t.codigo)) return vis.get(t.codigo)!;
    const r = t.grupo ? (filhos.get(t.codigo) ?? []).some(visivel) : passa(t);
    vis.set(t.codigo, r); return r;
  };
  const out: Tarefa[] = [];
  const andar = (pai: number | null) => {
    for (const t of filhos.get(pai) ?? []) {
      if (!visivel(t)) continue;
      out.push(t);
      if (t.grupo && (abrirTudo || !fechados.has(t.codigo))) andar(t.codigo);
    }
  };
  andar(null);
  return out;
}

function Gantt({ tarefas, calc, hoje, passa, abrir, concluir, filtrando }: {
  tarefas: Tarefa[]; calc: Calc; hoje: string; passa: (t: Tarefa) => boolean; abrir: (t: Tarefa) => void; concluir: (t: Tarefa) => void; filtrando: boolean;
}) {
  const [zoom, setZoom] = useState<'semana' | 'mes' | 'trimestre'>('mes');
  const [fechados, setFechados] = useState<Set<number>>(() => new Set(tarefas.filter((t) => t.grupo && t.nivel >= 4).map((t) => t.codigo)));
  const linhas = linhasHierarquia(tarefas, fechados, passa, filtrando);
  const px = zoom === 'semana' ? 16 : zoom === 'mes' ? 5 : 2;
  const datas = [...calc.tarefas.values()].flatMap((c) => [c.inicio, c.fim]).concat(tarefas.map((t) => t.fim_base).filter((x): x is string => !!x), [hoje]);
  const min = datas.reduce((a, b) => (b < a ? b : a));
  const max = datas.reduce((a, b) => (b > a ? b : a));
  const ini = `${min.slice(0, 8)}01`;
  const fimD = new Date(Date.parse(max) + 20 * 86400000);
  const total = Math.ceil((fimD.getTime() - Date.parse(ini)) / 86400000);
  const x = (d: string) => Math.round(((Date.parse(d) - Date.parse(ini)) / 86400000) * px);
  const meses: { rot: string; x: number; w: number }[] = [];
  for (let d = new Date(`${ini}T12:00:00Z`); d < fimD; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 12))) {
    const prox = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 12));
    meses.push({ rot: `${MESES[d.getUTCMonth()]}/${String(d.getUTCFullYear()).slice(2)}`, x: x(d.toISOString().slice(0, 10)), w: Math.round(((prox.getTime() - d.getTime()) / 86400000) * px) });
  }
  const largura = total * px;
  const alternar = (c: number) => setFechados((f) => { const n = new Set(f); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  return (
    <>
      <div className="acoes-linha">
        <div className="filtros-status" role="group" aria-label="Escala" style={{ margin: 0 }}>
          {(['semana', 'mes', 'trimestre'] as const).map((z) => <button key={z} className={zoom === z ? 'ativo' : ''} onClick={() => setZoom(z)}>{z === 'semana' ? 'Semanas' : z === 'mes' ? 'Meses' : 'Trimestres'}</button>)}
        </div>
        <button className="botao-link" onClick={() => setFechados(new Set())}>Abrir tudo</button>
        <button className="botao-link" onClick={() => setFechados(new Set(tarefas.filter((t) => t.grupo && t.nivel >= 2).map((t) => t.codigo)))}>Só as fases</button>
        <span className="legenda-crono">{['ok', 'and', 'cri', 'atr', 'imp', 'nin'].map((k) => <span key={k}><i className={`s-${k}`} />{ROTULO_COR[k]}</span>)}<span><i className="base" />Linha de base</span><span><i className="hoje" />Hoje</span></span>
      </div>
      <div className="gantt-crono">
        <div className="gantt-nomes">
          <div className="gantt-cab">Ação</div>
          {linhas.map((t) => {
            const c = calc.tarefas.get(t.codigo)!;
            return (
              <div key={t.id} className={`gantt-nome ${t.grupo ? 'grupo' : ''} ${c.situacao === 'concluida' ? 'feita' : ''} ${!t.aplica ? 'na' : ''}`} style={{ paddingLeft: 6 + t.nivel * 12 }} onClick={() => (t.grupo ? alternar(t.codigo) : abrir(t))} title={t.nome}>
                {t.grupo ? (fechados.has(t.codigo) && !filtrando ? <ChevronRight size={14} /> : <ChevronDown size={14} />) : <Marcar t={t} c={c} concluir={concluir} />}
                <span className="gantt-texto">{t.nome}</span>
                {!t.grupo && c.critica && <Flag size={12} className="icone-critica" />}
                {!t.grupo && t.responsavel && <span className="gantt-resp">{t.responsavel}</span>}
              </div>
            );
          })}
        </div>
        <div className="gantt-trilhos">
          <div style={{ width: largura, position: 'relative' }}>
            <div className="gantt-cab">{meses.map((m, i) => <span key={i} style={{ left: m.x, width: m.w }}>{m.w > 26 ? m.rot : ''}</span>)}</div>
            <div className="gantt-corpo" style={{ height: linhas.length * 30 }}>
              {meses.map((m, i) => <i key={i} className="gantt-grade" style={{ left: m.x }} />)}
              <i className="gantt-hoje" style={{ left: x(hoje) }} title={`Hoje ${br(hoje)}`} />
              {linhas.map((t, k) => {
                const c = calc.tarefas.get(t.codigo)!;
                const cor = corSituacao(c);
                const esq = x(c.inicio), w = Math.max(2, x(c.fim) - esq);
                const marco = !t.grupo && t.duracao === 0;
                return (
                  <div key={t.id} className="gantt-linha" style={{ top: k * 30 }} onClick={() => !t.grupo && abrir(t)}
                    title={`${t.nome}\n${br(c.inicio)} → ${br(c.fim)}${c.folga != null ? ` · folga ${c.folga} dias` : ''}${t.responsavel ? `\n${t.responsavel}` : ''}`}>
                    {t.fim_base && t.inicio_base && !t.grupo && <span className="gantt-base" style={{ left: x(t.inicio_base), width: Math.max(2, x(t.fim_base) - x(t.inicio_base)) }} />}
                    {t.grupo ? <span className={`gantt-grupo s-${cor}`} style={{ left: esq, width: w }}><i style={{ width: `${c.pct}%` }} /></span>
                      : marco ? <span className={`gantt-marco s-${cor} ${c.critica ? 'critica' : ''}`} style={{ left: esq - 6 }} />
                        : <span className={`gantt-barra s-${cor} ${c.critica ? 'critica' : ''}`} style={{ left: esq, width: w }}>{c.situacao === 'em_andamento' && <i style={{ width: `${c.pct}%` }} />}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------------------------------------------
const COLUNAS: { k: Situacao; r: string }[] = [
  { k: 'liberada', r: 'Liberadas para começar' }, { k: 'em_andamento', r: 'Em andamento' }, { k: 'impedida', r: 'Com impedimento' }, { k: 'aguardando', r: 'Aguardando predecessora' }, { k: 'concluida', r: 'Concluídas' },
];
function Quadro({ tarefas, calc, abrir, concluir }: { tarefas: Tarefa[]; calc: Calc; abrir: (t: Tarefa) => void; concluir: (t: Tarefa) => void }) {
  const [todasConcluidas, setTodas] = useState(false);
  return (
    <div className="quadro-crono">
      {COLUNAS.map((col) => {
        let itens = tarefas.filter((t) => t.aplica && calc.tarefas.get(t.codigo)!.situacao === col.k).sort((a, b) => calc.tarefas.get(a.codigo)!.fim.localeCompare(calc.tarefas.get(b.codigo)!.fim));
        const total = itens.length;
        if (col.k === 'concluida') { itens = [...itens].reverse(); if (!todasConcluidas) itens = itens.slice(0, 12); }
        if (col.k === 'aguardando') itens = itens.slice(0, 25);
        return (
          <div key={col.k} className={`coluna-crono c-${col.k}`}>
            <h4>{col.r} <span className="contador">{total}</span></h4>
            {itens.map((t) => {
              const c = calc.tarefas.get(t.codigo)!;
              return (
                <div key={t.id} className={`cartao-acao s-${corSituacao(c)}`} onClick={() => abrir(t)}>
                  <div className="cartao-acao-topo"><Marcar t={t} c={c} concluir={concluir} /><strong>{t.nome}</strong></div>
                  <small>{t.responsavel ?? 'Sem responsável'} · {col.k === 'concluida' ? `concluída ${br(t.fim_real)}` : `até ${br(c.fim)}`}</small>
                  {col.k === 'em_andamento' && <div className="barra-crono"><i style={{ width: `${c.pct}%` }} /></div>}
                  {t.impedimento && <small className="texto-erro">{t.impedimento}</small>}
                  <div className="selos">{c.critica && <span className="selo s-cri">crítica</span>}{((c.atraso ?? 0) > 0 || c.vencida) && <span className="selo s-atr">atrasada</span>}{t.emails?.length ? <span className="selo"><Mail size={11} /> {t.emails.length}</span> : null}</div>
                </div>
              );
            })}
            {col.k === 'concluida' && total > 12 && <button className="botao-link" onClick={() => setTodas(!todasConcluidas)}>{todasConcluidas ? 'Mostrar menos' : `Mostrar todas (${total})`}</button>}
            {col.k === 'aguardando' && total > 25 && <p className="sub">e mais {total - 25} na Lista</p>}
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
function Lista({ tarefas, calc, passa, abrir, concluir, salvar, novo }: {
  tarefas: Tarefa[]; calc: Calc; passa: (t: Tarefa) => boolean; abrir: (t: Tarefa) => void; concluir: (t: Tarefa) => void;
  salvar: (t: Tarefa, c: Partial<Tarefa>) => Promise<void>; novo: (pai: number | null) => void;
}) {
  const linhas = linhasHierarquia(tarefas, new Set(), passa, true);
  return (
    <>
      <div className="acoes-linha"><button className="botao" onClick={() => novo(tarefas.find((t) => t.grupo && t.nivel === 1)?.codigo ?? null)}><Plus size={16} /> Nova ação</button><span className="sub">Clique numa linha para editar. "Aplica" desmarcado = a ação não vale para este projeto.</span></div>
      <div className="grade-gestao-rolagem">
        <table className="grade-gestao lista-crono">
          <thead><tr><th className="fixa">Ação</th><th>Aplica</th><th>Responsável</th><th>Situação</th><th>%</th><th>Dias</th><th>Predecessoras</th><th>Início</th><th>Término</th><th>Folga</th><th>Base</th></tr></thead>
          <tbody>
            {linhas.map((t) => {
              const c = calc.tarefas.get(t.codigo)!;
              return (
                <tr key={t.id} className={`${t.grupo ? 'linha-grupo' : 'clicavel'} ${c.situacao === 'concluida' && !t.grupo ? 'feita' : ''} ${!t.aplica ? 'na' : ''}`} onClick={() => !t.grupo && abrir(t)}>
                  <td className="fixa" style={{ paddingLeft: 8 + t.nivel * 12 }}><span className="nome-lista"><Marcar t={t} c={c} concluir={concluir} /><span className="cod">{t.codigo}</span> {t.nome}{!t.grupo && c.critica && <Flag size={12} className="icone-critica" />}</span></td>
                  <td onClick={(e) => e.stopPropagation()}>{!t.grupo && <input type="checkbox" checked={t.aplica} onChange={(e) => salvar(t, { aplica: e.target.checked })} aria-label="Aplica" />}</td>
                  <td>{t.grupo ? '' : t.responsavel ?? <span className="sub">—</span>}</td>
                  <td>{t.grupo ? `${c.pct}%` : <span className={`selo s-${corSituacao(c)}`}>{ROTULO_SITUACAO[c.situacao]}</span>}</td>
                  <td className="num">{t.grupo ? '' : `${c.pct}%`}</td>
                  <td className="num">{t.grupo ? '' : t.duracao}</td>
                  <td>{t.predecessoras}</td>
                  <td>{br(c.inicio)}</td><td>{br(c.fim)}</td>
                  <td className={`num ${c.critica ? 'negativo' : ''}`}>{c.folga ?? ''}</td>
                  <td className={(c.atraso ?? 0) > 0 ? 'negativo' : ''}>{t.grupo ? '' : t.fim_base ? `${br(t.fim_base)}${c.atraso ? ` (${c.atraso > 0 ? '+' : ''}${c.atraso})` : ''}` : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function PorResponsavel({ tarefas, calc, abrir, concluir }: { tarefas: Tarefa[]; calc: Calc; abrir: (t: Tarefa) => void; concluir: (t: Tarefa) => void }) {
  const grupos = new Map<string, Tarefa[]>();
  for (const t of tarefas) { const k = t.responsavel?.trim() || 'Sem responsável'; grupos.set(k, [...(grupos.get(k) ?? []), t]); }
  const lista = [...grupos].sort((a, b) => (a[0] === 'Sem responsável' ? 1 : b[0] === 'Sem responsável' ? -1 : a[0].localeCompare(b[0], 'pt-BR')));
  return (
    <div className="responsaveis-crono">
      {lista.map(([nome, ts]) => {
        const pend = ts.filter((t) => calc.tarefas.get(t.codigo)!.situacao !== 'concluida').sort((a, b) => calc.tarefas.get(a.codigo)!.fim.localeCompare(calc.tarefas.get(b.codigo)!.fim));
        const feitas = ts.length - pend.length;
        const atrasadas = pend.filter((t) => { const c = calc.tarefas.get(t.codigo)!; return (c.atraso ?? 0) > 0 || c.vencida; }).length;
        return (
          <div key={nome} className="cartao">
            <div className="cartao-topo"><h3>{nome}</h3><span className="sub">{feitas}/{ts.length} concluídas{atrasadas ? ` · ` : ''}{atrasadas ? <span className="negativo">{atrasadas} atrasadas</span> : null}</span></div>
            <div className="barra-crono"><i style={{ width: `${ts.length ? Math.round((feitas / ts.length) * 100) : 0}%` }} /></div>
            <ul className="lista-resp">{pend.slice(0, 15).map((t) => { const c = calc.tarefas.get(t.codigo)!; return (
              <li key={t.id} onClick={() => abrir(t)}><Marcar t={t} c={c} concluir={concluir} /><span>{t.nome}</span><span className={`selo s-${corSituacao(c)}`}>{ROTULO_SITUACAO[c.situacao]}</span><small>{br(c.fim)}</small></li>
            ); })}{pend.length === 0 && <li className="sub">Tudo concluído.</li>}</ul>
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
function DialogoAcao({ alvo, tarefas, calc, projeto, responsaveis, feriados, aoFechar, salvar, aposMudar }: {
  alvo: Tarefa | { nova: true; pai: number | null }; tarefas: Tarefa[]; calc: Calc; projeto: Projeto; responsaveis: string[]; feriados: string[];
  aoFechar: () => void; salvar: (t: Tarefa, c: Partial<Tarefa>) => Promise<void>; aposMudar: () => Promise<void>;
}) {
  const { avisar, confirmar } = useDialogos();
  const nova = 'nova' in alvo;
  const t = nova ? null : (alvo as Tarefa);
  const [f, setF] = useState({
    nome: t?.nome ?? '', responsavel: t?.responsavel ?? '', emails: (t?.emails ?? []).join(', '), status: (t?.status ?? 'nao_iniciada') as Status, pct: t?.pct ?? 0,
    temImpedimento: !!t?.impedimento, impedimento: t?.impedimento ?? '', inicio_real: t?.inicio_real ?? '', fim_real: t?.fim_real ?? '',
    duracao: String(t?.duracao ?? 1), predecessoras: t?.predecessoras ?? '', aplica: t?.aplica ?? true, observacao: t?.observacao ?? '',
    pai: nova ? (alvo as { pai: number | null }).pai : t!.pai,
  });
  const c = t ? calc.tarefas.get(t.codigo) : null;
  const nomeDe = new Map(tarefas.map((x) => [x.codigo, x.nome]));
  const invalidas = lerPredecessoras(f.predecessoras).invalidas;
  const sucessoras = t ? tarefas.filter((x) => lerPredecessoras(x.predecessoras).ligacoes.some((l) => l.de === t.codigo)) : [];
  const grupos = tarefas.filter((x) => x.grupo);
  void feriados;

  async function gravar() {
    if (f.nome.trim().length < 2) { avisar('Informe o nome da ação.', 'erro'); return; }
    if (invalidas.length) { avisar(`Predecessoras inválidas: ${invalidas.join(', ')}. Use números separados por ";" (ex.: 14;15II;16+3).`, 'erro'); return; }
    const emails = f.emails.split(/[;,\s]+/).map((e) => e.trim()).filter(Boolean);
    const ruins = emails.filter((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (ruins.length) { avisar(`E-mail inválido: ${ruins.join(', ')}`, 'erro'); return; }
    if (f.temImpedimento && !f.impedimento.trim()) { avisar('Descreva o impedimento.', 'erro'); return; }
    const campos: Partial<Tarefa> = {
      nome: f.nome.trim(), responsavel: f.responsavel.trim() || null, emails, status: f.status, pct: f.status === 'em_andamento' ? Math.max(0, Math.min(99, Math.round(f.pct))) : f.status === 'concluida' ? 100 : 0,
      impedimento: f.temImpedimento && f.status !== 'concluida' ? f.impedimento.trim() : null, inicio_real: f.inicio_real || null, fim_real: f.status === 'concluida' ? f.fim_real || null : null,
      duracao: Math.max(0, Math.round(Number(f.duracao) || 0)), predecessoras: f.predecessoras.replace(/\s+/g, ''), aplica: f.aplica, observacao: f.observacao.trim() || null, pai: f.pai,
    };
    if (nova) {
      const codigo = Math.max(0, ...tarefas.map((x) => x.codigo)) + 1;
      const pai = tarefas.find((x) => x.codigo === f.pai);
      const ordem = Math.max(0, ...tarefas.map((x) => x.ordem)) + 1;
      const { error } = await supabase.from('crono_tarefas').insert({ ...campos, projeto_id: projeto.id, codigo, ordem, nivel: (pai?.nivel ?? 0) + 1, grupo: false });
      if (error) { avisar(mensagemCrono(error), 'erro'); return; }
      await aposMudar(); avisar(`Ação ${codigo} criada.`);
      return;
    }
    await salvar(t!, campos);
  }
  async function excluir() {
    if (!t) return;
    if (sucessoras.length && !(await confirmar({ titulo: 'Excluir esta ação?', texto: `${sucessoras.length} ação(ões) dependem dela (${sucessoras.slice(0, 3).map((x) => x.codigo).join(', ')}…). Prefira desmarcar "Aplica".`, confirmar: 'Excluir mesmo assim', perigo: true }))) return;
    if (!sucessoras.length && !(await confirmar({ titulo: 'Excluir esta ação?', texto: 'A ação sai do cronograma deste projeto.', confirmar: 'Excluir', perigo: true }))) return;
    const { error } = await supabase.from('crono_tarefas').delete().eq('id', t.id);
    if (error) { avisar(mensagemCrono(error), 'erro'); return; }
    await aposMudar();
  }

  return (
    <div className="fundo-dialogo" onClick={aoFechar}>
      <div className="dialogo dialogo-largo" role="dialog" aria-modal="true" aria-labelledby="acao-titulo" onClick={(e) => e.stopPropagation()}>
        <h2 id="acao-titulo">{nova ? 'Nova ação' : <><span className="cod">{t!.codigo}</span> {t!.nome}</>}</h2>
        {c && (
          <div className={`resumo-acao s-${corSituacao(c)}`}>
            <span className={`selo s-${corSituacao(c)}`}>{ROTULO_SITUACAO[c.situacao]}</span>
            <span>Previsto {br(c.inicio)} → {br(c.fim)}</span>
            {t!.fim_base && <span>Base {br(t!.fim_base)}{c.atraso ? ` (${c.atraso > 0 ? '+' : ''}${c.atraso} dias úteis)` : ''}</span>}
            {c.folga != null && <span className={c.critica ? 'negativo' : ''}>{c.critica ? 'Caminho crítico: sem folga' : `Folga de ${c.folga} dias úteis`}</span>}
            {c.aguardando.length > 0 && <span>Aguardando: {c.aguardando.map((n) => `${n} ${nomeDe.get(n) ?? ''}`).join('; ')}</span>}
            {sucessoras.length > 0 && <span>Libera: {sucessoras.slice(0, 4).map((x) => x.codigo).join(', ')}{sucessoras.length > 4 ? '…' : ''}</span>}
          </div>
        )}
        <div className="situacao-botoes" role="radiogroup" aria-label="Situação">
          {(['nao_iniciada', 'em_andamento', 'concluida'] as Status[]).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={f.status === s} className={`${f.status === s ? 'ativo' : ''} st-${s}`} onClick={() => setF({ ...f, status: s, pct: s === 'concluida' ? 100 : s === 'nao_iniciada' ? 0 : Math.min(f.pct || 10, 99) })}>
              {s === 'concluida' && <Check size={15} />} {ROTULO_STATUS[s]}
            </button>
          ))}
        </div>
        <div className="grade-campos">
          <label className="largo">Nome<input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></label>
          <label>Responsável<input list="responsaveis-crono" value={f.responsavel} onChange={(e) => setF({ ...f, responsavel: e.target.value })} placeholder="Nome da pessoa ou empresa" />
            <datalist id="responsaveis-crono">{responsaveis.map((r) => <option key={r} value={r} />)}</datalist></label>
          <label>E-mails para avisar<input value={f.emails} onChange={(e) => setF({ ...f, emails: e.target.value })} placeholder="nome@empresa.com, outro@empresa.com" /></label>
          {f.status === 'em_andamento' && <label>Andamento: {f.pct}%<input type="range" min={0} max={99} step={5} value={f.pct} onChange={(e) => setF({ ...f, pct: Number(e.target.value) })} /></label>}
          {f.status !== 'nao_iniciada' && <label>Início real<input type="date" value={f.inicio_real} onChange={(e) => setF({ ...f, inicio_real: e.target.value })} /></label>}
          {f.status === 'concluida' && <label>Término real<input type="date" value={f.fim_real} onChange={(e) => setF({ ...f, fim_real: e.target.value })} /></label>}
          <label>Duração (dias úteis)<input type="number" min={0} value={f.duracao} onChange={(e) => setF({ ...f, duracao: e.target.value })} /></label>
          <label>Predecessoras<input value={f.predecessoras} onChange={(e) => setF({ ...f, predecessoras: e.target.value })} placeholder="ex.: 14;15II;16+3" />
            {invalidas.length > 0 && <small className="texto-erro">Inválida: {invalidas.join(', ')}</small>}</label>
          {nova && <label>Dentro de<select value={f.pai ?? ''} onChange={(e) => setF({ ...f, pai: e.target.value ? Number(e.target.value) : null })}>{grupos.map((g) => <option key={g.codigo} value={g.codigo}>{'— '.repeat(g.nivel)}{g.nome}</option>)}</select></label>}
          <label className="marcador"><input type="checkbox" checked={f.aplica} onChange={(e) => setF({ ...f, aplica: e.target.checked })} /> Esta ação se aplica a este projeto</label>
          {f.status !== 'concluida' && <label className="marcador"><input type="checkbox" checked={f.temImpedimento} onChange={(e) => setF({ ...f, temImpedimento: e.target.checked })} /> Há um impedimento</label>}
          {f.temImpedimento && f.status !== 'concluida' && <label className="largo">Qual é o impedimento<input value={f.impedimento} onChange={(e) => setF({ ...f, impedimento: e.target.value })} placeholder="Ex.: aguardando despacho da prefeitura" /></label>}
          <label className="largo">Observação<textarea rows={2} value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} /></label>
        </div>
        <p className="sub">Predecessoras: número da ação; "II" = começa junto (início→início); "TT" = termina junto; "+3" = 3 dias úteis depois. Os e-mails recebem aviso quando a ação é concluída, quando fica liberada para começar e quando está para vencer.</p>
        <div className="dialogo-acoes">
          {!nova && <button className="botao" onClick={excluir}>Excluir</button>}
          <span className="espaco" />
          <button className="botao" onClick={aoFechar}>Cancelar</button>
          <button className="botao principal" onClick={gravar}>Salvar</button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
async function exportar(projeto: Projeto, tarefas: Tarefa[], calc: Calc) {
  const { default: escrever } = await import('write-excel-file/browser');
  const cab = ['Id', 'Ação', 'Aplica', 'Responsável', 'Situação', '%', 'Duração (dias úteis)', 'Predecessoras', 'Início previsto', 'Término previsto', 'Folga', 'Caminho crítico', 'Início base', 'Término base', 'Atraso (dias úteis)', 'Início real', 'Término real', 'Impedimento', 'E-mails']
    .map((v) => ({ value: v, fontWeight: 'bold' as const, backgroundColor: '#EEEAE0' }));
  const d = (s: string | null | undefined) => (s ? { value: new Date(`${s}T12:00:00`), format: 'dd/mm/yyyy' } : null);
  const linhas = linhasHierarquia(tarefas, new Set(), () => true, true).map((t) => {
    const c = calc.tarefas.get(t.codigo)!;
    return [t.codigo, `${'   '.repeat(t.nivel)}${t.nome}`, t.grupo ? '' : t.aplica ? 'Sim' : 'Não', t.responsavel ?? '', t.grupo ? '' : ROTULO_SITUACAO[c.situacao], c.pct / 100,
      t.grupo ? null : t.duracao, t.predecessoras, d(c.inicio), d(c.fim), c.folga, c.critica ? 'Sim' : '', d(t.inicio_base), d(t.fim_base), c.atraso, d(t.inicio_real), d(t.fim_real), t.impedimento ?? '', (t.emails ?? []).join(', ')]
      .map((v, i) => (v == null ? null : typeof v === 'object' ? v : i === 5 ? { value: v, format: '0%' } : { value: v, ...(t.grupo ? { fontWeight: 'bold' as const } : {}) }));
  });
  await escrever([cab, ...linhas] as never, { columns: [{ width: 6 }, { width: 60 }, { width: 8 }, { width: 22 }, { width: 22 }, { width: 7 }, { width: 10 }, { width: 14 }, ...Array(11).fill({ width: 14 })], stickyRowsCount: 1 } as never)
    .toFile(`cronograma-${projeto.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}.xlsx`);
}
