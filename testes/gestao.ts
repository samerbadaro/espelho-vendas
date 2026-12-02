// Conferência do motor da Gestão do Empreendimento (cálculos do a realizar).
// Rodar: node --experimental-strip-types testes/gestao.ts
import assert from 'node:assert/strict';
import * as G from '../src/gestao/motor.ts';
import { listaMeses, somarMeses } from '../src/gestao/formatos.ts';
import { fatorAcumulado, acumulados, comVariacao } from '../src/gestao/indicesCalc.ts';

const perto = (a: number, b: number, tol = 0.05, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b}`);
const soma = (v: number[]) => v.reduce((a, b) => a + b, 0);
const inicio = '2027-01-01', entrega = '2028-12-01', termino = '2029-12-01';
const meses = listaMeses(inicio, termino);
const curvaPlana = meses.slice(0, 24).map((mes) => ({ mes, previsto: 100 / 24 }));

// 1) Estoque: 10 unidades, R$ 1 mi, 2 por mês; sinal 10% na venda e 90% um mês depois da entrega
{
  const p = G.normalizarParametros({
    estoque: { origem: 'manual', unidades: 10, vgv: 1_000_000 }, velocidade: { tipo: 'unidades', valor: 2 },
    fluxo: [{ rotulo: 'Sinal', pct: 10, qtd: 1, intervalo: 1, base: 'venda', meses: 0 }, { rotulo: 'Chaves', pct: 90, qtd: 1, intervalo: 1, base: 'entrega', meses: 1 }],
    impostos_pct: 4, comissao_pct: 5,
  });
  const f = G.calcular({ inicio, entrega, termino, corte: null, lancados: {}, parametros: p, curva: [] });
  perto(f.totais.receita_estoque, 1_000_000, 0.05, 'receita do estoque');
  perto(f.totais.comissoes, 50_000, 0.05, 'comissão 5%');
  perto(f.totais.impostos, 40_000, 0.05, 'impostos 4% da receita');
  assert.equal(f.indicadores.mesFimVendas, '2027-05-01', 'vende em 5 meses');
  perto(f.linhas.receita_estoque[0], 20_000, 0.01, 'sinal do 1º mês');
  perto(f.linhas.receita_estoque[24], 900_000, 0.05, 'chaves no mês seguinte à entrega');
  perto(f.indicadores.resultado, 1_000_000 - 50_000 - 40_000, 0.1, 'resultado');
}

// 2) Venda depois da entrega: as séries vencidas são pagas na venda
{
  const p = G.normalizarParametros({
    estoque: { origem: 'manual', unidades: 1, vgv: 100_000 }, velocidade: { tipo: 'unidades', valor: 1 }, inicio_vendas: '2029-03-01',
    fluxo: [{ rotulo: 'Sinal', pct: 10, qtd: 1, intervalo: 1, base: 'venda', meses: 0 }, { rotulo: 'Chaves', pct: 90, qtd: 1, intervalo: 1, base: 'entrega', meses: 1 }],
    impostos_pct: 0, comissao_pct: 0,
  });
  const f = G.calcular({ inicio, entrega, termino, corte: null, lancados: {}, parametros: p, curva: [] });
  const i = meses.indexOf('2029-03-01');
  perto(f.linhas.receita_estoque[i], 100_000, 0.01, 'tudo na venda após a entrega');
}

// 3) Construção: orçamento R$ 600 mil, R$ 100 mil já gastos; o saldo segue a curva
{
  const lancados = { construcao: { '2027-01-01': 50_000, '2027-02-01': 50_000 } };
  const p = G.normalizarParametros({ construcao: { modo: 'curva', orcamento: 600_000 }, impostos_pct: 0 });
  const curva = meses.slice(0, 24).map((mes, i) => (i < 2 ? { mes, realizado: 100 / 24 } : { mes, previsto: 100 / 24 }));
  const f = G.calcular({ inicio, entrega, termino, corte: '2027-02-01', lancados, parametros: p, curva });
  perto(f.totais.construcao, 600_000, 0.1, 'orçamento total respeitado');
  perto(f.linhas.construcao[2], 500_000 / 22, 0.05, 'saldo dividido pelos 22 meses restantes');
  assert.equal(f.origem.construcao[0], 'realizado');
  assert.equal(f.origem.construcao[5], 'calculado');
  // ajuste à mão em um mês: o resto do saldo se redistribui
  const f2 = G.calcular({ inicio, entrega, termino, corte: '2027-02-01', lancados: { construcao: { ...lancados.construcao, '2027-03-01': 100_000 } }, parametros: p, curva });
  perto(f2.totais.construcao, 600_000, 0.1, 'orçamento com ajuste à mão');
  assert.equal(f2.origem.construcao[2], 'manual');
}

// 4) Financiamento: R$ 1 mi liberado pela curva, 12% a.a. capitalizado até a entrega, 6 parcelas depois
{
  const p = G.normalizarParametros({ financiamento: { contratado: 1_000_000, taxa_aa: 12, indexador_aa: 0, prazo: 6, liberacao: { modo: 'curva' } }, impostos_pct: 0 });
  const f = G.calcular({ inicio, entrega, termino, corte: null, lancados: {}, parametros: p, curva: curvaPlana });
  perto(f.totais.fin_liberacao, 1_000_000, 0.1, 'liberações = contratado');
  perto(f.totais.fin_amortizacao, 1_000_000, 0.5, 'amortização do principal = liberações');
  assert.ok(f.totais.fin_juros > 0, 'há juros');
  perto(f.saldoDevedor[meses.length - 1], 0, 0.5, 'quitado no fim');
  const iEnt = meses.indexOf(entrega);
  perto(f.saldoDevedor[iEnt], 1_000_000 + soma(f.linhas.fin_juros.slice(0, iEnt + 1)), 0.5, 'saldo na entrega = principal + juros capitalizados');
  assert.ok(f.linhas.fin_amortizacao[iEnt + 1] > 0 && f.linhas.fin_amortizacao[iEnt + 6] > 0 && f.linhas.fin_amortizacao[iEnt + 7] === 0, '6 parcelas após a entrega');
  perto(soma(f.caixa), -f.totais.fin_juros, 0.5, 'caixa do financiamento = −juros');
  perto(f.indicadores.resultado, -f.totais.fin_juros, 0.5, 'resultado = −juros');
}

// 5) TIR conhecida: −100 hoje, +110 em 12 meses ≈ 10% a.a.
{
  const t = G.tirMensal([-100, ...Array(11).fill(0), 110])!;
  perto((Math.pow(1 + t, 12) - 1) * 100, 10, 0.01, 'TIR');
}

// 6) Índices: acumulado e correção
{
  const linhas = comVariacao([
    { mes: '2026-01-01', variacao: 1, valor: null }, { mes: '2026-02-01', variacao: 2, valor: null }, { mes: '2026-03-01', variacao: -0.5, valor: null },
  ]);
  perto(fatorAcumulado(linhas, '2026-01-01', '2026-03-01')!, 1.01 * 1.02 * 0.995, 1e-12, 'fator acumulado');
  assert.equal(fatorAcumulado(linhas, '2025-12-01', '2026-03-01'), null, 'mês faltando');
  perto(acumulados(linhas, '2026-03-01').ano!, (1.01 * 1.02 * 0.995 - 1) * 100, 1e-9, 'acumulado no ano');
  const cub = comVariacao([{ mes: '2026-01-01', variacao: null, valor: 2000 }, { mes: '2026-02-01', variacao: null, valor: 2020 }]);
  perto(cub[1].variacao!, 1, 1e-9, 'variação do CUB');
  assert.equal(somarMeses('2026-11-01', 3), '2027-02-01');
}

// 7) Fluxo vindo da tabela de vendas
{
  const fl = G.fluxoDaTabela([
    { rotulo: 'Sinal', periodicidade: 'Sinal', percentual: 0.1, qtd: 1, base: 'venda', meses: 0, fim_meses: null },
    { rotulo: 'Semestrais', periodicidade: 'Semestrais', percentual: 0.2, qtd: 4, base: 'venda', meses: 6, fim_meses: null },
  ]);
  assert.equal(fl[1].intervalo, 6); perto(fl[0].pct, 10, 1e-9, 'percentual em %');
}
console.log('ok — gestão do empreendimento: estoque, construção, financiamento, indicadores e índices');
