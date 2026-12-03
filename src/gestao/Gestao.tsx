import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, ArrowLeft, Camera, Lock, Pencil, Archive } from 'lucide-react';
import { supabase } from '../dados';
import { useDialogos } from '../ui';
import { ir } from '../util';
import { listarProjetos, lerProjeto, listarFotografias, lerLancados, montar, mensagem, type Projeto, type FotoRegistro } from './dados';
import { mesLongo, mesCurto, paraInputMes, deInputMes, real, pct, somarMeses, mesAtual } from './formatos';
import { FotografiaEditor } from './Fotografia';
import { Comparativo, Evolucao, type FotoMontada } from './Comparativo';
import { Cronograma } from '../cronograma/Cronograma';
import { Feriados } from '../cronograma/Feriados';

type Aba = 'fotografias' | 'comparativo' | 'evolucao' | 'cronograma';

/** /painel/gestao, /painel/gestao/<projeto>, /painel/gestao/<projeto>/f/<fotografia> */
export function Gestao({ caminho }: { caminho: string }) {
  if (caminho.startsWith('/painel/gestao/feriados')) return <Feriados />;
  const m = caminho.match(/^\/painel\/gestao(?:\/([0-9a-f-]{36}))?(?:\/(comparativo|evolucao|cronograma))?(?:\/f\/([0-9a-f-]{36}))?/);
  const projetoId = m?.[1], aba = (m?.[2] as Aba | undefined) ?? 'fotografias', fotoId = m?.[3];
  if (projetoId && fotoId) return <FotografiaEditor key={fotoId} projetoId={projetoId} fotoId={fotoId} />;
  if (projetoId) return <PaginaProjeto key={projetoId} id={projetoId} aba={aba} />;
  return <ListaProjetos />;
}

type Empreendimento = { id: string; nome: string };

function useEmpreendimentos() {
  const [lista, setLista] = useState<Empreendimento[]>([]);
  useEffect(() => { supabase.from('empreendimentos').select('id, nome').order('ordem').then(({ data }) => setLista((data as Empreendimento[]) ?? [])); }, []);
  return lista;
}

function ListaProjetos() {
  const [projetos, setProjetos] = useState<Projeto[] | null>(null);
  const [resumo, setResumo] = useState<Record<string, { nome: string; corte: string | null; resultado: number; margem: number | null; n: number }>>({});
  const [editar, setEditar] = useState<Partial<Projeto> | null>(null);
  const [arquivados, setArquivados] = useState(false);
  const carregar = useCallback(async () => {
    const ps = await listarProjetos();
    setProjetos(ps);
    // resumo da última fotografia de cada projeto
    const { data } = await supabase.from('gestao_fotografias').select('projeto_id, nome, base, data_corte, status, resumo, criada_em');
    const r: typeof resumo = {};
    for (const f of (data ?? []) as Pick<FotoRegistro, 'projeto_id' | 'nome' | 'base' | 'data_corte' | 'status' | 'resumo' | 'criada_em'>[]) {
      const atual = r[f.projeto_id];
      const ind = (f.resumo as { indicadores?: { resultado: number; margem: number | null } } | null)?.indicadores;
      const n = (atual?.n ?? 0) + 1;
      if (f.status === 'fechada' && ind && (!atual || (f.data_corte ?? '') >= (atual.corte ?? ''))) r[f.projeto_id] = { nome: f.nome, corte: f.data_corte, resultado: ind.resultado, margem: ind.margem, n };
      else if (atual) atual.n = n; else r[f.projeto_id] = { nome: '', corte: null, resultado: NaN, margem: null, n };
    }
    setResumo(r);
  }, []);
  useEffect(() => { carregar().catch(() => setProjetos([])); }, [carregar]);
  const visiveis = (projetos ?? []).filter((p) => arquivados || !p.arquivado);
  return (
    <section className="secao">
      <div className="secao-topo">
        <div>
          <h2>Gestão do empreendimento</h2>
          <p className="sub">Fotografias do resultado de cada empreendimento: a viabilidade (Base 0) e os acompanhamentos, com o realizado e o a realizar mês a mês.</p>
        </div>
        <button className="botao principal" onClick={() => setEditar({ tipo: 'vertical', inicio: mesAtual(), entrega: somarMeses(mesAtual(), 36), termino: somarMeses(mesAtual(), 48) })}><Plus size={16} /> Novo projeto</button>
      </div>
      {projetos == null ? <p className="sub">Carregando…</p> : visiveis.length === 0 ? (
        <div className="cartao vazio-gestao">
          <h3>Comece pelo primeiro projeto</h3>
          <p className="sub">Cadastre o empreendimento (início, entrega e término), lance a viabilidade como Base 0 e, a cada acompanhamento, crie uma nova fotografia.</p>
        </div>
      ) : (
        <table className="tabela">
          <thead><tr><th>Projeto</th><th>Período</th><th>Última fotografia fechada</th><th className="num">Resultado</th><th className="num">Margem</th><th className="num">Fotografias</th></tr></thead>
          <tbody>
            {visiveis.map((p) => {
              const r = resumo[p.id];
              return (
                <tr key={p.id} tabIndex={0} className="clicavel" onClick={() => ir(`/painel/gestao/${p.id}`)} onKeyDown={(e) => e.key === 'Enter' && ir(`/painel/gestao/${p.id}`)}>
                  <td className="celula-titulo"><strong>{p.nome}</strong>{p.cidade ? <span className="sub"> · {p.cidade}</span> : null}{p.arquivado && <span className="etiqueta">Arquivado</span>}</td>
                  <td>{mesCurto(p.inicio)} a {mesCurto(p.termino)} · entrega {mesCurto(p.entrega)}</td>
                  <td>{r?.nome ? `${r.nome}${r.corte ? ` (corte ${mesCurto(r.corte)})` : ''}` : '—'}</td>
                  <td className="num">{r && Number.isFinite(r.resultado) ? real(r.resultado) : '—'}</td>
                  <td className="num">{r?.margem != null ? pct(r.margem * 100, 1) : '—'}</td>
                  <td className="num">{r?.n ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {projetos && projetos.some((p) => p.arquivado) && <button className="botao-link" onClick={() => setArquivados(!arquivados)}>{arquivados ? 'Esconder arquivados' : 'Mostrar arquivados'}</button>}
      {editar && <DialogoProjeto inicial={editar} aoFechar={() => setEditar(null)} aoSalvar={(id) => { setEditar(null); ir(`/painel/gestao/${id}`); }} />}
    </section>
  );
}

function DialogoProjeto({ inicial, aoFechar, aoSalvar }: { inicial: Partial<Projeto>; aoFechar: () => void; aoSalvar: (id: string) => void }) {
  const { avisar } = useDialogos();
  const emps = useEmpreendimentos();
  const [p, setP] = useState<Partial<Projeto>>(inicial);
  const [salvando, setSalvando] = useState(false);
  async function salvar() {
    if (!p.nome || p.nome.trim().length < 2) { avisar('Informe o nome do projeto.', 'erro'); return; }
    if (!p.inicio || !p.entrega || !p.termino || p.inicio > p.entrega || p.entrega > p.termino) { avisar('Confira as datas: início ≤ entrega ≤ término.', 'erro'); return; }
    setSalvando(true);
    const campos = { nome: p.nome.trim(), cidade: p.cidade?.trim() || null, tipo: p.tipo ?? 'vertical', inicio: p.inicio, entrega: p.entrega, termino: p.termino, empreendimento_id: p.empreendimento_id || null, observacao: p.observacao?.trim() || null };
    const r = p.id
      ? await supabase.from('gestao_projetos').update(campos).eq('id', p.id).select('id').single()
      : await supabase.from('gestao_projetos').insert(campos).select('id').single();
    setSalvando(false);
    if (r.error) { avisar(mensagem(r.error), 'erro'); return; }
    aoSalvar((r.data as { id: string }).id);
  }
  return (
    <div className="fundo-dialogo" onClick={aoFechar}>
      <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="proj-titulo" onClick={(e) => e.stopPropagation()}>
        <h2 id="proj-titulo">{p.id ? 'Editar projeto' : 'Novo projeto'}</h2>
        <div className="grade-campos">
          <label className="largo">Nome<input value={p.nome ?? ''} onChange={(e) => setP({ ...p, nome: e.target.value })} autoFocus /></label>
          <label>Cidade<input value={p.cidade ?? ''} onChange={(e) => setP({ ...p, cidade: e.target.value })} /></label>
          <label>Tipo<select value={p.tipo ?? 'vertical'} onChange={(e) => setP({ ...p, tipo: e.target.value as Projeto['tipo'] })}><option value="vertical">Vertical</option><option value="horizontal">Horizontal (loteamento)</option></select></label>
          <label>Início (mês)<input type="month" value={paraInputMes(p.inicio)} onChange={(e) => setP({ ...p, inicio: deInputMes(e.target.value) })} /></label>
          <label>Entrega (mês)<input type="month" value={paraInputMes(p.entrega)} onChange={(e) => setP({ ...p, entrega: deInputMes(e.target.value) })} /></label>
          <label>Término do fluxo (mês)<input type="month" value={paraInputMes(p.termino)} onChange={(e) => setP({ ...p, termino: deInputMes(e.target.value) })} /></label>
          <label className="largo">Empreendimento ligado (para buscar estoque e tabela)
            <select value={p.empreendimento_id ?? ''} onChange={(e) => setP({ ...p, empreendimento_id: e.target.value || null })}>
              <option value="">Nenhum (estoque informado à mão)</option>
              {emps.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
            </select>
          </label>
          <label className="largo">Observação<input value={p.observacao ?? ''} onChange={(e) => setP({ ...p, observacao: e.target.value })} /></label>
        </div>
        <p className="sub">O término é o último mês do fluxo: inclua os meses de recebimento e de quitação do financiamento depois da entrega.</p>
        <div className="dialogo-acoes">
          <button className="botao" onClick={aoFechar}>Cancelar</button>
          <button className="botao principal" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </div>
    </div>
  );
}

function PaginaProjeto({ id, aba }: { id: string; aba: Aba }) {
  const { avisar, confirmar } = useDialogos();
  const [projeto, setProjeto] = useState<Projeto | null | undefined>(undefined);
  const [fotos, setFotos] = useState<FotoRegistro[] | null>(null);
  const [montadas, setMontadas] = useState<FotoMontada[] | null>(null);
  const [editar, setEditar] = useState(false);
  const [nova, setNova] = useState<{ nome: string; corte: string; origem: string } | null>(null);
  const carregar = useCallback(async () => {
    const [p, fs] = await Promise.all([lerProjeto(id), listarFotografias(id)]);
    setProjeto(p); setFotos(fs);
    if (!p) return;
    const ms: FotoMontada[] = [];
    for (const f of fs) ms.push({ foto: f, dados: montar(p, f, f.status === 'fechada' && f.resultado ? null : await lerLancados(f.id)) });
    setMontadas(ms);
  }, [id]);
  useEffect(() => { carregar().catch(() => setProjeto(null)); }, [carregar]);

  const temBase = fotos?.some((f) => f.base);
  const ultima = useMemo(() => fotos?.filter((f) => !f.base).slice(-1)[0] ?? fotos?.find((f) => f.base), [fotos]);

  async function criarBase() {
    const { data, error } = await supabase.from('gestao_fotografias').insert({ projeto_id: id, nome: 'Base 0 (viabilidade)', base: true }).select('id').single();
    if (error) { avisar(mensagem(error), 'erro'); return; }
    ir(`/painel/gestao/${id}/f/${(data as { id: string }).id}`);
  }
  async function criarNova() {
    if (!nova) return;
    if (!nova.nome.trim() || !nova.corte) { avisar('Informe o nome e a data de corte.', 'erro'); return; }
    const { data, error } = await supabase.rpc('gestao_nova_fotografia', { p_projeto: id, p_nome: nova.nome.trim(), p_corte: nova.corte, p_origem: nova.origem || null });
    if (error) { avisar(mensagem(error), 'erro'); return; }
    ir(`/painel/gestao/${id}/f/${data as string}`);
  }
  async function arquivar() {
    if (!projeto) return;
    if (!(await confirmar({ titulo: projeto.arquivado ? 'Reativar projeto?' : 'Arquivar projeto?', texto: projeto.arquivado ? 'O projeto volta para a lista.' : 'O projeto sai da lista principal. Nada é apagado.', confirmar: projeto.arquivado ? 'Reativar' : 'Arquivar' }))) return;
    const { error } = await supabase.from('gestao_projetos').update({ arquivado: !projeto.arquivado }).eq('id', id);
    if (error) { avisar(mensagem(error), 'erro'); return; }
    carregar();
  }

  if (projeto === undefined) return <section className="secao"><p className="sub">Carregando…</p></section>;
  if (projeto === null) return <section className="secao"><p>Projeto não encontrado.</p></section>;
  const linkAba = (a: string) => `/painel/gestao/${id}${a === 'fotografias' ? '' : `/${a}`}`;
  return (
    <section className="secao">
      <a className="voltar" href="/painel/gestao" onClick={(e) => { e.preventDefault(); ir('/painel/gestao'); }}><ArrowLeft size={16} /> Projetos</a>
      <div className="secao-topo">
        <div>
          <h2>{projeto.nome}</h2>
          <p className="sub">{projeto.cidade ? `${projeto.cidade} · ` : ''}{projeto.tipo === 'horizontal' ? 'Horizontal' : 'Vertical'} · início {mesLongo(projeto.inicio)} · entrega {mesLongo(projeto.entrega)} · fluxo até {mesLongo(projeto.termino)}</p>
        </div>
        <div className="acoes-topo">
          <button className="botao" onClick={() => setEditar(true)}><Pencil size={16} /> Editar</button>
          <button className="botao" onClick={arquivar}><Archive size={16} /> {projeto.arquivado ? 'Reativar' : 'Arquivar'}</button>
        </div>
      </div>
      <div className="abas-pagina" role="tablist">
        {(['cronograma', 'fotografias', 'comparativo', 'evolucao'] as const).map((a) => (
          <a key={a} href={linkAba(a)} role="tab" aria-selected={aba === a} className={aba === a ? 'ativa' : ''} onClick={(e) => { e.preventDefault(); ir(linkAba(a)); }}>
            {a === 'cronograma' ? 'Cronograma' : a === 'fotografias' ? 'Fotografias' : a === 'comparativo' ? 'Comparativo' : 'Evolução'}
          </a>
        ))}
      </div>

      {aba === 'fotografias' && (
        <>
          <div className="acoes-linha">
            {!temBase && <button className="botao principal" onClick={criarBase}><Plus size={16} /> Criar Base 0 (viabilidade)</button>}
            {temBase && <button className="botao principal" onClick={() => setNova({ nome: `Acompanhamento ${mesCurto(somarMeses(mesAtual(), -1))}`, corte: somarMeses(mesAtual(), -1), origem: '' })}><Camera size={16} /> Nova fotografia</button>}
          </div>
          {montadas == null ? <p className="sub">Carregando…</p> : montadas.length === 0 ? (
            <div className="cartao"><p className="sub">Ainda não há fotografias. Comece pela Base 0: o resultado da viabilidade, mês a mês.</p></div>
          ) : (
            <table className="tabela">
              <thead><tr><th>Fotografia</th><th>Data de corte</th><th>Situação</th><th className="num">Receita</th><th className="num">Custo</th><th className="num">Resultado</th><th className="num">Margem</th></tr></thead>
              <tbody>
                {montadas.map(({ foto, dados }) => {
                  const res = dados.totaisGrupo.receita + dados.totaisGrupo.custo + dados.totaisGrupo.financiamento;
                  return (
                    <tr key={foto.id} tabIndex={0} className="clicavel" onClick={() => ir(`/painel/gestao/${id}/f/${foto.id}`)} onKeyDown={(e) => e.key === 'Enter' && ir(`/painel/gestao/${id}/f/${foto.id}`)}>
                      <td className="celula-titulo"><strong>{foto.nome}</strong>{foto.base && <span className="etiqueta">Base 0</span>}</td>
                      <td>{foto.data_corte ? mesLongo(foto.data_corte) : 'Viabilidade'}</td>
                      <td>{foto.status === 'fechada' ? <span className="etiqueta fechada"><Lock size={12} /> Fechada em {new Date(foto.fechada_em!).toLocaleDateString('pt-BR')}</span> : <span className="etiqueta aberta">Em edição</span>}</td>
                      <td className="num">{real(dados.totaisGrupo.receita)}</td>
                      <td className="num negativo">{real(dados.totaisGrupo.custo)}</td>
                      <td className={`num ${res < 0 ? 'negativo' : ''}`}><strong>{real(res)}</strong></td>
                      <td className="num">{dados.totaisGrupo.receita ? pct((res / dados.totaisGrupo.receita) * 100, 1) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p className="sub dica-gestao">Cada nova fotografia parte da anterior: troque os meses até o corte pelo realizado e ajuste o que falta. Ao fechar, a fotografia fica travada e entra no comparativo como está.</p>
        </>
      )}
      {aba === 'comparativo' && (montadas ? <Comparativo projeto={projeto} fotos={montadas} /> : <p className="sub">Carregando…</p>)}
      {aba === 'evolucao' && (montadas ? <Evolucao projeto={projeto} fotos={montadas} /> : <p className="sub">Carregando…</p>)}
      {aba === 'cronograma' && <Cronograma projeto={projeto} aoMudarProjeto={() => { lerProjeto(id).then((p) => p && setProjeto(p)); }} />}

      {editar && <DialogoProjeto inicial={projeto} aoFechar={() => setEditar(false)} aoSalvar={() => { setEditar(false); carregar(); }} />}
      {nova && (
        <div className="fundo-dialogo" onClick={() => setNova(null)}>
          <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="nova-titulo" onClick={(e) => e.stopPropagation()}>
            <h2 id="nova-titulo">Nova fotografia</h2>
            <div className="grade-campos">
              <label className="largo">Nome<input value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} autoFocus /></label>
              <label>Data de corte (último mês realizado)<input type="month" value={paraInputMes(nova.corte)} onChange={(e) => setNova({ ...nova, corte: deInputMes(e.target.value) })} /></label>
              <label>Partir de
                <select value={nova.origem} onChange={(e) => setNova({ ...nova, origem: e.target.value })}>
                  <option value="">{ultima ? `Última: ${ultima.nome}` : 'Última fotografia'}</option>
                  {fotos?.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                </select>
              </label>
            </div>
            <p className="sub">Copia os parâmetros, a curva de obra e os valores da fotografia escolhida. Depois, troque os meses até o corte pelo realizado.</p>
            <div className="dialogo-acoes">
              <button className="botao" onClick={() => setNova(null)}>Cancelar</button>
              <button className="botao principal" onClick={criarNova}>Criar</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
