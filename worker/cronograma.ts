/**
 * Avisos por e-mail do cronograma de incorporação (Brevo). Os e-mails de cada ação ficam na própria ação
 * (crono_tarefas.emails): não precisam ter login no sistema.
 *  - ao concluir: avisa os e-mails da ação concluída e os das ações que ficaram liberadas para começar;
 *  - uma vez por dia (cron): avisa as ações que vencem em até 2 dias úteis ou já venceram.
 * Remetente: o mesmo configurado em Leads › Configuração. Sem a chave BREVO_API_KEY, nada é enviado.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface EnvCrono { SUPABASE_URL: string; SUPABASE_SECRET_KEY?: string; BREVO_API_KEY?: string }
type Tarefa = { id: string; projeto_id: string; codigo: number; nome: string; responsavel: string | null; emails: string[]; fim_prev: string | null; status: string; aplica: boolean; ultimo_aviso: string | null };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const dataBr = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—');

async function remetente(adm: SupabaseClient) {
  const { data } = await adm.from('leads_config').select('remetente_email, remetente_nome, url_app').not('remetente_email', 'is', null).order('id').limit(1).maybeSingle();
  return data as { remetente_email: string; remetente_nome: string | null; url_app: string | null } | null;
}

async function enviar(env: EnvCrono, de: { remetente_email: string; remetente_nome: string | null }, para: string[], assunto: string, linhas: string[], link: string | null) {
  const validos = [...new Set(para.map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))];
  if (!validos.length || !env.BREVO_API_KEY) return false;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">${linhas.map((l) => `<p>${esc(l)}</p>`).join('')}${link ? `<p><a href="${esc(link)}" style="display:inline-block;padding:10px 16px;background:#2F4F3E;color:#fff;text-decoration:none;border-radius:6px">Abrir o cronograma</a></p>` : ''}<p style="color:#888;font-size:12px">Aviso automático do Gestor SV.</p></div>`;
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { email: de.remetente_email, name: de.remetente_nome || 'Gestor' }, to: validos.map((email) => ({ email })), subject: assunto, htmlContent: html, textContent: linhas.join('\n') + (link ? `\n${link}` : '') }),
  });
  return r.ok;
}

/** Chamado pela tela ao concluir uma ação. */
export async function avisarConclusao(env: EnvCrono, adm: SupabaseClient, projetoId: string, concluida: number, liberadas: number[]) {
  if (!env.BREVO_API_KEY) return { enviados: 0, motivo: 'E-mail não configurado (falta a chave do Brevo no servidor).' };
  const de = await remetente(adm);
  if (!de) return { enviados: 0, motivo: 'Configure o remetente em Leads › Configuração.' };
  const [{ data: proj }, { data: ts }] = await Promise.all([
    adm.from('crono_projetos').select('id, nome').eq('id', projetoId).maybeSingle(),
    adm.from('crono_tarefas').select('id, projeto_id, codigo, nome, responsavel, emails, fim_prev, status, aplica, ultimo_aviso').eq('projeto_id', projetoId).in('codigo', [concluida, ...liberadas]),
  ]);
  if (!proj || !ts) return { enviados: 0, motivo: 'Projeto não encontrado.' };
  const link = de.url_app ? `${de.url_app.replace(/\/+$/, '')}/painel/cronograma/${projetoId}` : null;
  let enviados = 0;
  const c = (ts as Tarefa[]).find((t) => t.codigo === concluida);
  if (c && c.status === 'concluida' && c.emails?.length) {
    if (await enviar(env, de, c.emails, `${proj.nome}: concluída — ${c.nome}`, [`${proj.nome}`, `A ação "${c.nome}" foi concluída.`, c.responsavel ? `Responsável: ${c.responsavel}.` : ''].filter(Boolean), link)) enviados++;
  }
  for (const t of (ts as Tarefa[]).filter((x) => x.codigo !== concluida && x.aplica && x.status === 'nao_iniciada' && x.emails?.length)) {
    if (await enviar(env, de, t.emails, `${proj.nome}: pode começar — ${t.nome}`, [`${proj.nome}`, `A ação "${t.nome}" está liberada para começar${c ? ` (concluíram "${c.nome}")` : ''}.`, t.responsavel ? `Responsável: ${t.responsavel}.` : '', `Término previsto: ${dataBr(t.fim_prev)}.`].filter(Boolean), link)) enviados++;
  }
  return { enviados };
}

/** Uma vez por dia: ações que vencem em até 2 dias ou já venceram. */
export async function rotinaCronograma(env: EnvCrono) {
  if (!env.SUPABASE_SECRET_KEY || !env.BREVO_API_KEY) return;
  const adm = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); // horário de Brasília
  const limite = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
  const { data: ts } = await adm.from('crono_tarefas').select('id, projeto_id, codigo, nome, responsavel, emails, fim_prev, status, aplica, ultimo_aviso')
    .neq('status', 'concluida').eq('aplica', true).eq('grupo', false).lte('fim_prev', limite).neq('emails', '{}').limit(200);
  const pendentes = ((ts ?? []) as Tarefa[]).filter((t) => t.ultimo_aviso !== hoje);
  if (!pendentes.length) return;
  const de = await remetente(adm);
  if (!de) return;
  const { data: projs } = await adm.from('crono_projetos').select('id, nome, arquivado, incorporadora_id').in('id', [...new Set(pendentes.map((t) => t.projeto_id))]);
  // cronograma desligado no Console: a empresa não recebe os avisos
  const desligadas = new Set<string>();
  for (const inc of new Set(((projs ?? []) as { incorporadora_id: string }[]).map((p) => p.incorporadora_id))) {
    const { data: mods } = await adm.rpc('modulos_da_incorporadora', { p_inc: inc });
    if (Array.isArray(mods) && !mods.includes('cronograma')) desligadas.add(inc);
  }
  const nome = new Map(((projs ?? []) as { id: string; nome: string; arquivado: boolean; incorporadora_id: string }[]).filter((p) => !p.arquivado && !desligadas.has(p.incorporadora_id)).map((p) => [p.id, p.nome]));
  for (const t of pendentes) {
    const p = nome.get(t.projeto_id);
    if (!p) continue;
    const venceu = (t.fim_prev ?? '') < hoje;
    const link = de.url_app ? `${de.url_app.replace(/\/+$/, '')}/painel/cronograma/${t.projeto_id}` : null;
    await enviar(env, de, t.emails, `${p}: ${venceu ? 'vencida' : 'vence em breve'} — ${t.nome}`,
      [p, venceu ? `A ação "${t.nome}" passou do término previsto (${dataBr(t.fim_prev)}).` : `A ação "${t.nome}" vence em ${dataBr(t.fim_prev)}.`, t.responsavel ? `Responsável: ${t.responsavel}.` : ''].filter(Boolean), link);
    await adm.from('crono_tarefas').update({ ultimo_aviso: hoje }).eq('id', t.id);
  }
}
