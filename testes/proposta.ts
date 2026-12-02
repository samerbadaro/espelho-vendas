// Conferência do motor da proposta contra a planilha Compacto_Studio.xlsm (aba PV)
// Rodar: node --experimental-strip-types testes/proposta.ts
import assert from 'node:assert/strict';
import { COMPACTO_STUDIO as C } from '../src/proposta/compactoStudio.ts';
import * as M from '../src/proposta/motor.ts';

const u = C.unidades.find((x) => x.numero === '1804')!;
const perto = (a: number, b: number, tol = 0.01, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b}`);

// Preço e tabela (planilha: PV!H11, PV!C63, PV!C68:C73)
perto(M.precoUnidade(C, u), 448429.5903134844, 1e-6, 'preço 1804');
perto(M.precoUnidade(C, C.unidades.find((x) => x.numero === '201')!), 405576.25811783335, 1e-6, 'preço 201');
const pt = M.parcelas(C, M.seriesDaTabela(C, u));
perto(M.total(pt), 448429.59, 0.01, 'total tabela');
perto(M.vpl(C, pt), 344568.65289002523, 1e-6, 'VPL tabela');
const esperado = [0.06666666666666668, 0.10509740259740259, 0.1361038961038961, 0.16711038961038954, 0.19811688311688302, 0.26012987012987];
M.captacao(C, pt, pt).slice(0, 6).forEach((m, i) => perto(m.tabela, esperado[i], 1e-9, `captação ${m.rotulo}`));

// Regras novas
const hoje = '2026-11-13';
for (const modelo of ['tabela', 'entrega', 'semestrais', 'anuais'] as const) {
  const s = M.aplicarModelo(C, u, modelo, { dia: 10, hoje });
  const r = M.calcular(C, u, s, { dataMinima: hoje });
  assert.ok(r.diferencaVPL >= 0, `${modelo}: modelo não pode nascer com PV negativo`);
  assert.ok(s.every((x) => x.vencimento >= hoje), `${modelo}: vencimento antes de hoje`);
  const alvo = s.find((x) => x.periodicidade !== 'Sinal' && x.periodicidade !== 'Financiamento')!;
  const ajustado = M.redistribuir(C, u, s, alvo.id);
  assert.ok(!('erro' in ajustado));
  const r2 = M.calcular(C, u, ajustado as M.Serie[], { dataMinima: hoje });
  assert.ok(r2.diferencaVPL >= 0 && r2.diferencaVPL < 1, `${modelo}: PV zero`);
}
const passado = M.aplicarModelo(C, u, 'tabela', { dia: 10, hoje });
passado[0] = { ...passado[0], vencimento: '2026-10-10' };
assert.ok(!M.calcular(C, u, passado, { dataMinima: hoje }).aprovado, 'vencimento antes de hoje bloqueia');
assert.ok(M.calcular(C, u, passado, { dataMinima: '2026-10-01' }).aprovado, 'proposta salva antes pode manter a data');
// 8 semestrais entram todas no fluxo (a planilha só enxergava 7)
const oito: M.Serie[] = [{ id: 'a', qtd: 8, periodicidade: 'Semestrais', vencimento: '2027-03-10', valor: 1000 }];
assert.equal(M.parcelas(C, oito).length, 8);

console.log('ok — motor da proposta confere com a planilha');

// Comissão: sinal de 6% com 70/30 só destaca 4,2%; para 5,25% o sinal precisa de 7,5%
{
  const valor = 400000;
  const ps: M.Parcela[] = [{ serieId: 'a', data: '2026-12-01', mes: 1, mesVP: 1, valor: valor * 0.06, periodicidade: 'Sinal' }];
  const c = M.comissao(ps, valor, 0.0525, 0.7);
  perto(c.maximoPct, 0.042, 1e-9, 'máximo destacável');
  perto(c.sinalNecessarioPct, 0.075, 1e-6, 'sinal necessário');
  perto(c.faltaSinal, 6000, 0.01, 'falta de sinal');
  const s: M.Serie[] = [{ id: 'a', qtd: 1, periodicidade: 'Sinal', vencimento: '2026-12-01', valor: valor * 0.06 }];
  const s2 = M.aumentarSinal(s, c.faltaSinal);
  const c2 = M.comissao(M.parcelas(C, s2), valor, 0.0525, 0.7);
  assert.equal(c2.naoCoberta, 0, 'depois de aumentar o sinal a comissão fica coberta');
  console.log('ok — comissão: sinal 6% destaca no máximo 4,20%; precisa de 7,50%');
}

// Até as chaves: 100% → sem financiamento e PV zero nas mensais; 90% → 10% no financiamento
{
  const hoje = '2026-11-13';
  const preco = M.precoUnidade(C, u);
  for (const pct of [1, 0.9, 0.4]) {
    for (const modelo of ['entrega', 'semestrais', 'anuais'] as const) {
      const s = M.aplicarModelo(C, u, modelo, { dia: 10, hoje, preChaves: pct });
      const fin = s.find((x) => x.periodicidade === 'Financiamento');
      if (pct === 1) assert.equal(fin, undefined, `${modelo} 100%: sem financiamento`);
      else perto(fin!.valor, preco * (1 - pct), 0.01, `${modelo} ${pct}: financiamento`);
      const r = M.calcular(C, u, s, { dataMinima: hoje, diasVencimento: [5, 10, 15, 20] });
      assert.ok(r.diferencaVPL >= 0 && r.diferencaVPL < 1, `${modelo} ${pct}: PV zero (${r.diferencaVPL})`);
      assert.ok(!r.avisos.some((a) => a.texto.startsWith('Vencimento no dia')), `${modelo}: dias permitidos`);
    }
  }
  const s = M.aplicarModelo(C, u, 'tabela', { dia: 10, hoje });
  s[2] = { ...s[2], vencimento: '2027-03-12' };
  const r = M.calcular(C, u, s, { dataMinima: hoje, diasVencimento: [5, 10, 15, 20] });
  assert.ok(r.avisos.some((a) => a.texto === 'Vencimento no dia 12: use dia 05, 10, 15 ou 20.'), 'avisa dia 12');
  console.log('ok — até as chaves 100%/90%/40% com PV zero; aviso de dia de vencimento');
}

// Bimestrais, trimestrais e permuta
{
  const datas = (periodicidade: M.Periodicidade) => M.parcelas(C, [{ id: 'x', qtd: 3, periodicidade, vencimento: '2027-01-10', valor: 1 }]).map((p) => p.data).join(' ');
  assert.equal(datas('Bimestrais'), '2027-01-10 2027-03-10 2027-05-10');
  assert.equal(datas('Trimestrais'), '2027-01-10 2027-04-10 2027-07-10');
  const s: M.Serie[] = [...M.aplicarModelo(C, u, 'tabela', { dia: 10, hoje: '2026-11-13' }), { id: 'pm', qtd: 1, periodicidade: 'Permuta', vencimento: '2027-06-10', valor: 50000 }];
  const sem = M.calcular(C, u, s, { dataMinima: '2026-11-13', observacoes: '' });
  assert.ok(sem.avisos.some((a) => a.nivel === 'erro' && a.texto.startsWith('Permuta')), 'permuta exige observação');
  const com = M.calcular(C, u, s, { dataMinima: '2026-11-13', observacoes: 'Carro avaliado em 50 mil' });
  assert.ok(!com.avisos.some((a) => a.texto.startsWith('Permuta')));
  const id = s.find((x) => x.periodicidade === 'Financiamento')!.id; // a permuta abate do financiamento
  const aj = M.redistribuir(C, u, s, id);
  assert.ok(!('erro' in aj));
  console.log('ok — bimestrais, trimestrais e permuta');
}

// Prazo máximo para destacar a comissão: sinal depois do limite não paga comissão
{
  const valor = 400000;
  const ps: M.Parcela[] = [1, 2, 3, 4, 5, 6].map((m) => ({ serieId: 's', data: M.somarMesesData('2026-12-01', m - 1), mes: m, mesVP: m, valor: valor * 0.0125, periodicidade: 'Sinal' as const }));
  const livre = M.comissao(ps, valor, 0.05, 0.7);
  assert.equal(livre.naoCoberta, 0, 'sem prazo, 6 parcelas de 1,25% cobrem 5%');
  const prazo = M.comissao(ps, valor, 0.05, 0.7, 0, 2, M.somarMesesData('2026-12-01', 2));
  assert.equal(prazo.linhas.slice(3).every((l) => l.comissao === 0), true, 'parcelas depois do prazo não pagam comissão');
  perto(prazo.destacada, valor * 0.0125 * 3 * 0.7, 0.01, 'só 3 parcelas no prazo');
  assert.ok(prazo.naoCoberta > 0, 'com prazo de 2 meses a comissão não fecha');
  assert.equal(M.somarMesesData('2027-01-31', 1), '2027-02-28');
  console.log('ok — prazo máximo para destacar a comissão');
}

// Lote: planos conferem com a planilha do Vale dos Buritis (QD01LT01, 1.459,89 m² × R$ 775 × 1,0506)
{
  const L = await import('../src/proposta/lote.ts');
  const preco = 1188664.34;
  const base = { id: 'p', nome: 'p', desconto: 0, sinal_pct: 0.075, sinal_vezes: 6, juros_am: 0.006434, carencia: true, indice: 'IPCA' };
  const fixo = { ...base, saldo: [{ periodicidade: 'Mensais' as const, pct: 1, qtd: 24 }], juros_am: 0, sistema: 'sem_juros' as const, carencia: false };
  const p180 = { ...base, saldo: [{ periodicidade: 'Mensais' as const, pct: 1, qtd: 180 }], sistema: 'price' as const };
  const misto = { ...base, saldo: [{ periodicidade: 'Mensais' as const, pct: 0.45, qtd: 180 }, { periodicidade: 'Semestrais' as const, pct: 0.55, qtd: 30 }], sistema: 'price' as const };
  const s = (p: typeof p180) => L.seriesDoPlano(p, L.escolhaPadrao(p), preco, '2026-12-02', 10);
  perto(s(fixo)[0].valor, 14858.3, 0.02, 'sinal 6x');
  perto(s(fixo)[1].valor, 45813.1, 0.05, '24 fixas');
  perto(s(p180)[1].valor, 10736.37, 0.05, '180 mensais Price');
  perto(s(misto)[1].valor, 4831.37, 0.05, '180 mensais (45%)');
  perto(s(misto)[2].valor, 36004.84, 0.05, '30 semestrais (55%)');
  assert.equal(s(p180)[1].vencimento, '2027-06-10', 'mensais começam depois do sinal');
  const e = { ...L.escolhaPadrao(p180), sinal_pct: 0.05 };
  assert.equal(L.regrasDoPlano(p180, e, true, true).alcada, 'vendas', 'sinal menor vai para a Sec. Vendas');
  assert.equal(L.regrasDoPlano(p180, { ...L.escolhaPadrao(p180), juros_am: 0.005 }, true, true).alcada, 'admin', 'juros menor vai para o administrador');
  assert.equal(L.regrasDoPlano(p180, L.escolhaPadrao(p180), true, true).alcada, 'automatica');
  console.log('ok — lote: planos iguais à planilha e alçada por regra');
}
