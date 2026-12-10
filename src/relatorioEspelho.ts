// Relatório do espelho (administrador e Sec. Vendas): todas as unidades com o status, a pasta,
// a proposta e a etapa do contrato. Sai em CSV (abre no Excel) ou em PDF gerencial.
import type { RowInput } from 'jspdf-autotable';
import { supabase, STATUS, rotuloStatus, type Status } from './dados';

type Pasta = { codigo: string; codigo_aprovacao: string | null; comprador_nome: string | null; empresa_razao_social: string | null; tipo_pessoa: string | null } | null;
const ROT_PROPOSTA: Record<string, string> = { rascunho: 'Rascunho', enviada: 'Em análise', devolvida: 'Devolvida para ajuste', aprovada: 'Aprovada', recusada: 'Recusada', cancelada: 'Cancelada' };
const codigo = (p: Pasta) => (p ? (p.codigo_aprovacao ? `${p.codigo_aprovacao} (${p.codigo})` : p.codigo) : '');
const real = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export async function baixarRelatorioEspelho(formato: 'csv' | 'pdf' = 'csv') {
  const [{ data: us }, { data: ns }, { data: ps }] = await Promise.all([
    supabase.from('unidades').select('id, numero, andar, posicao, area_privativa, tipologia, status').order('andar').order('numero'),
    supabase.from('negociacoes').select('unidade_id, imobiliaria, corretor, cliente, valor_venda, pv_aprovado, pastas(codigo, codigo_aprovacao, comprador_nome, empresa_razao_social, tipo_pessoa)').eq('ativa', true),
    supabase.from('propostas').select('id, codigo, nome, status, unidade_id, criada_em, enviada_em, analisada_em, resumo, contrato_cancelado_em, pastas(codigo, codigo_aprovacao, comprador_nome, empresa_razao_social, tipo_pessoa)').neq('status', 'rascunho').order('criada_em'),
  ]);
  const props = (ps ?? []) as unknown as { id: string; codigo: string; nome: string | null; status: string; unidade_id: string; criada_em: string; enviada_em: string | null; analisada_em: string | null; resumo: { total?: number; pv_pct?: number } | null; contrato_cancelado_em: string | null; pastas: Pasta }[];
  const ids = props.map((p) => p.id);
  const [{ data: cs }, { data: es }] = ids.length ? await Promise.all([
    supabase.from('contratos').select('proposta_id, validacao, cancelado_em').in('proposta_id', ids),
    supabase.from('envelopes').select('proposta_id, status, criado_em').in('proposta_id', ids).order('criado_em'),
  ]) : [{ data: [] }, { data: [] }];
  const docs = (cs ?? []) as { proposta_id: string; validacao: string | null; cancelado_em: string | null }[];
  const envs = (es ?? []) as { proposta_id: string; status: string }[];

  // proposta de referência de cada unidade: a mais recente que não foi recusada nem cancelada; senão, a mais recente
  const daUnidade = (uid: string) => {
    const l = props.filter((p) => p.unidade_id === uid);
    return [...l].reverse().find((p) => !['recusada', 'cancelada'].includes(p.status)) ?? l[l.length - 1] ?? null;
  };
  const etapaContrato = (p: (typeof props)[number] | null) => {
    if (!p) return '';
    if (p.contrato_cancelado_em) return 'Contrato cancelado';
    if (p.status !== 'aprovada') return '';
    const env = envs.filter((e) => e.proposta_id === p.id && e.status !== 'cancelado').pop();
    if (env?.status === 'assinado') return 'Contrato assinado';
    if (env?.status === 'enviado') return 'Em assinatura';
    if (env?.status === 'preparado') return 'Envelope montado';
    const ativos = docs.filter((d) => d.proposta_id === p.id && !d.cancelado_em);
    if (ativos.length) return ativos.every((d) => d.validacao === 'validado') ? 'Contrato emitido e validado' : 'Contrato emitido (em validação)';
    return 'Contrato a emitir';
  };
  const nome = (p: Pasta) => (p ? (p.tipo_pessoa === 'pj' ? p.empresa_razao_social : p.comprador_nome) ?? '' : '');

  const cab = ['Unidade', 'Andar', 'Área privativa (m²)', 'Tipologia', 'Status no espelho', 'Pasta da reserva', 'Cliente', 'Imobiliária', 'Corretor',
    'Valor da venda (R$)', 'PV aprovado (%)', 'Proposta', 'Nome da proposta', 'Situação da proposta', 'Data da proposta', 'Pasta da proposta', 'Valor da proposta (R$)', 'Etapa do contrato'];
  const negs = (ns ?? []) as unknown as { unidade_id: string; imobiliaria: string | null; corretor: string | null; cliente: string | null; valor_venda: number | null; pv_aprovado: number | null; pastas: Pasta }[];
  const unidades = (us ?? []) as { id: string; numero: string; andar: number | null; posicao: number | null; area_privativa: number | null; tipologia: string | null; status: string }[];
  if (formato === 'pdf') {
    await pdfGerencial(unidades, negs, (uid) => {
      const p = daUnidade(uid);
      return p ? { codigo: p.codigo, situacao: ROT_PROPOSTA[p.status] ?? p.status, total: p.resumo?.total ?? null, pv: p.resumo?.pv_pct ?? null, etapa: etapaContrato(p) } : null;
    }, nome);
    return;
  }
  const linhas = unidades.map((u) => {
    const n = negs.find((x) => x.unidade_id === u.id);
    const p = daUnidade(u.id);
    const data = p ? (p.status === 'aprovada' ? p.analisada_em : p.enviada_em) ?? p.criada_em : null;
    return [
      u.numero, u.andar ?? '', u.area_privativa != null ? real(u.area_privativa) : '', u.tipologia ?? '', rotuloStatus(u.status as never),
      codigo(n?.pastas ?? null), n ? nome(n.pastas) || n.cliente || '' : '', n?.imobiliaria ?? '', n?.corretor ?? '',
      real(n?.valor_venda), n?.pv_aprovado != null ? String(n.pv_aprovado).replace('.', ',') : '',
      p?.codigo ?? '', p?.nome ?? '', p ? ROT_PROPOSTA[p.status] ?? p.status : '', data ? new Date(data).toLocaleDateString('pt-BR') : '',
      codigo(p?.pastas ?? null), real(p?.resumo?.total), etapaContrato(p),
    ];
  });
  const csv = [cab, ...linhas].map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `espelho-unidades-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

type UnidadeRel = { id: string; numero: string; andar: number | null; posicao: number | null; area_privativa: number | null; tipologia: string | null; status: string };
type NegRel = { unidade_id: string; imobiliaria: string | null; corretor: string | null; cliente: string | null; valor_venda: number | null; pv_aprovado: number | null; pastas: Pasta };
type PropRel = { codigo: string; situacao: string; total: number | null; pv: number | null; etapa: string } | null;

const rgb = (v: string): [number, number, number] => {
  const m = v.trim().replace('#', '').match(/.{2}/g);
  return m && m.length >= 3 ? (m.slice(0, 3).map((x) => parseInt(x, 16)) as [number, number, number]) : [136, 136, 136];
};
const corStatus = (s: string) => rgb(getComputedStyle(document.documentElement).getPropertyValue(`--${s}`) || '#888888');
const claro = ([r, g, b]: [number, number, number]) => 0.299 * r + 0.587 * g + 0.114 * b > 160;
const mi = (v: number) => `R$ ${(v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
const NEGOCIACAO = ['reservada', 'proposta_enviada', 'proposta', 'confeccao', 'contrato'];

/** PDF gerencial: indicadores, resumo por status, mapa por andar, por imobiliária e unidades em negociação. */
async function pdfGerencial(unidades: UnidadeRel[], negs: NegRel[], propDe: (uid: string) => PropRel, nome: (p: Pasta) => string) {
  const [{ jsPDF }, { default: autoTable }, { data: cfg }] = await Promise.all([
    import('jspdf'), import('jspdf-autotable'), supabase.from('config').select('nome_empreendimento, cor_destaque').eq('id', 1).maybeSingle(),
  ]);
  // preço de tabela de cada unidade (se o módulo de propostas estiver configurado)
  const tabela = new Map<string, number>();
  try {
    const { carregarContexto } = await import('./proposta/dadosProposta');
    const { precoUnidade } = await import('./proposta/motor');
    const ctx = await carregarContexto();
    if (!('erro' in ctx)) for (const u of ctx.unidades) tabela.set(u.id, precoUnidade(ctx.cfg, u));
  } catch { /* sem tabela: o relatório sai sem o VGV de tabela */ }

  const emp = (cfg as { nome_empreendimento?: string } | null)?.nome_empreendimento ?? 'Empreendimento';
  const destaque = rgb((cfg as { cor_destaque?: string } | null)?.cor_destaque ?? '#94874A');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const L = doc.internal.pageSize.getWidth();
  const negDe = (uid: string) => negs.find((n) => n.unidade_id === uid);
  const total = unidades.length;
  const conta = (f: (u: UnidadeRel) => boolean) => unidades.filter(f).length;
  const vendidas = unidades.filter((u) => u.status === 'vendida');
  const emNeg = unidades.filter((u) => NEGOCIACAO.includes(u.status));
  const vendavel = unidades.filter((u) => !['bloqueada', 'permutante', 'reserva_tecnica'].includes(u.status));
  const soma = (l: UnidadeRel[], f: (u: UnidadeRel) => number | null | undefined) => l.reduce((a, u) => a + (f(u) ?? 0), 0);
  const vgvVendido = soma(vendidas, (u) => negDe(u.id)?.valor_venda);
  const vgvNeg = soma(emNeg, (u) => negDe(u.id)?.valor_venda ?? propDe(u.id)?.total ?? tabela.get(u.id));
  const vgvDisp = soma(unidades.filter((u) => u.status === 'disponivel'), (u) => tabela.get(u.id));
  const pvPond = (() => {
    const l = vendidas.map((u) => negDe(u.id)).filter((n): n is NegRel => !!n && n.valor_venda != null && n.pv_aprovado != null);
    const v = l.reduce((a, n) => a + n.valor_venda!, 0);
    return v ? l.reduce((a, n) => a + n.valor_venda! * n.pv_aprovado!, 0) / v : null;
  })();
  const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '-');

  // cabeçalho
  doc.setFillColor(...destaque); doc.rect(0, 0, L, 3, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text(`Relatório gerencial do espelho — ${emp}`, 12, 14);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(100);
  doc.text(`Posição em ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}  ·  ${total} unidades`, 12, 20);
  doc.setTextColor(0);

  // indicadores
  const cards: [string, string, string][] = [
    ['Vendidas', `${vendidas.length}`, `${pct(vendidas.length, vendavel.length)} do estoque vendável`],
    ['Em negociação', `${emNeg.length}`, 'reserva, proposta e contrato'],
    ['Disponíveis', `${conta((u) => u.status === 'disponivel')}`, tabela.size ? `${mi(vgvDisp)} de tabela` : ''],
    ['VGV vendido', vgvVendido ? mi(vgvVendido) : '-', pvPond != null ? `PV médio ponderado ${pvPond.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%` : ''],
    ['VGV em negociação', vgvNeg ? mi(vgvNeg) : '-', 'valor da venda ou da proposta'],
  ];
  const cw = (L - 24 - 4 * 4) / 5;
  cards.forEach(([t, v, d], i) => {
    const x = 12 + i * (cw + 4);
    doc.setDrawColor(220); doc.setFillColor(248, 247, 243); doc.roundedRect(x, 25, cw, 20, 2, 2, 'FD');
    doc.setFontSize(8); doc.setTextColor(110); doc.text(t, x + 3, 30);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(0); doc.text(v, x + 3, 37.5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(110); doc.text(d, x + 3, 42);
  });
  doc.setTextColor(0);

  // resumo por status
  const head = (t: string, y: number) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(t, 12, y); };
  head('Resumo por status', 53);
  const bodyStatus: RowInput[] = STATUS.map((st) => {
    const l = unidades.filter((u) => u.status === st.valor);
    return [st.rotulo, String(l.length), pct(l.length, total), soma(l, (u) => u.area_privativa).toLocaleString('pt-BR', { maximumFractionDigits: 2 }),
      tabela.size ? mi(soma(l, (u) => tabela.get(u.id))) : '-', l.some((u) => negDe(u.id)?.valor_venda) ? mi(soma(l, (u) => negDe(u.id)?.valor_venda)) : '-'];
  });
  bodyStatus.push(['Total', String(total), '100%', soma(unidades, (u) => u.area_privativa).toLocaleString('pt-BR', { maximumFractionDigits: 2 }),
    tabela.size ? mi(soma(unidades, (u) => tabela.get(u.id))) : '-', mi(soma(unidades, (u) => negDe(u.id)?.valor_venda))]);
  autoTable(doc, {
    startY: 55, head: [['Status', 'Unidades', '%', 'Área privativa (m2)', 'VGV de tabela', 'Valor de venda registrado']], body: bodyStatus,
    theme: 'grid', margin: { left: 12, right: L / 2 + 4 }, styles: { fontSize: 8, cellPadding: 1.4, halign: 'right' },
    headStyles: { fillColor: destaque, textColor: 255, halign: 'center' }, columnStyles: { 0: { halign: 'left' } },
    didParseCell: (d) => {
      if (d.section === 'body' && d.column.index === 0 && d.row.index < STATUS.length) { d.cell.styles.fillColor = corStatus(STATUS[d.row.index].valor); d.cell.styles.textColor = claro(corStatus(STATUS[d.row.index].valor)) ? 20 : 255; }
      if (d.section === 'body' && d.row.index === STATUS.length) d.cell.styles.fontStyle = 'bold';
    },
  });

  // mapa por andar (lado direito)
  const andares = [...new Set(unidades.map((u) => u.andar ?? 0))].sort((a, b) => b - a);
  const posicoes = [...new Set(unidades.map((u) => u.posicao ?? 0))].sort((a, b) => a - b);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Mapa por andar', L / 2 + 4, 53);
  autoTable(doc, {
    startY: 55, margin: { left: L / 2 + 4, right: 12 }, theme: 'grid',
    head: [['Andar', ...posicoes.map((p) => String(p).padStart(2, '0'))]],
    body: andares.map((a) => [`${a}º`, ...posicoes.map((p) => unidades.find((u) => (u.andar ?? 0) === a && (u.posicao ?? 0) === p)?.numero ?? '')]),
    styles: { fontSize: 5.6, cellPadding: 0.6, halign: 'center', lineColor: 255, lineWidth: 0.3 },
    headStyles: { fillColor: [60, 60, 60], textColor: 255 },
    didParseCell: (d) => {
      if (d.section !== 'body' || d.column.index === 0) return;
      const u = unidades.find((x) => x.numero === d.cell.raw);
      if (u) { const c = corStatus(u.status as Status); d.cell.styles.fillColor = c; d.cell.styles.textColor = claro(c) ? 20 : 255; }
    },
  });

  // por imobiliária
  doc.addPage();
  head('Por imobiliária', 14);
  const imobs = new Map<string, Record<string, number>>();
  for (const u of unidades) {
    const n = negDe(u.id);
    if (!n || !NEGOCIACAO.concat('vendida').includes(u.status)) continue;
    const k = n.imobiliaria || 'Sem imobiliária';
    const g = imobs.get(k) ?? { reservada: 0, proposta: 0, contrato: 0, vendida: 0, valor: 0 };
    if (u.status === 'reservada') g.reservada++;
    else if (['proposta_enviada', 'proposta'].includes(u.status)) g.proposta++;
    else if (['confeccao', 'contrato'].includes(u.status)) g.contrato++;
    else if (u.status === 'vendida') { g.vendida++; g.valor += n.valor_venda ?? 0; }
    imobs.set(k, g);
  }
  const linhasImob = [...imobs.entries()].sort((a, b) => b[1].vendida - a[1].vendida || a[0].localeCompare(b[0], 'pt-BR'));
  autoTable(doc, {
    startY: 16, theme: 'grid', margin: { left: 12, right: 12 },
    head: [['Imobiliária', 'Reservadas', 'Com proposta', 'Em contrato', 'Vendidas', 'VGV vendido']],
    body: linhasImob.length ? linhasImob.map(([k, g]) => [k, g.reservada, g.proposta, g.contrato, g.vendida, g.valor ? mi(g.valor) : '-']) : [['Nenhuma unidade em negociação', '', '', '', '', '']],
    styles: { fontSize: 8, cellPadding: 1.4, halign: 'center' }, headStyles: { fillColor: destaque, textColor: 255 }, columnStyles: { 0: { halign: 'left' }, 5: { halign: 'right' } },
  });

  // unidades em negociação e vendidas
  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 9;
  head('Unidades em negociação e vendidas', y);
  const ordem = ['reservada', 'proposta_enviada', 'proposta', 'confeccao', 'contrato', 'vendida'];
  const lista = unidades.filter((u) => ordem.includes(u.status))
    .sort((a, b) => ordem.indexOf(a.status) - ordem.indexOf(b.status) || a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true }));
  autoTable(doc, {
    startY: y + 2, theme: 'grid', margin: { left: 12, right: 12 },
    head: [['Unidade', 'Status', 'Cliente', 'Imobiliária', 'Corretor', 'Proposta', 'Valor', 'PV', 'Etapa do contrato']],
    body: lista.map((u) => {
      const n = negDe(u.id); const p = propDe(u.id);
      const valor = n?.valor_venda ?? p?.total;
      const pv = n?.pv_aprovado ?? p?.pv;
      return [u.numero, rotuloStatus(u.status as never), n ? nome(n.pastas) || n.cliente || '' : '', n?.imobiliaria ?? '', n?.corretor ?? '',
        p ? `${p.codigo} (${p.situacao})` : '', valor != null ? `R$ ${real(valor)}` : '', pv != null ? `${Number(pv).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%` : '', p?.etapa ?? ''];
    }),
    styles: { fontSize: 7.5, cellPadding: 1.3 }, headStyles: { fillColor: destaque, textColor: 255 },
    columnStyles: { 0: { halign: 'center', fontStyle: 'bold' }, 6: { halign: 'right' }, 7: { halign: 'right' } },
    didParseCell: (d) => {
      if (d.section === 'body' && d.column.index === 1) { const c = corStatus(lista[d.row.index].status); d.cell.styles.fillColor = c; d.cell.styles.textColor = claro(c) ? 20 : 255; }
    },
  });
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(110);
    doc.text('Uso interno. VGV de tabela pelo preço atual da tabela de vendas; valores de venda conforme registrados no espelho e nas propostas.', 12, doc.internal.pageSize.getHeight() - 7);
    doc.text(`${i}/${n}`, L - 12, doc.internal.pageSize.getHeight() - 7, { align: 'right' });
  }
  doc.save(`Relatório gerencial do espelho - ${new Date().toISOString().slice(0, 10)}.pdf`);
}
