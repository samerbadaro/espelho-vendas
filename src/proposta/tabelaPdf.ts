// Tabela de vendas em PDF (mesmo layout da v2): uma página por tabela (captação), uma linha por unidade,
// com preço, R$ por m2 e o valor de cada parcela.
import { supabase } from '../dados';
import { logoPng } from './carta';
import { carregarContexto } from './dadosProposta';
import { fmtMes, precoUnidade, somarMeses } from './motor';

const hex = (h: string): [number, number, number] => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const pctTxt = (v: number) => `${(Math.round(v * 10000) / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
const num = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function baixarTabelaVendas(opcoes: { soDisponiveis: boolean }) {
  const ctx = await carregarContexto();
  if ('erro' in ctx) throw new Error(ctx.erro);
  const [{ jsPDF }, { default: autoTable }, { data: tips }] = await Promise.all([
    import('jspdf'), import('jspdf-autotable'), supabase.from('unidades').select('id, tipologia'),
  ]);
  const tipologia = new Map(((tips ?? []) as { id: string; tipologia: string | null }[]).map((t) => [t.id, t.tipologia]));
  const { cfg } = ctx;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const L = doc.internal.pageSize.getWidth(), A = doc.internal.pageSize.getHeight(), m = 12;
  const destaque = hex(ctx.corDestaque || '#94874A');
  const cinza: [number, number, number] = [115, 115, 108];
  const logo = ctx.logoUrl ? await logoPng(ctx.logoUrl).catch(() => null) : null;
  const gerada = new Date().toLocaleDateString('pt-BR');

  const cabecalho = () => {
    let x = m;
    if (logo) { const h = 11, w = Math.min(40, (logo.w / logo.h) * h); doc.addImage(logo.dados, 'PNG', m, 8, w, h); x = m + w + 5; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(20);
    doc.text(`Tabela de vendas · ${ctx.nome}`, x, 13);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...cinza);
    doc.text(`Mês da tabela ${fmtMes(cfg.mesTabela)} · entrega ${fmtMes(cfg.mesEntrega)} · ${opcoes.soDisponiveis ? 'unidades disponíveis' : 'todas as unidades'} · gerada em ${gerada}`, x, 18);
    doc.setDrawColor(...destaque); doc.setLineWidth(0.4); doc.line(m, 22, L - m, 22);
  };

  let primeira = true;
  for (const nome of Object.keys(cfg.tabelas).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))) {
    const series = cfg.tabelas[nome];
    const us = ctx.unidades.filter((u) => u.tabela === nome && (!opcoes.soDisponiveis || u.status === 'disponivel'))
      .sort((a, b) => (a.andar ?? 0) - (b.andar ?? 0) || a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true }));
    if (!us.length) continue;
    if (!primeira) doc.addPage();
    primeira = false;
    cabecalho();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(20);
    doc.text(nome, m, 29);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...cinza);
    const resumo = series.map((s) => {
      const ini = somarMeses(s.inicio.base === 'venda' ? cfg.mesTabela : cfg.mesEntrega, s.inicio.meses);
      return `${s.rotulo} ${pctTxt(s.percentual)}${s.qtd > 1 ? ` (${s.qtd}×, a partir de ${fmtMes(ini)})` : ` (${fmtMes(ini)})`}`;
    }).join('  ·  ');
    doc.text(doc.splitTextToSize(resumo, L - 2 * m) as string[], m, 34);

    autoTable(doc, {
      startY: 40, margin: { left: m, right: m, top: 26 }, theme: 'plain',
      head: [['Unidade', 'Andar', 'Tipologia', 'Área (m2)', 'Preço', 'R$ por m2', ...series.map((s) => `${s.rotulo}${s.qtd > 1 ? ` ${s.qtd}×` : ''}`)]],
      body: us.map((u) => {
        const preco = precoUnidade(cfg, u);
        return [u.numero, u.andar != null ? `${u.andar}º` : '', tipologia.get(u.id) ?? '', u.area ? num(u.area) : '', num(preco),
          u.area ? num(preco / u.area) : '', ...series.map((s) => num((s.percentual * preco) / s.qtd))];
      }),
      styles: { font: 'helvetica', fontSize: 7.6, cellPadding: { top: 1.4, bottom: 1.4, left: 1.2, right: 1.2 }, textColor: 25, halign: 'right' },
      headStyles: { fontSize: 7, textColor: cinza, fontStyle: 'bold', halign: 'right' },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold' }, 1: { halign: 'left' }, 2: { halign: 'left' } },
      didParseCell: (h) => { if (h.section === 'head' && h.column.index <= 2) h.cell.styles.halign = 'left'; },
      didDrawCell: (h) => {
        doc.setDrawColor(226, 226, 220); doc.setLineWidth(0.15);
        doc.line(h.cell.x, h.cell.y + h.cell.height, h.cell.x + h.cell.width, h.cell.y + h.cell.height);
      },
      willDrawPage: (h) => { if (h.pageNumber > 1) cabecalho(); },
    });
  }
  if (primeira) { cabecalho(); doc.setFontSize(10); doc.setTextColor(20); doc.text('Nenhuma unidade para listar.', m, 32); }

  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...cinza);
    doc.text('Valores de cada parcela em R$. Tabela sujeita a alteração sem aviso prévio; reajustes conforme as condições gerais da carta proposta.', m, A - 7, { maxWidth: L - 2 * m - 20 });
    doc.text(`${i}/${total}`, L - m, A - 7, { align: 'right' });
  }
  doc.save(`Tabela de vendas - ${ctx.nome.replace(/[\\/:*?"<>|]/g, '-')}${opcoes.soDisponiveis ? ' (disponíveis)' : ''}.pdf`);
}
