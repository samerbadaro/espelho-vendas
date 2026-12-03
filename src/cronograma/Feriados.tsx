import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../dados';
import { useDialogos } from '../ui';
import { ir } from '../util';
import type { Feriado } from './dados';

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** /painel/gestao/feriados — nacionais (prontos) e locais (cadastrados pelo administrador), usados para contar dias úteis. */
export function Feriados() {
  const { avisar, confirmar } = useDialogos();
  const [lista, setLista] = useState<Feriado[] | null>(null);
  const [ano, setAno] = useState(new Date().getFullYear());
  const [novo, setNovo] = useState({ data: '', nome: '', cidade: '' });
  const carregar = useCallback(async () => {
    const { data } = await supabase.from('feriados').select('id, data, nome, cidade').order('data');
    setLista((data as Feriado[]) ?? []);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);
  async function incluir() {
    if (!novo.data || novo.nome.trim().length < 2 || novo.cidade.trim().length < 2) { avisar('Informe a data, o nome e a cidade do feriado local.', 'erro'); return; }
    const { error } = await supabase.from('feriados').insert({ data: novo.data, nome: novo.nome.trim(), cidade: novo.cidade.trim() });
    if (error) { avisar(error.message.includes('duplicate') ? 'Esse feriado já está cadastrado para essa cidade.' : 'Não foi possível salvar.', 'erro'); return; }
    setNovo({ data: '', nome: '', cidade: novo.cidade }); carregar();
  }
  async function excluir(f: Feriado) {
    if (!(await confirmar({ titulo: 'Excluir este feriado?', texto: `${br(f.data)} — ${f.nome} (${f.cidade}).`, confirmar: 'Excluir', perigo: true }))) return;
    await supabase.from('feriados').delete().eq('id', f.id); carregar();
  }
  const doAno = (lista ?? []).filter((f) => f.data.startsWith(String(ano)));
  const anos = [...new Set((lista ?? []).map((f) => Number(f.data.slice(0, 4))))].sort();
  return (
    <section className="secao">
      <a className="voltar" href="/painel/gestao" onClick={(e) => { e.preventDefault(); history.length > 1 ? history.back() : ir('/painel/gestao'); }}><ArrowLeft size={16} /> Voltar</a>
      <div className="secao-topo"><div><h2>Feriados</h2><p className="sub">Dias que não contam como dias úteis no cronograma. Os nacionais já vêm cadastrados (até 2035); os locais valem para os projetos daquela cidade.</p></div></div>
      <div className="cartao">
        <h3>Incluir feriado local</h3>
        <div className="grade-campos">
          <label>Data<input type="date" value={novo.data} onChange={(e) => setNovo({ ...novo, data: e.target.value })} /></label>
          <label>Nome<input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} placeholder="Ex.: Aniversário da cidade" /></label>
          <label>Cidade (igual ao cadastro do projeto)<input value={novo.cidade} onChange={(e) => setNovo({ ...novo, cidade: e.target.value })} placeholder="Ex.: Rio Verde" /></label>
        </div>
        <div className="dialogo-acoes"><button className="botao principal" onClick={incluir}><Plus size={16} /> Incluir</button></div>
      </div>
      <div className="filtros-status" role="group" aria-label="Ano">{anos.map((a) => <button key={a} className={a === ano ? 'ativo' : ''} onClick={() => setAno(a)}>{a}</button>)}</div>
      {lista == null ? <p className="sub">Carregando…</p> : (
        <table className="tabela">
          <thead><tr><th>Data</th><th>Dia</th><th>Feriado</th><th>Abrangência</th><th /></tr></thead>
          <tbody>{doAno.map((f) => (
            <tr key={f.id}><td>{br(f.data)}</td><td>{DIAS[new Date(`${f.data}T12:00:00`).getDay()]}</td><td>{f.nome}</td><td>{f.cidade ?? 'Nacional'}</td>
              <td>{f.cidade && <button className="icone-botao" aria-label={`Excluir ${f.nome}`} onClick={() => excluir(f)}><Trash2 size={15} /></button>}</td></tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}
