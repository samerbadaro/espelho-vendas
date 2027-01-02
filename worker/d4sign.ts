/**
 * Integração com a D4Sign — UM ENVELOPE POR PASTA. O documento principal (Quadro Resumo)
 * sobe para o cofre; Normas, Carta Proposta e documentos fixos sobem como anexos dele.
 * As chaves ficam só no servidor (D4SIGN_TOKEN, D4SIGN_CRYPTKEY); o navegador da equipe pede
 * as ações por /api/d4sign. O webhook (/api/d4sign/webhook) só usa o UUID para consultar a
 * própria D4Sign (e confere o HMAC quando D4SIGN_HMAC existe).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { quemAssinaLinha } from '../src/contrato/pinos';
import { casarAssinantes, mesmoContato, type AssinanteD4, type AssinanteNosso } from '../src/contrato/casarAssinantes';
import { PDFDocument } from 'pdf-lib';

export interface EnvD4 {
  SUPABASE_URL: string;
  SUPABASE_SECRET_KEY?: string;
  D4SIGN_TOKEN?: string;
  D4SIGN_CRYPTKEY?: string;
  D4SIGN_AMBIENTE?: string;   // 'producao' usa secure.d4sign.com.br; qualquer outro valor usa a sandbox
  D4SIGN_HMAC?: string;
}

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const erro = (mensagem: string, status = 400) => json({ erro: mensagem }, status);
class ErroD4 extends Error {}
/** Sem resposta clara: a chamada pode ter dado certo na D4Sign. Na próxima tentativa o sistema confere antes de repetir. */
class ErroIncerto extends ErroD4 {}
/** A cota de chamadas por hora acabou: a chamada não foi feita, dá para repetir depois. */
class ErroLimite extends ErroD4 {}
/** O envio foi cancelado na tela ou já foi retomado por outra rotina: para aqui, sem mexer em nada. */
class ErroParado extends Error {}
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const base = (env: EnvD4) => (env.D4SIGN_AMBIENTE === 'producao' ? 'https://secure.d4sign.com.br/api/v1' : 'https://sandbox.d4sign.com.br/api/v1');

async function d4(env: EnvD4, caminho: string, init: RequestInit = {}, segundos = 30) {
  const sep = caminho.includes('?') ? '&' : '?';
  const url = `${base(env)}${caminho}${sep}tokenAPI=${encodeURIComponent(env.D4SIGN_TOKEN!)}&cryptKey=${encodeURIComponent(env.D4SIGN_CRYPTKEY ?? '')}`;
  // registra a chamada (sem dados do documento) para a fila de envio saber quanto resta da cota da hora
  if (env.SUPABASE_SECRET_KEY) {
    await createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
      .from('d4sign_chamadas').insert({ etapa: caminho.split('?')[0].split('/').pop() }).then(() => null, () => null);
  }
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(segundos * 1000), headers: { accept: 'application/json', ...(init.body && !(init.body instanceof FormData) ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) } }).catch((x: unknown) => {
    console.log('D4Sign sem resposta', caminho.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '…'), x instanceof Error ? x.name : String(x));
    throw new ErroIncerto(`A D4Sign não respondeu${x instanceof Error && x.name === 'TimeoutError' ? ` em ${segundos} segundos` : ''}. Tente de novo em alguns minutos.`);
  });
  const txt = await r.text();
  let j: unknown;
  try { j = JSON.parse(txt); } catch { j = { message: txt }; }
  if (!r.ok) {
    const m = (j as { mensagem_pt?: string; message?: string; error?: string })?.mensagem_pt || (j as { error?: string })?.error || (j as { message?: string })?.message || `erro ${r.status}`;
    if (r.status === 429 || /tempo limite|time limit|rate limit|too many/i.test(m)) {
      console.log('D4Sign limite', r.status, caminho.split('?')[0]);
      throw new ErroLimite('A D4Sign limitou as chamadas desta chave de API por um tempo. Aguarde cerca de uma hora e tente de novo; o envelope continua montado.');
    }
    const etapa = caminho.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '…');
    console.log('D4Sign erro', r.status, etapa, txt.slice(0, 500));
    // mostra a mensagem da própria D4Sign (antes, qualquer texto com “limite” virava “limite de uso”, escondendo a causa:
    // limite de documentos do plano, tamanho do arquivo etc.)
    throw new (r.status >= 500 ? ErroIncerto : ErroD4)(`D4Sign: ${m} (etapa ${etapa}${txt && !/^\s*$/.test(txt) && m === `erro ${r.status}` ? `: ${txt.slice(0, 160)}` : ''})`);
  }
  return j;
}

interface DocEnv { tipo: 'contrato' | 'fixo'; id: string; nome: string; versao?: number; arquivo: string; d4sign_uuid?: string | null; /** página onde o documento começa no PDF único */ pagina_inicial?: number }
interface Envelope {
  id: string; pasta_id: string; proposta_id: string | null; d4sign_uuid: string | null; status: string; documentos: DocEnv[];
  manual?: boolean; caminho_envio?: string | null; nome_envio?: string | null;
}

/** Leva o envelope ao espelho: enviado → Contrato em assinatura; assinado → Vendida; cancelado → Proposta recebida. */
async function espelho(adm: SupabaseClient, e: Envelope, evento: 'enviado' | 'assinado' | 'cancelado', email: string | null) {
  const { data, error } = await adm.rpc('contrato_espelho', { p_envelope: e.id, p_evento: evento });
  if (error) await historico(adm, e.pasta_id, 'Espelho não atualizado pelo envelope', { evento, erro: error.message }, email).catch(() => null);
  return data as string | null;
}

async function historico(adm: SupabaseClient, pasta: string, acao: string, detalhes: Record<string, unknown>, email: string | null) {
  await adm.from('historico_pastas').insert({ pasta_id: pasta, acao, detalhes, usuario_email: email });
}

async function cofre(env: EnvD4, adm: SupabaseClient): Promise<string> {
  const { data } = await adm.from('empreendimento_contrato').select('dados').eq('id', 1).maybeSingle();
  const dados = (data?.dados ?? {}) as Record<string, string>;
  if (dados['assinatura.cofre_uuid']) return dados['assinatura.cofre_uuid'];
  const nome = (dados['assinatura.cofre'] ?? '').trim().toLowerCase();
  const lista = (await d4(env, '/safes')) as { uuid_safe: string; 'name-safe': string }[];
  const achado = (Array.isArray(lista) ? lista : []).find((c) => !nome || c['name-safe']?.trim().toLowerCase() === nome);
  if (!achado) throw new ErroD4(nome ? `Cofre "${dados['assinatura.cofre']}" não encontrado na D4Sign.` : 'Nenhum cofre encontrado na conta da D4Sign.');
  await adm.from('empreendimento_contrato').update({ dados: { ...dados, 'assinatura.cofre_uuid': achado.uuid_safe } }).eq('id', 1);
  return achado.uuid_safe;
}

/** A D4Sign devolve a hora de Brasília sem fuso ("2026-11-23 18:05:38"): grava com -03:00. */
const horaD4 = (t?: string) => {
  if (!t) return new Date().toISOString();
  const x = t.trim().replace(' ', 'T');
  return /[zZ]|[+-]\d\d:?\d\d$/.test(x) ? x : `${x}-03:00`;
};

const idsContratos = (e: Envelope) => e.documentos.filter((d) => d.tipo === 'contrato').map((d) => d.id);

/** Consulta a D4Sign, atualiza assinantes e situação; guarda o pacote assinado quando finaliza. */
async function sincronizar(env: EnvD4, adm: SupabaseClient, e: Envelope, email: string | null) {
  const r = (await d4(env, `/documents/${e.d4sign_uuid}/list`)) as unknown;
  const doc = (Array.isArray(r) ? r[0] : r) as { statusId?: string; list?: AssinanteD4[]; message?: string } | undefined;
  if (!Array.isArray(doc?.list)) throw new ErroD4(`A D4Sign não devolveu a lista de assinantes deste documento${doc?.message ? ` (${doc.message})` : ''}.`);
  const lista = doc.list;
  const { data: nossos, error: errNossos } = await adm.from('envelope_assinantes').select('id, ordem, nome, email, whatsapp, key_signer').eq('envelope_id', e.id);
  if (errNossos) throw new ErroD4('Não foi possível ler os assinantes do envelope.');
  const assinou = (s: AssinanteD4) => String(s.signed) === '1';
  const { pares, sobraram } = casarAssinantes((nossos ?? []) as AssinanteNosso[], lista);
  for (const { nosso, d4: s } of pares) {
    const { error } = await adm.from('envelope_assinantes').update({
      assinado: assinou(s), assinado_em: assinou(s) ? horaD4(s.sign_info?.date_signed) : null, atualizado_em: new Date().toISOString(),
      ...(s.key_signer ? { key_signer: s.key_signer } : {}),
    }).eq('id', nosso.id);
    if (error) throw new ErroD4('A D4Sign respondeu, mas não foi possível gravar o status dos assinantes.');
  }
  const status = String(doc?.statusId ?? '');
  if (status === '4' && e.status !== 'assinado') await concluir(env, adm, e, email);
  else if (status === '6' && e.status !== 'cancelado') await canceladoNaD4(adm, e, email);
  return { status, assinados: lista.filter(assinou).length, total: lista.length,
    // quem está na D4Sign e não corresponde a ninguém da nossa lista: a tela avisa em vez de ficar parada
    naoIdentificados: sobraram.map((s) => ({ contato: s.email || s.user_name || 'sem e-mail', assinou: assinou(s) })) };
}

/** Todos assinaram: marca o envelope e tenta baixar o pacote (1 chamada; se a cota da hora acabou, baixa depois). */
async function concluir(env: EnvD4, adm: SupabaseClient, e: Envelope, email: string | null) {
  const agora = new Date().toISOString();
  await adm.from('envelopes').update({ status: 'assinado', assinado_em: agora }).eq('id', e.id);
  await adm.from('envelope_assinantes').update({ assinado: true, assinado_em: agora, atualizado_em: agora }).eq('envelope_id', e.id).eq('assinado', false);
  await espelho(adm, e, 'assinado', email);
  const ids = idsContratos(e);
  if (ids.length) await adm.from('contratos').update({ assinatura: 'assinado', assinado_em: agora }).in('id', ids);
  await historico(adm, e.pasta_id, 'Envelope assinado por todos', { documentos: e.documentos.length }, email);
  await baixarPacote(env, adm, { ...e, status: 'assinado' }).catch(() =>
    historico(adm, e.pasta_id, 'Pacote assinado será baixado mais tarde', { motivo: 'limite de chamadas da D4Sign' }, email).catch(() => null));
}

/** Pacote completo (principal + anexos + relatório de assinaturas) para o armazenamento do sistema. */
export async function baixarPacote(env: EnvD4, adm: SupabaseClient, e: Envelope) {
  const dl = (await d4(env, `/documents/${e.d4sign_uuid}/download`, { method: 'POST', body: JSON.stringify({ type: 'ZIP', language: 'pt' }) })) as { url?: string };
  if (!dl.url) throw new ErroD4('A D4Sign ainda está preparando o pacote.');
  const zip = await fetch(dl.url).then((x) => (x.ok ? x.arrayBuffer() : null));
  if (!zip) throw new ErroD4('Não foi possível baixar o pacote assinado.');
  const caminho = `${e.pasta_id}/envelope-${e.id}-assinado.zip`;
  await adm.storage.from('contratos').upload(caminho, zip, { contentType: 'application/zip', upsert: true });
  await adm.from('envelopes').update({ caminho_assinado: caminho }).eq('id', e.id);
}

async function canceladoNaD4(adm: SupabaseClient, e: Envelope, email: string | null) {
  await adm.from('envelopes').update({ status: 'cancelado', cancelado_em: new Date().toISOString(), cancelado_por: 'D4Sign' }).eq('id', e.id);
  if (e.status === 'enviado') await espelho(adm, e, 'cancelado', email);
  const ids = idsContratos(e);
  if (ids.length) await adm.from('contratos').update({ assinatura: 'nao_enviado' }).in('id', ids);
  await historico(adm, e.pasta_id, 'Envelope cancelado na D4Sign', {}, email);
}

/** Pacotes assinados que não foram baixados na hora (cota da D4Sign): um por vez, de madrugada (cron). */
export async function baixarPacotesPendentes(env: EnvD4) {
  if (!env.D4SIGN_TOKEN || !env.SUPABASE_SECRET_KEY) return;
  const hora = Number(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false }).format(new Date()));
  if (hora >= 6 && hora < 22) return;
  const minuto = new Date().getUTCMinutes();
  if (minuto % 10 !== 0) return; // no máximo 6 por hora, longe do limite
  const adm = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await adm.from('envelopes').select('*').eq('status', 'assinado').is('caminho_assinado', null).not('d4sign_uuid', 'is', null).order('assinado_em').limit(1);
  const e = (data ?? [])[0] as Envelope | undefined;
  if (e) await baixarPacote(env, adm, e).then(() => historico(adm, e.pasta_id, 'Pacote assinado baixado', {}, 'D4Sign')).catch(() => null);
}

const telefone = (t: string) => { const d = t.replace(/\D/g, ''); return d ? `+${d.startsWith('55') ? d : `55${d}`}` : ''; };
const nomeArquivo = (n: string) => n.replace(/[\\/:*?"<>|]/g, '-').slice(0, 120);

/** POST /api/d4sign — { acao, ... } (somente equipe). */
export async function apiD4Sign(req: Request, env: EnvD4, ctx?: { waitUntil: (p: Promise<unknown>) => void }): Promise<Response> {
  if (req.method !== 'POST') return erro('Método não permitido.', 405);
  if (!env.SUPABASE_SECRET_KEY) return erro('O servidor ainda não foi configurado (chave secreta ausente).', 500);
  const adm = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await adm.auth.getUser(token);
  if (!u?.user) return erro('Faça login novamente.', 401);
  const { data: perfil } = await adm.from('perfis').select('papel, email').eq('user_id', u.user.id).maybeSingle();
  if (!perfil || !['admin', 'vendas'].includes(perfil.papel)) return erro('Somente a equipe de vendas pode enviar para assinatura.', 403);
  const email = perfil.email ?? u.user.email ?? null;
  let corpo: Record<string, unknown>;
  try { corpo = await req.json(); } catch { return erro('Requisição inválida.'); }
  const acao = String(corpo.acao || '');

  const configurado = !!env.D4SIGN_TOKEN;
  if (acao === 'situacao') return json({ configurado, ambiente: env.D4SIGN_AMBIENTE === 'producao' ? 'produção' : 'sandbox (testes)' });
  if (acao === 'diagnostico') {
    // confere as chaves sem mostrá-las: só o começo e o tamanho, e uma chamada de leitura (lista de cofres)
    const t = (env.D4SIGN_TOKEN ?? ''), c = (env.D4SIGN_CRYPTKEY ?? '');
    const forma = (v: string) => ({ inicio: v.slice(0, 5), tamanho: v.length, espacos: v !== v.trim() });
    let teste = 'ok';
    try { const r = await d4(env, '/safes'); teste = `ok: ${Array.isArray(r) ? r.length : 0} cofre(s)`; } catch (e) { teste = (e as Error).message; }
    return json({ configurado, ambiente: env.D4SIGN_AMBIENTE === 'producao' ? 'produção' : 'sandbox (testes)', token: forma(t), cryptKey: forma(c), teste });
  }
  if (!configurado) return erro('A D4Sign ainda não foi configurada (chaves ausentes no servidor).', 400);

  try {
    // ---- montar o envelope: principal + anexos ----
    if (acao === 'criar') {
      const pasta = String(corpo.pasta || '');
      const proposta = String(corpo.proposta || '');
      const idsC = (Array.isArray(corpo.contratos) ? corpo.contratos : []).map(String);
      const idsF = (Array.isArray(corpo.fixos) ? corpo.fixos : []).map(String);
      if (!idsC.length) return erro('Escolha os documentos do envelope.');
      if (!proposta) return erro('Atualize a página e tente de novo (falta a proposta do envelope).');
      // um envelope em andamento por unidade (proposta): o mesmo cliente pode ter outra unidade em assinatura
      const { data: ativo } = await adm.from('envelopes').select('id').eq('proposta_id', proposta).in('status', ['preparado', 'enviado']).maybeSingle();
      if (ativo) return erro('Esta unidade já tem um envelope em andamento.');
      const { data: cs } = await adm.from('contratos').select('*').in('id', idsC);
      const contratos = (cs ?? []) as { id: string; numero: number; pasta_id: string; proposta_id: string | null; documento: string; nome: string; caminho: string | null; caminho_docx: string | null; versao: number; validacao: string; cancelado_em: string | null; assinatura: string }[];
      if (contratos.length !== idsC.length || contratos.some((c) => c.pasta_id !== pasta || c.proposta_id !== proposta || c.cancelado_em)) return erro('Documento inválido para este envelope.');
      if (contratos.some((c) => c.validacao !== 'validado')) return erro('Valide todos os documentos antes de montar o envelope.');
      if (contratos.some((c) => c.assinatura === 'assinado')) return erro('Há documento já assinado na seleção.');
      const { data: fs } = idsF.length ? await adm.from('contrato_anexos_fixos').select('*').in('id', idsF).eq('ativo', true) : { data: [] };
      const fixos = (fs ?? []) as { id: string; nome: string; caminho: string; arquivo: string | null; ordem: number }[];

      // ordem do envelope: Carta Proposta, Contrato de Intermediação (quando houver), Quadro Resumo,
      // Normas Contratuais e os demais documentos fixos na ordem cadastrada
      const intermed = (t: string) => /intermedia/i.test(t);
      const peso = (tipo: 'contrato' | 'fixo', documento: string, nome: string, ordem = 0) =>
        documento === 'carta_proposta' ? 0 : intermed(`${documento} ${nome}`) ? 1 : documento === 'quadro_resumo' ? 2 : documento === 'normas' ? 3 : tipo === 'contrato' ? 4 : 5 + ordem / 1000;
      const itens: (DocEnv & { caminho: string; mime: string; peso: number })[] = [
        ...contratos.map((c) => {
          const usaPdf = !!c.caminho;
          return { tipo: 'contrato' as const, id: c.id, nome: c.nome, versao: c.versao, caminho: (usaPdf ? c.caminho : c.caminho_docx)!, mime: usaPdf ? 'application/pdf' : DOCX,
            arquivo: nomeArquivo(`${c.numero} - ${c.nome} (v${c.versao}).${usaPdf ? 'pdf' : 'docx'}`), peso: peso('contrato', c.documento, c.nome) };
        }),
        ...fixos.map((f) => ({ tipo: 'fixo' as const, id: f.id, nome: f.nome, caminho: f.caminho, mime: /\.docx$/i.test(f.caminho) ? DOCX : 'application/pdf',
          arquivo: nomeArquivo(f.arquivo || `${f.nome}.${/\.docx$/i.test(f.caminho) ? 'docx' : 'pdf'}`), peso: peso('fixo', '', `${f.nome} ${f.arquivo ?? ''}`, f.ordem) })),
      ].sort((a, b) => a.peso - b.peso);
      if (itens.some((i) => !i.caminho)) return erro('Há documento sem arquivo.');
      const semPdf = itens.filter((i) => i.mime !== 'application/pdf');
      if (semPdf.length) return erro(`Para juntar o envelope num arquivo só, todos os documentos precisam estar em PDF. Em Word: ${semPdf.map((i) => i.nome).join(', ')}.`);

      // nome na D4Sign: unidade - empreendimento - cliente (ex.: 206 - Duo Haus - Fulano de Tal)
      const [{ data: pa }, { data: cfg }, { data: pr }] = await Promise.all([
        adm.from('pastas').select('comprador_nome, tipo_pessoa, empresa_razao_social').eq('id', pasta).maybeSingle(),
        adm.from('config').select('nome_empreendimento').eq('id', 1).maybeSingle(),
        contratos[0].proposta_id ? adm.from('propostas').select('unidades(numero)').eq('id', contratos[0].proposta_id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      const unidade = ((pr as { unidades?: { numero?: string } } | null)?.unidades?.numero) ?? '';
      const emp = String(cfg?.nome_empreendimento ?? '').split(/\s+[–—-]\s+/)[0].trim();
      const cliente = (pa?.tipo_pessoa === 'pj' ? pa?.empresa_razao_social : pa?.comprador_nome) ?? '';
      const nomeEnvelope = nomeArquivo([unidade, emp, cliente].filter((x) => String(x).trim()).join(' - ') || 'Contrato') + '.pdf';

      // junta tudo num PDF só: a D4Sign conta as chamadas por hora, e um arquivo único gasta uma só
      const unico = await PDFDocument.create();
      const docs: DocEnv[] = [];
      for (const i of itens) {
        const { data: arq } = await adm.storage.from('contratos').download(i.caminho);
        if (!arq) throw new ErroD4(`Não foi possível ler o arquivo "${i.nome}".`);
        let origemPdf: PDFDocument;
        try { origemPdf = await PDFDocument.load(await arq.arrayBuffer(), { ignoreEncryption: true }); }
        catch { throw new ErroD4(`O arquivo "${i.nome}" não é um PDF válido.`); }
        const inicio = unico.getPageCount() + 1;
        const paginas = await unico.copyPages(origemPdf, origemPdf.getPageIndices());
        paginas.forEach((pg) => unico.addPage(pg));
        const { caminho: _c, mime: _m, peso: _p, ...resto } = i;
        docs.push({ ...resto, pagina_inicial: inicio });
      }
      const bytes = await unico.save();
      const limposDe = (ds: DocEnv[]) => ds.map(({ tipo, id, nome, versao, arquivo, d4sign_uuid, pagina_inicial }) => ({ tipo, id, nome, versao, arquivo, d4sign_uuid, pagina_inicial }));

      // o PDF fica no sistema: conferir e descartar não gastam chamadas da D4Sign. Ele sobe para lá na hora do envio
      // (ou pela mão da equipe, no envio manual)
      const manual = corpo.manual === true;
      const caminhoEnvio = `${pasta}/envelope-${manual ? 'manual-' : ''}${Date.now()}.pdf`;
      const up = await adm.storage.from('contratos').upload(caminhoEnvio, bytes, { contentType: 'application/pdf', upsert: true });
      if (up.error) return erro('Não foi possível guardar o PDF do envelope. Tente de novo.', 500);
      const { data: env_, error: errEnv } = await adm.from('envelopes').insert({
        pasta_id: pasta, proposta_id: proposta, documentos: limposDe(docs), criado_por: email, manual, caminho_envio: caminhoEnvio, nome_envio: nomeEnvelope,
      }).select('id').single();
      if (errEnv || !env_) return erro(`Não foi possível registrar o envelope (${errEnv?.message ?? 'sem retorno'}).`, 500);
      await adm.from('contratos').update({ assinatura: 'preparado' }).in('id', idsC);
      await historico(adm, pasta, manual ? 'Envelope preparado para envio manual pela D4Sign' : 'Envelope montado', { documentos: docs.map((d) => d.nome) }, email);
      return json({ ok: true, envelope: env_.id });
    }

    const { data: e } = await adm.from('envelopes').select('*').eq('id', String(corpo.envelope || '')).maybeSingle<Envelope>();
    if (!e) return erro('Envelope não encontrado.', 404);

    if (acao === 'previa') {
      const tipo = corpo.zip ? 'ZIP' : 'PDF';
      const dl = (await d4(env, `/documents/${e.d4sign_uuid}/download`, { method: 'POST', body: JSON.stringify({ type: tipo, language: 'pt' }) })) as { url?: string };
      if (!dl.url) return erro('A D4Sign ainda está preparando o arquivo. Tente de novo em alguns segundos.');
      return json({ ok: true, url: dl.url });
    }

    if (acao === 'descartar') {
      if (e.status !== 'preparado') return erro('Só dá para descartar antes de enviar aos assinantes.');
      // na fila: sai dela antes; se o envio já começou, não dá mais para descartar
      const { data: saiu, error: errFila } = await adm.from('envelope_fila').update({ situacao: 'retirado' }).eq('envelope_id', e.id).neq('situacao', 'enviando').select('envelope_id');
      if (!errFila && !saiu?.length) {
        const { data: indo } = await adm.from('envelope_fila').select('envelope_id').eq('envelope_id', e.id).maybeSingle();
        if (indo) return erro('O envio deste envelope está em andamento. Clique em “Cancelar envio” antes de descartar.');
      }
      if (e.d4sign_uuid) await d4(env, `/documents/${e.d4sign_uuid}/cancel`, { method: 'POST', body: JSON.stringify({ comment: 'Descartado antes do envio (ajuste).' }) }).catch(() => null);
      await adm.from('envelopes').update({ status: 'cancelado', cancelado_em: new Date().toISOString(), cancelado_por: email }).eq('id', e.id);
      const ids = idsContratos(e);
      if (ids.length) await adm.from('contratos').update({ assinatura: 'nao_enviado' }).in('id', ids);
      await historico(adm, e.pasta_id, 'Envelope descartado antes do envio', {}, email);
      return json({ ok: true });
    }

    // envio manual: o documento foi enviado pelo painel da D4Sign; aqui só se vincula (1 chamada: o aviso automático)
    if (acao === 'vincular') {
      if (!e.manual || e.status !== 'preparado') return erro('Este envelope não está aguardando vínculo.');
      const uuid = (String(corpo.d4sign || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? '').toLowerCase();
      if (!uuid) return erro('Cole o link do documento na D4Sign (ou o código dele, com 36 caracteres).');
      const { data: outro } = await adm.from('envelopes').select('id').eq('d4sign_uuid', uuid).maybeSingle();
      if (outro) return erro('Esse documento da D4Sign já está vinculado a outro envelope.');
      const lista = (Array.isArray(corpo.assinantes) ? corpo.assinantes : []) as { papel: string; nome: string; email: string; whatsapp?: string; canal?: string; ordem: number; testemunha?: boolean }[];
      if (!lista.length) return erro('Informe os assinantes.');
      if (lista.some((a) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((a.email || '').trim()))) return erro('Todo assinante precisa de um e-mail válido (o mesmo usado na D4Sign).');
      const origem = new URL(req.url).origin;
      try {
        await d4(env, `/documents/${uuid}/webhooks`, { method: 'POST', body: JSON.stringify({ url: `${origem}/api/d4sign/webhook` }) });
      } catch (x) {
        const m = (x as Error).message;
        if (/limitou/.test(m)) throw x;
        return erro(`A D4Sign não aceitou esse documento (${m}). Confira se o link é do documento já enviado, na conta da Casa 7.`);
      }
      const ordenada = [...lista].sort((a, b) => Number(a.ordem) - Number(b.ordem));
      await adm.from('envelope_assinantes').delete().eq('envelope_id', e.id);
      await adm.from('envelope_assinantes').insert(ordenada.map((a, i) => ({
        envelope_id: e.id, ordem: Number(a.ordem) || i + 1, papel: a.papel, nome: a.nome, email: a.email.trim().toLowerCase(),
        whatsapp: a.canal === 'whatsapp' ? telefone(a.whatsapp || '') : null, canal: a.canal === 'whatsapp' ? 'whatsapp' : 'email', key_signer: null,
      })));
      const agora = new Date().toISOString();
      const docs = e.documentos.map((d) => ({ ...d, d4sign_uuid: uuid }));
      await adm.from('envelopes').update({ d4sign_uuid: uuid, status: 'enviado', enviado_em: agora, documentos: docs }).eq('id', e.id);
      await espelho(adm, e, 'enviado', email);
      const ids = idsContratos(e);
      if (ids.length) await adm.from('contratos').update({ assinatura: 'enviado', enviado_assinatura_em: agora }).in('id', ids);
      await historico(adm, e.pasta_id, 'Envelope enviado manualmente pela D4Sign e vinculado', { assinantes: ordenada.length, d4sign: uuid }, email);
      return json({ ok: true });
    }

    if (acao === 'enviar') {
      if (e.manual) return erro('Este envelope é de envio manual: envie pelo painel da D4Sign e vincule aqui.');
      if (e.status !== 'preparado') return erro('Este envelope já foi enviado.');
      const lista = (Array.isArray(corpo.assinantes) ? corpo.assinantes : []) as { papel: string; nome: string; email: string; whatsapp?: string; canal?: string; ordem: number; testemunha?: boolean }[];
      if (!lista.length) return erro('Informe os assinantes.');
      if (lista.some((a) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((a.email || '').trim()))) return erro('Todo assinante precisa de um e-mail válido.');
      if (lista.some((a) => a.canal === 'whatsapp' && telefone(a.whatsapp || '').length < 13)) return erro('Informe o WhatsApp com DDD de quem vai receber por WhatsApp.');
      const { data: antes, error: errFila } = await adm.from('envelope_fila').select('situacao, etapa').eq('envelope_id', e.id).maybeSingle();
      if (errFila) return erro('A fila de envio ainda não foi instalada no banco. Avise o administrador (migração 082).', 500);
      if (antes?.situacao === 'enviando' || antes?.situacao === 'aguardando') return erro('Este envelope já está na fila de envio.');
      // envelope montado antes da fila: já está na D4Sign, com o aviso automático cadastrado
      const etapa = (antes?.etapa ?? (e.d4sign_uuid ? 'aviso' : null)) as EtapaEnvio | null;
      const jaCadastrou = etapa === 'assinantes' || etapa === 'posicoes';
      const { error: errPor } = await adm.from('envelope_fila').upsert({
        envelope_id: e.id, ordem: Date.now() * 1000, situacao: 'aguardando', etapa, erro: null, origem: new URL(req.url).origin,
        entrou_em: new Date().toISOString(), entrou_por: email, iniciado_em: null, batimento: null, interrupcoes: 0, em_ordem: corpo.emOrdem !== false, mensagem: String(corpo.mensagem || '').slice(0, 500),
        // assinantes já cadastrados na D4Sign não mudam ao tentar de novo (para trocar, descarte e monte outro)
        ...(jaCadastrou ? {} : { assinantes: [...lista].sort((a, b) => Number(a.ordem) - Number(b.ordem)) }),
      });
      if (errPor) return erro('Não foi possível colocar o envelope na fila de envio.', 500);
      // continua por até 30 segundos se a página ou o celular fechar; se não der tempo, a rotina de minuto retoma
      const envio = processarFila(env, adm, e.id);
      ctx?.waitUntil(envio.catch(() => null));
      const r = await envio;
      if (r === 'parado') return json({ ok: true, parado: true });
      if (r === 'enviado') return json({ ok: true, enviado: true });
      if (r && typeof r === 'object') return erro(r.erro, 502);
      await historico(adm, e.pasta_id, 'Envelope na fila de envio para a D4Sign', {}, email);
      return json({ ok: true, naFila: true });
    }

    if (acao === 'sincronizar') return json({ ok: true, ...(await sincronizar(env, adm, e, email)) });
    if (acao === 'baixar_pacote') {
      if (e.status !== 'assinado') return erro('O envelope ainda não foi assinado por todos.');
      await baixarPacote(env, adm, e);
      return json({ ok: true });
    }

    if (acao === 'reenviar') {
      const { data: a } = await adm.from('envelope_assinantes').select('*').eq('id', Number(corpo.assinante)).eq('envelope_id', e.id).maybeSingle();
      if (!a?.key_signer) return erro('Assinante não encontrado.');
      await d4(env, `/documents/${e.d4sign_uuid}/resend`, { method: 'POST', body: JSON.stringify({ email: a.whatsapp || a.email, key_signer: a.key_signer }) });
      return json({ ok: true });
    }

    if (acao === 'cancelar') {
      if (e.status !== 'enviado') return erro('Só envelopes enviados podem ser cancelados aqui.');
      await d4(env, `/documents/${e.d4sign_uuid}/cancel`, { method: 'POST', body: JSON.stringify({ comment: String(corpo.motivo || 'Cancelado pela equipe de vendas.') }) });
      await adm.from('envelopes').update({ status: 'cancelado', cancelado_em: new Date().toISOString(), cancelado_por: email }).eq('id', e.id);
      const ids = idsContratos(e);
      if (ids.length) await adm.from('contratos').update({ assinatura: 'nao_enviado' }).in('id', ids);
      await historico(adm, e.pasta_id, 'Envelope cancelado', {}, email);
      await espelho(adm, e, 'cancelado', email);
      return json({ ok: true });
    }
    return erro('Ação desconhecida.');
  } catch (x) {
    return erro(x instanceof ErroD4 ? x.message : 'Não foi possível falar com a D4Sign agora.', 502);
  }
}

type AssinanteFila = { papel: string; nome: string; email: string; whatsapp?: string; canal?: string; ordem: number; testemunha?: boolean };
type EtapaEnvio = 'subiu' | 'aviso' | 'assinantes' | 'posicoes';
interface Fila { envelope_id: string; etapa: EtapaEnvio | null; assinantes: AssinanteFila[]; em_ordem: boolean; mensagem: string | null; origem: string; entrou_por: string | null; tentativa: number; passo: Passo | null }
/** O que está sendo feito agora; "etapa" é o que já terminou. */
type Passo = 'preparando' | 'subir' | 'aviso' | 'assinantes' | 'posicoes' | 'enviar';

/** Rotina de 1 em 1 minuto: envia o próximo da fila, se houver cota. */
export async function rotinaFilaD4Sign(env: EnvD4) {
  if (!env.D4SIGN_TOKEN || !env.SUPABASE_SECRET_KEY) return;
  await processarFila(env, createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } }), null);
}

/** Reserva o próximo da fila no banco (um por vez, com cota para o envio inteiro) e envia. Nulo: nada saiu agora. */
async function processarFila(env: EnvD4, adm: SupabaseClient, envelope: string | null): Promise<'enviado' | 'parado' | { erro: string } | null> {
  const { data, error: errFila } = await adm.rpc('fila_d4sign_proximo', { p_envelope: envelope });
  if (errFila) console.log('Fila D4Sign', errFila.message);
  const f = ((data ?? []) as Fila[])[0];
  if (!f) return null;
  const gravar = (campos: Record<string, unknown>) => adm.from('envelope_fila').update(campos).eq('envelope_id', f.envelope_id).eq('tentativa', f.tentativa);
  let pasta: string | null = null;
  try {
    const { data: e, error: errEnv } = await adm.from('envelopes').select('*').eq('id', f.envelope_id).maybeSingle<Envelope>();
    if (errEnv) throw new ErroD4('Não foi possível ler o envelope. Tente de novo.');
    if (!e || e.status !== 'preparado') { await gravar({ situacao: 'retirado' }); return null; }
    pasta = e.pasta_id;
    await enviarEnvelope(env, adm, e, f);
    await gravar({ situacao: 'enviado', enviado_em: new Date().toISOString(), erro: null });
    return 'enviado';
  } catch (x) {
    if (x instanceof ErroParado) return 'parado';
    if (x instanceof ErroLimite) {
      // a cota acabou antes do previsto: volta para o mesmo lugar da fila e continua de onde parou
      await gravar({ situacao: 'aguardando' }).eq('situacao', 'enviando');
      await adm.from('fila_d4sign_config').update({ pausa_ate: new Date(Date.now() + 30 * 60_000).toISOString() }).eq('id', 1);
      return null;
    }
    const m = x instanceof ErroD4 ? x.message : 'Não foi possível falar com a D4Sign.';
    if (!(x instanceof ErroD4)) console.log('Envio D4Sign', x instanceof Error ? x.message : String(x));
    // resposta clara da D4Sign: o passo não ficou no ar, a próxima tentativa não precisa conferir
    const claro = x instanceof ErroD4 && !(x instanceof ErroIncerto);
    await gravar({ situacao: 'erro', erro: m, ...(claro ? { passo: null } : {}) }).eq('situacao', 'enviando');
    if (pasta) await historico(adm, pasta, 'Envio para a D4Sign não concluído', { erro: m }, f.entrou_por).catch(() => null);
    return { erro: m };
  }
}

/** Envio completo (5 chamadas). Cada etapa concluída fica gravada: ao continuar, nada se repete na D4Sign. */
async function enviarEnvelope(env: EnvD4, adm: SupabaseClient, e: Envelope, f: Fila) {
  const email = f.entrou_por;
  const ETAPAS: EtapaEnvio[] = ['subiu', 'aviso', 'assinantes', 'posicoes'];
  let feita = f.etapa ? ETAPAS.indexOf(f.etapa) : -1;
  const falta = (x: EtapaEnvio) => ETAPAS.indexOf(x) > feita;
  const concluida = async (x: EtapaEnvio) => {
    feita = ETAPAS.indexOf(x);
    const { error } = await adm.from('envelope_fila').update({ etapa: x, batimento: new Date().toISOString() }).eq('envelope_id', e.id).eq('tentativa', f.tentativa);
    if (error) throw new ErroD4('Não foi possível gravar o andamento do envio. Confira no painel da D4Sign antes de tentar de novo.');
  };
  // antes de cada chamada: dá sinal de vida e confere se o envio não foi cancelado nem retomado por outra rotina
  const passo = async (x: Passo) => {
    const { data, error } = await adm.from('envelope_fila').update({ passo: x, batimento: new Date().toISOString() })
      .eq('envelope_id', e.id).eq('tentativa', f.tentativa).eq('situacao', 'enviando').select('envelope_id');
    if (error) throw new ErroD4('Não foi possível gravar o andamento do envio. Tente de novo.');
    if (!data?.length) throw new ErroParado();
  };
  // passo que ficou no ar na tentativa anterior: pode ter dado certo na D4Sign sem o sistema saber
  const ficouNoAr = f.passo;
  const naD4 = async () => {
    const r = (await d4(env, `/documents/${e.d4sign_uuid}/list`)) as unknown;
    return ((Array.isArray(r) ? r[0] : r) ?? {}) as { statusId?: string; list?: AssinanteD4[] };
  };
  const jaSaiu = (statusId?: string) => ['3', '4'].includes(String(statusId ?? ''));   // 3 = aguardando assinaturas, 4 = finalizado
  // problema que não impede o envio: registra e segue; limite de chamadas: para e continua depois
  const tolerar = (acao: string) => (x: unknown) => {
    if (x instanceof ErroLimite) throw x;
    return historico(adm, e.pasta_id, acao, { erro: x instanceof Error ? x.message : String(x) }, email);
  };

  if (falta('subiu')) {
    await passo('preparando');
    if (!e.caminho_envio) throw new ErroD4('O PDF do envelope não foi encontrado. Descarte e monte de novo.');
    const { data: arq } = await adm.storage.from('contratos').download(e.caminho_envio);
    if (!arq) throw new ErroD4('Não foi possível ler o PDF do envelope. Tente de novo.');
    const fd = new FormData();
    fd.append('file', new File([arq], e.nome_envio || 'Contrato.pdf', { type: 'application/pdf' }));
    const destino = await cofre(env, adm);
    await passo('subir');
    const doc = (await d4(env, `/documents/${destino}/upload`, { method: 'POST', body: fd }, 120)) as { uuid?: string };
    if (!doc.uuid) throw new ErroD4('A D4Sign não devolveu o identificador do documento.');
    // retomado por outra rotina enquanto subia: o arquivo que vale é o dela (este fica no cofre, sem ser enviado a ninguém)
    const { data: atual } = await adm.from('envelope_fila').select('tentativa').eq('envelope_id', e.id).maybeSingle();
    if (atual && atual.tentativa !== f.tentativa) throw new ErroParado();
    e.d4sign_uuid = doc.uuid;
    e.documentos = e.documentos.map((d) => ({ ...d, d4sign_uuid: doc.uuid }));
    const { error } = await adm.from('envelopes').update({ d4sign_uuid: doc.uuid, documentos: e.documentos }).eq('id', e.id);
    if (error) throw new ErroD4(`O arquivo subiu para a D4Sign, mas o sistema não conseguiu registrar. Cancele o documento "${doc.uuid}" no cofre da D4Sign e tente de novo.`);
    await concluida('subiu');
  }
  if (falta('aviso')) {
    await passo('aviso');
    await d4(env, `/documents/${e.d4sign_uuid}/webhooks`, { method: 'POST', body: JSON.stringify({ url: `${f.origem}/api/d4sign/webhook` }) })
      .catch(tolerar('Aviso automático de assinaturas não registrado na D4Sign'));
    await concluida('aviso');
  }
  const ordenada = f.assinantes;
  if (falta('assinantes')) {
    const signers = ordenada.map((a) => ({
      email: a.email.trim().toLowerCase(), act: a.testemunha ? '5' : '1', foreign: '0', certificadoicpbr: '0', assinatura_presencial: '0',
      ...(a.canal === 'whatsapp' ? { whatsapp_number: telefone(a.whatsapp || '') } : {}),
    }));
    await passo('assinantes');
    const DIVERGE = 'Os assinantes que estão na D4Sign não batem com a lista. Descarte o envelope e monte de novo.';
    const jaLa = ficouNoAr === 'assinantes' ? (await naD4()).list ?? [] : [];
    if (jaLa.length && jaLa.length !== signers.length) throw new ErroD4(DIVERGE);
    const r = jaLa.length ? jaLa : (await d4(env, `/documents/${e.d4sign_uuid}/createlist`, { method: 'POST', body: JSON.stringify({ signers }) })) as unknown;
    const devolvidos = (Array.isArray(r) ? r : Array.isArray((r as { message?: unknown })?.message) ? (r as { message: unknown[] }).message : []) as { key_signer?: string; email?: string }[];
    // uma chave por assinante, mesmo quando dois usam o mesmo e-mail (casal)
    const sobra = [...devolvidos];
    const chaves = ordenada.map((a) => {
      const k = sobra.findIndex((d) => mesmoContato({ email: a.email, whatsapp: a.canal === 'whatsapp' ? a.whatsapp ?? null : null }, d.email));
      return k < 0 ? null : sobra.splice(k, 1)[0].key_signer ?? null;
    });
    if (jaLa.length && chaves.some((k) => !k)) throw new ErroD4(DIVERGE);
    // resposta sem e-mail reconhecível: vale a ordem do cadastro (quem ficou sem chave recebe as que sobraram)
    if (chaves.filter((k) => !k).length === sobra.length) chaves.forEach((k, i) => { if (!k) chaves[i] = sobra.shift()?.key_signer ?? null; });
    await adm.from('envelope_assinantes').delete().eq('envelope_id', e.id);
    const { error } = await adm.from('envelope_assinantes').insert(ordenada.map((a, i) => ({
      envelope_id: e.id, ordem: Number(a.ordem) || i + 1, papel: a.papel, nome: a.nome, email: a.email.trim().toLowerCase(),
      whatsapp: a.canal === 'whatsapp' ? telefone(a.whatsapp || '') : null, canal: a.canal === 'whatsapp' ? 'whatsapp' : 'email',
      key_signer: chaves[i],
    })));
    if (error) throw new ErroIncerto('Os assinantes foram cadastrados na D4Sign, mas não no sistema. Tente de novo.');
    await concluida('assinantes');
  }
  if (falta('posicoes')) {
    await passo('posicoes');
    // posiciona cada assinatura na linha certa dos documentos gerados pelo sistema (o nome da linha = o nome do assinante)
    const pinos = await pinosDoEnvelope(adm, e, ordenada);
    if (pinos.length) {
      await d4(env, `/documents/${e.d4sign_uuid}/addpins`, { method: 'POST', body: JSON.stringify({ pins: pinos }) }).catch(tolerar('Posição das assinaturas não aplicada'));
    }
    await concluida('posicoes');
  }
  await passo('enviar');
  const saiu = ficouNoAr === 'enviar' && jaSaiu((await naD4()).statusId);
  if (!saiu) await d4(env, `/documents/${e.d4sign_uuid}/sendtosigner`, {
    method: 'POST', body: JSON.stringify({ skip_email: '0', workflow: f.em_ordem ? '1' : '0', message: f.mensagem ?? '' }),
  }).catch(async (x) => {
    if (x instanceof ErroLimite) throw x;
    // sem resposta clara: pergunta à D4Sign se o documento já saiu
    const l = await naD4().catch(() => null);
    if (!jaSaiu(l?.statusId)) throw x;
  });
  const agora = new Date().toISOString();
  await adm.from('envelopes').update({ status: 'enviado', enviado_em: agora }).eq('id', e.id);
  await espelho(adm, e, 'enviado', email);
  const ids = idsContratos(e);
  if (ids.length) await adm.from('contratos').update({ assinatura: 'enviado', enviado_assinatura_em: agora }).in('id', ids);
  await historico(adm, e.pasta_id, 'Envelope enviado para assinatura', { assinantes: ordenada.length, documentos: e.documentos.length }, email);
}

async function hmacHex(chave: string, texto: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(chave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(texto));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Pinos de assinatura: para cada linha de assinatura gravada na emissão, o assinante com o mesmo nome. */
async function pinosDoEnvelope(adm: SupabaseClient, e: Envelope, assinantes: { nome: string; email: string; papel: string }[]) {
  const ids = e.documentos.filter((d) => d.tipo === 'contrato' && d.d4sign_uuid).map((d) => d.id);
  if (!ids.length) return [];
  const { data } = await adm.from('contratos').select('id, dados').in('id', ids);
  const { data: ec } = await adm.from('empreendimento_contrato').select('dados').eq('id', 1).maybeSingle();
  const emp = ((ec as { dados?: Record<string, string> } | null)?.dados ?? {});
  const pinos: Record<string, string>[] = [];
  for (const c of (data ?? []) as { id: string; dados: { assinaturas?: { pagina: number; x: number; y: number; largura: number; nomes: string[] }[] } | null }[]) {
    const doc = e.documentos.find((d) => d.id === c.id);
    for (const p of c.dados?.assinaturas ?? []) {
      const quem = quemAssinaLinha(p, assinantes, emp);
      if (!quem || !doc?.d4sign_uuid) continue;
      // A D4Sign desenha o carimbo com tamanho fixo (cerca de 150 × 78 na escala da página que recebe).
      // Mandamos a página na escala de pixels de um A4 (794 × 1123) para o carimbo ficar com ~40 × 21 mm,
      // centralizado na linha, com a base do carimbo ~1 mm abaixo dela: a assinatura fica logo acima
      // da linha sem cobrir o nome impresso embaixo (ajuste de 23/11 à noite).
      // No teste de 23/11 a D4Sign espalhou as posições ~5% a partir do centro da página na horizontal;
      // compensamos aproximando o centro do carimbo do meio da folha.
      const PX = 794 / 210, PY = 1123 / 297, LARG_MM = 40, ACIMA_MM = 20, ESPALHA = 1.05;
      const centro = 105 + (p.x + p.largura / 2 - 105) / ESPALHA;
      const xMm = Math.max(0, centro - LARG_MM / 2), yMm = Math.max(0, p.y - ACIMA_MM);
      pinos.push({
        document: doc.d4sign_uuid, email: quem.email.trim().toLowerCase(), page: String((doc.pagina_inicial ?? 1) - 1 + p.pagina),
        page_width: '794', page_height: '1123', position_x: String(Math.round(xMm * PX)), position_y: String(Math.round(yMm * PY)), type: '0',
      });
    }
  }
  return pinos;
}

/** POST /api/d4sign/webhook — chamado pela D4Sign quando alguém assina, finaliza ou cancela. */
export async function webhookD4Sign(req: Request, env: EnvD4): Promise<Response> {
  if (req.method !== 'POST' || !env.SUPABASE_SECRET_KEY || !env.D4SIGN_TOKEN) return new Response('ok');
  // A D4Sign manda o aviso em FORM-DATA (multipart): uuid, type_post, message. Aceita também JSON e urlencoded.
  const tipoConteudo = req.headers.get('content-type') || '';
  let uuid = '', tipoPost = '', emailAviso = '';
  if (/multipart\/form-data|x-www-form-urlencoded/i.test(tipoConteudo)) {
    const f = await req.formData().catch(() => null);
    uuid = String(f?.get('uuid') ?? ''); tipoPost = String(f?.get('type_post') ?? ''); emailAviso = String(f?.get('email') ?? '');
  } else {
    const bruto = await req.text();
    try { const j = JSON.parse(bruto) as { uuid?: string; type_post?: string; email?: string }; uuid = String(j.uuid ?? ''); tipoPost = String(j.type_post ?? ''); emailAviso = String(j.email ?? ''); }
    catch { const q = new URLSearchParams(bruto); uuid = q.get('uuid') ?? ''; tipoPost = q.get('type_post') ?? ''; emailAviso = q.get('email') ?? ''; }
    // último recurso: o primeiro UUID que aparecer no corpo
    if (!uuid) uuid = bruto.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? '';
  }
  uuid = uuid.trim();
  if (!/^[0-9a-f-]{36}$/i.test(uuid)) return new Response('ok');
  if (env.D4SIGN_HMAC) {
    const recebido = (req.headers.get('content-hmac') || '').replace(/^sha256=/i, '').toLowerCase();
    if (recebido !== (await hmacHex(env.D4SIGN_HMAC, uuid))) return new Response('assinatura inválida', { status: 401 });
  }
  const adm = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: e } = await adm.from('envelopes').select('*').eq('d4sign_uuid', uuid).maybeSingle<Envelope>();
  if (e) {
    // o aviso já diz o que aconteceu: não gasta chamada da D4Sign (a cota é de 10 por hora)
    const tipo = tipoPost;
    const quem = emailAviso.trim().toLowerCase();
    const falha = await (async () => {
      if (tipo === '4' && quem) {
        const { data: ns } = await adm.from('envelope_assinantes').select('id, email, whatsapp').eq('envelope_id', e.id);
        const alvos = ((ns ?? []) as { id: number; email: string; whatsapp: string | null }[]).filter((n) => mesmoContato(n, quem));
        // um só assinante com esse e-mail: o aviso basta. Nenhum ou mais de um (casal com o mesmo e-mail): pergunta à D4Sign quem foi
        if (alvos.length !== 1) await sincronizar(env, adm, e, 'D4Sign');
        else {
          const { error } = await adm.from('envelope_assinantes').update({ assinado: true, assinado_em: new Date().toISOString(), atualizado_em: new Date().toISOString() })
            .eq('id', alvos[0].id).eq('assinado', false);
          if (error) throw new Error(error.message);
        }
      } else if (tipo === '1') {
        if (e.status !== 'assinado') await concluir(env, adm, e, 'D4Sign');
      } else if (tipo === '3') {
        if (e.status !== 'cancelado') await canceladoNaD4(adm, e, 'D4Sign');
      } else if (tipo !== '2') {
        await sincronizar(env, adm, e, 'D4Sign');
      }
    })().then(() => null, (x: unknown) => (x instanceof Error ? x.message : String(x)));
    const rotulo: Record<string, string> = { '1': 'documento concluído', '2': 'e-mail não entregue', '3': 'documento cancelado', '4': 'assinatura' };
    await historico(adm, e.pasta_id, falha ? 'Aviso da D4Sign recebido, mas não foi possível atualizar' : 'Aviso da D4Sign recebido',
      { tipo: rotulo[tipo] ?? tipo, ...(quem ? { email: quem } : {}), ...(falha ? { erro: falha } : {}) }, 'D4Sign').catch(() => null);
  }
  return new Response('ok');
}
