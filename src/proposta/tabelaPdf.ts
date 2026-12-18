// Tabela de vendas em PDF: uma seção por tabela, uma linha por unidade, com o valor de cada parcela.
// Cabeçalho da tabela na cor do empreendimento, colunas de largura igual e a logo no canto superior direito.
import type { RowInput } from 'jspdf-autotable';
import { logoPng } from './carta';
import { carregarContexto } from './dadosProposta';
import { fmtMes, precoUnidade, rotuloPeriodicidade, somarMeses } from './motor';

const real = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
const hex = (c: string) => { const m = c.replace('#', '').match(/.{2}/g) ?? ['94', '87', '4A']; return m.map((x) => parseInt(x, 16)) as [number, number, number]; };

const OBSERVACOES = [
  'As parcelas serão corrigidas mensalmente pelo INCC DI - FGV até a data de emissão do habite-se. Após o Habite-se, a correção será conforme contrato de compromisso de compra e venda.',
  'As condições de venda estão explicitadas e detalhadas no contrato de compromisso de compra e venda na ocasião da comercialização.',
  'Os valores acima estão representados em Reais (R$).',
  'Conforme disposição legal, constante no artigo 722 e seguintes do código civil brasileiro, os valores pagos diretamente ao corretor, não serão passíveis de devolução em caso de distrato ou cancelamento da venda por se tratar de serviços de intermediação efetivamente prestados.',
  'Valores e disponibilidade sujeitos a alteração sem aviso prévio.',
  'Empreendimento registrado no Registro de Imóveis da cidade de Rio Verde, sob número R.03/M.122.224.',
];

export async function baixarTabelaVendas(opcoes: { soDisponiveis: boolean }) {
  const ctx = await carregarContexto();
  if ('erro' in ctx) throw new Error(ctx.erro);
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const cor = hex(ctx.corDestaque);
  const L = doc.internal.pageSize.getWidth(), A = doc.internal.pageSize.getHeight(), m = 12;
  const { cfg } = ctx;
  const logo = ctx.logoUrl ? await logoPng(ctx.logoUrl).catch(() => null) : null;
  // logo no canto superior direito, até 14 mm de altura e 45 mm de largura
  const logoW = logo ? Math.min(45, (logo.w / logo.h) * 14) : 0;
  const logoH = logo ? logoW * (logo.h / logo.w) : 0;
  const desenharLogo = () => { if (logo) doc.addImage(logo.dados, 'PNG', L - m - logoW, 8, logoW, logoH); };

  desenharLogo();
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
  doc.text(`Tabela de vendas — ${ctx.nome}`, m, 15, { maxWidth: L - 2 * m - logoW - 6 });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(90);
  doc.text(`Mês da tabela: ${fmtMes(cfg.mesTabela)}  ·  Entrega: ${fmtMes(cfg.mesEntrega)}  ·  ${opcoes.soDisponiveis ? 'Unidades disponíveis' : 'Todas as unidades'}  ·  Gerada em ${new Date().toLocaleDateString('pt-BR')}`, m, 21.5);
  doc.setTextColor(0);

  let y = Math.max(29, 8 + logoH + 6);
  const nomes = Object.keys(cfg.tabelas).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  for (const t of nomes) {
    const us = ctx.unidades.filter((u) => u.tabela === t && (!opcoes.soDisponiveis || u.status === 'disponivel'))
      .sort((a, b) => a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true }));
    if (!us.length) continue;
    const series = cfg.tabelas[t];
    const mesDe = (s: (typeof series)[number]) => somarMeses(s.inicio.base === 'venda' ? cfg.mesTabela : cfg.mesEntrega, s.inicio.meses);
    const head: RowInput[] = [[
      'Unidade', 'Andar', 'Área (m2)', 'Preço total (R$)',
      ...series.map((s) => `${s.qtd}× ${s.rotulo || rotuloPeriodicidade(s.periodicidade)}\n${pct(s.percentual)} · ${s.qtd > 1 ? 'a partir de ' : ''}${fmtMes(mesDe(s))}`),
    ]];
    const body: RowInput[] = us.map((u) => {
      const preco = precoUnidade(cfg, u);
      return [u.numero, u.andar != null ? `${u.andar}º` : '-', real(u.area), real(preco), ...series.map((s) => real((s.percentual * preco) / s.qtd))];
    });
    // todas as colunas com a mesma largura
    const colunas = 4 + series.length;
    const largura = (L - 2 * m) / colunas;
    const columnStyles = Object.fromEntries(Array.from({ length: colunas }, (_, i) => [i, { cellWidth: largura, ...(i === 0 ? { halign: 'center' as const, fontStyle: 'bold' as const } : i === 1 ? { halign: 'center' as const } : {}) }]));
    if (y > 165) { doc.addPage(); desenharLogo(); y = Math.max(15, 8 + logoH + 6); }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5); doc.text(t, m, y);
    autoTable(doc, {
      startY: y + 2.5, head, body, theme: 'grid', margin: { left: m, right: m, top: Math.max(15, 8 + logoH + 6) }, tableWidth: L - 2 * m,
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.6, halign: 'right', valign: 'middle', lineColor: [210, 210, 210], lineWidth: 0.1, overflow: 'linebreak' },
      headStyles: { fillColor: cor, textColor: 255, fontStyle: 'bold', halign: 'center', valign: 'middle', fontSize: 9.5, minCellHeight: 11 },
      columnStyles,
      alternateRowStyles: { fillColor: [247, 246, 242] },
      willDrawPage: (h) => { if (h.pageNumber > 1) desenharLogo(); },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  }
  // observações no fim da tabela (texto pedido em 04/12/2026)
  const larguraTexto = L - 2 * m;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
  const linhas = OBSERVACOES.map((o, i) => doc.splitTextToSize(`${i + 1}. ${o}`, larguraTexto) as string[]);
  const altura = 6 + linhas.reduce((t, l) => t + l.length * 3.8 + 1.2, 0);
  if (y - 4 + altura > A - 12) { doc.addPage(); desenharLogo(); y = Math.max(15, 8 + logoH + 6) + 4; }
  y -= 4;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('Observações', m, y); y += 5;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
  for (const l of linhas) { doc.text(l, m, y); y += l.length * 3.8 + 1.2; }

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(110);
    doc.text('Valor de cada parcela, em R$.', m, A - 7);
    doc.text(`${i}/${n}`, L - m, A - 7, { align: 'right' });
  }
  doc.save(`Tabela de vendas - ${ctx.nome.split(/\s+[–—-]\s+/)[0]} - ${fmtMes(cfg.mesTabela).replace('/', '-')}.pdf`);
}
