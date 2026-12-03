import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../dados';
import { useDialogos } from '../ui';
import { chamarApi } from '../util';
import { GraficoLinhas } from './graficos';
import { mesCurto, mesLongo, somarMeses, numero, pct, real, paraInputMes, deInputMes, mesAtual } from './formatos';
import { comVariacao, fatorAcumulado, acumulados, numeroIndice, type LinhaIndice } from './indicesCalc';

type Fonte = {
  codigo: string; nome: string; fonte: string; unidade: string; descricao: string | null; ordem: number;
  ultima_consulta: string | null; ultimo_ok: string | null; ultimo_erro: string | null;
};

/** Consulta o SGS do Banco Central pelo navegador (janelas de até 10 anos). */
async function buscarSgsNoNavegador(serie: string, desde: string) {
  const fmt = (m: string) => `01/${m.slice(5, 7)}/${m.slice(0, 4)}`;
  const saida: { mes: string; variacao: number }[] = [];
  const hoje = mesAtual();
  for (let ini = desde; ini <= hoje; ini = somarMeses(ini, 120)) {
    const fim = somarMeses(ini, 119) < hoje ? somarMeses(ini, 119) : hoje;
    const r = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${serie}/dados?formato=json&dataInicial=${fmt(ini)}&dataFinal=${fmt(fim).replace(/^01/, '28')}`);
    if (r.status === 404) continue;
    if (!r.ok) throw new Error(String(r.status));
    for (const d of (await r.json()) as { data: string; valor: string }[]) {
      const [, mm, aaaa] = d.data.split('/');
      const v = Number(String(d.valor).replace(',', '.'));
      if (mm && aaaa && Number.isFinite(v)) saida.push({ mes: `${aaaa}-${mm}-01`, variacao: v });
    }
  }
  return saida;
}

const dataHora = (s: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const PERIODOS = [{ k: 12, r: '12 meses' }, { k: 36, r: '3 anos' }, { k: 60, r: '5 anos' }, { k: 120, r: '10 anos' }, { k: 0, r: 'Tudo' }];

/** Relatórios › Índices: histórico dos índices de mercado, atualizados sozinhos pelo servidor. */
export function Indices({ admin }: { admin: boolean }) {
  const { avisar } = useDialogos();
  const [fontes, setFontes] = useState<Fonte[] | null>(null);
  const [sel, setSel] = useState('incc_di');
  const [linhas, setLinhas] = useState<LinhaIndice[] | null>(null);
  const [periodo, setPeriodo] = useState(36);
  const [atualizando, setAtualizando] = useState(false);
  const [calc, setCalc] = useState({ valor: '100000', de: '', ate: '' });
  const [manual, setManual] = useState<{ mes: string; numero: string } | null>(null);

  const carregarFontes = useCallback(async () => {
    const { data } = await supabase.from('indices_fontes').select('*').eq('ativo', true).order('ordem');
    setFontes((data as Fonte[]) ?? []);
  }, []);
  const carregarLinhas = useCallback(async (codigo: string) => {
    setLinhas(null);
    const { data } = await supabase.from('indices').select('mes, variacao, valor').eq('codigo', codigo).order('mes', { ascending: false }).limit(1000);
    setLinhas(comVariacao(((data as LinhaIndice[]) ?? []).map((l) => ({ ...l, variacao: l.variacao == null ? null : Number(l.variacao), valor: l.valor == null ? null : Number(l.valor) }))));
  }, []);
  useEffect(() => { carregarFontes(); }, [carregarFontes]);
  useEffect(() => { carregarLinhas(sel); }, [sel, carregarLinhas]);

  const fonte = fontes?.find((f) => f.codigo === sel);
  const emValor = fonte?.unidade !== '%';
  const ultimo = linhas && linhas.length ? linhas[linhas.length - 1] : null;
  const acum = ultimo ? acumulados(linhas!, ultimo.mes) : null;

  useEffect(() => {
    if (ultimo && !calc.de) setCalc((c) => ({ ...c, de: somarMeses(ultimo.mes, -11), ate: ultimo.mes }));
  }, [ultimo]); // eslint-disable-line react-hooks/exhaustive-deps

  const visiveis = useMemo(() => {
    if (!linhas) return [];
    return periodo ? linhas.slice(-periodo) : linhas;
  }, [linhas, periodo]);
  const serieGrafico = useMemo(() => {
    if (emValor) return visiveis.map((l) => l.valor);
    return numeroIndice(visiveis).map((x) => x.indice);
  }, [visiveis, emValor]);

  const fatorCalc = useMemo(() => {
    if (!linhas || !calc.de || !calc.ate) return null;
    if (emValor) {
      const ini = linhas.find((l) => l.mes === somarMeses(calc.de, -1)) ?? linhas.find((l) => l.mes === calc.de);
      const fim = linhas.find((l) => l.mes === calc.ate);
      return ini?.valor && fim?.valor ? fim.valor / ini.valor : null;
    }
    return fatorAcumulado(linhas, calc.de, calc.ate);
  }, [linhas, calc.de, calc.ate, emValor]);
  const valorCalc = Number(calc.valor.replace(/\./g, '').replace(',', '.')) || 0;

  async function atualizarAgora() {
    setAtualizando(true);
    const r = await chamarApi('/api/indices/atualizar', {});
    if (r.erro) { setAtualizando(false); avisar(r.erro, 'erro'); return; }
    // reserva: o que o servidor não conseguiu no Banco Central, o navegador busca e grava
    const { data: fs } = await supabase.from('indices_fontes').select('codigo, fonte, serie, ultimo_ok, ultimo_erro').eq('ativo', true);
    for (const f of (fs ?? []) as { codigo: string; fonte: string; serie: string | null; ultimo_ok: string | null; ultimo_erro: string | null }[]) {
      if (f.fonte !== 'bcb' || !f.serie || !f.ultimo_erro) continue;
      try {
        const linhas = await buscarSgsNoNavegador(f.serie, f.ultimo_ok ? somarMeses(mesAtual(), -6) : '2000-01-01');
        await supabase.rpc('salvar_indices_lote', { p_codigo: f.codigo, p_linhas: linhas, p_erro: linhas.length ? null : 'Nenhum dado retornado pelo Banco Central.' });
      } catch {
        await supabase.rpc('salvar_indices_lote', { p_codigo: f.codigo, p_linhas: [], p_erro: 'O Banco Central não respondeu nem pelo servidor nem pelo navegador. Tente mais tarde ou lance o mês à mão.' });
      }
    }
    setAtualizando(false);
    await carregarFontes(); await carregarLinhas(sel);
    avisar('Índices atualizados.');
  }
  async function salvarManual() {
    if (!manual) return;
    const n = Number(manual.numero.replace(/\./g, '').replace(',', '.'));
    if (!manual.mes || !Number.isFinite(n)) { avisar('Informe o mês e o valor.', 'erro'); return; }
    const { error } = await supabase.rpc('salvar_indice_manual', { p_codigo: sel, p_mes: manual.mes, p_variacao: emValor ? null : n, p_valor: emValor ? n : null });
    if (error) { avisar('Não foi possível salvar o índice.', 'erro'); return; }
    setManual(null); await carregarLinhas(sel); avisar('Índice salvo.');
  }

  const comErro = fontes?.filter((f) => f.ultimo_erro) ?? [];
  const ultimaAtualizacao = fontes?.reduce<string | null>((a, f) => (f.ultimo_ok && (!a || f.ultimo_ok > a) ? f.ultimo_ok : a), null);

  return (
    <section className="secao">
      <div className="secao-topo">
        <div>
          <h2>Índices</h2>
          <p className="sub">Índices do mercado de incorporação e construção, atualizados automaticamente. Última atualização: {dataHora(ultimaAtualizacao ?? null)}.</p>
        </div>
        {admin && <button className="botao" onClick={atualizarAgora} disabled={atualizando}><RefreshCw size={16} /> {atualizando ? 'Atualizando…' : 'Atualizar agora'}</button>}
      </div>

      {comErro.length > 0 && (
        <div className="alerta-indices" role="status">
          <AlertTriangle size={18} />
          <div>
            <strong>{comErro.length === 1 ? 'Um índice não foi atualizado' : `${comErro.length} índices não foram atualizados`} na última consulta</strong>
            {comErro.map((f) => <p key={f.codigo}>{f.nome}: {f.ultimo_erro} (consulta em {dataHora(f.ultima_consulta)}; último dado bom em {dataHora(f.ultimo_ok)})</p>)}
          </div>
        </div>
      )}

      <div className="filtros-status" role="group" aria-label="Escolher o índice">
        {fontes?.map((f) => <button key={f.codigo} className={f.codigo === sel ? 'ativo' : ''} onClick={() => setSel(f.codigo)}>{f.nome}{f.ultimo_erro ? ' ⚠' : ''}</button>)}
      </div>

      {fonte && (
        <>
          <div className="kpis">
            <div className="kpi"><span className="kpi-rotulo">Último mês</span><span className="kpi-valor">{ultimo ? (emValor ? real(ultimo.valor, 2) : pct(ultimo.variacao)) : '—'}</span><span className="kpi-detalhe">{ultimo ? mesLongo(ultimo.mes) : 'sem dados ainda'}{emValor && ultimo?.variacao != null ? ` · ${pct(ultimo.variacao)} no mês` : ''}</span></div>
            <div className="kpi"><span className="kpi-rotulo">Acumulado no ano</span><span className="kpi-valor">{pct(acum?.ano)}</span><span className="kpi-detalhe">{ultimo ? `jan a ${mesCurto(ultimo.mes)}` : ''}</span></div>
            <div className="kpi"><span className="kpi-rotulo">Em 12 meses</span><span className="kpi-valor">{pct(acum?.dozeMeses)}</span><span className="kpi-detalhe">{ultimo ? `${mesCurto(somarMeses(ultimo.mes, -11))} a ${mesCurto(ultimo.mes)}` : ''}</span></div>
            <div className="kpi">
              <span className="kpi-rotulo">Situação</span>
              <span className="kpi-detalhe indice-situacao">{fonte.ultimo_erro ? <><AlertTriangle size={14} /> Falhou na última consulta</> : <><CheckCircle2 size={14} /> Em dia</>}</span>
              <span className="kpi-detalhe">{fonte.descricao}</span>
              <span className="kpi-detalhe">Consultado em {dataHora(fonte.ultima_consulta)}</span>
            </div>
          </div>

          <div className="cartao" style={{ marginTop: 16 }}>
            <div className="cartao-topo">
              <h3>{emValor ? `${fonte.nome} em R$/m²` : `${fonte.nome}: número-índice (início do período = 100)`}</h3>
              <div className="filtros-status" role="group" aria-label="Período do gráfico" style={{ margin: 0 }}>
                {PERIODOS.map((p) => <button key={p.k} className={p.k === periodo ? 'ativo' : ''} onClick={() => setPeriodo(p.k)}>{p.r}</button>)}
              </div>
            </div>
            {linhas == null ? <p className="sub">Carregando…</p> : (
              <GraficoLinhas rotulo={`Evolução do ${fonte.nome}`} rotulos={visiveis.map((l) => mesCurto(l.mes))}
                series={[{ nome: fonte.nome, valores: serieGrafico }]} formato={(v) => numero(v, emValor ? 0 : 1)} detalhe={(v) => (emValor ? real(v, 2) : numero(v, 2))} />
            )}
          </div>

          <div className="indices-grade">
            <div className="cartao">
              <h3>Calculadora de correção</h3>
              <div className="grade-campos">
                <label>Valor (R$)<input inputMode="decimal" value={calc.valor} onChange={(e) => setCalc({ ...calc, valor: e.target.value })} /></label>
                <label>De (mês)<input type="month" value={paraInputMes(calc.de)} onChange={(e) => setCalc({ ...calc, de: deInputMes(e.target.value) })} /></label>
                <label>Até (mês)<input type="month" value={paraInputMes(calc.ate)} onChange={(e) => setCalc({ ...calc, ate: deInputMes(e.target.value) })} /></label>
              </div>
              {fatorCalc == null ? <p className="sub">Faltam dados do {fonte.nome} nesse período.</p> : (
                <p className="resultado-calc">
                  <strong>{real(valorCalc * fatorCalc, 2)}</strong>
                  <span>fator {numero(fatorCalc, 6)} · {pct((fatorCalc - 1) * 100)} de {mesCurto(calc.de)} a {mesCurto(calc.ate)} (meses inclusive)</span>
                </p>
              )}
              {admin && (
                <div className="indice-manual">
                  {!manual ? <button className="botao" onClick={() => setManual({ mes: mesAtual(), numero: '' })}>Lançar valor manualmente</button> : (
                    <div className="grade-campos">
                      <label>Mês<input type="month" value={paraInputMes(manual.mes)} onChange={(e) => setManual({ ...manual, mes: deInputMes(e.target.value) })} /></label>
                      <label>{emValor ? 'Valor (R$/m²)' : 'Variação no mês (%)'}<input inputMode="decimal" value={manual.numero} onChange={(e) => setManual({ ...manual, numero: e.target.value })} /></label>
                      <div className="dialogo-acoes"><button className="botao" onClick={() => setManual(null)}>Cancelar</button><button className="botao principal" onClick={salvarManual}>Salvar</button></div>
                    </div>
                  )}
                  <p className="sub">Use só se a fonte automática falhar. A próxima atualização automática substitui o valor lançado.</p>
                </div>
              )}
            </div>
            <div className="cartao">
              <h3>Mês a mês</h3>
              <div className="tabela-rolagem">
                <table className="tabela compacta">
                  <thead><tr><th>Mês</th>{emValor && <th className="num">R$/m²</th>}<th className="num">No mês</th><th className="num">No ano</th><th className="num">12 meses</th></tr></thead>
                  <tbody>
                    {[...visiveis].reverse().map((l) => {
                      const a = acumulados(linhas!, l.mes);
                      return (
                        <tr key={l.mes}>
                          <td>{mesLongo(l.mes)}</td>
                          {emValor && <td className="num">{numero(l.valor, 2)}</td>}
                          <td className="num">{pct(l.variacao)}</td>
                          <td className="num">{pct(a.ano)}</td>
                          <td className="num">{pct(a.dozeMeses)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
