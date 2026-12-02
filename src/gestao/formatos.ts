// Formatos e datas por mês (sempre 'aaaa-mm-01'), usados pela Gestão do Empreendimento e pelos Índices.

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** '2026-12-01' -> 'dez/26' */
export const mesCurto = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
/** '2026-12-01' -> 'dez/2026' */
export const mesLongo = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;

export function somarMeses(m: string, n: number): string {
  const a = Number(m.slice(0, 4)), mm = Number(m.slice(5, 7)) - 1 + n;
  const ano = a + Math.floor(mm / 12), mes = ((mm % 12) + 12) % 12;
  return `${ano}-${String(mes + 1).padStart(2, '0')}-01`;
}
/** Quantos meses de a até b (b - a). */
export const difMeses = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
/** Lista de meses de a até b, inclusive. */
export function listaMeses(a: string, b: string): string[] {
  const n = difMeses(a, b);
  return n < 0 ? [] : Array.from({ length: n + 1 }, (_, i) => somarMeses(a, i));
}
export const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
/** 'aaaa-mm' (input type=month) <-> 'aaaa-mm-01' */
export const paraInputMes = (m: string | null | undefined) => (m ? m.slice(0, 7) : '');
export const deInputMes = (v: string) => (v ? `${v}-01` : '');

export const real = (v: number | null | undefined, casas = 0) =>
  v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas, maximumFractionDigits: casas });
export const numero = (v: number | null | undefined, casas = 0) =>
  v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
export const pct = (v: number | null | undefined, casas = 2) =>
  v == null || !Number.isFinite(v) ? '—' : `${v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
/** Valor em reais curto para eixos: 1,2 mi */
export const realCurto = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} bi`;
  if (a >= 1e6) return `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (a >= 1e3) return `${(v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
  return v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
};
