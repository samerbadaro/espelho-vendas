import { useCallback, useEffect, useState } from 'react';
import { Plus, ArrowLeft, Pencil, Archive, CalendarDays } from 'lucide-react';
import { supabase } from '../dados';
import { useDialogos } from '../ui';
import { ir } from '../util';
import { Cronograma } from './Cronograma';
import { Feriados } from './Feriados';
import { listarCronoProjetos, lerCronoProjeto, lerModelos, mensagemCrono, type CronoProjeto, type Modelo, type Tarefa } from './dados';

const br = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '—');
const hojeIso = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 10); };

/** /painel/cronograma, /painel/cronograma/<id>, /painel/cronograma/feriados */
export function Cronogramas({ caminho }: { caminho: string }) {
  if (caminho.startsWith('/painel/cronograma/feriados')) return <Feriados />;
  const id = caminho.match(/^\/painel\/cronograma\/([0-9a-f-]{36})/)?.[1];
  return id ? <PaginaCronograma key={id} id={id} /> : <ListaCronogramas />;
}

type Resumo = { pct: number; fim: string | null; atraso: number | null; impedidas: number; atrasadas: number; concluidas: number; total: number };

function ListaCronogramas() {
  const [lista, setLista] = useState<CronoProjeto[] | null>(null);
  const [resumos, setResumos] = useState<Record<string, Resumo>>({});
  const [novo, setNovo] = useState(false);
  const [arquivados, setArquivados] = useState(false);
  const carregar = useCallback(async () => {
    const ps = await listarCronoProjetos();
    setLista(ps);
    // resumo de cada cronograma pelas datas já calculadas (gravadas pela tela)
    const { data } = await supabase.from('crono_tarefas').select('projeto_id, grupo, aplica, status, impedimento, fim_prev, fim_base, duracao, pct, nivel').eq('grupo', false).eq('aplica', true);
    const r: Record<string, Resumo> = {};
    const hoje = hojeIso();
    for (const t of (data ?? []) as Pick<Tarefa, 'projeto_id' | 'status' | 'impedimento' | 'fim_prev' | 'fim_base' | 'duracao' | 'pct'>[]) {
      const x = (r[t.projeto_id] ??= { pct: 0, fim: null, atraso: null, impedidas: 0, atrasadas: 0, concluidas: 0, total: 0 });
      x.total++;
      if (t.status === 'concluida') x.concluidas++;
      if (t.impedimento && t.status !== 'concluida') x.impedidas++;
      if (t.status !== 'concluida' && ((t.fim_base && t.fim_prev && t.fim_prev > t.fim_base) || (t.fim_prev && t.fim_prev < hoje))) x.atrasadas++;
      if (t.fim_prev && (!x.fim || t.fim_prev > x.fim)) x.fim = t.fim_prev;
      (x as Resumo & { peso?: number; soma?: number }).peso = ((x as { peso?: number }).peso ?? 0) + Math.max(1, t.duracao);
      (x as Resumo & { soma?: number }).soma = ((x as { soma?: number }).soma ?? 0) + Math.max(1, t.duracao) * (t.status === 'concluida' ? 100 : t.pct);
    }
    for (const x of Object.values(r) as (Resumo & { peso?: number; soma?: number })[]) x.pct = x.peso ? Math.round((x.soma ?? 0) / x.peso) : 0;
    setResumos(r);
  }, []);
  useEffect(() => { carregar().catch(() => setLista([])); }, [carregar]);
  const visiveis = (lista ?? []).filter((p) => arquivados || !p.arquivado);
  return (
    <section className="secao crono">
      <div className="secao-topo">
        <div>
          <h2>Cronograma de incorporação</h2>
          <p className="sub">O passo a passo de cada empreendimento até o lançamento: da análise do terreno ao lançamento comercial, com predecessoras, responsáveis e caminho crítico.</p>
        </div>
        <div className="acoes-topo">
          <button className="botao" onClick={() => ir('/painel/cronograma/feriados')}><CalendarDays size={16} /> Feriados</button>
          <button className="botao principal" onClick={() => setNovo(true)}><Plus size={16} /> Novo cronograma</button>
        </div>
      </div>
      {lista == null ? <p className="sub">Carregando…</p> : visiveis.length === 0 ? (
        <div className="cartao vazio-gestao"><h3>Comece pelo primeiro cronograma</h3><p className="sub">Escolha o modelo (o padrão vem da sua planilha de lançamento) e a data de início. Depois marque o que não se aplica e defina os responsáveis.</p></div>
      ) : (
        <div className="cartoes-crono">
          {visiveis.map((p) => {
            const r = resumos[p.id];
            return (
              <button key={p.id} className="cartao cartao-crono" onClick={() => ir(`/painel/cronograma/${p.id}`)}>
                <div className="fase-topo"><strong>{p.nome}</strong>{p.arquivado && <span className="etiqueta">Arquivado</span>}</div>
                <span className="sub">{p.cidade ?? ''}{p.inicio ? ` · início ${br(p.inicio)}` : ' · sem cronograma ainda'}</span>
                <div className="barra-crono"><i style={{ width: `${r?.pct ?? 0}%` }} /></div>
                <div className="fase-rodape"><span>{r ? `${r.pct}% · ${r.concluidas}/${r.total} ações` : '—'}</span><span>Lançamento {br(r?.fim)}</span></div>
                {r && (r.impedidas > 0 || r.atrasadas > 0) && <div className="fase-alerta">{[r.atrasadas ? `${r.atrasadas} atrasadas` : '', r.impedidas ? `${r.impedidas} com impedimento` : ''].filter(Boolean).join(' · ')}</div>}
              </button>
            );
          })}
        </div>
      )}
      {lista && lista.some((p) => p.arquivado) && <button className="botao-link" onClick={() => setArquivados(!arquivados)}>{arquivados ? 'Esconder arquivados' : 'Mostrar arquivados'}</button>}
      {novo && <DialogoCronograma aoFechar={() => setNovo(false)} aoSalvar={(id) => { setNovo(false); ir(`/painel/cronograma/${id}`); }} />}
    </section>
  );
}

function DialogoCronograma({ inicial, aoFechar, aoSalvar }: { inicial?: CronoProjeto; aoFechar: () => void; aoSalvar: (id: string) => void }) {
  const { avisar } = useDialogos();
  const [emps, setEmps] = useState<{ id: string; nome: string }[]>([]);
  const [gestao, setGestao] = useState<{ id: string; nome: string }[]>([]);
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [f, setF] = useState({ nome: inicial?.nome ?? '', cidade: inicial?.cidade ?? '', empreendimento_id: inicial?.empreendimento_id ?? '', gestao_projeto_id: inicial?.gestao_projeto_id ?? '', modelo: '', inicio: hojeIso(), observacao: inicial?.observacao ?? '' });
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    supabase.from('empreendimentos').select('id, nome').order('ordem').then(({ data }) => setEmps((data as { id: string; nome: string }[]) ?? []));
    supabase.from('gestao_projetos').select('id, nome').order('nome').then(({ data }) => setGestao((data as { id: string; nome: string }[]) ?? []));
    if (!inicial) lerModelos().then((ms) => { setModelos(ms); setF((x) => ({ ...x, modelo: ms[0]?.id ?? '' })); });
  }, [inicial]);
  async function salvar() {
    if (f.nome.trim().length < 2) { avisar('Informe o nome.', 'erro'); return; }
    setSalvando(true);
    const campos = { nome: f.nome.trim(), cidade: f.cidade.trim() || null, empreendimento_id: f.empreendimento_id || null, gestao_projeto_id: f.gestao_projeto_id || null, observacao: f.observacao.trim() || null };
    const r = inicial ? await supabase.from('crono_projetos').update(campos).eq('id', inicial.id).select('id').single() : await supabase.from('crono_projetos').insert(campos).select('id').single();
    if (r.error) { setSalvando(false); avisar(mensagemCrono(r.error), 'erro'); return; }
    const id = (r.data as { id: string }).id;
    if (!inicial && f.modelo && f.inicio) {
      const { error } = await supabase.rpc('crono_criar', { p_projeto: id, p_modelo: f.modelo, p_inicio: f.inicio });
      if (error) avisar(mensagemCrono(error), 'erro');
    }
    setSalvando(false);
    aoSalvar(id);
  }
  return (
    <div className="fundo-dialogo" onClick={aoFechar}>
      <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="crono-titulo" onClick={(e) => e.stopPropagation()}>
        <h2 id="crono-titulo">{inicial ? 'Editar cronograma' : 'Novo cronograma'}</h2>
        <div className="grade-campos">
          <label className="largo">Empreendimento / projeto<input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} autoFocus /></label>
          <label>Cidade (para os feriados locais)<input value={f.cidade} onChange={(e) => setF({ ...f, cidade: e.target.value })} placeholder="Ex.: Rio Verde" /></label>
          <label>Empreendimento no sistema (opcional)<select value={f.empreendimento_id} onChange={(e) => setF({ ...f, empreendimento_id: e.target.value })}><option value="">Nenhum</option>{emps.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>
          <label>Projeto na Gestão do empreendimento (opcional)<select value={f.gestao_projeto_id} onChange={(e) => setF({ ...f, gestao_projeto_id: e.target.value })}><option value="">Nenhum</option>{gestao.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>
          {!inicial && <label>Modelo<select value={f.modelo} onChange={(e) => setF({ ...f, modelo: e.target.value })}>{modelos.map((x) => <option key={x.id} value={x.id}>{x.nome}{x.padrao ? ' (padrão)' : ''}</option>)}</select></label>}
          {!inicial && <label>Data de início<input type="date" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value })} /></label>}
          <label className="largo">Observação<input value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} /></label>
        </div>
        <div className="dialogo-acoes"><button className="botao" onClick={aoFechar}>Cancelar</button><button className="botao principal" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : inicial ? 'Salvar' : 'Criar cronograma'}</button></div>
      </div>
    </div>
  );
}

function PaginaCronograma({ id }: { id: string }) {
  const { avisar, confirmar } = useDialogos();
  const [p, setP] = useState<CronoProjeto | null | undefined>(undefined);
  const [editar, setEditar] = useState(false);
  const carregar = useCallback(() => lerCronoProjeto(id).then(setP), [id]);
  useEffect(() => { carregar(); }, [carregar]);
  async function arquivar() {
    if (!p) return;
    if (!(await confirmar({ titulo: p.arquivado ? 'Reativar?' : 'Arquivar este cronograma?', texto: p.arquivado ? 'Ele volta para a lista.' : 'Ele sai da lista principal e para de enviar avisos. Nada é apagado.', confirmar: p.arquivado ? 'Reativar' : 'Arquivar' }))) return;
    const { error } = await supabase.from('crono_projetos').update({ arquivado: !p.arquivado }).eq('id', id);
    if (error) avisar(mensagemCrono(error), 'erro'); else carregar();
  }
  if (p === undefined) return <section className="secao"><p className="sub">Carregando…</p></section>;
  if (p === null) return <section className="secao"><p>Cronograma não encontrado.</p></section>;
  return (
    <section className="secao secao-larga">
      <a className="voltar" href="/painel/cronograma" onClick={(e) => { e.preventDefault(); ir('/painel/cronograma'); }}><ArrowLeft size={16} /> Cronogramas</a>
      <div className="secao-topo">
        <div><h2>{p.nome}</h2><p className="sub">{p.cidade ? `${p.cidade} · ` : ''}{p.inicio ? `início ${br(p.inicio)}` : 'sem cronograma ainda'}{p.base_em ? ` · linha de base de ${new Date(p.base_em).toLocaleDateString('pt-BR')}` : ''}</p></div>
        <div className="acoes-topo">
          {p.gestao_projeto_id && <button className="botao" onClick={() => ir(`/painel/gestao/${p.gestao_projeto_id}`)}>Gestão do empreendimento</button>}
          <button className="botao" onClick={() => setEditar(true)}><Pencil size={16} /> Editar</button>
          <button className="botao" onClick={arquivar}><Archive size={16} /> {p.arquivado ? 'Reativar' : 'Arquivar'}</button>
        </div>
      </div>
      <Cronograma projeto={{ id: p.id, nome: p.nome, cidade: p.cidade, crono_inicio: p.inicio, crono_base_em: p.base_em }} aoMudarProjeto={carregar} />
      {editar && <DialogoCronograma inicial={p} aoFechar={() => setEditar(false)} aoSalvar={() => { setEditar(false); carregar(); }} />}
    </section>
  );
}
