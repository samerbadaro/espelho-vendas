// Conferência do motor do cronograma de incorporação.
// Rodar: node --experimental-strip-types testes/cronograma.ts
import assert from 'node:assert/strict';
import { Calendario, calcularCronograma, lerPredecessoras, type TarefaEntrada } from '../src/cronograma/motor.ts';

const cal = new Calendario(['2027-04-21']);
assert.equal(cal.somar('2027-04-16', 1), '2027-04-19', 'sexta + 1 dia útil = segunda');
assert.equal(cal.somar('2027-04-20', 1), '2027-04-22', 'pula o feriado de 21/04');
assert.equal(cal.somar('2027-04-20', 0), '2027-04-20', 'duração 0 = mesmo dia (marco)');
assert.equal(cal.somar('2027-04-22', -1), '2027-04-20', 'volta pulando o feriado');
assert.equal(cal.entre('2027-04-16', '2027-04-23'), 4, 'dias úteis entre datas');
assert.deepEqual(lerPredecessoras('14;15II;16+3; 13TT-1').ligacoes.map((l) => `${l.de}${l.tipo}${l.atraso}`), ['14TI0', '15II0', '16TI3', '13TT-1']);
assert.deepEqual(lerPredecessoras('5x;7').invalidas, ['5x']);

const t = (codigo: number, duracao: number, predecessoras = '', extra: Partial<TarefaEntrada> = {}): TarefaEntrada => ({
  codigo, pai: 1, ordem: codigo, nome: `Ação ${codigo}`, nivel: 1, grupo: false, aplica: true, duracao, predecessoras,
  status: 'nao_iniciada', pct: 0, impedimento: null, inicio_real: null, fim_real: null, inicio_base: null, fim_base: null, ...extra,
});
const grupo: TarefaEntrada = { ...t(1, 0), pai: null, nivel: 0, grupo: true, nome: 'Fase' };
const passado = '2000-01-01';

// 1) Caminho crítico: 2 → 3 (10 dias) e 2 → 4 (3 dias) → 5 depende de 3 e 4
{
  const c = calcularCronograma([grupo, t(2, 5), t(3, 10, '2'), t(4, 3, '2'), t(5, 2, '3;4')], '2027-03-01', [], passado);
  const g = (n: number) => c.tarefas.get(n)!;
  assert.equal(g(2).fim, '2027-03-08');
  assert.equal(g(3).inicio, '2027-03-08', 'sucessora começa no término da predecessora (como na planilha)');
  assert.equal(g(5).inicio, g(3).fim, 'espera a mais longa');
  assert.ok(g(3).critica && g(2).critica && g(5).critica, 'caminho mais longo é crítico');
  assert.equal(g(4).critica, false); assert.equal(g(4).folga, 7, 'folga do ramo curto');
  assert.equal(g(2).situacao, 'liberada'); assert.equal(g(3).situacao, 'aguardando'); assert.deepEqual(g(5).aguardando, [3, 4]);
  assert.equal(c.tarefas.get(1)!.fim, g(5).fim, 'grupo termina com a última');
}

// 2) Andamento real: concluída antes do previsto puxa as sucessoras; a que não começou não começa no passado
{
  const hoje = '2027-03-10';
  const c = calcularCronograma([grupo, t(2, 5, '', { status: 'concluida', inicio_real: '2027-03-01', fim_real: '2027-03-03' }), t(3, 4, '2'), t(4, 2, '3')], '2027-03-01', [], hoje);
  const g = (n: number) => c.tarefas.get(n)!;
  assert.equal(g(3).situacao, 'liberada');
  assert.equal(g(3).inicio, hoje, 'liberada e atrasada: começa hoje');
  assert.equal(g(3).vencida, true, 'pelo plano já devia ter terminado');
  assert.equal(c.tarefas.get(1)!.pct, Math.round((5 * 100) / (5 + 4 + 2)), '% do grupo ponderado pela duração');
}

// 3) Em andamento: o término previsto considera o que falta a partir de hoje
{
  const c = calcularCronograma([grupo, t(2, 10, '', { status: 'em_andamento', pct: 50, inicio_real: '2027-03-01' })], '2027-03-01', [], '2027-03-12');
  assert.equal(c.tarefas.get(2)!.fim, '2027-03-19', 'faltam 5 dias úteis a partir de hoje');
}

// 4) Início→início e ação que não se aplica (passa adiante sem prazo)
{
  const c = calcularCronograma([grupo, t(2, 10), t(3, 4, '2II+2'), t(4, 6, '2', { aplica: false }), t(5, 1, '4')], '2027-03-01', [], passado);
  const g = (n: number) => c.tarefas.get(n)!;
  assert.equal(g(3).inicio, '2027-03-03', 'começa 2 dias úteis depois do início da 2');
  assert.equal(g(4).situacao, 'nao_aplica');
  assert.equal(g(5).inicio, g(2).fim, 'a que não se aplica tem duração zero');
  assert.equal(g(5).situacao, 'aguardando', 'ainda espera a 2 (a 4 não conta)');
}

// 5) Linha de base e atraso; impedimento
{
  const c = calcularCronograma([grupo, t(2, 5, '', { fim_base: '2027-03-05', impedimento: 'Aguardando prefeitura' })], '2027-03-01', [], '2027-03-03');
  const g = c.tarefas.get(2)!;
  assert.equal(g.situacao, 'impedida');
  assert.equal(g.atraso, cal.entre('2027-03-05', g.fim), 'atraso contra a linha de base');
  assert.equal(c.atraso, g.atraso);
}

// 6) Predecessoras em círculo não travam o cálculo
{
  const c = calcularCronograma([grupo, t(2, 1, '3'), t(3, 1, '2')], '2027-03-01', [], passado);
  assert.ok(c.avisos.some((a) => a.includes('círculo')));
}
console.log('ok — cronograma: dias úteis, predecessoras, caminho crítico, andamento, base e grupos');
