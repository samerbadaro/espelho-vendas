// Motor da Gestão do Empreendimento: monta a fotografia mês a mês (realizado + a realizar).
// Puro (sem banco e sem tela), para ser testado em testes/gestao.ts.
//
// Convenção de sinais: todos os valores são guardados POSITIVOS. O grupo de cada classe diz se ela
// soma ou subtrai no resultado (receitas somam; custos, inadimplência, juros e amortização subtraem).
import { listaMeses, somarMeses, difMeses } from './formatos.ts';

export type Grupo = 'receita' | 'custo' | 'financiamento';
export type ClasseDef = { id: string; nome: string; grupo: Grupo; sinal: 1 | -1; calculada?: boolean; ajuda?: string };

export const CLASSES: ClasseDef[] = [
  { id: 'receita_realizada', nome: 'Realizada', grupo: 'receita', sinal: 1, ajuda: 'Recebido até a data de corte' },
  { id: 'receita_garantida', nome: 'Garantida', grupo: 'receita', sinal: 1, ajuda: 'Carteira a receber das unidades vendidas' },
  { id: 'receita_estoque', nome: 'A realizar (estoque)', grupo: 'receita', sinal: 1, calculada: true, ajuda: 'Estoque × fluxo da tabela × velocidade de vendas' },
  { id: 'outras_receitas', nome: 'Outras receitas', grupo: 'receita', sinal: 1 },
  { id: 'inadimplencia', nome: 'Inadimplência (previsão)', grupo: 'receita', sinal: -1, calculada: true, ajuda: '% sobre o que falta receber' },
  { id: 'terreno', nome: 'Terreno', grupo: 'custo', sinal: -1 },
  { id: 'construcao', nome: 'Construção', grupo: 'custo', sinal: -1, calculada: true, ajuda: 'Saldo da obra distribuído pela curva' },
  { id: 'publicidade', nome: 'Publicidade', grupo: 'custo', sinal: -1 },
  { id: 'stand', nome: 'Stand', grupo: 'custo', sinal: -1 },
  { id: 'comissoes', nome: 'Comissões', grupo: 'custo', sinal: -1, calculada: true, ajuda: '% sobre as vendas futuras do estoque' },
  { id: 'premiacoes', nome: 'Premiações', grupo: 'custo', sinal: -1, calculada: true, ajuda: '% sobre as vendas futuras do estoque' },
  { id: 'impostos', nome: 'Impostos', grupo: 'custo', sinal: -1, calculada: true, ajuda: '% sobre a receita recebida' },
  { id: 'gestao_incorporacao', nome: 'Gestão da incorporação', grupo: 'custo', sinal: -1 },
  { id: 'incorporacao', nome: 'Incorporação', grupo: 'custo', sinal: -1, ajuda: 'Cartório, projetos, legal' },
  { id: 'juros_despesas', nome: 'Juros e despesas bancárias', grupo: 'custo', sinal: -1 },
  { id: 'fin_liberacao', nome: 'Liberações do financiamento', grupo: 'financiamento', sinal: 1, calculada: true, ajuda: 'Saldo a liberar pela curva de obra' },
  { id: 'fin_amortizacao', nome: 'Amortização do financiamento', grupo: 'financiamento', sinal: -1, calculada: true, ajuda: 'Principal pago após a entrega' },
  { id: 'fin_juros', nome: 'Juros do financiamento', grupo: 'financiamento', sinal: -1, calculada: true, ajuda: 'Somam ao saldo até a entrega' },
];
export const CLASSE = Object.fromEntries(CLASSES.map((c) => [c.id, c])) as Record<string, ClasseDef>;
export const GRUPOS: { id: Grupo; nome: string }[] = [
  { id: 'receita', nome: 'Receita' }, { id: 'custo', nome: 'Custo' }, { id: 'financiamento', nome: 'Financiamento bancário' },
];

/** Uma série do fluxo de pagamento (mesmo formato das séries da tabela de vendas). */
export type Parcela = {
  rotulo: string;
  pct: number;                 // % do preço (0–100)
  qtd: number | null;          // vazio = automática até a entrega + fim_meses
  intervalo: number;           // meses entre parcelas (1 mensal, 6 semestral...)
  base: 'venda' | 'entrega';
  meses: number;               // 1ª parcela: meses depois da base
  fim_meses?: number | null;   // automática: última parcela até entrega + fim_meses
};

export type Parametros = {
  estoque: { origem: 'manual' | 'ferramenta'; unidades: number; vgv: number; correcao?: string | null; vgv_tabela?: number | null; fator_correcao?: number | null };
  velocidade: { tipo: 'unidades' | 'pct'; valor: number };
  inicio_vendas?: string | null;           // Base 0: mês do lançamento; acompanhamento: mês seguinte ao corte
  fluxo: Parcela[];
  comissao_pct: number;
  premiacao_pct: number;
  impostos_pct: number;
  inadimplencia_pct: number;
  atraso_informado: number;                // valor em atraso no relatório (só informativo)
  construcao: { modo: 'curva' | 'manual'; orcamento: number; pct_manual?: Record<string, number> };
  financiamento: { contratado: number; taxa_aa: number; indexador_aa: number; prazo: number; liberacao: { modo: 'curva' | 'manual'; pct_manual?: Record<string, number> } };
  taxa_desconto_aa: number;
  manuais: string[];                       // classes calculadas que o usuário prefere lançar à mão
};

export const PARAMETROS_PADRAO: Parametros = {
  estoque: { origem: 'manual', unidades: 0, vgv: 0 },
  velocidade: { tipo: 'unidades', valor: 0 },
  inicio_vendas: null,
  fluxo: [
    { rotulo: 'Sinal', pct: 10, qtd: 1, intervalo: 1, base: 'venda', meses: 0 },
    { rotulo: 'Mensais', pct: 20, qtd: null, intervalo: 1, base: 'venda', meses: 1, fim_meses: -1 },
    { rotulo: 'Repasse / chaves', pct: 70, qtd: 1, intervalo: 1, base: 'entrega', meses: 1 },
  ],
  comissao_pct: 5,
  premiacao_pct: 0,
  impostos_pct: 4,
  inadimplencia_pct: 0,
  atraso_informado: 0,
  construcao: { modo: 'curva', orcamento: 0 },
  financiamento: { contratado: 0, taxa_aa: 0, indexador_aa: 0, prazo: 6, liberacao: { modo: 'curva' } },
  taxa_desconto_aa: 12,
  manuais: [],
};

/** Junta os parâmetros salvos com o padrão (fotografias antigas continuam abrindo quando surgir campo novo). */
export function normalizarParametros(p: Partial<Parametros> | null | undefined): Parametros {
  const x = (p ?? {}) as Partial<Parametros>;
  return {
    ...PARAMETROS_PADRAO, ...x,
    estoque: { ...PARAMETROS_PADRAO.estoque, ...(x.estoque ?? {}) },
    velocidade: { ...PARAMETROS_PADRAO.velocidade, ...(x.velocidade ?? {}) },
    fluxo: Array.isArray(x.fluxo) ? x.fluxo : PARAMETROS_PADRAO.fluxo,
    construcao: { ...PARAMETROS_PADRAO.construcao, ...(x.construcao ?? {}) },
    financiamento: {
      ...PARAMETROS_PADRAO.financiamento, ...(x.financiamento ?? {}),
      liberacao: { ...PARAMETROS_PADRAO.financiamento.liberacao, ...(x.financiamento?.liberacao ?? {}) },
    },
    manuais: Array.isArray(x.manuais) ? x.manuais : [],
  };
}

export type PontoCurva = { mes: string; realizado?: number | null; previsto?: number | null };
export type Lancados = Record<string, Record<string, number>>;
export type Origem = 'realizado' | 'manual' | 'calculado' | 'vazio';

export type Entrada = {
  inicio: string; entrega: string; termino: string;
  corte: string | null;                    // último mês realizado; nulo = Base 0
  lancados: Lancados;
  parametros: Parametros;
  curva: PontoCurva[];
};

export type Indicadores = {
  receita: number; custo: number; financiamento: number; resultado: number; margem: number | null;
  exposicaoMaxima: number; mesExposicao: string | null; tirAa: number | null; vpl: number | null; payback: string | null;
  vgvEstoque: number; unidadesEstoque: number; mesFimVendas: string | null; saldoDevedorMax: number;
  obraRealizada: number; obraPrevistaTotal: number;
};

export type Fotografia = {
  meses: string[];
  linhas: Record<string, number[]>;
  origem: Record<string, Origem[]>;
  totais: Record<string, number>;
  totaisGrupo: Record<Grupo, number>;     // já com sinal
  caixa: number[]; acumulado: number[];
  vendasUnidades: number[]; saldoDevedor: number[]; curvaAcumulada: number[];
  indicadores: Indicadores;
  avisos: string[];
};

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Pesos de distribuição pelos % mensais da curva prevista, nos meses depois do corte (até o limite). */
function pesosCurva(meses: string[], curva: PontoCurva[], aPartir: number, ate: number, manual?: Record<string, number>): number[] {
  const pesos = meses.map(() => 0);
  const mapa = new Map(curva.map((p) => [p.mes, p]));
  let soma = 0;
  for (let i = aPartir; i <= ate && i < meses.length; i++) {
    const w = manual ? Number(manual[meses[i]] ?? 0) : Number(mapa.get(meses[i])?.previsto ?? 0);
    pesos[i] = Math.max(0, w); soma += pesos[i];
  }
  if (soma <= 0) { // sem curva: distribui igual até o limite
    const n = Math.max(0, Math.min(ate, meses.length - 1) - aPartir + 1);
    for (let i = aPartir; i <= ate && i < meses.length; i++) pesos[i] = 1 / Math.max(1, n);
    return pesos;
  }
  return pesos.map((w) => w / soma);
}

/** Datas (índices de mês) e valores de cada série do fluxo para uma venda no mês s. */
function parcelasDaVenda(s: number, valor: number, fluxo: Parcela[], meses: string[], iEntrega: number, avisos: Set<string>) {
  const saida: { i: number; v: number }[] = [];
  const somaPct = fluxo.reduce((a, p) => a + (Number(p.pct) || 0), 0);
  const norm = somaPct > 0 ? 100 / somaPct : 0;
  if (somaPct > 0 && Math.abs(somaPct - 100) > 0.01) avisos.add(`O fluxo de pagamento soma ${somaPct.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%: os percentuais foram ajustados para 100%.`);
  for (const p of fluxo) {
    const pctN = (Number(p.pct) || 0) * norm;
    if (pctN <= 0) continue;
    const intervalo = Math.max(1, Math.round(p.intervalo || 1));
    let primeiro = (p.base === 'entrega' ? iEntrega : s) + (Number(p.meses) || 0);
    let qtd = p.qtd && p.qtd > 0 ? Math.round(p.qtd) : Math.max(1, Math.floor((iEntrega + (Number(p.fim_meses) || 0) - primeiro) / intervalo) + 1);
    if (primeiro < s) { // venda depois da data da série: o que já venceu é pago na venda
      const vencidas = Math.min(qtd, Math.ceil((s - primeiro) / intervalo));
      const vParc = (valor * pctN) / 100 / qtd;
      if (vencidas > 0) saida.push({ i: s, v: vParc * vencidas });
      primeiro += vencidas * intervalo; qtd -= vencidas;
      if (qtd <= 0) continue;
      for (let k = 0; k < qtd; k++) saida.push({ i: primeiro + k * intervalo, v: vParc });
      continue;
    }
    const vParc = (valor * pctN) / 100 / qtd;
    for (let k = 0; k < qtd; k++) saida.push({ i: primeiro + k * intervalo, v: vParc });
  }
  return saida.map((x) => {
    if (x.i >= meses.length) { avisos.add('Parte dos recebimentos do estoque cai depois do término do projeto e foi somada ao último mês.'); return { i: meses.length - 1, v: x.v }; }
    return x;
  });
}

/** TIR mensal por bisseção (nula se o fluxo não troca de sinal). */
export function tirMensal(fluxo: number[]): number | null {
  if (!fluxo.some((v) => v < 0) || !fluxo.some((v) => v > 0)) return null;
  const vpl = (t: number) => fluxo.reduce((a, v, i) => a + v / Math.pow(1 + t, i), 0);
  let lo = -0.99, hi = 1;
  let flo = vpl(lo), fhi = vpl(hi);
  if (flo * fhi > 0) { hi = 10; fhi = vpl(hi); if (flo * fhi > 0) return null; }
  for (let k = 0; k < 200; k++) {
    const m = (lo + hi) / 2, fm = vpl(m);
    if (Math.abs(fm) < 1e-6) return m;
    if (flo * fm < 0) { hi = m; fhi = fm; } else { lo = m; flo = fm; }
  }
  return (lo + hi) / 2;
}

export function calcular(e: Entrada): Fotografia {
  const p = normalizarParametros(e.parametros);
  const avisos = new Set<string>();
  const meses = listaMeses(e.inicio, e.termino);
  const n = meses.length;
  const iCorte = e.corte ? difMeses(e.inicio, e.corte) : -1;          // até aqui é realizado
  const iEntrega = Math.min(n - 1, Math.max(0, difMeses(e.inicio, e.entrega)));
  if (e.corte && iCorte >= n) avisos.add('A data de corte é depois do término do projeto.');
  const ehFuturo = (i: number) => i > iCorte;
  const lanc = (c: string, i: number) => e.lancados[c]?.[meses[i]];
  const manual = (c: string) => p.manuais.includes(c);

  const linhas: Record<string, number[]> = {};
  const origem: Record<string, Origem[]> = {};
  for (const c of CLASSES) {
    linhas[c.id] = meses.map(() => 0);
    origem[c.id] = meses.map(() => 'vazio');
  }
  // 1) Tudo o que foi lançado (realizado, carteira, Base 0 e ajustes à mão)
  for (const c of CLASSES) {
    for (let i = 0; i < n; i++) {
      const v = lanc(c.id, i);
      if (v != null && Number.isFinite(v)) { linhas[c.id][i] = v; origem[c.id][i] = ehFuturo(i) ? 'manual' : 'realizado'; }
    }
  }
  // grava um valor calculado onde não há lançamento (no futuro)
  const calc = (c: string, i: number, v: number) => {
    if (i < 0 || i >= n || !ehFuturo(i) || manual(c)) return;
    if (lanc(c, i) != null) return;
    linhas[c][i] += v; origem[c][i] = 'calculado';
  };

  // 2) Receita do estoque, comissões e premiações
  const vendasUnidades = meses.map(() => 0);
  const unidades = Math.max(0, Number(p.estoque.unidades) || 0);
  const vgv = Math.max(0, Number(p.estoque.vgv) || 0);
  let mesFimVendas: string | null = null;
  if (vgv > 0 && unidades > 0 && p.velocidade.valor > 0) {
    const precoMedio = vgv / unidades;
    const inicioVendas = p.inicio_vendas ? Math.max(iCorte + 1, difMeses(e.inicio, p.inicio_vendas)) : iCorte + 1;
    const porMes = p.velocidade.tipo === 'pct' ? (unidades * p.velocidade.valor) / 100 : p.velocidade.valor;
    let resta = unidades;
    for (let s = Math.max(0, inicioVendas); s < n && resta > 1e-9; s++) {
      const u = Math.min(resta, porMes);
      resta -= u; vendasUnidades[s] = u;
      const valor = u * precoMedio;
      calc('comissoes', s, (valor * (Number(p.comissao_pct) || 0)) / 100);
      calc('premiacoes', s, (valor * (Number(p.premiacao_pct) || 0)) / 100);
      if (!manual('receita_estoque')) for (const x of parcelasDaVenda(s, valor, p.fluxo, meses, iEntrega, avisos)) calc('receita_estoque', x.i, x.v);
      if (resta <= 1e-9) mesFimVendas = meses[s];
    }
    if (resta > 1e-9) avisos.add(`Na velocidade informada, ${resta.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} unidades do estoque ficam sem vender até o término do projeto.`);
  }

  // 3) Inadimplência e impostos sobre o que entra
  for (let i = iCorte + 1; i < n; i++) {
    const aReceber = linhas.receita_garantida[i] + linhas.receita_estoque[i];
    calc('inadimplencia', i, (aReceber * (Number(p.inadimplencia_pct) || 0)) / 100);
  }
  for (let i = iCorte + 1; i < n; i++) {
    const recebido = linhas.receita_realizada[i] + linhas.receita_garantida[i] + linhas.receita_estoque[i] + linhas.outras_receitas[i] - linhas.inadimplencia[i];
    calc('impostos', i, (Math.max(0, recebido) * (Number(p.impostos_pct) || 0)) / 100);
  }

  // 4) Construção: saldo do orçamento pela curva (o saldo vira o novo 100%)
  const orcamento = Number(p.construcao.orcamento) || 0;
  if (orcamento > 0 && !manual('construcao')) {
    let gasto = 0, fixado = 0;
    for (let i = 0; i < n; i++) {
      if (!ehFuturo(i)) gasto += linhas.construcao[i];
      else if (lanc('construcao', i) != null) fixado += linhas.construcao[i];
    }
    const saldo = orcamento - gasto - fixado;
    if (saldo < -0.5) avisos.add('A construção já gasta (mais os valores lançados à mão) passa do orçamento total da obra.');
    if (saldo > 0) {
      const pesos = pesosCurva(meses, e.curva, iCorte + 1, n - 1, p.construcao.modo === 'manual' ? p.construcao.pct_manual : undefined);
      const livres = pesos.map((w, i) => (lanc('construcao', i) != null ? 0 : w));
      const soma = livres.reduce((a, b) => a + b, 0) || 1;
      livres.forEach((w, i) => w > 0 && calc('construcao', i, (saldo * w) / soma));
    }
  }

  // 5) Financiamento: liberações até a entrega, juros capitalizados, amortização depois da entrega
  const saldoDevedor = meses.map(() => 0);
  const caixaFin = meses.map(() => 0);
  const f = p.financiamento;
  const iMes = Math.pow(1 + (Number(f.taxa_aa) || 0) / 100, 1 / 12) * Math.pow(1 + (Number(f.indexador_aa) || 0) / 100, 1 / 12) - 1;
  {
    let liberado = 0;
    for (let i = 0; i <= Math.min(iCorte, n - 1); i++) liberado += linhas.fin_liberacao[i];
    const aLiberar = Math.max(0, (Number(f.contratado) || 0) - liberado);
    if (aLiberar > 0 && !manual('fin_liberacao')) {
      const ate = Math.max(iCorte + 1, iEntrega);
      const pesos = pesosCurva(meses, e.curva, iCorte + 1, ate, f.liberacao.modo === 'manual' ? f.liberacao.pct_manual : undefined);
      const livres = pesos.map((w, i) => (lanc('fin_liberacao', i) != null ? 0 : w));
      let fixado = 0;
      for (let i = iCorte + 1; i < n; i++) if (lanc('fin_liberacao', i) != null) fixado += linhas.fin_liberacao[i];
      const soma = livres.reduce((a, b) => a + b, 0) || 1;
      const resto = Math.max(0, aLiberar - fixado);
      livres.forEach((w, i) => w > 0 && calc('fin_liberacao', i, (resto * w) / soma));
    }
    // saldo devedor mês a mês
    let principal = 0, jurosCap = 0, saldoEntrega = 0, parcelasPagas = 0;
    const prazo = Math.max(1, Math.round(Number(f.prazo) || 6));
    for (let i = 0; i < n; i++) {
      const saldoAnt = principal + jurosCap;
      if (!ehFuturo(i)) {
        // realizado: como lançado. Juros até a entrega somam ao saldo; depois, são pagos.
        principal += linhas.fin_liberacao[i];
        if (i <= iEntrega) jurosCap += linhas.fin_juros[i];
        const amort = linhas.fin_amortizacao[i];
        if (amort > 0) { parcelasPagas++; const tot = principal + jurosCap || 1; const fp = principal / tot; principal -= amort * fp; jurosCap -= amort * (1 - fp); }
        caixaFin[i] = linhas.fin_liberacao[i] - amort - (i > iEntrega ? linhas.fin_juros[i] : 0);
      } else if (i <= iEntrega) {
        const juros = saldoAnt * iMes;
        calc('fin_juros', i, juros);
        principal += linhas.fin_liberacao[i];
        jurosCap += linhas.fin_juros[i];
        caixaFin[i] = linhas.fin_liberacao[i];
      } else {
        if (saldoEntrega === 0) saldoEntrega = saldoAnt;
        const juros = saldoAnt * iMes;
        calc('fin_juros', i, juros);
        const restantes = Math.max(1, prazo - parcelasPagas);
        const pagar = saldoAnt <= 0.005 ? 0 : (parcelasPagas < prazo ? saldoAnt / restantes : saldoAnt);
        if (pagar > 0) parcelasPagas++;
        // a linha de amortização mostra só o principal; o juro capitalizado já está na linha de juros
        const tot = principal + jurosCap || 1; const fp = principal / tot;
        if (lanc('fin_amortizacao', i) == null && !manual('fin_amortizacao')) calc('fin_amortizacao', i, pagar * fp);
        const pagoPrincipal = linhas.fin_amortizacao[i];
        const pagoTotal = fp > 0 ? pagoPrincipal / fp : pagar;
        principal = Math.max(0, principal - pagoPrincipal);
        jurosCap = Math.max(0, jurosCap - (pagoTotal - pagoPrincipal));
        caixaFin[i] = linhas.fin_liberacao[i] - pagoTotal - linhas.fin_juros[i];
      }
      saldoDevedor[i] = principal + jurosCap;
    }
    if ((Number(f.contratado) || 0) > 0 && saldoDevedor[n - 1] > 1) avisos.add('O financiamento não termina de ser pago até o término do projeto: aumente o término ou reduza o prazo de amortização.');
  }

  // 6) Totais, caixa e indicadores
  for (const c of CLASSES) linhas[c.id] = linhas[c.id].map(r2);
  const totais: Record<string, number> = {};
  for (const c of CLASSES) totais[c.id] = r2(linhas[c.id].reduce((a, b) => a + b, 0));
  const totaisGrupo = { receita: 0, custo: 0, financiamento: 0 } as Record<Grupo, number>;
  for (const c of CLASSES) totaisGrupo[c.grupo] = r2(totaisGrupo[c.grupo] + c.sinal * totais[c.id]);

  const caixa = meses.map((_, i) => {
    let v = 0;
    for (const c of CLASSES) if (c.grupo !== 'financiamento') v += c.sinal * linhas[c.id][i];
    return r2(v + caixaFin[i]);
  });
  let a = 0; const acumulado = caixa.map((v) => (a = r2(a + v)));
  let exp = 0, iExp = -1;
  acumulado.forEach((v, i) => { if (v < exp) { exp = v; iExp = i; } });
  let iPay = -1;
  for (let i = n - 1; i >= 0; i--) { if (acumulado[i] < 0) { iPay = i + 1; break; } }
  if (iPay === -1 && n) iPay = 0;
  const tm = tirMensal(caixa);
  const dm = Math.pow(1 + (Number(p.taxa_desconto_aa) || 0) / 100, 1 / 12) - 1;
  const resultado = r2(totaisGrupo.receita + totaisGrupo.custo + totaisGrupo.financiamento);
  const receitaTotal = totaisGrupo.receita;

  // curva física acumulada (realizado até o corte, previsto depois)
  const mapaCurva = new Map(e.curva.map((c) => [c.mes, c]));
  let ac = 0, obraReal = 0, obraPrev = 0;
  const curvaAcumulada = meses.map((m, i) => {
    const pc = mapaCurva.get(m);
    const v = Number((i <= iCorte ? pc?.realizado : pc?.previsto) ?? 0) || 0;
    if (i <= iCorte) obraReal += v; else obraPrev += v;
    ac += v; return Math.round(ac * 100) / 100;
  });
  if (e.curva.length && Math.abs(obraReal + obraPrev - 100) > 0.5) avisos.add(`A curva de obra soma ${(obraReal + obraPrev).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% (realizado + previsto): o esperado é 100%.`);

  const indicadores: Indicadores = {
    receita: receitaTotal, custo: totaisGrupo.custo, financiamento: totaisGrupo.financiamento, resultado,
    margem: receitaTotal ? resultado / receitaTotal : null,
    exposicaoMaxima: r2(exp), mesExposicao: iExp >= 0 ? meses[iExp] : null,
    tirAa: tm == null ? null : (Math.pow(1 + tm, 12) - 1) * 100,
    vpl: n ? r2(caixa.reduce((s, v, i) => s + v / Math.pow(1 + dm, i), 0)) : null,
    payback: iPay >= 0 && iPay < n && acumulado[n - 1] >= 0 ? meses[iPay] : null,
    vgvEstoque: vgv, unidadesEstoque: unidades, mesFimVendas,
    saldoDevedorMax: r2(Math.max(0, ...saldoDevedor)),
    obraRealizada: Math.round(obraReal * 100) / 100, obraPrevistaTotal: Math.round((obraReal + obraPrev) * 100) / 100,
  };
  return { meses, linhas, origem, totais, totaisGrupo, caixa, acumulado, vendasUnidades, saldoDevedor: saldoDevedor.map(r2), curvaAcumulada, indicadores, avisos: [...avisos] };
}

/** Converte as séries da tabela de vendas (captação) no fluxo do motor. */
export function fluxoDaTabela(series: { rotulo: string; periodicidade: string; percentual: number; qtd: number | null; base: 'venda' | 'entrega'; meses: number; fim_meses: number | null }[]): Parcela[] {
  const intervalo: Record<string, number> = { Sinal: 1, Mensais: 1, Bimestrais: 2, Trimestrais: 3, Semestrais: 6, Anuais: 12, Unica: 1, Financiamento: 1 };
  return series.map((s) => ({
    rotulo: s.rotulo, pct: Math.round(Number(s.percentual) * 1e6) / 1e4,
    qtd: s.periodicidade === 'Sinal' || s.periodicidade === 'Unica' || s.periodicidade === 'Financiamento' ? 1 : s.qtd,
    intervalo: intervalo[s.periodicidade] ?? 1, base: s.base, meses: s.meses, fim_meses: s.fim_meses,
  }));
}

/** Resultado completo para guardar ao fechar a fotografia: {classe: {mes: valor}} sem zeros. */
export function paraResultado(f: Fotografia): Record<string, Record<string, number>> {
  const r: Record<string, Record<string, number>> = {};
  for (const c of CLASSES) {
    const m: Record<string, number> = {};
    f.linhas[c.id].forEach((v, i) => { if (v) m[f.meses[i]] = v; });
    r[c.id] = m;
  }
  return r;
}

/** Fotografia fechada: remonta as linhas a partir do resultado guardado (não recalcula nada). */
export function deResultado(inicio: string, termino: string, resultado: Record<string, Record<string, number>>): Pick<Fotografia, 'meses' | 'linhas' | 'totais' | 'totaisGrupo'> {
  const meses = listaMeses(inicio, termino);
  // meses guardados fora do intervalo atual (projeto alterado depois): estende
  let ini = inicio, fim = termino;
  for (const c of Object.values(resultado)) for (const m of Object.keys(c)) { if (m < ini) ini = m; if (m > fim) fim = m; }
  const ms = ini === inicio && fim === termino ? meses : listaMeses(ini, fim);
  const linhas: Record<string, number[]> = {};
  const totais: Record<string, number> = {};
  const totaisGrupo = { receita: 0, custo: 0, financiamento: 0 } as Record<Grupo, number>;
  for (const c of CLASSES) {
    linhas[c.id] = ms.map((m) => Number(resultado[c.id]?.[m] ?? 0));
    totais[c.id] = r2(linhas[c.id].reduce((a, b) => a + b, 0));
    totaisGrupo[c.grupo] = r2(totaisGrupo[c.grupo] + c.sinal * totais[c.id]);
  }
  return { meses: ms, linhas, totais, totaisGrupo };
}

export { somarMeses };
