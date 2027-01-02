// Fila de envio automático para a D4Sign (migração 082), no topo do painel de Assinaturas.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronsUp, Clock, X } from 'lucide-react';
import { supabase } from '../dados';
import { ir } from '../util';
import { useDialogos } from '../ui';
import { preverFila, textoPrevisao, type SituacaoFila } from './filaD4';

export function FilaEnvio({ admin, aoSair }: { admin: boolean; aoSair: () => void }) {
  const { avisar, confirmar } = useDialogos();
  const [s, setS] = useState<SituacaoFila | null>(null);
  const [cfg, setCfg] = useState<{ limite: string; inicio: string; fim: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const antes = useRef(0);
  const aoSairRef = useRef(aoSair); aoSairRef.current = aoSair;

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc('fila_d4sign_situacao');
    if (error || !data) return;
    const nova = data as SituacaoFila;
    if (nova.itens.length < antes.current) aoSairRef.current(); // alguém saiu da fila: o quadro muda de coluna
    antes.current = nova.itens.length;
    setS(nova);
  }, []);
  useEffect(() => { carregar(); const t = setInterval(carregar, 30_000); return () => clearInterval(t); }, [carregar]);
  if (!s) return null;

  const mudar = async (envelope: string, acao: 'tirar' | 'frente', enviando = false) => {
    if (enviando && !(await confirmar({ titulo: 'Cancelar este envio?', texto: 'O envio para no ponto em que está e ninguém recebe o convite para assinar. O envelope continua montado na tela do contrato.', confirmar: 'Cancelar envio' }))) return;
    setOcupado(true);
    const { error } = await supabase.rpc('fila_d4sign_mudar', { p_envelope: envelope, p_acao: acao });
    setOcupado(false);
    if (error) avisar(error.message.includes('ENVIO_NO_FIM') ? 'O convite aos assinantes já está saindo: não dá mais para cancelar por aqui.' : 'Não deu para mudar: o envio já começou ou terminou.', 'erro');
    else avisar(enviando ? 'Envio cancelado. O envelope continua montado na tela do contrato.' : acao === 'tirar' ? 'Envelope fora da fila. Ele continua montado na tela do contrato.' : 'Envelope passado para a frente.');
    carregar();
  };
  const configurar = async (pausada: boolean) => {
    const c = cfg ?? { limite: String(s.config.limite_hora), inicio: String(s.config.hora_inicio), fim: String(s.config.hora_fim) };
    const [l, i, f] = [c.limite, c.inicio, c.fim].map(Number);
    if (![l, i, f].every(Number.isInteger) || l < 5 || l > 1000 || i < 0 || i > 23 || f > 24 || f <= i) { avisar('Confira: o limite é de 5 a 1000 chamadas, e o fim do horário vem depois do início.', 'erro'); return; }
    setOcupado(true);
    const { error } = await supabase.rpc('fila_d4sign_configurar', { p_limite: l, p_inicio: i, p_fim: f, p_pausada: pausada });
    setOcupado(false);
    if (error) { avisar('Não foi possível salvar.', 'erro'); return; }
    avisar(pausada !== s.config.pausada ? (pausada ? 'Fila pausada.' : 'Fila retomada.') : 'Configuração da fila salva.');
    setCfg(null); carregar();
  };

  const prev = preverFila(s);
  const esperando = s.itens.filter((i) => i.situacao !== 'erro').length;
  let pos = 0;
  return (
    <div className="cartao fila-envio">
      <div className="cartao-topo">
        <div>
          <h3>Fila de envio</h3>
          <p className="sub">{esperando ? `${esperando} contrato(s) esperando` : 'Nenhum contrato esperando'} · {s.chamadas.length} de {s.config.limite_hora} chamadas da D4Sign usadas na última hora · envio automático das {s.config.hora_inicio}h às {s.config.hora_fim}h</p>
        </div>
        {s.config.pausada ? <span className="selo sp-pendente_correcao">Pausada</span> : esperando > 0 && <span className="selo sp-em_analise"><Clock size={12} /> Enviando sozinha</span>}
      </div>
      {s.itens.length > 0 && (
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead><tr><th>Posição</th><th>Unidade</th><th>Cliente</th><th>Previsão</th><th /></tr></thead>
            <tbody>
              {s.itens.map((i) => {
                if (i.situacao !== 'erro') pos++;
                return (
                  <tr key={i.envelope}>
                    <td>{i.situacao === 'erro' ? '—' : `${pos}º`}</td>
                    <td className="mono">{i.unidade ?? '—'}</td>
                    <td>{i.proposta ? <a href={`/painel/contratos/${i.proposta}`} onClick={(e) => { e.preventDefault(); ir(`/painel/contratos/${i.proposta}`); }}>{i.cliente ?? '—'}</a> : i.cliente}</td>
                    <td>{i.situacao === 'erro' ? <span className="erro-texto">Não enviado: {i.erro}</span> : i.situacao === 'enviando' ? 'Enviando agora…' : textoPrevisao(prev.get(i.envelope))}</td>
                    <td className="ct-acoes">
                      {i.situacao === 'aguardando' && pos > 1 && <button type="button" className="botao pequeno" disabled={ocupado} onClick={() => mudar(i.envelope, 'frente')}><ChevronsUp size={14} /> Passar para a frente</button>}
                      <button type="button" className="botao pequeno" disabled={ocupado} onClick={() => mudar(i.envelope, 'tirar', i.situacao === 'enviando')}><X size={14} /> {i.situacao === 'enviando' ? 'Cancelar envio' : 'Tirar da fila'}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {admin && (
        <div className="acoes fila-config">
          {cfg ? (<>
            <label>Chamadas por hora<input type="number" min={5} max={1000} value={cfg.limite} onChange={(e) => setCfg({ ...cfg, limite: e.target.value })} /></label>
            <label>Enviar das (h)<input type="number" min={0} max={23} value={cfg.inicio} onChange={(e) => setCfg({ ...cfg, inicio: e.target.value })} /></label>
            <label>até as (h)<input type="number" min={1} max={24} value={cfg.fim} onChange={(e) => setCfg({ ...cfg, fim: e.target.value })} /></label>
            <button type="button" className="botao" disabled={ocupado} onClick={() => setCfg(null)}>Voltar</button>
            <button type="button" className="botao principal" disabled={ocupado} onClick={() => configurar(s.config.pausada)}>Salvar</button>
          </>) : (<>
            <button type="button" className="botao pequeno" disabled={ocupado} onClick={() => setCfg({ limite: String(s.config.limite_hora), inicio: String(s.config.hora_inicio), fim: String(s.config.hora_fim) })}>Limite e horário</button>
            <button type="button" className="botao pequeno" disabled={ocupado} onClick={() => configurar(!s.config.pausada)}>{s.config.pausada ? 'Retomar a fila' : 'Pausar a fila'}</button>
          </>)}
        </div>
      )}
    </div>
  );
}
