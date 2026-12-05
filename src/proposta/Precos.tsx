// Preços (só administrador): preço do m² de cada tipologia e ajuste de unidades (uma, várias ou um filtro).
// Preço = m² da tipologia × área × peso ÷ peso médio da tipologia × ajuste da unidade (1 = preço da tabela).
// Nada é gravado antes de “Salvar preços”: a coluna “Novo preço” mostra a prévia.
import { useEffect, useMemo, useState } from 'react';
import { supabase, rotuloStatus, type Status } from '../dados';
import { carregarContexto, traduzirErro, type Contexto, type UnidadeComercial } from './dadosProposta';
import { fmtReal, precoUnidade } from './motor';

const num = (t: string) => Number(String(t).trim().replace(/\s|R\$/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const pctTxt = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
const m2Txt = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface Alteracao { id: number; feita_em: string; feita_por: string | null; descricao: string }

export function Precos() {
  const [ctx, setCtx] = useState<Contexto | null>(null);
  const [erro, setErro] = useState('');
  const [m2, setM2] = useState<Record<string, string>>({});
  const [ajustes, setAjustes] = useState<Record<string, number>>({});   // pendentes, por id
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [filtro, setFiltro] = useState({ tipo: '', tabela: '', status: '', busca: '', andarDe: '', andarAte: '' });
  const [pctTipo, setPctTipo] = useState('');
  const [pctUn, setPctUn] = useState('');
  const [valorUn, setValorUn] = useState('');
  const [descricao, setDescricao] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [historico, setHistorico] = useState<Alteracao[]>([]);

  const carregar = async () => {
    const c = await carregarContexto();
    if ('erro' in c) { setErro(c.erro); return; }
    setCtx(c); setErro('');
    setM2(Object.fromEntries(Object.entries(c.cfg.precoM2PorTipo).map(([t, v]) => [t, m2Txt(v)])));
    setAjustes({}); setSel(new Set());
    const { data } = await supabase.from('precos_alteracoes').select('id, feita_em, feita_por, descricao').order('feita_em', { ascending: false }).limit(8);
    setHistorico((data as Alteracao[]) ?? []);
  };
  useEffect(() => { void carregar(); }, []);

  const tipos = useMemo(() => (ctx ? Object.keys(ctx.cfg.precoM2PorTipo).sort() : []), [ctx]);
  const tabelas = useMemo(() => (ctx ? [...new Set(ctx.unidades.map((u) => u.tabela))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })) : []), [ctx]);
  const statusUsados = useMemo(() => (ctx ? [...new Set(ctx.unidades.map((u) => u.status))] : []), [ctx]);

  // configuração com o m² digitado (prévia)
  const m2Novo = useMemo(() => {
    if (!ctx) return {};
    return Object.fromEntries(tipos.map((t) => { const v = num(m2[t] ?? ''); return [t, v > 0 ? v : ctx.cfg.precoM2PorTipo[t]]; }));
  }, [ctx, m2, tipos]);
  const m2Mudou = !!ctx && tipos.some((t) => Math.abs(m2Novo[t] - ctx.cfg.precoM2PorTipo[t]) > 0.004);
  const cfgNovo = useMemo(() => (ctx ? { ...ctx.cfg, precoM2PorTipo: m2Novo } : null), [ctx, m2Novo]);
  const ajusteDe = (u: UnidadeComercial) => ajustes[u.id] ?? u.ajuste ?? 1;
  const precoAtual = (u: UnidadeComercial) => precoUnidade(ctx!.cfg, u);
  const precoNovo = (u: UnidadeComercial) => precoUnidade(cfgNovo!, { ...u, ajuste: ajusteDe(u) });
  const precoBaseNovo = (u: UnidadeComercial) => precoUnidade(cfgNovo!, { ...u, ajuste: 1 });

  const visiveis = useMemo(() => {
    if (!ctx) return [];
    const b = filtro.busca.trim().toLowerCase();
    const de = filtro.andarDe === '' ? -Infinity : Number(filtro.andarDe);
    const ate = filtro.andarAte === '' ? Infinity : Number(filtro.andarAte);
    return ctx.unidades
      .filter((u) => (!filtro.tipo || u.tipo === filtro.tipo) && (!filtro.tabela || u.tabela === filtro.tabela) && (!filtro.status || u.status === filtro.status)
        && (!b || b.split(/[\s,;]+/).filter(Boolean).some((x) => u.numero.toLowerCase().includes(x)))
        && (u.andar == null || (u.andar >= de && u.andar <= ate)))
      .sort((a, b2) => a.numero.localeCompare(b2.numero, 'pt-BR', { numeric: true }));
  }, [ctx, filtro]);

  if (erro) return <p className="erro">{erro}</p>;
  if (!ctx || !cfgNovo) return <p className="vazio">Carregando preços…</p>;

  const selecionadas = ctx.unidades.filter((u) => sel.has(u.id));
  const todasVisiveisMarcadas = visiveis.length > 0 && visiveis.every((u) => sel.has(u.id));
  const marcarVisiveis = () => setSel((s) => { const n = new Set(s); visiveis.forEach((u) => (todasVisiveisMarcadas ? n.delete(u.id) : n.add(u.id))); return n; });
  const alterarSel = (f: (u: UnidadeComercial) => number) => { setAjustes((a) => ({ ...a, ...Object.fromEntries(selecionadas.map((u) => [u.id, f(u)])) })); setMsg(null); };

  const aplicarPct = () => {
    const p = num(pctUn) / 100;
    if (!Number.isFinite(p) || p <= -1) { setMsg({ ok: false, t: 'Informe o percentual, por exemplo 3 ou -2,5.' }); return; }
    alterarSel((u) => ajusteDe(u) * (1 + p));
  };
  const definirValor = () => {
    const v = num(valorUn);
    if (!(v > 0)) { setMsg({ ok: false, t: 'Informe o preço, por exemplo 850.000,00.' }); return; }
    alterarSel((u) => v / precoBaseNovo(u));
  };
  const reajustarTipologias = () => {
    const p = num(pctTipo) / 100;
    if (!Number.isFinite(p) || p <= -1) { setMsg({ ok: false, t: 'Informe o percentual, por exemplo 3 ou -2,5.' }); return; }
    setM2(Object.fromEntries(tipos.map((t) => [t, m2Txt(Math.round(ctx.cfg.precoM2PorTipo[t] * (1 + p) * 100) / 100)])));
    setMsg(null);
  };

  const mudados = ctx.unidades.filter((u) => Math.abs(ajusteDe(u) - (u.ajuste ?? 1)) > 1e-9);
  const pendente = m2Mudou || mudados.length > 0;
  const vgvAtual = ctx.unidades.reduce((t, u) => t + precoAtual(u), 0);
  const vgvNovo = ctx.unidades.reduce((t, u) => t + precoNovo(u), 0);
  const dispAtual = ctx.unidades.filter((u) => u.status === 'disponivel').reduce((t, u) => t + precoAtual(u), 0);
  const dispNovo = ctx.unidades.filter((u) => u.status === 'disponivel').reduce((t, u) => t + precoNovo(u), 0);

  const salvar = async () => {
    setSalvando(true); setMsg(null);
    try {
      if (m2Mudou) {
        const { error } = await supabase.rpc('salvar_precos_m2', { p_precos: m2Novo });
        if (error) throw error;
      }
      if (mudados.length) {
        const { error } = await supabase.rpc('salvar_ajustes_unidades', {
          p_ajustes: mudados.map((u) => ({ id: u.id, ajuste: Math.round(ajusteDe(u) * 1e8) / 1e8 })), p_descricao: descricao.trim() || null,
        });
        if (error) throw error;
      }
      await carregar(); setDescricao('');
      setMsg({ ok: true, t: 'Preços salvos. Valem para as novas simulações e para a tabela em PDF; propostas já feitas não mudam.' });
    } catch (e) {
      const m = (e as { message?: string }).message ?? String(e);
      setMsg({ ok: false, t: m.includes('salvar_') && m.includes('does not exist') ? 'O banco ainda não tem a função de preços (migração 066).' : traduzirErro(m) });
    } finally { setSalvando(false); }
  };

  return (
    <div className="precos">
      <div className="titulo-linha"><h4>Preços</h4></div>
      <p className="dica">O preço de cada unidade é o m² da tipologia × área × peso da unidade (média 1 na tipologia), com o ajuste próprio da unidade quando houver. Tudo aparece em prévia e só grava em “Salvar preços”. Propostas já feitas não mudam.</p>

      <h5>Preço do m² por tipologia</h5>
      <div className="grade-campos">
        {tipos.map((t) => (
          <label key={t}>Tipologia {t} (R$/m²)
            <input inputMode="decimal" value={m2[t] ?? ''} onChange={(e) => { setM2({ ...m2, [t]: e.target.value }); setMsg(null); }} />
            {Math.abs(m2Novo[t] - ctx.cfg.precoM2PorTipo[t]) > 0.004 && <span className="sub">antes R$ {m2Txt(ctx.cfg.precoM2PorTipo[t])} ({pctTxt(m2Novo[t] / ctx.cfg.precoM2PorTipo[t] - 1)})</span>}
          </label>
        ))}
        <label>Reajustar todas as tipologias (%)<input inputMode="decimal" placeholder="ex.: 3" value={pctTipo} onChange={(e) => setPctTipo(e.target.value)} /></label>
        <div className="botoes"><button className="botao" onClick={reajustarTipologias}>Aplicar às tipologias</button></div>
      </div>

      <h5>Preço por unidade</h5>
      <div className="grade-campos filtros-precos">
        <label>Unidades<input placeholder="ex.: 1302, 1402" value={filtro.busca} onChange={(e) => setFiltro({ ...filtro, busca: e.target.value })} /></label>
        <label>Tipologia<select value={filtro.tipo} onChange={(e) => setFiltro({ ...filtro, tipo: e.target.value })}><option value="">Todas</option>{tipos.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <label>Tabela<select value={filtro.tabela} onChange={(e) => setFiltro({ ...filtro, tabela: e.target.value })}><option value="">Todas</option>{tabelas.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <label>Situação<select value={filtro.status} onChange={(e) => setFiltro({ ...filtro, status: e.target.value })}><option value="">Todas</option>{statusUsados.map((s) => <option key={s} value={s}>{rotuloStatus(s as Status)}</option>)}</select></label>
        <label>Andar de<input inputMode="numeric" value={filtro.andarDe} onChange={(e) => setFiltro({ ...filtro, andarDe: e.target.value })} /></label>
        <label>até<input inputMode="numeric" value={filtro.andarAte} onChange={(e) => setFiltro({ ...filtro, andarAte: e.target.value })} /></label>
      </div>

      <div className="acoes-precos">
        <strong>{sel.size} selecionada(s)</strong>
        <label>Reajustar (%)<input inputMode="decimal" placeholder="ex.: 3 ou -2,5" value={pctUn} onChange={(e) => setPctUn(e.target.value)} /></label>
        <button className="botao" disabled={!sel.size} onClick={aplicarPct}>Aplicar reajuste</button>
        <label>Definir preço (R$)<input inputMode="decimal" placeholder="ex.: 850.000,00" value={valorUn} onChange={(e) => setValorUn(e.target.value)} /></label>
        <button className="botao" disabled={!sel.size} onClick={definirValor}>Definir preço</button>
        <button className="botao" disabled={!sel.size} onClick={() => alterarSel(() => 1)}>Voltar ao preço da tabela</button>
        {sel.size > 0 && <button className="mini" onClick={() => setSel(new Set())}>limpar seleção</button>}
      </div>

      <div className="tabela-rolagem precos-rolagem">
        <table className="tabela">
          <thead><tr>
            <th><input type="checkbox" checked={todasVisiveisMarcadas} onChange={marcarVisiveis} aria-label="Selecionar as unidades da lista" /></th>
            <th>Unidade</th><th>Andar</th><th>Tipologia</th><th>Tabela</th><th>Situação</th><th className="dir">Área (m²)</th><th className="dir">Ajuste</th>
            <th className="dir">Preço atual</th><th className="dir">Novo preço</th><th className="dir">Variação</th>
          </tr></thead>
          <tbody>
            {visiveis.map((u) => {
              const a = precoAtual(u), n = precoNovo(u), aj = ajusteDe(u);
              return (
                <tr key={u.id} className={sel.has(u.id) ? 'selecionada' : ''}>
                  <td><input type="checkbox" checked={sel.has(u.id)} onChange={() => setSel((s) => { const x = new Set(s); if (x.has(u.id)) x.delete(u.id); else x.add(u.id); return x; })} aria-label={`Selecionar ${u.numero}`} /></td>
                  <td><strong>{u.numero}</strong></td><td>{u.andar != null ? `${u.andar}º` : '-'}</td><td>{u.tipo}</td><td>{u.tabela}</td><td>{rotuloStatus(u.status as Status)}</td>
                  <td className="dir mono">{u.area.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}</td>
                  <td className="dir mono">{Math.abs(aj - 1) < 1e-9 ? '—' : pctTxt(aj - 1)}</td>
                  <td className="dir mono">{fmtReal(a)}</td>
                  <td className={`dir mono ${Math.abs(n - a) > 0.005 ? 'mudou' : ''}`}>{fmtReal(n)}</td>
                  <td className="dir mono">{Math.abs(n - a) > 0.005 ? pctTxt(n / a - 1) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="resumo-precos">
        <span>Todas as unidades: {fmtReal(vgvAtual)}{pendente && <> → <strong>{fmtReal(vgvNovo)}</strong> ({pctTxt(vgvNovo / vgvAtual - 1)})</>}</span>
        <span>Disponíveis: {fmtReal(dispAtual)}{pendente && <> → <strong>{fmtReal(dispNovo)}</strong></>}</span>
      </div>
      {pendente && <label className="descricao-precos">Motivo (opcional, fica no histórico)<input value={descricao} placeholder="ex.: reajuste de dezembro" onChange={(e) => setDescricao(e.target.value)} /></label>}
      <div className="botoes">
        <button className="botao principal" disabled={!pendente || salvando} onClick={salvar}>{salvando ? 'Salvando…' : `Salvar preços${mudados.length ? ` (${mudados.length} unidade${mudados.length > 1 ? 's' : ''})` : ''}`}</button>
        {pendente && <button className="botao" disabled={salvando} onClick={() => void carregar()}>Descartar</button>}
      </div>
      {msg && <p className={msg.ok ? 'ok' : 'erro'}>{msg.t}</p>}

      {historico.length > 0 && (
        <details className="historico-precos">
          <summary>Últimas alterações de preço</summary>
          <ul className="lista-simples">{historico.map((h) => <li key={h.id}>{new Date(h.feita_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} — {h.descricao}{h.feita_por ? ` (${h.feita_por})` : ''}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
