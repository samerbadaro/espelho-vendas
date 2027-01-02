// Envelope único de assinatura da pasta (D4Sign): um PDF só, na ordem Carta Proposta,
// Contrato de Intermediação, Quadro Resumo, Normas e documentos fixos. Montar → conferir prévia →
// assinantes e ordem → enviar → acompanhar → pacote assinado.
import { gestorDaProposta } from './intermediacao';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, Clock, Copy, Download, Eye, FileArchive, Link2, Package, Plus, RefreshCw, Send, Trash2, Upload } from 'lucide-react';
import { supabase, formatarDataHora } from '../dados';
import { useDialogos } from '../ui';
import { formatarTelefone } from '../util';
import type { DadosContrato as Dados } from './leitura';
import { quemAssinaLinha, type LinhaAssinatura } from './pinos';
import { preverFila, textoPrevisao, type SituacaoFila } from './filaD4';

export interface DocEmitido { id: string; numero: number; documento: string; nome: string; versao: number; validacao: string; assinatura: string; cancelado_em: string | null; dados?: { assinaturas?: LinhaAssinatura[] } | null }
interface Fixo { id: string; nome: string; arquivo: string | null; ordem: number }
interface EnvelopeRow {
  id: string; status: 'preparado' | 'enviado' | 'assinado' | 'cancelado'; documentos: { tipo: string; id: string; nome: string; versao?: number; arquivo: string; pagina_inicial?: number }[];
  criado_em: string; criado_por: string | null; enviado_em: string | null; assinado_em: string | null; caminho_assinado: string | null; cancelado_em: string | null;
  /** envio manual pelo painel da D4Sign (075) */
  manual?: boolean; caminho_envio?: string | null; nome_envio?: string | null; d4sign_uuid?: string | null;
}
/** fila de envio automático (082); passo, batimento e interrupcoes: 085 */
interface FilaRow { situacao: 'aguardando' | 'enviando' | 'erro' | 'enviado' | 'retirado'; etapa: string | null; erro: string | null; assinantes: Assinante[]; em_ordem: boolean; mensagem: string | null; passo?: string | null; interrupcoes?: number }
const PASSOS: Record<string, string> = {
  preparando: 'preparando o arquivo', subir: 'subindo o arquivo', aviso: 'ligando o aviso de assinaturas',
  assinantes: 'cadastrando os assinantes', posicoes: 'posicionando as assinaturas', enviar: 'mandando o convite aos assinantes',
};
interface Assinante { id?: number; ordem: number; papel: string; nome: string; email: string; whatsapp: string; canal: 'email' | 'whatsapp'; testemunha?: boolean; assinado?: boolean; assinado_em?: string | null; key_signer?: string | null }

export async function d4(corpo: Record<string, unknown>): Promise<{ erro?: string; url?: string; configurado?: boolean; ambiente?: string; assinados?: number; total?: number; enviado?: boolean; naFila?: boolean; parado?: boolean }> {
  const { data } = await supabase.auth.getSession();
  try {
    const r = await fetch('/api/d4sign', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` }, body: JSON.stringify(corpo) });
    return await r.json();
  } catch { return { erro: 'Sem conexão com o servidor.' }; }
}

const SITUACAO: Record<string, [string, string]> = {
  preparado: ['Montado — conferir e enviar', 'sp-em_analise'], enviado: ['Aguardando assinaturas', 'sp-aguardando_analise'],
  assinado: ['Assinado por todos', 'sp-aprovada'], cancelado: ['Cancelado', 'sp-pendente_correcao'],
};
const ORDEM_DOC: Record<string, number> = { carta_proposta: 0, intermediacao: 1, quadro_resumo: 2, normas: 3 };
const NOME_ESPERADO: Record<string, string> = { carta_proposta: 'Carta Proposta', intermediacao: 'Intermediação Imobiliária', quadro_resumo: 'Quadro Resumo', normas: 'Normas Contratuais' };

export function EnvelopeAssinatura({ pastaId, propostaId, documentos, dados, temConjuge, pj, emp, imobiliariaId, aoMudar, segundo, semIntermediacao = false }: {
  pastaId: string; propostaId: string; documentos: DocEmitido[]; dados: Dados; temConjuge: boolean; pj: boolean; emp: Record<string, string>; imobiliariaId: string | null; aoMudar: () => void;
  /** 2º proponente (outra pasta) e se o cônjuge dele assina */
  segundo?: { dados: Dados; comConjuge: boolean } | null;
  /** contrato sem intermediação: imobiliária e coordenação não assinam */
  semIntermediacao?: boolean;
}) {
  const { avisar, confirmar } = useDialogos();
  const [sit, setSit] = useState<{ configurado: boolean; ambiente?: string } | null>(null);
  const [env, setEnv] = useState<EnvelopeRow | null | undefined>(undefined);
  const [fixos, setFixos] = useState<Fixo[]>([]);
  const [usarFixo, setUsarFixo] = useState<Record<string, boolean>>({});
  const [usarDoc, setUsarDoc] = useState<Record<string, boolean>>({});
  const [lista, setLista] = useState<Assinante[]>([]);
  const [emOrdem, setEmOrdem] = useState(true);
  const [mensagem, setMensagem] = useState('');
  const [ocupado, setOcupado] = useState('');
  const [linkD4, setLinkD4] = useState('');
  const [fila, setFila] = useState<FilaRow | null>(null);
  const [previsao, setPrevisao] = useState('');

  useEffect(() => { d4({ acao: 'situacao' }).then((r) => setSit({ configurado: !!r.configurado, ambiente: r.ambiente })); }, []);

  // documento mais recente (não cancelado) de cada tipo
  const atuais = Object.values(documentos.filter((d) => !d.cancelado_em).reduce<Record<string, DocEmitido>>((acc, d) => {
    if (!acc[d.documento] || acc[d.documento].numero < d.numero) acc[d.documento] = d;
    return acc;
  }, {})).sort((a, b) => (ORDEM_DOC[a.documento] ?? 9) - (ORDEM_DOC[b.documento] ?? 9));

  // sugere uma vez por envelope montado; depois, o que a pessoa digitar não é sobrescrito
  const sugeridoPara = useRef<string | null>(null);
  const filaVista = useRef('');
  const aoMudarRef = useRef(aoMudar); aoMudarRef.current = aoMudar;

  const carregar = useCallback(async () => {
    const [{ data: e }, { data: f }] = await Promise.all([
      supabase.from('envelopes').select('*').eq('proposta_id', propostaId).order('criado_em', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('contrato_anexos_fixos').select('id, nome, arquivo, ordem').eq('ativo', true).order('ordem'),
    ]);
    const envelope = (e as EnvelopeRow) ?? null;
    let fl: FilaRow | null = null;
    if (envelope?.status === 'preparado' && !envelope.manual) {
      const { data } = await supabase.from('envelope_fila').select('*').eq('envelope_id', envelope.id).maybeSingle();
      fl = (data as FilaRow | null) ?? null;
      if (fl && fl.assinantes.length) {
        // o que foi conferido ao enviar vale mais que a sugestão
        sugeridoPara.current = envelope.id;
        if (filaVista.current !== `${envelope.id}:${fl.situacao}`) { setLista(fl.assinantes.map((a) => ({ ...a, whatsapp: a.whatsapp ?? '' }))); setEmOrdem(fl.em_ordem); setMensagem(fl.mensagem ?? ''); }
        filaVista.current = `${envelope.id}:${fl.situacao}`;
      }
      if (fl?.situacao === 'aguardando') {
        const { data: s } = await supabase.rpc('fila_d4sign_situacao');
        const st = s as SituacaoFila | null;
        const pos = (st?.itens ?? []).filter((i) => i.situacao !== 'erro').findIndex((i) => i.envelope === envelope.id) + 1;
        setPrevisao(st && pos ? `${pos}º da fila · previsão: ${textoPrevisao(preverFila(st).get(envelope.id))}` : '');
      }
    }
    setFila(fl);
    setEnv(envelope);
    setFixos((f as Fixo[]) ?? []);
    setUsarFixo((u) => Object.fromEntries(((f as Fixo[]) ?? []).map((x) => [x.id, u[x.id] ?? true])));
    if (envelope && envelope.status !== 'preparado' && envelope.status !== 'cancelado') {
      const { data } = await supabase.from('envelope_assinantes').select('*').eq('envelope_id', envelope.id).order('ordem').order('id');
      setLista(((data as Assinante[]) ?? []).map((a) => ({ ...a, whatsapp: a.whatsapp ?? '' })));
    }
  }, [propostaId]);
  useEffect(() => { carregar(); }, [carregar]);
  // na fila: acompanha sozinho até sair
  const naFila = fila?.situacao === 'aguardando' || fila?.situacao === 'enviando';
  useEffect(() => {
    if (!naFila) return;
    return () => { aoMudarRef.current(); };
  }, [naFila]);
  useEffect(() => {
    if (!naFila) return;
    const t = setInterval(() => { carregar(); }, fila?.situacao === 'enviando' ? 4_000 : 30_000);
    return () => clearInterval(t);
  }, [naFila, fila?.situacao, carregar]);

  // sugestão de assinantes ao montar o envelope
  const sugerir = useCallback(async () => {
    const c = dados.comprador ?? {}, j = dados.conjuge ?? {};
    type Gestor = { nome: string | null; email: string };
    let gestor: Gestor | null = null;
    if (!semIntermediacao && (imobiliariaId || propostaId)) {
      // sempre o gestor da imobiliária (o próprio, se foi ele quem fez a proposta), nunca o corretor
      const { data: pr } = propostaId ? await supabase.from('propostas').select('criado_por_id, imobiliaria_id').eq('id', propostaId).maybeSingle() : { data: null };
      const p0 = pr as { criado_por_id: string | null; imobiliaria_id: string | null } | null;
      gestor = await gestorDaProposta({ criado_por_id: p0?.criado_por_id, imobiliaria_id: imobiliariaId ?? p0?.imobiliaria_id });
    }
    const tel = (t?: string) => (t ? formatarTelefone(t) : '');
    setLista(([
      { ordem: 1, papel: pj ? `Comprador (representante de ${dados.empresa?.razao_social ?? 'empresa'})` : 'Comprador', nome: c.nome ?? '', email: c.email ?? '', whatsapp: tel(c.telefone), canal: 'email' },
      ...(pj && dados.representante2?.nome ? [{ ordem: 2, papel: `2º representante de ${dados.empresa?.razao_social ?? 'empresa'}`, nome: dados.representante2.nome ?? '', email: dados.representante2.email ?? '', whatsapp: tel(dados.representante2.telefone), canal: 'email' as const }] : []),
      ...(temConjuge && !pj ? [{ ordem: 2, papel: segundo ? 'Cônjuge do 1º comprador' : 'Cônjuge', nome: j.nome ?? '', email: j.email ?? '', whatsapp: tel(j.telefone), canal: 'email' as const }] : []),
      ...(segundo && !pj ? [
        { ordem: 2, papel: '2º comprador', nome: segundo.dados.comprador?.nome ?? '', email: segundo.dados.comprador?.email ?? '', whatsapp: tel(segundo.dados.comprador?.telefone), canal: 'email' as const },
        ...(segundo.comConjuge && segundo.dados.conjuge?.nome ? [{ ordem: 2, papel: 'Cônjuge do 2º comprador', nome: segundo.dados.conjuge.nome ?? '', email: segundo.dados.conjuge.email ?? '', whatsapp: tel(segundo.dados.conjuge.telefone), canal: 'email' as const }] : []),
      ] : []),
      ...(semIntermediacao ? [] : [{ ordem: 3, papel: 'Imobiliária', nome: gestor?.nome ?? '', email: gestor?.email ?? '', whatsapp: '', canal: 'email' as const }]),
      ...(!semIntermediacao && emp['coordenacao.signatario_email'] ? [{ ordem: 4, papel: 'Coordenação de vendas', nome: emp['coordenacao.signatario_nome'] || emp['coordenacao.razao_social'] || '', email: emp['coordenacao.signatario_email'], whatsapp: '', canal: 'email' as const }] : []),
      { ordem: 4, papel: 'Incorporadora', nome: emp['vendedora.signatario_nome'] ?? '', email: emp['vendedora.signatario_email'] ?? '', whatsapp: '', canal: 'email' },
      { ordem: 5, papel: 'Testemunha', nome: emp['testemunha1.nome'] ?? '', email: emp['testemunha1.email'] ?? '', whatsapp: '', canal: 'email', testemunha: true },
      { ordem: 6, papel: 'Testemunha', nome: emp['testemunha2.nome'] ?? '', email: emp['testemunha2.email'] ?? '', whatsapp: '', canal: 'email', testemunha: true },
    ] as Assinante[]).map((a, i) => ({ ...a, ordem: i + 1 })));
  }, [dados, temConjuge, pj, emp, imobiliariaId, propostaId, segundo, semIntermediacao]);
  useEffect(() => {
    if (env?.status !== 'preparado' || sugeridoPara.current === env.id) return;
    sugeridoPara.current = env.id;
    sugerir();
  }, [env?.status, env?.id, sugerir]);

  const executar = async (rotulo: string, corpo: Record<string, unknown>, ok?: string) => {
    setOcupado(rotulo);
    const r = await d4(corpo);
    setOcupado('');
    if (r.erro) { avisar(r.erro, 'erro'); return null; }
    if (ok) avisar(ok);
    await carregar(); aoMudar();
    return r;
  };

  if (env === undefined) return null;
  const ativo = env && (env.status === 'preparado' || env.status === 'enviado' || env.status === 'assinado') ? env : null;
  const incluidos = atuais.filter((d) => usarDoc[d.id] ?? true);
  const faltam = Object.keys(NOME_ESPERADO).filter((t) => !(semIntermediacao && t === 'intermediacao') && !atuais.some((d) => d.documento === t));
  const temPrincipal = incluidos.some((d) => d.documento === 'quadro_resumo');
  const pendentes = incluidos.filter((d) => d.validacao !== 'validado');
  const podeMontar = !!sit?.configurado && temPrincipal && !pendentes.length && !ocupado;

  const montar = async () => {
    const fx = fixos.filter((f) => usarFixo[f.id]);
    if (!(await confirmar({ titulo: 'Montar o envelope?', texto: `${incluidos.length + fx.length} documento(s) viram um PDF só, nesta ordem: ${[...incluidos.map((d) => d.nome), ...fx.map((f) => f.nome)].join(' · ')}. Enquanto o envelope estiver ativo, os documentos ficam travados. Ele só vai para a D4Sign quando você enviar para assinatura.`, confirmar: 'Montar envelope' }))) return;
    await executar('Montando o envelope…', { acao: 'criar', pasta: pastaId, proposta: propostaId, contratos: incluidos.map((d) => d.id), fixos: fx.map((f) => f.id) }, 'Envelope montado. Confira a prévia e os assinantes.');
  };

  const montarManual = async () => {
    const fx = fixos.filter((f) => usarFixo[f.id]);
    if (!(await confirmar({ titulo: 'Preparar o envio manual pela D4Sign?', texto: `O sistema junta ${incluidos.length + fx.length} documento(s) num PDF só (${[...incluidos.map((d) => d.nome), ...fx.map((f) => f.nome)].join(' · ')}) para você baixar e enviar pelo painel da D4Sign. Não gasta chamadas da D4Sign. Depois, você vincula o documento enviado aqui.`, confirmar: 'Preparar envio manual' }))) return;
    await executar('Gerando o PDF…', { acao: 'criar', manual: true, pasta: pastaId, proposta: propostaId, contratos: incluidos.map((d) => d.id), fixos: fx.map((f) => f.id) }, 'PDF pronto. Baixe, envie pela D4Sign e vincule aqui.');
  };
  const baixarPdfManual = async () => {
    if (!env?.caminho_envio) return;
    const { data } = await supabase.storage.from('contratos').createSignedUrl(env.caminho_envio, 300, { download: env.nome_envio || 'Envelope.pdf' });
    if (data?.signedUrl) window.location.href = data.signedUrl;
    else avisar('Não foi possível baixar o PDF.', 'erro');
  };
  const copiar = async (texto: string, rotulo: string) => {
    try { await navigator.clipboard.writeText(texto); avisar(`${rotulo} copiado.`); } catch { avisar('Não foi possível copiar. Selecione e copie com Ctrl+C.', 'erro'); }
  };
  const textoAssinantes = () => lista.map((a, i) => `${i + 1}. ${a.papel}: ${a.nome} <${a.email.trim()}>${a.canal === 'whatsapp' && a.whatsapp ? ` · WhatsApp ${a.whatsapp}` : ''} · ${a.testemunha ? 'Testemunha' : 'Assinar'}`).join('\n');
  const vincular = async () => {
    const faltando = lista.filter((a) => !a.email.trim());
    if (faltando.length) { avisar(`Complete o e-mail de: ${faltando.map((a) => a.papel).join(', ')} (o mesmo usado na D4Sign).`, 'erro'); return; }
    if (!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(linkD4)) { avisar('Cole o link do documento na D4Sign (ou o código dele, com 36 caracteres).', 'erro'); return; }
    if (!(await confirmar({ titulo: 'Vincular o envio manual?', texto: `Confirme que o documento já foi enviado pela D4Sign para estes ${lista.length} assinantes, com os mesmos e-mails. A unidade passa para "Contrato em assinatura" no espelho e o sistema acompanha as assinaturas pelos avisos da D4Sign.`, confirmar: 'Vincular' }))) return;
    const r = await executar('Vinculando…', { acao: 'vincular', envelope: env!.id, d4sign: linkD4, assinantes: lista.map((a, i) => ({ ...a, ordem: i + 1 })) }, 'Envio manual vinculado. Acompanhe as assinaturas aqui.');
    if (r) setLinkD4('');
  };

  const enviar = async () => {
    const faltando = lista.filter((a) => !a.email.trim() || (a.canal === 'whatsapp' && a.whatsapp.replace(/\D/g, '').length < 10));
    if (faltando.length) { avisar(`Complete e-mail${faltando.some((a) => a.canal === 'whatsapp') ? ' e WhatsApp' : ''} de: ${faltando.map((a) => a.papel).join(', ')}.`, 'erro'); return; }
    if (!(await confirmar({ titulo: `Enviar o envelope para ${lista.length} assinantes?`, texto: `${emOrdem ? 'Cada assinante recebe o link na sua vez, seguindo a ordem da lista.' : 'Todos recebem o link ao mesmo tempo.'} Se a cota da D4Sign desta hora já tiver acabado, o envelope entra na fila e o sistema envia sozinho.`, confirmar: 'Enviar para assinatura' }))) return;
    const t = setTimeout(carregar, 1_500); // mostra o andamento e o “Cancelar envio” enquanto o servidor trabalha
    const r = await executar('Enviando…', { acao: 'enviar', envelope: env!.id, assinantes: lista.map((a, i) => ({ ...a, ordem: i + 1 })), emOrdem, mensagem });
    clearTimeout(t);
    if (r && !r.parado) avisar(r.naFila ? 'Envelope na fila. O sistema envia sozinho quando a cota da D4Sign abrir.' : 'Envelope enviado para assinatura.');
    else carregar();
  };

  const tirarDaFila = async () => {
    const enviando = fila?.situacao === 'enviando';
    if (enviando && !(await confirmar({ titulo: 'Cancelar este envio?', texto: 'O envio para no ponto em que está e ninguém recebe o convite para assinar. O envelope continua montado, para você ajustar ou enviar de novo.', confirmar: 'Cancelar envio' }))) return;
    setOcupado(enviando ? 'Cancelando…' : 'Tirando da fila…');
    const { error } = await supabase.rpc('fila_d4sign_mudar', { p_envelope: env!.id, p_acao: 'tirar' });
    setOcupado('');
    avisar(error ? (error.message.includes('ENVIO_NO_FIM') ? 'O convite aos assinantes já está saindo. Aguarde alguns segundos: depois disso, use “Cancelar envelope”.' : 'Não deu para cancelar: o envio já terminou. Atualize a página.') : enviando ? 'Envio cancelado. Ajuste e envie quando quiser.' : 'Envelope fora da fila. Ajuste e envie quando quiser.', error ? 'erro' : undefined);
    await carregar();
  };
  const previaLocal = async () => {
    const { data } = await supabase.storage.from('contratos').createSignedUrl(env!.caminho_envio!, 300);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
    else avisar('Não foi possível abrir a prévia.', 'erro');
  };
  const abrir = async (zip: boolean) => {
    const r = await executar(zip ? 'Buscando o pacote…' : 'Buscando a prévia…', { acao: 'previa', envelope: env!.id, zip });
    if (r?.url) window.open(r.url, '_blank');
  };
  const baixarAssinado = async () => {
    if (!env?.caminho_assinado) return;
    const { data } = await supabase.storage.from('contratos').createSignedUrl(env.caminho_assinado, 60, { download: 'Envelope assinado.zip' });
    if (data?.signedUrl) window.location.href = data.signedUrl;
  };
  const mudar = (i: number, campo: keyof Assinante, v: string | boolean) => setLista(lista.map((a, k) => (k === i ? { ...a, [campo]: v } : a)));
  const mover = (i: number, d: -1 | 1) => { const n = [...lista]; const [a] = n.splice(i, 1); n.splice(i + d, 0, a); setLista(n); };
  const naFilaAgora = ativo?.status === 'preparado' && naFila;
  const editavel = ativo?.status === 'preparado' && !naFila;
  // cadastrados na D4Sign antes de um erro: não mudam ao tentar de novo
  const assinantesFixos = editavel && (fila?.etapa === 'assinantes' || fila?.etapa === 'posicoes');
  const mudavel = editavel && !assinantesFixos;
  const manual = !!ativo?.manual;

  return (
    <div className="cartao env-cartao">
      <div className="cartao-topo">
        <div>
          <h3>Envelope de assinatura</h3>
          <p className="sub">Um único envelope por venda na D4Sign{sit?.ambiente ? ` (${sit.ambiente})` : ''}: os documentos marcados viram um PDF só, nesta ordem: Carta Proposta, Contrato de Intermediação (quando houver), Quadro Resumo, Normas e os demais.
            {ativo?.enviado_em && <> Enviado em {formatarDataHora(ativo.enviado_em)}.</>}{ativo?.assinado_em && <> Concluído em {formatarDataHora(ativo.assinado_em)}.</>}</p>
        </div>
        {ativo ? <span className={`selo ${SITUACAO[ativo.status][1]}`}>{manual && ativo.status === 'preparado' ? 'Envio manual — aguardando vínculo' : naFilaAgora ? (fila?.situacao === 'enviando' ? 'Enviando à D4Sign' : 'Na fila de envio') : SITUACAO[ativo.status][0]}{manual && ativo.status !== 'preparado' ? ' (envio manual)' : ''}</span> : <span className="selo sp-incompleta">Não montado</span>}
      </div>

      <p className="dica"><button type="button" className="mini" onClick={async () => { const r = await d4({ acao: 'diagnostico' }) as Record<string, unknown>; alert(JSON.stringify(r, null, 2)); }}>Testar conexão com a D4Sign</button></p>
      {sit && !sit.configurado && <p className="erro">A D4Sign ainda não foi configurada no servidor (chaves D4SIGN_TOKEN e D4SIGN_CRYPTKEY no Cloudflare). Dá para conferir a composição; o envio fica liberado quando as chaves forem cadastradas.</p>}

      {/* composição */}
      {!ativo ? (
        <>
          {env?.status === 'cancelado' && <p className="sub">O envelope anterior foi cancelado em {env.cancelado_em ? formatarDataHora(env.cancelado_em) : '—'}. Monte um novo quando os documentos estiverem prontos.</p>}
          <ul className="env-docs">
            {atuais.map((d) => (
              <li key={d.id}>
                <label><input type="checkbox" disabled={d.documento === 'quadro_resumo'} checked={usarDoc[d.id] ?? true} onChange={(e) => setUsarDoc({ ...usarDoc, [d.id]: e.target.checked })} />
                  <strong>{d.nome}</strong> <span className="sub">nº {d.numero} · v{d.versao}</span></label>
                {d.validacao === 'validado' ? <span className="selo sp-aprovada">Validado</span> : <span className="selo sp-pendente_correcao">Falta validar</span>}
              </li>
            ))}
            {faltam.map((t) => (
              <li key={t}>
                <span><strong>{NOME_ESPERADO[t]}</strong> <span className="sub">ainda não emitido — marque em Emissão e emita para incluir no envelope</span></span>
                <span className="selo sp-pendente_correcao">Falta emitir</span>
              </li>
            ))}
            {fixos.map((f) => (
              <li key={f.id}>
                <label><input type="checkbox" checked={!!usarFixo[f.id]} onChange={(e) => setUsarFixo({ ...usarFixo, [f.id]: e.target.checked })} />
                  <strong>{f.nome}</strong> <span className="sub">documento fixo do empreendimento</span></label>
                <span className="selo sp-aprovada">Fixo</span>
              </li>
            ))}
          </ul>
          {!temPrincipal && <p className="erro">Emita e valide o Quadro Resumo: ele é o documento principal do envelope.</p>}
          {!!pendentes.length && <p className="sub">Valide {pendentes.map((d) => d.nome).join(', ')} para montar o envelope.</p>}
          {!fixos.length && <p className="sub">Nenhum documento fixo cadastrado (memorial, plantas, convenção…). O administrador cadastra em Empreendimento → Documentos fixos do contrato.</p>}
          <div className="acoes">
            <button type="button" className="botao principal" disabled={!podeMontar} onClick={montar}><Package size={16} /> {ocupado || 'Montar envelope'}</button>
            <button type="button" className="botao" disabled={!podeMontar} onClick={montarManual} title="Gera o PDF e a lista de assinantes para você enviar pelo painel da D4Sign (não gasta chamadas da API)"><Upload size={16} /> Enviar manualmente pela D4Sign</button>
          </div>
          <p className="dica">Pode montar e enviar vários contratos seguidos: quando a cota de chamadas da D4Sign por hora acaba, os próximos entram na fila e o sistema envia sozinho. No envio manual, você baixa o PDF, envia pelo painel da D4Sign e vincula aqui.</p>
        </>
      ) : (
        <ul className="env-docs">
          {ativo.documentos.map((d) => <li key={`${d.tipo}-${d.id}`}><span><strong>{d.nome}</strong> <span className="sub">{d.pagina_inicial ? `a partir da página ${d.pagina_inicial}` : d.arquivo}</span></span></li>)}
        </ul>
      )}

      {naFilaAgora && (
        <div className="env-fila">
          <strong><Clock size={16} /> {fila?.situacao === 'enviando' ? `Enviando à D4Sign agora${fila.passo ? `: ${PASSOS[fila.passo] ?? ''}` : ''}…` : previsao || 'Na fila de envio'}</strong>
          <p className="sub">{fila?.situacao === 'enviando' ? 'Costuma levar menos de 1 minuto. Pode fechar esta página: se o envio for interrompido, o sistema continua sozinho de onde parou.'
            : fila?.interrupcoes ? 'O envio foi interrompido e vai continuar sozinho de onde parou.' : 'O sistema envia sozinho assim que a D4Sign liberar mais chamadas. Pode fechar esta página.'}</p>
          <div className="acoes">
            {ativo?.caminho_envio && <button type="button" className="botao" onClick={previaLocal}><Eye size={16} /> Prévia do envelope (PDF)</button>}
            <button type="button" className="botao" disabled={!!ocupado && ocupado !== 'Enviando…'} onClick={tirarDaFila}>{fila?.situacao === 'enviando' ? 'Cancelar envio' : 'Tirar da fila'}</button>
          </div>
        </div>
      )}
      {editavel && fila?.situacao === 'erro' && <p className="erro">O envio não foi concluído: {(fila.erro ?? '').replace(/\.$/, '')}. Corrija e clique em “Enviar para assinatura” para tentar de novo{assinantesFixos ? '. Os assinantes já estão cadastrados na D4Sign: para trocar alguém, use “Descartar e ajustar”' : ''}.</p>}

      {editavel && (
        <div className="acoes env-topo">
          {manual ? (
            <button type="button" className="botao principal" disabled={!!ocupado} onClick={baixarPdfManual}><Download size={16} /> Baixar PDF do envelope</button>
          ) : ativo?.caminho_envio ? (
            <button type="button" className="botao" disabled={!!ocupado} onClick={previaLocal}><Eye size={16} /> Prévia do envelope (PDF)</button>
          ) : (<>
            <button type="button" className="botao" disabled={!!ocupado} onClick={() => abrir(false)}><Eye size={16} /> Prévia do envelope (PDF)</button>
            <button type="button" className="botao" disabled={!!ocupado} onClick={() => abrir(true)}><FileArchive size={16} /> Pacote completo (ZIP)</button>
          </>)}
          <button type="button" className="botao" disabled={!!ocupado} onClick={async () => {
            if (await confirmar({ titulo: 'Descartar o envelope?', texto: 'Use quando a prévia mostrar algo a ajustar: os documentos voltam para edição e você monta de novo depois.', confirmar: 'Descartar' }))
              executar('Descartando…', { acao: 'descartar', envelope: ativo!.id }, 'Envelope descartado. Ajuste e monte de novo.');
          }}>Descartar e ajustar</button>
        </div>
      )}

      {ativo && lista.length > 0 && (
        <div className="tabela-rolagem">
          <table className="tabela ass-tabela">
            <thead><tr><th>Ordem</th><th>Papel</th><th>Nome</th><th>E-mail</th><th>Receber por</th>{editavel && manual && <th>Copiar</th>}{mudavel ? <th /> : <th>Situação</th>}</tr></thead>
            <tbody>
              {lista.map((a, i) => (
                <tr key={a.id ?? i}>
                  <td>{mudavel ? i + 1 : a.ordem}</td>
                  <td>{mudavel ? <input value={a.papel} onChange={(e) => mudar(i, 'papel', e.target.value)} /> : a.papel}</td>
                  <td>{mudavel ? <input value={a.nome} onChange={(e) => mudar(i, 'nome', e.target.value)} /> : a.nome}</td>
                  <td>{mudavel ? <input type="email" value={a.email} onChange={(e) => mudar(i, 'email', e.target.value)} /> : a.email}</td>
                  <td>{mudavel ? (
                    <div className="ass-canal">
                      <select value={a.canal} onChange={(e) => mudar(i, 'canal', e.target.value)}><option value="email">E-mail</option><option value="whatsapp">WhatsApp</option></select>
                      {a.canal === 'whatsapp' && <input placeholder="(64) 99999-0000" value={a.whatsapp} onChange={(e) => mudar(i, 'whatsapp', formatarTelefone(e.target.value))} />}
                    </div>
                  ) : a.canal === 'whatsapp' ? `WhatsApp ${a.whatsapp}` : 'E-mail'}</td>
                  {editavel && manual && (
                    <td className="ass-copiar">
                      <button type="button" className="botao pequeno" title="Copiar o e-mail" onClick={() => copiar(a.email.trim(), 'E-mail')} disabled={!a.email.trim()}><Copy size={12} /> E-mail</button>
                      <button type="button" className="botao pequeno" title="Copiar o nome" onClick={() => copiar(a.nome.trim(), 'Nome')} disabled={!a.nome.trim()}><Copy size={12} /> Nome</button>
                    </td>
                  )}
                  {mudavel ? (
                    <td className="ass-mover">
                      <button type="button" className="botao pequeno" disabled={i === 0} onClick={() => mover(i, -1)}><ArrowUp size={12} /></button>
                      <button type="button" className="botao pequeno" disabled={i === lista.length - 1} onClick={() => mover(i, 1)}><ArrowDown size={12} /></button>
                      <button type="button" className="botao pequeno" onClick={() => setLista(lista.filter((_, k) => k !== i))}><Trash2 size={12} /></button>
                    </td>
                  ) : naFilaAgora || assinantesFixos ? <td><span className="sub">Aguardando envio</span></td> : (
                    <td>{a.assinado
                      ? <span className="selo sp-aprovada"><CheckCircle2 size={12} /> Assinou{a.assinado_em ? ` ${formatarDataHora(a.assinado_em)}` : ''}</span>
                      : <span className="selo sp-aguardando_analise"><Clock size={12} /> Pendente</span>}
                      {!a.assinado && ativo.status === 'enviado' && a.id && (!ativo.manual || a.key_signer) && <button type="button" className="botao pequeno ass-reenviar" disabled={!!ocupado} onClick={() => executar('Reenviando…', { acao: 'reenviar', envelope: ativo.id, assinante: a.id }, `Link reenviado para ${a.nome || a.email}.`)}>Reenviar</button>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {ativo && lista.length > 0 && <OndeAssina envelope={ativo} documentos={documentos} lista={lista} emp={emp} />}

      {editavel && (
        <>
          <div className="acoes ass-opcoes">
            <button type="button" className="botao pequeno" disabled={assinantesFixos} onClick={() => setLista([...lista, { ordem: lista.length + 1, papel: 'Outro', nome: '', email: '', whatsapp: '', canal: 'email' }])}><Plus size={14} /> Assinante</button>
            <label className="ass-check"><input type="checkbox" checked={emOrdem} onChange={(e) => setEmOrdem(e.target.checked)} /> Seguir a ordem da lista (um de cada vez)</label>
          </div>
          {manual ? (
            <div className="env-manual">
              <h4>Envio manual pela D4Sign</h4>
              <ol>
                <li>Clique em “Baixar PDF do envelope” e suba o arquivo no cofre da Casa 7, no painel da D4Sign.</li>
                <li>Cadastre os assinantes na mesma ordem da lista acima, com os mesmos e-mails (use “Copiar” ou “Copiar lista”). Marque as testemunhas como “Testemunha”.</li>
                <li>Posicione as assinaturas nas páginas indicadas em “Onde cada um assina” e envie pela D4Sign.</li>
                <li>Copie o link da página do documento na D4Sign, cole abaixo e clique em “Vincular”.</li>
              </ol>
              <div className="acoes"><button type="button" className="botao pequeno" onClick={() => copiar(textoAssinantes(), 'Lista de assinantes')}><Copy size={14} /> Copiar lista de assinantes</button></div>
              <label className="ass-msg">Link do documento na D4Sign (ou o código dele)
                <input value={linkD4} onChange={(e) => setLinkD4(e.target.value)} placeholder="https://secure.d4sign.com.br/desk/viewblob/…" />
              </label>
              <div className="acoes"><button type="button" className="botao principal" disabled={!!ocupado} onClick={vincular}><Link2 size={16} /> {ocupado || 'Vincular'}</button></div>
            </div>
          ) : (<>
            <label className="ass-msg">Mensagem para os assinantes (opcional)<textarea rows={2} maxLength={500} value={mensagem} onChange={(e) => setMensagem(e.target.value)} placeholder="Ex.: Segue o contrato da sua unidade para assinatura." /></label>
            <div className="acoes"><button type="button" className="botao principal" disabled={!!ocupado} onClick={enviar}><Send size={16} /> {ocupado || 'Enviar para assinatura'}</button></div>
          </>)}
        </>
      )}

      {ativo?.status === 'enviado' && (
        <div className="acoes">
          <button type="button" className="botao" disabled={!!ocupado} onClick={async () => {
            const r = await executar('Atualizando…', { acao: 'sincronizar', envelope: ativo.id });
            if (!r) return;
            const fora = ((r as { naoIdentificados?: { contato: string; assinou: boolean }[] }).naoIdentificados ?? []);
            avisar(`${r.assinados ?? 0} de ${r.total ?? 0} assinaturas concluídas na D4Sign.${fora.length ? ` Não corresponde a ninguém da lista abaixo: ${fora.map((x) => `${x.contato}${x.assinou ? ' (já assinou)' : ''}`).join(', ')}.` : ''}`, fora.length ? 'erro' : undefined);
          }}><RefreshCw size={16} /> Atualizar status</button>
          <button type="button" className="botao" disabled={!!ocupado} onClick={async () => {
            if (await confirmar({ titulo: 'Cancelar o envelope?', texto: 'Os links deixam de valer e os documentos voltam para edição. Para seguir, monte um novo envelope.', confirmar: 'Cancelar envelope', perigo: true }))
              executar('Cancelando…', { acao: 'cancelar', envelope: ativo.id }, 'Envelope cancelado.');
          }}>Cancelar envelope</button>
        </div>
      )}
      {ativo?.status === 'assinado' && !ativo.caminho_assinado && (
        <div className="acoes">
          <button type="button" className="botao" disabled={!!ocupado} onClick={() => executar('Baixando da D4Sign…', { acao: 'baixar_pacote', envelope: ativo.id }, 'Pacote assinado guardado no sistema.')}><Download size={16} /> Buscar pacote assinado na D4Sign</button>
          <span className="sub">Se a cota da D4Sign estiver no limite, o sistema busca sozinho de madrugada.</span>
        </div>
      )}
      {ativo?.status === 'assinado' && ativo.caminho_assinado && (
        <div className="acoes"><button type="button" className="botao principal" onClick={baixarAssinado}><Download size={16} /> Baixar pacote assinado (ZIP)</button></div>
      )}
    </div>
  );
}

/** Páginas de assinatura de cada assinante no envelope (as mesmas posições que vão para a D4Sign). */
function OndeAssina({ envelope, documentos, lista, emp }: { envelope: EnvelopeRow; documentos: DocEmitido[]; lista: Assinante[]; emp: Record<string, string> }) {
  const porPessoa = new Map<Assinante, string[]>();
  const soltas: string[] = [];
  let semPosicao = 0;
  for (const d of envelope.documentos.filter((x) => x.tipo === 'contrato')) {
    const linhas = documentos.find((c) => c.id === d.id)?.dados?.assinaturas ?? [];
    if (!linhas.length) { semPosicao++; continue; }
    for (const l of linhas) {
      const pag = (d.pagina_inicial ?? 1) - 1 + l.pagina;
      const quem = quemAssinaLinha(l, lista, emp);
      if (quem) porPessoa.set(quem, [...(porPessoa.get(quem) ?? []), String(pag)]);
      else soltas.push(`${l.nomes.filter((n) => !/^_+$/.test(n)).join(' · ') || 'linha sem nome'} (p. ${pag})`);
    }
  }
  const unicas = (ps: string[]) => [...new Set(ps)].sort((a, b) => Number(a) - Number(b));
  return (
    <div className="onde-assina">
      <h4>Onde cada um assina (páginas do envelope)</h4>
      <ul>
        {lista.map((a, i) => {
          const ps = unicas(porPessoa.get(a) ?? []);
          return <li key={a.id ?? i}><strong>{a.nome || a.papel}</strong> ({a.papel}): {ps.length ? `${ps.length === 1 ? 'página' : 'páginas'} ${ps.join(', ')}` : <span className="erro-texto">nenhuma linha com este nome — a D4Sign põe a assinatura só na página final dela</span>}</li>;
        })}
      </ul>
      {soltas.length > 0 && <p className="erro-texto">Linhas de assinatura sem assinante no envelope: {soltas.join('; ')}. Confira o nome do assinante (tem de ser igual ao impresso na linha).</p>}
      {semPosicao > 0 && <p className="sub">{semPosicao} documento(s) vieram de modelo próprio em Word e não têm as linhas mapeadas.</p>}
    </div>
  );
}
