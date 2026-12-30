import { useFuncao } from './funcoes';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { supabase, formatarDataHora, rotuloStatus } from './dados';
import { useDialogos } from './ui';
import { FileSpreadsheet, BarChart3, FileArchive } from 'lucide-react';
import { zipSync } from 'fflate';
import { PixDaPasta, useConfigPix } from './PixSinal';
import {
  ir, chamarApi, soDigitos, formatarCPF, cpfValido, formatarCNPJ, cnpjValido, formatarTelefone, formatarData, formatarTamanho,
  ESTADOS_CIVIS, STATUS_PASTA, rotuloPasta, desistiu, temConjuge, ROTULO_DOC, REGIMES, ehSeparacao, conjugeNoContrato, type RegimeBens, type TipoPessoa,
  type EstadoCivil, type StatusPasta, type StatusDocumento, type Perfil,
} from './util';

interface PastaResumo {
  id: string; codigo: string; comprador_nome: string; comprador_cpf: string; status: StatusPasta; empresa_razao_social?: string | null;
  criada_em: string; imobiliaria_id: string; criado_por: string | null; criado_por_id: string | null;
  codigo_aprovacao: string | null; submetida_em: string | null;
  imobiliarias: { nome: string } | null; unidades_numeros: string | null; aprovada_sem_pix_em?: string | null;
}

const ehEquipe = (p: Perfil) => p.papel === 'admin' || p.papel === 'vendas';

// =====================================================================
// Lista de pastas
// =====================================================================
export function ListaPastas({ perfil }: { perfil: Perfil }) {
  const [pastas, setPastas] = useState<PastaResumo[] | null>(null);
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState<string[]>([]);   // vazio = todos
  const [imob, setImob] = useState('');
  const [erro, setErro] = useState('');
  const equipe = ehEquipe(perfil);
  const [aba, setAba] = useState<'submetidas' | 'todas' | 'canceladas'>(equipe ? 'submetidas' : 'todas');
  // canceladas e devolução de Pix ficam numa guia própria; “Todas as pastas” mostra só as ativas
  const inativa = (p: PastaResumo) => p.status === 'cancelada' || p.status === 'devolucao_pix';
  const naAba = (p: PastaResumo) => (aba === 'submetidas' ? !!p.codigo_aprovacao : aba === 'canceladas' ? inativa(p) : !inativa(p));
  const verCriador = equipe || perfil.papel === 'imobiliaria';
  const [corretores, setCorretores] = useState<Record<string, string>>({});
  /** Corretor responsável pela pasta (vazio quando ninguém foi atribuído). */
  const nomeCriador = (p: PastaResumo) => (p.criado_por_id ? corretores[p.criado_por_id] ?? '' : '');

  useEffect(() => {
    if (verCriador) supabase.from('perfis').select('user_id, email, nome').then(({ data }) => {
      const m: Record<string, string> = {};
      ((data as { user_id: string; email: string; nome: string | null }[]) ?? []).forEach((x) => { m[x.user_id] = x.nome || x.email; });
      setCorretores(m);
    });
  }, [verCriador]);

  useEffect(() => {
    supabase.from('pastas')
      .select('id, codigo, codigo_aprovacao, submetida_em, comprador_nome, comprador_cpf, empresa_razao_social, status, criada_em, imobiliaria_id, criado_por, criado_por_id, imobiliarias(nome), unidades_numeros, aprovada_sem_pix_em')
      .order('criada_em', { ascending: false })
      .then(({ data, error }) => {
        if (error) setErro('Não foi possível carregar as pastas. Recarregue a página.');
        setPastas((data as unknown as PastaResumo[]) ?? []);
      });
  }, []);

  const imobiliarias = useMemo(() => {
    const m = new Map<string, string>();
    (pastas ?? []).forEach((p) => p.imobiliarias && m.set(p.imobiliaria_id, p.imobiliarias.nome));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  }, [pastas]);

  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase();
    const d = soDigitos(busca);
    return (pastas ?? []).filter((p) =>
      naAba(p)
      && (!t || p.comprador_nome.toLowerCase().includes(t) || (p.empresa_razao_social ?? '').toLowerCase().includes(t) || p.codigo.toLowerCase().includes(t)
                || (p.codigo_aprovacao ?? '').toLowerCase().includes(t)
        || (d.length >= 3 && p.comprador_cpf.includes(d)) || (p.unidades_numeros ?? '').includes(t)
        || nomeCriador(p).toLowerCase().includes(t))
      && (!status.length || status.includes(p.status))
      && (!imob || p.imobiliaria_id === imob));
  }, [pastas, busca, status, imob, corretores, aba]);

  const [verResumo, setVerResumo] = useState(false);

  const exportar = () => {
    const cab = ['Pasta', 'Aprovação (PA)', 'Cliente', 'Corretor', 'Imobiliária', 'Unidade', 'Status', 'Data de criação', 'Data de submissão'];
    const linhas = filtradas.map((p) => [
      p.codigo, p.codigo_aprovacao ?? '', p.comprador_nome, nomeCriador(p), p.imobiliarias?.nome ?? '',
      p.unidades_numeros ?? '', rotuloDa(p), formatarData(p.criada_em), p.submetida_em ? formatarData(p.submetida_em) : '',
    ]);
    const csv = [cab, ...linhas].map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pastas-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="secao">
      <div className="secao-topo">
        <h2>Pastas de compradores</h2>
        <div className="botoes">
          {verCriador && pastas && pastas.length > 0 && (
            <>
              <button className="botao" onClick={() => setVerResumo((v) => !v)} aria-pressed={verResumo}>
                <BarChart3 size={16} /> {verResumo ? 'Ocultar resumo' : equipe ? 'Resumo por imobiliária' : 'Resumo por corretor'}
              </button>
              <button className="botao" onClick={exportar} disabled={filtradas.length === 0}><FileSpreadsheet size={16} /> Exportar planilha</button>
            </>
          )}
          <button className="botao principal" onClick={() => ir('/painel/pastas/nova')}>Nova pasta</button>
        </div>
      </div>
      {verResumo && pastas && (
        <ResumoPastas pastas={pastas.filter((p) => naAba(p) && (!imob || p.imobiliaria_id === imob))}
          chave={(p) => (equipe ? p.imobiliarias?.nome ?? '—' : nomeCriador(p) || 'Sem corretor')}
          titulo={equipe ? 'Imobiliária' : 'Corretor'}
          escopo={aba === 'submetidas' ? 'pastas submetidas ao incorporador' : aba === 'canceladas' ? 'pastas canceladas e em devolução de Pix' : 'pastas ativas'} />
      )}
      {pastas && (equipe || pastas.some(inativa)) && (
        <div className="abas" role="tablist">
          {equipe && (
            <button role="tab" aria-selected={aba === 'submetidas'} className={aba === 'submetidas' ? 'ativa' : ''} onClick={() => setAba('submetidas')}>
              Submetidas ao incorporador <span className="contagem">{pastas.filter((p) => p.codigo_aprovacao).length}</span>
            </button>
          )}
          <button role="tab" aria-selected={aba === 'todas'} className={aba === 'todas' ? 'ativa' : ''} onClick={() => setAba('todas')}>
            Todas as pastas <span className="contagem">{pastas.filter((p) => !inativa(p)).length}</span>
          </button>
          <button role="tab" aria-selected={aba === 'canceladas'} className={aba === 'canceladas' ? 'ativa' : ''} onClick={() => setAba('canceladas')}>
            Pasta cancelada e devolução Pix <span className="contagem">{pastas.filter(inativa).length}</span>
          </button>
        </div>
      )}
      <div className="filtros">
        <input type="search" placeholder={verCriador ? "Buscar por nome, CPF, código, unidade ou corretor" : "Buscar por nome, CPF, código ou unidade"} value={busca} onChange={(e) => setBusca(e.target.value)} />
        <FiltroStatus marcados={status} aoMudar={setStatus} />
        {equipe && (
          <select value={imob} onChange={(e) => setImob(e.target.value)} aria-label="Filtrar por imobiliária">
            <option value="">Todas as imobiliárias</option>
            {imobiliarias.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
          </select>
        )}
      </div>
      {erro && <p className="erro">{erro}</p>}
      {pastas === null ? <p className="vazio">Carregando…</p> : filtradas.length === 0 ? (
        <p className="vazio">{pastas.length === 0 ? 'Nenhuma pasta cadastrada ainda. Use “Nova pasta” para começar.' : aba === 'submetidas' && !busca && !status.length && !imob ? 'Nenhuma pasta foi submetida ao incorporador ainda.' : aba === 'canceladas' && !busca && !status.length && !imob ? 'Nenhuma pasta cancelada ou em devolução de Pix.' : 'Nenhuma pasta encontrada com esses filtros.'}</p>
      ) : (
        <table className="tabela">
          <thead>
            <tr>
              <th>Pasta</th><th>Aprovação</th><th>Comprador</th><th>CPF</th>
              {equipe && <th>Imobiliária</th>}
              {verCriador && <th>Corretor</th>}
              <th>Unidade</th><th>Status</th><th>Cadastro</th>
            </tr>
          </thead>
          <tbody>
            {filtradas.map((p) => (
              <tr key={p.id} onClick={() => ir(`/painel/pastas/${p.id}`)} tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && ir(`/painel/pastas/${p.id}`)}>
                <td className="mono" data-rotulo="Pasta">{p.codigo}</td>
                <td className="mono" data-rotulo="Aprovação">{p.codigo_aprovacao ?? '—'}</td>
                <td className="celula-titulo"><strong>{p.empresa_razao_social || p.comprador_nome}</strong>{p.empresa_razao_social && <small className="sub"> · rep. {p.comprador_nome}</small>}</td>
                <td className="nowrap" data-rotulo="CPF">{formatarCPF(p.comprador_cpf)}</td>
                {equipe && <td data-rotulo="Imobiliária">{p.imobiliarias?.nome}</td>}
                {verCriador && <td data-rotulo="Corretor">{nomeCriador(p) || <span className="pendente">Sem corretor</span>}</td>}
                <td data-rotulo="Unidade">{p.unidades_numeros ?? '—'}</td>
                <td><span className={`selo sp-${p.status}${p.aprovada_sem_pix_em ? ' sem-pix' : ''}`}>{rotuloDa(p)}</span></td>
                <td data-rotulo="Cadastro">{formatarData(p.criada_em)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// =====================================================================
// Detalhe / cadastro da pasta
// =====================================================================
interface Pasta {
  id: string; codigo: string; imobiliaria_id: string; unidade_id: string | null; status: StatusPasta;
  comprador_nome: string; comprador_cpf: string; comprador_nascimento: string | null;
  comprador_telefone: string | null; comprador_email: string | null; estado_civil: EstadoCivil;
  regime_bens: RegimeBens | '' | null; conjuge_participa: boolean;
  tipo_pessoa: TipoPessoa; empresa_razao_social: string | null; empresa_cnpj: string | null;
  conjuge_nome: string | null; conjuge_cpf: string | null; conjuge_nascimento: string | null;
  conjuge_telefone: string | null; conjuge_email: string | null; conjuge_profissao: string | null;
  comprador_profissao: string | null; observacoes: string | null; criado_por: string | null; criado_por_id?: string | null; criada_em: string;
  codigo_aprovacao: string | null; submetida_em: string | null; submetida_por: string | null;
  imobiliarias?: { nome: string } | null; unidades_numeros?: string | null;
  representante2?: Representante2 | null;
  desistencia_em?: string | null; desistencia_por?: string | null; desistencia_motivo?: string | null; status_antes_desistencia?: string | null;
  pix_devolvido_em?: string | null; pix_devolvido_por?: string | null; pix_devolucao_obs?: string | null;
  aprovada_sem_pix_em?: string | null; aprovada_sem_pix_por?: string | null; aprovada_sem_pix_motivo?: string | null;
}
/** Rótulo do status, com o caso “Aprovada sem Pix” (decisão do administrador). */
const rotuloDa = (p: { status: StatusPasta; aprovada_sem_pix_em?: string | null }) => (p.status === 'aprovada' && p.aprovada_sem_pix_em ? 'Aprovada sem Pix' : rotuloPasta(p.status));
/** 2º representante legal (só pessoa jurídica). */
interface Representante2 { nome: string; cpf: string; nascimento: string | null; telefone: string; email: string; profissao: string; estado_civil: EstadoCivil }
const REP2_VAZIO: Representante2 = { nome: '', cpf: '', nascimento: null, telefone: '', email: '', profissao: '', estado_civil: 'solteiro' };
type Form = Omit<Pasta, 'id' | 'codigo' | 'unidade_id' | 'status' | 'criado_por' | 'criado_por_id' | 'criada_em' | 'imobiliarias' | 'unidades_numeros' | 'codigo_aprovacao' | 'submetida_em' | 'submetida_por' | 'representante2'>;

const FORM_VAZIO: Form = {
  imobiliaria_id: '', comprador_nome: '', comprador_cpf: '', comprador_nascimento: null, comprador_telefone: '',
  comprador_email: '', comprador_profissao: '', estado_civil: 'solteiro', regime_bens: '', conjuge_participa: true, tipo_pessoa: 'pf', empresa_razao_social: '', empresa_cnpj: '', conjuge_nome: '', conjuge_cpf: '', conjuge_nascimento: null,
  conjuge_telefone: '', conjuge_email: '', conjuge_profissao: '', observacoes: '',
};

export function DetalhePasta({ id, perfil }: { id: string; perfil: Perfil }) {
  const nova = id === 'nova';
  const { config: cfgPix } = useConfigPix();
  const pixIntegrado = cfgPix?.pix_modo === 'integrado';
  const equipe = ehEquipe(perfil);
  const [pasta, setPasta] = useState<Pasta | null>(null);
  const [rep2, setRep2] = useState<Representante2 | null>(null);
  // Pasta criada a partir de um lead: já vem com nome, telefone e e-mail
  const [doLead] = useState<{ lead: string; nome: string | null; telefone: string | null; email: string | null; imobiliaria_id: string | null } | null>(() => {
    if (!nova) return null;
    try { const v = sessionStorage.getItem('lead-para-pasta'); sessionStorage.removeItem('lead-para-pasta'); return v ? JSON.parse(v) : null; } catch { return null; }
  });
  const [form, setForm] = useState<Form>(() => (doLead ? {
    ...FORM_VAZIO, comprador_nome: doLead.nome ?? '', comprador_telefone: doLead.telefone ?? '', comprador_email: doLead.email ?? '', imobiliaria_id: doLead.imobiliaria_id ?? '',
  } : FORM_VAZIO));
  const [editando, setEditando] = useState(nova);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [imobiliarias, setImobiliarias] = useState<{ id: string; nome: string }[]>([]);
  const [recarga, setRecarga] = useState(0);
  const gestor = perfil.papel === 'imobiliaria';
  const podeAtribuir = equipe || gestor;
  const [corretorNovo, setCorretorNovo] = useState('');
  const imobDaPasta = nova ? (equipe ? form.imobiliaria_id : perfil.imobiliaria_id ?? '') : pasta?.imobiliaria_id ?? '';
  const corretoresImob = useCorretoresDaImobiliaria(podeAtribuir ? imobDaPasta : '');

  const carregar = useCallback(async () => {
    if (nova) return;
    const { data, error } = await supabase.from('pastas').select('*, imobiliarias(nome)').eq('id', id).maybeSingle();
    if (error || !data) { setErro('Pasta não encontrada ou sem permissão de acesso.'); return; }
    setPasta(data as Pasta);
    const p = data as Pasta;
    setForm({
      imobiliaria_id: p.imobiliaria_id, comprador_nome: p.comprador_nome, comprador_cpf: formatarCPF(p.comprador_cpf),
      comprador_nascimento: p.comprador_nascimento, comprador_telefone: formatarTelefone(p.comprador_telefone),
      comprador_email: p.comprador_email ?? '', comprador_profissao: p.comprador_profissao ?? '', estado_civil: p.estado_civil, regime_bens: p.regime_bens ?? '', conjuge_participa: p.conjuge_participa ?? true,
      tipo_pessoa: p.tipo_pessoa ?? 'pf', empresa_razao_social: p.empresa_razao_social ?? '', empresa_cnpj: formatarCNPJ(p.empresa_cnpj), conjuge_nome: p.conjuge_nome ?? '',
      conjuge_cpf: formatarCPF(p.conjuge_cpf), conjuge_nascimento: p.conjuge_nascimento,
      conjuge_telefone: formatarTelefone(p.conjuge_telefone), conjuge_email: p.conjuge_email ?? '', conjuge_profissao: p.conjuge_profissao ?? '',
      observacoes: p.observacoes ?? '',
    });
    const r2 = p.representante2;
    setRep2(r2 ? { ...REP2_VAZIO, ...r2, cpf: formatarCPF(r2.cpf), telefone: formatarTelefone(r2.telefone) } : null);
  }, [id, nova]);

  useEffect(() => { carregar(); }, [carregar, recarga]);
  useEffect(() => {
    if (equipe) supabase.from('imobiliarias').select('id, nome').eq('ativa', true).order('nome')
      .then(({ data }) => setImobiliarias((data as { id: string; nome: string }[]) ?? []));
  }, [equipe]);

  const campo = (k: keyof Form) => ({
    value: (form[k] as string) ?? '',
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value })),
  });

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setErro(''); setAviso('');
    const pj = form.tipo_pessoa === 'pj';
    if (pj && (form.empresa_razao_social || '').trim().length < 3) { setErro('Informe a razão social da empresa.'); return; }
    if (pj && !cnpjValido(form.empresa_cnpj || '')) { setErro('O CNPJ da empresa não é válido. Confira os números.'); return; }
    if (form.comprador_nome.trim().length < 3) { setErro(pj ? 'Informe o nome completo do representante legal.' : 'Informe o nome completo do comprador.'); return; }
    if (!cpfValido(form.comprador_cpf)) { setErro('O CPF do comprador não é válido. Confira os números.'); return; }
    if (soDigitos(form.comprador_telefone || '').length < 10) { setErro('Informe o telefone do comprador com DDD.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((form.comprador_email || '').trim())) { setErro('Informe um e-mail válido para o comprador.'); return; }
    if ((form.comprador_profissao || '').trim().length < 2) { setErro('Informe a profissão do comprador.'); return; }
    if (!pj && temConjuge(form.estado_civil) && !form.regime_bens) { setErro('Informe o regime de bens do casamento.'); return; }
    const casal = conjugeNoContrato(form.estado_civil, form.regime_bens, form.conjuge_participa, form.tipo_pessoa);
    if (casal && form.conjuge_cpf && !cpfValido(form.conjuge_cpf)) { setErro('O CPF do cônjuge não é válido. Confira os números.'); return; }
    if (casal && (form.conjuge_profissao || '').trim().length < 2) { setErro('Informe a profissão do cônjuge.'); return; }
    const comRep2 = pj && rep2 !== null;
    if (comRep2 && rep2.nome.trim().length < 3) { setErro('Informe o nome completo do 2º representante.'); return; }
    if (comRep2 && !cpfValido(rep2.cpf)) { setErro('O CPF do 2º representante não é válido. Confira os números.'); return; }
    if (comRep2 && rep2.profissao.trim().length < 2) { setErro('Informe a profissão do 2º representante.'); return; }
    if (nova && equipe && !form.imobiliaria_id) { setErro('Escolha a imobiliária responsável pela pasta.'); return; }

    const vazioNulo = (s: string | null) => (s && s.trim() ? s.trim() : null);
    const dados = {
      comprador_nome: form.comprador_nome.trim(), comprador_cpf: soDigitos(form.comprador_cpf),
      comprador_nascimento: form.comprador_nascimento || null, comprador_telefone: vazioNulo(soDigitos(form.comprador_telefone || '')),
      comprador_email: vazioNulo(form.comprador_email), comprador_profissao: vazioNulo(form.comprador_profissao), estado_civil: form.estado_civil,
      tipo_pessoa: form.tipo_pessoa,
      empresa_razao_social: pj ? (form.empresa_razao_social || '').trim() : null,
      empresa_cnpj: pj ? soDigitos(form.empresa_cnpj || '') : null,
      regime_bens: temConjuge(form.estado_civil) ? form.regime_bens || null : null,
      conjuge_participa: ehSeparacao(form.regime_bens) ? form.conjuge_participa : true,
      conjuge_nome: casal ? vazioNulo(form.conjuge_nome) : null,
      conjuge_cpf: casal ? vazioNulo(soDigitos(form.conjuge_cpf || '')) : null,
      conjuge_nascimento: casal ? form.conjuge_nascimento || null : null,
      conjuge_telefone: casal ? vazioNulo(soDigitos(form.conjuge_telefone || '')) : null,
      conjuge_email: casal ? vazioNulo(form.conjuge_email) : null,
      conjuge_profissao: casal ? vazioNulo(form.conjuge_profissao) : null,
      observacoes: vazioNulo(form.observacoes),
      ...(pj || pasta?.representante2 ? { representante2: comRep2 ? {
        nome: rep2.nome.trim(), cpf: soDigitos(rep2.cpf), nascimento: rep2.nascimento || null,
        telefone: vazioNulo(soDigitos(rep2.telefone)), email: vazioNulo(rep2.email), profissao: rep2.profissao.trim(), estado_civil: rep2.estado_civil,
      } : null } : {}),
    };
    setSalvando(true);
    if (nova) {
      const { data, error } = await supabase.from('pastas')
        .insert(equipe ? { ...dados, imobiliaria_id: form.imobiliaria_id } : { ...dados } as Record<string, unknown>).select('id').single();
      setSalvando(false);
      if (error || !data) { setErro('Não foi possível criar a pasta. Confira os dados e tente novamente.'); return; }
      if (corretorNovo) await supabase.rpc('atribuir_corretor', { p_pasta: data.id, p_corretor: corretorNovo });
      if (doLead) await supabase.rpc('vincular_pasta_lead', { p_lead: doLead.lead, p_pasta: data.id });
      ir(`/painel/pastas/${data.id}`);
    } else {
      const { error } = await supabase.from('pastas').update(dados).eq('id', id);
      setSalvando(false);
      if (error) { setErro(error.message.includes('REPRESENTANTE2') ? 'Preencha nome, CPF, profissão e estado civil do 2º representante.' : error.message.includes('DADOS_INCOMPLETOS') ? 'Preencha telefone, e-mail e profissão do comprador.' : `Não foi possível salvar as alterações. (Detalhe: ${error.message.slice(0, 120)})`); return; }
      setEditando(false); setAviso('Dados salvos.'); setRecarga((n) => n + 1);
    }
  };

  if (!nova && !pasta) return <section className="secao">{erro ? <p className="erro">{erro}</p> : <p className="vazio">Carregando…</p>}</section>;

  const casal = conjugeNoContrato(form.estado_civil, form.regime_bens, form.conjuge_participa, form.tipo_pessoa);
  const pj = form.tipo_pessoa === 'pj';
  return (
    <section className="secao pasta">
      <button className="voltar" onClick={() => ir('/painel/pastas')}>‹ Pastas</button>
      <div className="secao-topo">
        <div>
          <h2>{nova ? 'Nova pasta' : pasta!.empresa_razao_social || pasta!.comprador_nome}</h2>
          {!nova && (
            <p className="sub">
              <span className="mono">{pasta!.codigo}</span>
              {pasta!.codigo_aprovacao && <>, aprovação <span className="mono">{pasta!.codigo_aprovacao}</span></>}
              {equipe && pasta!.imobiliarias && <>, {pasta!.imobiliarias.nome}</>}
              , cadastrada{pasta!.criado_por && perfil.papel !== 'corretor' ? ` por ${pasta!.criado_por}` : ''} em {formatarData(pasta!.criada_em)}
            </p>
          )}
        </div>
        {!nova && <span className={`selo grande sp-${pasta!.status}${pasta!.aprovada_sem_pix_em ? ' sem-pix' : ''}`}>{rotuloDa(pasta!)}</span>}
      </div>

      {!nova && podeAtribuir && <CorretorResponsavel pasta={pasta!} corretores={corretoresImob} aoMudar={() => setRecarga((n) => n + 1)} />}
      {!nova && equipe && !desistiu(pasta!.status) && <TrocarImobiliaria pasta={pasta!} imobiliarias={imobiliarias} aoMudar={() => setRecarga((n) => n + 1)} />}
      {!nova && equipe && <VincularUnidade pasta={pasta!} aoMudar={() => setRecarga((n) => n + 1)} />}
      {!nova && !equipe && pasta!.unidades_numeros && <p className="sub">{pasta!.unidades_numeros.includes(',') ? 'Unidades' : 'Unidade'}: <strong>{pasta!.unidades_numeros}</strong></p>}
      {!nova && <VinculosPasta pastaId={id} equipe={equipe} recarga={recarga} />}

      <form className="cartao" onSubmit={salvar}>
        <div className="cartao-topo">
          <h3>{pj ? 'Comprador pessoa jurídica' : 'Dados do comprador'}</h3>
          {!nova && !editando && !desistiu(pasta!.status) && (equipe || !pasta!.codigo_aprovacao) && <button type="button" className="botao" onClick={() => setEditando(true)}>Editar dados</button>}
        </div>
        <fieldset disabled={!editando || salvando} className="grade-campos">
          {nova && equipe && (
            <label className="largo">Imobiliária responsável
              <select {...campo('imobiliaria_id')} required>
                <option value="">Escolha…</option>
                {imobiliarias.map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}
              </select>
            </label>
          )}
          {nova && podeAtribuir && (
            <label className="largo">Corretor responsável
              <select value={corretorNovo} onChange={(e) => setCorretorNovo(e.target.value)} disabled={!imobDaPasta}>
                <option value="">{imobDaPasta ? 'Sem corretor por enquanto' : 'Escolha a imobiliária primeiro'}</option>
                {corretoresImob.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}
              </select>
              <small>O corretor escolhido acompanha esta pasta no perfil dele, inclusive no funil.</small>
            </label>
          )}
          <label className="largo">Tipo de comprador
            <select value={form.tipo_pessoa} onChange={(e) => setForm((f) => ({ ...f, tipo_pessoa: e.target.value as TipoPessoa }))}>
              <option value="pf">Pessoa física</option>
              <option value="pj">Pessoa jurídica (empresa)</option>
            </select>
          </label>
          {pj && (
            <>
              <label className="largo">Razão social<input {...campo('empresa_razao_social')} required maxLength={200} /></label>
              <label>CNPJ<input {...campo('empresa_cnpj')} inputMode="numeric" required
                onChange={(e) => setForm((f) => ({ ...f, empresa_cnpj: formatarCNPJ(e.target.value) }))} /></label>
              <p className="largo sub pj-rep">Representante legal (quem assina pela empresa):</p>
            </>
          )}
          <label className="largo">{pj ? 'Nome completo do representante' : 'Nome completo'}<input {...campo('comprador_nome')} required maxLength={160} /></label>
          <label>CPF<input {...campo('comprador_cpf')} inputMode="numeric" required
            onChange={(e) => setForm((f) => ({ ...f, comprador_cpf: formatarCPF(e.target.value) }))} /></label>
          <label>Data de nascimento<input type="date" {...campo('comprador_nascimento')} /></label>
          <label>Telefone<input {...campo('comprador_telefone')} inputMode="tel" required
            onChange={(e) => setForm((f) => ({ ...f, comprador_telefone: formatarTelefone(e.target.value) }))} /></label>
          <label>E-mail<input type="email" {...campo('comprador_email')} maxLength={160} required /></label>
          <label>Profissão<input {...campo('comprador_profissao')} maxLength={120} required /></label>
          <label>Estado civil
            <select {...campo('estado_civil')}>
              {ESTADOS_CIVIS.map((e) => <option key={e.valor} value={e.valor}>{e.rotulo}</option>)}
            </select>
          </label>
          {!pj && temConjuge(form.estado_civil) && (
            <label>Regime de bens
              <select {...campo('regime_bens')} required>
                <option value="">Selecione…</option>
                {REGIMES.map((r) => <option key={r.valor} value={r.valor}>{r.rotulo}</option>)}
              </select>
            </label>
          )}
          {!pj && temConjuge(form.estado_civil) && ehSeparacao(form.regime_bens) && (
            <label>O cônjuge participa do contrato?
              <select value={form.conjuge_participa ? 'sim' : 'nao'} onChange={(e) => setForm((f) => ({ ...f, conjuge_participa: e.target.value === 'sim' }))}>
                <option value="sim">Sim, o cônjuge também assina</option>
                <option value="nao">Não, só o comprador</option>
              </select>
            </label>
          )}
          {pj && <p className="largo sub">No PJ não é preciso informar o cônjuge do representante: basta o comprovante de estado civil, que serve só para qualificá-lo.</p>}
        </fieldset>

        {pj && rep2 === null && editando && (
          <div className="acoes-esquerda">
            <button type="button" className="botao" onClick={() => setRep2({ ...REP2_VAZIO })}>+ Adicionar 2º representante</button>
          </div>
        )}
        {pj && rep2 !== null && (
          <>
            <div className="titulo-linha">
              <h3>2º representante legal</h3>
              {editando && <button type="button" className="mini" onClick={() => setRep2(null)}>Remover</button>}
            </div>
            <fieldset disabled={!editando || salvando} className="grade-campos">
              <label className="largo">Nome completo<input value={rep2.nome} maxLength={160} onChange={(e) => setRep2((r) => r && { ...r, nome: e.target.value })} required /></label>
              <label>CPF<input value={rep2.cpf} inputMode="numeric" required onChange={(e) => setRep2((r) => r && { ...r, cpf: formatarCPF(e.target.value) })} /></label>
              <label>Data de nascimento<input type="date" value={rep2.nascimento ?? ''} onChange={(e) => setRep2((r) => r && { ...r, nascimento: e.target.value || null })} /></label>
              <label>Telefone (opcional)<input value={rep2.telefone} inputMode="tel" onChange={(e) => setRep2((r) => r && { ...r, telefone: formatarTelefone(e.target.value) })} /></label>
              <label>E-mail (opcional)<input type="email" value={rep2.email} maxLength={160} onChange={(e) => setRep2((r) => r && { ...r, email: e.target.value })} /></label>
              <label>Profissão<input value={rep2.profissao} maxLength={120} required onChange={(e) => setRep2((r) => r && { ...r, profissao: e.target.value })} /></label>
              <label>Estado civil
                <select value={rep2.estado_civil} onChange={(e) => setRep2((r) => r && { ...r, estado_civil: e.target.value as EstadoCivil })}>
                  {ESTADOS_CIVIS.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
                </select>
              </label>
            </fieldset>
          </>
        )}

        {casal && (
          <>
            <h3>Cônjuge</h3>
            <fieldset disabled={!editando || salvando} className="grade-campos">
              <label className="largo">Nome completo<input {...campo('conjuge_nome')} maxLength={160} /></label>
              <label>CPF<input {...campo('conjuge_cpf')} inputMode="numeric"
                onChange={(e) => setForm((f) => ({ ...f, conjuge_cpf: formatarCPF(e.target.value) }))} /></label>
              <label>Data de nascimento<input type="date" {...campo('conjuge_nascimento')} /></label>
              <label>Profissão<input {...campo('conjuge_profissao')} maxLength={120} required /></label>
              <label>Telefone (opcional)<input {...campo('conjuge_telefone')} inputMode="tel"
                onChange={(e) => setForm((f) => ({ ...f, conjuge_telefone: formatarTelefone(e.target.value) }))} /></label>
              <label>E-mail (opcional)<input type="email" {...campo('conjuge_email')} maxLength={160} /></label>
            </fieldset>
          </>
        )}

        <h3>Observações</h3>
        <fieldset disabled={!editando || salvando} className="grade-campos">
          <label className="largo">Observações (opcional)<textarea rows={2} {...campo('observacoes')} maxLength={1000} /></label>
        </fieldset>

        {erro && <p className="erro" role="alert">{erro}</p>}
        {aviso && <p className="ok" role="status">{aviso}</p>}
        {editando && (
          <div className="acoes">
            {!nova && <button type="button" className="botao" onClick={() => { setEditando(false); setRecarga((n) => n + 1); }}>Cancelar</button>}
            <button className="botao principal" disabled={salvando}>
              {salvando ? 'Salvando…' : nova ? 'Criar pasta e seguir para os documentos' : 'Salvar dados'}
            </button>
          </div>
        )}
      </form>

      {!nova && <Desistencia pasta={pasta!} equipe={equipe} aoMudar={() => setRecarga((n) => n + 1)} />}
      {!nova && perfil.papel === 'admin' && !desistiu(pasta!.status) && <AprovacaoSemPix pasta={pasta!} aoMudar={() => setRecarga((n) => n + 1)} />}
      {!nova && !desistiu(pasta!.status) && <Submissao pasta={pasta!} equipe={equipe} aoSubmeter={() => setRecarga((n) => n + 1)} />}
      {!nova && pixIntegrado && <PixDaPasta pastaId={id} codigoPasta={pasta!.codigo} equipe={equipe} aoMudar={() => setRecarga((n) => n + 1)} />}
      {!nova && <Documentos pixIntegrado={pixIntegrado} pixOpcional={cfgPix?.pix_obrigatorio === false} pasta={pasta!} estadoCivil={pasta!.estado_civil} conjuge={conjugeNoContrato(pasta!.estado_civil, pasta!.regime_bens, pasta!.conjuge_participa, pasta!.tipo_pessoa)} equipe={equipe} aoMudar={() => setRecarga((n) => n + 1)} />}
      {!nova && <HistoricoPasta pastaId={id} recarga={recarga} />}
    </section>
  );
}

// ---------------------------------------------------------------------
function VincularUnidade({ pasta }: { pasta: Pasta; aoMudar?: () => void }) {
  const lista = pasta.unidades_numeros;
  return (
    <div className="vinculo">
      <span>{lista?.includes(',') ? 'Unidades' : 'Unidade'}: <strong>{lista ?? 'nenhuma'}</strong></span>
      <span className="dica">
        {pasta.status === 'aprovada'
          ? 'As unidades são ligadas pela reserva no espelho ou pelo funil de vendas.'
          : 'A reserva fica disponível quando a documentação for aprovada.'}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------
// Vínculos da pasta: reservas no espelho, propostas e contratos
// ---------------------------------------------------------------------
type Vinculos = {
  reservas: { id: string; ativa: boolean; criada_em: string; encerrada_em: string | null; motivo_encerramento: string | null; unidades: { numero: string; status: string } | null }[];
  propostas: { id: string; codigo: string; nome: string | null; status: string; criada_em: string; enviada_em: string | null; analisada_em: string | null; contrato_cancelado_em: string | null; unidades: { numero: string } | null }[];
  contratos: { id: string; numero: number; nome: string; versao: number; validacao: string; cancelado_em: string | null; proposta_id: string | null }[];
  envelopes: { id: string; proposta_id: string | null; status: string; criado_em: string }[];
};
const ROT_PROP: Record<string, string> = { rascunho: 'Rascunho', enviada: 'Em análise', devolvida: 'Devolvida para ajuste', aprovada: 'Aprovada', recusada: 'Recusada', cancelada: 'Cancelada' };
const ROT_ENV: Record<string, string> = { preparado: 'Envelope montado', enviado: 'Em assinatura', assinado: 'Assinado', cancelado: 'Envelope cancelado' };

function VinculosPasta({ pastaId, equipe, recarga }: { pastaId: string; equipe: boolean; recarga: number }) {
  const [v, setV] = useState<Vinculos | null>(null);
  const comContratos = useFuncao('contratos');
  const [aba, setAba] = useState<'reservas' | 'propostas' | 'contratos'>('reservas');
  useEffect(() => {
    (async () => {
      const [{ data: ns }, { data: ps }, { data: cs }, { data: es }] = await Promise.all([
        supabase.from('negociacoes').select('id, ativa, criada_em, encerrada_em, motivo_encerramento, unidades(numero, status)').eq('pasta_id', pastaId).order('criada_em', { ascending: false }),
        supabase.from('propostas').select('id, codigo, nome, status, criada_em, enviada_em, analisada_em, contrato_cancelado_em, unidades(numero)').eq('pasta_id', pastaId).order('criada_em', { ascending: false }),
        equipe ? supabase.from('contratos').select('id, numero, nome, versao, validacao, cancelado_em, proposta_id').eq('pasta_id', pastaId).order('numero') : Promise.resolve({ data: [] }),
        equipe ? supabase.from('envelopes').select('id, proposta_id, status, criado_em').eq('pasta_id', pastaId).order('criado_em', { ascending: false }) : Promise.resolve({ data: [] }),
      ]);
      setV({ reservas: (ns ?? []) as never, propostas: (ps ?? []) as never, contratos: (cs ?? []) as never, envelopes: (es ?? []) as never });
    })();
  }, [pastaId, equipe, recarga]);
  if (!v) return null;
  const ativas = v.reservas.filter((r) => r.ativa);
  const propsAtivas = v.propostas.filter((p) => !['recusada', 'cancelada'].includes(p.status));
  const contratosAtivos = v.contratos.filter((c) => !c.cancelado_em);
  const abas: { k: typeof aba; t: string; n: number }[] = [
    { k: 'reservas', t: 'Reservas', n: ativas.length },
    { k: 'propostas', t: 'Propostas', n: propsAtivas.length },
    ...(equipe ? [{ k: 'contratos' as const, t: 'Contratos', n: new Set(contratosAtivos.map((c) => c.proposta_id)).size }] : []),
  ];
  const unidadeDaProposta = (id: string | null) => v.propostas.find((p) => p.id === id)?.unidades?.numero ?? '—';
  const codigoDaProposta = (id: string | null) => v.propostas.find((p) => p.id === id)?.codigo ?? '—';
  const comContrato = [...new Set([...v.contratos.map((c) => c.proposta_id), ...v.envelopes.map((e) => e.proposta_id)].filter((x): x is string => !!x))];
  return (
    <div className="cartao vinculos">
      <div className="abas" role="tablist">
        {abas.map((a) => (
          <button key={a.k} role="tab" aria-selected={aba === a.k} className={aba === a.k ? 'ativa' : ''} onClick={() => setAba(a.k)}>
            {a.t} <span className="contagem">{a.n}</span>
          </button>
        ))}
      </div>
      {aba === 'reservas' && (v.reservas.length ? (
        <table className="tabela compacta">
          <thead><tr><th>Unidade</th><th>Status no espelho</th><th>Desde</th><th>Situação</th></tr></thead>
          <tbody>{v.reservas.map((r) => (
            <tr key={r.id} className={r.ativa ? '' : 'apagada'}>
              <td><strong>{r.unidades?.numero ?? '—'}</strong></td>
              <td>{r.ativa && r.unidades ? <span className={`etiqueta s-${r.unidades.status}`}>{rotuloStatus(r.unidades.status as never)}</span> : '—'}</td>
              <td>{formatarData(r.criada_em)}</td>
              <td>{r.ativa ? 'Ativa' : `Encerrada em ${r.encerrada_em ? formatarData(r.encerrada_em) : '—'}${r.motivo_encerramento ? `: ${r.motivo_encerramento}` : ''}`}</td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="vazio">Nenhuma unidade reservada para esta pasta.</p>)}
      {aba === 'propostas' && (v.propostas.length ? (
        <table className="tabela compacta">
          <thead><tr><th>Proposta</th><th>Unidade</th><th>Situação</th><th>Data</th><th /></tr></thead>
          <tbody>{v.propostas.map((p) => (
            <tr key={p.id} className={['recusada', 'cancelada'].includes(p.status) ? 'apagada' : ''}>
              <td><strong>{p.codigo}</strong>{p.nome ? ` · ${p.nome}` : ''}</td>
              <td>{p.unidades?.numero ?? '—'}</td>
              <td>{ROT_PROP[p.status] ?? p.status}{p.contrato_cancelado_em ? ' (contrato cancelado)' : ''}</td>
              <td>{formatarData((p.status === 'aprovada' ? p.analisada_em : p.enviada_em) ?? p.criada_em)}</td>
              <td><button className="botao pequeno" onClick={() => ir(`/painel/propostas/${p.id}`)}>Abrir</button></td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="vazio">Nenhuma proposta para esta pasta.</p>)}
      {aba === 'contratos' && (comContrato.length ? (
        <table className="tabela compacta">
          <thead><tr><th>Proposta</th><th>Unidade</th><th>Documentos</th><th>Assinatura</th><th /></tr></thead>
          <tbody>{comContrato.map((pid) => {
            const docs = v.contratos.filter((c) => c.proposta_id === pid && !c.cancelado_em);
            const env = v.envelopes.find((e) => e.proposta_id === pid && e.status !== 'cancelado') ?? v.envelopes.find((e) => e.proposta_id === pid);
            return (
              <tr key={pid}>
                <td><strong>{codigoDaProposta(pid)}</strong></td>
                <td>{unidadeDaProposta(pid)}</td>
                <td>{docs.length ? docs.map((c) => `nº ${c.numero} ${c.nome.split(' — ')[0]} (v${c.versao}${c.validacao === 'validado' ? ', validado' : ''})`).join('; ') : 'Nenhum documento ativo'}</td>
                <td>{env ? ROT_ENV[env.status] ?? env.status : 'Sem envelope'}</td>
                <td>{comContratos && <button className="botao pequeno" onClick={() => ir(`/painel/contratos/${pid}`)}>Abrir</button>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      ) : <p className="vazio">Nenhum contrato emitido para esta pasta.</p>)}
    </div>
  );
}

// ---------------------------------------------------------------------
// Aprovada sem Pix: decisão do administrador, sem passar pela submissão
// ---------------------------------------------------------------------
function AprovacaoSemPix({ pasta, aoMudar }: { pasta: Pasta; aoMudar: () => void }) {
  const { avisar, confirmar } = useDialogos();
  const [abrir, setAbrir] = useState(false);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  if (pasta.status === 'aprovada' && !pasta.aprovada_sem_pix_em) return null;
  if (pasta.aprovada_sem_pix_em) {
    const desfazer = async () => {
      if (!(await confirmar({ titulo: 'Desfazer a aprovação sem Pix?', texto: 'A pasta volta ao status dos documentos (e do Pix).', confirmar: 'Desfazer' }))) return;
      const { error } = await supabase.rpc('desfazer_aprovacao_sem_pix', { p_pasta: pasta.id });
      if (error) { avisar(error.hint || 'Não foi possível desfazer.', 'erro'); return; }
      avisar('Aprovação sem Pix desfeita.'); aoMudar();
    };
    return (
      <div className="submissao sem-pix">
        <div>
          <p><strong>Aprovada sem Pix</strong> por {pasta.aprovada_sem_pix_por} em {formatarDataHora(pasta.aprovada_sem_pix_em)}.</p>
          <p className="dica">Motivo: {pasta.aprovada_sem_pix_motivo}. Quando o Pix e os documentos estiverem aprovados, a pasta passa a “Aprovada” sozinha.</p>
        </div>
        <button className="botao" onClick={desfazer}>Desfazer</button>
      </div>
    );
  }
  const aprovar = async () => {
    setErro('');
    if (texto.trim().length < 3) { setErro('Informe o motivo.'); return; }
    if (!(await confirmar({ titulo: 'Aprovar a pasta sem o Pix?', texto: 'A pasta fica “Aprovada sem Pix”, recebe o código de aprovação (PA) se ainda não tiver e já pode reservar, receber proposta e seguir para o contrato.', confirmar: 'Aprovar sem Pix' }))) return;
    setEnviando(true);
    const { error } = await supabase.rpc('aprovar_pasta_sem_pix', { p_pasta: pasta.id, p_motivo: texto });
    setEnviando(false);
    if (error) { setErro(error.message.includes('SEM_PERMISSAO') ? 'Só o administrador aprova sem Pix.' : 'Não foi possível aprovar. Tente novamente.'); return; }
    avisar('Pasta aprovada sem Pix.'); setAbrir(false); setTexto(''); aoMudar();
  };
  return (
    <div className="submissao sem-pix">
      <div>
        <p><strong>Aprovar sem Pix</strong> (somente administrador)</p>
        <p className="dica">Libera a pasta para reserva, proposta e contrato sem o Pix do sinal e sem esperar a submissão e a análise.</p>
        {abrir && <label className="largo">Motivo<textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={300} placeholder="Ex.: sinal pago por transferência, comprovante a caminho" /></label>}
        {erro && <p className="erro">{erro}</p>}
      </div>
      {abrir
        ? <button className="botao principal" disabled={enviando} onClick={aprovar}>{enviando ? 'Aprovando…' : 'Confirmar aprovação'}</button>
        : <button className="botao" onClick={() => setAbrir(true)}>Aprovar sem Pix</button>}
    </div>
  );
}

// =====================================================================
// Documentos
// =====================================================================
interface Tipo { id: number; nome: string; pessoa: 'comprador' | 'conjuge' | 'geral' | 'representante2'; obrigatorio_para: EstadoCivil[]; exibir_para: EstadoCivil[]; multiplo: boolean; ordem: number; aplica_a: 'pf' | 'pj' | 'ambos'; obrigatorio_pj: boolean; eh_pix?: boolean }
interface Documento {
  id: string; tipo_id: number; caminho: string; nome_arquivo: string; tamanho: number | null; status: StatusDocumento;
  motivo_recusa: string | null; atual: boolean; enviado_por: string | null; enviado_em: string;
  analisado_por: string | null; analisado_em: string | null;
}

const TIPOS_ACEITOS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const LIMITE = 15 * 1024 * 1024;
const PESSOAS: { valor: Tipo['pessoa']; titulo: string }[] = [
  { valor: 'comprador', titulo: 'Documentos do comprador' },
  { valor: 'conjuge', titulo: 'Documentos do cônjuge' },
  { valor: 'representante2', titulo: 'Documentos do 2º representante' },
  { valor: 'geral', titulo: 'Documentos complementares' },
];

function Documentos({ pasta, estadoCivil, conjuge, equipe, aoMudar, pixIntegrado, pixOpcional }: { pasta: Pasta; estadoCivil: EstadoCivil; conjuge: boolean; equipe: boolean; aoMudar: () => void; pixIntegrado: boolean; pixOpcional: boolean }) {
  const [tipos, setTipos] = useState<Tipo[]>([]);
  const [docs, setDocs] = useState<Documento[]>([]);
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    supabase.from('tipos_documento').select('*').eq('ativo', true).order('ordem')
      .then(({ data }) => setTipos((data as Tipo[]) ?? []));
  }, []);
  useEffect(() => {
    supabase.from('documentos').select('*').eq('pasta_id', pasta.id).order('enviado_em', { ascending: false })
      .then(({ data }) => setDocs((data as Documento[]) ?? []));
  }, [pasta.id, recarga]);

  const atualizar = () => { setRecarga((n) => n + 1); aoMudar(); };
  const { avisar } = useDialogos();
  const [baixando, setBaixando] = useState('');

  // Baixa todos os documentos atuais num único .zip, com nomes padronizados (ex.: IDENTIFICACAO_CARLOS.pdf)
  const baixarTodos = async () => {
    setBaixando('Preparando…');
    const r = await chamarApi('/api/documentos/pacote', { pasta_id: pasta.id });
    if (r.erro || !r.arquivos) { setBaixando(''); avisar(r.erro || 'Não foi possível preparar o download.', 'erro'); return; }
    const conteudo: Record<string, [Uint8Array, { level: 0 }]> = {};
    try {
      for (let i = 0; i < r.arquivos.length; i++) {
        setBaixando(`Baixando ${i + 1} de ${r.arquivos.length}…`);
        const resp = await fetch(r.arquivos[i].url);
        if (!resp.ok) throw new Error();
        conteudo[r.arquivos[i].nome] = [new Uint8Array(await resp.arrayBuffer()), { level: 0 }];
      }
    } catch {
      setBaixando(''); avisar('A conexão falhou durante o download. Tente novamente.', 'erro'); return;
    }
    const zip = zipSync(conteudo);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
    a.download = r.nome_zip || 'documentos.zip';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    setBaixando('');
    avisar(`${r.arquivos.length} documentos baixados.`);
    setRecarga((n) => n + 1);
  };
  const pj = pasta.tipo_pessoa === 'pj';
  const visiveis = tipos.filter((t) => !(pixIntegrado && t.eh_pix) && (pj
    ? t.aplica_a !== 'pf' && (t.pessoa !== 'representante2' || !!pasta.representante2)
    : t.aplica_a !== 'pj' && (t.pessoa !== 'conjuge' || conjuge) && (t.exibir_para.length === 0 || t.exibir_para.includes(estadoCivil))));

  return (
    <div className="cartao">
      {equipe && docs.some((d) => d.atual) && (
        <div className="cartao-topo">
          <span className="sub">{docs.filter((d) => d.atual).length} documentos anexados</span>
          <button type="button" className="botao" onClick={baixarTodos} disabled={!!baixando}>
            <FileArchive size={16} /> {baixando || 'Baixar todos (.zip)'}
          </button>
        </div>
      )}
      {PESSOAS.map((p) => {
        const lista = visiveis.filter((t) => t.pessoa === p.valor);
        if (!lista.length) return null;
        return (
          <div key={p.valor} className="bloco-docs">
            <h3>{pj && p.valor === 'comprador' ? 'Documentos da empresa e do representante' : p.titulo}</h3>
            <ul className="docs">
              {lista.map((t) => (
                <LinhaDocumento key={t.id} tipo={t} pasta={pasta} equipe={equipe}
                  obrigatorio={(pj ? t.obrigatorio_pj : t.obrigatorio_para.includes(estadoCivil)) && !(t.eh_pix && pixOpcional)}
                  docs={docs.filter((d) => d.tipo_id === t.id)} aoMudar={atualizar} />
              ))}
            </ul>
          </div>
        );
      })}
      <p className="dica">Arquivos aceitos: PDF, JPG, PNG ou HEIC, até 15 MB. Os arquivos ficam em armazenamento privado e só abrem para quem tem acesso à pasta.</p>
    </div>
  );
}

function LinhaDocumento({ tipo, pasta, equipe, obrigatorio, docs, aoMudar }: {
  tipo: Tipo; pasta: Pasta; equipe: boolean; obrigatorio: boolean; docs: Documento[]; aoMudar: () => void;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [recusando, setRecusando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [verAnteriores, setVerAnteriores] = useState(false);

  const atuais = docs.filter((d) => d.atual);
  const anteriores = docs.filter((d) => !d.atual);
  const principal = atuais[0];
  const situacao: StatusDocumento | 'pendente' = tipo.multiplo ? (atuais.length ? 'enviado' : 'pendente') : principal?.status ?? 'pendente';
  const podeEnviar = !desistiu(pasta.status) && (equipe || tipo.multiplo || !principal || principal.status === 'enviado' || principal.status === 'recusado');

  const enviar = async (arquivo: File) => {
    setErro('');
    if (!TIPOS_ACEITOS.includes(arquivo.type) && !/\.(pdf|jpe?g|png|webp|heic|heif)$/i.test(arquivo.name)) {
      setErro('Formato não aceito. Envie PDF, JPG, PNG ou HEIC.'); return;
    }
    if (arquivo.size > LIMITE) { setErro('O arquivo passa de 15 MB. Reduza o tamanho e envie de novo.'); return; }
    setEnviando(true);
    const limpo = arquivo.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);
    const caminho = `${pasta.imobiliaria_id}/${pasta.id}/${crypto.randomUUID()}-${limpo}`;
    const up = await supabase.storage.from('documentos').upload(caminho, arquivo, { upsert: false, contentType: arquivo.type || undefined });
    if (up.error) { setEnviando(false); setErro('Não foi possível enviar o arquivo. Verifique a internet e tente de novo.'); return; }
    const { error } = await supabase.rpc('registrar_documento', {
      p_pasta: pasta.id, p_tipo: tipo.id, p_caminho: caminho, p_nome: arquivo.name, p_tamanho: arquivo.size, p_mime: arquivo.type || null,
    });
    setEnviando(false);
    if (error) {
      setErro(error.message.includes('DOCUMENTO_BLOQUEADO')
        ? 'Este documento já está em análise ou aprovado e não pode ser substituído.'
        : `O arquivo subiu, mas não foi possível registrá-lo. Tente de novo. (Detalhe: ${error.message.slice(0, 120)})`);
      return;
    }
    aoMudar();
  };

  const abrir = async (d: Documento) => {
    const janela = window.open('', '_blank');
    const r = await chamarApi('/api/documentos/link', { documento_id: d.id });
    if (r.erro || !r.url) { janela?.close(); setErro(r.erro || 'Não foi possível abrir o arquivo.'); return; }
    if (janela) janela.location.href = r.url; else window.location.href = r.url;
  };

  const analisar = async (d: Documento, novo: StatusDocumento, mot?: string) => {
    setErro('');
    const { error } = await supabase.rpc('analisar_documento', { p_documento: d.id, p_status: novo, p_motivo: mot ?? null });
    if (error) { setErro(error.message.includes('MOTIVO') ? 'Informe o motivo da recusa.' : 'Não foi possível salvar a análise.'); return; }
    setRecusando(null); setMotivo(''); aoMudar();
  };

  return (
    <li className={`doc sd-${situacao}`}>
      <div className="doc-topo">
        <div>
          <strong>{tipo.nome}</strong>
          {obrigatorio ? <span className="obrig">Obrigatório</span> : <span className="opc">Opcional</span>}
        </div>
        <span className={`selo sd-${situacao}`}>{ROTULO_DOC[situacao]}</span>
      </div>

      {atuais.map((d) => (
        <div key={d.id} className="arquivo">
          <button type="button" className="link" onClick={() => abrir(d)}>{d.nome_arquivo}</button>
          <span className="meta">{formatarTamanho(d.tamanho)}, enviado por {d.enviado_por ?? '—'} em {formatarDataHora(d.enviado_em)}</span>
          {tipo.multiplo && <span className={`selo sd-${d.status}`}>{ROTULO_DOC[d.status]}</span>}
          {d.status === 'recusado' && d.motivo_recusa && <p className="recusa">Motivo da recusa: {d.motivo_recusa}</p>}
          {d.analisado_por && d.status !== 'recusado' && d.status !== 'enviado' && (
            <span className="meta">{ROTULO_DOC[d.status]} por {d.analisado_por} em {formatarDataHora(d.analisado_em!)}</span>
          )}
          {equipe && pasta.codigo_aprovacao && (
            <div className="analise">
              {d.status !== 'em_analise' && d.status !== 'aprovado' && <button type="button" className="botao pequeno" onClick={() => analisar(d, 'em_analise')}>Em análise</button>}
              {d.status !== 'aprovado' && <button type="button" className="botao pequeno ok" onClick={() => analisar(d, 'aprovado')}>Aprovar</button>}
              {d.status !== 'recusado' && <button type="button" className="botao pequeno recusar" onClick={() => setRecusando(d.id)}>Recusar</button>}
            </div>
          )}
          {recusando === d.id && (
            <div className="recusar-form">
              <input autoFocus placeholder="Motivo da recusa (a imobiliária vai ver)" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
              <button type="button" className="botao pequeno recusar" onClick={() => analisar(d, 'recusado', motivo)}>Confirmar recusa</button>
              <button type="button" className="botao pequeno" onClick={() => { setRecusando(null); setMotivo(''); }}>Cancelar</button>
            </div>
          )}
        </div>
      ))}

      {podeEnviar && (
        <>
          <input ref={entrada} type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,image/*"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) enviar(f); }} />
          <button type="button" className="botao pequeno" disabled={enviando} onClick={() => entrada.current?.click()}>
            {enviando ? 'Enviando…' : tipo.multiplo ? 'Adicionar arquivo' : principal ? 'Substituir arquivo' : 'Enviar arquivo'}
          </button>
        </>
      )}
      {erro && <p className="erro">{erro}</p>}

      {anteriores.length > 0 && (
        <div className="anteriores">
          <button type="button" className="link" onClick={() => setVerAnteriores((v) => !v)}>
            {verAnteriores ? 'Ocultar' : 'Ver'} versões anteriores ({anteriores.length})
          </button>
          {verAnteriores && (
            <ul>
              {anteriores.map((d) => (
                <li key={d.id}>
                  <button type="button" className="link" onClick={() => abrir(d)}>{d.nome_arquivo}</button>{' '}
                  <span className="meta">{ROTULO_DOC[d.status]}, {formatarDataHora(d.enviado_em)}{d.motivo_recusa ? `, motivo: ${d.motivo_recusa}` : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

// ---------------------------------------------------------------------
// Corretor responsável: quem acompanha a pasta (lista, funil e andamento)
// ---------------------------------------------------------------------
function useCorretoresDaImobiliaria(imobiliariaId: string) {
  const [lista, setLista] = useState<{ user_id: string; nome: string }[]>([]);
  useEffect(() => {
    if (!imobiliariaId) { setLista([]); return; }
    supabase.from('perfis').select('user_id, nome, email').eq('papel', 'corretor').eq('imobiliaria_id', imobiliariaId)
      .then(({ data }) => setLista(((data as { user_id: string; nome: string | null; email: string }[]) ?? [])
        .map((c) => ({ user_id: c.user_id, nome: c.nome || c.email }))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))));
  }, [imobiliariaId]);
  return lista;
}

// Trocar a imobiliária da pasta (equipe): leva junto o corretor, a reserva e as propostas em andamento
function TrocarImobiliaria({ pasta, imobiliarias, aoMudar }: { pasta: Pasta; imobiliarias: { id: string; nome: string }[]; aoMudar: () => void }) {
  const { avisar, confirmar } = useDialogos();
  const [aberto, setAberto] = useState(false);
  const [imob, setImob] = useState('');
  const [corretor, setCorretor] = useState('');
  const [motivo, setMotivo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const corretores = useCorretoresDaImobiliaria(imob);
  useEffect(() => { setCorretor(''); }, [imob]);
  const atual = imobiliarias.find((i) => i.id === pasta.imobiliaria_id)?.nome ?? pasta.imobiliarias?.nome ?? '—';
  if (!aberto) return (
    <p className="sub trocar-imob">Imobiliária: <strong>{atual}</strong> <button type="button" className="botao pequeno" onClick={() => setAberto(true)}>Alterar imobiliária</button></p>
  );
  const salvar = async () => {
    if (!imob) { avisar('Escolha a nova imobiliária.', 'erro'); return; }
    const nova = imobiliarias.find((i) => i.id === imob)?.nome;
    if (!(await confirmar({ titulo: `Passar a pasta para ${nova}?`, texto: 'O corretor, a reserva no espelho e as propostas em andamento (rascunho, em análise, devolvidas e aprovadas) passam para a nova imobiliária. Documentos de contrato já emitidos precisam ser emitidos de novo, porque a intermediação muda.', confirmar: 'Alterar imobiliária' }))) return;
    setSalvando(true);
    const { error } = await supabase.rpc('alterar_imobiliaria_pasta', { p_pasta: pasta.id, p_imobiliaria: imob, p_corretor: corretor || null, p_motivo: motivo || null });
    setSalvando(false);
    if (error) {
      const m = error.message;
      avisar(m.includes('ENVELOPE_ATIVO') ? (error.hint ?? 'Há contrato em assinatura: cancele o envelope antes.') : m.includes('CORRETOR_INVALIDO') ? 'Esse corretor não é da nova imobiliária.'
        : m.includes('MESMA_IMOBILIARIA') ? 'A pasta já é dessa imobiliária.' : m.includes('SEM_PERMISSAO') ? 'Só a equipe de vendas altera a imobiliária.' : 'Não foi possível alterar a imobiliária.', 'erro');
      return;
    }
    avisar(`Pasta passada para ${nova}.`); setAberto(false); setImob(''); setMotivo(''); aoMudar();
  };
  return (
    <div className="cartao trocar-imob">
      <h3>Alterar imobiliária</h3>
      <p className="sub">Hoje: <strong>{atual}</strong></p>
      <div className="grade-campos">
        <label>Nova imobiliária
          <select value={imob} onChange={(e) => setImob(e.target.value)}>
            <option value="">Escolha…</option>
            {imobiliarias.filter((i) => i.id !== pasta.imobiliaria_id).map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}
          </select>
        </label>
        <label>Corretor responsável
          <select value={corretor} onChange={(e) => setCorretor(e.target.value)} disabled={!imob}>
            <option value="">Sem corretor</option>
            {corretores.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}
          </select>
        </label>
        <label className="largo">Motivo (opcional)<input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={200} /></label>
      </div>
      <div className="acoes">
        <button type="button" className="botao" onClick={() => setAberto(false)}>Cancelar</button>
        <button type="button" className="botao principal" disabled={salvando || !imob} onClick={salvar}>{salvando ? 'Alterando…' : 'Alterar imobiliária'}</button>
      </div>
    </div>
  );
}

function CorretorResponsavel({ pasta, corretores, aoMudar }: { pasta: Pasta; corretores: { user_id: string; nome: string }[]; aoMudar: () => void }) {
  const { avisar } = useDialogos();
  const [salvando, setSalvando] = useState(false);
  const atual = pasta.criado_por_id ?? '';
  const mudar = async (novo: string) => {
    setSalvando(true);
    const { error } = await supabase.rpc('atribuir_corretor', { p_pasta: pasta.id, p_corretor: novo || null });
    setSalvando(false);
    if (error) { avisar(error.message.includes('CORRETOR_INVALIDO') ? 'Esse corretor não é da imobiliária desta pasta.' : 'Não foi possível trocar o corretor. Confira se a migração 029 foi aplicada.', 'erro'); return; }
    avisar(novo ? `Pasta atribuída a ${corretores.find((c) => c.user_id === novo)?.nome}.` : 'A pasta ficou sem corretor.');
    aoMudar();
  };
  const semNaLista = atual && !corretores.some((c) => c.user_id === atual);
  return (
    <div className="corretor-responsavel">
      <label>Corretor responsável
        <select value={atual} disabled={salvando} onChange={(e) => mudar(e.target.value)}>
          <option value="">Sem corretor</option>
          {semNaLista && <option value={atual}>(login removido ou de outra imobiliária)</option>}
          {corretores.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}
        </select>
      </label>
      <span className="dica">{corretores.length ? 'Ele vê a pasta, o funil e o andamento das unidades desta venda.' : 'Esta imobiliária ainda não tem corretores cadastrados.'}</span>
    </div>
  );
}

// ---------------------------------------------------------------------
function HistoricoPasta({ pastaId, recarga }: { pastaId: string; recarga: number }) {
  const [itens, setItens] = useState<{ id: number; acao: string; detalhes: Record<string, unknown> | null; usuario_email: string | null; criado_em: string }[]>([]);
  useEffect(() => {
    supabase.from('historico_pastas').select('*').eq('pasta_id', pastaId).order('criado_em', { ascending: false }).limit(50)
      .then(({ data }) => setItens((data as typeof itens) ?? []));
  }, [pastaId, recarga]);
  if (!itens.length) return null;
  const descrever = (d: Record<string, unknown> | null) => {
    if (!d) return '';
    if (Array.isArray(d.campos)) return `Campos: ${(d.campos as string[]).map((c) => c.replace(/_/g, ' ')).join(', ')}`;
    return [d.codigo, d.documento, d.arquivo, d.unidade && `Unidade ${d.unidade}`, d.corretor && `Corretor: ${d.corretor}`, d.motivo && `Motivo: ${d.motivo}`].filter(Boolean).join('; ');
  };
  return (
    <div className="cartao">
      <h3>Histórico da pasta</h3>
      <ol className="historico">
        {itens.map((h) => (
          <li key={h.id}>
            <strong>{h.acao}</strong>
            {h.detalhes && <span className="motivo">{descrever(h.detalhes)}</span>}
            <span className="quem">{h.usuario_email}, {formatarDataHora(h.criado_em)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ---------------------------------------------------------------------
// Cliente desistiu → Devolução de Pix (se havia Pix) → Cliente cancelado
// ---------------------------------------------------------------------
function Desistencia({ pasta, equipe, aoMudar }: { pasta: Pasta; equipe: boolean; aoMudar: () => void }) {
  const { confirmar, avisar } = useDialogos();
  const [abrir, setAbrir] = useState(false);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const registrar = async () => {
    setErro('');
    if (!texto.trim()) { setErro('Informe o motivo da desistência.'); return; }
    if (!(await confirmar({ titulo: `Registrar a desistência de ${pasta.comprador_nome}?`, texto: 'Se houver Pix cadastrado, a pasta vai para a fila de Devolução de Pix; sem Pix, o cliente fica cancelado. A pasta deixa de receber documentos. Não dá para desfazer pelo sistema.', confirmar: 'Cliente desistiu', perigo: true }))) return;
    setEnviando(true);
    const { data, error } = await supabase.rpc('cliente_desistiu', { p_pasta: pasta.id, p_motivo: texto });
    setEnviando(false);
    if (error) {
      setErro(error.message.includes('UNIDADE_VINCULADA') ? 'Esta pasta tem unidade em negociação no espelho. Libere a unidade no espelho e registre a desistência de novo.'
        : error.message.includes('JA_DESISTIU') ? 'A desistência já foi registrada.'
        : 'Não foi possível registrar a desistência. Tente novamente.');
      return;
    }
    avisar((data as Pasta).status === 'devolucao_pix' ? 'Desistência registrada. A pasta foi para a Devolução de Pix.' : 'Desistência registrada. Cliente cancelado.');
    setAbrir(false); setTexto(''); aoMudar();
  };

  const devolvido = async () => {
    setErro('');
    if (!(await confirmar({ titulo: 'Confirmar a devolução do Pix?', texto: 'Confirme só depois de o Pix ter sido devolvido ao cliente. A pasta passa a "Cliente cancelado".', confirmar: 'Pix devolvido' }))) return;
    setEnviando(true);
    const { error } = await supabase.rpc('confirmar_devolucao_pix', { p_pasta: pasta.id, p_obs: texto });
    setEnviando(false);
    if (error) { setErro('Não foi possível confirmar a devolução. Tente novamente.'); return; }
    avisar('Pix devolvido. Cliente cancelado.');
    setTexto(''); aoMudar();
  };

  if (pasta.status === 'devolucao_pix' || pasta.status === 'cancelada') {
    return (
      <div className={`desistencia ${pasta.status}`}>
        <p><strong>{pasta.status === 'devolucao_pix' ? 'Cliente desistiu: devolver o Pix' : 'Cliente cancelado'}</strong></p>
        <p className="dica">
          Desistência registrada{pasta.desistencia_em && <> em {formatarDataHora(pasta.desistencia_em)}</>}{pasta.desistencia_por && <> por {pasta.desistencia_por}</>}.
          {pasta.desistencia_motivo && <> Motivo: {pasta.desistencia_motivo}.</>}
          {pasta.pix_devolvido_em && <> Pix devolvido em {formatarDataHora(pasta.pix_devolvido_em)}{pasta.pix_devolvido_por && <> por {pasta.pix_devolvido_por}</>}{pasta.pix_devolucao_obs && <> ({pasta.pix_devolucao_obs})</>}.</>}
        </p>
        {pasta.status === 'devolucao_pix' && (equipe ? (
          <div className="desistencia-acao">
            <label>Observação da devolução (opcional)<input value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={500} placeholder="Ex.: devolvido pelo Itaú em 25/11, comprovante no e-mail" /></label>
            <button className="botao principal" disabled={enviando} onClick={devolvido}>{enviando ? 'Salvando…' : 'Pix devolvido: mover para Cliente cancelado'}</button>
          </div>
        ) : <p className="dica">O administrativo devolve o Pix em até 48 horas e depois marca a pasta como Cliente cancelado.</p>)}
        {erro && <p className="erro">{erro}</p>}
      </div>
    );
  }

  return (
    <div className="desistencia">
      {!abrir ? (
        <button type="button" className="botao perigo" onClick={() => setAbrir(true)}>Cliente desistiu</button>
      ) : (
        <div className="desistencia-acao">
          <label>Motivo da desistência<input autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={500} placeholder="Ex.: comprou em outro empreendimento" /></label>
          <button type="button" className="botao" onClick={() => { setAbrir(false); setErro(''); }}>Voltar</button>
          <button type="button" className="botao perigo" disabled={enviando} onClick={registrar}>{enviando ? 'Registrando…' : 'Registrar desistência'}</button>
        </div>
      )}
      {erro && <p className="erro">{erro}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------
// Submissão ao incorporador
// ---------------------------------------------------------------------
function Submissao({ pasta, equipe, aoSubmeter }: { pasta: Pasta; equipe: boolean; aoSubmeter: () => void }) {
  const { confirmar, avisar } = useDialogos();
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  if (pasta.codigo_aprovacao) {
    return (
      <div className="submissao feita">
        <p><strong>Submetida ao incorporador</strong> com o código <span className="mono">{pasta.codigo_aprovacao}</span>
          {pasta.submetida_em && <> em {formatarDataHora(pasta.submetida_em)}</>}{pasta.submetida_por && <> por {pasta.submetida_por}</>}.</p>
        {!equipe && <p className="dica">Os dados do comprador ficam bloqueados para edição. Documentos recusados podem ser substituídos abaixo.</p>}
      </div>
    );
  }

  const pronta = pasta.status === 'pronta';
  const submeter = async () => {
    if (!(await confirmar({ titulo: 'Submeter ao incorporador?', texto: 'A pasta recebe o código de aprovação (PA) e os dados do comprador deixam de poder ser editados pela imobiliária.', confirmar: 'Submeter pasta' }))) return;
    setErro(''); setEnviando(true);
    const { error } = await supabase.rpc('submeter_pasta', { p_pasta: pasta.id });
    setEnviando(false);
    if (error) {
      setErro(error.message.includes('DOCUMENTOS_FALTANDO') ? 'Ainda falta anexar documento obrigatório.'
        : error.message.includes('PIX_PENDENTE') ? 'O Pix do sinal ainda não foi pago.'
        : error.message.includes('REGIME_NAO_INFORMADO') ? 'Informe o regime de bens do casamento (Editar dados) antes de submeter.'
        : error.message.includes('DADOS_CONJUGE_INCOMPLETOS') ? 'Preencha nome, CPF e profissão do cônjuge antes de submeter.'
        : error.message.includes('DADOS_INCOMPLETOS') ? 'Preencha telefone, e-mail e profissão do comprador antes de submeter.'
        : 'Não foi possível submeter a pasta. Tente novamente.');
      return;
    }
    avisar('Pasta submetida ao incorporador.');
    aoSubmeter();
  };
  return (
    <div className={`submissao${pronta ? ' pronta' : ''}`}>
      <div>
        <p><strong>{pronta ? 'Todos os documentos obrigatórios foram anexados.' : 'Pasta em preparação.'}</strong></p>
        <p className="dica">{pronta
          ? 'Submeta a pasta para o incorporador analisar. Ela receberá um código de aprovação (PA).'
          : equipe ? 'A imobiliária ainda não anexou todos os documentos obrigatórios. A análise começa depois que a pasta for submetida.'
            : 'Anexe todos os documentos marcados como obrigatórios para liberar o envio ao incorporador.'}</p>
        {erro && <p className="erro">{erro}</p>}
      </div>
      <button className="botao principal" disabled={!pronta || enviando} onClick={submeter}>
        {enviando ? 'Submetendo…' : 'Submeter ao incorporador'}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------
// Resumo: quantidade de pastas por status, agrupadas por imobiliária (equipe) ou corretor (imobiliária)
// ---------------------------------------------------------------------
function ResumoPastas({ pastas, chave, titulo, escopo }: {
  pastas: PastaResumo[]; chave: (p: PastaResumo) => string; titulo: string; escopo: string;
}) {
  const grupos = new Map<string, Record<string, number>>();
  pastas.forEach((p) => {
    const k = chave(p);
    const g = grupos.get(k) ?? {};
    g[p.status] = (g[p.status] ?? 0) + 1;
    grupos.set(k, g);
  });
  const total = (g: Record<string, number>) => Object.values(g).reduce((a, b) => a + b, 0);
  // ordenação pelo cabeçalho: nome (A→Z) ou qualquer coluna de números (maior primeiro); clicar de novo inverte
  const [ordem, setOrdem] = useState<{ col: string; desc: boolean }>({ col: 'nome', desc: false });
  const valor = (nome: string, g: Record<string, number>) => (ordem.col === 'nome' ? 0 : ordem.col === 'total' ? total(g) : g[ordem.col] ?? 0);
  const linhas = [...grupos.entries()].sort((a, b) => {
    const d = ordem.col === 'nome' ? a[0].localeCompare(b[0], 'pt-BR') : valor(a[0], a[1]) - valor(b[0], b[1]);
    return (ordem.desc ? -d : d) || a[0].localeCompare(b[0], 'pt-BR');
  });
  const ordenar = (col: string) => setOrdem((o) => (o.col === col ? { col, desc: !o.desc } : { col, desc: col !== 'nome' }));
  const cab = (col: string, rotulo: string) => (
    <th key={col} aria-sort={ordem.col === col ? (ordem.desc ? 'descending' : 'ascending') : 'none'}>
      <button type="button" className="ordenar" onClick={() => ordenar(col)} title="Clique para ordenar">
        {rotulo}<span className="seta" aria-hidden="true">{ordem.col === col ? (ordem.desc ? ' ▼' : ' ▲') : ''}</span>
      </button>
    </th>
  );
  const geral: Record<string, number> = {};
  linhas.forEach(([, g]) => Object.entries(g).forEach(([k, v]) => { geral[k] = (geral[k] ?? 0) + v; }));
  return (
    <div className="cartao resumo-pastas">
      <h3>Resumo por {titulo.toLowerCase()}</h3>
      <p className="sub">Considerando {escopo}{linhas.length ? '' : ': nenhuma pasta'}.</p>
      {linhas.length > 0 && (
        <div className="tabela-rolagem">
          <table className="tabela compacta numeros">
            <thead>
              <tr>{cab('nome', titulo)}{STATUS_PASTA.map((s) => cab(s.valor, s.rotulo))}{cab('total', 'Total')}</tr>
            </thead>
            <tbody>
              {linhas.map(([nome, g]) => (
                <tr key={nome}>
                  <td>{nome}</td>
                  {STATUS_PASTA.map((s) => <td key={s.valor}>{g[s.valor] ?? '—'}</td>)}
                  <td><strong>{total(g)}</strong></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>Total</td>{STATUS_PASTA.map((s) => <td key={s.valor}>{geral[s.valor] ?? '—'}</td>)}<td>{total(geral)}</td></tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

/** Filtro de status com vários marcados (nenhum marcado = todos). */
function FiltroStatus({ marcados, aoMudar }: { marcados: string[]; aoMudar: (v: string[]) => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const fora = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);
  const rotulo = marcados.length === 0 ? 'Todos os status'
    : marcados.length === 1 ? STATUS_PASTA.find((s) => s.valor === marcados[0])?.rotulo ?? '1 status'
    : `${marcados.length} status`;
  const alternar = (v: string) => aoMudar(marcados.includes(v) ? marcados.filter((x) => x !== v) : [...marcados, v]);
  return (
    <details className="filtro-multiplo" ref={ref}>
      <summary aria-label="Filtrar por status">{rotulo}</summary>
      <div className="filtro-multiplo-lista">
        {STATUS_PASTA.map((s) => (
          <label key={s.valor}><input type="checkbox" checked={marcados.includes(s.valor)} onChange={() => alternar(s.valor)} /> {s.rotulo}</label>
        ))}
        <button type="button" className="mini" disabled={!marcados.length} onClick={() => aoMudar([])}>Limpar (todos)</button>
      </div>
    </details>
  );
}
