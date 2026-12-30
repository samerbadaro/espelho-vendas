// Liga cada assinante da D4Sign ao assinante do nosso envelope, um para um. Usado no servidor (worker/d4sign.ts).
// Casos que uma busca simples por chave ou e-mail erra: casal com o mesmo e-mail, assinante trocado no painel da
// D4Sign (a chave muda) e assinante por WhatsApp (a D4Sign devolve o número no lugar do e-mail).
import { normalNome } from './pinos';

export interface AssinanteNosso { id: number; ordem: number; nome: string | null; email: string; whatsapp: string | null; key_signer: string | null }
export interface AssinanteD4 { key_signer?: string; user_name?: string; email?: string; signed?: string | number; sign_info?: { date_signed?: string } }

const digitos = (t?: string | null) => (t ?? '').replace(/\D/g, '');

/** O endereço da D4Sign (e-mail ou número de WhatsApp) é o deste assinante? */
export function mesmoContato(n: Pick<AssinanteNosso, 'email' | 'whatsapp'>, contato?: string | null): boolean {
  const c = (contato ?? '').trim().toLowerCase();
  if (!c) return false;
  if (c.includes('@')) return n.email.trim().toLowerCase() === c;
  const a = digitos(n.whatsapp), b = digitos(c);
  return a.length >= 10 && b.length >= 10 && (a.endsWith(b) || b.endsWith(a));
}

export function casarAssinantes<S extends AssinanteD4>(nossos: AssinanteNosso[], deles: S[]): { pares: { nosso: AssinanteNosso; d4: S }[]; sobraram: S[] } {
  const livres = [...nossos].sort((a, b) => a.ordem - b.ordem || a.id - b.id);
  let resta = [...deles];
  const pares: { nosso: AssinanteNosso; d4: S }[] = [];
  const passo = (igual: (n: AssinanteNosso, s: S) => boolean) => {
    resta = resta.filter((s) => {
      const i = livres.findIndex((n) => igual(n, s));
      if (i < 0) return true;
      pares.push({ nosso: livres.splice(i, 1)[0], d4: s });
      return false;
    });
  };
  const mesmoNome = (n: AssinanteNosso, s: S) => { const a = normalNome(n.nome ?? ''), b = normalNome(s.user_name ?? ''); return a.length >= 5 && a === b; };
  passo((n, s) => mesmoNome(n, s) && mesmoContato(n, s.email));       // casal com o mesmo e-mail: o nome separa
  passo((n, s) => !!s.key_signer && n.key_signer === s.key_signer && (mesmoContato(n, s.email) || !s.email));
  passo((n, s) => mesmoContato(n, s.email));                          // chave trocada ou ainda não gravada
  passo((n, s) => !!s.key_signer && n.key_signer === s.key_signer);   // e-mail trocado, mesma chave
  passo(mesmoNome);                                                   // e-mail e chave trocados na D4Sign
  return { pares, sobraram: resta };
}
