// Relatório do espelho (administrador e Sec. Vendas): todas as unidades com o status, a pasta,
// a proposta e a etapa do contrato. Sai em CSV (abre no Excel).
import { supabase } from './dados';
import { rotuloStatus } from './dados';

type Pasta = { codigo: string; codigo_aprovacao: string | null; comprador_nome: string | null; empresa_razao_social: string | null; tipo_pessoa: string | null } | null;
const ROT_PROPOSTA: Record<string, string> = { rascunho: 'Rascunho', enviada: 'Em análise', devolvida: 'Devolvida para ajuste', aprovada: 'Aprovada', recusada: 'Recusada', cancelada: 'Cancelada' };
const codigo = (p: Pasta) => (p ? (p.codigo_aprovacao ? `${p.codigo_aprovacao} (${p.codigo})` : p.codigo) : '');
const real = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export async function baixarRelatorioEspelho() {
  const [{ data: us }, { data: ns }, { data: ps }] = await Promise.all([
    supabase.from('unidades').select('id, numero, andar, area_privativa, tipologia, status').order('andar').order('numero'),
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
  const linhas = ((us ?? []) as { id: string; numero: string; andar: number | null; area_privativa: number | null; tipologia: string | null; status: string }[]).map((u) => {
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
