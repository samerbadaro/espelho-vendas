import { useEffect, useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import { supabase } from '../dados';
import { useDialogos } from '../ui';
import type { Projeto } from './dados';
import { CLASSES, CLASSE } from './motor';
import { mesCurto, numero, real } from './formatos';

type Tipo = 'pagas' | 'recebidas' | 'a_pagar' | 'a_receber';
const TIPOS: { k: Tipo; r: string; futuro: boolean; padrao: string | null }[] = [
  { k: 'pagas', r: 'Contas pagas (custos realizados)', futuro: false, padrao: null },
  { k: 'recebidas', r: 'Contas recebidas (receita realizada)', futuro: false, padrao: 'receita_realizada' },
  { k: 'a_pagar', r: 'Contas a pagar (custos futuros)', futuro: true, padrao: null },
  { k: 'a_receber', r: 'Contas a receber (carteira das vendidas)', futuro: true, padrao: 'receita_garantida' },
];
const norm = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const SUGESTOES: [RegExp, string][] = [
  [/terreno|aquisicao de area|permuta/, 'terreno'], [/stand|decorad/, 'stand'], [/publicid|marketing|propaganda|midia|anuncio/, 'publicidade'],
  [/premia|bonus|incentivo/, 'premiacoes'], [/comiss|corretag|intermedia/, 'comissoes'],
  [/imposto|tribut|pis|cofins|irpj|csll|\bret\b|iss\b|ipt/, 'impostos'], [/juro|tarifa|banc|iof/, 'juros_despesas'],
  [/cartorio|registro|projeto|legal|juridic|alvara|licenc|incorpora/, 'incorporacao'], [/gestao|administra|gerenc/, 'gestao_incorporacao'],
  [/obra|constru|material|mao de obra|empreit|engenhar|insumo/, 'construcao'],
];
function lerData(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-01`;
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) { const a = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${a}-${m[2].padStart(2, '0')}-01`; }
  m = s.match(/^(\d{4})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-01`;
  m = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}-01`;
  if (/^\d{5}$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`; }
  return null;
}
function lerValor(v: unknown): number | null {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/[R$\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!s) return null;
  const x = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(x) ? x : null;
}
async function lerArquivo(arq: File): Promise<unknown[][]> {
  if (/\.(xlsx|xlsm)$/i.test(arq.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    return (await readSheet(arq)) as unknown[][];
  }
  const texto = await arq.text();
  const linhas = texto.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const sep = (linhas[0]?.match(/;/g)?.length ?? 0) >= (linhas[0]?.match(/,/g)?.length ?? 0) ? ';' : linhas[0]?.includes('\t') ? '\t' : ',';
  return linhas.map((l) => {
    const out: string[] = []; let cur = '', q = false;
    for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ''; } else cur += ch; }
    out.push(cur); return out;
  });
}

/** Importa um relatório exportado do ERP (UAU, Sienge, Mega...) para a fotografia, com de-para por conta. */
export function ImportarRelatorio({ projeto, corte, gravar }: { projeto: Projeto; corte: string | null; gravar: (c: { classe: string; mes: string; valor: number | null }[]) => Promise<void> }) {
  const { avisar, confirmar } = useDialogos();
  const [tipo, setTipo] = useState<Tipo>('pagas');
  const [linhas, setLinhas] = useState<unknown[][] | null>(null);
  const [nome, setNome] = useState('');
  const [iCab, setICab] = useState(0);
  const [col, setCol] = useState({ data: -1, valor: -1, conta: -1 });
  const [depara, setDepara] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const t = TIPOS.find((x) => x.k === tipo)!;

  useEffect(() => {
    supabase.from('gestao_depara').select('conta, classe').eq('projeto_id', projeto.id)
      .then(({ data }) => setDepara(Object.fromEntries(((data ?? []) as { conta: string; classe: string }[]).map((r) => [r.conta, r.classe]))));
  }, [projeto.id]);

  async function escolher(arq: File) {
    try {
      const ls = (await lerArquivo(arq)).filter((l) => l.some((c) => String(c ?? '').trim()));
      if (!ls.length) { avisar('O arquivo está vazio.', 'erro'); return; }
      setNome(arq.name); setLinhas(ls);
      const cab = Math.max(0, ls.findIndex((l) => l.filter((c) => typeof c === 'string' && c.trim()).length >= 2));
      setICab(cab);
      const h = ls[cab].map(norm);
      const achar = (re: RegExp) => h.findIndex((x) => re.test(x));
      setCol({
        data: achar(/data|venc|pagament|baixa|compet|mes/),
        valor: achar(/valor|vlr|montante|total|liquido/),
        conta: achar(/conta|centro|classif|plano|natureza|insumo|categoria|historico|descri/),
      });
    } catch { avisar('Não consegui ler o arquivo. Use Excel (.xlsx) ou CSV.', 'erro'); }
  }

  const dados = useMemo(() => {
    if (!linhas || col.data < 0 || col.valor < 0) return null;
    const corpo = linhas.slice(iCab + 1);
    const itens: { mes: string | null; valor: number | null; conta: string }[] = corpo.map((l) => ({
      mes: lerData(l[col.data]), valor: lerValor(l[col.valor]), conta: col.conta >= 0 ? String(l[col.conta] ?? '').trim() || '(sem conta)' : '(todas)',
    }));
    const contas = new Map<string, number>();
    let semData = 0, foraPeriodo = 0, totalArquivo = 0;
    const porClasse = new Map<string, Map<string, number>>();
    let semClasse = 0, ignorado = 0;
    for (const it of itens) {
      if (it.valor == null) continue;
      totalArquivo += it.valor;
      contas.set(it.conta, (contas.get(it.conta) ?? 0) + it.valor);
      if (!it.mes) { semData += it.valor; continue; }
      const dentro = t.futuro ? !corte || it.mes > corte : !!corte && it.mes <= corte;
      if (!dentro || it.mes < projeto.inicio || it.mes > projeto.termino) { foraPeriodo += it.valor; continue; }
      const classe = depara[it.conta] ?? t.padrao ?? '';
      if (!classe) { semClasse += it.valor; continue; }
      if (classe === 'ignorar') { ignorado += it.valor; continue; }
      const m = porClasse.get(classe) ?? new Map<string, number>();
      m.set(it.mes, (m.get(it.mes) ?? 0) + it.valor);
      porClasse.set(classe, m);
    }
    const importado = [...porClasse.values()].reduce((s, m) => s + [...m.values()].reduce((a, b) => a + b, 0), 0);
    return { contas: [...contas].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])), porClasse, totalArquivo, importado, semData, foraPeriodo, semClasse, ignorado };
  }, [linhas, iCab, col, depara, t, corte, projeto.inicio, projeto.termino]);

  function sugerir() {
    if (!dados) return;
    const n: Record<string, string> = { ...depara };
    for (const [conta] of dados.contas) {
      if (n[conta]) continue;
      const achado = SUGESTOES.find(([re]) => re.test(norm(conta)));
      if (achado) n[conta] = tipo === 'recebidas' ? 'receita_realizada' : tipo === 'a_receber' ? 'receita_garantida' : achado[1];
    }
    setDepara(n);
  }
  async function importar() {
    if (!dados || !dados.porClasse.size) return;
    if (dados.semClasse && !(await confirmar({ titulo: 'Há contas sem classe', texto: `${real(dados.semClasse)} ficam de fora. Importar mesmo assim?`, confirmar: 'Importar' }))) return;
    setSalvando(true);
    const cel: { classe: string; mes: string; valor: number }[] = [];
    for (const [classe, m] of dados.porClasse) for (const [mes, v] of m) cel.push({ classe, mes, valor: Math.abs(Math.round(v * 100) / 100) });
    try {
      await gravar(cel);
      const linhasDepara = Object.entries(depara).filter(([, c]) => c).map(([conta, classe]) => ({ projeto_id: projeto.id, conta, classe }));
      if (linhasDepara.length) await supabase.from('gestao_depara').upsert(linhasDepara, { onConflict: 'projeto_id,conta' });
      avisar(`${cel.length} valores importados (${real(dados.importado)}).`);
      setLinhas(null);
    } finally { setSalvando(false); }
  }

  const cab = linhas?.[iCab] ?? [];
  const opcoesCol = cab.map((c, i) => <option key={i} value={i}>{String(c ?? `Coluna ${i + 1}`).slice(0, 40) || `Coluna ${i + 1}`}</option>);
  const mesesPrev = dados ? [...new Set([...dados.porClasse.values()].flatMap((m) => [...m.keys()]))].sort() : [];

  return (
    <div className="importar-gestao">
      <div className="cartao">
        <h3>1. Relatório</h3>
        <div className="grade-campos">
          <label>Tipo<select value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>{TIPOS.map((x) => <option key={x.k} value={x.k}>{x.r}</option>)}</select></label>
          <label className="botao arquivo"><Upload size={16} /> {nome || 'Escolher arquivo (.xlsx ou .csv)'}<input type="file" accept=".xlsx,.xlsm,.csv,.txt" hidden onChange={(e) => e.target.files?.[0] && escolher(e.target.files[0])} /></label>
        </div>
        <p className="sub">
          {t.futuro ? `Entram só os meses depois do corte${corte ? ` (${mesCurto(corte)})` : ''}, como lançados à mão.` : corte ? `Entram só os meses até o corte (${mesCurto(corte)}), como realizado.` : 'Na Base 0 não há realizado: use contas a pagar/a receber ou lance à mão.'}
          {' '}Cada classe e mês importados substituem o que estava lançado neles.
        </p>
      </div>
      {linhas && (
        <div className="cartao">
          <h3>2. Colunas</h3>
          <div className="grade-campos">
            <label>Linha do cabeçalho<input type="number" min={1} max={linhas.length} value={iCab + 1} onChange={(e) => setICab(Math.max(0, Math.min(linhas.length - 1, Number(e.target.value) - 1)))} /></label>
            <label>Data<select value={col.data} onChange={(e) => setCol({ ...col, data: Number(e.target.value) })}><option value={-1}>—</option>{opcoesCol}</select></label>
            <label>Valor<select value={col.valor} onChange={(e) => setCol({ ...col, valor: Number(e.target.value) })}><option value={-1}>—</option>{opcoesCol}</select></label>
            <label>Conta / classificação<select value={col.conta} onChange={(e) => setCol({ ...col, conta: Number(e.target.value) })}><option value={-1}>— (tudo numa classe)</option>{opcoesCol}</select></label>
          </div>
          <p className="sub">{linhas.length - iCab - 1} linhas de dados em {nome}.</p>
        </div>
      )}
      {dados && (
        <div className="cartao">
          <div className="cartao-topo"><h3>3. De-para das contas</h3><button className="botao" onClick={sugerir}>Sugerir pelas palavras</button></div>
          <p className="sub">O de-para fica guardado no projeto e é reaproveitado nas próximas importações.</p>
          <div className="tabela-rolagem alta">
            <table className="tabela compacta">
              <thead><tr><th>Conta no relatório</th><th className="num">Total</th><th>Classe gerencial</th></tr></thead>
              <tbody>{dados.contas.map(([conta, v]) => (
                <tr key={conta}>
                  <td>{conta}</td><td className="num">{numero(v)}</td>
                  <td><select value={depara[conta] ?? (t.padrao && !depara[conta] ? t.padrao : '')} onChange={(e) => setDepara({ ...depara, [conta]: e.target.value })}>
                    <option value="">— escolher —</option>
                    {CLASSES.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                    <option value="ignorar">Ignorar</option>
                  </select></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
      {dados && (
        <div className="cartao">
          <h3>4. Conferência</h3>
          <table className="tabela compacta conferencia">
            <tbody>
              <tr><td>Total do arquivo</td><td className="num">{real(dados.totalArquivo, 2)}</td></tr>
              <tr><td>Vai ser importado</td><td className="num"><strong>{real(dados.importado, 2)}</strong></td></tr>
              {dados.ignorado ? <tr><td>Ignorado (de-para)</td><td className="num">{real(dados.ignorado, 2)}</td></tr> : null}
              {dados.semClasse ? <tr><td className="texto-erro">Sem classe</td><td className="num texto-erro">{real(dados.semClasse, 2)}</td></tr> : null}
              {dados.foraPeriodo ? <tr><td>Fora do período ({t.futuro ? 'até o corte' : 'depois do corte'} ou fora do projeto)</td><td className="num">{real(dados.foraPeriodo, 2)}</td></tr> : null}
              {dados.semData ? <tr><td className="texto-erro">Sem data reconhecida</td><td className="num texto-erro">{real(dados.semData, 2)}</td></tr> : null}
            </tbody>
          </table>
          {mesesPrev.length > 0 && (
            <div className="tabela-rolagem">
              <table className="tabela compacta">
                <thead><tr><th>Classe</th>{mesesPrev.map((m) => <th key={m} className="num">{mesCurto(m)}</th>)}</tr></thead>
                <tbody>{[...dados.porClasse].map(([c, m]) => (
                  <tr key={c}><td>{CLASSE[c]?.nome ?? c}</td>{mesesPrev.map((x) => <td key={x} className="num">{m.get(x) ? numero(m.get(x)!) : ''}</td>)}</tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <div className="dialogo-acoes"><button className="botao principal" disabled={salvando || !dados.porClasse.size} onClick={importar}>{salvando ? 'Importando…' : 'Importar para a fotografia'}</button></div>
        </div>
      )}
    </div>
  );
}
