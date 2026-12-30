// API do Console Gestor SV: só a equipe (banco do Console) chega aqui; o que muda o sistema dos clientes
// usa a chave secreta do sistema, guardada como segredo no Cloudflare.
import { createClient } from '@supabase/supabase-js';

interface EnvConsole {
  SUPABASE_URL: string;
  SUPABASE_SECRET_KEY?: string;
  CONSOLE_SUPABASE_URL?: string;
  CONSOLE_PUBLISHABLE_KEY?: string;
}
type Papel = 'admin' | 'comercial' | 'leitura';

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const erro = (mensagem: string, status = 400) => json({ erro: mensagem }, status);

const MENSAGENS: Record<string, string> = {
  ENDERECO_OU_SIGLA_EM_USO: 'Esse endereço ou sigla já está em uso.',
  DADOS_INVALIDOS: 'Confira nome, endereço (letras minúsculas, números e hífen) e sigla (até 6 letras ou números).',
  DIMENSOES_INVALIDAS: 'Confira os andares e as unidades por andar.',
  ESTRUTURA_INVALIDA: 'Confira a estrutura do prédio (subsolos, mezaninos, garagens e lazer).',
  INCORPORADORA_NAO_ENCONTRADA: 'A incorporadora não foi encontrada no sistema.',
  EMPREENDIMENTO_DE_OUTRA_INCORPORADORA: 'Este empreendimento é de outra incorporadora.',
  PLANO_INVALIDO: 'Plano inválido.',
  MODULO_INVALIDO: 'Função inválida.',
};
const traduzir = (m?: string) => Object.entries(MENSAGENS).find(([k]) => m?.includes(k))?.[1] ?? 'Não foi possível concluir. Tente de novo.';

// Só minúsculas e números, em blocos e sem os parecidos (l, i, o, 0, 1): dá para ler numa foto ou ditar sem errar.
function senhaProvisoria() {
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  const n = new Uint32Array(12); crypto.getRandomValues(n);
  return Array.from(n, (x) => letras[x % letras.length]).join('').replace(/(.{4})(?=.)/g, '$1-');
}

export async function apiConsole(req: Request, env: EnvConsole, rota: string): Promise<Response> {
  if (req.method !== 'POST') return erro('Use POST.', 405);
  if (!env.CONSOLE_SUPABASE_URL || !env.CONSOLE_PUBLISHABLE_KEY || !env.SUPABASE_SECRET_KEY) return erro('Console não configurado neste ambiente.', 503);
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return erro('Entre no Console de novo.', 401);
  const daEquipe = createClient(env.CONSOLE_SUPABASE_URL, env.CONSOLE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: papelData, error: ePapel } = await daEquipe.rpc('papel_console');
  if (ePapel) return erro('Entre no Console de novo.', 401);
  const papel = papelData as Papel | null;
  if (!papel) return erro('Sem acesso ao Console.', 403);
  const pode = (...p: Papel[]) => p.includes(papel);

  const sis = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  let corpo: Record<string, unknown> = {};
  try { corpo = await req.json(); } catch { /* sem corpo */ }

  if (rota === '/api/console/resumo') {
    const { data, error } = await sis.rpc('console_resumo');
    return error ? erro('Não foi possível ler o sistema.', 502) : json(data);
  }

  if (rota === '/api/console/incorporadora') {
    if (!pode('admin', 'comercial')) return erro('Seu perfil não pode fazer isso.', 403);
    const slug = String(corpo.slug || '').trim().toLowerCase();
    const nome = String(corpo.nome || '').trim();
    if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug) || nome.length < 2) return erro('Informe o nome e um endereço com letras minúsculas, números e hífen.');
    const plano = ['essencial', 'comercial', 'completo'].includes(String(corpo.plano_padrao)) ? String(corpo.plano_padrao) : 'completo';
    const { data, error } = await sis.rpc('console_salvar_incorporadora', { p_slug: slug, p_nome: nome, p_plano_padrao: plano });
    return error ? erro(traduzir(error.message)) : json({ ok: true, id: data });
  }

  if (rota === '/api/console/plano') {
    if (!pode('admin')) return erro('Só o administrador muda planos.', 403);
    const { error } = await sis.rpc('console_definir_plano', { p_emp: String(corpo.empreendimento_id || ''), p_plano: String(corpo.plano || '') });
    return error ? erro(traduzir(error.message)) : json({ ok: true });
  }

  if (rota === '/api/console/modulo') {
    if (!pode('admin')) return erro('Só o administrador liga e desliga funções.', 403);
    const ligado = corpo.ligado === true ? true : corpo.ligado === false ? false : null;
    const { error } = await sis.rpc('console_ajustar_modulo', {
      p_inc: String(corpo.incorporadora_id || ''), p_emp: corpo.empreendimento_id ? String(corpo.empreendimento_id) : null,
      p_modulo: String(corpo.modulo || ''), p_ligado: ligado,
    });
    return error ? erro(traduzir(error.message)) : json({ ok: true });
  }

  if (rota === '/api/console/empreendimento') {
    if (!pode('admin', 'comercial')) return erro('Seu perfil não pode fazer isso.', 403);
    const { data, error } = await sis.rpc('console_criar_empreendimento', { p_inc: String(corpo.incorporadora_id || ''), p_dados: corpo.dados ?? {} });
    return error ? erro(traduzir(error.message)) : json({ ok: true, id: data });
  }

  if (rota === '/api/console/ativar') {
    if (!pode('admin')) return erro('Só o administrador ativa empreendimentos.', 403);
    const { error } = await sis.from('empreendimentos').update({ ativo: corpo.ativo === true }).eq('id', String(corpo.empreendimento_id || ''));
    return error ? erro('Não foi possível mudar o empreendimento.') : json({ ok: true });
  }

  // primeiro administrador da incorporadora (login novo com senha provisória, ou acesso a um login que já existe)
  if (rota === '/api/console/admin') {
    if (!pode('admin', 'comercial')) return erro('Seu perfil não pode fazer isso.', 403);
    const inc = String(corpo.incorporadora_id || '');
    const email = String(corpo.email || '').trim().toLowerCase();
    const nome = String(corpo.nome || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || nome.split(/\s+/).length < 2) return erro('Informe o nome completo e um e-mail válido.');
    const { data: incOk } = await sis.from('incorporadoras').select('id').eq('id', inc).maybeSingle();
    if (!incOk) return erro('A incorporadora ainda não foi ativada no sistema.');
    const { data: existente } = await sis.from('vinculos').select('user_id').ilike('email', email).limit(1).maybeSingle();
    if (existente) {
      const { data: aqui } = await sis.from('vinculos').select('user_id').eq('user_id', existente.user_id).eq('incorporadora_id', inc).maybeSingle();
      if (aqui) return erro('Este e-mail já tem acesso a esta incorporadora.');
      const { error } = await sis.from('vinculos').insert({ user_id: existente.user_id, email, nome, papel: 'admin', incorporadora_id: inc, trocar_senha: false });
      return error ? erro('Não foi possível dar o acesso.') : json({ ok: true, existente: true });
    }
    const senha = senhaProvisoria();
    const criado = await sis.auth.admin.createUser({ email, password: senha, email_confirm: true });
    if (criado.error || !criado.data.user) return erro('Não foi possível criar o login.');
    const { error } = await sis.from('vinculos').insert({ user_id: criado.data.user.id, email, nome, papel: 'admin', incorporadora_id: inc, trocar_senha: true });
    if (error) { await sis.auth.admin.deleteUser(criado.data.user.id); return erro('Não foi possível salvar o acesso.'); }
    return json({ ok: true, senha });
  }

  // administradores da incorporadora, para gerar senha nova quando a provisória se perde
  if (rota === '/api/console/admins') {
    const { data, error } = await sis.from('vinculos').select('user_id, nome, email').eq('incorporadora_id', String(corpo.incorporadora_id || '')).eq('papel', 'admin').order('nome');
    return error ? erro('Não foi possível ler os administradores.', 502) : json({ admins: data ?? [] });
  }

  if (rota === '/api/console/senha') {
    if (!pode('admin')) return erro('Só o administrador do Console gera senha nova.', 403);
    const { data: alvo } = await sis.from('vinculos').select('user_id, email').eq('user_id', String(corpo.user_id || ''))
      .eq('incorporadora_id', String(corpo.incorporadora_id || '')).eq('papel', 'admin').maybeSingle();
    if (!alvo) return erro('Este login não é administrador desta incorporadora.', 404);
    const senha = senhaProvisoria();
    const { error } = await sis.auth.admin.updateUserById(alvo.user_id, { password: senha });
    if (error) return erro('Não foi possível gerar a senha nova.');
    await sis.from('vinculos').update({ trocar_senha: true }).eq('user_id', alvo.user_id);
    return json({ ok: true, email: alvo.email, senha });
  }

  return erro('Endereço não encontrado.', 404);
}
