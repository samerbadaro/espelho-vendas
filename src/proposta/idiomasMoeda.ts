// Textos do quadro de moeda estrangeira em cada idioma (só a tabela que se mostra ao cliente).
export type Idioma = 'pt-BR' | 'en-US' | 'en-GB' | 'es-ES' | 'fr-FR' | 'de-DE' | 'it-IT' | 'pt-PT' | 'ja-JP' | 'zh-CN';

export interface Textos {
  serie: string; parc: string; vencimentos: string; parcela: string; total: string; totalReais: string;
  totalProposta: string; pv: string; precoTabela: string; a: string; nota: (moeda: string) => string;
  per: Record<string, string>; finDireto: string;
}

export const IDIOMAS: { v: Idioma; r: string }[] = [
  { v: 'pt-BR', r: 'Português (Brasil)' }, { v: 'en-US', r: 'English (US)' }, { v: 'en-GB', r: 'English (UK)' },
  { v: 'es-ES', r: 'Español' }, { v: 'fr-FR', r: 'Français' }, { v: 'de-DE', r: 'Deutsch' }, { v: 'it-IT', r: 'Italiano' },
  { v: 'pt-PT', r: 'Português (Portugal)' }, { v: 'ja-JP', r: '日本語' }, { v: 'zh-CN', r: '中文' },
];

/** Idioma sugerido para cada moeda (dá para trocar na tela). Euro e franco suíço: inglês. */
export function idiomaDaMoeda(m: string): Idioma {
  if (['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'PHP', 'INR', 'ZAR', 'MYR', 'ILS'].includes(m)) return m === 'USD' ? 'en-US' : 'en-GB';
  if (m === 'GBP') return 'en-GB';
  if (m === 'MXN') return 'es-ES';
  if (m === 'JPY') return 'ja-JP';
  if (m === 'CNY') return 'zh-CN';
  return 'en-US';
}

const EN = (uk: boolean): Textos => ({
  serie: 'Series', parc: 'Inst.', vencimentos: 'Due dates', parcela: 'Instalment', total: 'Total', totalReais: 'Total (R$)',
  totalProposta: 'Proposal total', pv: 'Present value (PV) of the proposal', precoTabela: 'Unit list price', a: 'to',
  nota: (m) => `Simulation only: the contract and payment slips are always in Brazilian reais (R$). Amounts in ${m} change with the exchange rate.`,
  per: { Sinal: 'Down payment', Mensais: 'Monthly', Bimestrais: 'Bimonthly', Trimestrais: 'Quarterly', Semestrais: 'Semiannual', Anuais: 'Annual', Unica: 'Single', Permuta: 'Swap', Financiamento: uk ? 'Financing (on completion)' : 'Financing (at closing)' },
  finDireto: 'Developer financing',
});

export const TEXTOS: Record<Idioma, Textos> = {
  'pt-BR': {
    serie: 'Série', parc: 'Parc.', vencimentos: 'Vencimentos', parcela: 'Parcela', total: 'Total', totalReais: 'Total (R$)',
    totalProposta: 'Total da proposta', pv: 'Valor presente (PV) da proposta', precoTabela: 'Preço de tabela da unidade', a: 'a',
    nota: (m) => `Simulação: o contrato e os boletos são sempre em reais. Os valores em ${m} mudam com a cotação.`,
    per: { Sinal: 'Sinal', Mensais: 'Mensais', Bimestrais: 'Bimestrais', Trimestrais: 'Trimestrais', Semestrais: 'Semestrais', Anuais: 'Anuais', Unica: 'Única', Permuta: 'Permuta', Financiamento: 'Financiamento' },
    finDireto: 'Financiamento direto',
  },
  'en-US': EN(false),
  'en-GB': EN(true),
  'es-ES': {
    serie: 'Serie', parc: 'Cuotas', vencimentos: 'Vencimientos', parcela: 'Cuota', total: 'Total', totalReais: 'Total (R$)',
    totalProposta: 'Total de la propuesta', pv: 'Valor presente (VP) de la propuesta', precoTabela: 'Precio de lista de la unidad', a: 'a',
    nota: (m) => `Simulación: el contrato y los boletos de pago son siempre en reales (R$). Los valores en ${m} cambian con el tipo de cambio.`,
    per: { Sinal: 'Entrada', Mensais: 'Mensuales', Bimestrais: 'Bimestrales', Trimestrais: 'Trimestrales', Semestrais: 'Semestrales', Anuais: 'Anuales', Unica: 'Única', Permuta: 'Permuta', Financiamento: 'Financiación (a la entrega)' },
    finDireto: 'Financiación directa',
  },
  'fr-FR': {
    serie: 'Série', parc: 'Éch.', vencimentos: 'Échéances', parcela: 'Échéance', total: 'Total', totalReais: 'Total (R$)',
    totalProposta: 'Total de la proposition', pv: 'Valeur actuelle (VA) de la proposition', precoTabela: 'Prix catalogue du lot', a: 'à',
    nota: (m) => `Simulation : le contrat et les avis de paiement sont toujours en réaux (R$). Les montants en ${m} varient selon le taux de change.`,
    per: { Sinal: 'Acompte', Mensais: 'Mensuelles', Bimestrais: 'Bimestrielles', Trimestrais: 'Trimestrielles', Semestrais: 'Semestrielles', Anuais: 'Annuelles', Unica: 'Unique', Permuta: 'Échange', Financiamento: 'Financement (à la livraison)' },
    finDireto: 'Financement direct',
  },
  'de-DE': {
    serie: 'Serie', parc: 'Raten', vencimentos: 'Fälligkeiten', parcela: 'Rate', total: 'Gesamt', totalReais: 'Gesamt (R$)',
    totalProposta: 'Gesamtbetrag des Angebots', pv: 'Barwert des Angebots', precoTabela: 'Listenpreis der Einheit', a: 'bis',
    nota: (m) => `Simulation: Vertrag und Zahlungsbelege sind immer in Brasilianischen Real (R$). Beträge in ${m} ändern sich mit dem Wechselkurs.`,
    per: { Sinal: 'Anzahlung', Mensais: 'Monatlich', Bimestrais: 'Zweimonatlich', Trimestrais: 'Vierteljährlich', Semestrais: 'Halbjährlich', Anuais: 'Jährlich', Unica: 'Einmalig', Permuta: 'Tausch', Financiamento: 'Finanzierung (bei Übergabe)' },
    finDireto: 'Direktfinanzierung',
  },
  'it-IT': {
    serie: 'Serie', parc: 'Rate', vencimentos: 'Scadenze', parcela: 'Rata', total: 'Totale', totalReais: 'Totale (R$)',
    totalProposta: 'Totale della proposta', pv: 'Valore attuale (VA) della proposta', precoTabela: 'Prezzo di listino dell’unità', a: 'a',
    nota: (m) => `Simulazione: il contratto e i bollettini di pagamento sono sempre in real (R$). Gli importi in ${m} cambiano con il tasso di cambio.`,
    per: { Sinal: 'Acconto', Mensais: 'Mensili', Bimestrais: 'Bimestrali', Trimestrais: 'Trimestrali', Semestrais: 'Semestrali', Anuais: 'Annuali', Unica: 'Unica', Permuta: 'Permuta', Financiamento: 'Finanziamento (alla consegna)' },
    finDireto: 'Finanziamento diretto',
  },
  'pt-PT': {
    serie: 'Série', parc: 'Prest.', vencimentos: 'Vencimentos', parcela: 'Prestação', total: 'Total', totalReais: 'Total (R$)',
    totalProposta: 'Total da proposta', pv: 'Valor atual (VA) da proposta', precoTabela: 'Preço de tabela da fração', a: 'a',
    nota: (m) => `Simulação: o contrato e os boletos são sempre em reais (R$). Os valores em ${m} variam com a taxa de câmbio.`,
    per: { Sinal: 'Sinal', Mensais: 'Mensais', Bimestrais: 'Bimestrais', Trimestrais: 'Trimestrais', Semestrais: 'Semestrais', Anuais: 'Anuais', Unica: 'Única', Permuta: 'Permuta', Financiamento: 'Financiamento (na entrega)' },
    finDireto: 'Financiamento direto',
  },
  'ja-JP': {
    serie: '区分', parc: '回数', vencimentos: '支払期日', parcela: '1回あたり', total: '合計', totalReais: '合計 (R$)',
    totalProposta: 'ご提案の合計', pv: 'ご提案の現在価値 (PV)', precoTabela: '住戸の定価', a: '〜',
    nota: (m) => `シミュレーションです。契約書と支払票は常にブラジル・レアル (R$) 建てです。${m}建ての金額は為替レートにより変動します。`,
    per: { Sinal: '手付金', Mensais: '毎月', Bimestrais: '2か月ごと', Trimestrais: '四半期ごと', Semestrais: '半年ごと', Anuais: '毎年', Unica: '一括', Permuta: '交換', Financiamento: '融資（引渡し時）' },
    finDireto: 'デベロッパー融資',
  },
  'zh-CN': {
    serie: '类别', parc: '期数', vencimentos: '到期日', parcela: '每期金额', total: '合计', totalReais: '合计 (R$)',
    totalProposta: '方案总额', pv: '方案现值 (PV)', precoTabela: '房源标价', a: '至',
    nota: (m) => `仅为模拟：合同和付款单始终以巴西雷亚尔 (R$) 计价。以${m}计的金额随汇率变动。`,
    per: { Sinal: '定金', Mensais: '每月', Bimestrais: '每两个月', Trimestrais: '每季度', Semestrais: '每半年', Anuais: '每年', Unica: '一次性', Permuta: '置换', Financiamento: '贷款（交房时）' },
    finDireto: '开发商分期',
  },
};
