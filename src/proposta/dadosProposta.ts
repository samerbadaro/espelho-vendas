// Carrega do banco os parâmetros comerciais, a tabela de vendas e as unidades,
// no formato do motor, e grava as propostas.
import { supabase } from '../dados';
import type { EscolhaLote, Plano } from './lote';
import { hojeISO, resolverCaptacao, type ConfigEmpreendimento, type Periodicidade, type Serie, type SerieCaptacao, type SerieTabela, type Unidade, type Resultado } from './motor';

export interface Comercial {
  mes_tabela: string; mes_entrega: string; taxa_vp: number; comissao_pct: number; parte_sinal: number;
  limite_captacao: number; dias_vencimento: number[]; vendedora: string | null; vendedora_cnpj: string | null;
  cidade_carta: string | null; forma_sinal: string; forma_parcelas: string; validade_dias: number;
  texto_abertura: string; texto_condicoes: string;
  vaga?: string; escaninho?: string; coordenacao_comercial?: string | null;
  /** desde a 067: false = corretor e imobiliária só simulam e salvam rascunho */
  corretor_envia_proposta?: boolean;
  coordenacao_pct?: number; coordenacao_parcelas?: number; coordenacao_documento?: string | null;
  /** nenhuma, destaque (sai do sinal) ou a_parte (paga pelo incorporador, fora do sinal) */
  coordenacao_modo?: 'nenhuma' | 'destaque' | 'a_parte'; comissao_meses_max?: number | null;
  alcada_automatica?: boolean; alcada_auto_pv?: number; alcada_vendas_pv?: number;
}

export interface UnidadeComercial extends Unidade { id: string; status: string; versao: number; andar: number | null; tipologia: string | null; quadra?: string | null; lote?: string | null }

export type SituacaoTabela = 'rascunho' | 'agendada' | 'vigente' | 'encerrada';
export interface TabelaResumo {
  id: string; nome: string; mes_referencia: string; vigente_desde: string | null; situacao: SituacaoTabela;
  origem: string; observacao: string | null; unidades: number; vgv: number; criada_por: string | null; criada_em: string;
  ativada_por: string | null; atualizada_em: string; base_id: string | null;
}
export const ROTULO_SITUACAO: Record<SituacaoTabela, string> = { rascunho: 'Rascunho', agendada: 'Agendada', vigente: 'Vigente', encerrada: 'Encerrada' };

export interface Contexto {
  cfg: ConfigEmpreendimento; comercial: Comercial; unidades: UnidadeComercial[]; nome: string; logoUrl: string | null; corDestaque: string;
  tabela: TabelaResumo; vigente: TabelaResumo | null; proxima: TabelaResumo | null; mesVenda: string;
  /** loteamento: planos de pagamento da tabela (sem valor presente) */
  horizontal: boolean; planos: Plano[];
}

export interface CaptacaoBanco { numero: number; nome: string; series: SerieCaptacao[] }

/** Captações de uma tabela, como cadastradas (quantidade fixa ou automática). */
export async function carregarCaptacoes(tabelaId: string): Promise<CaptacaoBanco[]> {
  const [c, s] = await Promise.all([
    supabase.from('captacoes').select('numero, nome').eq('tabela_id', tabelaId).order('numero'),
    supabase.from('captacoes_series').select('captacao, ordem, rotulo, periodicidade, percentual, qtd, base, meses, fim_meses').eq('tabela_id', tabelaId).order('ordem'),
  ]);
  const series = (s.data ?? []) as { captacao: number; rotulo: string; periodicidade: Periodicidade; percentual: number; qtd: number | null; base: 'venda' | 'entrega'; meses: number; fim_meses: number | null }[];
  return ((c.data ?? []) as { numero: number; nome: string }[]).map((x) => ({
    numero: x.numero, nome: x.nome,
    series: series.filter((y) => y.captacao === x.numero).map((y) => ({
      rotulo: y.rotulo, periodicidade: y.periodicidade, percentual: Number(y.percentual), qtd: y.qtd, fimMeses: y.fim_meses,
      inicio: { base: y.base, meses: y.meses },
    })),
  }));
}

/** Mês da venda: o mês da data (hoje, ou a da proposta), nunca antes do mês de referência da tabela. */
export const mesDaVenda = (t: Pick<TabelaResumo, 'mes_referencia'>, data: string) => {
  const a = t.mes_referencia.slice(0, 7), b = data.slice(0, 7);
  return a > b ? a : b;
};

/**
 * Parâmetros, tabela de vendas e unidades, no formato do motor.
 * Sem tabelaId, usa a vigente. A data define o mês da venda (quantidade de parcelas da captação).
 */
export async function carregarContexto(op: { tabelaId?: string | null; data?: string; proxima?: boolean } = {}): Promise<Contexto | { erro: string }> {
  const [c, t, u, cfgMarca] = await Promise.all([
    supabase.from('comercial').select('*').limit(1).maybeSingle(),
    supabase.from('tabelas_preco_resumo').select('*').neq('situacao', 'rascunho').order('vigente_desde', { ascending: false }),
    supabase.from('unidades').select('id, numero, andar, area_privativa, tipologia, status, versao, quadra, lote').order('andar').order('posicao'),
    supabase.from('config').select('nome_empreendimento, logo_url, cor_destaque').limit(1).maybeSingle(),
  ]);
  const erro = c.error || t.error || u.error;
  if (erro) return { erro: erro.message.includes('does not exist') ? 'O banco ainda não tem a tabela de vendas (migração 110).' : erro.message };
  if (!c.data) return { erro: 'Parâmetros comerciais não cadastrados.' };
  const comercial = c.data as Comercial;
  const publicadas = (t.data ?? []) as TabelaResumo[];
  const vigente = publicadas.find((x) => x.situacao === 'vigente') ?? null;
  const proxima = publicadas.find((x) => x.situacao === 'agendada') ?? null;
  let tabela = op.proxima ? proxima : op.tabelaId ? publicadas.find((x) => x.id === op.tabelaId) ?? null : vigente;
  if (!tabela && op.tabelaId) {
    const { data } = await supabase.from('tabelas_preco_resumo').select('*').eq('id', op.tabelaId).maybeSingle();
    tabela = (data as TabelaResumo | null) ?? null;
  }
  if (!tabela) return { erro: 'Nenhuma tabela de vendas vigente. Cadastre e ative uma tabela em "Tabela de vendas".' };

  const [itens, caps, par] = await Promise.all([
    supabase.from('tabelas_preco_itens').select('unidade_id, preco, captacao').eq('tabela_id', tabela.id),
    carregarCaptacoes(tabela.id),
    supabase.from('tabelas_preco').select('parametros').eq('id', tabela.id).maybeSingle(),
  ]);
  const planos = (((par.data as { parametros?: { planos?: Plano[] } } | null)?.parametros?.planos) ?? []) as Plano[];
  if (itens.error) return { erro: itens.error.message };
  const mesVenda = mesDaVenda(tabela, op.data ?? hojeISO());
  const mesEntrega = comercial.mes_entrega.slice(0, 7);
  const tabelas: Record<string, SerieTabela[]> = {};
  const nomesTabelas: Record<string, string> = {};
  for (const cap of caps) { tabelas[String(cap.numero)] = resolverCaptacao(cap.series, mesVenda, mesEntrega); nomesTabelas[String(cap.numero)] = cap.nome; }

  const porUnidade = new Map(((itens.data ?? []) as { unidade_id: string; preco: number; captacao: number }[]).map((x) => [x.unidade_id, x]));
  const unidades: UnidadeComercial[] = ((u.data ?? []) as {
    id: string; numero: string; andar: number | null; area_privativa: number | null; tipologia: string | null; status: string; versao: number;
    quadra: string | null; lote: string | null;
  }[])
    .filter((x) => porUnidade.has(x.id) && tabelas[String(porUnidade.get(x.id)!.captacao)])
    .map((x) => {
      const it = porUnidade.get(x.id)!;
      return {
        id: x.id, numero: x.numero, area: Number(x.area_privativa ?? 0), tipo: x.tipologia ?? '', peso: 1, tabela: String(it.captacao),
        preco: Number(it.preco), status: x.status, versao: x.versao, andar: x.andar, tipologia: x.tipologia, quadra: x.quadra, lote: x.lote,
      };
    });
  if (!unidades.length) return { erro: `A tabela "${tabela.nome}" não tem unidades com preço.` };

  const marca = cfgMarca.data as { nome_empreendimento: string; logo_url: string | null; cor_destaque: string | null } | null;
  const nome = marca?.nome_empreendimento || 'Empreendimento';
  const cfg: ConfigEmpreendimento = {
    nome,
    mesTabela: mesVenda,
    mesEntrega,
    taxaVP: Number(comercial.taxa_vp),
    precoM2PorTipo: {},
    tabelas,
    nomesTabelas,
    unidades,
    comissao: {
      percentual: Number(comercial.comissao_pct), parteDoSinal: Number(comercial.parte_sinal),
      coordenacao: (comercial.coordenacao_modo ?? 'destaque') === 'destaque' ? Number(comercial.coordenacao_pct ?? 0) : 0,
      coordenacaoParcelas: Number(comercial.coordenacao_parcelas ?? 2),
      mesesMax: comercial.comissao_meses_max ?? null,
    },
    limiteVariacaoCaptacao: Number(comercial.limite_captacao),
  };
  return { cfg, comercial, unidades, nome, logoUrl: marca?.logo_url ?? null, corDestaque: marca?.cor_destaque ?? '#94874A', tabela, vigente, proxima, mesVenda, horizontal: unidades.some((x) => !!x.quadra), planos };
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
  series: Omit<Serie, 'id'>[]; resumo: Resumo; tabela_id?: string | null; observacoes: string | null; nome?: string | null; comissao_pct: number | null; parte_sinal: number | null;
  coordenacao_pct?: number | null; coordenacao_parcelas?: number | null; plano?: EscolhaLote | null;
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
    // loteamento: sem valor presente
    pv_pct: r.tabela.vpl ? Math.round((r.proposta.vpl / r.tabela.vpl) * 10000) / 100 : (null as unknown as number), diferenca_vpl: c2(r.diferencaVPL),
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
  UNIDADE_NAO_SIMULAVEL: 'Só unidades disponíveis ou reservadas entram em proposta. Escolha outra unidade.',
  UNIDADE_SEM_PRECO: 'A unidade não tem preço de tabela configurado (tipo, peso e tabela).',
  FILA_DESLIGADA: 'A escolha de unidades pela fila está desligada.',
  PASTA_AINDA_NAO_LIBERADA: 'Esta pasta ainda não foi liberada na fila.',
  PASTA_FORA_DA_FILA: 'Esta pasta não está na fila de escolha.',
  LIMITE_DE_UNIDADES_DA_PASTA: 'Esta pasta já atingiu o limite de unidades reservadas.',
  INICIO_OBRIGATORIO: 'Informe a data e a hora de início da fila.',
  TABELA_ENCERRADA: 'A tabela desta proposta não está mais vigente. Clique em "Atualizar para a tabela vigente" e revise os valores.',
  TABELA_NAO_VIGENTE: 'A proposta só pode ir para a tabela vigente.',
  TABELA_JA_VIGENTE: 'Tabela vigente ou encerrada não muda. Crie uma nova tabela a partir dela.',
  TABELA_INCOMPLETA: 'Há unidades sem preço nesta tabela.',
  TABELA_SEM_CAPTACAO: 'Cadastre ao menos uma captação.',
  CAPTACAO_NAO_SOMA_100: 'Cada captação precisa somar 100%.',
  CAPTACAO_EM_USO: 'Há unidades ligadas à captação removida. Troque a captação delas antes.',
  CAPTACAO_INEXISTENTE: 'Captação não cadastrada nesta tabela.',
  CAPTACOES_1_A_3: 'São de 1 a 3 captações por tabela.',
  JA_EXISTE_TABELA_AGENDADA: 'Já existe outra tabela agendada. Cancele o agendamento dela antes.',
  TABELA_AGENDADA: 'Cancele o agendamento antes de excluir.',
  TABELA_COM_PROPOSTAS: 'Esta tabela já tem propostas e não pode ser excluída.',
  REAJUSTE_INVALIDO: 'Percentual de reajuste inválido.',
  PRECO_INVALIDO: 'Preço inválido.',
  ARQUIVO_VAZIO: 'O arquivo não tem linhas.',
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
