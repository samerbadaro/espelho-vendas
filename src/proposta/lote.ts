// Proposta de lote (empreendimento horizontal): planos de pagamento da tabela, sem valor presente.
// O plano define desconto, sinal (%, vezes), saldo em séries (mensais, semestrais, anuais),
// juros ao mês e sistema (Price ou sem juros) e o índice de correção. A aprovação é por regra:
// dentro do plano aprova sozinha; fora dele vai para a Sec. Vendas ou para o administrador.
import { comissao, parcelas, somarMesesData, type ConfigEmpreendimento, type Resultado, type Serie, type Unidade, type Aviso } from './motor.ts';

export type Sistema = 'price' | 'sem_juros';
export interface ItemSaldo { periodicidade: 'Mensais' | 'Semestrais' | 'Anuais'; pct: number; qtd: number }
export interface Plano {
  id: string; nome: string;
  desconto: number;          // 0,10 = 10% sobre a tabela (à vista)
  sinal_pct: number;         // 0,075 = 7,5% do valor
  sinal_vezes: number;       // máximo de parcelas do sinal
  saldo: ItemSaldo[];        // % do saldo em cada série (somam 1); vazio = tudo no sinal
  juros_am: number;          // 0,006434 = 0,6434% ao mês
  sistema: Sistema;
  carencia: boolean;         // juros sobre o saldo durante o sinal
  indice: string | null;     // IPCA, IGP-M, INCC… (só informa; a correção é aplicada na cobrança)
}
/** O que o corretor escolheu dentro do plano (o banco confere contra o plano da tabela). */
export interface EscolhaLote {
  plano_id: string; desconto: number; sinal_pct: number; sinal_vezes: number; qtds: number[]; juros_am: number;
  valor: number; alcada?: 'automatica' | 'vendas' | 'admin'; motivos?: string[];
}

const PASSO = { Mensais: 1, Semestrais: 6, Anuais: 12 } as const;
const c2 = (v: number) => Math.round(v * 100) / 100;
export const ROTULO_SISTEMA: Record<Sistema, string> = { price: 'Tabela Price', sem_juros: 'sem juros' };

export const escolhaPadrao = (p: Plano): EscolhaLote => ({
  plano_id: p.id, desconto: p.desconto, sinal_pct: p.sinal_pct, sinal_vezes: p.sinal_vezes,
  qtds: p.saldo.map((s) => s.qtd), juros_am: p.juros_am, valor: 0,
});

/** Parcela pela Price (ou valor ÷ n sem juros). */
const prestacao = (pv: number, i: number, n: number) => (n <= 0 ? 0 : i > 0 ? (pv * i) / (1 - (1 + i) ** -n) : pv / n);

/**
 * Séries da proposta: sinal a partir da data base (ato) e, depois do sinal, o saldo em cada série.
 * Saldo com carência: corre juros durante os meses do sinal (como a planilha: FV do saldo no fim do sinal).
 */
export function seriesDoPlano(p: Plano, e: EscolhaLote, preco: number, dataBase: string, dia: number): Serie[] {
  const valor = c2(preco * (1 - e.desconto));
  const vezes = Math.max(1, e.sinal_vezes);
  const sinal = c2(valor * e.sinal_pct);
  const out: Serie[] = [{ id: 'sinal', qtd: vezes, periodicidade: 'Sinal', vencimento: dataBase, valor: c2(sinal / vezes) }];
  const resto = c2(valor - c2(sinal / vezes) * vezes);
  if (resto <= 0.009 || !p.saldo.length) {
    // tudo no sinal: o arredondamento vai para a primeira parcela
    if (Math.abs(resto) > 0.004) out.unshift({ id: 'ajuste', qtd: 1, periodicidade: 'Sinal', vencimento: dataBase, valor: c2(resto) });
    return out.filter((s) => s.valor > 0);
  }
  const i = p.sistema === 'price' ? e.juros_am : 0;
  const saldo = p.carencia && i > 0 ? resto * (1 + i) ** vezes : resto;
  const base = somarMesesData(dataBase, vezes);
  const venc = (meses: number) => { const d = somarMesesData(base, meses); return d.slice(0, 8) + String(Math.min(dia, 28)).padStart(2, '0'); };
  p.saldo.forEach((s, k) => {
    const n = e.qtds[k] ?? s.qtd;
    const passo = PASSO[s.periodicidade];
    const ip = i > 0 ? (1 + i) ** passo - 1 : 0;
    out.push({ id: `s${k}`, qtd: n, periodicidade: s.periodicidade, vencimento: venc(passo - 1), valor: c2(prestacao(saldo * s.pct, ip, n)) });
  });
  return out;
}

/** Regras do plano: o que foge dele e quem aprova. */
export function regrasDoPlano(p: Plano, e: EscolhaLote, comissaoCoberta: boolean, automatica: boolean) {
  const vendas: string[] = [], admin: string[] = [];
  if (e.desconto > p.desconto + 1e-9) admin.push(`desconto de ${pct(e.desconto)} (o plano dá ${pct(p.desconto)})`);
  if (p.sistema === 'price' && e.juros_am < p.juros_am - 1e-9) admin.push(`juros de ${pct(e.juros_am, 4)} ao mês (o plano pede ${pct(p.juros_am, 4)})`);
  if (e.sinal_pct < p.sinal_pct - 1e-9) vendas.push(`sinal de ${pct(e.sinal_pct)} (mínimo ${pct(p.sinal_pct)})`);
  if (e.sinal_vezes > p.sinal_vezes) vendas.push(`sinal em ${e.sinal_vezes}x (máximo ${p.sinal_vezes}x)`);
  p.saldo.forEach((s, k) => { if ((e.qtds[k] ?? s.qtd) > s.qtd) vendas.push(`${e.qtds[k]} ${s.periodicidade.toLowerCase()} (máximo ${s.qtd})`); });
  if (!comissaoCoberta) vendas.push('sinal não cobre a comissão');
  const alcada: EscolhaLote['alcada'] = admin.length ? 'admin' : vendas.length || !automatica ? 'vendas' : 'automatica';
  return { alcada, motivos: [...admin, ...vendas] };
}
const pct = (v: number, casas = 2) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: casas })}%`;

/** Resultado no formato do motor (sem valor presente), para a tela, a carta e o envio. */
export function resultadoLote(cfg: ConfigEmpreendimento, u: Unidade, p: Plano, e: EscolhaLote, series: Serie[], op: {
  dataMinima: string; comissaoPercentual?: number; parteDoSinal?: number; coordenacao?: number; coordenacaoParcelas?: number; automatica: boolean;
}): Resultado & { escolha: EscolhaLote } {
  const preco = u.preco ?? 0;
  const valor = c2(preco * (1 - e.desconto));
  const ps = parcelas(cfg, series);
  const totalNominal = c2(ps.reduce((t, x) => t + x.valor, 0));
  const com = comissao(ps, valor, op.comissaoPercentual ?? cfg.comissao.percentual, op.parteDoSinal ?? cfg.comissao.parteDoSinal,
    op.coordenacao ?? cfg.comissao.coordenacao ?? 0, op.coordenacaoParcelas ?? cfg.comissao.coordenacaoParcelas ?? 2,
    cfg.comissao.mesesMax ? somarMesesData(op.dataMinima, cfg.comissao.mesesMax) : undefined);
  const regra = regrasDoPlano(p, e, com.naoCoberta <= 0.005, op.automatica);
  const avisos: Aviso[] = [];
  if (series.some((s) => s.vencimento < op.dataMinima)) avisos.push({ nivel: 'erro', texto: 'Há vencimento antes da data da proposta.' });
  for (const m of regra.motivos) avisos.push({ nivel: 'alerta', texto: `Fora do plano: ${m}.` });
  const vazio = { parcelas: [], total: preco, vpl: 0, m2: u.area ? preco / u.area : 0 };
  return {
    preco, tabela: vazio, proposta: { parcelas: ps, total: totalNominal, vpl: 0, m2: u.area ? valor / u.area : 0 },
    variacaoVPL: 0, diferencaVPL: 0, marcos: [], comissao: com, avisos, aprovado: !avisos.some((a) => a.nivel === 'erro'),
    escolha: { ...e, valor, alcada: regra.alcada, motivos: regra.motivos },
  };
}
