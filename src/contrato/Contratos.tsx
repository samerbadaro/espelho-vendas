// Módulo Contratos (administrador e Sec. Vendas): só propostas aprovadas com pasta aprovada.
// Etapas: 1) partes (leitura com IA)  2) unidade (quadro de áreas)  3) pagamento e comissão
// 4) emissão do Quadro Resumo e das Normas em PDF, com validação, cancelamento e download.
import { useFuncao } from '../funcoes';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Circle, Download, Eye, FileText, FileUp, Plus, Search, Trash2 } from 'lucide-react';
import { supabase, formatarDataHora } from '../dados';
import { useDialogos } from '../ui';
import { ir, chamarApi, conjugeNoContrato, formatarCNPJ, soDigitos, type EstadoCivil, type Perfil } from '../util';
import { fmtData, fmtNum, fmtReal, hojeISO, type Periodicidade } from '../proposta/motor';
import { DadosContrato } from './DadosContrato';
import { EnvelopeAssinatura, d4 } from './Envelope';
import { padronizar, type DadosContrato as Dados } from './leitura';
import { CAMPOS_EMPREENDIMENTO, COLUNAS_AREAS, type Areas } from './campos';
import { NOME_DOCUMENTO, type Comissao, type DadosIntermediacao, type SerieContrato, type TipoDocumento } from './gerador';
import { dadosIntermediacao } from './intermediacao';
import { nomesDasPastas, traduzirErro } from '../proposta/dadosProposta';

interface Linha {
  id: string; codigo: string; pasta_id: string; pasta2_id?: string | null; status: string; analisada_em: string | null; resumo: { total?: number } | null;
  contrato_cancelado_em: string | null; contrato_cancelado_motivo: string | null;
  unidades: { numero: string } | null;
  pastas: { id: string; codigo: string; status: string; comprador_nome: string; empresa_razao_social: string | null; imobiliarias: { nome: string } | null } | null;
}
interface Registro { pasta_id: string; status: string; dados: Dados; comissao: Comissao[]; pagamento_conferido_em: string | null; pagamento_conferido_por: string | null }
interface Emitido {
  id: string; numero: number; documento: TipoDocumento | 'carta_proposta'; nome: string; caminho: string | null; caminho_docx: string | null; versao: number; validacao: 'aguardando' | 'validado'; assinatura: string;
  gerado_em: string; gerado_por: string | null; validado_por: string | null; cancelado_em: string | null;
  d4sign_uuid?: string | null; enviado_assinatura_em?: string | null; assinado_em?: string | null; caminho_assinado?: string | null;
}

type ComissaoUI = Omit<Comissao, 'valor'> & { valor: string };
const paraTxt = (v: number) => fmtNum(Number(v) || 0, 2);
const doTxt = (t: string) => Number(t.replace(/\./g, '').replace(',', '.')) || 0;
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
/** Ordem do PDF final (depois da Carta Proposta): Intermediação, Quadro Resumo, Normas; os anexos fixos vêm no fim. */
const ORDEM_EMISSAO: TipoDocumento[] = ['intermediacao', 'quadro_resumo', 'normas'];

/** Converte no servidor o Word já guardado em PDF (CloudConvert). Devolve o caminho do PDF, ou null se não deu. */
let ultimoErroPdf = '';
async function wordParaPdf(caminhoDocx: string): Promise<string | null> {
  ultimoErroPdf = '';
  try {
    const { data } = await supabase.auth.getSession();
    const r = await fetch('/api/contrato/pdf', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` },
      body: JSON.stringify({ caminho_docx: caminhoDocx }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.caminho) return String(j.caminho);
    ultimoErroPdf = String(j.erro || `erro ${r.status}`);
    return null;
  } catch (e) { ultimoErroPdf = (e as Error).message; return null; }
}
const ROTULO_ASSINATURA: Record<string, [string, string]> = {
  nao_enviado: ['Não enviado', 'sp-incompleta'], preparado: ['No envelope (prévia)', 'sp-em_analise'], enviado: ['Em assinatura', 'sp-aguardando_analise'],
  assinado: ['Assinado', 'sp-aprovada'], cancelado: ['Cancelado', 'sp-pendente_correcao'],
};
const rotuloAssinatura = (s: string) => ROTULO_ASSINATURA[s] ?? [s, 'sp-incompleta'];
const nomeCliente = (p: Linha['pastas'], segundo?: string) => `${p?.empresa_razao_social || p?.comprador_nome || '—'}${segundo ? ` e ${segundo}` : ''}`;

export function ListaContratos() {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [regs, setRegs] = useState<Record<string, string>>({});
  const [pagos, setPagos] = useState<Record<string, boolean>>({});
  const [emitidos, setEmitidos] = useState<Record<string, number>>({});
  const [envelopes, setEnvelopes] = useState<Record<string, string>>({});
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<string>('ativos');
  const [nomes2, setNomes2] = useState<Record<string, string>>({});

  useEffect(() => {
    (async () => {
      // propostas aprovadas (contratos em andamento) e as com contrato cancelado
      const { data } = await supabase.from('propostas')
        .select('id, codigo, pasta_id, pasta2_id, status, analisada_em, resumo, contrato_cancelado_em, contrato_cancelado_motivo, unidades(numero), pastas(id, codigo, status, comprador_nome, empresa_razao_social, imobiliarias(nome))')
        .or('status.eq.aprovada,contrato_cancelado_em.not.is.null').not('pasta_id', 'is', null).order('analisada_em', { ascending: false });
      const ls = ((data as unknown as Linha[]) ?? []).filter((l) => l.contrato_cancelado_em || l.pastas?.status === 'aprovada');
      setLinhas(ls);
      nomesDasPastas(ls.map((l) => l.pasta2_id)).then(setNomes2);
      // uma linha por unidade (proposta): cada unidade do mesmo cliente anda no seu ritmo
      const ids = ls.map((l) => l.pasta_id);
      const props = ls.map((l) => l.id);
      if (!ids.length) return;
      const [{ data: r }, { data: pg }, { data: c }, { data: ev }] = await Promise.all([
        supabase.from('dados_contrato').select('pasta_id, status').in('pasta_id', ids),
        supabase.from('pagamento_contrato').select('proposta_id, conferido_em').in('proposta_id', props),
        supabase.from('contratos').select('proposta_id').in('proposta_id', props).is('cancelado_em', null),
        supabase.from('envelopes').select('proposta_id, status, criado_em').in('proposta_id', props).neq('status', 'cancelado').order('criado_em'),
      ]);
      // situação do envelope mais recente de cada unidade (preparado, enviado ou assinado)
      setEnvelopes(Object.fromEntries(((ev as { proposta_id: string; status: string }[]) ?? []).map((x) => [x.proposta_id, x.status])));
      setRegs(Object.fromEntries(((r as { pasta_id: string; status: string }[]) ?? []).map((x) => [x.pasta_id, x.status])));
      setPagos(Object.fromEntries(((pg as { proposta_id: string; conferido_em: string | null }[]) ?? []).map((x) => [x.proposta_id, !!x.conferido_em])));
      const n: Record<string, number> = {};
      ((c as { proposta_id: string }[]) ?? []).forEach((x) => { n[x.proposta_id] = (n[x.proposta_id] ?? 0) + 1; });
      setEmitidos(n);
    })();
  }, []);

  const etapa = (l: Linha) => {
    if (l.contrato_cancelado_em) return ['Cancelado', 'sp-cancelada'];
    const r = regs[l.pasta_id];
    const e = envelopes[l.id];
    if (e === 'assinado') return ['Contrato assinado', 'sp-aprovada'];
    if (e === 'enviado') return ['Contrato enviado', 'sp-aguardando_analise'];
    if (e === 'preparado') return ['Envelope montado', 'sp-pronta'];
    if (emitidos[l.id]) return ['Emitido', 'sp-aprovada'];
    if (r === 'conferido' && pagos[l.id]) return ['Pronto para emitir', 'sp-pronta'];
    if (r || pagos[l.id] !== undefined) return ['Em conferência', 'sp-em_analise'];
    return ['A iniciar', 'sp-incompleta'];
  };

  const ETAPAS = ['A iniciar', 'Em conferência', 'Pronto para emitir', 'Emitido', 'Envelope montado', 'Contrato enviado', 'Contrato assinado', 'Cancelado'];
  const contagem = useMemo(() => {
    const c: Record<string, number> = {};
    (linhas ?? []).forEach((l) => { const e = etapa(l)[0]; c[e] = (c[e] ?? 0) + 1; });
    return c;
  }, [linhas, regs, pagos, emitidos, envelopes]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return (linhas ?? []).filter((l) => {
      const e = etapa(l)[0];
      if (filtro === 'ativos' ? e === 'Cancelado' : filtro !== 'todos' && e !== filtro) return false;
      return !t || [l.codigo, l.pastas?.codigo, nomeCliente(l.pastas, nomes2[l.pasta2_id ?? '']), l.unidades?.numero, l.pastas?.imobiliarias?.nome].some((x) => (x ?? '').toLowerCase().includes(t));
    });
  }, [linhas, busca, filtro, regs, pagos, emitidos, envelopes, nomes2]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="secao">
      <div className="secao-topo">
        <div>
          <h2>Contratos</h2>
          <p className="sub">Propostas aprovadas com a pasta aprovada. Abra para conferir os dados e emitir o Quadro Resumo e as Normas.</p>
        </div>
      </div>
      <div className="cartao">
        <label className="busca-funil ct-busca"><Search size={16} /><input type="search" placeholder="Buscar por cliente, unidade, pasta, proposta ou imobiliária" value={busca} onChange={(e) => setBusca(e.target.value)} /></label>
        <div className="filtros-status" role="group" aria-label="Filtrar pela situação do contrato">
          <button type="button" className={filtro === 'ativos' ? 'ativo' : ''} aria-pressed={filtro === 'ativos'} onClick={() => setFiltro('ativos')}>Em andamento ({(linhas ?? []).length - (contagem['Cancelado'] ?? 0)})</button>
          {ETAPAS.filter((e) => contagem[e]).map((e) => (
            <button key={e} type="button" className={filtro === e ? 'ativo' : ''} aria-pressed={filtro === e} onClick={() => setFiltro(e)}>{e} ({contagem[e]})</button>
          ))}
          <button type="button" className={filtro === 'todos' ? 'ativo' : ''} aria-pressed={filtro === 'todos'} onClick={() => setFiltro('todos')}>Todos ({(linhas ?? []).length})</button>
        </div>
        {!linhas ? <p className="vazio">Carregando…</p> : !filtradas.length ? <p className="vazio">{filtro === 'ativos' ? 'Nenhuma proposta aprovada pronta para contrato.' : 'Nenhum contrato nesta situação.'}</p> : (
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead><tr><th>Cliente</th><th>Unidade</th><th>Pasta</th><th>Proposta</th><th>Imobiliária</th><th>Valor</th><th>Situação</th></tr></thead>
              <tbody>
                {filtradas.map((l) => {
                  const [rot, cls] = etapa(l);
                  return (
                    <tr key={l.id} tabIndex={0} onClick={() => ir(`/painel/contratos/${l.id}`)} onKeyDown={(e) => e.key === 'Enter' && ir(`/painel/contratos/${l.id}`)}>
                      <td className="celula-titulo"><strong>{nomeCliente(l.pastas, nomes2[l.pasta2_id ?? ''])}</strong></td>
                      <td>{l.unidades?.numero ?? '—'}</td>
                      <td className="mono">{l.pastas?.codigo}</td>
                      <td className="mono">{l.codigo}</td>
                      <td>{l.pastas?.imobiliarias?.nome ?? '—'}</td>
                      <td>{l.resumo?.total ? fmtReal(l.resumo.total) : '—'}</td>
                      <td><span className={`selo ${cls}`} title={l.contrato_cancelado_motivo ?? undefined}>{rot}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

interface Proposta {
  id: string; codigo: string; pasta_id: string; pasta2_id?: string | null; status: string; series: SerieContrato[]; parte_sinal?: number | null;
  comissao_pct?: number | null; coordenacao_pct?: number | null; coordenacao_parcelas?: number | null; imobiliaria_id?: string | null; criado_por_id?: string | null;
  contrato_cancelado_em?: string | null; contrato_cancelado_por?: string | null; contrato_cancelado_motivo?: string | null;
  resumo: { total?: number; comissao?: number; comissao_imobiliaria?: number; comissao_coordenacao?: number } | null;
  unidades: { numero: string; status?: string } | null;
}
interface PastaC {
  id: string; codigo: string; status: string; tipo_pessoa: 'pf' | 'pj'; estado_civil: EstadoCivil; regime_bens: string | null; conjuge_participa: boolean;
  comprador_nome: string; empresa_razao_social: string | null; imobiliaria_id: string | null; imobiliarias: { nome: string; cnpj: string | null } | null;
}

export function PaginaContrato({ id }: { id: string; perfil: Perfil }) {
  const comAssinatura = useFuncao('assinatura');
  const { avisar, confirmar } = useDialogos();
  const [prop, setProp] = useState<Proposta | null>(null);
  const [parteSinal, setParteSinal] = useState(0.7);
  const [pasta, setPasta] = useState<PastaC | null>(null);
  // 2º proponente (079): outra pasta PF, com os dados conferidos dela
  const [pasta2, setPasta2] = useState<PastaC | null>(null);
  const [reg2, setReg2] = useState<{ status: string; dados: Dados } | null>(null);
  const [reg, setReg] = useState<Registro | null>(null);
  const [areas, setAreas] = useState<Areas | null | undefined>(undefined);
  const [emp, setEmp] = useState<Record<string, string>>({});
  const [emit, setEmit] = useState<Emitido[]>([]);
  const [comissao, setComissao] = useState<ComissaoUI[]>([]);
  const [modelos, setModelos] = useState<Partial<Record<TipoDocumento, string>>>({});
  const [escolha, setEscolha] = useState<Record<TipoDocumento, boolean>>({ intermediacao: true, quadro_resumo: true, normas: true });
  const [intermed, setIntermed] = useState<DadosIntermediacao | null>(null);
  // contrato sem intermediação (140): sem imobiliária, coordenação nem comissão
  const [semInt, setSemInt] = useState(false);
  const [ocupado, setOcupado] = useState('');
  const [motivoCanc, setMotivoCanc] = useState('');
  const [abrirCanc, setAbrirCanc] = useState(false);
  const [erro, setErro] = useState('');
  const [comCarta, setComCarta] = useState(true);
  const [fixos, setFixos] = useState<{ nome: string }[]>([]);
  // data do contrato: vale para todos os documentos emitidos (Quadro Resumo, Normas e Carta Proposta)
  const [dataHoje, setDataHoje] = useState(true);
  const [outraData, setOutraData] = useState('');
  const dataContrato = dataHoje || !outraData ? hojeISO() : outraData;

  const carregar = useCallback(async () => {
    const { data: p } = await supabase.from('propostas').select('id, codigo, pasta_id, pasta2_id, status, series, resumo, parte_sinal, comissao_pct, coordenacao_pct, coordenacao_parcelas, imobiliaria_id, criado_por_id, contrato_cancelado_em, contrato_cancelado_por, contrato_cancelado_motivo, unidades(numero, status)').eq('id', id).maybeSingle();
    if (!p || (p as unknown as Proposta).status !== 'aprovada') { setErro('Proposta não encontrada ou não aprovada.'); return; }
    const pr = p as unknown as Proposta;
    setProp(pr);
    if (pr.pasta2_id) {
      const [{ data: pb }, { data: rb }] = await Promise.all([
        supabase.from('pastas').select('id, codigo, status, tipo_pessoa, estado_civil, regime_bens, conjuge_participa, comprador_nome, empresa_razao_social, imobiliaria_id, imobiliarias(nome, cnpj)').eq('id', pr.pasta2_id).maybeSingle(),
        supabase.from('dados_contrato').select('status, dados').eq('pasta_id', pr.pasta2_id).maybeSingle(),
      ]);
      setPasta2((pb as unknown as PastaC) ?? null);
      setReg2((rb as { status: string; dados: Dados } | null) ?? null);
    } else { setPasta2(null); setReg2(null); }
    const [{ data: pa }, { data: r0 }, { data: pg }, { data: ar }, { data: e }, { data: c }, { data: cm }] = await Promise.all([
      supabase.from('pastas').select('id, codigo, status, tipo_pessoa, estado_civil, regime_bens, conjuge_participa, comprador_nome, empresa_razao_social, imobiliaria_id, imobiliarias(nome, cnpj)').eq('id', pr.pasta_id).maybeSingle(),
      supabase.from('dados_contrato').select('pasta_id, status, dados').eq('pasta_id', pr.pasta_id).maybeSingle(),
      supabase.from('pagamento_contrato').select('*').eq('proposta_id', pr.id).maybeSingle(),
      supabase.from('unidade_areas').select('*').eq('numero', pr.unidades?.numero ?? '').maybeSingle(),
      supabase.from('empreendimento_contrato').select('dados').maybeSingle(),
      supabase.from('contratos').select('*').eq('proposta_id', pr.id).order('numero', { ascending: false }),
      supabase.from('comercial').select('coordenacao_comercial, coordenacao_documento, parte_sinal').maybeSingle(),
    ]);
    const { data: ms } = await supabase.from('modelos_contrato').select('documento, caminho').eq('ativo', true);
    const { data: fx } = await supabase.from('contrato_anexos_fixos').select('nome, ordem').eq('ativo', true).order('ordem');
    setFixos((fx as { nome: string }[]) ?? []);
    setModelos(Object.fromEntries(((ms as { documento: TipoDocumento; caminho: string }[]) ?? []).map((m) => [m.documento, m.caminho])));
    const pc = pa as unknown as PastaC;
    setPasta(pc);
    // partes conferidas: da pasta (mesmo comprador); fluxo de pagamento e comissão: desta unidade (053)
    const p0 = pg as { comissao: Comissao[]; conferido_em: string | null; conferido_por: string | null; sem_intermediacao?: boolean } | null;
    setSemInt(!!p0?.sem_intermediacao);
    const rg = r0 || p0 ? ({ ...((r0 as Registro) ?? { pasta_id: pr.pasta_id, status: '', dados: {} }),
      comissao: p0?.comissao ?? [], pagamento_conferido_em: p0?.conferido_em ?? null, pagamento_conferido_por: p0?.conferido_por ?? null } as Registro) : null;
    setReg(rg);
    setAreas((ar as Areas) ?? null);
    const empDados = (e?.dados as Record<string, string>) ?? {};
    setEmp(empDados);
    // ativos no topo, na ordem do envelope (Carta Proposta, Intermediação, Quadro Resumo, Normas);
    // cancelados embaixo, do mais recente para o mais antigo
    const ordemDoc: Record<string, number> = { carta_proposta: 0, intermediacao: 1, quadro_resumo: 2, normas: 3 };
    setEmit(((c as Emitido[]) ?? []).sort((x, y) => Number(!!x.cancelado_em) - Number(!!y.cancelado_em)
      || (x.cancelado_em ? 0 : (ordemDoc[x.documento] ?? 9) - (ordemDoc[y.documento] ?? 9)) || y.numero - x.numero));
    // Emissão sugere só o que ainda não foi emitido
    const ativos = new Set(((c as Emitido[]) ?? []).filter((x) => !x.cancelado_em).map((x) => x.documento));
    if (ativos.size) { setEscolha({ intermediacao: !ativos.has('intermediacao'), quadro_resumo: !ativos.has('quadro_resumo'), normas: !ativos.has('normas') }); setComCarta(!ativos.has('carta_proposta')); }
    // padrão: imobiliária da proposta + coordenação de vendas (paga pelo comprador com o sinal; item 9.3 do Quadro Resumo)
    const coord = cm as { coordenacao_comercial: string | null; coordenacao_documento: string | null; parte_sinal: number | null } | null;
    setParteSinal(Number(pr.parte_sinal ?? coord?.parte_sinal ?? 0.7));
    const forma = 'Conforme contrato de intermediação';
    const vImob = pr.resumo?.comissao_imobiliaria ?? pr.resumo?.comissao;
    const vCoord = pr.resumo?.comissao_coordenacao ?? 0;
    setComissao((rg?.comissao?.length ? rg.comissao : [
      ...(vImob ? [{ nome: pc?.imobiliarias?.nome ?? '', documento: pc?.imobiliarias?.cnpj ?? '', valor: Number(vImob), forma }] : []),
      ...(vCoord ? [{ nome: empDados['coordenacao.razao_social'] || coord?.coordenacao_comercial || 'Coordenação de vendas', documento: empDados['coordenacao.cnpj'] || coord?.coordenacao_documento || '', valor: Number(vCoord), forma }] : []),
    ]).map((c) => ({ ...c, valor: paraTxt(c.valor) })));
    // intermediação: parcelas da comissão (da proposta aprovada), imobiliária e gestor que assina por ela
    dadosIntermediacao(pr).then(setIntermed).catch(() => setIntermed(null));
  }, [id]);
  useEffect(() => { carregar(); }, [carregar]);

  if (erro) return <section className="secao"><button className="voltar" onClick={() => ir('/painel/contratos')}>‹ Contratos</button><p className="erro">{erro}</p></section>;
  if (!prop || !pasta) return <section className="secao"><p className="vazio">Carregando…</p></section>;

  const pj = pasta.tipo_pessoa === 'pj';
  const temConj = conjugeNoContrato(pasta.estado_civil, pasta.regime_bens, pasta.conjuge_participa, pasta.tipo_pessoa);
  const temConj2 = !!pasta2 && conjugeNoContrato(pasta2.estado_civil, pasta2.regime_bens, pasta2.conjuge_participa, pasta2.tipo_pessoa);
  const dados2 = pasta2 ? padronizar(reg2?.dados ?? {}) : null;
  const segundo = pasta2 && dados2 ? { comprador: dados2.comprador ?? {}, conjuge: temConj2 ? dados2.conjuge ?? null : null } : null;
  const segundoCarta = pasta2 && dados2 ? { dados: dados2, comConjuge: temConj2 } : null;
  const nomeCliente2 = `${pasta.empresa_razao_social || pasta.comprador_nome}${pasta2 ? ` e ${pasta2.comprador_nome}` : ''}`;
  const series = (prop.series ?? []).map((s) => ({ ...s, qtd: Number(s.qtd), valor: Number(s.valor) })).filter((s) => s.qtd > 0 && s.valor > 0);
  const total = series.reduce((t, s) => t + s.qtd * s.valor, 0);
  const difTotal = Math.abs(total - Number(prop.resumo?.total ?? total));
  const camposVazios = CAMPOS_EMPREENDIMENTO.filter((c) => !c.soAssinatura && !c.opcional && !emp[c.chave]?.trim());
  const ok = {
    partes: reg?.status === 'conferido' && (!prop.pasta2_id || reg2?.status === 'conferido'),
    unidade: !!areas,
    pagamento: !!reg?.pagamento_conferido_em,
    empreendimento: camposVazios.length === 0,
  };
  const tiposEmissao = ORDEM_EMISSAO.filter((t) => !(semInt && t === 'intermediacao'));
  const temAtivos = emit.some((c) => !c.cancelado_em);
  const podeEmitir = ok.partes && ok.unidade && ok.pagamento && ((escolha.intermediacao && !semInt) || escolha.quadro_resumo || escolha.normas || comCarta);

  const salvarComissao = async (conferido: boolean) => {
    if (conferido && !semInt && comissao.some((c) => !c.nome.trim() || !(doTxt(c.valor) > 0))) { avisar('Preencha nome e valor de cada beneficiário da comissão.', 'erro'); return; }
    const lim = comissao.map((c) => ({ ...c, nome: c.nome.trim(), documento: soDigitos(c.documento), valor: Math.round(doTxt(c.valor) * 100) / 100 }));
    const { error } = await supabase.rpc('conferir_pagamento', { p_proposta: prop.id, p_comissao: lim, p_conferido: conferido });
    if (error) { avisar('Não foi possível salvar.', 'erro'); return; }
    avisar(conferido ? 'Fluxo de pagamento conferido.' : 'Comissão salva.'); carregar();
  };

  /** Liga ou desliga o contrato sem intermediação (grava na hora; vale só para esta unidade). */
  const mudarIntermediacao = async (sem: boolean) => {
    if (!sem && ok.pagamento && !(await confirmar({ titulo: 'Voltar para contrato com intermediação?', texto: 'A comissão volta a valer neste contrato, e o fluxo de pagamento precisa ser conferido de novo.', confirmar: 'Voltar' }))) return;
    setOcupado('Salvando…');
    const { error } = await supabase.rpc('definir_sem_intermediacao', { p_proposta: prop.id, p_sem: sem });
    setOcupado('');
    if (error) { avisar(error.message.includes('DOCUMENTOS_EMITIDOS') ? 'Já há documentos emitidos. Cancele-os na lista abaixo antes de mudar a intermediação.' : 'Não foi possível salvar.', 'erro'); return; }
    avisar(sem ? 'Contrato sem intermediação.' : 'Contrato com intermediação. Confira a comissão e o fluxo de pagamento.');
    carregar();
  };

  const contexto = () => {
    const d = padronizar(reg?.dados ?? {});
    return {
      campos: emp, tipoPessoa: pasta.tipo_pessoa, empresa: d.empresa ?? null, comprador: d.comprador ?? {}, conjuge: temConj ? d.conjuge ?? null : null,
      representante2: pasta.tipo_pessoa === 'pj' ? d.representante2 ?? null : null, segundo,
      unidade: prop.unidades?.numero ?? '', areas: areas ?? null, series, comissao: semInt ? [] : reg?.comissao ?? [], semIntermediacao: semInt,
      data: dataContrato, referencia: `${pasta.codigo} · ${prop.codigo}`, parteSinal, intermediacao: semInt ? null : intermed,
    };
  };

  /** Preenche o modelo em Word do documento (o enviado pelo administrador ou o padrão). */
  const wordPreenchido = async (tipo: TipoDocumento, ctx: ReturnType<typeof contexto>): Promise<{ docx: Blob; vazios: string[] }> => {
    // sem modelo próprio: o Word sai do mesmo conteúdo do PDF (com todos os quadros do modelo)
    if (!modelos[tipo]) { const { gerarWord } = await import('./gerador'); const w = await gerarWord(tipo, ctx); return { docx: w.docx, vazios: w.faltando }; }
    const { preencherModelo, dadosParaModelo } = await import('./marcadores');
    let modelo: ArrayBuffer;
    if (modelos[tipo]) {
      const { data, error } = await supabase.storage.from('contratos').download(modelos[tipo]!);
      if (error || !data) throw new Error('Não foi possível baixar o modelo do contrato.');
      modelo = await data.arrayBuffer();
    } else modelo = await (await (await import('./modeloBase')).modeloPadrao(tipo)).arrayBuffer();
    return preencherModelo(modelo, dadosParaModelo(ctx));
  };

  const previa = async (tipo: TipoDocumento) => {
    setOcupado(`Montando ${NOME_DOCUMENTO[tipo]}…`);
    try {
      if (!modelos[tipo]) {
        const { gerarDocumento } = await import('./gerador');
        const { pdf } = await gerarDocumento(tipo, contexto());
        window.open(URL.createObjectURL(pdf), '_blank');
      } else {
        const { docx, vazios } = await wordPreenchido(tipo, contexto());
        const a = document.createElement('a'); a.href = URL.createObjectURL(docx); a.download = `Prévia - ${NOME_DOCUMENTO[tipo]}.docx`; a.click();
        if (vazios.length) avisar(`Marcadores sem valor: ${vazios.slice(0, 6).join(', ')}`, 'erro');
      }
    } catch (e) { avisar(`Não foi possível montar o documento. ${(e as Error).message}`, 'erro'); }
    finally { setOcupado(''); }
  };

  const previaCarta = async () => {
    setOcupado('Montando a Carta Proposta…');
    try {
      const { cartaDaProposta, partesDaLeitura } = await import('./cartaContrato');
      window.open(URL.createObjectURL(await cartaDaProposta(prop.id, partesDaLeitura(padronizar(reg?.dados ?? {}), temConj, pj, segundoCarta), emp, { data: dataContrato, semIntermediacao: semInt })), '_blank');
    } catch (e) { avisar(`Não foi possível montar a carta. ${(e as Error).message}`, 'erro'); }
    finally { setOcupado(''); }
  };

  const emitir = async () => {
    const tipos = tiposEmissao.filter((t) => escolha[t]);
    const nomes = [...(comCarta ? ['Carta Proposta'] : []), ...tipos.map((t) => NOME_DOCUMENTO[t])];
    if (!dataHoje && !outraData) { avisar('Informe a data do contrato ou escolha "Hoje".', 'erro'); return; }
    if (!(await confirmar({ titulo: `Emitir ${nomes.join(', ').replace(/, ([^,]*)$/, ' e $1')}?`, texto: `Data do contrato: ${fmtData(dataContrato)}${dataHoje ? ' (hoje)' : ''}, em todos os documentos. Eles ficam registrados na pasta, com número, aguardando validação.`, confirmar: 'Emitir' }))) return;
    try {
      const { gerarDocumento } = await import('./gerador');
      // ordem do PDF final: Carta Proposta, Intermediação, Quadro Resumo, Normas (e os anexos fixos)
      if (comCarta) {
        setOcupado('Gerando a Carta Proposta…');
        const { cartaDaProposta, partesDaLeitura } = await import('./cartaContrato');
        const partes = partesDaLeitura(padronizar(reg?.dados ?? {}), temConj, pj, segundoCarta);
        let posCarta: unknown[] = [];
        const [pdf, docx] = await Promise.all([
          cartaDaProposta(prop.id, partes, emp, { data: dataContrato, semIntermediacao: semInt, aoAssinaturas: (p) => { posCarta = p; } }),
          cartaDaProposta(prop.id, partes, emp, { data: dataContrato, semIntermediacao: semInt, formato: 'docx' }),
        ]);
        const base = `${pasta.id}/${crypto.randomUUID()}`;
        const caminho = `${base}.pdf`, caminhoDocx = `${base}.docx`;
        const [e1, e2] = await Promise.all([
          supabase.storage.from('contratos').upload(caminho, pdf, { contentType: 'application/pdf' }),
          supabase.storage.from('contratos').upload(caminhoDocx, docx, { contentType: DOCX }),
        ]);
        if (e1.error || e2.error) throw new Error('Falha ao guardar a carta proposta.');
        const { error } = await supabase.rpc('registrar_contrato', {
          p_pasta: pasta.id, p_proposta: prop.id, p_documento: 'carta_proposta', p_nome: `Carta Proposta ${prop.codigo} — Unidade ${prop.unidades?.numero ?? ''}`,
          p_caminho: caminho, p_caminho_docx: caminhoDocx, p_dados: { proposta: prop.codigo, sem_intermediacao: semInt, data_contrato: dataContrato, assinaturas: posCarta },
        });
        if (error) throw new Error('Não foi possível registrar a carta proposta.');
      }
      const semPdf: string[] = [];
      for (const t of tipos) {
        setOcupado(`Gerando ${NOME_DOCUMENTO[t]}…`);
        const ctx = contexto();
        // Word sempre a partir do modelo; PDF só quando o modelo é o padrão (com modelo próprio, o PDF sai na D4Sign)
        const [{ docx }, gerado] = await Promise.all([wordPreenchido(t, ctx), modelos[t] ? null : gerarDocumento(t, ctx)]);
        const pdf = gerado?.pdf ?? null;
        const base = `${pasta.id}/${crypto.randomUUID()}`;
        const caminho = pdf ? `${base}.pdf` : null, caminhoDocx = `${base}.docx`;
        const [u1, u2] = await Promise.all([
          pdf ? supabase.storage.from('contratos').upload(caminho!, pdf, { contentType: 'application/pdf' }) : { error: null },
          supabase.storage.from('contratos').upload(caminhoDocx, docx, { contentType: DOCX }),
        ]);
        if (u1.error || u2.error) throw new Error('Falha ao guardar os arquivos.');
        let caminhoPdf = caminho;
        if (!caminhoPdf) {
          setOcupado(`Convertendo ${NOME_DOCUMENTO[t]} para PDF…`);
          caminhoPdf = await wordParaPdf(caminhoDocx);
          if (!caminhoPdf) semPdf.push(NOME_DOCUMENTO[t]);
        }
        const { error } = await supabase.rpc('registrar_contrato', {
          p_pasta: pasta.id, p_proposta: prop.id, p_documento: t, p_nome: `${NOME_DOCUMENTO[t]} — Unidade ${ctx.unidade}`, p_caminho: caminhoPdf, p_caminho_docx: caminhoDocx,
          p_dados: { comprador: ctx.comprador, conjuge: ctx.conjuge, representante2: ctx.representante2, segundo: ctx.segundo, empresa: ctx.empresa, series: ctx.series, comissao: ctx.comissao, sem_intermediacao: semInt, areas: ctx.areas, data_contrato: ctx.data, assinaturas: gerado?.assinaturas ?? [] },
        });
        if (error) throw new Error(error.message.includes('NAO_CONFERIDO') ? 'Confira as partes e o pagamento antes de emitir.' : 'Não foi possível registrar o documento.');
      }
      avisar(semPdf.length ? `Documentos emitidos. Não foi possível converter para PDF: ${semPdf.join(', ')} (o PDF sai na D4Sign). ${ultimoErroPdf}` : 'Documentos emitidos. Confira e valide.');
    } catch (e) { avisar((e as Error).message, 'erro'); }
    finally { setOcupado(''); carregar(); }
  };

  /** Junta num PDF só os documentos ativos e os anexos fixos, na ordem do envelope, para conferir antes de assinar. */
  const baixarTudo = async () => {
    const ativos = emit.filter((c) => !c.cancelado_em);
    if (!ativos.length) return;
    setOcupado('Juntando os documentos num PDF…');
    try {
      const { PDFDocument } = await import('pdf-lib');
      const { data: fs } = await supabase.from('contrato_anexos_fixos').select('nome, caminho, ordem').eq('ativo', true).order('ordem');
      const ordem: Record<string, number> = { carta_proposta: 0, intermediacao: 1, quadro_resumo: 2, normas: 3 };
      const itens = [
        ...ativos.map((c) => ({ nome: `${c.numero} - ${c.nome}`, caminho: c.caminho, peso: ordem[c.documento] ?? 4 })),
        ...((fs as { nome: string; caminho: string; ordem: number }[]) ?? []).map((f) => ({ nome: f.nome, caminho: /\.pdf$/i.test(f.caminho) ? f.caminho : null, peso: 5 + f.ordem / 1000 })),
      ].sort((a, b) => a.peso - b.peso);
      const unico = await PDFDocument.create();
      const fora: string[] = [];
      for (const i of itens) {
        if (!i.caminho) { fora.push(i.nome); continue; }
        const { data, error } = await supabase.storage.from('contratos').download(i.caminho);
        if (error || !data) { fora.push(i.nome); continue; }
        try {
          const origem = await PDFDocument.load(await data.arrayBuffer(), { ignoreEncryption: true });
          (await unico.copyPages(origem, origem.getPageIndices())).forEach((pg) => unico.addPage(pg));
        } catch { fora.push(i.nome); }
      }
      if (!unico.getPageCount()) { avisar('Nenhum documento em PDF para juntar.', 'erro'); return; }
      const cliente = pasta.tipo_pessoa === 'pj' ? pasta.empresa_razao_social : nomeCliente2;
      const nome = [prop.unidades?.numero, cliente, 'documentos'].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|]+/g, ' ');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([(await unico.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }));
      a.download = `${nome}.pdf`; a.click();
      if (fora.length) avisar(`Ficaram de fora (sem PDF): ${fora.join(', ')}. Na D4Sign o envelope só monta com todos em PDF.`, 'erro');
    } catch (e) { avisar(`Não foi possível juntar os documentos. ${(e as Error).message}`, 'erro'); }
    finally { setOcupado(''); }
  };

  const baixar = async (c: Emitido, word = false) => {
    const caminho = word ? c.caminho_docx : c.caminho;
    if (!caminho) return;
    const { data } = await supabase.storage.from('contratos').createSignedUrl(caminho, 60, { download: `${c.numero} - ${c.nome} (v${c.versao}).${word ? 'docx' : 'pdf'}` });
    if (data?.signedUrl) window.location.href = data.signedUrl; else avisar('Não foi possível baixar.', 'erro');
  };

  /** Ajuste: Word (.docx) e/ou PDF escolhidos juntos viram a próxima versão. */
  const enviarAjuste = async (c: Emitido, arquivos: FileList) => {
    const docx = [...arquivos].find((f) => /\.docx$/i.test(f.name));
    const pdf = [...arquivos].find((f) => /\.pdf$/i.test(f.name));
    if (!docx && !pdf) { avisar('Envie o arquivo em Word (.docx) ou PDF.', 'erro'); return; }
    if ([docx, pdf].some((f) => f && f.size > 25 * 1024 * 1024)) { avisar('Arquivo maior que 25 MB.', 'erro'); return; }
    if (!(await confirmar({ titulo: `Enviar versão ${c.versao + 1} do nº ${c.numero}?`, texto: `${[docx && 'Word', pdf && 'PDF'].filter(Boolean).join(' e ')} ajustado(s). A validação volta para pendente.${docx && !pdf ? ' O PDF desta versão é gerado a partir do Word.' : ''}`, confirmar: 'Enviar versão' }))) return;
    setOcupado(`Enviando a versão ${c.versao + 1}…`);
    try {
      const base = `${pasta.id}/${crypto.randomUUID()}`;
      const sobe = async (f: File | undefined, ext: string, tipo: string) => {
        if (!f) return null;
        const { error } = await supabase.storage.from('contratos').upload(`${base}.${ext}`, f, { contentType: tipo });
        if (error) throw new Error('Falha ao guardar o arquivo.');
        return `${base}.${ext}`;
      };
      const [cd, cp0] = await Promise.all([sobe(docx, 'docx', DOCX), sobe(pdf, 'pdf', 'application/pdf')]);
      let cp = cp0, semPdf = false;
      if (cd && !cp) {
        setOcupado('Convertendo o Word para PDF…');
        cp = await wordParaPdf(cd);
        semPdf = !cp;
      }
      const { error } = await supabase.rpc('enviar_versao_contrato', { p_id: c.id, p_caminho_docx: cd, p_caminho_pdf: cp });
      if (error) throw new Error(/JA_ENVIADO|EM_ENVELOPE/.test(error.message) ? 'Este documento está num envelope de assinatura. Descarte o envelope para ajustar.' : 'Não foi possível registrar a versão.');
      avisar(semPdf ? `Versão ${c.versao + 1} registrada, mas a conversão para PDF não funcionou: o PDF sai na D4Sign. ${ultimoErroPdf}` : `Versão ${c.versao + 1} registrada. Confira e valide.`);
    } catch (e) { avisar((e as Error).message, 'erro'); }
    finally { setOcupado(''); carregar(); }
  };
  const acao = async (c: Emitido, rpc: 'validar_contrato' | 'cancelar_contrato') => {
    if (rpc === 'cancelar_contrato' && !(await confirmar({ titulo: `Cancelar o documento nº ${c.numero}?`, texto: 'Ele continua no histórico, marcado como cancelado.', confirmar: 'Cancelar documento', perigo: true }))) return;
    const { error } = await supabase.rpc(rpc, { p_id: c.id });
    if (error) avisar(/EM_ENVELOPE|JA_ENVIADO/.test(error.message) ? 'Este documento está num envelope de assinatura.' : 'Não foi possível concluir.', 'erro'); else carregar();
  };

  const Etapa = ({ feito, titulo }: { feito: boolean; titulo: string }) => (
    <span className={`ct-etapa ${feito ? 'feito' : ''}`}>{feito ? <CheckCircle2 size={16} /> : <Circle size={16} />} {titulo}</span>
  );

  /** Cliente desistiu: cancela o envelope (se houver), os documentos emitidos e a proposta. A unidade não muda no espelho. */
  const cancelarContrato = async () => {
    if (!motivoCanc.trim()) { avisar('Informe o motivo do cancelamento.', 'erro'); return; }
    const { data: evs } = await supabase.from('envelopes').select('id, status').eq('proposta_id', prop.id).in('status', ['preparado', 'enviado']);
    const ativos = (evs ?? []) as { id: string; status: string }[];
    const sobreEnvelope = ativos.some((e) => e.status === 'enviado') ? 'O envelope em assinatura será cancelado na D4Sign e os assinantes serão avisados. '
      : ativos.length ? 'O envelope montado na D4Sign será descartado. ' : '';
    if (!(await confirmar({
      titulo: 'Cancelar o contrato?',
      texto: `${sobreEnvelope}Os documentos emitidos e a proposta ${prop.codigo} ficam cancelados. A unidade ${prop.unidades?.numero ?? ''} continua como está no espelho: para liberá-la, mude o status no espelho.`,
      confirmar: 'Cancelar contrato',
    }))) return;
    setOcupado('Cancelando o contrato…');
    try {
      for (const e of ativos) {
        const r = await d4({ acao: e.status === 'enviado' ? 'cancelar' : 'descartar', envelope: e.id, motivo: `Contrato cancelado: ${motivoCanc.trim()}` });
        if (r.erro) { avisar(`Não foi possível cancelar o envelope na D4Sign: ${r.erro}`, 'erro'); return; }
      }
      const { error } = await supabase.rpc('cancelar_contrato', { p_proposta: prop.id, p_motivo: motivoCanc.trim() });
      if (error) { avisar(error.hint || error.message, 'erro'); return; }
      avisar('Contrato cancelado. A unidade continua como está no espelho.');
      setAbrirCanc(false); setMotivoCanc('');
      carregar();
    } finally { setOcupado(''); }
  };
  const contratoCancelado = !!prop.contrato_cancelado_em;
  const iniciarConfeccao = async () => {
    setOcupado('confeccao');
    const { error } = await supabase.rpc('iniciar_confeccao', { p_proposta: prop.id });
    setOcupado('');
    if (error) { avisar(traduzirErro(error.message, error.hint), 'erro'); return; }
    avisar(`Unidade ${prop.unidades?.numero} em Confecção de contrato.`);
    carregar();
  };

  return (
    <section className="secao contrato">
      <button className="voltar" onClick={() => ir('/painel/contratos')}>‹ Contratos</button>
      <div className="secao-topo">
        <div>
          <h2>{nomeCliente2}</h2>
          <p className="sub">Unidade <strong>{prop.unidades?.numero}</strong> · pasta <a href={`/painel/pastas/${pasta.id}`} onClick={(e) => { e.preventDefault(); ir(`/painel/pastas/${pasta.id}`); }} className="mono">{pasta.codigo}</a>
            {' '}· proposta <a href={`/painel/propostas/${prop.id}`} onClick={(e) => { e.preventDefault(); ir(`/painel/propostas/${prop.id}`); }} className="mono">{prop.codigo}</a>
            {pasta2 && <> · 2º proponente: pasta <a href={`/painel/pastas/${pasta2.id}`} onClick={(e) => { e.preventDefault(); ir(`/painel/pastas/${pasta2.id}`); }} className="mono">{pasta2.codigo}</a> (50% cada)</>}
            {pasta.imobiliarias?.nome && <> · {pasta.imobiliarias.nome}</>}{pj && <> · Pessoa jurídica</>}</p>
        </div>
      </div>
      {contratoCancelado && (
        <div className="cartao aviso-prop cancelada"><strong>Contrato cancelado</strong> em {new Date(prop.contrato_cancelado_em!).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}{prop.contrato_cancelado_por ? ` por ${prop.contrato_cancelado_por}` : ''}: {prop.contrato_cancelado_motivo}</div>
      )}
      {!contratoCancelado && prop.unidades?.status === 'proposta' && (
        <div className="cartao aviso-prop">
          <div className="cartao-topo">
            <div>
              <h3>Iniciar a confecção do contrato</h3>
              <p className="sub">A unidade {prop.unidades.numero} está em <strong>Proposta aprovada</strong> no espelho. Ao iniciar, ela passa para <strong>Confecção de contrato</strong>. Conferir o pagamento ou emitir o primeiro documento também inicia.</p>
            </div>
            <button type="button" className="botao primario" onClick={iniciarConfeccao} disabled={!!ocupado}>Iniciar confecção</button>
          </div>
        </div>
      )}
      <div className="ct-etapas">
        <Etapa feito={ok.partes} titulo="1. Partes" /><Etapa feito={ok.unidade} titulo="2. Unidade" />
        <Etapa feito={ok.pagamento} titulo="3. Pagamento" /><Etapa feito={emit.some((c) => !c.cancelado_em)} titulo="4. Emissão" />
      </div>

      <DocumentosCliente pastaId={pasta.id} titulo={pasta2 ? `Documentos do 1º proponente (${pasta.comprador_nome})` : undefined} />

      <DadosContrato pastaId={pasta.id} temConjuge={temConj} pj={pj} aoMudar={carregar} titulo={pasta2 ? `Partes do contrato: 1º proponente (${pasta.comprador_nome})` : undefined} />

      {pasta2 && <>
        <DocumentosCliente pastaId={pasta2.id} titulo={`Documentos do 2º proponente (${pasta2.comprador_nome})`} />
        <DadosContrato pastaId={pasta2.id} temConjuge={temConj2} aoMudar={carregar} titulo={`Partes do contrato: 2º proponente (${pasta2.comprador_nome})`} />
      </>}

      <div className="cartao">
        <div className="cartao-topo"><h3>Unidade e quadro de áreas</h3>{areas && <span className="selo sp-aprovada">Encontrada</span>}</div>
        {areas === undefined ? <p className="vazio">Carregando…</p> : !areas
          ? <p className="erro">A unidade {prop.unidades?.numero} não está no quadro de áreas. O administrador importa a planilha em Empreendimento → Quadro de áreas.</p>
          : (
            <dl className="ct-areas">
              <div><dt>Unidade</dt><dd><strong>{prop.unidades?.numero ?? areas.numero ?? '—'}</strong></dd></div>
              {COLUNAS_AREAS.filter(([k]) => k !== 'numero').map(([k, r]) => (
                <div key={k}><dt>{r}</dt><dd>{areas[k] == null || areas[k] === '' ? '—' : k === 'fracao_ideal' ? `${fmtNum(Number(areas[k]) * 100, 5)}%` : typeof areas[k] === 'number' || /^[\d.]+$/.test(String(areas[k])) ? fmtNum(Number(areas[k]), 4) : String(areas[k])}</dd></div>
              ))}
            </dl>
          )}
      </div>

      <div className="cartao">
        <div className="cartao-topo">
          <div>
            <h3>Fluxo de pagamento e comissão</h3>
            <p className="sub">{reg?.pagamento_conferido_em ? <>Conferido por {reg.pagamento_conferido_por} em {formatarDataHora(reg.pagamento_conferido_em)}.</> : 'Confira as séries da proposta aprovada e os beneficiários da comissão.'}</p>
          </div>
          {reg?.pagamento_conferido_em && <span className="selo sp-aprovada">Conferido</span>}
        </div>
        <div className="tabela-rolagem">
          <table className="tabela ct-fluxo">
            <thead><tr><th>Série</th><th>Periodicidade</th><th>Quant.</th><th>Valor unitário</th><th>Valor total</th><th>%</th><th>1º vencimento</th><th>Correção</th></tr></thead>
            <tbody>
              {series.map((s, i) => (
                <tr key={i}><td>{i + 1}</td><td>{s.periodicidade === 'Unica' ? 'Única' : s.periodicidade as Periodicidade}</td><td>{s.qtd}</td><td>{fmtReal(s.valor)}</td>
                  <td>{fmtReal(s.qtd * s.valor)}</td><td>{fmtNum((s.qtd * s.valor * 100) / total, 2)}%</td><td>{fmtData(s.vencimento)}</td><td>{s.periodicidade === 'Sinal' ? 'Fixa' : 'Reajustável'}</td></tr>
              ))}
              <tr className="total"><td colSpan={4}>Total</td><td>{fmtReal(total)}</td><td>100%</td><td colSpan={2} /></tr>
            </tbody>
          </table>
        </div>
        {difTotal > 0.05 && <p className="erro">A soma das séries ({fmtReal(total)}) é diferente do total da proposta ({fmtReal(Number(prop.resumo?.total))}). Confira a proposta.</p>}

        <h4 className="ct-sub">Comissão (item 9.3 do Quadro Resumo)</h4>
        {semInt ? <p className="sub">Contrato sem intermediação: não há comissão. Para mudar, desmarque a opção em Emissão.</p> : comissao.map((c, i) => (
          <div key={i} className="ct-comissao">
            <label>Beneficiário<input value={c.nome} onChange={(e) => setComissao(comissao.map((x, j) => (j === i ? { ...x, nome: e.target.value } : x)))} /></label>
            <label>CPF / CNPJ<input value={soDigitos(c.documento).length === 14 ? formatarCNPJ(c.documento) : c.documento} onChange={(e) => setComissao(comissao.map((x, j) => (j === i ? { ...x, documento: e.target.value } : x)))} /></label>
            <label>Valor (R$)<input inputMode="decimal" value={c.valor} onChange={(e) => setComissao(comissao.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)))} onBlur={() => setComissao(comissao.map((x, j) => (j === i ? { ...x, valor: paraTxt(doTxt(x.valor)) } : x)))} /></label>
            <label>Forma<input value={c.forma} onChange={(e) => setComissao(comissao.map((x, j) => (j === i ? { ...x, forma: e.target.value } : x)))} /></label>
            <button type="button" className="botao pequeno" title="Remover" onClick={() => setComissao(comissao.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
          </div>
        ))}
        <div className="acoes">
          {!semInt && <><button type="button" className="botao" onClick={() => setComissao([...comissao, { nome: '', documento: '', valor: '0,00', forma: 'TED / PIX' }])}><Plus size={16} /> Beneficiário</button>
          <span className="sub ct-total-com">Total da comissão: {fmtReal(comissao.reduce((t, c) => t + doTxt(c.valor), 0))}</span></>}
          {reg?.pagamento_conferido_em
            ? <button type="button" className="botao" onClick={() => salvarComissao(false)}>Reabrir conferência</button>
            : !semInt && <button type="button" className="botao" onClick={() => salvarComissao(false)}>Salvar comissão</button>}
          <button type="button" className="botao principal" onClick={() => salvarComissao(true)} disabled={difTotal > 0.05}><CheckCircle2 size={16} /> Marcar fluxo como conferido</button>
        </div>
      </div>

      <div className="cartao">
        <div className="cartao-topo"><h3>Emissão</h3></div>
        <ul className="ct-pendencias">
          {!ok.partes && <li>Conferir as partes do contrato (leitura com IA → Marcar como conferido).</li>}
          {!ok.unidade && <li>Unidade sem quadro de áreas.</li>}
          {!ok.pagamento && <li>Conferir o fluxo de pagamento e a comissão.</li>}
          {!ok.empreendimento && <li>Faltam {camposVazios.length} dado(s) em Empreendimento → Dados para contrato ({camposVazios.map((c) => c.rotulo).join('; ')}). Dá para emitir assim: esses pontos saem em branco (____) no documento, para completar no Word ou emitir de novo depois de preencher.</li>}
        </ul>
        <div className="ct-sem-int">
          <label className="ct-doc">
            <input type="checkbox" checked={semInt} disabled={!!ocupado || temAtivos || contratoCancelado} onChange={(e) => mudarIntermediacao(e.target.checked)} />
            Contrato sem intermediação <small className="sub">sem coordenação e sem comissão</small>
          </label>
          {temAtivos ? <p className="dica">Para mudar esta opção, cancele antes os documentos já emitidos.</p>
            : semInt && <p className="dica">A Intermediação Imobiliária não é emitida, a comissão sai com traço no Quadro Resumo e na Carta Proposta, e o sinal fica inteiro para a vendedora.</p>}
        </div>
        <div className="ct-escolha">
          <label className="ct-doc">
            <input type="checkbox" checked={comCarta} onChange={(e) => setComCarta(e.target.checked)} />
            <FileText size={16} /> Carta Proposta <small className="sub">modelo da proposta, com os dados conferidos (PDF e Word)</small>
            <button type="button" className="botao pequeno" disabled={!!ocupado} onClick={previaCarta}><Eye size={14} /> Pré-visualizar</button>
          </label>
          {tiposEmissao.map((t) => (
            <label key={t} className="ct-doc">
              <input type="checkbox" checked={escolha[t]} onChange={(e) => setEscolha({ ...escolha, [t]: e.target.checked })} />
              <FileText size={16} /> {NOME_DOCUMENTO[t]} <small className="sub">{modelos[t] ? 'modelo do empreendimento (Word)' : 'modelo padrão'}</small>
              <button type="button" className="botao pequeno" disabled={!!ocupado} onClick={() => previa(t)}><Eye size={14} /> {modelos[t] ? 'Prévia em Word' : 'Pré-visualizar'}</button>
            </label>
          ))}
          {fixos.map((f) => (
            <div key={f.nome} className="ct-doc fixo">
              <input type="checkbox" checked disabled aria-label={`${f.nome} (anexo fixo)`} />
              <FileText size={16} /> {f.nome} <small className="sub">anexo fixo: entra no envelope e no “Baixar tudo”, sem assinatura</small>
            </div>
          ))}
        </div>
        <div className="ct-data">
          <span>Data do contrato</span>
          <label><input type="radio" name="data-contrato" checked={dataHoje} onChange={() => setDataHoje(true)} /> Hoje ({fmtData(hojeISO())})</label>
          <label><input type="radio" name="data-contrato" checked={!dataHoje} onChange={() => setDataHoje(false)} /> Outra data</label>
          {!dataHoje && <input type="date" value={outraData} onChange={(e) => setOutraData(e.target.value)} aria-label="Data do contrato" />}
          <small className="sub">Sai no local e data de todos os documentos.</small>
        </div>
        <div className="acoes">
          {ocupado && <span className="sub">{ocupado}</span>}
          <button type="button" className="botao principal" disabled={!podeEmitir || !!ocupado} onClick={emitir}>Emitir documentos</button>
        </div>

        {emit.some((c) => !c.cancelado_em) && (
          <div className="ct-tudo">
            <button type="button" className="botao" disabled={!!ocupado} onClick={baixarTudo}><Download size={16} /> Baixar tudo em um PDF</button>
            <small className="sub">Documentos ativos e anexos fixos, na ordem do envelope da D4Sign.</small>
          </div>
        )}
        {emit.length > 0 && (
          <div className="tabela-rolagem">
            <table className="tabela ct-emitidos">
              <thead><tr><th>Número</th><th>Documento</th><th>Versão</th><th>Assinatura</th><th>Validação</th><th /></tr></thead>
              <tbody>
                {emit.map((c) => (
                  <tr key={c.id} className={c.cancelado_em && c.assinatura !== 'cancelado' ? 'cancelado' : ''}>
                    <td className="mono">{c.numero}</td>
                    <td><strong>{c.nome}</strong><br /><small className="sub">Gerado em {formatarDataHora(c.gerado_em)} por {c.gerado_por}</small></td>
                    <td>v{c.versao}{c.versao > 1 && <><br /><small className="sub">{c.caminho ? 'ajustada' : 'Word ajustado'}</small></>}</td>
                    <td>{c.cancelado_em && c.assinatura === 'nao_enviado' ? <span className="selo sp-pendente_correcao">Cancelado</span> : <span className={`selo ${rotuloAssinatura(c.assinatura)[1]}`}>{rotuloAssinatura(c.assinatura)[0]}</span>}</td>
                    <td>{c.cancelado_em ? '—' : c.validacao === 'validado'
                      ? <span className="selo sp-aprovada" title={`por ${c.validado_por}`}>Validado</span>
                      : <button type="button" className="botao" onClick={() => acao(c, 'validar_contrato')}>Validar</button>}</td>
                    <td className="ct-acoes">
                      {c.caminho && <button type="button" className="botao pequeno" title="Baixar PDF" onClick={() => baixar(c)}><Download size={14} /> PDF</button>}
                      {c.caminho_docx && <button type="button" className="botao pequeno" title="Baixar Word editável" onClick={() => baixar(c, true)}><Download size={14} /> Word</button>}
                      {!c.cancelado_em && c.assinatura === 'nao_enviado' && (
                        <label className="botao pequeno" title="Enviar o Word (e, se quiser, o PDF) ajustado">
                          <FileUp size={14} /> Enviar ajuste
                          <input type="file" hidden multiple accept=".docx,.pdf" disabled={!!ocupado} onChange={(e) => { if (e.target.files?.length) enviarAjuste(c, e.target.files); e.target.value = ''; }} />
                        </label>
                      )}
                      {!c.cancelado_em && c.assinatura === 'nao_enviado' && <button type="button" className="botao pequeno" onClick={() => acao(c, 'cancelar_contrato')}>Cancelar</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="sub">Para ajustar a formatação: baixe o Word, edite e use “Enviar ajuste” (só o Word, ou o Word e o PDF juntos). {comAssinatura && ' Com todos validados, monte o envelope abaixo: ele junta a versão mais recente de cada documento e os documentos fixos.'}</p>
          </div>
        )}
      </div>

      {comAssinatura && emit.some((c) => !c.cancelado_em) && (
        <EnvelopeAssinatura pastaId={pasta.id} propostaId={prop.id} documentos={emit} dados={padronizar(reg?.dados ?? {})} temConjuge={temConj} pj={pj} segundo={segundoCarta} semIntermediacao={semInt} emp={emp} imobiliariaId={pasta.imobiliaria_id} aoMudar={carregar} />
      )}

      {prop.status === 'aprovada' && !contratoCancelado && (
        <div className="cartao ct-cancelar">
          {!abrirCanc ? (
            <div className="botoes-linha">
              <button type="button" className="botao perigo" onClick={() => setAbrirCanc(true)} disabled={!!ocupado}>Cancelar contrato</button>
              <span className="dica">Cliente desistiu: cancela o envelope (se houver), os documentos e a proposta desta unidade. A unidade não volta sozinha para disponível.</span>
            </div>
          ) : (
            <>
              <label className="campo-motivo">Motivo do cancelamento
                <textarea rows={2} value={motivoCanc} onChange={(e) => setMotivoCanc(e.target.value)} placeholder="Ex.: cliente desistiu da compra." autoFocus />
              </label>
              <div className="botoes-linha">
                <button type="button" className="botao" onClick={() => { setAbrirCanc(false); setMotivoCanc(''); }}>Voltar</button>
                <button type="button" className="botao perigo" onClick={cancelarContrato} disabled={!!ocupado}>Cancelar contrato</button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** Documentos atuais da pasta, para conferir os dados do contrato sem sair da tela. */
function DocumentosCliente({ pastaId, titulo }: { pastaId: string; titulo?: string }) {
  type Doc = { id: string; nome_arquivo: string; status: string; tipos_documento: { nome: string; pessoa: string; ordem: number } | null };
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [aberto, setAberto] = useState(true);
  const [erro, setErro] = useState('');
  useEffect(() => {
    supabase.from('documentos').select('id, nome_arquivo, status, tipos_documento(nome, pessoa, ordem)').eq('pasta_id', pastaId).eq('atual', true)
      .then(({ data }) => setDocs(((data ?? []) as unknown as Doc[]).sort((a, b) => (a.tipos_documento?.ordem ?? 0) - (b.tipos_documento?.ordem ?? 0))));
  }, [pastaId]);
  const abrir = async (d: Doc) => {
    setErro('');
    const janela = window.open('', '_blank');
    const r = await chamarApi('/api/documentos/link', { documento_id: d.id });
    if (r.erro || !r.url) { janela?.close(); setErro(r.erro || 'Não foi possível abrir o arquivo.'); return; }
    if (janela) janela.location.href = r.url; else window.location.href = r.url;
  };
  const QUEM: Record<string, string> = { comprador: 'Comprador', conjuge: 'Cônjuge', geral: 'Geral', empresa: 'Empresa', representante2: '2º representante' };
  const STATUS: Record<string, string> = { aprovado: 'Aprovado', recusado: 'Recusado', em_analise: 'Em análise', enviado: 'Enviado' };
  return (
    <div className="cartao">
      <div className="cartao-topo">
        <div><h3>{titulo ?? 'Documentos do cliente'}</h3><p className="sub">Os arquivos atuais da pasta, para conferir os dados abaixo. Clique para abrir em outra aba.</p></div>
        <button type="button" className="mini" onClick={() => setAberto((v) => !v)}>{aberto ? 'recolher' : 'mostrar'}</button>
      </div>
      {aberto && (docs == null ? <p className="vazio">Carregando…</p> : docs.length === 0 ? <p className="vazio">A pasta ainda não tem documentos.</p> : (
        <ul className="ct-docs">
          {docs.map((d) => (
            <li key={d.id}>
              <button type="button" className="link" onClick={() => abrir(d)} title={d.nome_arquivo}><FileText size={15} /> {d.tipos_documento?.nome ?? d.nome_arquivo}</button>
              <span className="sub">{QUEM[d.tipos_documento?.pessoa ?? ''] ?? ''}</span>
              <span className={`selo sd-${d.status}`}>{STATUS[d.status] ?? d.status}</span>
            </li>
          ))}
        </ul>
      ))}
      {erro && <p className="erro">{erro}</p>}
    </div>
  );
}
