// =====================================================================
// Painel de assinaturas: todos os envelopes da D4Sign num só lugar,
// em colunas pela etapa (comprador, imobiliária, incorporadora,
// testemunhas, concluído). Lê o que o retorno da D4Sign já gravou:
// não consome chamadas da API ao abrir.
// =====================================================================
import { useEffect, useMemo, useState } from 'react';
import { supabase, formatarDataHora } from '../dados';
import { ir } from '../util';
import { FileSpreadsheet, RefreshCw, Search } from 'lucide-react';
import { nomesDasPastas } from '../proposta/dadosProposta';
import { FilaEnvio } from './FilaEnvio';

interface Assinante { envelope_id: string; ordem: number; papel: string; nome: string | null; email: string; assinado: boolean; assinado_em: string | null; atualizado_em?: string | null }
interface Envelope {
  id: string; pasta_id: string; proposta_id: string | null; status: 'preparado' | 'enviado' | 'assinado' | 'cancelado';
  criado_em: string; enviado_em: string | null; assinado_em: string | null; cancelado_em: string | null;
  pastas: { comprador_nome: string | null; tipo_pessoa: string | null; empresa_razao_social: string | null; imobiliarias: { nome: string } | null } | null;
  propostas: { codigo: string; pasta2_id?: string | null; unidades: { numero: string } | null } | null;
}

type Etapa = 'montado' | 'comprador' | 'imobiliaria' | 'incorporadora' | 'testemunhas' | 'concluido' | 'cancelado';
const COLUNAS: { id: Etapa; rotulo: string; dica: string }[] = [
  { id: 'montado', rotulo: 'Montado, não enviado', dica: 'Envelope pronto, aguardando o envio (ou na fila)' },
  { id: 'comprador', rotulo: 'Comprador', dica: 'Comprador, cônjuge ou representantes' },
  { id: 'imobiliaria', rotulo: 'Imobiliária', dica: 'Gestor da imobiliária' },
  { id: 'incorporadora', rotulo: 'Incorporadora', dica: 'Representante da vendedora' },
  { id: 'testemunhas', rotulo: 'Testemunhas', dica: 'Testemunhas do contrato' },
  { id: 'concluido', rotulo: 'Assinado', dica: 'Todos assinaram' },
];

/** Agrupa o papel do assinante na etapa do funil. */
const grupo = (papel: string): Exclude<Etapa, 'montado' | 'concluido' | 'cancelado'> => {
  const p = papel.toLowerCase();
  if (p.includes('testemunha')) return 'testemunhas';
  if (p.includes('imobili')) return 'imobiliaria';
  if (p.includes('incorpora') || p.includes('vendedora')) return 'incorporadora';
  return 'comprador';
};
/** Quando o contrato entrou na etapa em que está: a última assinatura de quem vinha antes desta etapa ou, se é a primeira, o envio. */
const entrouNaEtapa = (e: Envelope, etapa: Etapa, lista: Assinante[], vez: Assinante | undefined): string => {
  const ultimaDe = (l: Assinante[]) => l.map((a) => a.assinado_em ?? '').sort().pop() || null;
  if (etapa === 'cancelado') return e.cancelado_em ?? e.criado_em;
  if (etapa === 'montado') return e.criado_em;
  if (etapa === 'concluido') return e.assinado_em ?? ultimaDe(lista) ?? e.enviado_em ?? e.criado_em;
  return ultimaDe(lista.filter((a) => a.assinado && a.ordem <= (vez?.ordem ?? 0) && grupo(a.papel) !== etapa)) ?? e.enviado_em ?? e.criado_em;
};
const dias = (de: string | null) => (de ? Math.floor((Date.now() - new Date(de).getTime()) / 86_400_000) : 0);
const sem = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** parceiro: imobiliária/corretor — só acompanha (sem atualizar com a D4Sign nem abrir o contrato). */
export function PainelAssinaturas({ parceiro = false, admin = false }: { parceiro?: boolean; admin?: boolean } = {}) {
  const [envs, setEnvs] = useState<Envelope[] | null>(null);
  const [nomes2, setNomes2] = useState<Record<string, string>>({});
  const [ass, setAss] = useState<Assinante[]>([]);
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [verCancelados, setVerCancelados] = useState(false);
  const [atualizando, setAtualizando] = useState('');
  const [aviso, setAviso] = useState('');
  const [versao, setVersao] = useState(0);
  const [vista, setVista] = useState<'quadro' | 'relatorio'>('quadro');

  /** Consulta a D4Sign para cada envelope em assinatura (uma chamada por envelope). */
  async function atualizarTodos() {
    // primeiro os que estão há mais tempo sem atualizar: a D4Sign aceita 10 chamadas por hora, e assim todos têm a sua vez
    const ultima = (id: string) => ass.filter((a) => a.envelope_id === id).map((a) => a.atualizado_em ?? '').sort().pop() ?? '';
    const alvo = (envs ?? []).filter((x) => x.status === 'enviado').sort((a, b) => ultima(a.id).localeCompare(ultima(b.id)));
    if (!alvo.length) { setAviso('Nenhum envelope em assinatura para atualizar.'); return; }
    setAviso('');
    const { data } = await supabase.auth.getSession();
    let ok = 0;
    const falhas: string[] = [];
    let parou = '';
    for (const [i, x] of alvo.entries()) {
      setAtualizando(`Atualizando ${i + 1} de ${alvo.length}…`);
      const r = await fetch('/api/d4sign', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` },
        body: JSON.stringify({ acao: 'sincronizar', envelope: x.id }),
      }).then((y) => y.json().catch(() => ({ erro: 'Resposta inválida do servidor.' })), () => ({ erro: 'Sem conexão com o servidor.' })) as { erro?: string; naoIdentificados?: { contato: string; assinou: boolean }[] };
      const un = `Unidade ${x.propostas?.unidades?.numero ?? '—'}`;
      // só o limite da D4Sign ou a falta de conexão param a fila; erro num envelope não impede os outros
      if (r.erro && /limitou|Sem conexão/.test(r.erro)) { parou = `Faltaram: ${alvo.slice(i).map((y) => y.propostas?.unidades?.numero ?? '—').join(', ')}. ${r.erro}`; break; }
      if (r.erro) { falhas.push(`${un}: ${r.erro}`); continue; }
      ok++;
      if (r.naoIdentificados?.length) falhas.push(`${un}: na D4Sign há assinante que não está na nossa lista (${r.naoIdentificados.map((y) => `${y.contato}${y.assinou ? ', já assinou' : ''}`).join('; ')}).`);
    }
    setAviso([`${ok} de ${alvo.length} envelope(s) atualizado(s) com a D4Sign.`, ...falhas, parou].filter(Boolean).join(' '));
    setAtualizando('');
    setVersao((v) => v + 1);
  }

  useEffect(() => {
    (async () => {
      const [{ data: e, error }, { data: a }] = await Promise.all([
        supabase.from('envelopes').select('id, pasta_id, proposta_id, status, criado_em, enviado_em, assinado_em, cancelado_em, pastas(comprador_nome, tipo_pessoa, empresa_razao_social, imobiliarias(nome)), propostas(codigo, pasta2_id, unidades(numero))')
          .order('criado_em', { ascending: false }).limit(1000),
        supabase.from('envelope_assinantes').select('envelope_id, ordem, papel, nome, email, assinado, assinado_em, atualizado_em').order('ordem').limit(10000),
      ]);
      if (error) { setErro(error.message); return; }
      // um envelope por pasta: o mais recente (os cancelados antigos ficam só no filtro)
      const vistos = new Set<string>();
      const lista = ((e ?? []) as unknown as Envelope[]).filter((x) => {
        if (x.status === 'cancelado') return true;
        const chave = x.proposta_id ?? x.pasta_id; // um cartão por unidade
        if (vistos.has(chave)) return false;
        vistos.add(chave); return true;
      });
      setEnvs(lista); setAss((a as Assinante[]) ?? []);
      nomesDasPastas(lista.map((x) => x.propostas?.pasta2_id)).then(setNomes2);
    })();
  }, [versao]);

  const linhas = useMemo(() => (envs ?? []).map((e) => {
    const lista = ass.filter((a) => a.envelope_id === e.id).sort((x, y) => x.ordem - y.ordem);
    const pend = lista.filter((a) => !a.assinado);
    const etapa: Etapa = e.status === 'cancelado' ? 'cancelado' : e.status === 'assinado' || (lista.length > 0 && !pend.length) ? 'concluido'
      : e.status === 'preparado' ? 'montado' : pend.length ? grupo(pend[0].papel) : 'comprador';
    const ultima = lista.filter((a) => a.assinado_em).map((a) => a.assinado_em!).sort().pop() ?? null;
    const n2 = nomes2[e.propostas?.pasta2_id ?? ''];
    const cliente = `${(e.pastas?.tipo_pessoa === 'pj' ? e.pastas?.empresa_razao_social : e.pastas?.comprador_nome) ?? '—'}${n2 ? ` e ${n2}` : ''}`;
    return {
      e, etapa, lista, pend, cliente, unidade: e.propostas?.unidades?.numero ?? '—', imobiliaria: e.pastas?.imobiliarias?.nome ?? 'Venda direta',
      parado: dias(ultima ?? e.enviado_em ?? e.criado_em), quem: pend[0] ?? null,
      entrou: new Date(entrouNaEtapa(e, etapa, lista, pend[0])).getTime(),
    };
  }), [envs, ass, nomes2]);

  const filtradas = linhas.filter((l) => (verCancelados || l.etapa !== 'cancelado')
    && (!busca.trim() || sem(`${l.cliente} ${l.unidade} ${l.imobiliaria} ${l.e.propostas?.codigo ?? ''}`).includes(sem(busca.trim()))));
  const conta = (et: Etapa) => linhas.filter((l) => l.etapa === et).length;
  const emAssinatura = linhas.filter((l) => ['comprador', 'imobiliaria', 'incorporadora', 'testemunhas'].includes(l.etapa));
  const parados = emAssinatura.filter((l) => l.parado >= 2).length;
  const concl = linhas.filter((l) => l.etapa === 'concluido' && l.e.enviado_em && l.e.assinado_em);
  const tempoMedio = concl.length ? concl.reduce((t, l) => t + (new Date(l.e.assinado_em!).getTime() - new Date(l.e.enviado_em!).getTime()), 0) / concl.length / 86_400_000 : null;

  if (erro) return <section className="secao"><h2>Assinaturas</h2><p className="erro">{erro}</p></section>;
  if (!envs) return <section className="secao"><h2>Assinaturas</h2><p className="vazio">Carregando…</p></section>;

  return (
    <section className="secao assinaturas">
      <div className="secao-topo">
        <div>
          <h2>Assinaturas</h2>
          {parceiro
            ? <p className="sub">Contratos das suas pastas em assinatura na D4Sign: quem já assinou, quem falta e há quantos dias está parado. A D4Sign manda o link de assinatura por e-mail (ou WhatsApp) para cada assinante.</p>
            : <p className="sub">Envelopes da D4Sign por etapa: em que assinatura cada contrato está parado. Atualiza com o retorno automático da D4Sign ou pelo botão “Atualizar status”.</p>}
        </div>
        {!parceiro && (
          <button type="button" className="botao" onClick={atualizarTodos} disabled={!!atualizando}
            title="Consulta a D4Sign para todos os envelopes em assinatura (usa uma chamada da API por envelope)">
            <RefreshCw size={16} /> {atualizando || 'Atualizar status'}
          </button>
        )}
      </div>
      {aviso && <p className="sub">{aviso}</p>}
      {!parceiro && <FilaEnvio admin={admin} aoSair={() => setVersao((v) => v + 1)} />}

      <div className="prop-vistas" role="tablist" aria-label="Visão">
        <button role="tab" aria-selected={vista === 'quadro'} className={vista === 'quadro' ? 'ativa' : ''} onClick={() => setVista('quadro')}>Quadro por etapa</button>
        <button role="tab" aria-selected={vista === 'relatorio'} className={vista === 'relatorio' ? 'ativa' : ''} onClick={() => setVista('relatorio')}>Relatório de assinaturas</button>
      </div>
      {vista === 'relatorio' ? <RelatorioAssinaturas linhas={linhas} parceiro={parceiro} /> : <>

      <div className="kpis as-kpis">
        <div className="kpi"><strong className="kpi-valor">{emAssinatura.length}</strong><span className="kpi-rotulo">Em assinatura</span><span className="kpi-detalhe">Enviados, faltando alguém</span></div>
        <div className="kpi"><strong className="kpi-valor">{parados}</strong><span className="kpi-rotulo">Parados há 2 dias ou mais</span><span className="kpi-detalhe">Sem nenhuma assinatura nova</span></div>
        <div className="kpi"><strong className="kpi-valor">{conta('concluido')}</strong><span className="kpi-rotulo">Assinados</span><span className="kpi-detalhe">{tempoMedio != null ? `Em média ${tempoMedio.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dia(s) do envio à última assinatura` : 'Todos assinaram'}</span></div>
        <div className="kpi"><strong className="kpi-valor">{conta('montado')}</strong><span className="kpi-rotulo">Montados, não enviados</span><span className="kpi-detalhe">Prontos ou na fila de envio</span></div>
      </div>

      <div className="as-filtros">
        <label className="busca-funil"><Search size={16} /><input type="search" placeholder="Buscar por cliente, unidade, imobiliária ou proposta" value={busca} onChange={(e) => setBusca(e.target.value)} /></label>
        <label className="as-check"><input type="checkbox" checked={verCancelados} onChange={(e) => setVerCancelados(e.target.checked)} /> Mostrar cancelados ({conta('cancelado')})</label>
      </div>

      <div className="as-quadro">
        {[...COLUNAS, ...(verCancelados ? [{ id: 'cancelado' as Etapa, rotulo: 'Cancelado', dica: 'Envelopes cancelados ou descartados' }] : [])].map((c) => {
          const itens = filtradas.filter((l) => l.etapa === c.id).sort((a, b) => b.entrou - a.entrou);
          return (
            <div key={c.id} className={`as-coluna as-${c.id}`}>
              <div className="as-coluna-topo" title={c.dica}><strong>{c.rotulo}</strong><span>{itens.length}</span></div>
              {!itens.length ? <p className="as-vazio">Nenhum</p> : itens.map((l) => {
                const feitos = l.lista.filter((a) => a.assinado).length;
                return (
                  <button key={l.e.id} type="button" className={`as-cartao${parceiro ? ' so-leitura' : ''}`} onClick={() => !parceiro && l.e.proposta_id && ir(`/painel/contratos/${l.e.proposta_id}`)} disabled={!parceiro && !l.e.proposta_id}>
                    <div className="as-linha1"><strong>{l.unidade}</strong><span>{l.cliente}</span></div>
                    <div className="as-linha2">{l.imobiliaria}</div>
                    {l.lista.length > 0 && (
                      <div className="as-progresso" aria-label={`${feitos} de ${l.lista.length} assinaturas`}>
                        {l.lista.map((a, i) => <i key={i} className={a.assinado ? 'ok' : a === l.quem ? 'vez' : ''} title={`${a.papel}${a.nome ? ` — ${a.nome}` : ''}: ${a.assinado ? `assinou ${a.assinado_em ? formatarDataHora(a.assinado_em) : ''}` : 'pendente'}`} />)}
                        <span>{feitos}/{l.lista.length}</span>
                      </div>
                    )}
                    {l.quem && c.id !== 'cancelado' && <div className="as-quem">Falta: {l.quem.nome || l.quem.papel}</div>}
                    <div className={`as-tempo ${l.parado >= 2 && !['concluido', 'cancelado'].includes(c.id) ? 'atrasado' : ''}`}>
                      {c.id === 'concluido' && l.e.assinado_em ? `Assinado em ${formatarDataHora(l.e.assinado_em)}`
                        : c.id === 'cancelado' ? `Cancelado${l.e.cancelado_em ? ` em ${formatarDataHora(l.e.cancelado_em)}` : ''}`
                        : c.id === 'montado' ? `Montado há ${l.parado} dia(s)` : `Parado há ${l.parado} dia(s)`}
                    </div>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      </>}
    </section>
  );
}

// ---------------------------------------------------------------------
// Relatório: uma linha por assinante, filtrando imobiliária, unidades e situação
// ---------------------------------------------------------------------
type LinhaQuadro = { e: Envelope; etapa: Etapa; lista: Assinante[]; cliente: string; unidade: string; imobiliaria: string };
function RelatorioAssinaturas({ linhas, parceiro = false }: { linhas: LinhaQuadro[]; parceiro?: boolean }) {
  const [imob, setImob] = useState('');
  const [unidades, setUnidades] = useState<string[]>([]);
  const [situacao, setSituacao] = useState<'todas' | 'assinou' | 'falta'>('todas');
  const [comCancelados, setComCancelados] = useState(false);
  const imobs = useMemo(() => [...new Set(linhas.map((l) => l.imobiliaria))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [linhas]);
  const daImob = linhas.filter((l) => (comCancelados || l.etapa !== 'cancelado') && (!imob || l.imobiliaria === imob));
  const opcoesUnidade = [...new Set(daImob.map((l) => l.unidade))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  const rotEnvelope: Record<string, string> = { preparado: 'Montado, não enviado', enviado: 'Em assinatura', assinado: 'Assinado por todos', cancelado: 'Cancelado' };
  const tabela = daImob.filter((l) => !unidades.length || unidades.includes(l.unidade))
    .sort((a, b) => a.imobiliaria.localeCompare(b.imobiliaria, 'pt-BR') || a.unidade.localeCompare(b.unidade, 'pt-BR', { numeric: true }))
    .flatMap((l) => l.lista.map((a) => ({ l, a })))
    .filter(({ a }) => situacao === 'todas' || (situacao === 'assinou' ? a.assinado : !a.assinado));
  const total = tabela.length, assinados = tabela.filter((x) => x.a.assinado).length;

  const exportar = () => {
    // imobiliária: sem os e-mails dos assinantes (exportações escondem e-mail por padrão)
    const cab = ['Imobiliária', 'Unidade', 'Cliente', 'Proposta', 'Envelope', 'Ordem', 'Papel', 'Assinante', ...(parceiro ? [] : ['E-mail']), 'Situação', 'Assinou em'];
    const ls = tabela.map(({ l, a }) => [l.imobiliaria, l.unidade, l.cliente, l.e.propostas?.codigo ?? '', rotEnvelope[l.e.status] ?? l.e.status, a.ordem, a.papel, a.nome ?? '', ...(parceiro ? [] : [a.email]),
      a.assinado ? 'Assinou' : 'Falta assinar', a.assinado_em ? formatarDataHora(a.assinado_em) : '']);
    const csv = [cab, ...ls].map((x) => x.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const el = document.createElement('a');
    el.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    el.download = `assinaturas-${new Date().toISOString().slice(0, 10)}.csv`; el.click(); URL.revokeObjectURL(el.href);
  };

  return (
    <div className="cartao as-relatorio">
      <div className="grade-campos">
        <label>Imobiliária
          <select value={imob} onChange={(e) => { setImob(e.target.value); setUnidades([]); }}>
            <option value="">Todas</option>
            {imobs.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
        </label>
        <label>Situação
          <select value={situacao} onChange={(e) => setSituacao(e.target.value as typeof situacao)}>
            <option value="todas">Todas as assinaturas</option><option value="assinou">Só quem assinou</option><option value="falta">Só quem falta assinar</option>
          </select>
        </label>
        <label className="as-check"><input type="checkbox" checked={comCancelados} onChange={(e) => setComCancelados(e.target.checked)} /> Incluir envelopes cancelados</label>
      </div>
      <div className="as-unidades" role="group" aria-label="Unidades">
        <span className="dica">Unidades ({unidades.length ? `${unidades.length} selecionada(s)` : 'todas'}):</span>
        {opcoesUnidade.map((u) => (
          <button key={u} type="button" className={unidades.includes(u) ? 'ativo' : ''} aria-pressed={unidades.includes(u)}
            onClick={() => setUnidades((l) => (l.includes(u) ? l.filter((x) => x !== u) : [...l, u]))}>{u}</button>
        ))}
        {unidades.length > 0 && <button type="button" className="mini" onClick={() => setUnidades([])}>Limpar</button>}
      </div>
      <div className="botoes-linha">
        <span className="sub">{assinados} de {total} assinatura(s) feita(s) · faltam {total - assinados}</span>
        <button type="button" className="botao" onClick={exportar} disabled={!total}><FileSpreadsheet size={16} /> Exportar CSV</button>
      </div>
      {!total ? <p className="vazio">Nenhuma assinatura com esses filtros.</p> : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead><tr><th>Imobiliária</th><th>Unidade</th><th>Cliente</th><th>Envelope</th><th>Papel</th><th>Assinante</th><th>Situação</th></tr></thead>
            <tbody>
              {tabela.map(({ l, a }, i) => {
                const primeiro = i === 0 || tabela[i - 1].l.e.id !== l.e.id;
                return (
                  <tr key={`${l.e.id}-${a.ordem}-${i}`} className={primeiro ? 'as-inicio' : ''}>
                    <td>{primeiro ? l.imobiliaria : ''}</td>
                    <td className="mono">{primeiro ? l.unidade : ''}</td>
                    <td>{primeiro ? l.cliente : ''}</td>
                    <td>{primeiro ? `${rotEnvelope[l.e.status] ?? l.e.status} (${l.lista.filter((x) => x.assinado).length}/${l.lista.length})` : ''}</td>
                    <td>{a.papel}</td>
                    <td>{a.nome || a.email}<br /><small className="dica">{a.email}</small></td>
                    <td>{a.assinado ? <span className="selo sp-aprovada">Assinou{a.assinado_em ? ` ${formatarDataHora(a.assinado_em)}` : ''}</span> : <span className="selo sp-aguardando_analise">Falta assinar</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
