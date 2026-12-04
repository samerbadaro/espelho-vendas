// Tabela de vendas: resumo das tabelas (captações) e o PDF para enviar às imobiliárias.
import { useEffect, useState } from 'react';
import { FileDown } from 'lucide-react';
import { useDialogos } from './ui';
import type { Perfil } from './util';
import { carregarContexto, type Contexto } from './proposta/dadosProposta';
import { fmtMes, somarMeses } from './proposta/motor';

const pctTxt = (v: number) => `${(Math.round(v * 10000) / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

export function TabelaVendasPagina({ perfil }: { perfil: Perfil }) {
  const { avisar } = useDialogos();
  const [ctx, setCtx] = useState<Contexto | null>(null);
  const [erro, setErro] = useState('');
  const [gerando, setGerando] = useState('');
  useEffect(() => { carregarContexto().then((c) => ('erro' in c ? setErro(c.erro) : setCtx(c))); }, []);

  const pdf = async (soDisponiveis: boolean) => {
    setGerando(soDisponiveis ? 'disp' : 'todas');
    try { const { baixarTabelaVendas } = await import('./proposta/tabelaPdf'); await baixarTabelaVendas({ soDisponiveis }); }
    catch (e) { avisar(`Não foi possível gerar o PDF. ${(e as Error).message}`, 'erro'); }
    finally { setGerando(''); }
  };

  if (erro) return <section className="secao"><h2>Tabela de vendas</h2><p className="erro">{erro}</p></section>;
  if (!ctx) return <section className="secao"><p className="vazio">Carregando…</p></section>;
  const { cfg } = ctx;
  const nomes = Object.keys(cfg.tabelas).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  return (
    <section className="secao tabela-vendas">
      <div className="secao-topo">
        <div>
          <h2>Tabela de vendas</h2>
          <p className="sub">Mês da tabela {fmtMes(cfg.mesTabela)} · entrega {fmtMes(cfg.mesEntrega)}. Uma página por tabela, com preço, R$ por m2 e o valor de cada parcela por unidade.</p>
        </div>
        <div className="acoes-topo">
          <button className="botao principal" disabled={!!gerando} onClick={() => pdf(false)}><FileDown size={16} /> {gerando === 'todas' ? 'Gerando…' : 'Baixar PDF'}</button>
          <button className="botao" disabled={!!gerando} onClick={() => pdf(true)} title="Só as unidades disponíveis no espelho"><FileDown size={16} /> {gerando === 'disp' ? 'Gerando…' : 'PDF das disponíveis'}</button>
        </div>
      </div>
      {nomes.map((n) => {
        const us = ctx.unidades.filter((u) => u.tabela === n);
        const disp = us.filter((u) => u.status === 'disponivel').length;
        return (
          <div key={n} className="cartao">
            <h3>{n} <small className="sub">{us.length} unidade{us.length === 1 ? '' : 's'}, {disp} disponíve{disp === 1 ? 'l' : 'is'}</small></h3>
            <ul className="series-tabela">
              {cfg.tabelas[n].map((s, i) => {
                const ini = somarMeses(s.inicio.base === 'venda' ? cfg.mesTabela : cfg.mesEntrega, s.inicio.meses);
                return <li key={i}><strong>{s.rotulo}</strong> {pctTxt(s.percentual)} · {s.qtd > 1 ? `${s.qtd}×, a partir de ${fmtMes(ini)}` : fmtMes(ini)}</li>;
              })}
            </ul>
          </div>
        );
      })}
      {perfil.papel === 'admin' && <p className="dica">Para mudar percentuais, parcelas, mês da tabela ou entrega: Propostas › Parâmetros da proposta › Tabelas de venda.</p>}
    </section>
  );
}
