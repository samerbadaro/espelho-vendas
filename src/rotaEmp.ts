// Empreendimento da aba: vem do endereço (/e/<endereço>/painel/...).
// O resto do sistema continua usando "/painel/..."; aqui o prefixo entra e sai.
const m = window.location.pathname.match(/^\/e\/([a-z0-9][a-z0-9-]{1,39})(\/.*)?$/);
export const slugAba: string | null = m?.[1] ?? null;
export const baseAba = slugAba ? `/e/${slugAba}` : '';
/** Caminho sem o prefixo do empreendimento. */
export const semBase = (p: string) => (baseAba && p.startsWith(baseAba) ? p.slice(baseAba.length) || '/' : p);
/** Caminho do painel com o prefixo do empreendimento da aba. */
export const comBase = (p: string) => (baseAba && p.startsWith('/painel') ? baseAba + p : p);
/** Entra num empreendimento (recarrega: marca, dados e tempo real passam a ser dele). */
export const entrarNoEmpreendimento = (slug: string, caminho = '/painel') => { window.location.href = `/e/${slug}${caminho}`; };
export const irParaVitrine = () => { window.location.href = '/painel'; };

// Incorporadora do endereço: <incorporadora>.gestorsv.com.br (ou .gestorlm.com.br). Endereços de teste e locais ficam na padrão.
const NAO_INCORPORADORA = new Set(['www', 'teste', 'homolog', 'localhost', 'console']);
const primeiro = window.location.hostname.split('.')[0]?.toLowerCase() ?? '';
export const slugIncorporadora: string | null =
  window.location.hostname.split('.').length > 2 && !window.location.hostname.endsWith('.workers.dev') && /^[a-z0-9][a-z0-9-]{1,39}$/.test(primeiro) && !NAO_INCORPORADORA.has(primeiro) ? primeiro : null;
