// Exportação da Gestão do Empreendimento para Excel.
import type { Projeto, FotoRegistro } from './dados';
import { CLASSES, GRUPOS, type Fotografia } from './motor';
import { mesCurto } from './formatos';
import type { FotoMontada } from './Comparativo';

const negrito = (v: string) => ({ value: v, fontWeight: 'bold' as const, backgroundColor: '#EEEAE0' });
const n = (v: number) => ({ value: Math.round(v * 100) / 100, format: '#,##0;[Red]-#,##0' });
const arquivo = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();

export async function exportarFotografia(projeto: Projeto, foto: FotoRegistro, f: Fotografia) {
  const { default: escrever } = await import('write-excel-file/browser');
  const cab = [negrito('Classe'), negrito('Total'), ...f.meses.map((m) => negrito(mesCurto(m)))];
  const linhas: unknown[][] = [cab];
  for (const g of GRUPOS) {
    linhas.push([negrito(g.nome), n(f.totaisGrupo[g.id]), ...f.meses.map((_, i) => n(CLASSES.filter((c) => c.grupo === g.id).reduce((s, c) => s + c.sinal * f.linhas[c.id][i], 0)))]);
    for (const c of CLASSES.filter((x) => x.grupo === g.id)) linhas.push([`   ${c.nome}`, n(c.sinal * f.totais[c.id]), ...f.linhas[c.id].map((v) => n(c.sinal * v))]);
  }
  const res = f.meses.map((_, i) => CLASSES.reduce((s, c) => s + c.sinal * f.linhas[c.id][i], 0));
  linhas.push([negrito('Resultado'), n(res.reduce((a, b) => a + b, 0)), ...res.map(n)]);
  linhas.push(['Caixa do mês', n(f.caixa.reduce((a, b) => a + b, 0)), ...f.caixa.map(n)]);
  linhas.push(['Caixa acumulado', null, ...f.acumulado.map(n)]);
  const i = f.indicadores;
  const resumo: unknown[][] = [
    [negrito(projeto.nome)], [foto.nome], [foto.data_corte ? `Data de corte: ${mesCurto(foto.data_corte)}` : 'Base 0 (viabilidade)'], [],
    [negrito('Indicador'), negrito('Valor')],
    ['Receita', n(i?.receita ?? 0)], ['Custo', n(i?.custo ?? 0)], ['Financiamento', n(i?.financiamento ?? 0)], ['Resultado', n(i?.resultado ?? 0)],
    ['Margem (%)', i?.margem == null ? null : { value: Math.round(i.margem * 10000) / 100, format: '0.00' }],
    ['Exposição máxima de caixa', n(i?.exposicaoMaxima ?? 0)], ['TIR (% a.a.)', i?.tirAa == null ? null : { value: Math.round(i.tirAa * 100) / 100, format: '0.00' }],
    ['VPL', i?.vpl == null ? null : n(i.vpl)], ['Payback', i?.payback ? mesCurto(i.payback) : '—'],
  ];
  await escrever([
    { sheet: 'Mês a mês', data: linhas as never, columns: [{ width: 34 }, { width: 16 }, ...f.meses.map(() => ({ width: 13 }))], stickyRowsCount: 1, stickyColumnsCount: 2 },
    { sheet: 'Resumo', data: resumo as never, columns: [{ width: 30 }, { width: 18 }] },
  ] as never).toFile(`${arquivo(projeto.nome)}-${arquivo(foto.nome)}.xlsx`);
}

export async function exportarComparativo(projeto: Projeto, fotos: FotoMontada[]) {
  const { default: escrever } = await import('write-excel-file/browser');
  const rot = (f: FotoRegistro) => (f.base ? 'Base 0' : f.data_corte ? mesCurto(f.data_corte) : f.nome);
  const linhas: unknown[][] = [[negrito('Resultados (R$)'), ...fotos.map((f) => negrito(rot(f.foto)))], ['', ...fotos.map((f) => f.foto.nome)]];
  for (const g of GRUPOS) {
    linhas.push([negrito(g.nome), ...fotos.map((f) => n(f.dados.totaisGrupo[g.id]))]);
    for (const c of CLASSES.filter((x) => x.grupo === g.id)) linhas.push([`   ${c.nome}`, ...fotos.map((f) => n(c.sinal * (f.dados.totais[c.id] ?? 0)))]);
  }
  const res = (f: FotoMontada) => f.dados.totaisGrupo.receita + f.dados.totaisGrupo.custo + f.dados.totaisGrupo.financiamento;
  linhas.push([negrito('Resultado'), ...fotos.map((f) => n(res(f)))]);
  linhas.push(['Margem (%)', ...fotos.map((f) => (f.dados.totaisGrupo.receita ? { value: Math.round((res(f) / f.dados.totaisGrupo.receita) * 10000) / 100, format: '0.00' } : null))]);
  await escrever([{ sheet: 'Comparativo', data: linhas as never, columns: [{ width: 34 }, ...fotos.map(() => ({ width: 16 }))], stickyRowsCount: 2, stickyColumnsCount: 1 }] as never)
    .toFile(`${arquivo(projeto.nome)}-comparativo.xlsx`);
}
