// Assistente "Montar empreendimento": o administrador deixa um empreendimento pronto sozinho,
// em 6 etapas, sem planilha de SQL. Enquanto inativo, o empreendimento só aparece para a equipe.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Download, MapPin, Upload, Undo2, SkipForward, ExternalLink } from 'lucide-react';
import { supabase, formatarReais, rotuloStatus, type Unidade } from './dados';
import { useDialogos } from './ui';
import { EnvioImagem } from './Empreendimento';
import { Implantacao, nomeLote } from './Loteamento';
import { comBase } from './rotaEmp';
import type { ItemSaldo, Plano } from './proposta/lote';
import { ir } from './util';

interface Situacao {
  id: string; nome: string; sigla: string; tipo: 'vertical' | 'horizontal'; ativo: boolean; slug: string;
  fachada: boolean; cidade: string | null; logo: boolean; unidades: number; sem_area: number; sem_classificacao: number; quadras: number;
  implantacao: boolean; implantacao_url: string | null; lotes_sem_ponto: number;
  tabela_vigente: string | null; tabela_rascunho: string | null; sem_preco: number; vgv: number;
  parametros: { classes?: Record<string, { nome: string; m2: number }>; fator?: number; captacao?: number } | null;
  comissao_pct: number | null; mes_entrega: string | null; imobiliarias: number;
}

const ERROS: Record<string, string> = {
  SEM_PERMISSAO: 'Só o administrador pode montar o empreendimento.',
  EMPREENDIMENTO_NAO_HORIZONTAL: 'Este empreendimento é vertical. Troque o tipo na etapa 1 (só sem unidades).',
  EMPREENDIMENTO_NAO_VERTICAL: 'Este empreendimento é horizontal: envie a planilha de lotes.',
  TIPO_COM_UNIDADES: 'O empreendimento já tem unidades: o tipo não muda.',
  JA_TEM_UNIDADES: 'O prédio já tem unidades. Para mudar, ajuste pela tabela de vendas ou fale com o suporte.',
  DIMENSOES_INVALIDAS: 'Confira os andares (até 120) e as unidades por andar (1 a 30).',
  PLANILHA_VAZIA: 'A planilha não tem lotes.',
  TABELA_JA_VIGENTE: 'A tabela vigente não muda. Crie uma nova tabela.',
  TABELA_INCOMPLETA: 'Há unidades sem preço. Confira as classificações.',
  CAPTACAO_NAO_SOMA_100: 'O plano de pagamento precisa somar 100%.',
  VALOR_M2_INVALIDO: 'Informe o R$/m² de cada classificação.',
  SEM_UNIDADES: 'Cadastre as unidades antes de ativar.',
  SEM_TABELA_VIGENTE: 'Ative a tabela de vendas antes de ativar o empreendimento.',
  POSICAO_INVALIDA: 'Clique dentro da imagem.',
};
const erro = (m: string) => ERROS[Object.keys(ERROS).find((k) => m.includes(k)) ?? ''] ?? `Não foi possível concluir. ${m}`;

const ETAPAS = ['Dados', 'Unidades', 'Tabela de vendas', 'Implantação', 'Comercial e equipe', 'Revisão e ativação'];

export function Assistente() {
  const { avisar } = useDialogos();
  const [s, setS] = useState<Situacao | null>(null);
  const [etapa, setEtapa] = useState(0);
  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc('situacao_empreendimento');
    if (error) { avisar(erro(error.message), 'erro'); return; }
    setS(data as Situacao);
  }, [avisar]);
  useEffect(() => { carregar(); }, [carregar]);
  if (!s) return <p className="vazio">Carregando…</p>;

  const horizontal = s.tipo === 'horizontal';
  const feito = [
    !!s.cidade && s.fachada,
    s.unidades > 0 && s.sem_area === 0 && (!horizontal || s.sem_classificacao === 0),
    !!s.tabela_vigente && s.sem_preco === 0,
    !horizontal || (s.implantacao && s.lotes_sem_ponto === 0),
    s.comissao_pct != null && !!s.mes_entrega && s.imobiliarias > 0,
    s.ativo,
  ];
  const props = { s, recarregar: carregar };
  return (
    <section className="secao larga">
      <div className="secao-topo">
        <div>
          <h2>Montar empreendimento · {s.nome}</h2>
          <p className="sub">{horizontal ? 'Loteamento (horizontal)' : 'Prédio (vertical)'} · {s.ativo ? 'Ativo: corretores e imobiliárias já veem.' : 'Em preparação: só a equipe vê até a ativação.'}</p>
        </div>
      </div>
      <ol className="assistente-etapas">
        {ETAPAS.map((t, i) => (
          <li key={t} className={`${i === etapa ? 'atual' : ''}${feito[i] ? ' feito' : ''}${i === 3 && !horizontal ? ' nao-se-aplica' : ''}`}>
            <button type="button" onClick={() => setEtapa(i)}>
              <span className="assistente-num">{feito[i] ? <Check size={14} /> : i + 1}</span>{t}
            </button>
          </li>
        ))}
      </ol>
      {etapa === 0 && <EtapaDados {...props} />}
      {etapa === 1 && <EtapaUnidades {...props} />}
      {etapa === 2 && <EtapaTabela {...props} />}
      {etapa === 3 && <EtapaImplantacao {...props} />}
      {etapa === 4 && <EtapaComercial {...props} />}
      {etapa === 5 && <EtapaRevisao {...props} feito={feito} />}
      <div className="acoes">
        {etapa > 0 && <button type="button" className="botao" onClick={() => setEtapa(etapa - 1)}>Voltar</button>}
        {etapa < ETAPAS.length - 1 && <button type="button" className="botao principal" onClick={() => setEtapa(etapa + 1 === 3 && !horizontal ? 4 : etapa + 1)}>Próxima etapa</button>}
      </div>
    </section>
  );
}

type P = { s: Situacao; recarregar: () => Promise<void> };

// ---------------------------------------------------------------------
function EtapaDados({ s, recarregar }: P) {
  const { avisar } = useDialogos();
  const [f, setF] = useState({ nome: s.nome, sigla: s.sigla, cidade: s.cidade ?? '', tipo: s.tipo, fase: 'lancamento', fachada: null as string | null, ordem: 0 });
  useEffect(() => {
    supabase.from('empreendimentos').select('fase, fachada_url, ordem').eq('id', s.id).maybeSingle()
      .then(({ data }) => data && setF((x) => ({ ...x, fase: data.fase as string, fachada: data.fachada_url as string | null, ordem: Number(data.ordem) })));
  }, [s.id]);
  const salvar = async () => {
    const r1 = await supabase.rpc('salvar_empreendimento', { p_id: s.id, p_nome: f.nome, p_slug: s.slug, p_sigla: f.sigla, p_ativo: s.ativo, p_ordem: f.ordem });
    if (r1.error) { avisar(erro(r1.error.message), 'erro'); return; }
    const r2 = await supabase.rpc('salvar_vitrine', { p_emp: s.id, p_fase: f.fase, p_cidade: f.cidade, p_fachada: f.fachada });
    if (r2.error) { avisar(erro(r2.error.message), 'erro'); return; }
    if (f.tipo !== s.tipo) {
      const r3 = await supabase.rpc('definir_tipo_empreendimento', { p_emp: s.id, p_tipo: f.tipo });
      if (r3.error) { avisar(erro(r3.error.message), 'erro'); return; }
    }
    avisar('Dados salvos.'); recarregar();
  };
  return (
    <div className="cartao">
      <h3>1. Dados do empreendimento</h3>
      <div className="grade-campos">
        <label>Nome<input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} maxLength={80} /></label>
        <label>Sigla (códigos das pastas)<input value={f.sigla} onChange={(e) => setF({ ...f, sigla: e.target.value.toUpperCase() })} maxLength={4} /></label>
        <label>Cidade<input value={f.cidade} onChange={(e) => setF({ ...f, cidade: e.target.value })} placeholder="Rio Verde, GO" /></label>
        <label>Tipo
          <select value={f.tipo} disabled={s.unidades > 0} onChange={(e) => setF({ ...f, tipo: e.target.value as Situacao['tipo'] })}>
            <option value="vertical">Vertical (prédio)</option><option value="horizontal">Horizontal (loteamento)</option>
          </select>
        </label>
        <label>Fase
          <select value={f.fase} onChange={(e) => setF({ ...f, fase: e.target.value })}>
            <option value="pre_lancamento">Pré-lançamento</option><option value="lancamento">Lançamento</option><option value="obras">Em obras</option><option value="entregue">Entregue</option>
          </select>
        </label>
      </div>
      <div className="grade-imagens">
        <EnvioImagem rotulo="Foto do card (fachada ou perspectiva)" dica="Aparece na tela de empreendimentos" valor={f.fachada} aoMudar={(v) => setF({ ...f, fachada: v })} capa />
      </div>
      <p className="dica">Logo, cores e módulos ficam em <a href={comBase('/painel/empreendimento')} onClick={(e) => { e.preventDefault(); ir('/painel/empreendimento'); }}>Empreendimentos</a>.</p>
      <div className="acoes"><button type="button" className="botao principal" onClick={salvar}>Salvar dados</button></div>
    </div>
  );
}

// ---------------------------------------------------------------------
const CAB_LOTES = ['Quadra', 'Lote', 'Área (m²)', 'Classificação (1 a 9)', 'Frente (m)', 'Fundos (m)', 'Esquina (S/N)', 'Status inicial'];
const num = (v: unknown) => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v;
  const t = String(v).replace(/[^\d,.-]/g, '');
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};
const STATUS_ARQ: Record<string, string> = {
  disponivel: 'disponivel', 'disponível': 'disponivel', bloqueado: 'bloqueada', bloqueada: 'bloqueada', 'reserva tecnica': 'reserva_tecnica', 'reserva técnica': 'reserva_tecnica', reserva_tecnica: 'reserva_tecnica',
  permuta: 'permutante', permutante: 'permutante', reservado: 'reservada', reservada: 'reservada', vendido: 'vendida', vendida: 'vendida',
};

function EtapaUnidades({ s, recarregar }: P) {
  const { avisar } = useDialogos();
  const [remover, setRemover] = useState(false);
  const [erros, setErros] = useState<string[]>([]);
  const [p, setP] = useState({ primeiro: 1, ultimo: 10, porAndar: 4, finais: [{ area: '', tipologia: '' }] as { area: string; tipologia: string }[] });

  const baixarModelo = async () => {
    const { default: escrever } = await import('write-excel-file/browser');
    const n = (v: string) => ({ value: v, fontWeight: 'bold' as const, backgroundColor: '#EEEAE0' });
    const { data } = await supabase.from('unidades').select('quadra, lote, area_privativa, classificacao, frente, fundos, esquina, status').order('andar').order('posicao');
    const linhas = ((data ?? []) as Partial<Unidade>[]).map((u) => [u.quadra ?? '', u.lote ?? '', u.area_privativa ?? null, u.classificacao ?? null, u.frente ?? null, u.fundos ?? null, u.esquina ? 'S' : 'N', u.status ? rotuloStatus(u.status) : '']);
    const exemplo = [['01', '01', 600.07, 2, 15, 40, 'N', 'Disponível'], ['01', '02', 652.4, 3, 15.5, 42, 'S', 'Disponível']];
    await escrever([
      { sheet: 'Lotes', data: [CAB_LOTES.map(n), ...(linhas.length ? linhas : exemplo)] as never, columns: [{ width: 9 }, { width: 8 }, { width: 11 }, { width: 20 }, { width: 11 }, { width: 11 }, { width: 13 }, { width: 18 }], stickyRowsCount: 1 },
      { sheet: 'Instruções', data: [[n('Como preencher')],
        ['Uma linha por lote. Quadra, lote e área são obrigatórios.'],
        ['Classificação: o número da faixa de preço (ex.: 1 Médio, 2 Padrão, 3 Bom, 4 Excelente). O R$/m² de cada uma é definido na etapa Tabela de vendas.'],
        ['Status inicial: Disponível, Bloqueado, Reserva Técnica, Permuta, Reservado ou Vendido. Só vale para lotes novos; depois, o status muda pelo espelho.'],
        ['Enviar de novo a planilha atualiza área, medidas e classificação dos lotes que já existem.']] as never, columns: [{ width: 120 }] },
    ] as never).toFile(`lotes-${s.sigla}.xlsx`);
  };

  const enviarLotes = async (arq: File) => {
    setErros([]);
    const { readSheet } = await import('read-excel-file/browser');
    let linhas: unknown[][];
    try { linhas = (await readSheet(arq, 'Lotes')) as unknown[][]; } catch { linhas = (await readSheet(arq)) as unknown[][]; }
    const norm = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const iCab = linhas.findIndex((l) => l.some((c) => norm(c) === 'quadra'));
    if (iCab < 0) { setErros(['Não achei a coluna "Quadra". Use o modelo baixado aqui.']); return; }
    const cab = linhas[iCab].map(norm);
    const c = (ini: string) => cab.findIndex((x) => x.startsWith(ini));
    const [cQ, cL, cA, cC, cF, cU, cE, cS] = [c('quadra'), c('lote'), c('area'), c('classific'), c('frente'), c('fundo'), c('esquina'), c('status')];
    const dados = linhas.slice(iCab + 1).filter((l) => String(l[cQ] ?? '').trim()).map((l) => ({
      quadra: String(l[cQ]).trim(), lote: String(l[cL] ?? '').trim(), area: num(l[cA]), classificacao: cC >= 0 ? num(l[cC]) : null,
      frente: cF >= 0 ? num(l[cF]) : null, fundos: cU >= 0 ? num(l[cU]) : null, esquina: cE >= 0 && /^s/i.test(String(l[cE] ?? '')),
      status: cS >= 0 ? STATUS_ARQ[String(l[cS] ?? '').toLowerCase().trim()] ?? (String(l[cS] ?? '').trim() || null) : null,
    }));
    const { data, error } = await supabase.rpc('importar_lotes', { p_linhas: dados, p_remover: remover });
    if (error) { avisar(erro(error.message), 'erro'); return; }
    const r = data as { ok: boolean; erros?: string[]; total_erros?: number; novos?: number; atualizados?: number; removidos?: number };
    if (!r.ok) { setErros([...(r.erros ?? []), ...((r.total_erros ?? 0) > 30 ? [`… e mais ${(r.total_erros ?? 0) - 30}`] : [])]); return; }
    avisar(`Lotes: ${r.novos} novos, ${r.atualizados} atualizados${r.removidos ? `, ${r.removidos} removidos` : ''}.`);
    recarregar();
  };

  const gerarPredio = async () => {
    const { data, error } = await supabase.rpc('gerar_unidades_predio', {
      p_primeiro: p.primeiro, p_ultimo: p.ultimo, p_por_andar: p.porAndar,
      p_finais: Array.from({ length: p.porAndar }, (_, i) => ({ area: num(p.finais[i]?.area) ?? '', tipologia: p.finais[i]?.tipologia ?? '' })),
    });
    if (error) { avisar(erro(error.message), 'erro'); return; }
    avisar(`${data} unidades criadas.`); recarregar();
  };

  if (s.tipo === 'horizontal') return (
    <div className="cartao">
      <h3>2. Lotes</h3>
      <p className="sub">{s.unidades ? `${s.unidades} lotes em ${s.quadras} quadras.` : 'Nenhum lote ainda.'} {s.sem_classificacao ? `${s.sem_classificacao} sem classificação.` : ''}</p>
      <ol className="passos-curtos">
        <li>Baixe o modelo (se já houver lotes, ele vem preenchido).</li>
        <li>Preencha quadra, lote, área e classificação; frente, fundos e esquina são opcionais.</li>
        <li>Envie a planilha. Se algo estiver errado, a lista de erros aparece aqui e nada é gravado.</li>
      </ol>
      <div className="botoes-linha">
        <button type="button" className="botao" onClick={baixarModelo}><Download size={16} /> Baixar modelo</button>
        <label className="botao principal"><Upload size={16} /> Enviar planilha
          <input type="file" hidden accept=".xlsx" onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ''; if (a) enviarLotes(a); }} />
        </label>
        <label className="interruptor-simples"><input type="checkbox" checked={remover} onChange={(e) => setRemover(e.target.checked)} /> Remover lotes que não estão na planilha (só disponíveis ou bloqueados, sem negociação)</label>
      </div>
      {erros.length > 0 && <div className="aviso-erros"><strong>Nada foi gravado. Corrija e envie de novo:</strong><ul>{erros.map((x) => <li key={x}>{x}</li>)}</ul></div>}
    </div>
  );

  return (
    <div className="cartao">
      <h3>2. Unidades do prédio</h3>
      {s.unidades > 0 ? (
        <p className="sub">{s.unidades} unidades cadastradas{s.sem_area ? `, ${s.sem_area} sem área` : ''}. Para ver, abra o <a href={comBase('/painel/espelho')} onClick={(e) => { e.preventDefault(); ir('/painel/espelho'); }}>Espelho</a>.</p>
      ) : (
        <>
          <p className="sub">Informe os andares e quantas unidades há por andar. A numeração sai como andar + final (ex.: 101, 102… 2504).</p>
          <div className="grade-campos">
            <label>Primeiro andar<input type="number" value={p.primeiro} onChange={(e) => setP({ ...p, primeiro: +e.target.value })} /></label>
            <label>Último andar<input type="number" value={p.ultimo} onChange={(e) => setP({ ...p, ultimo: +e.target.value })} /></label>
            <label>Unidades por andar<input type="number" min={1} max={30} value={p.porAndar} onChange={(e) => setP({ ...p, porAndar: Math.max(1, Math.min(30, +e.target.value)) })} /></label>
          </div>
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead><tr><th>Final</th><th>Área privativa (m²)</th><th>Tipologia</th></tr></thead>
              <tbody>{Array.from({ length: p.porAndar }, (_, i) => (
                <tr key={i}><td>{String(i + 1).padStart(2, '0')}</td>
                  <td><input value={p.finais[i]?.area ?? ''} onChange={(e) => { const fs = [...p.finais]; fs[i] = { ...(fs[i] ?? { tipologia: '' }), area: e.target.value }; setP({ ...p, finais: fs }); }} /></td>
                  <td><input value={p.finais[i]?.tipologia ?? ''} onChange={(e) => { const fs = [...p.finais]; fs[i] = { ...(fs[i] ?? { area: '' }), tipologia: e.target.value }; setP({ ...p, finais: fs }); }} placeholder="3 suítes" /></td></tr>
              ))}</tbody>
            </table>
          </div>
          <p className="dica">{(p.ultimo - p.primeiro + 1) * p.porAndar} unidades serão criadas.</p>
          <div className="acoes"><button type="button" className="botao principal" onClick={gerarPredio}>Criar unidades</button></div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
function EtapaTabela({ s, recarregar }: P) {
  const { avisar } = useDialogos();
  const base = s.parametros?.classes ?? { 1: { nome: 'Médio', m2: 0 }, 2: { nome: 'Padrão', m2: 0 }, 3: { nome: 'Bom', m2: 0 }, 4: { nome: 'Excelente', m2: 0 } };
  const [classes, setClasses] = useState(() => Object.entries(base).map(([k, v]) => ({ k, nome: v.nome, m2: String(v.m2 || '') })));
  const [fator, setFator] = useState(String(s.parametros?.fator ?? 1));
  const [plano, setPlano] = useState({ sinal: '7,5', sinalX: 6, mensaisX: 180 });
  const rascunho = s.tabela_rascunho;

  const criarRascunho = async () => {
    const mes = new Date(); mes.setDate(1);
    const { error } = await supabase.rpc('nova_tabela', { p_nome: `Tabela ${String(mes.getMonth() + 1).padStart(2, '0')}/${mes.getFullYear()}`, p_mes: mes.toISOString().slice(0, 10) });
    if (error) { avisar(erro(error.message), 'erro'); return; }
    recarregar();
  };
  const calcular = async () => {
    if (!rascunho) return;
    const pctS = (num(plano.sinal) ?? 0) / 100;
    if (!s.tabela_vigente || !(s.parametros?.captacao)) {
      const { data: caps } = await supabase.from('captacoes').select('numero').eq('tabela_id', rascunho);
      if (!caps?.length) {
        const r = await supabase.rpc('salvar_captacoes', { p_tabela: rascunho, p: [{ numero: 1, nome: `Sinal ${plano.sinalX}x + ${plano.mensaisX} mensais`, series: [
          { rotulo: `Sinal (${plano.sinalX}x)`, periodicidade: 'Sinal', percentual: +pctS.toFixed(6), qtd: plano.sinalX, base: 'venda', meses: 0 },
          { rotulo: `Mensais (${plano.mensaisX}x)`, periodicidade: 'Mensais', percentual: +(1 - pctS).toFixed(6), qtd: plano.mensaisX, base: 'venda', meses: plano.sinalX },
        ] }] });
        if (r.error) { avisar(erro(r.error.message), 'erro'); return; }
      }
    }
    const p = { classes: Object.fromEntries(classes.filter((c) => c.nome.trim() && num(c.m2)).map((c) => [c.k, { nome: c.nome.trim(), m2: num(c.m2) }])), fator: num(fator) ?? 1, captacao: 1 };
    const { data, error } = await supabase.rpc('precificar_por_classificacao', { p_tabela: rascunho, p });
    if (error) { avisar(erro(error.message), 'erro'); return; }
    const r = data as { precificados: number; sem_preco: number };
    avisar(`${r.precificados} lotes com preço${r.sem_preco ? `; ${r.sem_preco} sem preço (classificação sem R$/m²)` : ''}.`);
    recarregar();
  };
  const ativar = async () => {
    if (!rascunho) return;
    const { error } = await supabase.rpc('ativar_tabela', { p_tabela: rascunho });
    if (error) { avisar(erro(error.message), 'erro'); return; }
    avisar('Tabela ativada.'); recarregar();
  };
  const linkTabela = <a href={comBase('/painel/tabela')} onClick={(e) => { e.preventDefault(); ir('/painel/tabela'); }}>Tabela de vendas <ExternalLink size={12} /></a>;

  return (
    <div className="cartao">
      <h3>3. Tabela de vendas</h3>
      <p className="sub">
        {s.tabela_vigente ? `Tabela vigente: VGV ${formatarReais(s.vgv)}${s.sem_preco ? `, ${s.sem_preco} unidade(s) sem preço` : ''}.` : 'Ainda sem tabela vigente.'}
        {rascunho ? ' Há uma tabela em rascunho.' : ''}
      </p>
      {s.tipo === 'vertical' ? (
        <p>Para o prédio, use a {linkTabela}: baixe o arquivo base, preencha preço e captação de cada unidade, carregue e ative.</p>
      ) : !rascunho ? (
        <div className="botoes-linha">
          <button type="button" className="botao principal" onClick={criarRascunho}>{s.tabela_vigente ? 'Nova tabela com outros valores' : 'Criar tabela'}</button>
          <span className="dica">Planos com várias formas de pagamento e reajustes ficam em {linkTabela}.</span>
        </div>
      ) : (
        <>
          <p className="dica">Preço do lote = área × R$/m² da classificação × fator de ajuste (ex.: 1,03 × 1,02 = 1,0506).</p>
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead><tr><th>Classificação</th><th>Nome</th><th>R$/m²</th></tr></thead>
              <tbody>{classes.map((c, i) => (
                <tr key={c.k}><td>{c.k}</td>
                  <td><input value={c.nome} onChange={(e) => setClasses(classes.map((x, j) => j === i ? { ...x, nome: e.target.value } : x))} /></td>
                  <td><input value={c.m2} inputMode="decimal" onChange={(e) => setClasses(classes.map((x, j) => j === i ? { ...x, m2: e.target.value } : x))} placeholder="775,00" /></td></tr>
              ))}</tbody>
            </table>
          </div>
          <div className="botoes-linha">
            <button type="button" className="botao pequeno" onClick={() => setClasses([...classes, { k: String(classes.length + 1), nome: '', m2: '' }])} disabled={classes.length >= 9}>Adicionar classificação</button>
          </div>
          <div className="grade-campos">
            <label>Fator de ajuste<input value={fator} inputMode="decimal" onChange={(e) => setFator(e.target.value)} /></label>
            {!s.tabela_vigente && <>
              <label>Sinal (%)<input value={plano.sinal} inputMode="decimal" onChange={(e) => setPlano({ ...plano, sinal: e.target.value })} /></label>
              <label>Sinal em (vezes)<input type="number" min={1} value={plano.sinalX} onChange={(e) => setPlano({ ...plano, sinalX: +e.target.value })} /></label>
              <label>Saldo em (mensais)<input type="number" min={1} value={plano.mensaisX} onChange={(e) => setPlano({ ...plano, mensaisX: +e.target.value })} /></label>
            </>}
          </div>
          <div className="acoes">
            <button type="button" className="botao" onClick={calcular}>Calcular preços</button>
            <button type="button" className="botao principal" onClick={ativar}>Ativar tabela agora</button>
          </div>
          <p className="dica">Para agendar a virada para outro dia, ative pela {linkTabela}.</p>
        </>
      )}
      {s.tipo === 'horizontal' && (s.tabela_vigente || rascunho) && <PlanosLote tabela={(s.tabela_vigente ?? rascunho)!} />}
    </div>
  );
}

// ---------------------------------------------------------------------
type ItemSaldoTxt = { periodicidade: ItemSaldo['periodicidade']; pct: string; qtd: string };
type PlanoTxt = { id: string; nome: string; desconto: string; sinal_pct: string; sinal_vezes: string; juros_am: string; sistema: Plano['sistema']; carencia: boolean; indice: string; saldo: ItemSaldoTxt[] };
const pt = (v: number, casas = 4) => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: casas });
const paraTxt = (p: Plano): PlanoTxt => ({ id: p.id, nome: p.nome, desconto: pt(p.desconto), sinal_pct: pt(p.sinal_pct), sinal_vezes: String(p.sinal_vezes), juros_am: pt(p.juros_am),
  sistema: p.sistema, carencia: p.carencia, indice: p.indice ?? '', saldo: p.saldo.map((x) => ({ periodicidade: x.periodicidade, pct: pt(x.pct), qtd: String(x.qtd) })) });
const deTxt = (p: PlanoTxt): Plano => ({ id: p.id, nome: p.nome.trim(), desconto: (num(p.desconto) ?? 0) / 100, sinal_pct: (num(p.sinal_pct) ?? 0) / 100,
  sinal_vezes: Number(p.sinal_vezes) || 1, juros_am: p.sistema === 'price' ? (num(p.juros_am) ?? 0) / 100 : 0, sistema: p.sistema, carencia: p.sistema === 'price' && p.carencia,
  indice: p.indice.trim() || null, saldo: p.saldo.map((x) => ({ periodicidade: x.periodicidade, pct: (num(x.pct) ?? 0) / 100, qtd: Number(x.qtd) || 1 })) });

/** Planos de pagamento do loteamento (valem na proposta do lote; sem valor presente). */
function PlanosLote({ tabela }: { tabela: string }) {
  const { avisar } = useDialogos();
  const [planos, setPlanos] = useState<PlanoTxt[] | null>(null);
  useEffect(() => {
    supabase.from('tabelas_preco').select('parametros').eq('id', tabela).maybeSingle()
      .then(({ data }) => setPlanos((((data?.parametros as { planos?: Plano[] } | null)?.planos) ?? []).map(paraTxt)));
  }, [tabela]);
  if (!planos) return null;
  const muda = (i: number, x: Partial<PlanoTxt>) => setPlanos(planos.map((p, k) => (k === i ? { ...p, ...x } : p)));
  const mudaSaldo = (i: number, j: number, x: Partial<ItemSaldoTxt>) => muda(i, { saldo: planos[i].saldo.map((y, k) => (k === j ? { ...y, ...x } : y)) });
  const novo = () => setPlanos([...planos, { id: `p${Date.now().toString(36)}`, nome: '', desconto: '0', sinal_pct: '7,5', sinal_vezes: '6', juros_am: '0', sistema: 'sem_juros', carencia: false, indice: 'IPCA', saldo: [{ periodicidade: 'Mensais', pct: '100', qtd: '60' }] }]);
  const salvar = async () => {
    const { error } = await supabase.rpc('salvar_planos', { p_tabela: tabela, p_planos: planos.map(deTxt) });
    if (error) {
      const m = error.message;
      avisar(m.includes('SALDO_NAO_SOMA_100') ? 'Em cada plano, as séries do saldo precisam somar 100% (só o à vista, com sinal de 100%, fica sem saldo).'
        : m.includes('PLANO_SEM_NOME') ? 'Dê um nome a cada plano.' : m.includes('PLANO_INVALIDO') ? 'Confira os números do plano (sinal até 60 vezes, desconto até 50%, juros até 5% ao mês, até 480 parcelas).' : erro(m), 'erro');
      return;
    }
    avisar('Planos salvos. Valem para as próximas propostas.');
  };
  return (
    <div className="planos-editor">
      <h3>Planos de pagamento</h3>
      <p className="dica">O corretor escolhe um destes planos na proposta do lote. Dentro do plano, a proposta aprova sozinha (se a aprovação automática estiver ligada nos parâmetros); sinal menor, mais vezes ou prazo maior vão para a Sec. Vendas; desconto maior ou juros menores, para o administrador.</p>
      {planos.map((p, i) => (
        <fieldset key={p.id} className="plano-editor">
          <div className="grade-campos">
            <label>Nome<input value={p.nome} onChange={(e) => muda(i, { nome: e.target.value })} placeholder="Sinal 6x + 180 mensais" /></label>
            <label>Desconto (%)<input inputMode="decimal" value={p.desconto} onChange={(e) => muda(i, { desconto: e.target.value })} /></label>
            <label>Sinal (%)<input inputMode="decimal" value={p.sinal_pct} onChange={(e) => muda(i, { sinal_pct: e.target.value })} /></label>
            <label>Sinal em até (vezes)<input type="number" min={1} max={60} value={p.sinal_vezes} onChange={(e) => muda(i, { sinal_vezes: e.target.value })} /></label>
            <label>Saldo
              <select value={p.sistema} onChange={(e) => muda(i, { sistema: e.target.value as Plano['sistema'] })}>
                <option value="sem_juros">Sem juros</option><option value="price">Tabela Price</option>
              </select>
            </label>
            {p.sistema === 'price' && <label>Juros (% ao mês)<input inputMode="decimal" value={p.juros_am} onChange={(e) => muda(i, { juros_am: e.target.value })} /></label>}
            <label>Correção (índice)<input value={p.indice} onChange={(e) => muda(i, { indice: e.target.value })} placeholder="IPCA (vazio = parcelas fixas)" /></label>
          </div>
          {p.sistema === 'price' && <label className="interruptor-simples"><input type="checkbox" checked={p.carencia} onChange={(e) => muda(i, { carencia: e.target.checked })} /> Juros sobre o saldo durante o sinal</label>}
          <table className="tabela">
            <thead><tr><th>Série do saldo</th><th>% do saldo</th><th>Parcelas (máximo)</th><th /></tr></thead>
            <tbody>
              {p.saldo.map((x, j) => (
                <tr key={j}>
                  <td><select value={x.periodicidade} onChange={(e) => mudaSaldo(i, j, { periodicidade: e.target.value as ItemSaldo['periodicidade'] })}>
                    <option>Mensais</option><option>Semestrais</option><option>Anuais</option></select></td>
                  <td><input inputMode="decimal" value={x.pct} onChange={(e) => mudaSaldo(i, j, { pct: e.target.value })} /></td>
                  <td><input type="number" min={1} max={480} value={x.qtd} onChange={(e) => mudaSaldo(i, j, { qtd: e.target.value })} /></td>
                  <td><button type="button" className="botao pequeno" onClick={() => muda(i, { saldo: p.saldo.filter((_, k) => k !== j) })}>Tirar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="botoes-linha">
            <button type="button" className="botao pequeno" onClick={() => muda(i, { saldo: [...p.saldo, { periodicidade: 'Semestrais', pct: '0', qtd: '10' }] })}>Adicionar série</button>
            <button type="button" className="botao pequeno" onClick={() => setPlanos(planos.filter((_, k) => k !== i))}>Excluir plano</button>
          </div>
        </fieldset>
      ))}
      <div className="acoes">
        <button type="button" className="botao" onClick={novo}>Novo plano</button>
        <button type="button" className="botao principal" onClick={salvar}>Salvar planos</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
type Lote = Pick<Unidade, 'id' | 'numero' | 'quadra' | 'lote' | 'status' | 'area_privativa' | 'mapa_x' | 'mapa_y' | 'andar' | 'posicao' | 'tipologia' | 'versao' | 'atualizado_em'>;
function EtapaImplantacao({ s, recarregar }: P) {
  const { avisar } = useDialogos();
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [atual, setAtual] = useState<string | null>(null);
  const [feitos, setFeitos] = useState<string[]>([]);
  const carregar = useCallback(async () => {
    const { data } = await supabase.from('unidades').select('id, numero, quadra, lote, status, area_privativa, mapa_x, mapa_y, andar, posicao, tipologia, versao, atualizado_em').order('andar').order('posicao');
    setLotes((data ?? []) as Lote[]);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);
  const pendentes = useMemo(() => lotes.filter((u) => u.mapa_x == null), [lotes]);
  const sel = lotes.find((u) => u.id === atual) ?? pendentes[0] ?? null;

  if (s.tipo !== 'horizontal') return <div className="cartao"><h3>4. Implantação</h3><p className="sub">Só para loteamentos. Siga para a próxima etapa.</p></div>;

  const marcar = async (x: number, y: number) => {
    if (!sel) return;
    const { error } = await supabase.rpc('posicionar_lote', { p_unidade: sel.id, p_x: x, p_y: y });
    if (error) { avisar(erro(error.message), 'erro'); return; }
    setLotes((ls) => ls.map((u) => u.id === sel.id ? { ...u, mapa_x: x, mapa_y: y } : u));
    setFeitos((f) => [...f, sel.id]);
    // próximo: o seguinte sem ponto, na ordem da quadra
    const i = lotes.findIndex((u) => u.id === sel.id);
    const prox = lotes.slice(i + 1).find((u) => u.mapa_x == null) ?? lotes.find((u) => u.mapa_x == null && u.id !== sel.id);
    setAtual(prox?.id ?? null);
  };
  const desfazer = async () => {
    const ult = feitos[feitos.length - 1];
    if (!ult) return;
    const { error } = await supabase.rpc('posicionar_lote', { p_unidade: ult, p_x: null, p_y: null });
    if (error) { avisar(erro(error.message), 'erro'); return; }
    setLotes((ls) => ls.map((u) => u.id === ult ? { ...u, mapa_x: null, mapa_y: null } : u));
    setFeitos((f) => f.slice(0, -1)); setAtual(ult);
  };
  const pular = () => {
    if (!sel) return;
    const i = lotes.findIndex((u) => u.id === sel.id);
    setAtual((lotes.slice(i + 1).find((u) => u.mapa_x == null) ?? pendentes[0])?.id ?? null);
  };

  return (
    <div className="cartao">
      <h3>4. Implantação</h3>
      <div className="grade-imagens">
        <EnvioImagem rotulo="Imagem da implantação" dica="JPG ou PNG do projeto, de preferência na maior resolução"
          valor={s.implantacao_url} capa aoMudar={async (v) => {
            const { error } = await supabase.rpc('salvar_implantacao', { p_url: v });
            if (error) { avisar(erro(error.message), 'erro'); return; }
            recarregar();
          }} />
      </div>
      {s.implantacao_url && (
        <>
          <ol className="passos-curtos">
            <li>O lote da vez aparece abaixo. Clique no centro dele na imagem: o ponto fica salvo e o sistema passa para o próximo.</li>
            <li>Use o zoom para lotes pequenos. Para refazer um lote, escolha na lista (ou clique no ponto dele) e clique no lugar certo.</li>
          </ol>
          <div className="marcador-barra">
            <MapPin size={18} />
            <strong>{sel ? `Marque: ${nomeLote(sel)}` : 'Todos os lotes estão no mapa.'}</strong>
            <select value={sel?.id ?? ''} onChange={(e) => setAtual(e.target.value || null)} aria-label="Escolher lote">
              {lotes.map((u) => <option key={u.id} value={u.id}>{nomeLote(u)}{u.mapa_x != null ? ' ✓' : ''}</option>)}
            </select>
            <button type="button" className="botao pequeno" onClick={pular} disabled={!sel}><SkipForward size={14} /> Pular</button>
            <button type="button" className="botao pequeno" onClick={desfazer} disabled={!feitos.length}><Undo2 size={14} /> Desfazer</button>
            <span className="sub">{lotes.length - pendentes.length} de {lotes.length} marcados</span>
          </div>
          <Implantacao unidades={lotes as Unidade[]} recentes={{}} url={s.implantacao_url} destacar={sel?.id}
            aoMarcar={marcar} aoSelecionar={(u) => setAtual(u.id)} />
          <div className="acoes"><button type="button" className="botao" onClick={recarregar}>Atualizar situação</button></div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
function EtapaComercial({ s }: P) {
  const item = (ok: boolean, texto: string, rota: string, botao: string) => (
    <li className={ok ? 'ok' : ''}><span>{ok ? <Check size={14} /> : '•'} {texto}</span>
      <a className="botao pequeno" href={comBase(rota)} onClick={(e) => { e.preventDefault(); ir(rota); }}>{botao}</a></li>
  );
  return (
    <div className="cartao">
      <h3>5. Comercial e equipe</h3>
      <p className="sub">Estas configurações já existem em outras telas; aqui fica o que falta.</p>
      <ul className="lista-pendencias">
        {item(s.logo, 'Logo, cores e módulos ligados (pastas, fila, propostas, contratos, leads, Meeting)', '/painel/empreendimento', 'Abrir')}
        {item(s.comissao_pct != null && !!s.mes_entrega, `Dados comerciais: comissão${s.comissao_pct != null ? ` ${(s.comissao_pct * 100).toLocaleString('pt-BR')}%` : ''}, mês da entrega${s.mes_entrega ? ` ${s.mes_entrega.slice(5, 7)}/${s.mes_entrega.slice(0, 4)}` : ''}, vendedora`, '/painel/empreendimento', 'Abrir')}
        {item(s.imobiliarias > 0, `Imobiliárias com acesso: ${s.imobiliarias}`, '/painel/empreendimento', 'Acessos')}
        {item(true, 'Alçadas e parâmetros da proposta', '/painel/propostas', 'Abrir')}
      </ul>
    </div>
  );
}

function EtapaRevisao({ s, recarregar, feito }: P & { feito: boolean[] }) {
  const { avisar, confirmar } = useDialogos();
  const pend = ETAPAS.slice(0, 5).filter((_, i) => !feito[i] && !(i === 3 && s.tipo !== 'horizontal'));
  const ativar = async (v: boolean) => {
    if (!v && !(await confirmar({ titulo: 'Voltar para preparação?', texto: 'Corretores e imobiliárias deixam de ver o empreendimento.', confirmar: 'Voltar para preparação' }))) return;
    const { error } = await supabase.rpc('ativar_empreendimento', { p_emp: s.id, p_ativo: v });
    if (error) { avisar(erro(error.message), 'erro'); return; }
    avisar(v ? 'Empreendimento ativo: já aparece para corretores e imobiliárias.' : 'Empreendimento em preparação.'); recarregar();
  };
  return (
    <div className="cartao">
      <h3>6. Revisão e ativação</h3>
      <div className="grade-numeros">
        <div><span>{s.tipo === 'horizontal' ? 'Lotes' : 'Unidades'}</span><strong>{s.unidades}</strong></div>
        {s.tipo === 'horizontal' && <div><span>Quadras</span><strong>{s.quadras}</strong></div>}
        <div><span>VGV de tabela</span><strong>{formatarReais(s.vgv)}</strong></div>
        <div><span>Imobiliárias</span><strong>{s.imobiliarias}</strong></div>
      </div>
      {pend.length ? <p className="aviso-erros">Ainda falta: {pend.join(', ')}. Dá para ativar mesmo assim, desde que haja unidades e tabela vigente.</p>
        : <p className="sub">Tudo pronto.</p>}
      <div className="acoes">
        {s.ativo
          ? <button type="button" className="botao" onClick={() => ativar(false)}>Voltar para preparação</button>
          : <button type="button" className="botao principal" onClick={() => ativar(true)}>Ativar empreendimento</button>}
      </div>
    </div>
  );
}
