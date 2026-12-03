// Acesso ao banco da Gestão do Empreendimento.
import { supabase } from '../dados';
import { CLASSES, calcular, deResultado, normalizarParametros, type Fotografia, type Lancados, type Parametros, type PontoCurva } from './motor';

export type Projeto = {
  id: string; nome: string; cidade: string | null; tipo: 'vertical' | 'horizontal';
  inicio: string; entrega: string; termino: string; empreendimento_id: string | null; observacao: string | null; arquivado: boolean; criado_em: string;
  crono_inicio?: string | null; crono_base_em?: string | null;
};
export type FotoRegistro = {
  id: string; projeto_id: string; nome: string; base: boolean; data_corte: string | null; status: 'aberta' | 'fechada';
  parametros: Partial<Parametros>; curva: PontoCurva[]; resultado: Record<string, Record<string, number>> | null;
  resumo: Record<string, unknown> | null; origem_id: string | null; observacao: string | null;
  criada_em: string; criada_por: string | null; fechada_em: string | null; fechada_por: string | null;
};

export async function listarProjetos() {
  const { data, error } = await supabase.from('gestao_projetos').select('*').order('arquivado').order('criado_em', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Projeto[];
}
export async function lerProjeto(id: string) {
  const { data, error } = await supabase.from('gestao_projetos').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as Projeto | null;
}
/** Fotografias em ordem: Base 0 primeiro, depois pela data de corte. */
export async function listarFotografias(projeto: string) {
  const { data, error } = await supabase.from('gestao_fotografias').select('*').eq('projeto_id', projeto);
  if (error) throw error;
  return ((data ?? []) as FotoRegistro[]).sort((a, b) => (a.base === b.base ? (a.data_corte ?? '').localeCompare(b.data_corte ?? '') || a.criada_em.localeCompare(b.criada_em) : a.base ? -1 : 1));
}
export async function lerLancados(foto: string): Promise<Lancados> {
  const out: Lancados = {};
  for (let de = 0; ; de += 1000) {
    const { data, error } = await supabase.from('gestao_valores').select('classe, mes, valor').eq('fotografia_id', foto).range(de, de + 999);
    if (error) throw error;
    for (const r of (data ?? []) as { classe: string; mes: string; valor: number }[]) (out[r.classe] ??= {})[r.mes] = Number(r.valor);
    if (!data || data.length < 1000) break;
  }
  return out;
}
/** Grava (ou apaga, com valor nulo) células lançadas. */
export async function gravarCelulas(foto: string, celulas: { classe: string; mes: string; valor: number | null }[]) {
  const gravar = celulas.filter((c) => c.valor != null).map((c) => ({ fotografia_id: foto, classe: c.classe, mes: c.mes, valor: Math.round((c.valor as number) * 100) / 100 }));
  const apagar = celulas.filter((c) => c.valor == null);
  for (let i = 0; i < gravar.length; i += 500) {
    const { error } = await supabase.from('gestao_valores').upsert(gravar.slice(i, i + 500), { onConflict: 'fotografia_id,classe,mes' });
    if (error) throw error;
  }
  for (const c of apagar) {
    const { error } = await supabase.from('gestao_valores').delete().eq('fotografia_id', foto).eq('classe', c.classe).eq('mes', c.mes);
    if (error) throw error;
  }
}

/** Monta a fotografia: a fechada vem do resultado guardado; a aberta é calculada agora. */
export function montar(projeto: Projeto, foto: FotoRegistro, lancados: Lancados | null): Fotografia | Pick<Fotografia, 'meses' | 'linhas' | 'totais' | 'totaisGrupo'> & { fechada: true; resumo: Record<string, unknown> | null } {
  if (foto.status === 'fechada' && foto.resultado) return { ...deResultado(projeto.inicio, projeto.termino, foto.resultado), fechada: true, resumo: foto.resumo };
  return calcular({
    inicio: projeto.inicio, entrega: projeto.entrega, termino: projeto.termino, corte: foto.base ? null : foto.data_corte,
    lancados: lancados ?? {}, parametros: normalizarParametros(foto.parametros), curva: foto.curva ?? [],
  });
}

export const MENSAGENS_GESTAO: Record<string, string> = {
  FOTOGRAFIA_FECHADA: 'Esta fotografia está fechada e não pode ser alterada. Crie uma nova a partir dela.',
  SEM_PERMISSAO: 'Somente o administrador acessa a Gestão do Empreendimento.',
  CORTE_OBRIGATORIO: 'Informe a data de corte (último mês realizado).',
  ORIGEM_INVALIDA: 'A fotografia de origem não é deste projeto.',
};
export const mensagem = (e: unknown) => {
  const t = String((e as { message?: string })?.message ?? e ?? '');
  const k = Object.keys(MENSAGENS_GESTAO).find((x) => t.includes(x));
  if (k) return MENSAGENS_GESTAO[k];
  if (t.includes('gestao_fotografias_uma_base')) return 'Este projeto já tem uma Base 0.';
  return 'Não foi possível salvar. Tente de novo.';
};
export { CLASSES };
