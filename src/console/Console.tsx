// Console Gestor SV: painel de controle da empresa (clientes, contratos, módulos, empreendimentos, briefings, equipe).
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Building2, ClipboardList, FileText, LayoutGrid, LogOut, Puzzle, Users, ArrowLeft, Copy, Plus, RefreshCw } from 'lucide-react';
import {
  cs, consoleConfigurado, apiConsole, SITUACOES, nomeSituacao, PLANOS, nomePlano, brl, dataBR, slugDe, dominio,
  type Papel, type Cliente, type Contrato, type Briefing, type DadosBriefing, type Membro, type Resumo, type EmpSistema,
} from './dados';
import './console.css';
import { useDialogos } from '../ui';
import { CamposEstrutura, ESTRUTURA_NOVA, faixasDoPredio } from '../estrutura';

type Tela = 'clientes' | 'empreendimentos' | 'modulos' | 'briefings' | 'contratos' | 'equipe';

export function Console() {
  const [sessao, setSessao] = useState<{ email: string } | null | undefined>(undefined);
  // Perfil guardado junto com o e-mail a que pertence: enquanto não chega o perfil do login atual, mostra "Carregando…"
  // (antes, logo depois de entrar, aparecia "Sem acesso" por um instante).
  const [perfil, setPerfil] = useState<{ email: string; papel: Papel | null } | null>(null);
  useEffect(() => {
    document.title = 'Console Gestor SV';
    cs.auth.getSession().then(({ data }) => setSessao(data.session ? { email: data.session.user.email ?? '' } : null));
    const { data } = cs.auth.onAuthStateChange((_e, s) => setSessao((atual) => {
      const email = s?.user.email ?? null;
      if (email === null) return null;
      return atual?.email === email ? atual : { email };  // renovação do token não recarrega o perfil
    }));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!sessao) return;
    let vivo = true;
    cs.rpc('papel_console').then(({ data }) => { if (vivo) setPerfil({ email: sessao.email, papel: (data as Papel | null) ?? null }); });
    return () => { vivo = false; };
  }, [sessao]);
  const papel = sessao && perfil?.email === sessao.email ? perfil.papel : undefined;

  if (!consoleConfigurado) return <Centro><h1>Console não configurado</h1><p>Faltam o endereço e a chave pública do banco do Console neste ambiente.</p></Centro>;
  if (sessao === undefined || (sessao && papel === undefined)) return <Centro><p>Carregando…</p></Centro>;
  if (!sessao) return <Entrar />;
  if (!papel) return (
    <Centro>
      <h1>Sem acesso</h1>
      <p>O login {sessao.email} não faz parte da equipe do Console. Peça a liberação ao administrador.</p>
      <button className="botao" onClick={() => cs.auth.signOut()}>Sair</button>
    </Centro>
  );
  return <Casca email={sessao.email} papel={papel} />;
}

function Centro({ children }: { children: ReactNode }) {
  return <div className="cs-centro"><div className="cs-caixa">{children}</div></div>;
}

function Entrar() {
  const [email, setEmail] = useState(''); const [senha, setSenha] = useState('');
  const [erro, setErro] = useState(''); const [enviando, setEnviando] = useState(false);
  const entrar = async (e: FormEvent) => {
    e.preventDefault(); setErro(''); setEnviando(true);
    const { error } = await cs.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: senha });
    setEnviando(false);
    if (error) setErro('E-mail ou senha incorretos.');
  };
  return (
    <Centro>
      <div className="cs-marca">Gestor <b>SV</b> <span>Console</span></div>
      <form onSubmit={entrar} className="cs-form">
        <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" /></label>
        <label>Senha<input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required autoComplete="current-password" /></label>
        {erro && <p className="erro">{erro}</p>}
        <button className="botao principal" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </Centro>
  );
}

const PAPEL_NOME: Record<Papel, string> = { admin: 'Administrador', comercial: 'Comercial e implantação', leitura: 'Leitura' };

function Casca({ email, papel }: { email: string; papel: Papel }) {
  const [tela, setTela] = useState<Tela>('clientes');
  const [clienteAberto, setClienteAberto] = useState<string | null>(null);
  const [briefingNovoPara, setBriefingNovoPara] = useState<string | null>(null);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [erroResumo, setErroResumo] = useState('');
  const carregarResumo = useCallback(async () => {
    const r = await apiConsole<Resumo>('resumo');
    if (r.erro) setErroResumo(r.erro); else { setErroResumo(''); setResumo(r); }
  }, []);
  useEffect(() => { void carregarResumo(); }, [carregarResumo]);

  const menu: { t: Tela; r: string; i: ReactNode; so?: Papel[] }[] = [
    { t: 'clientes', r: 'Clientes', i: <Users size={18} /> },
    { t: 'empreendimentos', r: 'Empreendimentos', i: <Building2 size={18} /> },
    { t: 'modulos', r: 'Módulos', i: <Puzzle size={18} /> },
    { t: 'briefings', r: 'Briefings', i: <ClipboardList size={18} /> },
    { t: 'contratos', r: 'Contratos e planos', i: <FileText size={18} />, so: ['admin', 'leitura'] },
    { t: 'equipe', r: 'Equipe', i: <LayoutGrid size={18} />, so: ['admin'] },
  ];
  const ir = (t: Tela) => { setTela(t); setClienteAberto(null); setBriefingNovoPara(null); };
  let pagina: ReactNode;
  if (briefingNovoPara !== null) pagina = <EditorBriefing papel={papel} clienteId={briefingNovoPara || undefined} resumo={resumo} aoSair={() => { setBriefingNovoPara(null); setTela('briefings'); void carregarResumo(); }} />;
  else if (clienteAberto) pagina = <Ficha id={clienteAberto} papel={papel} resumo={resumo} aoVoltar={() => setClienteAberto(null)} recarregarSistema={carregarResumo} novoBriefing={(id) => setBriefingNovoPara(id)} />;
  else if (tela === 'clientes') pagina = <Clientes papel={papel} abrir={setClienteAberto} />;
  else if (tela === 'empreendimentos') pagina = <Empreendimentos papel={papel} resumo={resumo} recarregar={carregarResumo} />;
  else if (tela === 'modulos') pagina = <Modulos papel={papel} resumo={resumo} recarregar={carregarResumo} />;
  else if (tela === 'briefings') pagina = <Briefings papel={papel} resumo={resumo} novo={() => setBriefingNovoPara('')} recarregarSistema={carregarResumo} />;
  else if (tela === 'contratos') pagina = <Contratos />;
  else pagina = <Equipe />;

  return (
    <div className="cs-app">
      <aside className="cs-lateral">
        <div className="cs-marca">Gestor <b>SV</b> <span>Console</span></div>
        <nav>
          {menu.filter((m) => !m.so || m.so.includes(papel)).map((m) => (
            <button key={m.t} className={tela === m.t && !clienteAberto && briefingNovoPara === null ? 'ativo' : ''} onClick={() => ir(m.t)}>{m.i}<span>{m.r}</span></button>
          ))}
        </nav>
        <div className="cs-usuario">
          <small>{email}</small><small>{PAPEL_NOME[papel]}</small>
          <button className="botao pequeno" onClick={() => cs.auth.signOut()}><LogOut size={14} /> Sair</button>
        </div>
      </aside>
      <main className="cs-conteudo">
        {erroResumo && <p className="erro">Sistema: {erroResumo}</p>}
        {pagina}
      </main>
    </div>
  );
}

// ------------------------------------------------------------------ Clientes
function Clientes({ papel, abrir }: { papel: Papel; abrir: (id: string) => void }) {
  const [lista, setLista] = useState<Cliente[] | null>(null);
  const [filtro, setFiltro] = useState<string>(''); const [busca, setBusca] = useState('');
  const [novo, setNovo] = useState(false);
  const carregar = useCallback(() => {
    cs.from('clientes').select('*').order('nome').then(({ data }) => setLista((data as Cliente[]) ?? []));
  }, []);
  useEffect(carregar, [carregar]);
  const filtrados = (lista ?? []).filter((c) => (!filtro || c.situacao === filtro)
    && (!busca || `${c.nome} ${c.cidade ?? ''} ${c.contato_nome ?? ''}`.toLowerCase().includes(busca.toLowerCase())));
  return (
    <>
      <div className="cs-topo"><h1>Clientes</h1>{papel !== 'leitura' && <button className="botao principal" onClick={() => setNovo(true)}><Plus size={16} /> Novo cliente</button>}</div>
      {novo && <NovoCliente aoSalvar={(id) => { setNovo(false); abrir(id); }} aoCancelar={() => setNovo(false)} />}
      <div className="cs-filtros">
        <button className={!filtro ? 'ativo' : ''} onClick={() => setFiltro('')}>Todos ({lista?.length ?? 0})</button>
        {SITUACOES.map((s) => { const n = (lista ?? []).filter((c) => c.situacao === s.v).length;
          return <button key={s.v} className={filtro === s.v ? 'ativo' : ''} onClick={() => setFiltro(s.v)}>{s.r} ({n})</button>; })}
        <input type="search" placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      {lista === null ? <p>Carregando…</p> : !filtrados.length ? <p className="vazio">Nenhum cliente{filtro ? ' nessa situação' : ''}.</p> : (
        <table className="tabela compacta cs-clicavel">
          <thead><tr><th>Cliente</th><th>Cidade</th><th>Situação</th><th>Responsável</th><th>No sistema</th></tr></thead>
          <tbody>{filtrados.map((c) => (
            <tr key={c.id} onClick={() => abrir(c.id)}>
              <td><b>{c.nome}</b>{c.contato_nome && <small className="bloco">{c.contato_nome}</small>}</td>
              <td>{[c.cidade, c.uf].filter(Boolean).join('-') || '—'}</td>
              <td><span className={`cs-sit cs-sit-${c.situacao}`}>{nomeSituacao(c.situacao)}</span></td>
              <td>{c.responsavel || '—'}</td>
              <td>{c.sistema_incorporadora_id ? `${c.slug}.${dominio()}` : '—'}</td>
            </tr>))}</tbody>
        </table>)}
    </>
  );
}

function NovoCliente({ aoSalvar, aoCancelar }: { aoSalvar: (id: string) => void; aoCancelar: () => void }) {
  const [f, setF] = useState({ nome: '', slug: '', cidade: '', uf: 'GO', contato_nome: '', contato_email: '', contato_telefone: '', situacao: 'prospect', origem: '' });
  const [slugMexido, setSlugMexido] = useState(false); const [erro, setErro] = useState('');
  const salvar = async (e: FormEvent) => {
    e.preventDefault(); setErro('');
    const { data, error } = await cs.from('clientes').insert({ ...f, slug: f.slug || null }).select('id').single();
    if (error) setErro(/slug|unique/i.test(error.message) ? 'Esse endereço já é de outro cliente.' : 'Não foi possível salvar.');
    else aoSalvar((data as { id: string }).id);
  };
  return (
    <form className="cartao cs-form cs-grade" onSubmit={salvar}>
      <h3>Novo cliente</h3>
      <label>Nome da incorporadora<input value={f.nome} required onChange={(e) => setF({ ...f, nome: e.target.value, slug: slugMexido ? f.slug : slugDe(e.target.value) })} /></label>
      <label>Endereço no sistema<span className="cs-sufixo"><input value={f.slug} onChange={(e) => { setSlugMexido(true); setF({ ...f, slug: slugDe(e.target.value) }); }} /><small>.{dominio()}</small></span></label>
      <label>Cidade<input value={f.cidade} onChange={(e) => setF({ ...f, cidade: e.target.value })} /></label>
      <label>UF<input value={f.uf} maxLength={2} onChange={(e) => setF({ ...f, uf: e.target.value.toUpperCase() })} /></label>
      <label>Contato<input value={f.contato_nome} onChange={(e) => setF({ ...f, contato_nome: e.target.value })} /></label>
      <label>E-mail do contato<input type="email" value={f.contato_email} onChange={(e) => setF({ ...f, contato_email: e.target.value })} /></label>
      <label>Telefone<input value={f.contato_telefone} onChange={(e) => setF({ ...f, contato_telefone: e.target.value })} /></label>
      <label>Situação<select value={f.situacao} onChange={(e) => setF({ ...f, situacao: e.target.value })}>{SITUACOES.map((s) => <option key={s.v} value={s.v}>{s.r}</option>)}</select></label>
      <label>Origem<input value={f.origem} placeholder="Indicação, evento, prospecção…" onChange={(e) => setF({ ...f, origem: e.target.value })} /></label>
      {erro && <p className="erro">{erro}</p>}
      <div className="acoes-linha"><button className="botao principal">Salvar</button><button type="button" className="botao" onClick={aoCancelar}>Cancelar</button></div>
    </form>
  );
}

// ------------------------------------------------------------------ Ficha do cliente
function Ficha({ id, papel, resumo, aoVoltar, recarregarSistema, novoBriefing }: {
  id: string; papel: Papel; resumo: Resumo | null; aoVoltar: () => void; recarregarSistema: () => Promise<void>; novoBriefing: (id: string) => void;
}) {
  const [c, setC] = useState<Cliente | null>(null);
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [briefings, setBriefings] = useState<Briefing[]>([]);
  const [historico, setHistorico] = useState<{ id: number; quem: string | null; acao: string; detalhes: Record<string, unknown> | null; em: string }[]>([]);
  const [equipe, setEquipe] = useState<Membro[]>([]);
  const [msg, setMsg] = useState(''); const [erro, setErro] = useState('');
  const edita = papel !== 'leitura';
  const carregar = useCallback(async () => {
    const [a, b, d, h, eq] = await Promise.all([
      cs.from('clientes').select('*').eq('id', id).single(),
      cs.from('contratos').select('*').eq('cliente_id', id).order('criado_em'),
      cs.from('briefings').select('*').eq('cliente_id', id).order('criado_em', { ascending: false }),
      cs.from('historico').select('*').eq('cliente_id', id).order('em', { ascending: false }).limit(30),
      cs.from('equipe').select('*').order('nome'),
    ]);
    setC(a.data as Cliente); setContratos((b.data as Contrato[]) ?? []); setBriefings((d.data as Briefing[]) ?? []);
    setHistorico((h.data as typeof historico) ?? []); setEquipe((eq.data as Membro[]) ?? []);
  }, [id]);
  useEffect(() => { void carregar(); }, [carregar]);
  if (!c) return <p>Carregando…</p>;

  const salvar = async (mudancas: Partial<Cliente>) => {
    setErro(''); setMsg('');
    const { error } = await cs.from('clientes').update(mudancas).eq('id', id);
    if (error) setErro('Não foi possível salvar.'); else { setMsg('Salvo.'); void carregar(); }
  };
  const inc = resumo?.incorporadoras.find((i) => i.id === c.sistema_incorporadora_id);
  const emps = resumo?.empreendimentos.filter((e) => e.incorporadora_id === c.sistema_incorporadora_id) ?? [];

  const ativar = async () => {
    setErro(''); setMsg('');
    if (!c.slug) { setErro('Defina o endereço do cliente antes de ativar.'); return; }
    const r = await apiConsole<{ id: string }>('incorporadora', { slug: c.slug, nome: c.nome });
    if (r.erro) { setErro(r.erro); return; }
    await cs.from('clientes').update({ sistema_incorporadora_id: r.id, situacao: c.situacao === 'prospect' || c.situacao === 'negociacao' ? 'implantacao' : c.situacao }).eq('id', id);
    setMsg(`Incorporadora criada no sistema: ${c.slug}.${dominio()}`); await recarregarSistema(); void carregar();
  };

  return (
    <>
      <button className="botao-link" onClick={aoVoltar}><ArrowLeft size={14} /> Clientes</button>
      <div className="cs-topo"><h1>{c.nome}</h1><span className={`cs-sit cs-sit-${c.situacao}`}>{nomeSituacao(c.situacao)}</span></div>
      {msg && <p className="ok">{msg}</p>}{erro && <p className="erro">{erro}</p>}

      <div className="cs-duas">
        <DadosCliente c={c} edita={edita} equipe={equipe} salvar={salvar} />
        <div className="cartao">
          <h3>No sistema</h3>
          {!c.sistema_incorporadora_id ? (
            <>
              <p className="dica">Ainda não existe no sistema. Ao ativar, a incorporadora ganha o endereço <b>{c.slug || '(defina o endereço)'}.{dominio()}</b>; depois você cria o acesso do administrador dela e os empreendimentos.</p>
              {edita && <button className="botao principal" onClick={ativar}>Ativar no sistema</button>}
            </>
          ) : (
            <>
              <p><b>{inc?.nome ?? c.nome}</b> · <a href={`https://${c.slug}.${dominio()}/painel`} target="_blank" rel="noreferrer">{c.slug}.{dominio()}</a></p>
              <p className="dica">{inc ? `${inc.usuarios} login(s) · último acesso ${inc.ultimo_acesso ? dataBR(inc.ultimo_acesso) : '—'} · plataforma: ${inc.modulos.length ? inc.modulos.join(', ') : 'nenhum módulo'}` : 'Carregando dados do sistema…'}</p>
              <h4>Empreendimentos</h4>
              {!emps.length ? <p className="vazio">Nenhum ainda.</p> : (
                <ul className="lista-simples">{emps.map((e) => <li key={e.id}>{e.nome} <small>({e.sigla} · {nomePlano(e.plano)} · {e.unidades} unid. · {e.ativo ? 'ativo' : 'inativo'})</small></li>)}</ul>)}
              {edita && <div className="acoes-linha"><button className="botao" onClick={() => novoBriefing(id)}><Plus size={14} /> Novo empreendimento (briefing)</button></div>}
              {edita && <AcessoAdmin incorporadoraId={c.sistema_incorporadora_id} podeSenha={papel === 'admin'} recarregar={recarregarSistema} />}
            </>
          )}
        </div>
      </div>

      {papel !== 'comercial' && <ContratosCliente cliente={c} contratos={contratos} emps={emps} edita={papel === 'admin'} recarregar={carregar} />}

      <div className="cartao">
        <h3>Briefings</h3>
        {!briefings.length ? <p className="vazio">Nenhum briefing.</p> : (
          <ul className="lista-simples">{briefings.map((b) => <li key={b.id}><b>{b.nome}</b> — {b.status === 'criado' ? 'criado no sistema' : 'rascunho'}{b.demanda_status ? ` · demanda ${b.demanda_status.replace('_', ' ')}` : ''} <small>({dataBR(b.criado_em)})</small></li>)}</ul>)}
      </div>

      <div className="cartao">
        <h3>Histórico</h3>
        {!historico.length ? <p className="vazio">Sem registros.</p> : (
          <ul className="cs-historico">{historico.map((h) => (
            <li key={h.id}><small>{new Date(h.em).toLocaleString('pt-BR')} · {h.quem ?? 'sistema'}</small> {descreverHistorico(h.acao, h.detalhes)}</li>))}</ul>)}
      </div>
    </>
  );
}

function descreverHistorico(acao: string, det: Record<string, unknown> | null) {
  const [tabela, op] = acao.split(':');
  const nomeT: Record<string, string> = { clientes: 'cliente', contratos: 'contrato', briefings: 'briefing' };
  if (op === 'update' && det) return `alterou ${nomeT[tabela] ?? tabela}: ${Object.keys(det).join(', ')}`;
  return `${op === 'insert' ? 'criou' : 'excluiu'} ${nomeT[tabela] ?? tabela}`;
}

function DadosCliente({ c, edita, equipe, salvar }: { c: Cliente; edita: boolean; equipe: Membro[]; salvar: (m: Partial<Cliente>) => void }) {
  const [f, setF] = useState(c);
  useEffect(() => setF(c), [c]);
  const campo = (k: keyof Cliente, rotulo: string, tipo = 'text') => (
    <label>{rotulo}<input type={tipo} value={(f[k] as string) ?? ''} disabled={!edita} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>);
  return (
    <form className="cartao cs-form cs-grade" onSubmit={(e) => { e.preventDefault(); const { id: _i, criado_em: _c, atualizado_em: _a, sistema_incorporadora_id: _s, ...resto } = f; salvar({ ...resto, slug: c.sistema_incorporadora_id ? c.slug : (resto.slug || null) }); }}>
      <h3>Dados</h3>
      {campo('nome', 'Nome')}
      <label>Endereço no sistema<span className="cs-sufixo"><input value={f.slug ?? ''} disabled={!edita || !!c.sistema_incorporadora_id} onChange={(e) => setF({ ...f, slug: slugDe(e.target.value) })} /><small>.{dominio()}</small></span></label>
      {campo('cnpj', 'CNPJ')}{campo('cidade', 'Cidade')}{campo('uf', 'UF')}
      {campo('contato_nome', 'Contato')}{campo('contato_email', 'E-mail do contato', 'email')}{campo('contato_telefone', 'Telefone')}
      <label>Situação<select value={f.situacao} disabled={!edita} onChange={(e) => setF({ ...f, situacao: e.target.value as Cliente['situacao'] })}>{SITUACOES.map((s) => <option key={s.v} value={s.v}>{s.r}</option>)}</select></label>
      <label>Responsável<select value={f.responsavel ?? ''} disabled={!edita} onChange={(e) => setF({ ...f, responsavel: e.target.value || null })}><option value="">—</option>{equipe.map((m) => <option key={m.email} value={m.email}>{m.nome}</option>)}</select></label>
      {campo('origem', 'Origem')}
      <label className="cs-largo">Observações<textarea value={f.observacoes ?? ''} disabled={!edita} onChange={(e) => setF({ ...f, observacoes: e.target.value })} /></label>
      {edita && <div className="acoes-linha"><button className="botao principal">Salvar dados</button></div>}
    </form>
  );
}

function AcessoAdmin({ incorporadoraId, podeSenha, recarregar }: { incorporadoraId: string; podeSenha: boolean; recarregar: () => Promise<void> }) {
  const [aberto, setAberto] = useState(false); const [nome, setNome] = useState(''); const [email, setEmail] = useState('');
  const [resultado, setResultado] = useState<{ email: string; senha?: string; existente?: boolean } | null>(null); const [erro, setErro] = useState('');
  const { confirmar } = useDialogos();
  const [admins, setAdmins] = useState<{ user_id: string; nome: string; email: string }[]>([]);
  useEffect(() => { let vivo = true; void apiConsole<{ admins?: typeof admins }>('admins', { incorporadora_id: incorporadoraId }).then((r) => { if (vivo) setAdmins(r.admins ?? []); }); return () => { vivo = false; }; }, [incorporadoraId, resultado]);
  const novaSenha = async (a: { user_id: string; nome: string; email: string }) => {
    setErro('');
    if (!(await confirmar({ titulo: 'Gerar senha nova?', texto: `A senha atual de ${a.nome} (${a.email}) deixa de valer. A senha nova aparece uma vez só.`, confirmar: 'Gerar senha nova' }))) return;
    const r = await apiConsole<{ senha?: string }>('senha', { incorporadora_id: incorporadoraId, user_id: a.user_id });
    if (r.erro) setErro(r.erro); else setResultado({ email: a.email, senha: r.senha });
  };
  const criar = async (e: FormEvent) => {
    e.preventDefault(); setErro('');
    const r = await apiConsole<{ senha?: string; existente?: boolean }>('admin', { incorporadora_id: incorporadoraId, nome, email });
    if (r.erro) setErro(r.erro); else { setResultado({ email: email.trim().toLowerCase(), senha: r.senha, existente: r.existente }); setNome(''); setEmail(''); void recarregar(); }
  };
  if (resultado) return (
    <div className="cs-provisoria" role="status">
      {resultado.existente
        ? <p>{resultado.email} já tinha login no Gestor SV. O acesso de administrador foi liberado e a pessoa entra com a senha que já usa.</p>
        : <><p>Senha provisória de <b>{resultado.email}</b> (aparece só agora; no primeiro acesso a pessoa troca):</p>
          <p className="cs-senha"><code>{resultado.senha}</code> <button className="botao pequeno" onClick={() => navigator.clipboard.writeText(resultado.senha ?? '')}><Copy size={14} /> Copiar</button></p></>}
      <button className="botao pequeno" onClick={() => { setResultado(null); setAberto(false); }}>Fechar</button>
    </div>
  );
  if (!aberto) return (
    <>
      {!!admins.length && <h4>Administradores</h4>}
      {!!admins.length && <ul className="lista-simples">{admins.map((a) => <li key={a.user_id}>{a.nome} <small>({a.email})</small>{podeSenha && <> <button className="botao pequeno" onClick={() => void novaSenha(a)}>Gerar senha nova</button></>}</li>)}</ul>}
      {erro && <p className="erro">{erro}</p>}
      <div className="acoes-linha"><button className="botao" onClick={() => setAberto(true)}><Plus size={14} /> Criar acesso do administrador</button></div>
    </>
  );
  return (
    <form className="cs-form cs-grade" onSubmit={criar}>
      <label>Nome completo<input value={nome} required onChange={(e) => setNome(e.target.value)} /></label>
      <label>E-mail<input type="email" value={email} required onChange={(e) => setEmail(e.target.value)} /></label>
      {erro && <p className="erro">{erro}</p>}
      <div className="acoes-linha"><button className="botao principal">Criar acesso</button><button type="button" className="botao" onClick={() => setAberto(false)}>Cancelar</button></div>
    </form>
  );
}

function ContratosCliente({ cliente, contratos, emps, edita, recarregar }: { cliente: Cliente; contratos: Contrato[]; emps: EmpSistema[]; edita: boolean; recarregar: () => Promise<void> }) {
  const [novo, setNovo] = useState(false);
  const [f, setF] = useState({ plano: 'comercial', empreendimento_nome: '', sistema_empreendimento_id: '', valor_mensal: '1867.50', implantacao: '2500', desconto_pct: '0', inicio: '', vigencia_meses: '12', situacao: 'proposta', observacoes: '' });
  const [erro, setErro] = useState('');
  const mensal = contratos.filter((x) => x.situacao === 'ativo').reduce((s, x) => s + x.valor_mensal * (1 - x.desconto_pct / 100), 0);
  const salvar = async (e: FormEvent) => {
    e.preventDefault(); setErro('');
    const emp = emps.find((x) => x.id === f.sistema_empreendimento_id);
    const { error } = await cs.from('contratos').insert({
      cliente_id: cliente.id, plano: f.plano, empreendimento_nome: emp?.nome ?? (f.empreendimento_nome || null),
      sistema_empreendimento_id: f.sistema_empreendimento_id || null, valor_mensal: Number(f.valor_mensal.replace(',', '.')) || 0,
      implantacao: Number(f.implantacao.replace(',', '.')) || 0, desconto_pct: Number(f.desconto_pct.replace(',', '.')) || 0,
      inicio: f.inicio || null, vigencia_meses: Number(f.vigencia_meses) || null, situacao: f.situacao, observacoes: f.observacoes || null,
    });
    if (error) setErro('Não foi possível salvar o contrato.'); else { setNovo(false); void recarregar(); }
  };
  const mudarSituacao = async (ct: Contrato, situacao: string) => { await cs.from('contratos').update({ situacao }).eq('id', ct.id); void recarregar(); };
  return (
    <div className="cartao">
      <div className="cs-topo"><h3>Contratos e planos</h3><span>Mensalidade ativa: <b>{brl(mensal)}</b></span></div>
      {!contratos.length ? <p className="vazio">Nenhum contrato.</p> : (
        <table className="tabela compacta">
          <thead><tr><th>Plano</th><th>Empreendimento</th><th>Mensal</th><th>Desconto</th><th>Implantação</th><th>Início</th><th>Vigência</th><th>Situação</th></tr></thead>
          <tbody>{contratos.map((ct) => (
            <tr key={ct.id}><td>{nomePlano(ct.plano)}</td><td>{ct.empreendimento_nome ?? '—'}</td><td>{brl(ct.valor_mensal)}</td><td>{ct.desconto_pct}%</td>
              <td>{brl(ct.implantacao)}</td><td>{dataBR(ct.inicio)}</td><td>{ct.vigencia_meses ? `${ct.vigencia_meses} meses` : '—'}</td>
              <td>{edita ? <select value={ct.situacao} onChange={(e) => mudarSituacao(ct, e.target.value)}><option value="proposta">Proposta</option><option value="ativo">Ativo</option><option value="encerrado">Encerrado</option></select> : ct.situacao}</td></tr>))}</tbody>
        </table>)}
      {edita && !novo && <div className="acoes-linha"><button className="botao" onClick={() => setNovo(true)}><Plus size={14} /> Novo contrato</button></div>}
      {novo && (
        <form className="cs-form cs-grade" onSubmit={salvar}>
          <label>Plano<select value={f.plano} onChange={(e) => { const p = PLANOS.find((x) => x.v === e.target.value); setF({ ...f, plano: e.target.value, valor_mensal: String(p?.sugerido ?? 0), implantacao: e.target.value === 'plataforma' ? '9900' : e.target.value === 'posvenda' ? '0' : '2500' }); }}>{PLANOS.map((p) => <option key={p.v} value={p.v}>{p.r}</option>)}</select></label>
          {f.plano !== 'plataforma' && <label>Empreendimento<select value={f.sistema_empreendimento_id} onChange={(e) => setF({ ...f, sistema_empreendimento_id: e.target.value })}><option value="">(ainda não existe no sistema)</option>{emps.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>}
          {f.plano !== 'plataforma' && !f.sistema_empreendimento_id && <label>Nome do empreendimento<input value={f.empreendimento_nome} onChange={(e) => setF({ ...f, empreendimento_nome: e.target.value })} /></label>}
          <label>Mensalidade (R$)<input value={f.valor_mensal} onChange={(e) => setF({ ...f, valor_mensal: e.target.value })} /></label>
          <label>Desconto (%)<input value={f.desconto_pct} onChange={(e) => setF({ ...f, desconto_pct: e.target.value })} /></label>
          <label>Implantação (R$)<input value={f.implantacao} onChange={(e) => setF({ ...f, implantacao: e.target.value })} /></label>
          <label>Início<input type="date" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value })} /></label>
          <label>Vigência (meses)<input value={f.vigencia_meses} onChange={(e) => setF({ ...f, vigencia_meses: e.target.value })} /></label>
          <label>Situação<select value={f.situacao} onChange={(e) => setF({ ...f, situacao: e.target.value })}><option value="proposta">Proposta</option><option value="ativo">Ativo</option></select></label>
          <label className="cs-largo">Observações<input value={f.observacoes} onChange={(e) => setF({ ...f, observacoes: e.target.value })} /></label>
          {erro && <p className="erro">{erro}</p>}
          <div className="acoes-linha"><button className="botao principal">Salvar contrato</button><button type="button" className="botao" onClick={() => setNovo(false)}>Cancelar</button></div>
        </form>)}
    </div>
  );
}

// ------------------------------------------------------------------ Empreendimentos (de todos os clientes)
function Empreendimentos({ papel, resumo, recarregar }: { papel: Papel; resumo: Resumo | null; recarregar: () => Promise<void> }) {
  const [erro, setErro] = useState('');
  if (!resumo) return <p>Carregando o sistema…</p>;
  const nomeInc = (id: string) => resumo.incorporadoras.find((i) => i.id === id)?.nome ?? '—';
  const admin = papel === 'admin';
  const plano = async (e: EmpSistema, p: string) => { setErro(''); const r = await apiConsole('plano', { empreendimento_id: e.id, plano: p }); if (r.erro) setErro(r.erro); void recarregar(); };
  const ativar = async (e: EmpSistema) => { setErro(''); const r = await apiConsole('ativar', { empreendimento_id: e.id, ativo: !e.ativo }); if (r.erro) setErro(r.erro); void recarregar(); };
  return (
    <>
      <div className="cs-topo"><h1>Empreendimentos</h1><button className="botao" onClick={() => recarregar()}><RefreshCw size={14} /> Atualizar</button></div>
      {erro && <p className="erro">{erro}</p>}
      {!resumo.empreendimentos.length ? <p className="vazio">Nenhum empreendimento no sistema.</p> : (
        <table className="tabela compacta">
          <thead><tr><th>Incorporadora</th><th>Empreendimento</th><th>Tipo</th><th>Plano</th><th>Unidades</th><th>Vendidas</th><th>Pastas no mês</th><th>Situação</th></tr></thead>
          <tbody>{resumo.empreendimentos.map((e) => (
            <tr key={e.id}>
              <td>{nomeInc(e.incorporadora_id)}</td><td><b>{e.nome}</b> <small>({e.sigla})</small></td><td>{e.tipo === 'horizontal' ? 'Loteamento' : 'Vertical'}</td>
              <td>{admin ? <select value={e.plano} onChange={(x) => plano(e, x.target.value)}>{PLANOS.filter((p) => ['essencial', 'comercial', 'completo'].includes(p.v)).map((p) => <option key={p.v} value={p.v}>{p.r}</option>)}</select> : nomePlano(e.plano)}</td>
              <td>{e.unidades}</td><td>{e.vendidas}</td><td>{e.pastas_mes}</td>
              <td>{admin ? <button className="botao pequeno" onClick={() => ativar(e)}>{e.ativo ? 'Ativo · desativar' : 'Inativo · ativar'}</button> : e.ativo ? 'Ativo' : 'Inativo'}</td>
            </tr>))}</tbody>
        </table>)}
    </>
  );
}

// ------------------------------------------------------------------ Módulos (contrato em três camadas)
function Modulos({ papel, resumo, recarregar }: { papel: Papel; resumo: Resumo | null; recarregar: () => Promise<void> }) {
  const [incId, setIncId] = useState(''); const [erro, setErro] = useState(''); const [ocupado, setOcupado] = useState(false);
  useEffect(() => { if (!incId && resumo?.incorporadoras.length) setIncId(resumo.incorporadoras[0].id); }, [resumo, incId]);
  if (!resumo) return <p>Carregando o sistema…</p>;
  const admin = papel === 'admin';
  const emps = resumo.empreendimentos.filter((e) => e.incorporadora_id === incId);
  const inc = resumo.incorporadoras.find((i) => i.id === incId);
  const ajuste = (emp: string | null, mod: string) => resumo.ajustes.find((a) => a.incorporadora_id === incId && (a.empreendimento_id ?? null) === emp && a.modulo === mod);
  const mudar = async (emp: string | null, mod: string, v: string) => {
    setErro(''); setOcupado(true);
    const r = await apiConsole('modulo', { incorporadora_id: incId, empreendimento_id: emp, modulo: mod, ligado: v === 'sim' ? true : v === 'nao' ? false : null });
    if (r.erro) setErro(r.erro);
    await recarregar(); setOcupado(false);
  };
  const seletor = (emp: string | null, mod: string, padrao: string) => {
    const a = ajuste(emp, mod); const v = a ? (a.ligado ? 'sim' : 'nao') : '';
    return admin
      ? <select value={v} disabled={ocupado} onChange={(e) => mudar(emp, mod, e.target.value)}><option value="">{padrao}</option><option value="sim">Ligado</option><option value="nao">Desligado</option></select>
      : <span>{v === 'sim' ? 'Ligado' : v === 'nao' ? 'Desligado' : padrao}</span>;
  };
  const modsEmp = resumo.modulos.filter((m) => m.nivel === 'empreendimento');
  const modsInc = resumo.modulos.filter((m) => m.nivel === 'incorporadora');
  return (
    <>
      <div className="cs-topo"><h1>Módulos</h1>
        <select value={incId} onChange={(e) => setIncId(e.target.value)}>{resumo.incorporadoras.map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}</select></div>
      <p className="dica">Vale o mais específico: ajuste do empreendimento, depois o da incorporadora, depois o plano. ✓ = o que a incorporadora vê hoje. Um módulo desligado some do sistema dela.</p>
      {erro && <p className="erro">{erro}</p>}
      <div className="cartao">
        <h3>Plataforma da incorporadora</h3>
        <table className="tabela compacta"><thead><tr><th>Módulo</th><th>Hoje</th><th>Ajuste</th></tr></thead>
          <tbody>{modsInc.map((m) => <tr key={m.codigo}><td>{m.nome}</td><td>{inc?.modulos.includes(m.codigo) ? '✓' : '—'}</td><td>{seletor(null, m.codigo, 'Pela plataforma')}</td></tr>)}</tbody></table>
      </div>
      <div className="cartao cs-rolagem">
        <h3>Por empreendimento</h3>
        {!emps.length ? <p className="vazio">Esta incorporadora ainda não tem empreendimentos.</p> : (
          <table className="tabela compacta cs-matriz">
            <thead><tr><th>Módulo</th><th>Toda a incorporadora</th>{emps.map((e) => <th key={e.id}>{e.nome}<small className="bloco">{nomePlano(e.plano)}</small></th>)}</tr></thead>
            <tbody>{modsEmp.map((m) => (
              <tr key={m.codigo}><td>{m.nome}</td><td>{seletor(null, m.codigo, 'Pelo plano')}</td>
                {emps.map((e) => <td key={e.id}><span className="cs-efetivo">{e.modulos.includes(m.codigo) ? '✓' : '—'}</span> {seletor(e.id, m.codigo, 'Padrão')}</td>)}</tr>))}</tbody>
          </table>)}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Briefings
function Briefings({ papel, resumo, novo, recarregarSistema }: { papel: Papel; resumo: Resumo | null; novo: () => void; recarregarSistema: () => Promise<void> }) {
  const [lista, setLista] = useState<(Briefing & { clientes?: { nome: string } })[] | null>(null);
  const [aberto, setAberto] = useState<Briefing | null>(null);
  const carregar = useCallback(() => { cs.from('briefings').select('*, clientes(nome)').order('criado_em', { ascending: false }).then(({ data }) => setLista((data as typeof lista) ?? [])); }, []);
  useEffect(carregar, [carregar]);
  if (aberto) return <EditorBriefing papel={papel} briefing={aberto} resumo={resumo} aoSair={() => { setAberto(null); carregar(); void recarregarSistema(); }} />;
  const mudarDemanda = async (b: Briefing, s: string) => { await cs.from('briefings').update({ demanda_status: s || null }).eq('id', b.id); carregar(); };
  return (
    <>
      <div className="cs-topo"><h1>Briefings</h1>{papel !== 'leitura' && <button className="botao principal" onClick={novo}><Plus size={16} /> Novo briefing</button>}</div>
      <p className="dica">O briefing cria o empreendimento direto no sistema (inativo, para conferir). O que for sob medida vira uma demanda, com um resumo pronto para o Claude ou um desenvolvedor.</p>
      {lista === null ? <p>Carregando…</p> : !lista.length ? <p className="vazio">Nenhum briefing.</p> : (
        <table className="tabela compacta cs-clicavel">
          <thead><tr><th>Cliente</th><th>Empreendimento</th><th>Situação</th><th>Demanda sob medida</th><th>Criado</th></tr></thead>
          <tbody>{lista.map((b) => (
            <tr key={b.id} onClick={() => setAberto(b)}>
              <td>{b.clientes?.nome ?? '—'}</td><td><b>{b.nome}</b></td><td>{b.status === 'criado' ? 'Criado no sistema' : 'Rascunho'}</td>
              <td onClick={(e) => e.stopPropagation()}>{b.demanda ? (papel !== 'leitura'
                ? <select value={b.demanda_status ?? ''} onChange={(e) => mudarDemanda(b, e.target.value)}><option value="aberta">Aberta</option><option value="em_andamento">Em andamento</option><option value="entregue">Entregue</option></select>
                : (b.demanda_status ?? '—')) : '—'}</td>
              <td>{dataBR(b.criado_em)} <small>{b.criado_por}</small></td>
            </tr>))}</tbody>
        </table>)}
    </>
  );
}

function resumoParaClaude(nome: string, cliente: string, d: DadosBriefing, demanda: string) {
  const l: string[] = [`Empreendimento: ${nome} (${cliente})`, `Endereço: ${d.slug ?? '—'} · Sigla: ${d.sigla ?? '—'} · Tipo: ${d.tipo === 'horizontal' ? 'loteamento' : 'vertical'} · Plano: ${nomePlano(d.plano)}`];
  if (d.cidade || d.endereco) l.push(`Local: ${[d.endereco, d.cidade].filter(Boolean).join(', ')}`);
  if (d.lancamento || d.entrega) l.push(`Lançamento: ${dataBR(d.lancamento)} · Entrega: ${dataBR(d.entrega)}`);
  if (d.tipo !== 'horizontal' && d.predio) {
    l.push(`Prédio: andares ${d.predio.primeiro ?? '?'} a ${d.predio.ultimo ?? '?'}, ${d.predio.por_andar ?? '?'} por andar`);
    (d.predio.finais ?? []).forEach((f, i) => l.push(`  Final ${String(i + 1).padStart(2, '0')}: ${f.area || '?'} m² · ${f.tipologia || '—'}`));
    if (d.estrutura) {
      const fx = faixasDoPredio(d.estrutura);
      l.push(`Pavimentos (de cima para baixo): ${[...fx.topo, 'andares com unidades', ...fx.base].join(' · ')}`);
      (d.estrutura.lazer_parcial ?? []).forEach((p) => l.push(`  Lazer parcial no ${p.andar}º: ${p.unidades} unidades`));
    }
  }
  if (d.tipo === 'horizontal' && d.quadras) l.push(`Quadras e lotes: ${d.quadras}`);
  if (d.tabelas) l.push(`Tabelas de venda previstas: ${d.tabelas}`);
  if (d.captacoes) l.push(`Captações: ${d.captacoes}`);
  l.push(`Pix do sinal obrigatório: ${d.pix_obrigatorio === false ? 'não' : 'sim'}`);
  if (d.aprovacao) l.push(`Aprovação de propostas: ${d.aprovacao}`);
  if (d.imobiliarias) l.push(`Imobiliárias iniciais: ${d.imobiliarias}`);
  if (d.cores) l.push(`Marca e cores: ${d.cores}`);
  if (d.minuta) l.push(`Minuta de contrato: ${d.minuta}`);
  if (d.d4sign) l.push(`D4Sign: ${d.d4sign}`);
  if (d.observacoes) l.push(`Observações: ${d.observacoes}`);
  if (demanda) l.push('', `SOB MEDIDA (aplicar): ${demanda}`);
  return l.join('\n');
}

function EditorBriefing({ papel, briefing, clienteId, resumo, aoSair }: { papel: Papel; briefing?: Briefing; clienteId?: string; resumo: Resumo | null; aoSair: () => void }) {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [cid, setCid] = useState(briefing?.cliente_id ?? clienteId ?? '');
  const [nome, setNome] = useState(briefing?.nome ?? '');
  const [d, setD] = useState<DadosBriefing>(briefing?.dados ?? { tipo: 'vertical', pix_obrigatorio: true, predio: { primeiro: 1, ultimo: 10, por_andar: 4, finais: [] } });
  const [demanda, setDemanda] = useState(briefing?.demanda ?? '');
  const [erro, setErro] = useState(''); const [msg, setMsg] = useState(''); const [enviando, setEnviando] = useState(false);
  const criado = briefing?.status === 'criado';
  const edita = papel !== 'leitura' && !criado;
  useEffect(() => { cs.from('clientes').select('*').order('nome').then(({ data }) => setClientes((data as Cliente[]) ?? [])); }, []);
  const cliente = clientes.find((c) => c.id === cid);
  useEffect(() => { if (cliente && !d.plano) { const inc = resumo?.incorporadoras.find((i) => i.id === cliente.sistema_incorporadora_id); if (inc) setD((x) => ({ ...x, plano: inc.plano_padrao })); } }, [cliente, resumo, d.plano]);
  const porAndar = Math.max(0, Math.min(30, d.predio?.por_andar ?? 0));
  const finais = useMemo(() => Array.from({ length: porAndar }, (_, i) => d.predio?.finais?.[i] ?? { area: '', tipologia: '' }), [porAndar, d.predio?.finais]);
  const setPredio = (p: Partial<NonNullable<DadosBriefing['predio']>>) => setD({ ...d, predio: { ...d.predio, ...p } });
  const setFinal = (i: number, k: 'area' | 'tipologia', v: string) => { const f = [...finais]; f[i] = { ...f[i], [k]: v }; setPredio({ finais: f }); };
  const andaresPredio = (d.predio?.ultimo ?? 0) >= (d.predio?.primeiro ?? 1) ? ((d.predio?.ultimo ?? 0) - (d.predio?.primeiro ?? 0) + 1) : 0;
  const parciais = (d.estrutura?.lazer_parcial ?? []).filter((l, i, a) => l.andar >= (d.predio?.primeiro ?? 0) && l.andar <= (d.predio?.ultimo ?? -1) && a.findIndex((x) => x.andar === l.andar) === i);
  const total = andaresPredio * porAndar - parciais.reduce((s, l) => s + Math.max(0, porAndar - Math.min(porAndar, l.unidades)), 0);

  const gravar = async (status: 'rascunho' | 'criado', sistemaId?: string) => {
    const linha = { cliente_id: cid, nome: nome.trim(), dados: d, status, demanda: demanda.trim() || null,
      demanda_status: demanda.trim() ? (briefing?.demanda_status ?? 'aberta') : null, ...(sistemaId ? { sistema_empreendimento_id: sistemaId } : {}) };
    return briefing ? cs.from('briefings').update(linha).eq('id', briefing.id) : cs.from('briefings').insert(linha);
  };
  const salvarRascunho = async () => {
    setErro(''); if (!cid || !nome.trim()) { setErro('Escolha o cliente e dê um nome ao empreendimento.'); return; }
    const { error } = await gravar('rascunho'); if (error) setErro('Não foi possível salvar.'); else aoSair();
  };
  const criarNoSistema = async () => {
    setErro(''); setMsg('');
    if (!cliente?.sistema_incorporadora_id) { setErro('Ative o cliente no sistema antes (na ficha do cliente).'); return; }
    if (!nome.trim() || !d.slug || !d.sigla) { setErro('Preencha nome, endereço e sigla.'); return; }
    setEnviando(true);
    const dados = { nome: nome.trim(), slug: d.slug, sigla: d.sigla, tipo: d.tipo ?? 'vertical', plano: d.plano,
      predio: d.tipo === 'horizontal' ? undefined : { primeiro: d.predio?.primeiro, ultimo: d.predio?.ultimo, por_andar: porAndar, finais }, estrutura: d.tipo === 'horizontal' ? undefined : (d.estrutura ?? ESTRUTURA_NOVA) };
    const r = await apiConsole<{ id: string }>('empreendimento', { incorporadora_id: cliente.sistema_incorporadora_id, dados });
    if (r.erro) { setErro(r.erro); setEnviando(false); return; }
    const { error } = await gravar('criado', r.id);
    setEnviando(false);
    if (error) setErro('O empreendimento foi criado no sistema, mas o briefing não foi salvo. Salve de novo.');
    else { setMsg('Empreendimento criado no sistema (inativo). Confira e ative em Empreendimentos.'); setTimeout(aoSair, 1500); }
  };
  const texto = resumoParaClaude(nome || '(sem nome)', cliente?.nome ?? '—', d, demanda);
  const inp = (rotulo: string, k: keyof DadosBriefing, tipo = 'text', dica?: string) => (
    <label>{rotulo}<input type={tipo} value={(d[k] as string) ?? ''} disabled={!edita} placeholder={dica} onChange={(e) => setD({ ...d, [k]: e.target.value })} /></label>);

  return (
    <>
      <button className="botao-link" onClick={aoSair}><ArrowLeft size={14} /> Briefings</button>
      <div className="cs-topo"><h1>{briefing ? briefing.nome : 'Novo briefing'}</h1>{criado && <span className="cs-sit cs-sit-ativo">Criado no sistema</span>}</div>
      {msg && <p className="ok">{msg}</p>}{erro && <p className="erro">{erro}</p>}
      <div className="cartao cs-form cs-grade">
        <h3>Identificação</h3>
        <label>Cliente<select value={cid} disabled={!edita} onChange={(e) => setCid(e.target.value)}><option value="">Escolha</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.sistema_incorporadora_id ? '' : ' (não ativado)'}</option>)}</select></label>
        <label>Nome do empreendimento<input value={nome} disabled={!edita} onChange={(e) => { setNome(e.target.value); if (!briefing) setD({ ...d, slug: slugDe(e.target.value).slice(0, 40) }); }} /></label>
        <label>Endereço (na URL)<input value={d.slug ?? ''} disabled={!edita} onChange={(e) => setD({ ...d, slug: slugDe(e.target.value) })} /></label>
        <label>Sigla (códigos)<input value={d.sigla ?? ''} maxLength={6} disabled={!edita} onChange={(e) => setD({ ...d, sigla: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} /></label>
        <label>Tipo<select value={d.tipo ?? 'vertical'} disabled={!edita} onChange={(e) => setD({ ...d, tipo: e.target.value as 'vertical' | 'horizontal' })}><option value="vertical">Vertical (prédio)</option><option value="horizontal">Horizontal (loteamento)</option></select></label>
        <label>Plano<select value={d.plano ?? ''} disabled={!edita} onChange={(e) => setD({ ...d, plano: e.target.value })}><option value="">Padrão da incorporadora</option>{PLANOS.filter((p) => ['essencial', 'comercial', 'completo'].includes(p.v)).map((p) => <option key={p.v} value={p.v}>{p.r}</option>)}</select></label>
        {inp('Cidade', 'cidade')}{inp('Endereço da obra', 'endereco')}{inp('Previsão de lançamento', 'lancamento', 'date')}{inp('Previsão de entrega', 'entrega', 'date')}
      </div>

      {d.tipo !== 'horizontal' ? (
        <div className="cartao cs-form">
          <h3>Prédio <small className="sub">{total} unidades</small></h3>
          <div className="cs-grade">
            <label>Primeiro andar com unidades<input type="number" value={d.predio?.primeiro ?? ''} disabled={!edita} onChange={(e) => setPredio({ primeiro: Number(e.target.value) })} /></label>
            <label>Último andar<input type="number" value={d.predio?.ultimo ?? ''} disabled={!edita} onChange={(e) => setPredio({ ultimo: Number(e.target.value) })} /></label>
            <label>Unidades por andar<input type="number" min={1} max={30} value={d.predio?.por_andar ?? ''} disabled={!edita} onChange={(e) => setPredio({ por_andar: Number(e.target.value) })} /></label>
          </div>
          {!!porAndar && <table className="tabela compacta"><thead><tr><th>Final</th><th>Área privativa (m²)</th><th>Tipologia</th></tr></thead>
            <tbody>{finais.map((f, i) => <tr key={i}><td>{String(i + 1).padStart(2, '0')}</td>
              <td><input value={f.area ?? ''} disabled={!edita} onChange={(e) => setFinal(i, 'area', e.target.value.replace(',', '.'))} /></td>
              <td><input value={f.tipologia ?? ''} disabled={!edita} placeholder="Studio, 2 quartos…" onChange={(e) => setFinal(i, 'tipologia', e.target.value)} /></td></tr>)}</tbody></table>}
          <p className="dica">As unidades são criadas como 101, 102… (andar + final). Andares diferentes, coberturas e lojas são ajustados depois, no sistema.</p>
          <h3>Estrutura do prédio</h3>
          <CamposEstrutura valor={d.estrutura ?? ESTRUTURA_NOVA} aoMudar={(e) => setD({ ...d, estrutura: e })} desativado={!edita} porAndar={porAndar} />
        </div>
      ) : (
        <div className="cartao cs-form">
          <h3>Loteamento</h3>
          <label className="cs-largo">Quadras e lotes<textarea value={d.quadras ?? ''} disabled={!edita} placeholder="Ex.: 12 quadras, 391 lotes, de 250 a 600 m²" onChange={(e) => setD({ ...d, quadras: e.target.value })} /></label>
          <p className="dica">Os lotes entram pela planta de implantação, no passo Implantação do sistema.</p>
        </div>
      )}

      <div className="cartao cs-form cs-grade">
        <h3>Comercial, marca e contrato</h3>
        {inp('Tabelas de venda previstas', 'tabelas', 'text', 'Ex.: 3 tabelas até a entrega')}
        {inp('Captações (séries)', 'captacoes', 'text', 'Ex.: Série 1 com 30% das unidades')}
        <label>Pix do sinal obrigatório<select value={d.pix_obrigatorio === false ? 'nao' : 'sim'} disabled={!edita} onChange={(e) => setD({ ...d, pix_obrigatorio: e.target.value === 'sim' })}><option value="sim">Sim</option><option value="nao">Não</option></select></label>
        {inp('Quem aprova propostas', 'aprovacao', 'text', 'Ex.: automática ≥100%, secretaria ≥98%')}
        {inp('Imobiliárias iniciais', 'imobiliarias')}
        {inp('Marca e cores', 'cores', 'text', 'Logo enviado por e-mail, cores #…')}
        {inp('Minuta de contrato', 'minuta', 'text', 'Onde está o arquivo da minuta')}
        {inp('Conta D4Sign', 'd4sign', 'text', 'Da incorporadora; chaves vão como segredo')}
        <label className="cs-largo">Observações<textarea value={d.observacoes ?? ''} disabled={!edita} onChange={(e) => setD({ ...d, observacoes: e.target.value })} /></label>
        <label className="cs-largo">O que é sob medida (vira demanda)<textarea value={demanda} disabled={!edita} placeholder="Ex.: modelar a minuta da incorporadora; regra de comissão diferente…" onChange={(e) => setDemanda(e.target.value)} /></label>
      </div>

      <div className="cartao">
        <div className="cs-topo"><h3>Resumo para o Claude ou para o desenvolvedor</h3><button className="botao pequeno" onClick={() => navigator.clipboard.writeText(texto)}><Copy size={14} /> Copiar</button></div>
        <pre className="cs-pre">{texto}</pre>
      </div>

      {edita && <div className="acoes-linha">
        <button className="botao" onClick={salvarRascunho}>Salvar rascunho</button>
        <button className="botao principal" disabled={enviando} onClick={criarNoSistema}>{enviando ? 'Criando…' : 'Criar no sistema'}</button>
      </div>}
    </>
  );
}

// ------------------------------------------------------------------ Contratos (todos)
function Contratos() {
  const [lista, setLista] = useState<(Contrato & { clientes?: { nome: string } })[] | null>(null);
  useEffect(() => { cs.from('contratos').select('*, clientes(nome)').order('criado_em', { ascending: false }).then(({ data }) => setLista((data as typeof lista) ?? [])); }, []);
  if (lista === null) return <p>Carregando…</p>;
  const ativos = lista.filter((c) => c.situacao === 'ativo');
  const mensal = ativos.reduce((s, c) => s + c.valor_mensal * (1 - c.desconto_pct / 100), 0);
  const propostas = lista.filter((c) => c.situacao === 'proposta').reduce((s, c) => s + c.valor_mensal * (1 - c.desconto_pct / 100), 0);
  return (
    <>
      <div className="cs-topo"><h1>Contratos e planos</h1></div>
      <div className="kpis">
        <div className="kpi"><span className="kpi-rotulo">Mensalidade ativa</span><span className="kpi-valor">{brl(mensal)}</span><span className="kpi-detalhe">{ativos.length} contrato(s)</span></div>
        <div className="kpi"><span className="kpi-rotulo">Por ano</span><span className="kpi-valor">{brl(mensal * 12)}</span></div>
        <div className="kpi"><span className="kpi-rotulo">Em proposta</span><span className="kpi-valor">{brl(propostas)}</span><span className="kpi-detalhe">por mês, se fecharem</span></div>
      </div>
      {!lista.length ? <p className="vazio">Nenhum contrato. Cadastre na ficha do cliente.</p> : (
        <table className="tabela compacta">
          <thead><tr><th>Cliente</th><th>Plano</th><th>Empreendimento</th><th>Mensal</th><th>Desconto</th><th>Implantação</th><th>Início</th><th>Situação</th></tr></thead>
          <tbody>{lista.map((c) => <tr key={c.id}><td>{c.clientes?.nome}</td><td>{nomePlano(c.plano)}</td><td>{c.empreendimento_nome ?? '—'}</td><td>{brl(c.valor_mensal)}</td><td>{c.desconto_pct}%</td><td>{brl(c.implantacao)}</td><td>{dataBR(c.inicio)}</td><td>{c.situacao}</td></tr>)}</tbody>
        </table>)}
    </>
  );
}

// ------------------------------------------------------------------ Equipe
function Equipe() {
  const [lista, setLista] = useState<Membro[]>([]);
  const [f, setF] = useState({ email: '', nome: '', papel: 'comercial' as Papel }); const [erro, setErro] = useState('');
  const carregar = useCallback(() => { cs.from('equipe').select('*').order('nome').then(({ data }) => setLista((data as Membro[]) ?? [])); }, []);
  useEffect(carregar, [carregar]);
  const adicionar = async (e: FormEvent) => {
    e.preventDefault(); setErro('');
    const { error } = await cs.from('equipe').insert({ ...f, email: f.email.trim().toLowerCase() });
    if (error) setErro('Não foi possível adicionar (o e-mail já está na equipe?).'); else { setF({ email: '', nome: '', papel: 'comercial' }); carregar(); }
  };
  const mudar = async (m: Membro, mud: Partial<Membro>) => { await cs.from('equipe').update(mud).eq('email', m.email); carregar(); };
  return (
    <>
      <div className="cs-topo"><h1>Equipe</h1></div>
      <p className="dica">Quem entra no Console. O login (e-mail e senha) é criado no Supabase, no projeto “console” › Authentication › Users; aqui você define o perfil.</p>
      <table className="tabela compacta">
        <thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Situação</th></tr></thead>
        <tbody>{lista.map((m) => <tr key={m.email}><td>{m.nome}</td><td>{m.email}</td>
          <td><select value={m.papel} onChange={(e) => mudar(m, { papel: e.target.value as Papel })}>{(Object.keys(PAPEL_NOME) as Papel[]).map((p) => <option key={p} value={p}>{PAPEL_NOME[p]}</option>)}</select></td>
          <td><button className="botao pequeno" onClick={() => mudar(m, { ativo: !m.ativo })}>{m.ativo ? 'Ativo · desativar' : 'Inativo · reativar'}</button></td></tr>)}</tbody>
      </table>
      <form className="cartao cs-form cs-grade" onSubmit={adicionar}>
        <h3>Adicionar à equipe</h3>
        <label>Nome<input value={f.nome} required onChange={(e) => setF({ ...f, nome: e.target.value })} /></label>
        <label>E-mail<input type="email" value={f.email} required onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <label>Perfil<select value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value as Papel })}>{(Object.keys(PAPEL_NOME) as Papel[]).map((p) => <option key={p} value={p}>{PAPEL_NOME[p]}</option>)}</select></label>
        {erro && <p className="erro">{erro}</p>}
        <div className="acoes-linha"><button className="botao principal">Adicionar</button></div>
      </form>
    </>
  );
}
