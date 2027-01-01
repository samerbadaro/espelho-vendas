// Gera o Quadro Resumo e as Normas Contratuais em PDF a partir dos modelos (marcação simples)
// e dos dados conferidos: partes (leitura com IA), unidade (quadro de áreas), proposta aprovada
// (fluxo de pagamento) e cadastro do empreendimento.
import type { jsPDF as JsPDF } from 'jspdf';
import type { RowInput, UserOptions } from 'jspdf-autotable';
import { formatarCNPJ, formatarCPF, soDigitos } from '../util';
import { dataDaParcela, fmtData, fmtNum, fmtReal, MAX_SINAL_FIXO, type Periodicidade } from '../proposta/motor';
import { extensoReais, qtdExtenso } from './extenso';
import type { Areas } from './campos';
import type { Pessoa } from './leitura';

export interface Endereco { logradouro?: string; numero?: string; complemento?: string; bairro?: string; cidade?: string; uf?: string; cep?: string }
export interface Empresa { razao_social?: string; cnpj?: string; atividade?: string; registro_junta?: string; data_abertura?: string; telefone?: string; email?: string; endereco?: Endereco }
export interface Comissao { nome: string; documento: string; valor: number; forma: string }
export interface SerieContrato { periodicidade: Periodicidade; qtd: number; valor: number; vencimento: string; /** parcelas do sinal sem destaque de comissão (posição na série) */ sem_comissao?: number[] }
export interface ContextoContrato {
  campos: Record<string, string>;
  tipoPessoa: 'pf' | 'pj';
  empresa?: Empresa | null;
  comprador: Pessoa;
  conjuge?: Pessoa | null;
  /** 2º representante legal (só PJ) */
  representante2?: Pessoa | null;
  /** 2º proponente pessoa física (outra pasta), com o cônjuge quando houver; cada comprador fica com 50% */
  segundo?: { comprador: Pessoa; conjuge?: Pessoa | null } | null;
  unidade: string;
  areas: Areas | null;
  series: SerieContrato[];
  comissao: Comissao[];
  data: string;        // AAAA-MM-DD
  referencia: string;  // aparece no rodapé
  /** parte de cada parcela do sinal que paga a comissão (ex.: 0,7); o contrato mostra o sinal líquido */
  parteSinal?: number;
  /** dados do instrumento de intermediação (contratadas e parcelas da comissão, da proposta aprovada) */
  intermediacao?: DadosIntermediacao | null;
  /** venda direta (081): sem imobiliária, coordenação nem comissão; os valores da comissão saem com traço */
  semIntermediacao?: boolean;
}
export interface DadosIntermediacao {
  imobiliaria: { nome: string; cnpj: string; creci: string };
  gestor: { nome: string; email: string };
  /** parcelas do sinal que pagam a comissão, com a parte de cada contratada */
  linhas: { data: string; imobiliaria: number; coordenacao: number }[];
  totalNegociacao: number;
}
export type TipoDocumento = 'intermediacao' | 'quadro_resumo' | 'normas';
export const NOME_DOCUMENTO: Record<TipoDocumento, string> = { intermediacao: 'Intermediação Imobiliária', quadro_resumo: 'Quadro Resumo', normas: 'Normas Contratuais' };
/** Documentos que aceitam modelo próprio em Word (a intermediação sai sempre do texto do sistema). */
export const DOCUMENTOS_COM_MODELO: TipoDocumento[] = ['quadro_resumo', 'normas'];

/** Valores que o texto da intermediação usa como {{campo}}. */
export function camposIntermediacao(d: DadosIntermediacao | null | undefined, unidade: string): Record<string, string> {
  const base: Record<string, string> = { 'unidade.numero': unidade };
  if (!d) return base;
  const imob = d.linhas.reduce((t, l) => t + l.imobiliaria, 0), coord = d.linhas.reduce((t, l) => t + l.coordenacao, 0);
  const total = Math.round((imob + coord) * 100) / 100;
  const pct = d.totalNegociacao > 0 ? (total / d.totalNegociacao) * 100 : 0;
  const v = (x: number) => (x > 0 ? valorExt(x) : '');
  return {
    ...base,
    'negociacao.total': v(d.totalNegociacao), 'negociacao.preco_imovel': v(Math.round((d.totalNegociacao - total) * 100) / 100),
    'intermediacao.total': v(total), 'intermediacao.pct': total > 0 ? `${fmtNum(pct, 2)}%` : '',
    'intermediacao.imobiliaria': d.imobiliaria.nome, 'intermediacao.imobiliaria_cnpj': d.imobiliaria.cnpj ? formatarCNPJ(d.imobiliaria.cnpj) : '',
    'intermediacao.imobiliaria_creci': d.imobiliaria.creci, 'intermediacao.gestor_nome': d.gestor.nome, 'intermediacao.gestor_email': d.gestor.email,
  };
}

// ---------- formatação ----------
export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const up = (s?: string | null) => (s ?? '').toLocaleUpperCase('pt-BR');
export const data = (s?: string | null) => (!s ? '' : /^\d{4}-\d{2}-\d{2}/.test(s) ? fmtData(s.slice(0, 10)) : s);
export const real = (v: number) => fmtReal(v).replace(/ /g, ' ');
export const valorExt = (v: number) => `${real(v)} (${extensoReais(v)})`;
const cep = (s?: string) => { const d = soDigitos(s ?? ''); return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : (s ?? ''); };
export function enderecoTexto(e?: Endereco | null) {
  if (!e) return '';
  const p = [e.logradouro, e.numero ? `nº ${e.numero}` : '', e.complemento, e.bairro].filter(Boolean).join(', ');
  const cid = [e.cidade, e.uf].filter(Boolean).join(' – ');
  return [p, cid, e.cep ? `CEP ${cep(e.cep)}` : ''].filter(Boolean).join(', ');
}
const ROMANOS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
const ROTULO_PER: Record<string, string> = { Unica: 'ÚNICA', Financiamento: 'FINANCIAMENTO' };

// ---------- motor de layout ----------
const A4 = { w: 210, h: 297 }, M = 20, LARG = A4.w - 2 * M, TOPO = 20, BASE = A4.h - 18;
type AutoTable = (doc: JsPDF, o: UserOptions) => void;

export interface OpPara { negrito?: boolean; centro?: boolean; recuo?: number; tam?: number; italico?: boolean; antes?: number; depois?: number; secao?: boolean }
export type Item =
  | { k: 'p'; texto: string; o: OpPara }
  | { k: 'tabela'; o: UserOptions }
  | { k: 'assin'; nomes: string[][]; colunas: number }
  | { k: 'espaco'; mm: number }
  | { k: 'assinLoop'; lista: string };   // só nos modelos com marcadores: uma assinatura por item da lista

/** Monta o conteúdo do documento (independente do formato de saída). */
class Escritor {
  itens: Item[] = [];
  faltando = new Set<string>();
  constructor(public ctx: ContextoContrato) {}
  campo(t: string) {
    return t.replace(/\{\{([\w.]+)\}\}/g, (_, k: string) => {
      // data base da correção: dia 01 do mês da data do contrato (Quadro Resumo 4.3.4)
      if (k === 'contrato.data_base') { const [a, m] = (this.ctx.data || '').split('-'); return a && m ? `01/${m}/${a}` : `[${k}]`; }
      const v = this.ctx.campos[k];
      if (v == null || v === '') { this.faltando.add(k); return '________________'; }
      return v;
    });
  }
  para(texto: string, o: OpPara = {}) { this.itens.push({ k: 'p', texto: this.campo(texto), o }); }
  espaco(mm: number) { this.itens.push({ k: 'espaco', mm }); }
  autoTabela(o: UserOptions) { this.itens.push({ k: 'tabela', o }); }
  assinaturas(nomes: string[][], colunas = 2) { this.itens.push({ k: 'assin', nomes, colunas }); }
  tabelaDados(linhas: [string, string, string?, string?][]) {
    const body: RowInput[] = linhas.map(([a, b, c, d]) => c === undefined
      ? [{ content: a, styles: { fontStyle: 'bold', fillColor: [242, 242, 242] } }, { content: b, colSpan: 3 }]
      : [{ content: a, styles: { fontStyle: 'bold', fillColor: [242, 242, 242] } }, b, { content: c, styles: { fontStyle: 'bold', fillColor: [242, 242, 242] } }, d ?? '']);
    this.autoTabela({ body, columnStyles: { 0: { cellWidth: 40 }, 2: { cellWidth: 36 } } });
  }
}

/** Onde fica cada linha de assinatura no PDF (mm, origem no canto superior esquerdo, página A4). */
export interface PosicaoAssinatura { pagina: number; x: number; y: number; largura: number; nomes: string[] }

/** Desenha o conteúdo em PDF (jsPDF). */
class EscritorPdf {
  y = TOPO;
  posicoes: PosicaoAssinatura[] = [];
  constructor(public doc: JsPDF, public tabela: AutoTable) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(20);
  }
  garantir(h: number) { if (this.y + h > BASE) { this.doc.addPage(); this.y = TOPO; } }
  /** Parágrafo justificado com quebra de página. */
  para(texto: string, o: OpPara = {}) {
    const { doc } = this;
    const tam = o.tam ?? 9.5, lh = tam * 0.46, recuo = o.recuo ?? 0, larg = LARG - recuo, x = M + recuo;
    doc.setFont('helvetica', o.negrito ? (o.italico ? 'bolditalic' : 'bold') : o.italico ? 'italic' : 'normal');
    doc.setFontSize(tam);
    this.y += o.antes ?? 0;
    for (const bloco of texto.split('\n')) {
      const linhas: string[] = doc.splitTextToSize(bloco, larg);
      linhas.forEach((l, i) => {
        this.garantir(lh);
        if (o.centro) doc.text(l, A4.w / 2, this.y, { align: 'center' });
        else if (i < linhas.length - 1) this.justificar(l, x, larg);
        else doc.text(l, x, this.y);
        this.y += lh;
      });
    }
    this.y += o.depois ?? 2.2;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
  }
  private justificar(linha: string, x: number, larg: number) {
    const { doc } = this;
    const palavras = linha.trim().split(/\s+/);
    if (palavras.length < 2) { doc.text(linha, x, this.y); return; }
    const total = palavras.reduce((s, p) => s + doc.getTextWidth(p), 0);
    const esp = (larg - total) / (palavras.length - 1);
    if (esp > 4) { doc.text(linha, x, this.y); return; }
    let cx = x;
    for (const p of palavras) { doc.text(p, cx, this.y); cx += doc.getTextWidth(p) + esp; }
  }
  autoTabela(o: UserOptions) {
    this.garantir(12);
    this.tabela(this.doc, {
      startY: this.y, margin: { left: M, right: M, top: TOPO, bottom: A4.h - BASE }, theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8.3, cellPadding: 1.3, lineColor: [160, 160, 160], lineWidth: 0.1, textColor: 20, overflow: 'linebreak' },
      headStyles: { fillColor: [230, 230, 230], textColor: 20, fontStyle: 'bold', halign: 'center' },
      ...o,
    });
    this.y = (this.doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 3.5;
  }
  assinaturas(nomes: string[][], colunas = 2) {
    const { doc } = this;
    const w = (LARG - (colunas - 1) * 10) / colunas;
    for (let i = 0; i < nomes.length; i += colunas) {
      const grupo = nomes.slice(i, i + colunas);
      const h = 14 + Math.max(...grupo.map((g) => g.length)) * 4;
      this.garantir(h);
      grupo.forEach((linhas, k) => {
        const x = M + k * (w + 10);
        doc.setDrawColor(60); doc.setLineWidth(0.2);
        doc.line(x, this.y + 10, x + w, this.y + 10);
        this.posicoes.push({ pagina: doc.getNumberOfPages(), x: Math.round(x * 10) / 10, y: Math.round((this.y + 10) * 10) / 10, largura: Math.round(w * 10) / 10, nomes: linhas.filter(Boolean) });
        linhas.forEach((t, j) => {
          doc.setFont('helvetica', j === 0 ? 'bold' : 'normal'); doc.setFontSize(8.3);
          doc.text(doc.splitTextToSize(t, w)[0], x + w / 2, this.y + 14 + j * 4, { align: 'center' });
        });
      });
      this.y += h + 5;
    }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
  }
}

// ---------- blocos ----------
/** Nome na linha de assinatura da vendedora: o campo próprio ou, vazio, a razão social da SPE. */
export function nomeVendedora(campos: Record<string, string>): string {
  return (campos['vendedora.assinante'] || '').trim() || (campos['vendedora.razao_social'] || '').trim();
}
export function nomesCompradores(c: ContextoContrato): string[][] {
  if (c.tipoPessoa === 'pj') return [c.comprador, ...(c.representante2?.nome ? [c.representante2] : [])].map((r) => [up(c.empresa?.razao_social), up(r?.nome)]);
  const s = c.segundo;
  return [[up(c.comprador.nome), 'COMPRADOR(A)'], ...(c.conjuge?.nome ? [[up(c.conjuge.nome), 'COMPRADOR(A)']] : []),
    ...(s ? [[up(s.comprador.nome), 'COMPRADOR(A)'], ...(s.conjuge?.nome ? [[up(s.conjuge.nome), 'COMPRADOR(A)']] : [])] : [])];
}

function tabelaPessoa(e: Escritor, p: Pessoa) {
  const rg = [p.rg_orgao, p.rg_uf].filter(Boolean).join('/');
  e.tabelaDados([
    ['Nome:', up(p.nome)],
    ['Nacionalidade:', up(p.nacionalidade), 'Naturalidade:', up(p.naturalidade)],
    ['Profissão:', up(p.profissao), 'Estado civil:', up(p.estado_civil)],
    ['Regime de bens:', up(p.regime_bens) || '-', 'Data de nascimento:', data(p.nascimento)],
    ['CPF nº:', formatarCPF(p.cpf), 'Cédula de identidade nº:', `${up(p.rg)}${rg ? ` ${up(rg)}` : ''}`],
    ['Telefone(s):', p.telefone ?? '', 'E-mail:', (p.email ?? '').toLowerCase()],
    ['Domicílio e residência:', up(enderecoTexto(p.endereco as Endereco))],
  ]);
}

function blocoPartes(e: Escritor) {
  const c = e.ctx;
  if (c.tipoPessoa === 'pj') {
    const m = c.empresa ?? {};
    e.tabelaDados([
      ['Razão social:', up(m.razao_social)],
      ['CNPJ:', formatarCNPJ(m.cnpj), 'Data de abertura:', data(m.data_abertura)],
      ['Atividade econômica:', up(m.atividade)],
      ['Registro na junta comercial:', up(m.registro_junta)],
      ['Telefone(s):', m.telefone ?? '', 'E-mail:', (m.email ?? '').toLowerCase()],
      ['Endereço:', up(enderecoTexto(m.endereco))],
    ]);
    e.para('QUALIFICAÇÃO DO(S) REPRESENTANTE(S) LEGAL(IS):', { negrito: true });
    tabelaPessoa(e, c.comprador);
    if (c.representante2?.nome) tabelaPessoa(e, c.representante2);
    return;
  }
  const s = c.segundo;
  if (s) e.para('1º COMPRADOR(A), adquirente de 50% (cinquenta por cento) da unidade:', { negrito: true });
  tabelaPessoa(e, c.comprador);
  if (c.conjuge?.nome) {
    e.para('Qualificação do cônjuge, que aqui também comparece como adquirente:', { negrito: true });
    tabelaPessoa(e, c.conjuge);
  }
  if (s) {
    e.para('2º COMPRADOR(A), adquirente de 50% (cinquenta por cento) da unidade:', { negrito: true });
    tabelaPessoa(e, s.comprador);
    if (s.conjuge?.nome) {
      e.para('Qualificação do cônjuge do 2º COMPRADOR(A), que aqui também comparece como adquirente:', { negrito: true });
      tabelaPessoa(e, s.conjuge);
    }
  }
}

function blocoUnidade(e: Escritor) {
  const a = e.ctx.areas ?? {};
  const m2 = (k: keyof Areas) => (a[k] == null || a[k] === '' ? '-' : fmtNum(Number(a[k]), 4));
  const fr = a.fracao_ideal == null || a.fracao_ideal === '' ? '-' : `${fmtNum(Number(a.fracao_ideal) * 100, 5)}%`;
  e.tabelaDados([
    ['Empreendimento:', e.campo('{{empreendimento.nome}}')],
    ['Localização:', e.campo('{{empreendimento.endereco}}')],
    ['Torre:', up(String(a.torre ?? '') || e.campo('{{empreendimento.torre}}')), 'Unidade:', e.ctx.unidade],
    ['Pavimento:', up(String(a.pavimento ?? '-'))],
    ['Número das vagas/localização:', up(String(a.vagas ?? '-'))],
    ['Área total privativa:', m2('area_privativa_total'), 'Vagas (área acessória):', m2('area_acessoria')],
    ['Área privativa principal:', m2('area_privativa'), 'Área comum:', m2('area_comum')],
    ['Área total real:', m2('area_total'), 'Fração ideal:', fr],
    ['Escaninho:', up(String(a.escaninho ?? '-')) + (a.escaninho_local ? ` (${up(String(a.escaninho_local))})` : ''), 'Área total do escaninho:', a.escaninho_area ? fmtNum(Number(a.escaninho_area), 2) : '-'],
  ]);
}

export const TEXTO_HABITE_1 = 'A parcela “de Habite-se” poderá ser paga com recursos próprios ou, a critério do(s) COMPRADOR(ES), por meio de financiamento bancário junto a instituição financeira idônea, sendo que o(s) COMPRADOR(ES) declara(m) estar ciente(s) de que a responsabilidade pela obtenção de eventual financiamento bancário competirá única e exclusivamente a ele(s), COMPRADOR(ES), sem qualquer responsabilidade ou participação da VENDEDORA, especialmente no que se refere à obtenção dos documentos que venham a ser exigidos pela instituição financeira. O não pagamento desta parcela “de Habite-se” na data prevista de seu vencimento, independentemente do motivo, colocará o(s) COMPRADOR(ES) em automática mora, sujeitando-o às penalidades previstas nas normas contratuais.';
export const TEXTO_HABITE_2 = 'O(s) COMPRADOR(ES) declara(m) ter conhecimento que a utilização de recursos do FGTS para pagamento de parte do preço somente será aceita para quitação do saldo devedor e apenas para as parcelas cujo vencimento seja posterior à emissão do habite-se do empreendimento e averbação deste junto ao Cartório de Registro de Imóveis competente, sendo rigorosamente certo que o pagamento só será considerado efetivamente realizado e o valor quitado na data em que a quantia correspondente for liberada para uso imediato pela VENDEDORA. A responsabilidade pela apresentação de todos e quaisquer documentos necessários e exigidos pela instituição financeira para liberação e saque de recursos do FGTS competirá única e exclusivamente ao(s) COMPRADOR(ES), não tendo a VENDEDORA nenhuma responsabilidade nesse sentido.';
export const TEXTO_QUITACAO_SINAL = 'A quitação da parcela de arras/sinal se dará automaticamente com a compensação financeira e efetiva liberação do crédito bancário em favor da VENDEDORA. Em caso de não quitação no vencimento do valor acordado à título de arras/sinal, estará convalidado o inadimplemento contratual do(s) COMPRADOR(ES), ficando automaticamente rescindido o presente contrato e também rescindida a proposta de compra e venda, podendo a VENDEDORA, a partir de então, dar à unidade autônoma a destinação que melhor lhe aprouver.';
export const TEXTO_BOLETOS = 'Todas as parcelas deverão ser pagas através de boleto bancário ou outra forma definida exclusivamente pela VENDEDORA, que será enviado ao(s) COMPRADOR(ES), ao endereço de e-mail indicado no item “1.2” supra, sendo de responsabilidade do(s) COMPRADOR(ES) a comunicação à VENDEDORA de qualquer alteração do endereço de e-mail.';

/** Números, textos e numeração do item 4 (preço e pagamento), a partir das séries da proposta.
 *  Cada série (mesmo várias mensais) vira um item próprio; tipos ausentes não geram item. */
/** Abre o sinal em parcelas e passa da 5ª em diante para parcelas únicas reajustáveis. */
export function limitarSinal(series: SerieContrato[]): SerieContrato[] {
  const sinal = series.filter((x) => x.periodicidade === 'Sinal')
    .flatMap((x) => Array.from({ length: x.qtd }, (_, k) => ({ ...x, qtd: 1, vencimento: dataDaParcela(x, k) })))
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  if (sinal.length <= MAX_SINAL_FIXO) return series;
  const extras: SerieContrato[] = sinal.slice(MAX_SINAL_FIXO).map((x) => ({ ...x, periodicidade: 'Unica' as Periodicidade }));
  const resto = series.filter((x) => x.periodicidade !== 'Sinal');
  return [...sinal.slice(0, MAX_SINAL_FIXO), ...[...extras, ...resto].sort((a, b) => a.vencimento.localeCompare(b.vencimento))];
}

export function calcularPagamento(series: SerieContrato[]) {
  const s = limitarSinal(series.filter((x) => x.qtd > 0 && x.valor > 0));
  const total = s.reduce((t, x) => t + x.qtd * x.valor, 0);
  const pct = (v: number) => `${fmtNum((v * 100) / (total || 1), 2)}%`;
  const tabela = s.map((x, i) => ({
    serie: ROMANOS[i] ?? String(i + 1), periodicidade: ROTULO_PER[x.periodicidade] ?? up(x.periodicidade), qtd: String(x.qtd),
    valor: real(x.valor), total: real(x.qtd * x.valor), pct: pct(x.qtd * x.valor), vencimento: fmtData(x.vencimento),
    correcao: x.periodicidade === 'Sinal' ? 'Fixa' : 'Reajustável',
  }));
  const sinal = s.filter((x) => x.periodicidade === 'Sinal');
  const totSinal = sinal.reduce((t, x) => t + x.qtd * x.valor, 0);
  const parcelasSinal: { item: string; valor: string; valor_extenso: string; valor_completo: string; vencimento: string }[] = [];
  for (const x of sinal) for (let k = 0; k < x.qtd; k++)
    parcelasSinal.push({ item: `4.2.${parcelasSinal.length + 1}`, valor: real(x.valor), valor_extenso: extensoReais(x.valor), valor_completo: valorExt(x.valor), vencimento: fmtData(dataDaParcela(x, k)) });
  const PLURAL: Record<string, [string, string]> = { Bimestrais: ['bimestrais', 'bimestres'], Trimestrais: ['trimestrais', 'trimestres'], Semestrais: ['semestrais', 'semestres'], Anuais: ['anuais', 'anos'] };
  let item = 3;
  const demais = s.filter((v) => !['Sinal', 'Financiamento'].includes(v.periodicidade)).map((x) => {
    const v = `R$ ${fmtNum(x.valor, 2)} (${extensoReais(x.valor)})`;
    const venc = fmtData(x.vencimento);
    let t: string;
    if (x.periodicidade === 'Mensais') t = `PARCELAS MENSAIS: ${qtdExtenso(x.qtd)} parcelas, mensais e sucessivas, cada qual no valor originário de ${v}, reajustáveis na forma deste contrato, vencendo a primeira em ${venc} e as demais no mesmo dia dos meses subsequentes até final quitação.`;
    else if (PLURAL[x.periodicidade]) t = `PARCELAS INTERMEDIÁRIAS: ${qtdExtenso(x.qtd)} parcelas ${PLURAL[x.periodicidade][0]}, cada qual no valor originário de ${v}, reajustáveis na forma deste contrato, com pagamentos concomitantes ao pagamento das demais parcelas, vencendo a primeira em ${venc} e as demais no mesmo dia dos ${PLURAL[x.periodicidade][1]} subsequentes até final quitação.`;
    else if (x.periodicidade === 'Permuta') t = `PARCELA EM PERMUTA: ${qtdExtenso(x.qtd)} parcela(s) no valor de ${v}, a ser(em) quitada(s) por meio de permuta, com vencimento em ${venc}, conforme instrumento próprio.`;
    else t = `PARCELA ÚNICA: ${qtdExtenso(x.qtd)} parcela única, no valor originário de ${v}, com pagamento concomitante ao pagamento das demais parcelas, reajustável na forma deste contrato, com vencimento em ${venc}.`;
    return { item: `4.${item++}`, texto: t, periodicidade: x.periodicidade };
  });
  // habite-se: todas as séries de financiamento num único item (várias datas, se houver)
  const fins = s.filter((x) => x.periodicidade === 'Financiamento');
  // financiamento direto (várias parcelas mensais depois da entrega, pagas à VENDEDORA): uma frase por série
  const diretos = fins.filter((x) => x.qtd > 1);
  const partes = fins.filter((x) => x.qtd <= 1).flatMap((x) => Array.from({ length: x.qtd }, (_, k) => `01 (uma) parcela “de Habite-se”, no valor originário de ${valorExt(x.valor)}, reajustável na forma deste contrato, a ser paga pelo(s) COMPRADOR(ES) em ${fmtData(dataDaParcela(x, k))}`));
  const textoDireto = diretos.map((x) => `${qtdExtenso(x.qtd)} parcelas mensais e sucessivas de financiamento direto junto à VENDEDORA, no valor originário de ${valorExt(x.valor)} cada, reajustáveis e acrescidas dos encargos na forma deste contrato, vencendo-se a primeira em ${fmtData(x.vencimento)} e a última em ${fmtData(dataDaParcela(x, x.qtd - 1))}`);
  const habite = {
    item: `4.${item}`,
    texto: [
      partes.length ? `PARCELA${partes.length > 1 ? 'S' : ''} “DE HABITE-SE”: ${partes.join('; e ')}.` : '',
      textoDireto.length ? `PARCELAS DE FINANCIAMENTO DIRETO: ${textoDireto.join('; e ')}.` : '',
    ].filter(Boolean).join(' ') || 'PARCELA “DE HABITE-SE”: Sem efeito.',
    tem: partes.length > 0 || textoDireto.length > 0,
  };
  return {
    total, totalTexto: real(total), totalExtenso: extensoReais(total), totalCompleto: valorExt(total), tabela,
    sinal: { total: real(totSinal), extenso: extensoReais(totSinal), completo: valorExt(totSinal), pct: pct(totSinal), itemQuitacao: `4.2.${parcelasSinal.length + 1}` },
    parcelasSinal, demais, habite, itemBoletos: `4.${item + 1}`,
  };
}

function blocoPagamento(e: Escritor) {
  const g = calcularPagamento(e.ctx.series);
  e.para(`4.1. O preço, certo e ajustado, para aquisição e pagamento da unidade autônoma de apartamento indicada no item “3.1” acima é de ${g.totalCompleto}, que deverá ser integralmente pago ou amortizado pelo(s) COMPRADOR(ES) nas seguintes condições:`);
  e.autoTabela({
    head: [['Série', 'Periodicidade', 'Quant.', 'Valor unitário', 'Valor total', '%', '1º vencimento', 'Correção']],
    body: [
      ...g.tabela.map((x): RowInput => [x.serie, x.periodicidade, x.qtd, x.valor, x.total, x.pct, x.vencimento, x.correcao]),
      [{ content: 'Total', colSpan: 4, styles: { fontStyle: 'bold' } }, { content: g.totalTexto, styles: { fontStyle: 'bold' } }, { content: '100,00%', styles: { fontStyle: 'bold' } }, { content: '', colSpan: 2 }],
    ],
    styles: { fontSize: 8, cellPadding: 1.2, halign: 'center', lineColor: [160, 160, 160], lineWidth: 0.1, textColor: 20 },
    columnStyles: { 0: { cellWidth: 12 }, 1: { cellWidth: 28 }, 2: { cellWidth: 13 }, 3: { cellWidth: 25 }, 4: { cellWidth: 25 }, 5: { cellWidth: 15 }, 6: { cellWidth: 25 }, 7: { cellWidth: 27 } },
  });
  e.para(`4.2. ARRAS/SINAL: Neste ato o(s) COMPRADOR(ES) se obriga(m) a pagar a importância total de ${g.sinal.completo}, a título de arras/sinal, valor este que representa o percentual de ${g.sinal.pct} do valor total do preço previsto no item “4.1” acima, sendo que a primeira parcela será paga pelo(s) COMPRADOR(ES) através de TED/PIX e as demais parcelas deverão ser pagas por meio de boleto bancário, conforme subitens abaixo, tudo conforme disposto nos artigos 418 e 419 do Código Civil, cuja quitação dar-se-á somente após a compensação e efetiva liberação do crédito bancário em favor da VENDEDORA.`);
  for (const p of g.parcelasSinal) e.para(`${p.item}) Parcela no valor unitário de ${p.valor_completo}, com vencimento no dia ${p.vencimento}.`, { recuo: 6 });
  e.para(`${g.sinal.itemQuitacao}) ${TEXTO_QUITACAO_SINAL}`, { recuo: 6 });
  for (const d of g.demais) e.para(`${d.item}. ${d.texto}`);
  e.para(`${g.habite.item}. ${g.habite.texto}`);
  e.para(`${g.habite.item}.1. ${TEXTO_HABITE_1}`, { recuo: 6 });
  e.para(`${g.habite.item}.2. ${TEXTO_HABITE_2}`, { recuo: 6 });
  e.para(`${g.itemBoletos}. ${TEXTO_BOLETOS}`);
}

function blocoComissao(e: Escritor) {
  const linhas = e.ctx.comissao.filter((c) => c.nome || c.valor);
  const total = linhas.reduce((t, c) => t + Number(c.valor || 0), 0);
  const doc = (d: string) => { const s = soDigitos(d); return s.length === 14 ? formatarCNPJ(s) : s.length === 11 ? formatarCPF(s) : d; };
  e.autoTabela({
    head: [['Nome do beneficiário', 'Valor da comissão', 'Forma de pagamento', 'CPF / CNPJ']],
    body: [
      ...(linhas.length ? linhas : [{ nome: '-', valor: 0, forma: '-', documento: '-' }]).map((c): RowInput => [up(c.nome), e.ctx.semIntermediacao ? '-' : real(Number(c.valor || 0)), c.forma || 'TED / PIX', doc(c.documento)]),
      [{ content: 'TOTAL COMISSÃO', styles: { fontStyle: 'bold' } }, { content: e.ctx.semIntermediacao ? '-' : real(total), styles: { fontStyle: 'bold' } }, { content: '', colSpan: 2 }],
    ],
  });
}

function blocoRubrica(e: Escritor) {
  e.para('Assinatura do(s) COMPRADOR(ES):', { negrito: true, antes: 2, secao: true });
  e.assinaturas(nomesCompradores(e.ctx));
}

function blocoLocalData(e: Escritor) {
  const d = e.ctx.data;
  e.para(`${e.campo('{{empreendimento.cidade_uf}}')}, ${Number(d.slice(8, 10))} de ${MESES[Number(d.slice(5, 7)) - 1]} de ${d.slice(0, 4)}.`);
}

function blocoAssinaturasFinais(e: Escritor) {
  e.espaco(4);
  e.para('VENDEDORA', { negrito: true, secao: true });
  e.assinaturas([[up(nomeVendedora(e.ctx.campos) || e.campo('{{vendedora.razao_social}}')), 'VENDEDORA']], 1);
  e.para('COMPRADOR(ES):', { negrito: true, secao: true });
  e.assinaturas(nomesCompradores(e.ctx));
  e.para('TESTEMUNHAS', { negrito: true, secao: true });
  e.assinaturas([
    [`NOME: ${up(e.campo('{{testemunha1.nome}}'))}`, `CPF: ${e.campo('{{testemunha1.cpf}}')}`],
    [`NOME: ${up(e.campo('{{testemunha2.nome}}'))}`, `CPF: ${e.campo('{{testemunha2.cpf}}')}`],
  ]);
}

// ---------- blocos do modelo Duo Haus (minuta final, 23/11/2026) ----------

/** Item 3: unidade, área total e área privativa (no Duo Haus não há vaga vinculada: ver o 3.1 do modelo). */
function blocoUnidadeQuadro(e: Escritor) {
  const a = e.ctx.areas ?? {};
  const m2 = (k: keyof Areas) => (a[k] == null || a[k] === '' || Number(a[k]) === 0 ? '-' : `${fmtNum(Number(a[k]), 2)} m2`);
  e.tabelaDados([
    ['Unidade Autônoma', e.ctx.unidade],
    ['Área Total', m2('area_total')],
    ['Área Privativa', m2('area_privativa')],
    ['Vaga de Garagem', '01 (uma) vaga de uso rotativo – vaga não exclusiva – dependente da ocupação'],
  ]);
}

const PER: Record<string, { adj: string; periodo: string }> = {
  Mensais: { adj: 'mensais', periodo: 'meses' }, Bimestrais: { adj: 'bimestrais', periodo: 'bimestres' },
  Trimestrais: { adj: 'trimestrais', periodo: 'trimestres' }, Semestrais: { adj: 'semestrais', periodo: 'semestres' },
  Anuais: { adj: 'anuais', periodo: 'anos' },
};
const CORRECAO = 'que serão devidamente acrescidas da correção prevista no item 4.3.1 abaixo';

/** Texto de uma série das parcelas intermediárias (alínea "b"), conforme a periodicidade. */
export function textoSerieIntermediaria(x: SerieContrato): string {
  const unit = valorExt(x.valor), tot = valorExt(x.qtd * x.valor), venc = fmtData(x.vencimento);
  if (x.periodicidade === 'Permuta')
    return `${qtdExtenso(x.qtd)} parcela${x.qtd > 1 ? 's' : ''} no valor unitário de ${unit}${x.qtd > 1 ? `, totalizando ${tot}` : ''}, a ser${x.qtd > 1 ? 'em' : ''} quitada${x.qtd > 1 ? 's' : ''} por meio de permuta, com vencimento na data de ${venc}, conforme instrumento próprio.`;
  if (x.qtd === 1 || !PER[x.periodicidade])
    return x.qtd === 1
      ? `01 (uma) prestação única, no valor de ${unit}, com vencimento na data de ${venc}, que será devidamente acrescida da correção prevista no item 4.3.1 abaixo.`
      : `${qtdExtenso(x.qtd)} prestações, no valor unitário de ${unit} cada uma, totalizando ${tot}, com vencimento da primeira na data de ${venc}, ${CORRECAO}.`;
  const p = PER[x.periodicidade];
  return `${qtdExtenso(x.qtd)} prestações ${p.adj} e consecutivas, no valor unitário de ${unit} cada uma, totalizando ${tot}, com vencimento da primeira na data de ${venc} e as demais na mesma data dos ${p.periodo} subsequentes, ${CORRECAO}.`;
}

/** Itens 4 e 4.1: preço; a) sinal (a.1, a.2…); b) intermediárias (b.1, b.2… uma por série); c) habite-se.
 *  A comissão é paga pelo comprador direto aos intermediários (item 9.3) e não integra o preço: o contrato
 *  traz o sinal líquido para a VENDEDORA. Cada parcela de sinal paga a comissão com até "parteSinal" do seu
 *  valor (ex.: 70%), na ordem, até completá-la (menos as marcadas sem comissão); o restante é o que entra no contrato. */
function blocoPagamentoQuadro(e: Escritor) {
  const s = e.ctx.series.filter((x) => x.qtd > 0 && x.valor > 0);
  const parte = e.ctx.parteSinal ?? 0.7;
  let falta = Math.round(e.ctx.comissao.reduce((t, c) => t + Number(c.valor || 0), 0) * 100) / 100;
  const parcSinal = s.filter((x) => x.periodicidade === 'Sinal')
    .flatMap((x) => Array.from({ length: x.qtd }, (_, k) => ({ bruto: x.valor, venc: dataDaParcela(x, k), semComissao: !!x.sem_comissao?.includes(k) })))
    .sort((a, b) => a.venc.localeCompare(b.venc))
    .map((p) => {
      const c = p.semComissao ? 0 : Math.min(falta, Math.round(p.bruto * parte * 100) / 100);
      falta = Math.round((falta - c) * 100) / 100;
      return { valor: Math.round((p.bruto - c) * 100) / 100, venc: p.venc };
    })
    .filter((p) => p.valor > 0);
  // no máximo 4 parcelas fixas de sinal; da 5ª em diante viram parcelas únicas reajustáveis (item b)
  const sinalComoUnica: SerieContrato[] = parcSinal.splice(MAX_SINAL_FIXO).map((p) => ({ periodicidade: 'Unica', qtd: 1, valor: p.valor, vencimento: p.venc }));
  const totalSinal = parcSinal.reduce((t, p) => t + p.valor, 0);
  const soma = (l: SerieContrato[]) => l.reduce((t, x) => t + x.qtd * x.valor, 0);
  const total = totalSinal + soma(sinalComoUnica) + soma(s.filter((x) => x.periodicidade !== 'Sinal'));
  const pct = (v: number) => `${fmtNum((v * 100) / (total || 1), 2)}%`;
  const fins = s.filter((x) => x.periodicidade === 'Financiamento');
  const meio = [...sinalComoUnica, ...s.filter((x) => x.periodicidade !== 'Sinal' && x.periodicidade !== 'Financiamento')]
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento));

  e.para(`O preço ajustado para aquisição da unidade autônoma objeto deste contrato é de ${valorExt(total)} e deverá ser pago pelo COMPRADOR conforme previsto no item 4.1 abaixo.`);
  e.para('4.1 – FORMA DE PAGAMENTO DO PREÇO', { negrito: true, secao: true });

  if (parcSinal.length) {
    e.para(`a) Sinal (${pct(totalSinal)} do valor do contrato): o valor de ${valorExt(totalSinal)}, a ser pago da forma abaixo:`, { recuo: 8 });
    parcSinal.forEach((p, i) => e.para(`a.${i + 1}) parcela no valor de ${valorExt(p.valor)}, com vencimento na data de ${fmtData(p.venc)}${i === parcSinal.length - 1 ? '.' : ';'}`, { recuo: 8 }));
  } else e.para('a) Sinal: sem efeito.', { recuo: 8 });

  if (meio.length) {
    e.para(`b) Parcelas intermediárias (${pct(soma(meio))} do valor do contrato): o valor de ${valorExt(soma(meio))}, a ser pago da forma abaixo:`, { recuo: 8 });
    meio.forEach((x, i) => { const t = textoSerieIntermediaria(x); e.para(`b.${i + 1}) ${i === meio.length - 1 ? t : t.replace(/\.$/, ';')}`, { recuo: 8 }); });
  } else e.para('b) Parcelas intermediárias: sem efeito.', { recuo: 8 });

  // financiamento direto com a VENDEDORA (só o administrador monta): várias parcelas mensais depois da entrega
  const diretos = fins.filter((x) => x.qtd > 1);
  if (diretos.length) {
    e.para(`c) Financiamento direto – saldo do preço (${pct(soma(diretos))} do valor do contrato): o valor de ${valorExt(soma(diretos))}, a ser pago diretamente à VENDEDORA da forma abaixo, acrescido da correção monetária e dos juros previstos no item 4.3 deste Quadro Resumo:`, { recuo: 8 });
    diretos.forEach((x, i) => e.para(`c.${i + 1}) ${qtdExtenso(x.qtd)} parcelas mensais e sucessivas, no valor originário de ${valorExt(x.valor)} cada, vencendo-se a primeira em ${fmtData(x.vencimento)} e as demais no mesmo dia dos meses subsequentes, até ${fmtData(dataDaParcela(x, x.qtd - 1))}${i === diretos.length - 1 ? '.' : ';'}`, { recuo: 8 }));
    return;
  }
  const parcFin = fins.flatMap((x) => Array.from({ length: x.qtd }, (_, k) => ({ valor: x.valor, venc: dataDaParcela(x, k) })));
  const fimHabite = 'ou no prazo de até 30 (trinta) dias após a expedição do habite-se do empreendimento, o que ocorrer por último. O pagamento poderá ser feito com recursos próprios ou por meio de financiamento bancário obtido pelo COMPRADOR, nos termos do item 2.5 das Normas Contratuais.';
  if (parcFin.length === 1)
    e.para(`c) Parcela Habite-se – saldo do preço (${pct(soma(fins))} do valor do contrato): o valor de ${valorExt(soma(fins))}, que deverá ser pago em 01 (uma) parcela única, devidamente acrescida da correção prevista no item 4.3.1 abaixo, com vencimento na data de ${fmtData(parcFin[0].venc)} ${fimHabite}`, { recuo: 8 });
  else if (parcFin.length > 1) {
    e.para(`c) Parcelas Habite-se – saldo do preço (${pct(soma(fins))} do valor do contrato): o valor de ${valorExt(soma(fins))}, que deverá ser pago em ${qtdExtenso(parcFin.length)} parcelas, devidamente acrescidas da correção prevista no item 4.3.1 abaixo, da forma abaixo, ${fimHabite.replace('o que ocorrer', 'para cada parcela, o que ocorrer')}`, { recuo: 8 });
    parcFin.forEach((p, i) => e.para(`c.${i + 1}) parcela no valor de ${valorExt(p.valor)}, com vencimento na data de ${fmtData(p.venc)}${i === parcFin.length - 1 ? '.' : ';'}`, { recuo: 8 }));
  } else e.para('c) Parcela Habite-se – saldo do preço: sem efeito.', { recuo: 8 });
}

/** Item 9.3: comissão paga diretamente pelo comprador (imobiliária e coordenação de vendas). */
function blocoComissaoQuadro(e: Escritor) {
  const total = e.ctx.comissao.filter((c) => c.nome || c.valor).reduce((t, c) => t + Number(c.valor || 0), 0);
  // sem intermediação: a cláusula 9 fica só com esta declaração e o quadro com traços (o 9.1 e o 9.2 do modelo não saem)
  if (e.ctx.semIntermediacao) {
    e.para('9.1 – Não houve intermediação imobiliária no presente negócio, não sendo devida comissão de corretagem.');
    blocoComissao(e);
    return;
  }
  e.para('9.3 – Em atendimento ao art. 35-A, inciso III, da Lei nº 4.591/64:');
  e.para(`(X) a) A comissão devida, no valor de ${valorExt(total)}, foi paga diretamente pelo COMPRADOR à empresa de venda de imóveis e/ou aos consultores imobiliários independentes responsáveis pelos serviços de intermediação do presente negócio, abaixo identificados, não tendo o referido valor integrado o preço de aquisição da unidade autônoma objeto deste contrato:`, { recuo: 8 });
  blocoComissao(e);
}

/** Aceite de cláusula: só as linhas de assinatura do(s) comprador(es). */
function blocoAceiteCompradores(e: Escritor) {
  e.assinaturas(nomesCompradores(e.ctx));
}

// ---------- blocos do instrumento de intermediação ----------

const somaInt = (e: Escritor) => {
  const ls = e.ctx.intermediacao?.linhas ?? [];
  const imob = ls.reduce((t, l) => t + l.imobiliaria, 0), coord = ls.reduce((t, l) => t + l.coordenacao, 0);
  return { ls, imob, coord, total: imob + coord, neg: e.ctx.intermediacao?.totalNegociacao ?? 0 };
};
const pctDe = (v: number, total: number) => (total > 0 ? `${fmtNum((v / total) * 100, 2)}%` : '-');

/** Quadro das contratadas: imobiliária e coordenação, com CNPJ, CRECI, percentual e valor. */
function blocoContratadas(e: Escritor) {
  const { imob, coord, total, neg } = somaInt(e);
  e.autoTabela({
    head: [['Contratada', 'CNPJ', 'CRECI', 'Função', '%', 'Valor']],
    body: [
      [up(e.campo('{{intermediacao.imobiliaria}}')), e.campo('{{intermediacao.imobiliaria_cnpj}}'), e.campo('{{intermediacao.imobiliaria_creci}}'), 'Intermediação imobiliária', pctDe(imob, neg), real(imob)],
      [up(e.campo('{{coordenacao.razao_social}}')), e.campo('{{coordenacao.cnpj}}'), e.campo('{{coordenacao.creci}}'), 'Coordenação de vendas', pctDe(coord, neg), real(coord)],
      [{ content: 'TOTAL', colSpan: 4, styles: { fontStyle: 'bold' } }, { content: pctDe(total, neg), styles: { fontStyle: 'bold' } }, { content: real(total), styles: { fontStyle: 'bold' } }],
    ],
    columnStyles: { 4: { halign: 'right', cellWidth: 16 }, 5: { halign: 'right', cellWidth: 26 } },
  });
}

/** Parcelas da remuneração: uma linha por parcela do sinal, com a parte de cada contratada. */
function blocoParcelasIntermediacao(e: Escritor) {
  const { ls, imob, coord, total } = somaInt(e);
  const ord = (i: number) => `${i + 1}ª`;
  e.autoTabela({
    head: [['Parcela', 'Vencimento', 'Imobiliária', 'Coordenação', 'Total da parcela']],
    body: [
      ...(ls.length ? ls.map((l, i): RowInput => [ord(i), data(l.data), real(l.imobiliaria), real(l.coordenacao), real(l.imobiliaria + l.coordenacao)])
        : [['-', '-', '-', '-', '-'] as RowInput]),
      [{ content: 'TOTAL', colSpan: 2, styles: { fontStyle: 'bold' } }, { content: real(imob), styles: { fontStyle: 'bold' } }, { content: real(coord), styles: { fontStyle: 'bold' } }, { content: real(total), styles: { fontStyle: 'bold' } }],
    ],
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
  });
}

/** Assinaturas: contratante(s), imobiliária (pelo gestor), coordenação e testemunhas. A vendedora não assina. */
function blocoAssinaturasIntermediacao(e: Escritor) {
  e.espaco(4);
  e.para('CONTRATANTE(S):', { negrito: true, secao: true });
  e.assinaturas(nomesCompradores(e.ctx));
  e.para('CONTRATADAS:', { negrito: true, secao: true });
  e.assinaturas([
    [up(e.campo('{{intermediacao.imobiliaria}}')), up(e.campo('{{intermediacao.gestor_nome}}'))],
    [up(e.campo('{{coordenacao.razao_social}}')), up(e.campo('{{coordenacao.signatario_nome}}'))],
  ]);
  e.para('TESTEMUNHAS', { negrito: true, secao: true });
  e.assinaturas([
    [`NOME: ${up(e.campo('{{testemunha1.nome}}'))}`, `CPF: ${e.campo('{{testemunha1.cpf}}')}`],
    [`NOME: ${up(e.campo('{{testemunha2.nome}}'))}`, `CPF: ${e.campo('{{testemunha2.cpf}}')}`],
  ]);
}

const BLOCOS: Record<string, (e: Escritor) => void> = {
  contratadas_intermediacao: blocoContratadas, parcelas_intermediacao: blocoParcelasIntermediacao, assinaturas_intermediacao: blocoAssinaturasIntermediacao,
  unidade_quadro: blocoUnidadeQuadro, pagamento_quadro: blocoPagamentoQuadro, comissao_quadro: blocoComissaoQuadro,
  aceite_compradores: blocoAceiteCompradores,
  partes: blocoPartes, quadro_unidade: blocoUnidade, pagamento: blocoPagamento, tabela_comissao: blocoComissao,
  rubrica_compradores: blocoRubrica, local_data: blocoLocalData, assinaturas_finais: blocoAssinaturasFinais,
};

/** Lê o modelo e monta o conteúdo (lista de itens) com os dados do contrato. */
async function montar(tipo: TipoDocumento, ctx: ContextoContrato) {
  const modelo = tipo === 'quadro_resumo'
    ? (await import('./modelos/quadroResumo')).QUADRO_RESUMO
    : tipo === 'intermediacao' ? (await import('./modelos/intermediacao')).INTERMEDIACAO
    : (await import('./modelos/normas')).NORMAS;
  const e = new Escritor(tipo === 'intermediacao' ? { ...ctx, campos: { ...ctx.campos, ...camposIntermediacao(ctx.intermediacao, ctx.unidade) } } : ctx);
  for (const bruto of modelo.split(/\n\s*\n/)) {
    const p = bruto.trim();
    if (!p) continue;
    if (ctx.semIntermediacao && tipo === 'quadro_resumo' && /^9\.[12] –/.test(p)) continue;
    if (p.startsWith('@')) { BLOCOS[p.slice(1)]?.(e); continue; }
    if (p.startsWith('== ')) { e.para(p.slice(3), { negrito: true, antes: 2.5, depois: 1.6, secao: true }); continue; }
    if (p.startsWith('= ')) { e.para(p.slice(2), { negrito: true, centro: true, tam: 11, depois: 3 }); continue; }
    if (p.startsWith('## ')) { e.para(p.slice(3), { negrito: true, depois: 1.6 }); continue; }
    if (p.startsWith('~ ')) { e.para(p.slice(2), { italico: true, tam: 8, depois: 2 }); continue; }
    if (p.startsWith('> ')) { e.para(p.slice(2), { recuo: 8 }); continue; }
    e.para(p);
  }
  return e;
}
const rodape = (tipo: TipoDocumento, ctx: ContextoContrato) => `${NOME_DOCUMENTO[tipo]} · Unidade ${ctx.unidade} · ${ctx.referencia}`;

/** Gera o PDF. Devolve o arquivo e os campos do cadastro que estavam vazios. */
export async function gerarDocumento(tipo: TipoDocumento, ctx: ContextoContrato): Promise<{ pdf: Blob; faltando: string[]; assinaturas: PosicaoAssinatura[] }> {
  const [{ jsPDF }, { default: autoTable }, e] = await Promise.all([import('jspdf'), import('jspdf-autotable'), montar(tipo, ctx)]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const w = new EscritorPdf(doc, autoTable as unknown as AutoTable);
  for (const it of e.itens) {
    if (it.k === 'p') { if (it.o.secao) w.garantir(14); w.para(it.texto, it.o); }
    else if (it.k === 'tabela') w.autoTabela(it.o);
    else if (it.k === 'assin') w.assinaturas(it.nomes, it.colunas);
    else if (it.k === 'espaco') w.y += it.mm;
  }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(120);
    doc.text(rodape(tipo, ctx), M, A4.h - 10);
    doc.text(`Página ${i} de ${n}`, A4.w - M, A4.h - 10, { align: 'right' });
  }
  return { pdf: doc.output('blob'), faltando: [...e.faltando], assinaturas: w.posicoes };
}

// ---------- Word (.docx) editável, com o mesmo conteúdo ----------
type Celula = string | { content?: unknown; colSpan?: number; styles?: { fontStyle?: string; fillColor?: unknown; halign?: string } };
const TW = 56.7; // twips por mm

/** Gera o Word editável (fonte Arial, A4, mesmas margens do PDF). */
export async function gerarWord(tipo: TipoDocumento, ctx: ContextoContrato): Promise<{ docx: Blob; faltando: string[] }> {
  const e = await montar(tipo, ctx);
  return { docx: await renderizarWord(e.itens, rodape(tipo, ctx), `${NOME_DOCUMENTO[tipo]} — Unidade ${ctx.unidade}`), faltando: [...e.faltando] };
}

/** Desenha uma lista de itens em Word. */
export async function renderizarWord(itens: Item[], textoRodape: string, titulo: string): Promise<Blob> {
  const D = await import('docx');
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle, Footer, PageNumber, TabStopType, ShadingType } = D;
  const larg = Math.round(LARG * TW);
  const texto = (t: string, o: { b?: boolean; i?: boolean; tam?: number } = {}) =>
    t.split('\n').map((l, k) => new TextRun({ text: l, bold: o.b, italics: o.i, size: Math.round((o.tam ?? 9.5) * 2), font: 'Arial', break: k ? 1 : undefined }));
  const sem = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const fino = { style: BorderStyle.SINGLE, size: 4, color: 'A0A0A0' };

  const tabela = (o: UserOptions) => {
    const cab = ((o.head as Celula[][] | undefined) ?? []);
    const corpo = (o.body as Celula[][] | undefined) ?? [];
    const ncol = Math.max(...[...cab, ...corpo].map((l) => l.reduce((n: number, c) => n + (typeof c === 'object' && c?.colSpan ? c.colSpan : 1), 0)));
    const cs = (o.columnStyles ?? {}) as Record<number, { cellWidth?: number }>;
    const fixos = Array.from({ length: ncol }, (_, i) => cs[i]?.cellWidth ?? 0);
    const resto = (LARG - fixos.reduce((a, b) => a + b, 0)) / Math.max(1, fixos.filter((x) => !x).length);
    const larguras = fixos.map((x) => Math.round((x || resto) * TW));
    const centro = (o.styles as { halign?: string } | undefined)?.halign === 'center';
    const linha = (l: Celula[], cabecalho: boolean) => {
      let col = 0;
      return new TableRow({
        tableHeader: cabecalho, cantSplit: true,
        children: l.map((c) => {
          const obj = typeof c === 'object' && c ? c : null;
          const span = obj?.colSpan ?? 1;
          const w = larguras.slice(col, col + span).reduce((a, b) => a + b, 0); col += span;
          const negrito = cabecalho || obj?.styles?.fontStyle === 'bold';
          const fundo = cabecalho ? 'E6E6E6' : obj?.styles?.fillColor ? 'F2F2F2' : undefined;
          return new TableCell({
            columnSpan: span > 1 ? span : undefined, width: { size: w, type: WidthType.DXA },
            shading: fundo ? { type: ShadingType.CLEAR, color: 'auto', fill: fundo } : undefined,
            margins: { top: 40, bottom: 40, left: 70, right: 70 },
            children: [new Paragraph({ alignment: cabecalho || centro ? AlignmentType.CENTER : AlignmentType.LEFT, children: texto(String(obj ? obj.content ?? '' : c ?? ''), { b: negrito, tam: 8.3 }) })],
          });
        }),
      });
    };
    return new Table({
      width: { size: larg, type: WidthType.DXA }, columnWidths: larguras,
      borders: { top: fino, bottom: fino, left: fino, right: fino, insideHorizontal: fino, insideVertical: fino },
      rows: [...cab.map((l) => linha(l, true)), ...corpo.map((l) => linha(l, false))],
    });
  };

  const assinaturas = (nomes: string[][], colunas: number) => {
    const w = Math.round(larg / colunas);
    const grupos: string[][][] = [];
    for (let i = 0; i < nomes.length; i += colunas) grupos.push(nomes.slice(i, i + colunas));
    return new Table({
      width: { size: larg, type: WidthType.DXA }, columnWidths: Array(colunas).fill(w),
      borders: { top: sem, bottom: sem, left: sem, right: sem, insideHorizontal: sem, insideVertical: sem },
      rows: grupos.map((g) => new TableRow({
        cantSplit: true,
        children: Array.from({ length: colunas }, (_, k) => new TableCell({
          width: { size: w, type: WidthType.DXA }, margins: { left: 200, right: 200 },
          children: g[k] ? [
            new Paragraph({ spacing: { before: 600 }, children: [] }),
            ...g[k].map((t, j) => new Paragraph({
              alignment: AlignmentType.CENTER,
              border: j === 0 ? { top: { style: BorderStyle.SINGLE, size: 6, color: '444444', space: 4 } } : undefined,
              spacing: { after: j === g[k].length - 1 ? 240 : 0 },
              children: texto(t, { b: j === 0, tam: 8.3 }),
            })),
          ] : [new Paragraph({ children: [] })],
        })),
      })),
    });
  };

  const filhos: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [];
  for (const it of itens) {
    if (it.k === 'p') {
      const o = it.o;
      filhos.push(new Paragraph({
        alignment: o.centro ? AlignmentType.CENTER : AlignmentType.JUSTIFIED, keepNext: !!o.secao,
        indent: o.recuo ? { left: Math.round(o.recuo * TW) } : undefined,
        spacing: { before: Math.round((o.antes ?? 0) * TW), after: Math.round((o.depois ?? 2.2) * TW), line: 264 },
        children: texto(it.texto, { b: o.negrito, i: o.italico, tam: o.tam }),
      }));
    } else if (it.k === 'tabela') { filhos.push(tabela(it.o)); filhos.push(new Paragraph({ spacing: { after: 80 }, children: [] })); }
    else if (it.k === 'assin') filhos.push(assinaturas(it.nomes, it.colunas));
    else if (it.k === 'assinLoop') {
      const w = Math.round(larg / 2);
      filhos.push(new Table({
        width: { size: w, type: WidthType.DXA }, columnWidths: [w], alignment: AlignmentType.CENTER,
        borders: { top: sem, bottom: sem, left: sem, right: sem, insideHorizontal: sem, insideVertical: sem },
        rows: [new TableRow({ children: [new TableCell({ width: { size: w, type: WidthType.DXA }, children: [
          new Paragraph({ children: texto(`{#${it.lista}}`) }),
          new Paragraph({ spacing: { before: 600 }, children: [] }),
          new Paragraph({ alignment: AlignmentType.CENTER, border: { top: { style: BorderStyle.SINGLE, size: 6, color: '444444', space: 4 } }, children: texto('{nome}', { b: true, tam: 8.3 }) }),
          new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: texto('{papel}', { tam: 8.3 }) }),
          new Paragraph({ children: texto(`{/${it.lista}}`) }),
        ] })] })],
      }));
    }
    else filhos.push(new Paragraph({ spacing: { after: Math.round(it.mm * TW) }, children: [] }));
  }

  const doc = new Document({
    creator: 'Gestor Launch Machine', title: titulo,
    styles: { default: { document: { run: { font: 'Arial', size: 19 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: Math.round(TOPO * TW), bottom: Math.round(18 * TW), left: Math.round(M * TW), right: Math.round(M * TW) } } },
      footers: { default: new Footer({ children: [new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: larg }],
        children: [new TextRun({ text: textoRodape, size: 15, color: '787878', font: 'Arial' }),
          new TextRun({ children: ['\tPágina ', PageNumber.CURRENT, ' de ', PageNumber.TOTAL_PAGES], size: 15, color: '787878', font: 'Arial' })],
      })] }) },
      children: filhos,
    }],
  });
  return Packer.toBlob(doc);
}
