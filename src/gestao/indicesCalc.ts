// Cálculos dos índices (puros, testáveis): acumulados, número-índice e correção entre meses.
import { somarMeses } from './formatos.ts';

export type LinhaIndice = { mes: string; variacao: number | null; valor: number | null };

/** Completa a variação das séries em valor (CUB: valor do mês ÷ valor do mês anterior). */
export function comVariacao(linhas: LinhaIndice[]): LinhaIndice[] {
  const ord = [...linhas].sort((a, b) => a.mes.localeCompare(b.mes));
  return ord.map((l, i) => {
    if (l.variacao != null || l.valor == null) return l;
    const ant = ord[i - 1];
    const variacao = ant?.valor && ant.mes === somarMeses(l.mes, -1) ? (l.valor / ant.valor - 1) * 100 : null;
    return { ...l, variacao };
  });
}

/** Fator acumulado das variações de 'de' até 'ate' (inclusive). Nulo se faltar algum mês. */
export function fatorAcumulado(linhas: LinhaIndice[], de: string, ate: string): number | null {
  if (ate < de) return null;
  const mapa = new Map(linhas.map((l) => [l.mes, l.variacao]));
  let f = 1;
  for (let m = de; m <= ate; m = somarMeses(m, 1)) {
    const v = mapa.get(m);
    if (v == null) return null;
    f *= 1 + v / 100;
  }
  return f;
}

/** Acumulado no ano e em 12 meses até o mês informado, em %. */
export function acumulados(linhas: LinhaIndice[], ate: string) {
  const ano = fatorAcumulado(linhas, `${ate.slice(0, 4)}-01-01`, ate);
  const doze = fatorAcumulado(linhas, somarMeses(ate, -11), ate);
  return { ano: ano == null ? null : (ano - 1) * 100, dozeMeses: doze == null ? null : (doze - 1) * 100 };
}

/** Número-índice com base 100 no primeiro mês da lista. */
export function numeroIndice(linhas: LinhaIndice[]): { mes: string; indice: number }[] {
  const ord = [...linhas].filter((l) => l.variacao != null).sort((a, b) => a.mes.localeCompare(b.mes));
  let i = 100;
  return ord.map((l, k) => { if (k > 0) i *= 1 + (l.variacao as number) / 100; return { mes: l.mes, indice: i }; });
}
