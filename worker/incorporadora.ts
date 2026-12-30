// Incorporadora da vez no servidor (134/135): a mesma regra do banco.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const NAO_INCORPORADORA = new Set(['www', 'teste', 'homolog', 'localhost', 'console']);

/** <incorporadora>.gestorsv.com.br (ou .gestorlm.com.br) → "incorporadora"; endereços de teste, locais e o provisório do Cloudflare (workers.dev) → nada. */
export function slugDoEndereco(req: Request): string | null {
  const partes = new URL(req.url).hostname.split('.');
  return partes.length > 2 && partes.slice(-2).join('.') !== 'workers.dev' && !NAO_INCORPORADORA.has(partes[0]) ? partes[0].toLowerCase() : null;
}

/** Incorporadora do endereço; sem endereço próprio, a primeira cadastrada. */
export async function incorporadoraDoEndereco(req: Request, adm: SupabaseClient): Promise<string | null> {
  const slug = slugDoEndereco(req);
  if (slug) {
    const { data } = await adm.from('incorporadoras').select('id').eq('slug', slug).eq('ativo', true).maybeSingle();
    if (data) return (data as { id: string }).id;
  }
  const { data } = await adm.from('incorporadoras').select('id').order('criado_em').limit(1).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

/** Banco com o login de quem chamou, já na incorporadora do endereço (o login pode ter acesso a várias). */
export function clienteDoUsuario(req: Request, env: { SUPABASE_URL: string; SUPABASE_PUBLISHABLE_KEY: string }, token: string): SupabaseClient {
  const slug = slugDoEndereco(req);
  return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}`, ...(slug ? { 'x-incorporadora': slug } : {}) } },
  });
}

/** A pasta é da incorporadora? Para rotas que usam a chave secreta, que não passa pelas regras do banco. */
export async function pastaDaIncorporadora(adm: SupabaseClient, pasta: string, incorporadora: string): Promise<boolean> {
  const { data: p } = await adm.from('pastas').select('empreendimento_id').eq('id', pasta).maybeSingle();
  const emp = (p as { empreendimento_id?: string } | null)?.empreendimento_id;
  if (!emp) return false;
  const { data: e } = await adm.from('empreendimentos').select('id').eq('id', emp).eq('incorporadora_id', incorporadora).maybeSingle();
  return !!e;
}

export interface Vinculo { user_id: string; email: string; papel: string; imobiliaria_id: string | null; incorporadora_id: string }

/** Vínculo de quem chamou, na incorporadora da vez (a do endereço, a escolhida ou a mais antiga). */
export async function vinculoDoChamador(req: Request, adm: SupabaseClient,
  env: { SUPABASE_URL: string; SUPABASE_PUBLISHABLE_KEY?: string }, token: string): Promise<Vinculo | null> {
  if (!env.SUPABASE_PUBLISHABLE_KEY) return null;
  const comoUsuario = clienteDoUsuario(req, { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_PUBLISHABLE_KEY }, token);
  const { data: inc } = await comoUsuario.rpc('minha_incorporadora');
  const i = inc as { id: string; outro_endereco?: boolean } | null;
  if (!i?.id || i.outro_endereco) return null;
  const { data: u } = await adm.auth.getUser(token);
  if (!u?.user) return null;
  const { data: v } = await adm.from('vinculos').select('user_id, email, papel, imobiliaria_id, incorporadora_id')
    .eq('user_id', u.user.id).eq('incorporadora_id', i.id).maybeSingle();
  return (v as Vinculo | null) ?? null;
}
