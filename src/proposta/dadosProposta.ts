// Carrega do banco os parâmetros comerciais, a tabela de vendas e as unidades,
// no formato do motor, e grava as propostas.
import { supabase } from '../dados';
import type { ConfigEmpreendimento, Periodicidade, Serie, SerieTabela, Unidade, Resultado } from './motor';

export interface Comercial {
  mes_tabela: string; mes_entrega: string; taxa_vp: number; comissao_pct: number; parte_sinal: number;
  limite_captacao: number; dias_vencimento: number[]; vendedora: string | null; vendedora_cnpj: string | null;
  cidade_carta: string | null; forma_sinal: string; forma_parcelas: string; validade_dias: number;
  texto_abertura: string; texto_condicoes: string;
  vaga?: string; escaninho?: string; coordenacao_comercial?: string | null;
  /** desde a 067: false = corretor e imobiliária só simulam e salvam rascunho */
  corretor_envia_proposta?: boolean;
  coordenacao_pct?: number; coordenacao_parcelas?: number; coordenacao_documento?: string | null;
  alcada_automatica?: boolean; alcada_auto_pv?: number; alcada_vendas_pv?: number;
}

export interface UnidadeComercial extends Unidade { id: string; status: string; versao: number; andar: number | null }

export interface Contexto { cfg: ConfigEmpreendimento; comercial: Comercial; unidades: UnidadeComercial[]; nome: string; logoUrl: string | null; corDestaque: string }

export async function carregarContexto(): Promise<Contexto | { erro: string }> {
  const [c, p, s, u, cfgMarca] = await Promise.all([
    supabase.from('comercial').select('*').eq('id', 1).maybeSingle(),
    supabase.from('precos_tipo').select('tipo, preco_m2'),
    supabase.from('tabelas_series').select('tabela, ordem, rotulo, periodicidade, qtd, percentual, base, meses').order('ordem'),
    supabase.from('unidades').select('id, numero, andar, area_privativa, tipo_preco, peso, ajuste_preco, tabela, status, versao').order('andar').order('posicao'),
    supabase.from('config').select('nome_empreendimento, logo_url, cor_destaque').eq('id', 1).maybeSingle(),
  ]);
  const erro = c.error || p.error || s.error || u.error;
  if (erro) return { erro: erro.message.includes('does not exist') ? 'O banco ainda não tem a estrutura de propostas (migração 101).' : erro.message };
  if (!c.data) return { erro: 'Parâmetros comerciais não cadastrados.' };
  const comercial = c.data as Comercial;

  const tabelas: Record<string, SerieTabela[]> = {};
  for (const x of (s.data ?? []) as { tabela: string; rotulo: string; periodicidade: Periodicidade; qtd: number; percentual: number; base: 'venda' | 'entrega'; meses: number }[]) {
    (tabelas[x.tabela] ??= []).push({ rotulo: x.rotulo, periodicidade: x.periodicidade, qtd: x.qtd, percentual: Number(x.percentual), inicio: { base: x.base, meses: x.meses } });
  }
  const precoM2PorTipo = Object.fromEntries(((p.data ?? []) as { tipo: string; preco_m2: number }[]).map((x) => [x.tipo, Number(x.preco_m2)]));
  const unidades: UnidadeComercial[] = ((u.data ?? []) as {
    id: string; numero: string; andar: number | null; area_privativa: number | null; tipo_preco: string | null; peso: number | null; ajuste_preco?: number | null; tabela: string | null; status: string; versao: number;
  }[])
    .filter((x) => x.area_privativa && x.tipo_preco && x.peso && x.tabela && tabelas[x.tabela] && precoM2PorTipo[x.tipo_preco])
    .map((x) => ({ id: x.id, numero: x.numero, area: Number(x.area_privativa), tipo: x.tipo_preco!, peso: Number(x.peso), ajuste: Number(x.ajuste_preco ?? 1), tabela: x.tabela!, status: x.status, versao: x.versao, andar: x.andar }));
  if (!unidades.length) return { erro: 'Nenhuma unidade com preço configurado (tipo, peso e tabela).' };

  const marca = cfgMarca.data as { nome_empreendimento: string; logo_url: string | null; cor_destaque: string | null } | null;
  const nome = marca?.nome_empreendimento || 'Empreendimento';
  const cfg: ConfigEmpreendimento = {
    nome,
    mesTabela: comercial.mes_tabela.slice(0, 7),
    mesEntrega: comercial.mes_entrega.slice(0, 7),
    taxaVP: Number(comercial.taxa_vp),
    precoM2PorTipo,
    tabelas,
    unidades,
    comissao: {
      percentual: Number(comercial.comissao_pct), parteDoSinal: Number(comercial.parte_sinal),
      coordenacao: Number(comercial.coordenacao_pct ?? 0), coordenacaoParcelas: Number(comercial.coordenacao_parcelas ?? 2),
    },
    limiteVariacaoCaptacao: Number(comercial.limite_captacao),
  };
  return { cfg, comercial, unidades, nome, logoUrl: marca?.logo_url ?? null, corDestaque: marca?.cor_destaque ?? '#94874A' };
}

export type StatusProposta = 'rascunho' | 'enviada' | 'aprovada' | 'recusada' | 'devolvida' | 'cancelada';
export const STATUS_PROPOSTA: { valor: StatusProposta; rotulo: string }[] = [
  { valor: 'rascunho', rotulo: 'Rascunho' },
  { valor: 'enviada', rotulo: 'Em análise' },
  { valor: 'devolvida', rotulo: 'Devolvida para ajuste' },
  { valor: 'aprovada', rotulo: 'Aprovada' },
  { valor: 'recusada', rotulo: 'Recusada' },
  { valor: 'cancelada', rotulo: 'Cancelada' },
];
export const rotuloProposta = (s: StatusProposta) => STATUS_PROPOSTA.find((x) => x.valor === s)?.rotulo ?? s;

export interface PropostaSalva {
  id: string; codigo: string; unidade_id: string; pasta_id: string | null; pasta2_id?: string | null; imobiliaria_id: string | null;
  criado_por_id: string | null; criado_por: string | null; criado_por_nome?: string | null; data_proposta: string; status: StatusProposta;
  series: Omit<Serie, 'id'>[]; resumo: Resumo; observacoes: string | null; nome?: string | null; comissao_pct: number | null; parte_sinal: number | null;
  coordenacao_pct?: number | null; coordenacao_parcelas?: number | null;
  motivo_analise: string | null; analisada_por: string | null; analisada_em: string | null; enviada_em: string | null;
  versao: number; criada_em: string; atualizada_em: string; alcada?: Alcada | null; grupo_id?: string | null;
  /** versão enviada pelo corretor, guardada quando a equipe faz uma contraproposta */
  proposta_original?: { series: Omit<Serie, 'id'>[]; resumo: Resumo; comissao_pct: number | null; parte_sinal: number | null; coordenacao_pct?: number | null; coordenacao_parcelas?: number | null } | null;
  contraproposta?: { series: Omit<Serie, 'id'>[]; por: string | null; em: string; motivo: string | null } | null;
}

export type Alcada = 'automatica' | 'vendas' | 'admin';
export const ROTULO_ALCADA: Record<Alcada, string> = { automatica: 'Aprovação automática', vendas: 'Sec. Vendas', admin: 'Administrador' };

/** Alçada prevista para a proposta (a definitiva é calculada pelo banco no envio). */
export function alcadaPrevista(c: Comercial, pvPct: number, comissaoCoberta: boolean): Alcada {
  if ((c.alcada_automatica ?? true) && pvPct >= Number(c.alcada_auto_pv ?? 100) && comissaoCoberta) return 'automatica';
  if (pvPct >= Number(c.alcada_vendas_pv ?? 98)) return 'vendas';
  return 'admin';
}

export interface Resumo {
  total?: number; preco_tabela?: number; vpl_tabela?: number; vpl_proposta?: number; pv_pct?: number;
  diferenca_vpl?: number; pv_pct_grupo?: number; comissao?: number; comissao_imobiliaria?: number; comissao_coordenacao?: number; avisos?: string[];
}

export function resumoDe(r: Resultado): Resumo {
  const c2 = (v: number) => Math.round(v * 100) / 100;
  return {
    total: c2(r.proposta.total), preco_tabela: c2(r.preco), vpl_tabela: c2(r.tabela.vpl), vpl_proposta: c2(r.proposta.vpl),
    pv_pct: Math.round((r.proposta.vpl / r.tabela.vpl) * 10000) / 100, diferenca_vpl: c2(r.diferencaVPL),
    comissao: r.comissao.devida, comissao_imobiliaria: r.comissao.devidaImob, comissao_coordenacao: r.comissao.devidaCoord, avisos: r.avisos.map((a) => a.texto),
  };
}

export const paraBanco = (series: Serie[]) =>
  series.map(({ qtd, periodicidade, vencimento, valor, sem_comissao }) => {
    // só grava a marca quando ela vale: parcela existente de uma série de sinal
    const marcadas = periodicidade === 'Sinal' ? (sem_comissao ?? []).filter((k) => k < qtd).sort((a, b) => a - b) : [];
    return { qtd, periodicidade, vencimento, valor: Math.round(valor * 100) / 100, ...(marcadas.length ? { sem_comissao: marcadas } : {}) };
  });

let seq = 0;
export const doBanco = (series: Omit<Serie, 'id'>[]): Serie[] => series.map((s) => ({ ...s, id: `b${seq++}`, valor: Number(s.valor), qtd: Number(s.qtd) }));

const ERROS: Record<string, string> = {
  SO_SIMULACAO_PASTA: 'Só a equipe de vendas vincula a pasta.',
  SO_SIMULACAO: 'Só a equipe de vendas envia a proposta.',
  UNIDADE_NAO_DISPONIVEL: 'A unidade não está disponível.',
  VENCIMENTO_ANTERIOR: 'Há vencimento anterior à data da proposta.',
  SERIE_INVALIDA: 'Há série sem parcelas ou com valor zerado.',
  PROPOSTA_BLOQUEADA: 'Esta proposta já foi enviada e não pode mais ser editada.',
  PASTA_OBRIGATORIA: 'Vincule a pasta do comprador antes de enviar.',
  PASTA_NAO_ENCONTRADA: 'Pasta não encontrada.',
  PASTA_NAO_APROVADA: 'A pasta do comprador ainda não está aprovada.',
  MOTIVO_OBRIGATORIO: 'Informe o motivo.',
  PROPOSTA_NAO_ENVIADA: 'A proposta não está em análise.',
  UNIDADE_COM_PROPOSTA_APROVADA: 'Esta unidade já tem outra proposta aprovada.',
  UNIDADE_INDISPONIVEL: 'A unidade não está livre no espelho para esta proposta (já tem proposta aprovada, contrato em andamento, venda, bloqueio ou permuta).',
  UNIDADE_COM_OUTRA_PASTA: 'A unidade está reservada ou com proposta enviada de outra pasta no espelho.',
  SEM_PERMISSAO: 'Sem permissão para esta ação.',
  ALCADA_ADMIN: 'PV abaixo do limite da Sec. Vendas: só o administrador aprova esta proposta.',
  UNIDADE_SEM_PRECO: 'A unidade não tem preço de tabela configurado (tipo, peso e tabela).',
  FILA_DESLIGADA: 'A escolha de unidades pela fila está desligada.',
  PASTA_AINDA_NAO_LIBERADA: 'Esta pasta ainda não foi liberada na fila.',
  PASTA_FORA_DA_FILA: 'Esta pasta não está na fila de escolha.',
  LIMITE_DE_UNIDADES_DA_PASTA: 'Esta pasta já atingiu o limite de unidades reservadas.',
  INICIO_OBRIGATORIO: 'Informe a data e a hora de início da fila.',
  TABELA_SOMA_INVALIDA: 'Os percentuais da tabela precisam somar 100%.',
  TABELA_FINANCIAMENTO_DUPLICADO: 'A tabela só pode ter uma série de financiamento.',
  TABELA_NAO_ENCONTRADA: 'Tabela de venda não encontrada.',
  ENVELOPE_ATIVO: 'Há envelope montado ou em assinatura nesta proposta: use “Cancelar contrato” em Contratos.',
  CONTRATO_SEM_PROPOSTA_APROVADA: 'Só dá para cancelar o contrato de uma proposta aprovada.',
  UNIDADE_COM_PROCESSO: 'A unidade tem proposta ou contrato em andamento: cancele antes para poder liberá-la.',
  LIMITE_UNIDADES_PASTA: 'A pasta atingiu o limite de unidades do empreendimento.',
  PROPOSTA_EM_GRUPO: 'Esta proposta faz parte de uma proposta conjunta: envie e analise pela visão conjunta.',
  SEM_CONTRAPROPOSTA: 'Esta proposta não tem contraproposta para aceitar.',
  CONTRAPROPOSTA_ALTERADA: 'A proposta foi alterada depois da contraproposta: envie para análise.',
  GRUPO_INCOMPLETO: 'A contraproposta precisa trazer todas as unidades da proposta conjunta.',
  PERMUTA_SEM_OBSERVACAO: 'Descreva a permuta nas observações da proposta antes de enviar.',
  IMOBILIARIA_DIFERENTE_DA_PASTA: 'A imobiliária precisa ser a mesma da pasta vinculada.',
  IMOBILIARIA_INVALIDA: 'Escolha a imobiliária.',
  CORRETOR_INVALIDO: 'Esse corretor não é da imobiliária escolhida.',
  PROPOSTA_NAO_CANCELADA: 'A proposta não está mais cancelada: atualize a página.',
  CONTRATO_JA_ASSINADO: 'Não é possível reabrir.',
  PROPOSTA_CANCELADA: 'A proposta está cancelada.',
  CONTRATO_ENVIADO: 'Não é possível alterar a proposta.',
  PROPOSTA_NAO_APROVADA: 'A proposta não está aprovada.',
  PASTA2_SEM_PRINCIPAL: 'Vincule primeiro a pasta do 1º proponente.',
  PASTA2_SO_PF: 'O 2º proponente vale só para pessoa física nas duas pastas.',
  PASTA2_OUTRA_IMOBILIARIA: 'As duas pastas precisam ser da mesma imobiliária.',
  propostas_pasta2_diferente: 'Escolha para o 2º proponente uma pasta diferente da do 1º.',
  FINANCIAMENTO_DIRETO_SO_ADMIN: 'Financiamento direto (mais de uma parcela de financiamento) só pode ser montado pelo administrador.',
};
/** Mensagem para o usuário; quando o banco manda uma explicação (hint), ela vem junto. */
export const traduzirErro = (msg: string, hint?: string | null) => {
  const base = ERROS[Object.keys(ERROS).find((k) => msg.includes(k)) ?? ''] ?? msg;
  return hint ? `${base} ${hint}` : base;
};

/** Nome do cliente de cada pasta (razão social na PJ), para mostrar o 2º proponente nas listas. */
export async function nomesDasPastas(ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))] as string[];
  if (!unicos.length) return {};
  const { data } = await supabase.from('pastas').select('id, comprador_nome, tipo_pessoa, empresa_razao_social').in('id', unicos);
  return Object.fromEntries(((data ?? []) as { id: string; comprador_nome: string; tipo_pessoa: string | null; empresa_razao_social: string | null }[])
    .map((p) => [p.id, p.tipo_pessoa === 'pj' && p.empresa_razao_social ? p.empresa_razao_social : p.comprador_nome]));
}
