// =====================================================================
// Sugestões de melhoria (073): qualquer usuário envia (Melhoria, Erro, Dúvida)
// e acompanha as suas como ticket (Nova → Em análise → Feita).
// Só o responsável pelas sugestões vê todas e responde.
// =====================================================================
import { useCallback, useEffect, useState, type ClipboardEvent, type FormEvent } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { supabase, formatarDataHora } from './dados';
import { useDialogos } from './ui';
import type { Perfil } from './util';

export type StatusSugestao = 'nova' | 'em_analise' | 'feita';
type TipoSugestao = 'melhoria' | 'erro' | 'duvida';

interface Sugestao {
  id: string; numero: number; criada_em: string; autor_id: string | null; autor_nome: string | null; autor_papel: string | null;
  imobiliaria_nome: string | null; tipo: TipoSugestao; texto: string; tela: string | null; print_caminho: string | null;
  status: StatusSugestao; resposta: string | null; respondida_em: string | null; em_analise_em: string | null; feita_em: string | null; autor_viu: boolean;
}

const TIPOS: { v: TipoSugestao; r: string }[] = [{ v: 'melhoria', r: 'Melhoria' }, { v: 'erro', r: 'Erro' }, { v: 'duvida', r: 'Dúvida' }];
export const STATUS_SUGESTAO: { v: StatusSugestao; r: string }[] = [{ v: 'nova', r: 'Nova' }, { v: 'em_analise', r: 'Em análise' }, { v: 'feita', r: 'Feita' }];
const PAPEL: Record<string, string> = { admin: 'administrador', vendas: 'Sec. Vendas', imobiliaria: 'imobiliária', corretor: 'corretor', recepcao: 'recepção' };
const rotuloTipo = (t: TipoSugestao) => TIPOS.find((x) => x.v === t)?.r ?? t;
const rotuloStatus = (s: StatusSugestao) => STATUS_SUGESTAO.find((x) => x.v === s)?.r ?? s;

/** Quantas sugestões pedem atenção: para o responsável, as novas; para os demais, as próprias com resposta não vista. */
export function useAvisoSugestoes(perfil: Perfil | null, responsavel: boolean, rota: string) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!perfil) return;
    let vivo = true;
    const q = supabase.from('sugestoes').select('id', { count: 'exact', head: true });
    (responsavel ? q.eq('status', 'nova') : q.eq('autor_id', perfil.user_id).eq('autor_viu', false))
      .then(({ count }) => { if (vivo) setN(count ?? 0); });
    return () => { vivo = false; };
  }, [perfil, responsavel, rota]);
  return n;
}

/** Diálogo "Sugerir melhoria": abre por cima da tela atual, que vai junto na sugestão. */
export function NovaSugestao({ tela, aoFechar }: { tela: string; aoFechar: (enviada: boolean) => void }) {
  const { avisar } = useDialogos();
  const [tipo, setTipo] = useState<TipoSugestao>('melhoria');
  const [texto, setTexto] = useState('');
  const [print, setPrint] = useState<File | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (!print) { setPrevia(null); return; }
    const u = URL.createObjectURL(print); setPrevia(u);
    return () => URL.revokeObjectURL(u);
  }, [print]);

  const escolher = (f: File | null | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { setErro('O print precisa ser uma imagem (PNG, JPG ou WEBP).'); return; }
    if (f.size > 10 * 1024 * 1024) { setErro('O print pode ter até 10 MB.'); return; }
    setErro(''); setPrint(f);
  };
  const colar = (e: ClipboardEvent) => {
    const item = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'));
    if (item) { e.preventDefault(); escolher(item.getAsFile()); }
  };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (texto.trim().length < 5) { setErro('Escreva a sua sugestão.'); return; }
    setEnviando(true); setErro('');
    let caminho: string | null = null;
    if (print) {
      const { data: s } = await supabase.auth.getUser();
      const ext = print.type.split('/')[1] === 'jpeg' ? 'jpg' : print.type.split('/')[1];
      caminho = `${s.user?.id}/${crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from('sugestoes').upload(caminho, print, { contentType: print.type });
      if (up.error) { setEnviando(false); setErro('Não foi possível enviar o print. Tente de novo ou envie sem ele.'); return; }
    }
    const { error } = await supabase.from('sugestoes').insert({ tipo, texto: texto.trim(), tela: tela.slice(0, 120), print_caminho: caminho });
    setEnviando(false);
    if (error) { setErro('Não foi possível enviar a sugestão. Tente de novo.'); return; }
    avisar('Sugestão enviada. Acompanhe em Sugestões.');
    aoFechar(true);
  };

  return (
    <div className="fundo-dialogo" onClick={() => aoFechar(false)}>
      <form className="dialogo sugestao-dialogo" role="dialog" aria-modal="true" aria-labelledby="sug-titulo" onClick={(e) => e.stopPropagation()} onSubmit={enviar} onPaste={colar}>
        <h2 id="sug-titulo">Sugerir melhoria</h2>
        <div className="sugestao-tipos" role="radiogroup" aria-label="Tipo">
          {TIPOS.map((t) => (
            <button key={t.v} type="button" role="radio" aria-checked={tipo === t.v} className={tipo === t.v ? 'ativo' : ''} onClick={() => setTipo(t.v)}>{t.r}</button>
          ))}
        </div>
        <label className="sugestao-texto">
          {tipo === 'erro' ? 'O que aconteceu?' : tipo === 'duvida' ? 'Qual é a sua dúvida?' : 'O que você sugere?'}
          <textarea rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={4000} autoFocus
            placeholder={tipo === 'erro' ? 'Ao anexar o RG pelo celular, fica carregando e não termina.' : 'Na proposta, mostrar a parcela já com o INCC estimado.'} />
        </label>
        {previa ? (
          <div className="sugestao-previa">
            <img src={previa} alt="Print anexado" />
            <button type="button" className="icone-botao" onClick={() => setPrint(null)} aria-label="Tirar o print"><X size={16} /></button>
          </div>
        ) : (
          <label className="sugestao-print">
            <ImagePlus size={16} aria-hidden="true" /> Anexar print (ou cole com Ctrl+V)
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => escolher(e.target.files?.[0])} hidden />
          </label>
        )}
        <p className="dica">Vai junto: a tela em que você está ({tela}), o seu nome e a sua imobiliária.</p>
        {erro && <p className="erro">{erro}</p>}
        <div className="dialogo-acoes">
          <button type="button" className="botao" onClick={() => aoFechar(false)}>Cancelar</button>
          <button className="botao principal" disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar sugestão'}</button>
        </div>
      </form>
    </div>
  );
}

/** Página Sugestões: "Minhas sugestões" para todos; "Recebidas" só para o responsável. */
export function PaginaSugestoes({ perfil, responsavel, aoSugerir }: { perfil: Perfil; responsavel: boolean; aoSugerir: () => void }) {
  const [aba, setAba] = useState<'recebidas' | 'minhas'>(responsavel ? 'recebidas' : 'minhas');
  const [status, setStatus] = useState<StatusSugestao>('nova');
  const [lista, setLista] = useState<Sugestao[] | null>(null);
  const [versao, setVersao] = useState(0);

  const carregar = useCallback(async () => {
    const { data } = await supabase.from('sugestoes').select('*').order('criada_em', { ascending: false });
    setLista((data as Sugestao[]) ?? []);
  }, []);
  useEffect(() => { carregar(); }, [carregar, versao]);
  // ao abrir as próprias, o aviso de resposta nova some
  useEffect(() => {
    if (aba === 'minhas' && lista?.some((s) => s.autor_id === perfil.user_id && !s.autor_viu)) supabase.rpc('marcar_sugestoes_vistas').then(() => undefined);
  }, [aba, lista, perfil.user_id]);
  useEffect(() => { setAba(responsavel ? 'recebidas' : 'minhas'); }, [responsavel]);

  const minhas = (lista ?? []).filter((s) => s.autor_id === perfil.user_id);
  const recebidas = (lista ?? []).filter((s) => s.status === status);
  const mostrar = aba === 'minhas' ? minhas : recebidas;

  return (
    <section className="secao">
      <div className="secao-topo">
        <h2>Sugestões</h2>
        <div className="botoes"><button className="botao principal" onClick={aoSugerir}>Sugerir melhoria</button></div>
      </div>
      {responsavel && (
        <div className="abas" role="tablist">
          <button role="tab" aria-selected={aba === 'recebidas'} className={aba === 'recebidas' ? 'ativa' : ''} onClick={() => setAba('recebidas')}>
            Recebidas <span className="contagem">{(lista ?? []).filter((s) => s.status === 'nova').length}</span>
          </button>
          <button role="tab" aria-selected={aba === 'minhas'} className={aba === 'minhas' ? 'ativa' : ''} onClick={() => setAba('minhas')}>
            Minhas sugestões <span className="contagem">{minhas.length}</span>
          </button>
        </div>
      )}
      {responsavel && aba === 'recebidas' && (
        <div className="sugestao-filtro" role="radiogroup" aria-label="Status">
          {STATUS_SUGESTAO.map((s) => (
            <button key={s.v} type="button" role="radio" aria-checked={status === s.v} className={status === s.v ? 'ativo' : ''} onClick={() => setStatus(s.v)}>
              {s.r} <span className="contagem">{(lista ?? []).filter((x) => x.status === s.v).length}</span>
            </button>
          ))}
        </div>
      )}
      {!lista ? <p className="vazio">Carregando…</p>
        : mostrar.length === 0 ? (
          <p className="vazio">{aba === 'minhas'
            ? 'Você ainda não enviou sugestões. Clique em “Sugerir melhoria” para mandar uma ideia, um erro ou uma dúvida.'
            : `Nenhuma sugestão ${rotuloStatus(status).toLowerCase()}.`}</p>
        ) : (
          <ul className="sugestoes-lista">
            {mostrar.map((s) => (
              <CartaoSugestao key={s.id} s={s} responder={responsavel && aba === 'recebidas'} mostrarAutor={responsavel && aba === 'recebidas'}
                aoMudar={() => setVersao((v) => v + 1)} />
            ))}
          </ul>
        )}
    </section>
  );
}

function CartaoSugestao({ s, responder, mostrarAutor, aoMudar }: { s: Sugestao; responder: boolean; mostrarAutor: boolean; aoMudar: () => void }) {
  const { avisar } = useDialogos();
  const [novoStatus, setNovoStatus] = useState<StatusSugestao>(s.status === 'nova' ? 'em_analise' : s.status);
  const [resposta, setResposta] = useState(s.resposta ?? '');
  const [salvando, setSalvando] = useState(false);
  const [editando, setEditando] = useState(false);

  const verPrint = async () => {
    const { data } = await supabase.storage.from('sugestoes').createSignedUrl(s.print_caminho!, 600);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
    else avisar('Não foi possível abrir o print.', 'erro');
  };
  const salvar = async () => {
    setSalvando(true);
    const { error } = await supabase.rpc('responder_sugestao', { p_id: s.id, p_status: novoStatus, p_resposta: resposta });
    setSalvando(false);
    if (error) { avisar('Não foi possível salvar a resposta.', 'erro'); return; }
    avisar(`Sugestão #${s.numero}: ${rotuloStatus(novoStatus)}.`);
    setEditando(false); aoMudar();
  };

  const etapas = [
    `Enviada em ${formatarDataHora(s.criada_em)}`,
    s.em_analise_em && `em análise desde ${formatarDataHora(s.em_analise_em)}`,
    s.feita_em && `feita em ${formatarDataHora(s.feita_em)}`,
  ].filter(Boolean).join(' · ');

  return (
    <li className={`sugestao-cartao${!s.autor_viu && !mostrarAutor ? ' nova-resposta' : ''}`}>
      <div className="sugestao-cabeca">
        <strong>#{s.numero}</strong>
        <span className={`selo sg-${s.tipo}`}>{rotuloTipo(s.tipo)}</span>
        <span className={`selo ss-${s.status}`}>{rotuloStatus(s.status)}</span>
        {mostrarAutor && <span className="sub">{s.autor_nome ?? '—'}{s.autor_papel ? ` · ${PAPEL[s.autor_papel] ?? s.autor_papel}` : ''}{s.imobiliaria_nome ? ` · ${s.imobiliaria_nome}` : ''}</span>}
        {s.tela && <span className="sub">Tela: {s.tela}</span>}
      </div>
      <p className="sugestao-corpo">{s.texto}</p>
      {s.print_caminho && <button type="button" className="botao pequeno" onClick={verPrint}><ImagePlus size={14} aria-hidden="true" /> Ver print</button>}
      <p className="sub sugestao-etapas">{etapas}</p>
      {s.resposta && !editando && (
        <div className="sugestao-resposta">
          <span className="sub">Resposta{s.respondida_em ? ` em ${formatarDataHora(s.respondida_em)}` : ''}{!s.autor_viu && !mostrarAutor ? ' (nova)' : ''}</span>
          <p>{s.resposta}</p>
        </div>
      )}
      {responder && (editando || !s.resposta) && (
        <div className="sugestao-responder">
          <label>Status
            <select value={novoStatus} onChange={(e) => setNovoStatus(e.target.value as StatusSugestao)}>
              {STATUS_SUGESTAO.map((x) => <option key={x.v} value={x.v}>{x.r}</option>)}
            </select>
          </label>
          <label className="largo">Resposta (quem enviou vê em Minhas sugestões)
            <textarea rows={2} value={resposta} onChange={(e) => setResposta(e.target.value)} maxLength={4000} placeholder="Entra na próxima versão. Obrigado pela ideia." />
          </label>
          <div className="botoes-linha">
            {editando && <button type="button" className="botao" onClick={() => setEditando(false)}>Cancelar</button>}
            <button type="button" className="botao principal" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar'}</button>
          </div>
        </div>
      )}
      {responder && s.resposta && !editando && (
        <div className="botoes-linha"><button type="button" className="botao pequeno" onClick={() => setEditando(true)}>Mudar status ou resposta</button></div>
      )}
    </li>
  );
}
