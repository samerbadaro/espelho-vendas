// Quem assina em cada linha de assinatura dos documentos gerados (usado na tela do envelope e no servidor, ao
// mandar as posições para a D4Sign). Cada linha guarda os textos impressos embaixo dela: a linha é do assinante
// cujo nome aparece ali; as linhas da VENDEDORA (SPE) e da coordenação casam pelo papel.

export interface LinhaAssinatura { pagina: number; x: number; y: number; largura: number; nomes: string[] }
export interface AssinanteLinha { nome: string; email: string; papel: string }

export const normalNome = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export function quemAssinaLinha<A extends AssinanteLinha>(linha: Pick<LinhaAssinatura, 'nomes'>, assinantes: A[], emp: Record<string, string>): A | undefined {
  const nomes = (linha.nomes ?? []).map(normalNome).filter((n) => n.length >= 3);
  const daVendedora = [emp['vendedora.assinante'], emp['vendedora.razao_social'], emp['incorporadora.razao_social'], 'VENDEDORA']
    .filter(Boolean).map((x) => normalNome(String(x)));
  const daCoordenacao = [emp['coordenacao.razao_social']].filter(Boolean).map((x) => normalNome(String(x)));
  // primeiro, o nome de uma pessoa (vale mais que a razão social: na PJ e na imobiliária a linha traz empresa + pessoa)
  const pessoa = assinantes.find((a) => {
    const n = normalNome(a.nome || '');
    return n.length >= 3 && nomes.some((x) => x === n || x.includes(n) || (x.length >= 8 && n.includes(x)));
  });
  if (pessoa) return pessoa;
  if (nomes.some((x) => daVendedora.includes(x))) return assinantes.find((a) => /incorporadora|vendedora/i.test(a.papel));
  if (nomes.some((x) => daCoordenacao.includes(x))) return assinantes.find((a) => /coordena/i.test(a.papel));
  return undefined;
}
