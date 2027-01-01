import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Eye, FileDown, Plus, RefreshCw, Send, Share2, X } from 'lucide-react';
import { supabase } from '../dados';
import { fmtVgv, ir, resumirLista, type Perfil } from '../util';
import { useDialogos } from '../ui';
import { EditorProposta, type EstadoEditor } from './Proposta';
import { EditorLote } from './EditorLote';
import { nomeLote } from '../Loteamento';
import {
  alcadaPrevista, carregarContexto, nomesDasPastas, doBanco, paraBanco, resumoDe, rotuloProposta, traduzirErro, ROTULO_ALCADA, STATUS_PROPOSTA,
  type Contexto, type PropostaSalva, type StatusProposta,
} from './dadosProposta';
import { gerarCarta, gerarCartaWord, type DadosCarta, type DadosPasta } from './carta';
import {
  aplicarModelo, calcular, distribuir, fmtData, fmtMes, fmtNum, fmtPct, fmtReal, hojeISO, mesmasSeries, pesosPorPreco, precoUnidade, rotuloPeriodicidade, somarSeries, unidadeConjunta,
  type ConfigEmpreendimento, type Resultado, type Serie, type Unidade,
} from './motor';

const CLASSE: Record<StatusProposta, string> = {
  rascunho: 'spr-rascunho', enviada: 'spr-enviada', devolvida: 'spr-devolvida', aprovada: 'spr-aprovada', recusada: 'spr-recusada', cancelada: 'spr-cancelada',
};
const Selo = ({ s }: { s: StatusProposta }) => <span className={`selo ${CLASSE[s]}`}>{rotuloProposta(s)}</span>;

const ROTULO_PASTA: Record<string, string> = { incompleta: 'incompleta', pronta: 'pronta para envio', aguardando_analise: 'aguardando análise', em_analise: 'em análise', pendente_correcao: 'com pendência de correção', aprovada: 'aprovada', devolucao_pix: 'em devolução de Pix', cancelada: 'cancelada' };
interface PastaResumo { id: string; codigo: string; codigo_aprovacao?: string | null; comprador_nome: string; status: string; imobiliaria_id: string; tipo_pessoa?: string | null; empresa_razao_social?: string | null }
/** A pasta tem o número da criação (P-006) e, depois de aprovada, o da aprovação (PA-004): mostra os dois. */
const codigoPasta = (p: { codigo: string; codigo_aprovacao?: string | null }) => (p.codigo_aprovacao ? `${p.codigo_aprovacao} (${p.codigo})` : p.codigo);
/** PV como variação sobre a tabela: 99,51 → “-0,49%”, 102 → “+2,00%”. */
const variacaoPv = (pv: number) => {
  const v = Math.round((pv - 100) * 100) / 100;
  return `${v > 0 ? '+' : ''}${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
};
/** Ao vincular: nome do comprador, depois a pasta aprovada (PA) e o número da pasta */
const nomeDaPasta = (p: { comprador_nome: string; tipo_pessoa?: string | null; empresa_razao_social?: string | null }) => (p.tipo_pessoa === 'pj' && p.empresa_razao_social ? p.empresa_razao_social : p.comprador_nome);
const rotuloPastaVinculo = (p: { codigo: string; codigo_aprovacao?: string | null; comprador_nome: string; tipo_pessoa?: string | null; empresa_razao_social?: string | null }) => [nomeDaPasta(p), p.codigo_aprovacao, p.codigo].filter(Boolean).join(' · ');

// =====================================================================
// Lista de propostas
// =====================================================================
/** Só unidade Disponível ou Reservada entra em simulação ou proposta nova (o banco confere de novo). */
const simulavel = (s: string) => s === 'disponivel' || s === 'reservada';

export function ListaPropostas({ perfil }: { perfil: Perfil }) {
  const equipe = perfil.papel === 'admin' || perfil.papel === 'vendas';
  const [lista, setLista] = useState<(PropostaSalva & { unidades: { numero: string } | null; pastas: { comprador_nome: string; status?: string; tipo_pessoa?: string | null; empresa_razao_social?: string | null; criado_por_id?: string | null; imobiliarias?: { nome: string } | null } | null; imobiliarias: { nome: string } | null })[] | null>(null);
  const [filtro, setFiltro] = useState<StatusProposta | ''>('');
  const [busca, setBusca] = useState('');
  /** ordenação da lista: clique no título da coluna (de novo inverte) */
  type Coluna = 'codigo' | 'unidade' | 'comprador' | 'imobiliaria' | 'corretor' | 'valor' | 'pv' | 'status' | 'atualizada';
  const [ordem, setOrdem] = useState<{ col: Coluna; asc: boolean }>({ col: 'atualizada', asc: false });
  const [verParametros, setVerParametros] = useState(false);
  const [erro, setErro] = useState('');
  const [soSimula, setSoSimula] = useState(false);
  const [nomes2, setNomes2] = useState<Record<string, string>>({});
  useEffect(() => {
    if (equipe) return;
    supabase.from('comercial').select('corretor_envia_proposta').maybeSingle().then(({ data }) => setSoSimula((data as { corretor_envia_proposta?: boolean } | null)?.corretor_envia_proposta === false));
  }, [equipe]);

  useEffect(() => {
    let q = supabase.from('propostas')
      .select('id, codigo, status, alcada, analisada_por, data_proposta, resumo, criado_por, criado_por_nome, atualizada_em, grupo_id, contraproposta, nome, pasta2_id, unidades(numero), pastas(comprador_nome, status, tipo_pessoa, empresa_razao_social, criado_por_id, imobiliarias(nome)), imobiliarias(nome)')
      .order('atualizada_em', { ascending: false }).limit(300);
    if (filtro) q = q.eq('status', filtro);
    q.then(({ data, error }) => {
      if (error) { setErro(traduzirErro(error.message, error.hint)); return; }
      setLista((data ?? []) as never);
      nomesDasPastas(((data ?? []) as { pasta2_id?: string | null }[]).map((x) => x.pasta2_id)).then(setNomes2);
    });
  }, [filtro]);

  // resumo por status no topo: quantidade de unidades em cada status
  const [contagem, setContagem] = useState<Record<string, number> | null>(null);
  /** VGV de cada status: soma do valor das propostas (uma por unidade) */
  const [vgvStatus, setVgvStatus] = useState<Record<string, number>>({});
  useEffect(() => {
    supabase.from('propostas').select('status, grupo_id, resumo, pastas(status)').limit(5000).then(({ data }) => {
      // conta unidades: a proposta conjunta com 3 unidades conta 3 (igual à lista de Contratos)
      const c: Record<string, number> = { '': 0 };
      const v: Record<string, number> = { '': 0 };
      for (const x of (data ?? []) as unknown as { status: string; grupo_id: string | null; resumo: { total?: number } | null; pastas: { status?: string } | null }[]) {
        const valor = Number(x.resumo?.total) || 0;
        c[x.status] = (c[x.status] ?? 0) + 1;
        v[x.status] = (v[x.status] ?? 0) + valor;
        if (!(x.status === 'cancelada' || x.pastas?.status === 'cancelada' || x.pastas?.status === 'devolucao_pix')) { c[''] += 1; v[''] += valor; }
      }
      setContagem(c); setVgvStatus(v);
    });
  }, []);

  // busca sem acento e sem diferenciar maiúsculas, em unidade, cliente, imobiliária, corretor e código
  const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const termo = sem(busca.trim());
  // “Todas” deixa de fora as propostas canceladas e as de pastas canceladas ou em devolução de Pix (filtre pelo status para vê-las)
  const inativa = (p: { status: string; pastas?: { status?: string } | null }) => p.status === 'cancelada' || p.pastas?.status === 'cancelada' || p.pastas?.status === 'devolucao_pix';
  const filtradas = (lista ?? []).filter((p) => (filtro || !inativa(p)) && (!termo || sem([p.nome, p.codigo, p.unidades?.numero, p.pastas?.comprador_nome, nomes2[p.pasta2_id ?? ''], p.imobiliarias?.nome, p.criado_por, p.criado_por_nome].filter(Boolean).join(' ')).includes(termo)));
  /** Relatório para o Excel: uma linha por unidade, com o corretor da pasta (nome, não e-mail). */
  const exportar = async () => {
    const ids = [...new Set(filtradas.map((p) => p.pastas?.criado_por_id).filter(Boolean))] as string[];
    const nomes = new Map<string, string>();
    if (ids.length) {
      const { data } = await supabase.from('perfis').select('user_id, nome').in('user_id', ids);
      for (const x of (data ?? []) as { user_id: string; nome: string | null }[]) if (x.nome) nomes.set(x.user_id, x.nome);
    }
    const n = (v: number | null | undefined) => (v == null ? '' : v.toFixed(2).replace('.', ','));
    const t = (v: string | null | undefined) => { const s = v ?? ''; return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const cab = ['Código', 'Status', 'Unidade', 'Imobiliária', 'Cliente', 'Corretor', 'Valor de tabela', 'Valor nominal', 'Variação do PV (R$)', 'Variação do PV (%)'];
    const linhas = [...filtradas].sort((a, b) => (a.unidades?.numero ?? '').localeCompare(b.unidades?.numero ?? '', 'pt-BR', { numeric: true })).map((p) => {
      const pa = p.pastas;
      const cliente = pa ? (pa.tipo_pessoa === 'pj' && pa.empresa_razao_social ? pa.empresa_razao_social : pa.comprador_nome) : (p.nome ?? '');
      const corretor = (pa?.criado_por_id && nomes.get(pa.criado_por_id)) || p.criado_por_nome || '';
      const pv = p.resumo.pv_pct;
      return [p.codigo, rotuloProposta(p.status), p.unidades?.numero ?? '', pa?.imobiliarias?.nome ?? p.imobiliarias?.nome ?? '', cliente, corretor,
        n(p.resumo.preco_tabela), n(p.resumo.total), n(p.resumo.diferenca_vpl), pv == null ? '' : n(Math.round((pv - 100) * 100) / 100)].map(t).join(';');
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + [cab.join(';'), ...linhas].join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `propostas_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  // proposta conjunta: uma linha só para as propostas do mesmo grupo (e mesma situação)
  const visiveis = useMemo(() => {
    const linhas: { p: (typeof filtradas)[number]; codigos: string[]; numeros: string[]; total: number | null; pv: number | null }[] = [];
    const porGrupo = new Map<string, (typeof linhas)[number]>();
    const membros = new Map<string, (typeof filtradas)>();
    for (const p of filtradas) {
      if (!p.grupo_id) { linhas.push({ p, codigos: [p.codigo], numeros: [p.unidades?.numero ?? ''], total: p.resumo.total ?? null, pv: p.resumo.pv_pct ?? null }); continue; }
      const k = `${p.grupo_id}|${p.status}`;
      if (!porGrupo.has(k)) { const l = { p, codigos: [], numeros: [], total: 0, pv: null }; porGrupo.set(k, l); linhas.push(l); membros.set(k, []); }
      membros.get(k)!.push(p);
    }
    for (const [k, l] of porGrupo) {
      const ms = membros.get(k)!.sort((a, b) => a.codigo.localeCompare(b.codigo));
      l.p = ms[0];
      l.codigos = ms.map((m) => m.codigo);
      l.numeros = ms.map((m) => m.unidades?.numero ?? '');
      l.total = ms.reduce((t, m) => t + (m.resumo.total ?? 0), 0);
      const vt = ms.reduce((t, m) => t + (m.resumo.vpl_tabela ?? 0), 0), vp = ms.reduce((t, m) => t + (m.resumo.vpl_proposta ?? 0), 0);
      l.pv = vt > 0 ? Math.round((vp / vt) * 10000) / 100 : ms[0].resumo.pv_pct_grupo ?? ms[0].resumo.pv_pct ?? null;
    }
    const texto = (l: (typeof linhas)[number]): Record<string, string> => ({
      codigo: l.codigos[0] ?? '', unidade: l.numeros[0] ?? '', comprador: `${l.p.pastas?.comprador_nome ?? ''}${nomes2[l.p.pasta2_id ?? ''] ? ` e ${nomes2[l.p.pasta2_id ?? '']}` : ''}`,
      imobiliaria: l.p.imobiliarias?.nome ?? 'Direto', corretor: l.p.criado_por_nome || l.p.criado_por || '',
      status: rotuloProposta(l.p.status), atualizada: l.p.atualizada_em,
    });
    const num = (l: (typeof linhas)[number]) => (ordem.col === 'valor' ? l.total : l.pv) ?? -Infinity;
    const sinal = ordem.asc ? 1 : -1;
    return [...linhas].sort((a, b) => {
      if (ordem.col === 'valor' || ordem.col === 'pv') return (num(a) - num(b)) * sinal;
      const ta = texto(a)[ordem.col], tb = texto(b)[ordem.col];
      // sem comprador / sem valor sempre no fim
      if (!ta && tb) return 1;
      if (ta && !tb) return -1;
      return ta.localeCompare(tb, 'pt-BR', { numeric: true, sensitivity: 'base' }) * sinal;
    });
  }, [filtradas, ordem]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="secao">
      <div className="secao-topo">
        <div>
          <h2>Propostas</h2>
          <p className="sub">{equipe ? 'Analise as propostas enviadas pelas imobiliárias e dê sequência aos rascunhos de simulação.' : soSimula ? 'Simule o fluxo nas unidades disponíveis e salve o rascunho; a equipe de vendas dá sequência.' : 'Monte a proposta, confira o PV e envie para análise.'}</p>
        </div>
        <div className="botoes">
          {perfil.papel === 'admin' && <button className="botao" onClick={() => setVerParametros((v) => !v)}>Parâmetros da proposta</button>}
          <button className="botao principal" onClick={() => ir('/painel/propostas/nova')}><Plus size={16} /> Nova proposta</button>
        </div>
      </div>
      {verParametros && perfil.papel === 'admin' && <ParametrosProposta aoFechar={() => setVerParametros(false)} />}
      <div className="resumo-status" role="tablist" aria-label="Filtrar por status">
        {[{ valor: '' as StatusProposta | '', rotulo: 'Todas' }, ...STATUS_PROPOSTA].map((st) => (
          <button key={st.valor || 'todas'} type="button" role="tab" aria-selected={filtro === st.valor}
            className={`resumo-status-item rs-${st.valor || 'todas'}${filtro === st.valor ? ' ativo' : ''}`}
            onClick={() => setFiltro(filtro === st.valor ? '' : st.valor)}
            title={st.valor ? `Unidades com proposta "${st.rotulo}" (a proposta conjunta conta uma por unidade). Clique para filtrar.` : 'Todas as unidades com proposta, menos as canceladas'}>
            <strong>{contagem ? contagem[st.valor] ?? 0 : '…'}</strong>
            <span>{st.rotulo}</span>
            <small>{(contagem?.[st.valor] ?? 0) === 1 ? 'unidade' : 'unidades'}</small>
            {contagem && <em className="rs-vgv" title={fmtReal(vgvStatus[st.valor] ?? 0)}>VGV {fmtVgv(vgvStatus[st.valor] ?? 0)}</em>}
          </button>
        ))}
      </div>
      <div className="filtros">
        {equipe && <button type="button" className="botao" disabled={!filtradas.length} onClick={exportar} title="Baixa as propostas da lista (com a busca e o filtro atuais) para o Excel"><FileDown size={16} /> Exportar (Excel)</button>}
        <input type="search" placeholder="Buscar por nome da proposta, unidade, cliente, imobiliária, corretor ou código" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar propostas" />
      </div>
      {erro && <p className="erro">{erro}</p>}
      {lista == null ? <p className="vazio">Carregando…</p> : visiveis.length === 0 ? (
        <div className="cartao vazio-grande"><p>{busca.trim() ? `Nenhuma proposta encontrada para “${busca.trim()}”${filtro ? ` com status "${rotuloProposta(filtro)}"` : ''}.` : `Nenhuma proposta ${filtro ? `com status "${rotuloProposta(filtro)}"` : 'ainda'}.`}</p></div>
      ) : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead><tr>
              {([['codigo', 'Código'], ['unidade', 'Unidade'], ['comprador', 'Comprador'], ...(equipe ? [['imobiliaria', 'Imobiliária']] : []), ['corretor', 'Corretor'],
                ['valor', 'Valor', 'dir'], ['pv', 'PV (variação)', 'dir'], ['status', 'Status'], ['atualizada', 'Atualizada']] as [Coluna, string, string?][]).map(([col, rotulo, cls]) => (
                <th key={col} className={`ordenavel ${cls ?? ''}`} aria-sort={ordem.col === col ? (ordem.asc ? 'ascending' : 'descending') : 'none'}
                  title={col === 'pv' ? 'Variação do PV da proposta sobre o VPL da tabela: 99,51% aparece como -0,49%; 102% como +2,00%. Clique para ordenar.' : 'Clique para ordenar'}>
                  <button type="button" onClick={() => setOrdem(ordem.col === col ? { col, asc: !ordem.asc } : { col, asc: col !== 'valor' && col !== 'pv' && col !== 'atualizada' })}>
                    {rotulo}<span className="seta" aria-hidden="true">{ordem.col === col ? (ordem.asc ? '▲' : '▼') : '↕'}</span>
                  </button>
                </th>
              ))}
            </tr></thead>
            <tbody>
              {visiveis.map(({ p, codigos, numeros, total, pv }) => (
                <tr key={`${p.id}-${codigos.length}`} tabIndex={0} onClick={() => ir(`/painel/propostas/${p.id}`)} onKeyDown={(e) => e.key === 'Enter' && ir(`/painel/propostas/${p.id}`)}>
                  <td title={codigos.length > 3 ? codigos.join(', ') : undefined}><span className="mono nowrap">{resumirLista(codigos)}</span>{codigos.length > 1 && <><br /><small className="dica nowrap">conjunta · {codigos.length} unidades</small></>}{p.nome && <><br /><small className="prop-nome-lista">{p.nome}</small></>}</td>
                  <td className="mono nowrap" title={numeros.length > 3 ? numeros.join(', ') : undefined}>{resumirLista(numeros)}</td>
                  <td>{p.pastas?.comprador_nome ? <>{p.pastas.comprador_nome}{nomes2[p.pasta2_id ?? ''] && <> e {nomes2[p.pasta2_id ?? '']}</>}</> : <span className="dica">sem pasta</span>}</td>
                  {equipe && <td>{p.imobiliarias?.nome ?? 'Direto'}</td>}
                  <td>{p.criado_por}</td>
                  <td className="dir mono">{total != null ? fmtReal(total) : '—'}</td>
                  <td className={`dir mono ${(pv ?? 100) < 100 ? 'texto-ruim' : ''}`}>{pv != null ? variacaoPv(pv) : '—'}</td>
                  <td><Selo s={p.status} />{p.status === 'devolvida' && p.contraproposta && <small className="dica nowrap"> com contraproposta</small>}{p.status === 'enviada' && p.alcada && <small className="dica nowrap"> {ROTULO_ALCADA[p.alcada]}</small>}
                    {p.status === 'aprovada' && p.analisada_por?.startsWith('Aprovação automática') && <small className="dica nowrap"> automática</small>}</td>
                  <td className="nowrap">{fmtData(p.atualizada_em.slice(0, 10))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// =====================================================================
// Nova proposta / proposta salva
// Proposta conjunta: várias unidades numa simulação só; ao salvar, cada unidade
// vira uma proposta, com as parcelas divididas pelo preço de tabela de cada uma.
// =====================================================================
export function PaginaProposta({ id, perfil }: { id: string | 'nova'; perfil: Perfil }) {
  const { avisar, confirmar } = useDialogos();
  const equipe = perfil.papel === 'admin' || perfil.papel === 'vendas';
  const hoje = hojeISO();
  const [ctx, setCtx] = useState<Contexto | null>(null);
  const [proposta, setProposta] = useState<PropostaSalva | null>(null);
  /** Propostas do grupo (sem as canceladas), quando a proposta é conjunta. */
  const [membros, setMembros] = useState<PropostaSalva[]>([]);
  /** null = visão conjunta; id = uma proposta do grupo, sozinha */
  const [vista, setVista] = useState<string | null>(null);
  const [pastas, setPastas] = useState<PastaResumo[]>([]);
  const [historico, setHistorico] = useState<{ acao: string; usuario_email: string | null; criado_em: string; detalhes: { motivo?: string } | null }[]>([]);
  const [erro, setErro] = useState('');
  const [unidadeIds, setUnidadeIds] = useState<string[]>([]);
  const [pastaId, setPastaId] = useState('');
  /** 2º proponente (079): outra pasta PF da mesma imobiliária; contrato com 50% para cada */
  const [pasta2Id, setPasta2Id] = useState('');
  const [obs, setObs] = useState('');
  const [nomeProposta, setNomeProposta] = useState('');
  const [estado, setEstado] = useState<EstadoEditor | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [analise, setAnalise] = useState<null | 'devolvida' | 'recusada' | 'cancelada' | 'cancelar-unidade'>(null);
  const [motivo, setMotivo] = useState('');
  const [chaveEditor, setChaveEditor] = useState(0);
  /** fluxo que o usuário pediu para manter ao mudar as unidades */
  const [fluxoMantido, setFluxoMantido] = useState<EstadoEditor | null>(null);
  /** reserva (negociação ativa) e propostas em andamento de cada unidade escolhida */
  const [situacao, setSituacao] = useState<Record<string, { reserva: { pasta_id: string | null; codigo: string; cliente: string } | null; outras: { codigo: string; status: string; pasta: string; data: string | null }[] }>>({});
  /** a equipe está montando uma contraproposta na grade */
  const [modoContra, setModoContra] = useState(false);
  /** mostrar a proposta original do corretor (em vez da contraproposta) */
  const [verOriginal, setVerOriginal] = useState(false);
  // normal: tabela da proposta (nova: a vigente) · consulta: próxima tabela, só para ver · atualizar: trazer a proposta para a vigente
  const [modo, setModo] = useState<'normal' | 'consulta' | 'atualizar'>('normal');
  /** equipe: imobiliária/corretor escolhidos antes da primeira gravação (072) */
  const [atribuirPara, setAtribuirPara] = useState<Atribuicao | null>(null);
  /** administrador: desfazer a aprovação para alterar o fluxo (072) */
  const [reabrindo, setReabrindo] = useState(false);
  /** unidades reservadas para pastas que o corretor/imobiliária enxerga (070): também podem ser simuladas */
  const [minhasReservas, setMinhasReservas] = useState<Set<string>>(new Set());

  const carregar = useCallback(async () => {
    let p: PropostaSalva | null = null;
    if (id !== 'nova') {
      const { data, error } = await supabase.from('propostas').select('*').eq('id', id).maybeSingle();
      if (error || !data) { setErro(error ? traduzirErro(error.message) : 'Proposta não encontrada.'); return; }
      p = data as PropostaSalva;
    }
    const c = await carregarContexto(
      modo === 'consulta' ? { proxima: true } : modo === 'atualizar' || !p ? {} : { tabelaId: p.tabela_id, data: p.data_proposta },
    );
    if ('erro' in c) { setErro(c.erro); return; }
    setErro('');
    setCtx(c);
    if (!(perfil.papel === 'admin' || perfil.papel === 'vendas')) {
      const { data: mr, error: emr } = await supabase.rpc('minhas_unidades_reservadas');
      if (!emr) setMinhasReservas(new Set(((mr ?? []) as unknown[]).map((x) => (typeof x === 'string' ? x : (x as Record<string, string>).minhas_unidades_reservadas))));
    }
    const { data: ps } = await supabase.from('pastas').select('id, codigo, codigo_aprovacao, comprador_nome, status, imobiliaria_id, tipo_pessoa, empresa_razao_social').order('criada_em', { ascending: false });
    setPastas((ps ?? []) as PastaResumo[]);
    if (!p) {
      const q = new URLSearchParams(window.location.search);
      const un = q.get('unidade');
      // trocar entre a tabela vigente e a consulta da próxima mantém as unidades escolhidas
      setUnidadeIds((atual) => {
        const validas = atual.filter((x) => c.unidades.some((u) => u.id === x));
        if (validas.length) return validas;
        const pedida = c.unidades.find((u) => u.numero === un || u.id === un);
        if (pedida && !simulavel(pedida.status)) avisar(`A unidade ${pedida.numero} está ${pedida.status === 'bloqueada' ? 'bloqueada' : pedida.status === 'reserva_tecnica' ? 'em reserva técnica' : 'em negociação'}: só unidades disponíveis ou reservadas entram em proposta.`, 'erro');
        const inicial = (pedida && simulavel(pedida.status) ? pedida : null) ?? c.unidades.find((u) => u.status === 'disponivel') ?? c.unidades.find((u) => simulavel(u.status));
        return inicial ? [inicial.id] : [];
      });
      setPastaId((atual) => atual || (!(perfil.papel === 'admin' || perfil.papel === 'vendas') && c.comercial.corretor_envia_proposta === false ? '' : q.get('pasta') ?? ''));
      setChaveEditor((k) => k + 1);
      return;
    }
    let grupo: PropostaSalva[] = [];
    if (p.grupo_id) {
      const { data: gs } = await supabase.from('propostas').select('*').eq('grupo_id', p.grupo_id).neq('status', 'cancelada').order('codigo');
      grupo = (gs ?? []) as PropostaSalva[];
    }
    setProposta(p); setMembros(grupo); setPastaId(p.pasta_id ?? ''); setPasta2Id(p.pasta2_id ?? ''); setObs(p.observacoes ?? ''); setNomeProposta(p.nome ?? ''); setModoContra(false); setVerOriginal(false); setFluxoMantido(null);
    const conjunta = grupo.length > 0 && p.status !== 'cancelada';
    setUnidadeIds(conjunta ? grupo.map((m) => m.unidade_id) : [p.unidade_id]);
    // a proposta cancelada de um grupo abre sozinha; o resto abre na visão conjunta (que também serve para uma unidade só)
    setVista(p.grupo_id && !conjunta ? p.id : null);
    setChaveEditor((k) => k + 1);
    const { data: h } = await supabase.from('historico_propostas').select('acao, usuario_email, criado_em, detalhes').eq('proposta_id', id).order('criado_em', { ascending: false });
    setHistorico((h ?? []) as never);
  }, [id, modo]);
  useEffect(() => { carregar(); }, [carregar]);

  const grupoId = proposta?.grupo_id ?? null;

  // reserva no espelho e outras propostas (em análise ou aprovadas) das unidades escolhidas
  const chaveUnidades = unidadeIds.join(',');
  useEffect(() => {
    if (!unidadeIds.length) return;
    let vivo = true;
    (async () => {
      const [{ data: ns }, { data: ps }] = await Promise.all([
        supabase.from('negociacoes').select('unidade_id, pasta_id, cliente, pastas(codigo, codigo_aprovacao, comprador_nome)').in('unidade_id', unidadeIds).eq('ativa', true),
        supabase.from('propostas').select('id, codigo, status, unidade_id, grupo_id, enviada_em, analisada_em, pastas(codigo, codigo_aprovacao, comprador_nome)').in('unidade_id', unidadeIds).in('status', ['enviada', 'aprovada', 'devolvida']),
      ]);
      if (!vivo) return;
      type P = { codigo: string; codigo_aprovacao: string | null; comprador_nome: string | null } | null;
      const r: typeof situacao = {};
      for (const id of unidadeIds) r[id] = { reserva: null, outras: [] };
      for (const n of (ns ?? []) as unknown as { unidade_id: string; pasta_id: string | null; cliente: string | null; pastas: P }[]) {
        r[n.unidade_id] = { ...r[n.unidade_id], reserva: { pasta_id: n.pasta_id, codigo: n.pastas ? codigoPasta(n.pastas) : 'sem pasta', cliente: n.pastas?.comprador_nome ?? n.cliente ?? '' } };
      }
      for (const x of (ps ?? []) as unknown as { id: string; codigo: string; status: string; unidade_id: string; grupo_id: string | null; enviada_em: string | null; analisada_em: string | null; pastas: P }[]) {
        if (x.id === proposta?.id || (grupoId && x.grupo_id === grupoId)) continue;
        r[x.unidade_id].outras.push({ codigo: x.codigo, status: x.status, pasta: x.pastas ? `${codigoPasta(x.pastas)}${x.pastas.comprador_nome ? ` (${x.pastas.comprador_nome})` : ''}` : 'sem pasta', data: x.status === 'aprovada' ? x.analisada_em : x.enviada_em });
      }
      setSituacao(r);
    })();
    return () => { vivo = false; };
  }, [chaveUnidades, proposta?.id, grupoId]); // eslint-disable-line react-hooks/exhaustive-deps
  const conjunta = vista === null; // simulação/visão de todas as unidades juntas
  const propostaVista = vista ? (membros.find((m) => m.id === vista) ?? proposta) : proposta;
  const unidadesSel = useMemo(() => (ctx ? unidadeIds.map((x) => ctx.unidades.find((u) => u.id === x)).filter((u): u is NonNullable<typeof u> => !!u) : []), [ctx, unidadeIds]);
  const unidadeVista = useMemo(() => (ctx && propostaVista && vista ? ctx.unidades.find((u) => u.id === propostaVista.unidade_id) : undefined), [ctx, propostaVista, vista]);

  // o que o editor mostra: uma unidade, ou a unidade conjunta (soma das escolhidas)
  const alvo = useMemo(() => {
    if (!ctx) return null;
    if (!conjunta && unidadeVista) return { cfg: ctx.cfg, unidade: unidadeVista };
    if (unidadesSel.length > 1) return unidadeConjunta(ctx.cfg, unidadesSel);
    return unidadesSel[0] ? { cfg: ctx.cfg, unidade: unidadesSel[0] } : null;
  }, [ctx, conjunta, unidadeVista, unidadesSel]);

  const statusAtual = propostaVista?.status;
  /** corretor e imobiliária só simulam e salvam rascunho (067) */
  const soSimula = !equipe && ctx?.comercial.corretor_envia_proposta === false;
  const editavel = modoContra || (!verOriginal && (!proposta || ((statusAtual === 'rascunho' || statusAtual === 'devolvida') && (!grupoId || conjunta))));
  // contraproposta: as propostas da visão (todas do grupo, na visão conjunta)
  const daVisao = proposta ? (conjunta ? (membros.length ? membros : [proposta]) : propostaVista ? [propostaVista] : []) : [];
  const temContra = daVisao.length > 0 && daVisao.every((m) => m.contraproposta && m.proposta_original);
  const contra = temContra ? daVisao[0].contraproposta! : null;
  const seriesOriginal = useMemo(() => (temContra ? (daVisao.length > 1 ? somarSeries(daVisao.map((m) => doBanco(m.proposta_original!.series))) : doBanco(daVisao[0].proposta_original!.series)) : null), [temContra, daVisao.map((m) => m.id + m.versao).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const seriesContra = useMemo(() => (temContra ? (daVisao.length > 1 ? somarSeries(daVisao.map((m) => doBanco(m.contraproposta!.series))) : doBanco(daVisao[0].contraproposta!.series)) : null), [temContra, daVisao.map((m) => m.id + m.versao).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const ehGrupo = unidadesSel.length > 1 || (!!grupoId && conjunta);

  // séries iniciais: as salvas (somadas, na visão conjunta) quando as unidades são as mesmas; senão, o modelo da tabela
  const seriesIniciais = useMemo(() => {
    if (!proposta) return undefined;
    if (verOriginal && seriesOriginal) return seriesOriginal;
    if (!conjunta) return propostaVista ? doBanco(propostaVista.series) : undefined;
    const salvas = membros.length ? membros : [proposta];
    const mesmas = salvas.length === unidadeIds.length && salvas.every((m) => unidadeIds.includes(m.unidade_id));
    if (!mesmas) return undefined;
    return salvas.length > 1 ? somarSeries(salvas.map((m) => doBanco(m.series))) : doBanco(salvas[0].series);
  }, [proposta, propostaVista, membros, unidadeIds, conjunta, verOriginal, seriesOriginal]);

  const [gerandoCliente, setGerandoCliente] = useState(false);
  if (erro) return <section className="secao"><p className="erro">{erro}</p><button className="botao" onClick={() => ir('/painel/propostas')}>Voltar</button></section>;
  if (ctx && !proposta && !unidadeIds.length) return <section className="secao"><p className="vazio">Não há unidade disponível ou reservada para simular.</p><button className="botao" onClick={() => ir('/painel/propostas')}>Voltar</button></section>;
  if (!ctx || !alvo) return <section className="secao"><p className="vazio">Carregando…</p></section>;

  const pasta = pastas.find((p) => p.id === pastaId);
  const pasta2 = pasta2Id ? pastas.find((p) => p.id === pasta2Id) : undefined;
  /** pastas que podem ser o 2º proponente: pessoa física, da mesma imobiliária, diferente da principal */
  const opcoes2 = pasta && (pasta.tipo_pessoa ?? 'pf') === 'pf'
    ? pastas.filter((p) => p.id !== pastaId && (p.tipo_pessoa ?? 'pf') === 'pf' && p.imobiliaria_id === pasta.imobiliaria_id) : [];
  /** a proposta só é aprovada com a documentação da pasta aprovada (das duas, com 2º proponente) */
  const pastaPendente = !pastaId || (!!pasta && pasta.status !== 'aprovada') || (!!pasta2 && pasta2.status !== 'aprovada');
  const temErro = estado?.resultado.avisos.some((a) => a.nivel === 'erro') ?? true;
  /** o motivo, no próprio aviso: no celular a grade é larga e a mensagem da linha pode ficar fora da tela */
  const motivoErro = estado ? [...new Set(estado.resultado.avisos.filter((a) => a.nivel === 'erro').map((a) => a.texto))].join(' ') : 'A grade ainda está sendo calculada.';
  const temPermuta = estado?.series.some((s) => s.periodicidade === 'Permuta') ?? false;
  const horizontal = ctx.horizontal;
  const pvPct = estado && !horizontal ? Math.round((estado.resultado.proposta.vpl / estado.resultado.tabela.vpl) * 10000) / 100 : 0;
  const alcada = horizontal ? (estado?.plano?.alcada ?? 'vendas') : alcadaPrevista(ctx.comercial, pvPct, (estado?.resultado.comissao.naoCoberta ?? 1) <= 0.005);
  const faltaPermuta = temPermuta && !obs.trim();
  const pesos = unidadesSel.length > 1 ? pesosPorPreco(ctx.cfg, unidadesSel) : [1];
  const codigos = membros.length > 1 ? membros.map((m) => m.codigo).join(' + ') : proposta?.codigo ?? '';
  const consulta = modo === 'consulta';
  const tabelaEncerrada = !!proposta && editavel && !modoContra && modo === 'normal' && !!ctx.vigente && proposta.tabela_id !== ctx.vigente.id;
  const dataVigencia = (t: { vigente_desde: string | null }) => t.vigente_desde ? new Date(t.vigente_desde).toLocaleDateString('pt-BR') : '—';
  const dataBase = modo !== 'normal' ? hoje : proposta?.data_proposta ?? hoje;

  const calcularUnidade = (u: (typeof unidadesSel)[number], series: Serie[]) => calcular(ctx.cfg, u, series, {
    dataMinima: dataBase, comissaoPercentual: estado!.comissaoPct, parteDoSinal: estado!.parteSinal,
    coordenacao: estado!.coordenacaoPct, coordenacaoParcelas: estado!.coordenacaoParcelas, diasVencimento: ctx.comercial.dias_vencimento, observacoes: obs,
  });

  /** Grava a proposta e, na primeira gravação, aplica a imobiliária/corretor escolhidos pela equipe. */
  const salvar = async (): Promise<{ id: string; grupo: string | null } | null> => {
    const r = await gravar();
    if (r && !proposta && atribuirPara) {
      const { error } = await supabase.rpc('atribuir_proposta', { p_id: r.id, p_imobiliaria: atribuirPara.imob, p_corretor: atribuirPara.corretor || null });
      if (error) avisar(`Proposta salva, mas não foi possível atribuir: ${traduzirErro(error.message, error.hint)}`, 'erro');
      else setAtribuirPara(null);
    }
    return r;
  };

  /** Grava a proposta (ou as propostas do grupo). Devolve o id para abrir e o grupo, se houver. */
  const gravar = async (): Promise<{ id: string; grupo: string | null } | null> => {
    if (!estado) return null;
    setSalvando(true);
    try {
      const base = {
        pasta_id: pastaId || null, pasta2_id: (pastaId && pasta2Id) || null, observacoes: obs.trim() || null, nome: nomeProposta.trim() || null,
        comissao_pct: estado.comissaoPct, parte_sinal: estado.parteSinal,
        coordenacao_pct: estado.coordenacaoPct, coordenacao_parcelas: estado.coordenacaoParcelas,
        ...(estado.plano ? { plano: estado.plano } : {}),
        ...(modo === 'atualizar' ? { tabela_id: ctx.tabela.id } : {}),
      };
      if (!ehGrupo) {
        const campos = { ...base, unidade_id: unidadesSel[0].id, series: paraBanco(estado.series), resumo: resumoDe(estado.resultado) };
        const r = proposta
          ? await supabase.from('propostas').update(campos).eq('id', proposta.id).select('id').single()
          : await supabase.from('propostas').insert(campos).select('id').single();
        if (r.error) { avisar(traduzirErro(r.error.message), 'erro'); return null; }
        if (modo === 'atualizar') setModo('normal');
        return { id: (r.data as { id: string }).id, grupo: null };
      }
      // grupo: divide as séries pelo preço de tabela de cada unidade
      const grupo = grupoId ?? crypto.randomUUID();
      const partes = distribuir(estado.series, pesos);
      // propostas que já existem: primeiro as da mesma unidade; as que sobrarem trocam de unidade; o resto é retirado
      const existentes = membros.length ? [...membros] : proposta ? [proposta] : [];
      const usadas = new Set<string>();
      const destino = unidadesSel.map((u) => {
        const m = existentes.find((x) => x.unidade_id === u.id && !usadas.has(x.id));
        if (m) usadas.add(m.id);
        return m ?? null;
      });
      for (let i = 0; i < destino.length; i++) {
        if (destino[i]) continue;
        const livre = existentes.find((x) => !usadas.has(x.id));
        if (livre) { usadas.add(livre.id); destino[i] = livre; }
      }
      let primeiro: string | null = null;
      for (let i = 0; i < unidadesSel.length; i++) {
        const u = unidadesSel[i];
        const r = calcularUnidade(u, partes[i]);
        const campos = { ...base, grupo_id: grupo, unidade_id: u.id, series: paraBanco(partes[i]), resumo: resumoDe(r) };
        const d = destino[i];
        const res = d
          ? await supabase.from('propostas').update(campos).eq('id', d.id).select('id').single()
          : await supabase.from('propostas').insert(campos).select('id').single();
        if (res.error) { avisar(`Unidade ${u.numero}: ${traduzirErro(res.error.message)}`, 'erro'); return null; }
        primeiro ??= (res.data as { id: string }).id;
      }
      for (const x of existentes.filter((x) => !usadas.has(x.id))) {
        const { error } = await supabase.rpc('retirar_do_grupo', { p_id: x.id });
        if (error) { avisar(traduzirErro(error.message, error.hint), 'erro'); return null; }
      }
      const fica = proposta && usadas.has(proposta.id) ? proposta.id : primeiro!;
      if (modo === 'atualizar') setModo('normal');
      return { id: fica, grupo };
    } finally { setSalvando(false); }
  };

  const aoSalvar = async () => {
    const r = await salvar();
    if (!r) return;
    avisar(ehGrupo ? `Proposta conjunta salva: ${unidadesSel.length} propostas, uma por unidade.` : 'Proposta salva.');
    if (!proposta || r.id !== proposta.id) ir(`/painel/propostas/${r.id}`); else carregar();
  };

  const enviar = async () => {
    if (tabelaEncerrada) { avisar('A tabela desta proposta foi encerrada. Atualize para a tabela vigente antes de enviar.', 'erro'); return; }
    if (faltaPermuta) { avisar('Descreva a permuta nas observações antes de enviar.', 'erro'); return; }
    if (temErro) { avisar(`Corrija a grade antes de enviar: ${motivoErro}`, 'erro'); return; }
    if (!pastaId) { avisar('Vincule a pasta do comprador antes de enviar.', 'erro'); return; }
    if (reservaDeOutraPasta.length) { avisar(`A reserva da unidade ${reservaDeOutraPasta.map((u) => u.numero).join(', ')} é de outra pasta. Reserve a unidade com a pasta correta antes de enviar.`, 'erro'); return; }
    const avisoPasta = [pasta, pasta2].filter((x) => x && x.status !== 'aprovada').map((x) => ` Atenção: a documentação da pasta ${codigoPasta(x!)} está ${ROTULO_PASTA[x!.status] ?? 'não aprovada'}; a proposta só poderá ser aprovada depois que a pasta for aprovada.`).join('');
    const deQuem = ehGrupo ? `as ${unidadesSel.length} propostas serão aprovadas juntas` : 'a proposta será aprovada na hora';
    const textoAlcada = horizontal
      ? (alcada === 'automatica' ? 'Dentro do plano e com o sinal cobrindo a comissão: a proposta será aprovada na hora e o lote irá para "Proposta aprovada".'
        : `Fora do plano (${(estado?.plano?.motivos ?? []).join('; ') || 'regras da tabela'}): a aprovação fica com ${alcada === 'vendas' ? 'a Sec. Vendas' : 'o administrador'}. O lote vai para "Proposta enviada" no espelho já no envio.`)
      : alcada === 'automatica' ? `PV dentro da tabela e sinal cobrindo a comissão: ${deQuem} e ${ehGrupo ? 'as unidades irão' : 'a unidade irá'} para "Proposta aprovada".`
      : `PV de ${pvPct.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}%${ehGrupo ? ' no conjunto' : ''}: a aprovação fica com ${alcada === 'vendas' ? 'a Sec. Vendas' : 'o administrador'}. ${ehGrupo ? 'As unidades vão' : 'A unidade vai'} para "Proposta enviada" no espelho já no envio.`;
    if (!(await confirmar({ titulo: ehGrupo ? 'Enviar a proposta conjunta?' : 'Enviar proposta?', texto: `${textoAlcada} Depois de enviada, ela só volta a ser editada se for devolvida para ajuste.${avisoPasta}`, confirmar: 'Enviar proposta' }))) return;
    const s = await salvar();
    if (!s) return;
    if (s.grupo) {
      const { data, error } = await supabase.rpc('enviar_grupo', { p_grupo: s.grupo });
      if (error) { avisar(traduzirErro(error.message, error.hint), 'erro'); ir(`/painel/propostas/${s.id}`); carregar(); return; }
      const lista = (data ?? []) as PropostaSalva[];
      const e = lista.find((x) => x.status !== 'cancelada');
      avisar(e?.status === 'aprovada' ? 'Proposta conjunta aprovada automaticamente. As unidades foram para "Proposta aprovada".'
        : `Proposta conjunta enviada. Aprovação: ${e?.alcada ? ROTULO_ALCADA[e.alcada] : 'equipe'}.`);
    } else {
      const { data: enviada, error } = await supabase.rpc('enviar_proposta', { p_id: s.id });
      if (error) { avisar(traduzirErro(error.message, error.hint), 'erro'); if (!proposta) ir(`/painel/propostas/${s.id}`); return; }
      const e = enviada as PropostaSalva | null;
      avisar(e?.status === 'aprovada' ? 'Proposta aprovada automaticamente. A unidade foi para "Proposta aprovada".'
        : `Proposta enviada. Aprovação: ${e?.alcada ? ROTULO_ALCADA[e.alcada] : 'equipe'}.`);
    }
    if (!proposta || s.id !== proposta.id) ir(`/painel/propostas/${s.id}`); else carregar();
  };

  const analisar = async (decisao: 'aprovada' | 'devolvida' | 'recusada' | 'cancelada' | 'cancelar-unidade') => {
    if (!proposta) return;
    const numeros = unidadesSel.map((u) => u.numero).join(', ');
    if (decisao === 'aprovada' && !(await confirmar({ titulo: grupoId ? 'Aprovar a proposta conjunta?' : 'Aprovar proposta?', texto: grupoId ? `As unidades ${numeros} vão juntas para "Proposta aprovada" no espelho, cada uma com o valor da sua proposta.` : `A unidade ${alvo.unidade.numero} vai para "Proposta aprovada" no espelho, com o valor e o PV desta proposta.`, confirmar: 'Aprovar' }))) return;
    if (decisao !== 'aprovada' && !motivo.trim()) { avisar('Informe o motivo.', 'erro'); return; }
    setSalvando(true);
    const { error } = grupoId && decisao !== 'cancelar-unidade'
      ? await supabase.rpc('analisar_grupo', { p_grupo: grupoId, p_decisao: decisao, p_motivo: motivo.trim() || null })
      : await supabase.rpc('analisar_proposta', { p_id: decisao === 'cancelar-unidade' ? propostaVista!.id : proposta.id, p_decisao: decisao === 'cancelar-unidade' ? 'cancelada' : decisao, p_motivo: motivo.trim() || null });
    setSalvando(false);
    if (error) { avisar(traduzirErro(error.message, error.hint), 'erro'); return; }
    setAnalise(null); setMotivo('');
    avisar(decisao === 'aprovada' ? (grupoId ? 'Proposta conjunta aprovada. O espelho foi atualizado.' : 'Proposta aprovada. O espelho foi atualizado.') : 'Decisão registrada.');
    carregar();
  };

  /** Equipe: devolve com a grade alterada (contraproposta). Sem alteração na grade, é uma devolução para ajuste comum. */
  const devolverComContra = async () => {
    if (!proposta || !estado) return;
    if (!motivo.trim()) { avisar('Explique a contraproposta (ou o que ajustar) no motivo.', 'erro'); return; }
    const semMudanca = mesmasSeries(estado.series, seriesIniciais ?? []) && estado.comissaoPct === Number(proposta.comissao_pct ?? estado.comissaoPct)
      && estado.coordenacaoParcelas === Number(proposta.coordenacao_parcelas ?? estado.coordenacaoParcelas);
    if (semMudanca) {
      if (!(await confirmar({ titulo: 'Devolver sem contraproposta?', texto: 'A grade não foi alterada: a proposta volta para o corretor ajustar, com o motivo informado.', confirmar: 'Devolver' }))) return;
      await analisar('devolvida');
      setModoContra(false);
      return;
    }
    if (temErro) { avisar(`Corrija a grade antes de devolver: ${motivoErro}`, 'erro'); return; }
    if (!(await confirmar({ titulo: 'Devolver com contraproposta?', texto: `A proposta volta para o corretor com a sua contraproposta (PV de ${pvPct.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}%). Ele verá a original e a sua. Se o cliente aceitar sem alterar, a proposta é aprovada na hora.`, confirmar: 'Devolver com contraproposta' }))) return;
    const dados = (series: Serie[], r: Resultado) => ({
      series: paraBanco(series), resumo: resumoDe(r), comissao_pct: estado.comissaoPct, parte_sinal: estado.parteSinal,
      coordenacao_pct: estado.coordenacaoPct, coordenacao_parcelas: estado.coordenacaoParcelas,
    });
    setSalvando(true);
    let error: { message: string; hint?: string } | null = null;
    if (grupoId) {
      const partes = distribuir(estado.series, pesos);
      const itens = membros.map((m) => {
        const i = unidadesSel.findIndex((u) => u.id === m.unidade_id);
        return { id: m.id, dados: dados(partes[i], calcularUnidade(unidadesSel[i], partes[i])) };
      });
      ({ error } = await supabase.rpc('contrapropor_grupo', { p_grupo: grupoId, p_itens: itens, p_motivo: motivo.trim() }));
    } else {
      ({ error } = await supabase.rpc('contrapropor', { p_id: proposta.id, p_dados: dados(estado.series, estado.resultado), p_motivo: motivo.trim() }));
    }
    setSalvando(false);
    if (error) { avisar(traduzirErro(error.message, error.hint), 'erro'); return; }
    setMotivo(''); setModoContra(false);
    avisar('Contraproposta enviada ao corretor.');
    carregar();
  };

  /** Administrador: desfaz a aprovação para alterar o fluxo (072). */
  const reabrir = async () => {
    if (!proposta) return;
    if (!motivo.trim()) { avisar('Informe o motivo da alteração.', 'erro'); return; }
    if (!(await confirmar({
      titulo: 'Desfazer a aprovação para alterar?',
      texto: `${conjunta ? 'Todas as unidades da proposta conjunta voltam' : 'A proposta volta'} para "Devolvida" e ${conjunta ? 'as unidades voltam' : `a unidade ${alvo.unidade.numero} volta`} para "Proposta enviada" no espelho. Minutas de contrato já emitidas serão canceladas e a conferência do pagamento precisa ser feita de novo. Depois de alterar, clique em "Enviar para análise": a aprovação segue a alçada de novo.`,
      confirmar: 'Desfazer aprovação e alterar',
    }))) return;
    setSalvando(true);
    const { error } = await supabase.rpc('reabrir_proposta', { p_id: proposta.id, p_motivo: motivo.trim() });
    setSalvando(false);
    if (error) {
      avisar(error.message.includes('ENVELOPE_ATIVO') || error.message.includes('CONTRATO_ENVIADO') || error.message.includes('PROPOSTA_EM_GRUPO')
        ? error.hint ?? traduzirErro(error.message) : traduzirErro(error.message, error.hint), 'erro');
      return;
    }
    setReabrindo(false); setMotivo('');
    avisar('Aprovação desfeita. Altere o fluxo e envie para análise.');
    carregar();
  };

  /** Equipe: retoma uma proposta cancelada (142). */
  const reabrirCancelada = async () => {
    if (!proposta) return;
    if (!motivo.trim()) { avisar('Informe o motivo da reabertura.', 'erro'); return; }
    setSalvando(true);
    const { data, error } = await supabase.rpc('reabrir_proposta_cancelada', { p_id: proposta.id, p_motivo: motivo.trim() });
    setSalvando(false);
    if (error) { avisar(traduzirErro(error.message, error.hint), 'erro'); return; }
    setReabrindo(false); setMotivo('');
    avisar((data as PropostaSalva | null)?.status === 'rascunho'
      ? 'Proposta reaberta como rascunho: a unidade não está mais reservada por ela. Confira a unidade e os vencimentos e envie para análise.'
      : 'Proposta reaberta. Confira os vencimentos e envie para análise.');
    carregar();
  };

  /** Corretor: o cliente aceitou a contraproposta sem alterar — aprova na hora. */
  const aceitarContra = async () => {
    if (!proposta) return;
    if (!pastaId) { avisar('Vincule a pasta do comprador antes de aceitar.', 'erro'); return; }
    if (!(await confirmar({ titulo: 'Aceitar a contraproposta?', texto: `Confirme que o cliente aceitou a contraproposta. A proposta${grupoId ? ' conjunta' : ''} será aprovada na hora e ${grupoId ? 'as unidades irão' : 'a unidade irá'} para "Proposta aprovada".`, confirmar: 'Aceitar contraproposta' }))) return;
    if (pastaId !== (proposta.pasta_id ?? '') || pasta2Id !== (proposta.pasta2_id ?? '') || obs.trim() !== (proposta.observacoes ?? '').trim()) { if (!(await salvar())) return; }
    setSalvando(true);
    const { error } = await supabase.rpc('aceitar_contraproposta', { p_id: proposta.id });
    setSalvando(false);
    if (error) { avisar(traduzirErro(error.message, error.hint), 'erro'); return; }
    avisar('Contraproposta aceita. A proposta foi aprovada e o espelho foi atualizado.');
    carregar();
  };

  /** Dados da carta/resumo a partir do que está na tela. */
  const dadosDaCarta = async (): Promise<DadosCarta | null> => {
    if (!estado) return null;
    let dadosPasta: DadosPasta | null = null, dadosPasta2: DadosPasta | null = null;
    const COLS = 'codigo, comprador_nome, comprador_cpf, comprador_nascimento, comprador_telefone, comprador_email, comprador_profissao, estado_civil, conjuge_nome, conjuge_cpf, conjuge_nascimento, conjuge_telefone, conjuge_email, conjuge_profissao';
    if (pastaId) {
      const { data } = await supabase.from('pastas').select(COLS).eq('id', pastaId).maybeSingle();
      dadosPasta = data as DadosPasta | null;
      if (pasta2Id) dadosPasta2 = ((await supabase.from('pastas').select(COLS).eq('id', pasta2Id).maybeSingle()).data as DadosPasta | null) ?? null;
    }
    const imobId = pasta?.imobiliaria_id ?? proposta?.imobiliaria_id;
    const { data: im } = imobId ? await supabase.from('imobiliarias').select('nome').eq('id', imobId).maybeSingle() : { data: null };
    const juntas = conjunta && unidadesSel.length > 1;
    const uCarta = juntas
      ? { numero: unidadesSel.map((u) => u.numero).join(', '), area: unidadesSel.reduce((t, u) => t + u.area, 0), andar: null }
      : { numero: alvo.unidade.numero, area: alvo.unidade.area, andar: (unidadeVista ?? unidadesSel[0])?.andar ?? null };
    {
      const dados: DadosCarta = {
        codigo: (juntas ? codigos : propostaVista?.codigo) || 'SIMULAÇÃO', dataProposta: proposta?.data_proposta ?? hoje, empreendimento: ctx.nome, comercial: ctx.comercial,
        unidade: uCarta, pasta: dadosPasta, pasta2: dadosPasta2,
        logoUrl: ctx.logoUrl, corDestaque: ctx.corDestaque,
        imobiliaria: (im as { nome: string } | null)?.nome ?? '', corretor: proposta ? proposta.criado_por_nome ?? proposta.criado_por ?? '' : perfil.nome || perfil.email,
        series: estado.series, resultado: estado.resultado, observacoes: obs,
        lote: horizontal && estado.plano ? (() => {
          const u0 = unidadeVista ?? unidadesSel[0];
          const pl = ctx.planos.find((x) => x.id === estado.plano!.plano_id);
          const juros = pl?.sistema === 'price' ? `, Tabela Price a ${(estado.plano!.juros_am * 100).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}% a.m.` : ', sem juros';
          return { quadra: u0?.quadra ?? '', lote: u0?.lote ?? '', plano: `${pl?.nome ?? 'Plano'}${juros}${pl?.indice ? `, correção ${pl.indice}` : ', parcelas fixas'}`,
            correcao: pl?.indice ? `${pl.indice}` : null, valor: estado.plano!.valor };
        })() : null,
      };
      return dados;
    }
  };
  /** Resumo da proposta (carta simples, sem campos em branco nem assinaturas), em PDF ou Word. */
  const carta = async (formato: 'pdf' | 'docx' = 'pdf') => {
    try {
      const dados = await dadosDaCarta();
      if (dados) await (formato === 'docx' ? gerarCartaWord : gerarCarta)(dados, { simples: true });
    } catch { avisar('Não foi possível gerar a carta proposta.', 'erro'); }
  };
  /** Resumo para o cliente (sem o destacamento da intermediação): no celular abre o compartilhar (WhatsApp); no computador baixa o PDF. */
  const resumoCliente = async () => {
    setGerandoCliente(true);
    try {
      const dados = await dadosDaCarta();
      if (!dados) return;
      const blob = (await gerarCarta(dados, { simples: true, cliente: true, blob: true })) as Blob;
      const nome = `Proposta ${ctx.nome} - unidade ${dados.unidade.numero}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
      const arquivo = new File([blob], nome, { type: 'application/pdf' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.canShare?.({ files: [arquivo] }) && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)) {
        try { await nav.share({ files: [arquivo], title: nome, text: `Proposta ${ctx.nome} – unidade ${dados.unidade.numero}` }); return; }
        catch (e) { if ((e as Error).name === 'AbortError') return; }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(arquivo); a.download = nome; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      avisar('Resumo para o cliente baixado. Anexe o PDF na conversa do WhatsApp.');
    } catch { avisar('Não foi possível gerar o resumo para o cliente.', 'erro'); }
    finally { setGerandoCliente(false); }
  };

  const recomecar = () => setChaveEditor((k) => k + 1);
  /** Ao trocar, somar ou tirar unidade: pergunta se mantém o fluxo preenchido (os mesmos valores, para ver o PV na nova unidade). */
  const mudarUnidades = async (novas: string[]) => {
    let manter: EstadoEditor | null = null;
    if (estado && editavel && !modoContra) {
      manter = (await confirmar({
        titulo: 'Manter o fluxo preenchido?',
        texto: 'As parcelas continuam com os mesmos valores e datas na nova seleção de unidades, e o PV é recalculado sobre o novo preço. Ou recomece pelo fluxo da tabela da unidade.',
        confirmar: 'Manter o fluxo', cancelar: 'Recomeçar pela tabela',
      })) ? estado : null;
    }
    setFluxoMantido(manter);
    setUnidadeIds(novas); recomecar();
  };
  const trocarUnidade = (i: number, novo: string) => void mudarUnidades(unidadeIds.map((x, k) => (k === i ? novo : x)));
  const adicionarUnidade = () => {
    const livre = ctx.unidades.find((u) => u.status === 'disponivel' && !unidadeIds.includes(u.id)) ?? ctx.unidades.find((u) => simulavel(u.status) && !unidadeIds.includes(u.id));
    if (livre) void mudarUnidades([...unidadeIds, livre.id]);
  };
  const removerUnidade = (i: number) => void mudarUnidades(unidadeIds.filter((_, k) => k !== i));
  const statusEspelho = (s: string) => ({ disponivel: 'disponível', reservada: 'reservada', proposta_enviada: 'com proposta enviada', proposta: 'com proposta aprovada', confeccao: 'em confecção de contrato', contrato: 'com contrato em assinatura', vendida: 'vendida', bloqueada: 'bloqueada', reserva_tecnica: 'em reserva técnica', permutante: 'em permuta' } as Record<string, string>)[s] ?? s;
  const precoTotal = unidadesSel.reduce((t, u) => t + precoUnidade(ctx.cfg, u), 0);
  const titulo = !proposta ? (unidadesSel.length > 1 ? 'Nova proposta conjunta' : 'Nova proposta')
    : conjunta && membros.length > 1 ? `Proposta conjunta ${codigos}` : `Proposta ${propostaVista?.codigo ?? proposta.codigo}`;
  const unidadesComAlerta = (conjunta ? unidadesSel : unidadeVista ? [unidadeVista] : []).filter((u) => u.status !== 'disponivel' || (situacao[u.id]?.outras.length ?? 0) > 0);
  /** reserva feita com outra pasta: a proposta não pode seguir (a aprovação exige a reserva da mesma pasta) */
  const reservaDeOutraPasta = unidadesSel.filter((u) => { const rv = situacao[u.id]?.reserva; return !!(rv?.pasta_id && pastaId && rv.pasta_id !== pastaId); });
  const quando = (d: string | null) => (d ? new Date(d).toLocaleDateString('pt-BR') : '');
  const textoUnidade = (u: (typeof unidadesSel)[number]) => {
    const sit = situacao[u.id];
    const partes: string[] = [];
    if (u.status !== 'disponivel') partes.push(`A unidade ${u.numero} está ${statusEspelho(u.status)} no espelho${sit?.reserva ? ` para a pasta ${sit.reserva.codigo}${sit.reserva.cliente ? ` (${sit.reserva.cliente})` : ''}` : ''}.`);
    for (const o of sit?.outras ?? []) partes.push(`Já existe a proposta ${o.codigo} ${o.status === 'aprovada' ? 'aprovada' : o.status === 'devolvida' ? 'devolvida para ajuste' : 'em análise'} da unidade ${u.numero}, para a pasta ${o.pasta}${o.data ? `, ${o.status === 'aprovada' ? 'aprovada' : 'enviada'} em ${quando(o.data)}` : ''}.`);
    return partes.join(' ');
  };

  return (
    <section className="secao prop-pagina">
      <div className="secao-topo">
        <div>
          <button className="link-voltar" onClick={() => ir('/painel/propostas')}><ArrowLeft size={15} /> Propostas</button>
          <h2>{titulo} {propostaVista && <Selo s={propostaVista.status} />}</h2>
          <p className="sub">
            {proposta ? `Criada em ${fmtData(proposta.data_proposta)} por ${proposta.criado_por_nome ?? proposta.criado_por ?? '—'}` : `Data da proposta: ${fmtData(hoje)}`}
            {propostaVista?.analisada_por && ` · analisada por ${propostaVista.analisada_por} em ${fmtData(propostaVista.analisada_em!.slice(0, 10))}`}
          </p>
        </div>
        <div className="botoes-linha">
          {editavel && estado && <span className={`chip-alcada a-${alcada}`} title="Quem aprova esta proposta, pelo PV e pela comissão">Aprovação: {ROTULO_ALCADA[alcada]}</span>}
          {!editavel && propostaVista?.alcada && propostaVista.status === 'enviada' && <span className={`chip-alcada a-${propostaVista.alcada}`}>Aguardando: {ROTULO_ALCADA[propostaVista.alcada]}</span>}
          <button className="botao" onClick={() => carta('pdf')} disabled={!estado} title="Resumo da proposta em PDF, sem campos em branco e sem assinaturas"><FileDown size={16} /> Resumo da proposta</button>
          <button className="botao" onClick={() => carta('docx')} disabled={!estado} title="O mesmo resumo em Word"><FileDown size={16} /> Word</button>
          {editavel && !modoContra && !consulta && <button className="botao" onClick={aoSalvar} disabled={salvando || !estado}>Salvar rascunho</button>}
          {editavel && !modoContra && !consulta && !soSimula && <button className="botao principal" onClick={enviar} disabled={salvando || !estado || tabelaEncerrada}><Send size={16} /> Enviar para análise</button>}
        </div>
      </div>

      {consulta ? (
        <div className="cartao aviso-tabela consulta">
          <span><strong>Consulta da tabela {ctx.tabela.nome}</strong>, que passa a valer em {dataVigencia(ctx.tabela)}. Dá para simular e gerar o resumo, mas salvar e enviar só depois da virada.</span>
          <button className="botao pequeno" onClick={() => setModo('normal')}>Voltar à tabela vigente</button>
        </div>
      ) : tabelaEncerrada ? (
        <div className="cartao aviso-tabela encerrada">
          <span>Esta proposta foi feita na tabela <strong>{ctx.tabela.nome}</strong>, que não está mais vigente. Para enviar, traga para a tabela <strong>{ctx.vigente?.nome}</strong>: preço e fluxo de tabela mudam, revise as parcelas e salve.</span>
          <button className="botao pequeno principal" onClick={() => setModo('atualizar')}><RefreshCw size={14} /> Atualizar para a tabela vigente</button>
        </div>
      ) : modo === 'atualizar' ? (
        <div className="cartao aviso-tabela consulta">
          <span>Proposta aberta na tabela vigente <strong>{ctx.tabela.nome}</strong>, com a data de hoje. Ajuste as parcelas e salve para confirmar a troca.</span>
          <button className="botao pequeno" onClick={() => setModo('normal')}>Desfazer</button>
        </div>
      ) : ctx.proxima && editavel && !modoContra ? (
        <div className="cartao aviso-tabela proxima">
          <span>Nova tabela <strong>{ctx.proxima.nome}</strong> a partir de {dataVigencia(ctx.proxima)}. Até lá, as propostas seguem a tabela atual ({ctx.tabela.nome}).</span>
          <button className="botao pequeno" onClick={() => setModo('consulta')}><Eye size={14} /> Consultar a nova tabela</button>
        </div>
      ) : null}

      <label className="prop-nome">
        <span>Nome da proposta</span>
        <input type="text" value={nomeProposta} maxLength={120} onChange={(e) => setNomeProposta(e.target.value)} disabled={!editavel || modoContra}
          placeholder="Ex: Nome Completo - Empresa" aria-describedby="prop-nome-dica" />
        <small id="prop-nome-dica" className="dica">Para achar a proposta na lista (busca) e saber de qual tratativa ela é.</small>
      </label>

      {membros.length > 1 && proposta?.status !== 'cancelada' && (
        <div className="prop-vistas" role="tablist" aria-label="Visão da proposta conjunta">
          <button role="tab" aria-selected={conjunta} className={conjunta ? 'ativa' : ''} onClick={() => { setVista(null); recomecar(); }}>Conjunta ({membros.length} unidades)</button>
          {membros.map((m) => (
            <button key={m.id} role="tab" aria-selected={vista === m.id} className={vista === m.id ? 'ativa' : ''} onClick={() => { setVista(m.id); recomecar(); }}>
              {m.codigo} · {ctx.unidades.find((u) => u.id === m.unidade_id)?.numero ?? '—'}
            </button>
          ))}
        </div>
      )}

      {propostaVista?.motivo_analise && !(temContra && propostaVista.status === 'devolvida') && (propostaVista.status === 'devolvida' || propostaVista.status === 'recusada' || propostaVista.status === 'cancelada') && (
        <div className={`cartao aviso-prop ${propostaVista.status}`}><strong>{rotuloProposta(propostaVista.status)}:</strong> {propostaVista.motivo_analise}</div>
      )}

      {perfil.papel === 'admin' && proposta && propostaVista?.status === 'aprovada' && (conjunta || !grupoId) && (
        reabrindo ? (
          <div className="cartao">
            <strong>Alterar proposta aprovada</strong>
            <p className="dica">A aprovação é desfeita e a proposta volta para "Devolvida" para você alterar o fluxo. Minutas de contrato já emitidas são canceladas. Não é possível se o contrato já foi enviado para assinatura.</p>
            <label className="campo-motivo">Motivo da alteração (fica no histórico)
              <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
            </label>
            <div className="botoes-linha">
              <button className="botao" onClick={() => { setReabrindo(false); setMotivo(''); }}>Voltar</button>
              <button className="botao perigo" onClick={reabrir} disabled={salvando}>Desfazer aprovação e alterar</button>
            </div>
          </div>
        ) : (
          <div className="botoes-linha direita">
            <button className="botao pequeno" onClick={() => { setReabrindo(true); setAnalise(null); setMotivo(''); }} title="Desfaz a aprovação para alterar o fluxo (não vale com contrato enviado para assinatura)">Alterar proposta aprovada</button>
          </div>
        )
      )}
      {equipe && proposta?.status === 'cancelada' && (
        reabrindo ? (
          <div className="cartao">
            <strong>Reabrir proposta cancelada</strong>
            <p className="dica">A proposta volta com o mesmo código, cliente e fluxo, para você ajustar e enviar para análise de novo. Se a unidade ainda estiver com este cliente no espelho, ela volta para "Proposta enviada". Se já foi liberada ou está com outro cliente, a proposta volta como rascunho e a unidade não muda.{proposta.grupo_id ? ' Se a proposta conjunta foi cancelada inteira, todas as unidades voltam juntas.' : ''} Contratos cancelados não voltam: emita de novo depois da aprovação.</p>
            <label className="campo-motivo">Motivo da reabertura (fica no histórico)
              <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
            </label>
            <div className="botoes-linha">
              <button className="botao" onClick={() => { setReabrindo(false); setMotivo(''); }}>Voltar</button>
              <button className="botao principal" onClick={reabrirCancelada} disabled={salvando}>Reabrir</button>
            </div>
          </div>
        ) : (
          <div className="botoes-linha direita">
            <button className="botao principal" onClick={() => { setReabrindo(true); setAnalise(null); setMotivo(''); }}>Reabrir proposta</button>
          </div>
        )
      )}
      {equipe && proposta && propostaVista?.status === 'enviada' && (conjunta || !grupoId) && !modoContra && (
        <div className="cartao analise-prop">
          <strong>{grupoId ? 'Análise da proposta conjunta (vale para todas as unidades)' : 'Análise da equipe'}</strong>
          {pastaPendente && (
            <p className="alerta">{pasta
              ? <>{[pasta, pasta2].filter((x) => x && x.status !== 'aprovada').map((x) => <span key={x!.id}>A pasta {codigoPasta(x!)}, de {x!.comprador_nome}, está com a documentação <strong>{ROTULO_PASTA[x!.status] ?? 'não aprovada'}</strong>. </span>)}</>
              : <>A proposta não tem pasta do comprador vinculada.</>}{' '}A proposta só pode ser aprovada depois que a documentação for aprovada em Pastas. Até lá, ela continua em análise e a unidade não muda no espelho.</p>
          )}
          {horizontal && (propostaVista.plano?.motivos?.length ?? 0) > 0 && <span className="dica">Fora do plano: {propostaVista.plano!.motivos!.join('; ')}.</span>}
          {!horizontal && propostaVista.alcada === 'admin' && perfil.papel !== 'admin' && <span className="dica">PV de {(propostaVista.resumo.pv_pct_grupo ?? propostaVista.resumo.pv_pct)?.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}%: abaixo da alçada da Sec. Vendas, só o administrador aprova.</span>}
          <div className="botoes-linha">
            {(propostaVista.alcada !== 'admin' || perfil.papel === 'admin') && <button className="botao ok" onClick={() => analisar('aprovada')} disabled={salvando || pastaPendente} title={pastaPendente ? 'Aprove a documentação da pasta antes' : undefined}>Aprovar</button>}
            {horizontal
              ? <button className="botao" onClick={() => setAnalise('devolvida')} title="Devolva ao corretor com o motivo do ajuste">Devolver para ajuste</button>
              : <button className="botao" onClick={() => { setModoContra(true); setVerOriginal(false); setAnalise(null); }} title="Altere a grade e devolva ao corretor com a sua contraproposta (ou só com o motivo, sem alterar)">Devolver com contraproposta</button>}
            <button className="botao" onClick={() => setAnalise('recusada')}>Recusar</button>
          </div>
        </div>
      )}
      {modoContra && (
        <div className="cartao contra-prop">
          <strong>Contraproposta</strong>
          <p className="dica">Altere a grade abaixo (séries, valores, vencimentos e, se precisar, a comissão). O corretor verá a proposta original e a sua contraproposta lado a lado. Se o cliente aceitar sem alterar, a proposta é aprovada na hora. Sem alterar a grade, a proposta só volta para ajuste.</p>
          <label className="campo-motivo">Motivo (o corretor verá)
            <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: sinal maior para manter o PV; financiamento reduzido." autoFocus />
          </label>
          <div className="botoes-linha">
            <button className="botao" onClick={() => { setModoContra(false); setMotivo(''); recomecar(); }}>Desistir</button>
            <button className="botao principal" onClick={devolverComContra} disabled={salvando || !estado}>Devolver com contraproposta</button>
          </div>
        </div>
      )}
      {temContra && contra && !modoContra && (
        <div className="cartao contra-prop">
          <div className="contra-topo">
            <div>
              <strong>Contraproposta</strong> de {contra.por ?? 'equipe'} em {new Date(contra.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
              {contra.motivo && <p className="dica">{contra.motivo}</p>}
            </div>
            <div className="prop-vistas pequenas" role="tablist" aria-label="Comparar com a proposta original">
              <button role="tab" aria-selected={!verOriginal} className={!verOriginal ? 'ativa' : ''} onClick={() => { setVerOriginal(false); recomecar(); }}>Contraproposta</button>
              <button role="tab" aria-selected={verOriginal} className={verOriginal ? 'ativa' : ''} onClick={() => { setVerOriginal(true); recomecar(); }}>Proposta original</button>
            </div>
          </div>
          {seriesOriginal && seriesContra && (
            <OQueMudou cfg={alvo.cfg} unidade={alvo.unidade} original={seriesOriginal} contra={seriesContra}
              opcoes={{ dataMinima: proposta?.data_proposta ?? hoje, diasVencimento: ctx.comercial.dias_vencimento, observacoes: obs,
                comissaoOriginal: Number(daVisao[0].proposta_original!.comissao_pct ?? ctx.cfg.comissao.percentual), comissaoContra: Number(daVisao[0].comissao_pct ?? ctx.cfg.comissao.percentual),
                parteSinal: Number(daVisao[0].parte_sinal ?? ctx.cfg.comissao.parteDoSinal), coordenacao: Number(daVisao[0].coordenacao_pct ?? ctx.cfg.comissao.coordenacao ?? 0), coordenacaoParcelas: Number(daVisao[0].coordenacao_parcelas ?? 2) }} />
          )}
          {propostaVista?.status === 'devolvida' && (conjunta || !grupoId) && (
            <div className="botoes-linha">
              <button className="botao ok" onClick={aceitarContra} disabled={salvando || verOriginal || !estado || !mesmasSeries(estado.series, seriesContra ?? [])}
                title={verOriginal ? 'Volte para a aba “Contraproposta”' : 'O cliente aceitou a contraproposta sem alterar'}>Aceitar contraproposta</button>
              <span className="dica">{estado && seriesContra && !verOriginal && !mesmasSeries(estado.series, seriesContra) ? 'Você alterou a grade: envie para análise de novo.' : 'Ou altere a grade e envie para análise de novo.'}</span>
            </div>
          )}
        </div>
      )}
      {equipe && grupoId && !conjunta && propostaVista?.status === 'enviada' && (
        <p className="dica">Esta unidade faz parte de uma proposta conjunta: aprove, devolva ou recuse na aba “Conjunta”.</p>
      )}
      {equipe && proposta && propostaVista && propostaVista.status !== 'cancelada' && propostaVista.status !== 'enviada' && (
        <div className="botoes-linha direita">
          {grupoId && !conjunta
            ? <button className="botao pequeno" onClick={() => setAnalise('cancelar-unidade')}>Cancelar só esta unidade</button>
            : <button className="botao pequeno" onClick={() => setAnalise('cancelada')}>{grupoId ? 'Cancelar a proposta conjunta' : 'Cancelar proposta'}</button>}
        </div>
      )}
      {analise && (
        <div className="cartao">
          <label className="campo-motivo">Motivo ({analise === 'devolvida' ? 'o corretor verá o que ajustar' : analise === 'recusada' ? 'recusa' : 'cancelamento'})
            <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
          </label>
          <div className="botoes-linha">
            <button className="botao" onClick={() => { setAnalise(null); setMotivo(''); }}>Voltar</button>
            <button className={`botao ${analise === 'devolvida' ? 'principal' : 'perigo'}`} onClick={() => analisar(analise)} disabled={salvando}>
              {analise === 'devolvida' ? 'Devolver' : analise === 'recusada' ? 'Recusar' : analise === 'cancelar-unidade' ? 'Cancelar esta unidade' : 'Cancelar proposta'}
            </button>
          </div>
        </div>
      )}

      <div className="prop-bloco prop-unidade">
        {(conjunta ? unidadeIds : [propostaVista?.unidade_id ?? '']).map((uid, i) => (
          <label key={i}>
            <span>{horizontal ? 'Lote' : unidadeIds.length > 1 && conjunta ? `Unidade ${i + 1}` : 'Unidade'}</span>
            <span className="prop-unidade-escolha">
              <select value={uid} onChange={(e) => trocarUnidade(i, e.target.value)} disabled={!editavel || !conjunta || modoContra || modo === 'atualizar'}>
                {ctx.unidades.filter((u) => u.id === uid || (!unidadeIds.includes(u.id) && simulavel(u.status))).map((u) => <option key={u.id} value={u.id}>{u.quadra ? nomeLote(u) : u.numero}{u.status !== 'disponivel' ? ` (${statusEspelho(u.status)})` : ''}</option>)}
              </select>
              {editavel && !modoContra && conjunta && unidadeIds.length > 1 && (
                <button type="button" className="botao-icone" onClick={() => removerUnidade(i)} aria-label={`Tirar a unidade ${ctx.unidades.find((u) => u.id === uid)?.numero ?? ''}`} title="Tirar esta unidade"><X size={14} /></button>
              )}
            </span>
          </label>
        ))}
        {editavel && !modoContra && conjunta && !horizontal && (
          <div className="prop-mais-unidade"><button type="button" className="botao pequeno" onClick={adicionarUnidade}><Plus size={14} /> Adicionar unidade</button></div>
        )}
        <div><span>Área{conjunta && unidadesSel.length > 1 ? ' (soma)' : ''}</span><strong>{alvo.unidade.area.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} m²</strong></div>
        {horizontal ? <div><span>Tabela</span><strong>{ctx.tabela.nome}</strong></div> : <div><span>Tabela · captação</span><strong>{ctx.tabela.nome} · {(conjunta && unidadesSel.length > 1 ? [...new Set(unidadesSel.map((u) => u.tabela))] : [alvo.unidade.tabela]).map((t) => ctx.cfg.nomesTabelas?.[t] ?? t).join(', ')}</strong></div>}
        <div><span>Preço de tabela{conjunta && unidadesSel.length > 1 ? ' (soma)' : ''}</span><strong>{fmtReal(conjunta ? precoTotal : precoUnidade(alvo.cfg, alvo.unidade))}</strong></div>
        <div><span>Entrega</span><strong>{fmtData(ctx.comercial.mes_entrega).slice(3)}</strong></div>
        {soSimula ? (
          <div className="prop-pasta"><span>Pasta do comprador</span><strong className="sub">vinculada pela equipe de vendas</strong></div>
        ) : (
        <label className="prop-pasta">
          <span>Pasta do comprador</span>
          <select value={pastaId} onChange={(e) => { setPastaId(e.target.value); if (!e.target.value || e.target.value === pasta2Id) setPasta2Id(''); }} disabled={!editavel || modoContra}>
            <option value="">— vincular depois —</option>
            {[...pastas].sort((a, b) => nomeDaPasta(a).localeCompare(nomeDaPasta(b), 'pt-BR')).map((p) => <option key={p.id} value={p.id}>{rotuloPastaVinculo(p)}{p.status !== 'aprovada' ? ' (documentação não aprovada)' : ''}</option>)}
          </select>
        </label>
        )}
        {!soSimula && (pasta2Id || (pastaId && opcoes2.length > 0 && editavel && !modoContra)) && (
        <label className="prop-pasta">
          <span>{pasta2Id ? '2º proponente (50% para cada comprador)' : '2º proponente (opcional)'}</span>
          <select value={pasta2Id} onChange={(e) => setPasta2Id(e.target.value)} disabled={!editavel || modoContra} title="Contrato com dois compradores, 50% para cada. Cada um tem a sua pasta, com documentos e cônjuge.">
            <option value="">— sem 2º proponente —</option>
            {pasta2Id && !opcoes2.some((p) => p.id === pasta2Id) && pasta2 && <option value={pasta2.id}>{rotuloPastaVinculo(pasta2)}</option>}
            {[...opcoes2].sort((a, b) => nomeDaPasta(a).localeCompare(nomeDaPasta(b), 'pt-BR')).map((p) => <option key={p.id} value={p.id}>{rotuloPastaVinculo(p)}{p.status !== 'aprovada' ? ' (documentação não aprovada)' : ''}</option>)}
          </select>
        </label>
        )}
      </div>
      {equipe && (!proposta || propostaVista?.status !== 'cancelada') && (
        <AtribuicaoProposta proposta={proposta} pasta={pasta} pendente={atribuirPara} aoEscolher={setAtribuirPara} aoMudar={carregar}
          antes={async () => (editavel && !modoContra ? !!(await gravar()) : true)} />
      )}
      {soSimula && editavel && (
        <p className="dica prop-simulacao">Simulação: monte o fluxo e clique em “Salvar rascunho”. A equipe de vendas abre o rascunho, ajusta se for preciso, vincula a pasta e envia para aprovação.</p>
      )}
      {conjunta && unidadesSel.length > 1 && (
        <p className="dica prop-divisao">
          {editavel && !modoContra ? 'Simulação conjunta: monte o fluxo sobre o total. Ao salvar, cada unidade vira uma proposta, com as parcelas divididas pelo preço de tabela: ' : modoContra ? 'Contraproposta conjunta: monte o fluxo sobre o total; ao devolver, ele é dividido entre as unidades pelo preço de tabela: ' : 'Divisão entre as unidades, pelo preço de tabela: '}
          {unidadesSel.map((u, i) => `${u.numero} (${fmtPct(pesos[i], 2)})`).join(', ')}.
        </p>
      )}
      {unidadesComAlerta.length > 0 && editavel && (
        <div className="alerta">{unidadesComAlerta.map((u) => <p key={u.id}>{textoUnidade(u)}</p>)}</div>
      )}
      {reservaDeOutraPasta.length > 0 && editavel && (
        <p className="erro" role="alert">{reservaDeOutraPasta.map((u) => `A reserva da unidade ${u.numero} é da pasta ${situacao[u.id]!.reserva!.codigo}, e a pasta escolhida nesta proposta é ${pasta ? codigoPasta(pasta) : 'outra'}.`).join(' ')} A reserva não bate com a pasta escolhida: reserve a unidade com a pasta correta no espelho (ou escolha a pasta da reserva) antes de enviar.</p>
      )}

      {horizontal ? (ctx.planos.length ? (
        <EditorLote
          key={`${unidadeIds.join(',')}-${chaveEditor}`}
          cfg={alvo.cfg} unidade={alvo.unidade} planos={ctx.planos} dataBase={dataBase} dias={ctx.comercial.dias_vencimento}
          escolhaInicial={proposta?.plano ?? null} somenteLeitura={!editavel || modoContra} podeAjustarCondicoes={equipe}
          automatica={ctx.comercial.alcada_automatica !== false}
          aoMudar={setEstado}
        />
      ) : <p className="alerta">A tabela vigente não tem planos de pagamento. O administrador cadastra em “Montar empreendimento”, etapa Tabela de vendas.</p>) : (
        <EditorProposta
          key={`${unidadeIds.join(',')}-${vista ?? 'conjunta'}-${chaveEditor}`}
          cfg={alvo.cfg} unidade={alvo.unidade} hoje={hoje}
          dataMinima={dataBase}
          dias={ctx.comercial.dias_vencimento}
          seriesIniciais={fluxoMantido?.series ?? seriesIniciais ?? aplicarModelo(alvo.cfg, alvo.unidade, 'tabela', { dia: 10, hoje })}
          comissaoInicial={fluxoMantido?.comissaoPct ?? proposta?.comissao_pct} parteInicial={fluxoMantido?.parteSinal ?? proposta?.parte_sinal}
          coordParcelasInicial={fluxoMantido?.coordenacaoParcelas ?? proposta?.coordenacao_parcelas ?? undefined} nomeCoordenacao={ctx.comercial.coordenacao_comercial} coordPctInicial={fluxoMantido?.coordenacaoPct ?? proposta?.coordenacao_pct ?? undefined}
          somenteLeitura={!editavel} podeEditarComissao={equipe} margemMaxima={perfil.papel === 'admin' ? 1 : 0.85} verINCC={perfil.papel === 'admin'} financiamentoDireto={perfil.papel === 'admin'}
          aoMudar={setEstado}
          observacoes={obs}
        />
      )}

      <div className="prop-bloco">
        <label className={`campo-motivo${faltaPermuta ? ' obrigatorio' : ''}`}>
          {faltaPermuta ? 'Observações — obrigatório: descreva a permuta (imóvel, carro, serviços, valor de avaliação...)' : 'Observações da proposta (saem na carta)'}
          <textarea rows={faltaPermuta ? 3 : 2} value={obs} onChange={(e) => setObs(e.target.value)} disabled={!editavel || modoContra}
            placeholder={temPermuta ? 'Ex.: permuta de veículo Toyota Corolla 2022, placa ABC1D23, avaliado em R$ 110.000,00.' : undefined} />
        </label>
      </div>

      {historico.length > 0 && (
        <div className="prop-bloco">
          <h2>Histórico</h2>
          <ul className="lista-simples">
            {historico.map((h, i) => (
              <li key={i}><span>{h.acao.replace('Status: ', 'Status: ').replace(/: (\w+)$/, (_, s) => `: ${rotuloProposta(s as StatusProposta)}`)}{h.detalhes?.motivo ? ` — ${h.detalhes.motivo}` : ''}</span>
                <small className="dica">{h.usuario_email} · {new Date(h.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</small></li>
            ))}
          </ul>
        </div>
      )}
      {estado && (
        <button type="button" className="botao principal botao-flutuante" onClick={resumoCliente} disabled={gerandoCliente}
          title="Resumo da proposta para o cliente, sem o destacamento da intermediação. No celular, abre o compartilhar (WhatsApp); no computador, baixa o PDF.">
          <Share2 size={18} /> {gerandoCliente ? 'Gerando…' : 'Resumo para o cliente'}
        </button>
      )}
    </section>
  );
}

// =====================================================================
// O que mudou: proposta original do corretor × contraproposta da equipe
// =====================================================================
function OQueMudou({ cfg, unidade, original, contra, opcoes }: {
  cfg: ConfigEmpreendimento; unidade: Unidade; original: Serie[]; contra: Serie[];
  opcoes: { dataMinima: string; diasVencimento: number[]; observacoes: string; comissaoOriginal: number; comissaoContra: number; parteSinal: number; coordenacao: number; coordenacaoParcelas: number };
}) {
  const calc = (series: Serie[], comissao: number) => calcular(cfg, unidade, series, {
    dataMinima: opcoes.dataMinima, comissaoPercentual: comissao, parteDoSinal: opcoes.parteSinal, coordenacao: opcoes.coordenacao,
    coordenacaoParcelas: opcoes.coordenacaoParcelas, diasVencimento: opcoes.diasVencimento, observacoes: opcoes.observacoes,
  });
  const a = calc(original, opcoes.comissaoOriginal);
  const b = calc(contra, opcoes.comissaoContra);
  const sinal = (r: Resultado) => r.proposta.parcelas.filter((p) => p.periodicidade === 'Sinal').reduce((t, p) => t + p.valor, 0);
  const pv = (r: Resultado) => (r.proposta.vpl / r.tabela.vpl) * 100;
  const linhas: { rotulo: string; a: number; b: number; fmt: (v: number) => string; dif: (d: number) => string }[] = [
    { rotulo: 'Valor total', a: a.proposta.total, b: b.proposta.total, fmt: fmtReal, dif: (d) => `${d > 0 ? '+' : ''}${fmtReal(d)}` },
    { rotulo: 'PV sobre a tabela', a: pv(a), b: pv(b), fmt: (v) => `${fmtNum(v)}%`, dif: (d) => `${d > 0 ? '+' : ''}${fmtNum(d)} p.p.` },
    { rotulo: 'Sinal (soma)', a: sinal(a), b: sinal(b), fmt: fmtReal, dif: (d) => `${d > 0 ? '+' : ''}${fmtReal(d)}` },
    { rotulo: 'Comissão', a: a.comissao.devida, b: b.comissao.devida, fmt: fmtReal, dif: (d) => `${d > 0 ? '+' : ''}${fmtReal(d)}` },
  ];
  const chave = (x: Serie) => `${x.qtd}|${x.periodicidade}|${x.vencimento}|${x.valor.toFixed(2)}|${(x.sem_comissao ?? []).join()}`;
  const emA = new Set(original.map(chave)), emB = new Set(contra.map(chave));
  const desc = (x: Serie) => `${x.qtd}× ${rotuloPeriodicidade(x.periodicidade)} de ${fmtReal(x.valor)} a partir de ${x.qtd > 1 ? fmtMes(x.vencimento.slice(0, 7)) : fmtData(x.vencimento)}${x.sem_comissao?.length ? ` (${x.sem_comissao.length === x.qtd ? 'sem comissão' : `${x.sem_comissao.length} sem comissão`})` : ''}`;
  return (
    <div className="o-que-mudou">
      <table className="comp">
        <thead><tr><th>O que mudou</th><th className="dir">Original</th><th className="dir">Contraproposta</th><th className="dir">Diferença</th></tr></thead>
        <tbody>
          {linhas.map((l) => {
            const d = l.b - l.a; const igual = Math.abs(d) < 0.005;
            return <tr key={l.rotulo} className={igual ? '' : 'mudou'}><td>{l.rotulo}</td><td className="dir mono">{l.fmt(l.a)}</td><td className="dir mono">{l.fmt(l.b)}</td><td className="dir mono">{igual ? '—' : l.dif(d)}</td></tr>;
          })}
        </tbody>
      </table>
      <div className="series-comp">
        <div><span>Séries da original</span><ul>{original.map((x) => <li key={x.id} className={emB.has(chave(x)) ? '' : 'saiu'}>{desc(x)}</li>)}</ul></div>
        <div><span>Séries da contraproposta</span><ul>{contra.map((x) => <li key={x.id} className={emA.has(chave(x)) ? '' : 'entrou'}>{desc(x)}</li>)}</ul></div>
      </div>
    </div>
  );
}

// =====================================================================
// Parâmetros da proposta (só o administrador): dias de vencimento e alçadas
// =====================================================================
function ParametrosProposta({ aoFechar }: { aoFechar: () => void }) {
  const [dias, setDias] = useState<number[] | null>(null);
  const [auto, setAuto] = useState(true);
  const [autoPv, setAutoPv] = useState('100');
  const [vendasPv, setVendasPv] = useState('98');
  const [imobPct, setImobPct] = useState('5');
  const [coordPct, setCoordPct] = useState('0,5');
  const [coordParc, setCoordParc] = useState(2);
  const [parteSinal, setParteSinal] = useState('70');
  const [corretorEnvia, setCorretorEnvia] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [idComercial, setIdComercial] = useState<number | null>(null);
  const [coordModo, setCoordModo] = useState<'nenhuma' | 'destaque' | 'a_parte'>('destaque');
  const [coordNome, setCoordNome] = useState('');
  const [mesesMax, setMesesMax] = useState('');

  useEffect(() => {
    // a linha do empreendimento atual (o banco só mostra a dele)
    supabase.from('comercial').select('id, dias_vencimento, alcada_automatica, alcada_auto_pv, alcada_vendas_pv, comissao_pct, coordenacao_pct, coordenacao_parcelas, parte_sinal, coordenacao_modo, coordenacao_comercial, comissao_meses_max, corretor_envia_proposta').maybeSingle().then(({ data, error }) => {
      if (error || !data) { setMsg({ ok: false, t: error?.message ?? 'Parâmetros comerciais não encontrados.' }); return; }
      setIdComercial(Number(data.id));
      setDias([...(data.dias_vencimento as number[])].sort((a, b) => a - b));
      setAuto(data.alcada_automatica !== false);
      setAutoPv(String(data.alcada_auto_pv ?? 100).replace('.', ','));
      setVendasPv(String(data.alcada_vendas_pv ?? 98).replace('.', ','));
      const pct = (v: unknown, casas = 2) => String(Math.round(Number(v ?? 0) * 100 * 10 ** casas) / 10 ** casas).replace('.', ',');
      setImobPct(pct(data.comissao_pct)); setCoordPct(pct(data.coordenacao_pct));
      setCoordParc(Number(data.coordenacao_parcelas ?? 2)); setParteSinal(pct(data.parte_sinal, 0));
      setCoordModo((data.coordenacao_modo ?? 'destaque') as 'nenhuma' | 'destaque' | 'a_parte');
      setCoordNome(String(data.coordenacao_comercial ?? '')); setMesesMax(data.comissao_meses_max != null ? String(data.comissao_meses_max) : '');
      setCorretorEnvia('corretor_envia_proposta' in data ? data.corretor_envia_proposta !== false : null);
    });
  }, []);

  const alternar = (d: number) => setDias((l) => (l ?? []).includes(d) ? (l ?? []).filter((x) => x !== d) : [...(l ?? []), d].sort((a, b) => a - b));
  const num = (t: string) => Number(t.replace(',', '.'));

  const salvar = async () => {
    setMsg(null);
    if (!dias?.length) { setMsg({ ok: false, t: 'Escolha pelo menos um dia de vencimento.' }); return; }
    const a = num(autoPv), v = num(vendasPv);
    if (!(a > 0 && a <= 200) || !(v > 0 && v <= 200)) { setMsg({ ok: false, t: 'Informe os percentuais de PV entre 0 e 200.' }); return; }
    if (v > a) { setMsg({ ok: false, t: 'O PV da Secretaria de Vendas não pode ser maior que o da aprovação automática.' }); return; }
    const ci = num(imobPct), cc = num(coordPct), ps = num(parteSinal);
    if (!(ci >= 0 && ci < 20) || !(cc >= 0 && cc < 5)) { setMsg({ ok: false, t: 'Informe as comissões em %, por exemplo 5 e 0,5.' }); return; }
    if (!(ps > 0 && ps <= 100)) { setMsg({ ok: false, t: 'A parte do sinal para a comissão deve ficar entre 1% e 100%.' }); return; }
    const mm = mesesMax.trim() ? Number(mesesMax) : null;
    if (mm != null && !(Number.isInteger(mm) && mm >= 1 && mm <= 120)) { setMsg({ ok: false, t: 'O prazo para destacar a comissão vai de 1 a 120 meses (ou vazio, sem limite).' }); return; }
    if (coordModo !== 'nenhuma' && !coordNome.trim()) { setMsg({ ok: false, t: 'Informe quem faz a coordenação de vendas.' }); return; }
    setSalvando(true);
    const { error } = await supabase.from('comercial').update({
      dias_vencimento: dias, alcada_automatica: auto, alcada_auto_pv: a, alcada_vendas_pv: v,
      comissao_pct: ci / 100, coordenacao_pct: coordModo === 'nenhuma' ? 0 : cc / 100, coordenacao_parcelas: coordParc, parte_sinal: ps / 100,
      coordenacao_modo: coordModo, coordenacao_comercial: coordModo === 'nenhuma' ? null : coordNome.trim(), comissao_meses_max: mm,
      ...(corretorEnvia == null ? {} : { corretor_envia_proposta: corretorEnvia }),
    }).eq('id', idComercial ?? -1);
    setSalvando(false);
    setMsg(error ? { ok: false, t: error.message } : { ok: true, t: 'Parâmetros salvos. Valem para as próximas propostas abertas.' });
  };

  return (
    <div className="cartao parametros-proposta">
      <div className="titulo-linha"><h3>Parâmetros da proposta</h3><button className="mini" onClick={aoFechar} aria-label="Fechar">✕</button></div>
      {dias == null ? <p className="vazio">{msg?.t ?? 'Carregando…'}</p> : (
        <>
          <p className="dica">Dias de vencimento permitidos nas parcelas. O ato (sinal na data da proposta) fica de fora da regra.</p>
          <div className="dias-vencimento">
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <button key={d} type="button" className={dias.includes(d) ? 'ativo' : ''} aria-pressed={dias.includes(d)} onClick={() => alternar(d)}>{String(d).padStart(2, '0')}</button>
            ))}
          </div>
          {corretorEnvia != null && (
            <label className="param-check"><input type="checkbox" checked={corretorEnvia} onChange={(e) => setCorretorEnvia(e.target.checked)} /> Corretores e imobiliárias enviam propostas e vinculam pastas (desmarcado: só simulam nas unidades disponíveis e salvam o rascunho; a equipe dá sequência)</label>
          )}
          <p className="dica">Alçadas de aprovação, pelo PV da proposta em % do VPL da tabela:</p>
          <label className="param-check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Aprovar sozinha quando o PV atingir o mínimo e o sinal cobrir a comissão</label>
          <div className="grade-campos">
            <label>Aprovação automática a partir de (%)<input inputMode="decimal" value={autoPv} disabled={!auto} onChange={(e) => setAutoPv(e.target.value)} /></label>
            <label>Secretaria de Vendas aprova a partir de (%)<input inputMode="decimal" value={vendasPv} onChange={(e) => setVendasPv(e.target.value)} /></label>
          </div>
          <p className="dica">Abaixo do percentual da Secretaria de Vendas, só o administrador aprova.</p>
          <p className="dica">Comissão (sai das parcelas do sinal). De cada parcela, a parte do sinal vai para a comissão: primeiro a coordenação de vendas (quando sai do sinal), dividida no número de parcelas escolhido; o resto para a imobiliária, até completar. O que sobra da parcela é do incorporador.</p>
          <div className="grade-campos">
            <label>Comissão da imobiliária (%)<input inputMode="decimal" value={imobPct} onChange={(e) => setImobPct(e.target.value)} /></label>
            <label>Parte de cada parcela do sinal para a comissão (%)<input inputMode="decimal" value={parteSinal} onChange={(e) => setParteSinal(e.target.value)} /></label>
            <label>Prazo máximo para destacar a comissão (meses)<input type="number" min={1} max={120} value={mesesMax} placeholder="Sem limite" onChange={(e) => setMesesMax(e.target.value)} /></label>
          </div>
          <p className="dica">Com prazo, só as parcelas de sinal que vencem até esse número de meses depois da data da proposta pagam comissão. Se não cobrirem a comissão inteira, a proposta avisa e não aprova sozinha.</p>
          <div className="grade-campos">
            <label>Coordenação de vendas
              <select value={coordModo} onChange={(e) => setCoordModo(e.target.value as typeof coordModo)}>
                <option value="nenhuma">Não há coordenação</option>
                <option value="destaque">Sai do sinal (destacada na proposta)</option>
                <option value="a_parte">Paga à parte pelo incorporador (fora do sinal)</option>
              </select>
            </label>
            {coordModo !== 'nenhuma' && <label>Quem coordena<input value={coordNome} onChange={(e) => setCoordNome(e.target.value)} placeholder="Nome da empresa" /></label>}
            {coordModo !== 'nenhuma' && <label>Coordenação (%)<input inputMode="decimal" value={coordPct} onChange={(e) => setCoordPct(e.target.value)} /></label>}
            {coordModo === 'destaque' && (
              <label>Coordenação dividida em
                <select value={coordParc} onChange={(e) => setCoordParc(Number(e.target.value))}>
                  <option value={1}>1 parcela do sinal</option><option value={2}>2 parcelas do sinal</option><option value={3}>3 parcelas do sinal</option>
                </select>
              </label>
            )}
          </div>
          <div className="botoes"><button className="botao principal" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar parâmetros'}</button></div>
          {msg && <p className={msg.ok ? 'ok' : 'erro'}>{msg.t}</p>}
          <p className="dica">Preços, captações (séries e percentuais) e vigência das tabelas ficam em <a href="/painel/tabela" onClick={(e) => { e.preventDefault(); ir('/painel/tabela'); }}>Tabela de vendas</a>; o mês da entrega, em Empreendimento.</p>
        </>
      )}
    </div>
  );
}

// =====================================================================
// Imobiliária e corretor da proposta (equipe, 072): a simulação feita no perfil
// da equipe passa a ser de uma imobiliária (e de um corretor dela), que a vê na lista.
// =====================================================================
interface Atribuicao { imob: string; corretor: string; rotulo: string }

function AtribuicaoProposta({ proposta, pasta, pendente, aoEscolher, aoMudar, antes }: {
  proposta: PropostaSalva | null; pasta?: PastaResumo; pendente: Atribuicao | null;
  aoEscolher: (a: Atribuicao | null) => void; aoMudar: () => void;
  /** grava o que está na tela antes de atribuir: ao recarregar, nada do que foi escolhido (pastas, fluxo) se perde */
  antes?: () => Promise<boolean>;
}) {
  const { avisar } = useDialogos();
  const [imobs, setImobs] = useState<{ id: string; nome: string; ativa: boolean }[]>([]);
  const [aberto, setAberto] = useState(false);
  const [imob, setImob] = useState('');
  const [corretor, setCorretor] = useState('');
  const [corretores, setCorretores] = useState<{ user_id: string; nome: string }[]>([]);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    supabase.from('imobiliarias').select('id, nome, ativa').order('nome')
      .then(({ data }) => setImobs((data as { id: string; nome: string; ativa: boolean }[]) ?? []));
  }, []);
  useEffect(() => {
    setCorretores([]);
    if (!imob) return;
    supabase.from('perfis').select('user_id, nome, email').eq('papel', 'corretor').eq('imobiliaria_id', imob)
      .then(({ data }) => setCorretores(((data as { user_id: string; nome: string | null; email: string }[]) ?? [])
        .map((c) => ({ user_id: c.user_id, nome: c.nome || c.email })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))));
  }, [imob]);

  const nomeImob = (id: string | null | undefined) => (id ? imobs.find((i) => i.id === id)?.nome ?? '…' : 'Direto (sem imobiliária)');
  const atual = proposta
    ? `${nomeImob(proposta.imobiliaria_id)}${proposta.criado_por_nome ? ` · ${proposta.criado_por_nome}` : ''}`
    : pendente?.rotulo ?? 'Direto (sem imobiliária): só a equipe vê';
  const imobPasta = pasta?.imobiliaria_id ?? '';
  const opcoes = imobs.filter((i) => (imobPasta ? i.id === imobPasta : i.ativa || i.id === proposta?.imobiliaria_id));

  const abrir = () => {
    const ini = imobPasta || (proposta ? proposta.imobiliaria_id ?? '' : pendente?.imob ?? '');
    setImob(ini);
    setCorretor(proposta ? '' : pendente?.corretor ?? '');
    setAberto(true);
  };
  const aplicar = async () => {
    if (!imob) { avisar('Escolha a imobiliária.', 'erro'); return; }
    const nomeCorretor = corretores.find((c) => c.user_id === corretor)?.nome;
    const rotulo = `${nomeImob(imob)}${nomeCorretor ? ` · ${nomeCorretor}` : ' (sem corretor)'}`;
    if (!proposta) { aoEscolher({ imob, corretor, rotulo }); setAberto(false); return; }
    setSalvando(true);
    if (antes && !(await antes())) { setSalvando(false); return; }
    const { error } = await supabase.rpc('atribuir_proposta', { p_id: proposta.id, p_imobiliaria: imob, p_corretor: corretor || null });
    setSalvando(false);
    if (error) { avisar(traduzirErro(error.message, error.hint), 'erro'); return; }
    avisar(`Proposta atribuída a ${rotulo}.`);
    setAberto(false); aoMudar();
  };

  if (!aberto) return (
    <p className="sub prop-atribuicao">
      Imobiliária e corretor: <strong>{atual}</strong>{' '}
      <button type="button" className="botao pequeno" onClick={abrir}>Atribuir</button>
      {!proposta && pendente && <span className="dica"> Aplicado ao salvar.</span>}
    </p>
  );
  return (
    <div className="cartao prop-atribuicao">
      <h3>Atribuir proposta</h3>
      <p className="dica">A imobiliária (e o corretor, se escolhido) passam a ver a proposta na lista deles.{imobPasta ? ' Com pasta vinculada, a imobiliária é a da pasta.' : ''}</p>
      <div className="grade-campos">
        <label>Imobiliária
          <select value={imob} onChange={(e) => { setImob(e.target.value); setCorretor(''); }} disabled={!!imobPasta}>
            <option value="">Escolha…</option>
            {opcoes.map((i) => <option key={i.id} value={i.id}>{i.nome}{i.ativa ? '' : ' (inativa)'}</option>)}
          </select>
        </label>
        <label>Corretor
          <select value={corretor} onChange={(e) => setCorretor(e.target.value)} disabled={!imob}>
            <option value="">Sem corretor (só a imobiliária)</option>
            {corretores.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}
          </select>
        </label>
      </div>
      <div className="botoes-linha">
        <button type="button" className="botao" onClick={() => setAberto(false)}>Cancelar</button>
        <button type="button" className="botao principal" disabled={salvando || !imob} onClick={aplicar}>{salvando ? 'Atribuindo…' : 'Atribuir'}</button>
      </div>
    </div>
  );
}
