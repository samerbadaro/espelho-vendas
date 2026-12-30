// Funções de uma incorporadora: uma chave para cada uma, na empresa inteira ou só num empreendimento.
import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { apiConsole, nomePlano, type Papel, type Resumo } from './dados';

type Estado = 'ligada' | 'desligada' | 'parte';

export function Funcoes({ incorporadoraId, papel, resumo, recarregar }: { incorporadoraId: string; papel: Papel; resumo: Resumo | null; recarregar: () => Promise<void> }) {
  const [alvo, setAlvo] = useState<string | null>(null); // nulo = empresa inteira
  const [erro, setErro] = useState(''); const [ocupado, setOcupado] = useState('');
  if (!resumo) return <div className="cartao"><h3>Funções</h3><p>Carregando o sistema…</p></div>;
  const inc = resumo.incorporadoras.find((i) => i.id === incorporadoraId);
  if (!inc) return null;
  const emps = resumo.empreendimentos.filter((e) => e.incorporadora_id === incorporadoraId);
  const emp = emps.find((e) => e.id === alvo) ?? null;
  const escopo = emp?.id ?? null;
  const admin = papel === 'admin';
  const modulos = resumo.modulos.filter((m) => !emp || m.nivel === 'empreendimento');
  const nome = (codigo: string) => resumo.modulos.find((m) => m.codigo === codigo)?.nome ?? codigo;
  const ajuste = (cod: string, e: string | null) => resumo.ajustes.find((a) => a.incorporadora_id === incorporadoraId && (a.empreendimento_id ?? null) === e && a.modulo === cod);
  const doPlano = (cod: string): boolean => {
    const m = resumo.modulos.find((x) => x.codigo === cod);
    const ligada = ajuste(cod, null)?.ligado ?? !!resumo.planos.find((p) => p.codigo === inc.plano_padrao)?.modulos.includes(cod);
    return ligada && (!m?.depende || doPlano(m.depende));
  };
  const estado = (m: Resumo['modulos'][number]): Estado => {
    if (m.nivel === 'incorporadora') return inc.modulos.includes(m.codigo) ? 'ligada' : 'desligada';
    if (emp) return emp.modulos.includes(m.codigo) ? 'ligada' : 'desligada';
    if (!emps.length) return doPlano(m.codigo) ? 'ligada' : 'desligada'; // vale para o primeiro empreendimento que ela criar
    const n = emps.filter((e) => e.modulos.includes(m.codigo)).length;
    return n === emps.length ? 'ligada' : n ? 'parte' : 'desligada';
  };
  const mudar = async (codigo: string, ligado: boolean | null) => {
    setErro(''); setOcupado(codigo);
    const r = await apiConsole('modulo', { incorporadora_id: incorporadoraId, empreendimento_id: escopo, modulo: codigo, ligado });
    if (r.erro) setErro(r.erro);
    await recarregar(); setOcupado('');
  };
  const estados = new Map(modulos.map((m) => [m.codigo, estado(m)]));
  const ligadas = [...estados.values()].filter((e) => e !== 'desligada').length;
  const grupos = [...new Set(modulos.map((m) => m.grupo))];

  return (
    <div className="cartao">
      <div className="cs-topo"><h3>Funções</h3><span>{ligadas} de {modulos.length} ligadas</span></div>
      <p className="dica">Desligar tira a função das telas da empresa, inclusive para o administrador dela. Nada é apagado: ao religar, tudo volta.</p>
      <div className="cs-filtros" role="group" aria-label="Onde vale">
        <button type="button" className={!emp ? 'ativo' : ''} aria-pressed={!emp} onClick={() => setAlvo(null)}>Empresa inteira</button>
        {emps.map((e) => <button type="button" key={e.id} className={emp?.id === e.id ? 'ativo' : ''} aria-pressed={emp?.id === e.id} onClick={() => setAlvo(e.id)}>{e.nome}</button>)}
      </div>
      <p className="dica">{emp
        ? `Vale só para ${emp.nome}. O que você não mudar segue a empresa e o plano ${nomePlano(emp.plano)}.`
        : 'Vale para todos os empreendimentos da empresa, inclusive os que ainda vão ser criados. Uma mudança aqui substitui a de cada empreendimento.'}</p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {grupos.map((g) => (
        <section key={g} className="cs-funcoes">
          <h4>{g}</h4>
          <div className="cs-funcoes-lista">
            {modulos.filter((m) => m.grupo === g).map((m) => {
              const est = estados.get(m.codigo)!;
              const falta = m.depende && estados.get(m.depende) === 'desligada' ? m.depende : null;
              const mudada = !!ajuste(m.codigo, escopo);
              const internos = (emp ? [emp] : emps).filter((e) => e.desligados_pela_empresa?.includes(m.codigo));
              return (
                <div key={m.codigo} className="cs-funcao">
                  <label className={`interruptor${falta || !admin ? ' desativado' : ''}`}>
                    <input type="checkbox" role="switch" checked={est !== 'desligada'} disabled={!admin || !!falta || !!ocupado}
                      onChange={() => void mudar(m.codigo, est !== 'ligada')} />
                    <span className={`trilho${est === 'parte' ? ' cs-parte' : ''}`} aria-hidden="true" />
                    <span><strong>{m.nome}</strong>{ocupado === m.codigo && <small> Salvando…</small>}<br />
                      <span className="sub">{falta ? `Para usar, ligue antes “${nome(falta)}”.` : m.descricao}</span></span>
                  </label>
                  {est === 'parte' && <p className="cs-nota">Ligada em {emps.filter((e) => e.modulos.includes(m.codigo)).map((e) => e.nome).join(', ')}. Clique para ligar em todos.</p>}
                  {!!internos.length && <p className="cs-nota">Liberada aqui, mas desligada dentro do painel da empresa{emp ? '' : ` (${internos.map((e) => e.nome).join(', ')})`}.
                    {admin && <button type="button" className="botao-link" disabled={!!ocupado} onClick={() => void mudar(m.codigo, true)}>Ligar lá também</button>}</p>}
                  {mudada && admin && <button type="button" className="botao-link cs-voltar" disabled={!!ocupado} onClick={() => void mudar(m.codigo, null)}>
                    <RotateCcw size={12} /> {emp ? 'Voltar a seguir a empresa' : 'Voltar ao plano'}</button>}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
