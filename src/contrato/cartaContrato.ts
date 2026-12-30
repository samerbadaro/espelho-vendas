// Carta proposta gerada na emissão do contrato, a partir da proposta aprovada (mesmo layout da tela de propostas).
import { supabase } from '../dados';
import { calcular, type Serie } from '../proposta/motor';
import { carregarContexto, doBanco } from '../proposta/dadosProposta';
import { gerarCarta, gerarCartaWord, type DadosPasta, type PartesCarta, type ProponenteCarta, type OpcoesCarta } from '../proposta/carta';
import { enderecoTexto } from './gerador';
import type { DadosContrato, Pessoa } from './leitura';
import { gestorDaProposta, imobiliariaDaProposta } from './intermediacao';

/** Converte os dados conferidos (leitura com IA) no formato da carta. */
export function partesDaLeitura(d: DadosContrato, comConjuge: boolean, pj: boolean, segundo?: { dados: DadosContrato; comConjuge: boolean } | null): PartesCarta {
  const pessoa = (x?: Pessoa): ProponenteCarta => ({
    nome: x?.nome, cpf: x?.cpf, nascimento: x?.nascimento, nacionalidade: x?.nacionalidade,
    rg: x?.rg ? [x.rg, [x.rg_orgao, x.rg_uf].filter(Boolean).join('/')].filter(Boolean).join(' · ') : undefined,
    estado_civil: x?.estado_civil, regime_bens: x?.regime_bens, profissao: x?.profissao, telefone: x?.telefone, email: x?.email,
    endereco: enderecoTexto(x?.endereco as Parameters<typeof enderecoTexto>[0]) || undefined,
  });
  const e = d.empresa;
  return {
    empresa: pj && e ? { razao_social: e.razao_social, cnpj: e.cnpj, telefone: e.telefone, email: e.email, endereco: enderecoTexto(e.endereco as Parameters<typeof enderecoTexto>[0]) || undefined } : null,
    proponentes: [pessoa(d.comprador), ...(comConjuge && !pj && d.conjuge?.nome ? [pessoa(d.conjuge)] : []), ...(pj && d.representante2?.nome ? [pessoa(d.representante2)] : []),
      ...(!pj && segundo ? [pessoa(segundo.dados.comprador), ...(segundo.comConjuge && segundo.dados.conjuge?.nome ? [pessoa(segundo.dados.conjuge)] : [])] : [])],
  };
}

export async function cartaDaProposta(propostaId: string, partes?: PartesCarta | null, emp: Record<string, string> = {}, o: { data?: string; formato?: 'pdf' | 'docx'; aoAssinaturas?: OpcoesCarta['aoAssinaturas']; /** venda direta: sem comissão nem coordenação */ semIntermediacao?: boolean } = {}): Promise<Blob> {
  const { data: p } = await supabase.from('propostas')
    .select('codigo, data_proposta, unidade_id, pasta_id, pasta2_id, imobiliaria_id, criado_por, criado_por_id, criado_por_nome, series, observacoes, comissao_pct, parte_sinal, coordenacao_pct, coordenacao_parcelas')
    .eq('id', propostaId).maybeSingle();
  if (!p) throw new Error('Proposta não encontrada.');
  const pr = p as { codigo: string; data_proposta: string; unidade_id: string; pasta_id: string | null; pasta2_id?: string | null; imobiliaria_id: string | null; criado_por: string | null; criado_por_id: string | null; criado_por_nome: string | null;
    series: Omit<Serie, 'id'>[]; observacoes: string | null; comissao_pct: number | null; parte_sinal: number | null;
    coordenacao_pct: number | null; coordenacao_parcelas: number | null };
  const ctx = await carregarContexto();
  if ('erro' in ctx) throw new Error(ctx.erro);
  const unidade = ctx.unidades.find((u) => u.id === pr.unidade_id);
  if (!unidade) throw new Error('A unidade da proposta não tem preço configurado.');
  const COLS_PASTA = 'codigo, comprador_nome, comprador_cpf, comprador_nascimento, comprador_telefone, comprador_email, comprador_profissao, estado_civil, conjuge_nome, conjuge_cpf, conjuge_nascimento, conjuge_telefone, conjuge_email, conjuge_profissao';
  const [{ data: pasta }, { data: pasta2 }, im] = await Promise.all([
    pr.pasta_id ? supabase.from('pastas').select(COLS_PASTA).eq('id', pr.pasta_id).maybeSingle() : Promise.resolve({ data: null }),
    pr.pasta2_id ? supabase.from('pastas').select(COLS_PASTA).eq('id', pr.pasta2_id).maybeSingle() : Promise.resolve({ data: null }),
    imobiliariaDaProposta(pr).then(async (imobId) => (imobId ? (await supabase.from('imobiliarias').select('id, nome').eq('id', imobId).maybeSingle()).data : null)),
  ]);
  const imob = im as { id: string; nome: string } | null;
  const [gestor, corretor] = await Promise.all([
    imob ? gestorDaProposta({ imobiliaria_id: imob.id, criado_por_id: pr.criado_por_id }) : Promise.resolve(null),
    pr.pasta_id ? supabase.from('pastas').select('criado_por_id').eq('id', pr.pasta_id).maybeSingle().then(async ({ data: pa }) => {
      const uid = (pa as { criado_por_id: string | null } | null)?.criado_por_id;
      if (!uid) return null;
      const { data: pf } = await supabase.from('perfis').select('nome, email').eq('user_id', uid).maybeSingle();
      const x = pf as { nome: string | null; email: string } | null;
      return x ? x.nome || x.email : null;
    }) : Promise.resolve(null),
  ]);
  const series = doBanco(pr.series ?? []);
  const resultado = calcular(ctx.cfg, unidade, series, {
    dataMinima: pr.data_proposta,
    comissaoPercentual: o.semIntermediacao ? 0 : pr.comissao_pct != null ? Number(pr.comissao_pct) : undefined,
    parteDoSinal: pr.parte_sinal != null ? Number(pr.parte_sinal) : undefined,
    coordenacao: o.semIntermediacao ? 0 : pr.coordenacao_pct != null ? Number(pr.coordenacao_pct) : undefined,
    coordenacaoParcelas: pr.coordenacao_parcelas != null ? Number(pr.coordenacao_parcelas) : undefined,
    diasVencimento: ctx.comercial.dias_vencimento, observacoes: pr.observacoes,
  });
  const blob = await (o.formato === 'docx' ? gerarCartaWord : gerarCarta)({
    codigo: pr.codigo, dataProposta: pr.data_proposta, empreendimento: ctx.nome,
    comercial: { ...ctx.comercial, vendedora: ctx.comercial.vendedora || emp['vendedora.razao_social'] || null, vendedora_cnpj: ctx.comercial.vendedora_cnpj || emp['vendedora.cnpj'] || null },
    unidade: { numero: unidade.numero, area: unidade.area, andar: unidade.andar }, pasta: (pasta as DadosPasta | null) ?? null, pasta2: (pasta2 as DadosPasta | null) ?? null,
    imobiliaria: imob?.nome ?? '', gestor: gestor?.nome || undefined, corretor: corretor ?? pr.criado_por_nome ?? pr.criado_por ?? '',
    series, resultado, observacoes: pr.observacoes, logoUrl: ctx.logoUrl, corDestaque: ctx.corDestaque, partes, dataDocumento: o.data ?? null, semIntermediacao: o.semIntermediacao,
  }, { blob: true, aoAssinaturas: o.aoAssinaturas });
  if (!blob) throw new Error('Não foi possível gerar a carta proposta.');
  return blob;
}
