import { useEffect, useState } from 'react';
import { supabase } from './dados';
import { comBase, semBase } from './rotaEmp';

// ---------- Rotas internas do painel (/painel, /painel/pastas, /painel/pastas/<id>, ...) ----------
export function useRota() {
  const [rota, setRota] = useState(semBase(window.location.pathname));
  useEffect(() => {
    const aoVoltar = () => setRota(semBase(window.location.pathname));
    window.addEventListener('popstate', aoVoltar);
    return () => window.removeEventListener('popstate', aoVoltar);
  }, []);
  return rota.replace(/\/+$/, '') || '/';
}
export function ir(caminho: string) {
  window.history.pushState({}, '', comBase(caminho));
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

// ---------- Formatação ----------
export const soDigitos = (s: string) => s.replace(/\D/g, '');

export function formatarCPF(s: string | null | undefined) {
  const d = soDigitos(s || '').slice(0, 11);
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

export function cpfValido(s: string) {
  const d = soDigitos(s);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

export function formatarTelefone(s: string | null | undefined) {
  const d = soDigitos(s || '').slice(0, 11);
  if (d.length <= 10) return d.replace(/(\d{2})(\d)/, '($1) $2').replace(/(\d{4})(\d{1,4})$/, '$1-$2');
  return d.replace(/(\d{2})(\d)/, '($1) $2').replace(/(\d{5})(\d{1,4})$/, '$1-$2');
}

export const formatarData = (iso: string | null | undefined) =>
  iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('pt-BR') : '—';

export const formatarTamanho = (b: number | null | undefined) =>
  b == null ? '' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

// ---------- Domínio das pastas ----------
export type EstadoCivil = 'solteiro' | 'casado' | 'uniao_estavel' | 'divorciado' | 'viuvo';
export const ESTADOS_CIVIS: { valor: EstadoCivil; rotulo: string }[] = [
  { valor: 'solteiro', rotulo: 'Solteiro(a)' },
  { valor: 'casado', rotulo: 'Casado(a)' },
  { valor: 'uniao_estavel', rotulo: 'União estável' },
  { valor: 'divorciado', rotulo: 'Divorciado(a)' },
  { valor: 'viuvo', rotulo: 'Viúvo(a)' },
];
export const temConjuge = (e: EstadoCivil) => e === 'casado' || e === 'uniao_estavel';

export type RegimeBens = 'comunhao_parcial' | 'comunhao_universal' | 'separacao_total' | 'separacao_obrigatoria' | 'participacao_aquestos';
export const REGIMES: { valor: RegimeBens; rotulo: string }[] = [
  { valor: 'comunhao_parcial', rotulo: 'Comunhão parcial de bens' },
  { valor: 'comunhao_universal', rotulo: 'Comunhão universal de bens' },
  { valor: 'separacao_total', rotulo: 'Separação total de bens' },
  { valor: 'separacao_obrigatoria', rotulo: 'Separação obrigatória de bens' },
  { valor: 'participacao_aquestos', rotulo: 'Participação final nos aquestos' },
];
export const ehSeparacao = (r: string | null | undefined) => r === 'separacao_total' || r === 'separacao_obrigatoria';
/** O cônjuge entra no contrato (dados e documentos exigidos)? Mesma regra do banco (conjuge_no_contrato). */
export const conjugeNoContrato = (e: EstadoCivil, regime: string | null | undefined, participa: boolean | null | undefined, tipo: string | null | undefined = 'pf') =>
  (tipo ?? 'pf') === 'pf' && temConjuge(e) && (!ehSeparacao(regime) || participa !== false);
export type TipoPessoa = 'pf' | 'pj';

export type StatusPasta = 'incompleta' | 'pronta' | 'aguardando_analise' | 'em_analise' | 'pendente_correcao' | 'aprovada' | 'devolucao_pix' | 'cancelada';
export const STATUS_PASTA: { valor: StatusPasta; rotulo: string }[] = [
  { valor: 'incompleta', rotulo: 'Incompleta' },
  { valor: 'pronta', rotulo: 'Pronta para submeter' },
  { valor: 'aguardando_analise', rotulo: 'Aguardando análise' },
  { valor: 'em_analise', rotulo: 'Em análise' },
  { valor: 'pendente_correcao', rotulo: 'Pendente de correção' },
  { valor: 'aprovada', rotulo: 'Documentação aprovada' },
  { valor: 'devolucao_pix', rotulo: 'Devolução de Pix' },
  { valor: 'cancelada', rotulo: 'Cliente cancelado' },
];
/** Cliente desistiu: a pasta sai do fluxo (devolução de Pix ou cancelada). */
export const desistiu = (s: string) => s === 'devolucao_pix' || s === 'cancelada';
export const rotuloPasta = (s: StatusPasta) => STATUS_PASTA.find((x) => x.valor === s)?.rotulo ?? s;

export type StatusDocumento = 'enviado' | 'em_analise' | 'aprovado' | 'recusado';
export const ROTULO_DOC: Record<StatusDocumento | 'pendente', string> = {
  pendente: 'Pendente', enviado: 'Enviado', em_analise: 'Em análise', aprovado: 'Aprovado', recusado: 'Recusado',
};

export interface Perfil {
  user_id: string;
  email: string;
  nome: string | null;
  papel: 'admin' | 'vendas' | 'imobiliaria' | 'corretor' | 'recepcao';
  imobiliaria_id: string | null;
  trocar_senha: boolean;
  cpf?: string | null;
  creci?: string | null;
}

export const CAMPOS_PERFIL = 'user_id, email, nome, papel, imobiliaria_id, trocar_senha, cpf, creci';

export function formatarCNPJ(s: string | null | undefined) {
  const d = soDigitos(s || '').slice(0, 14);
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
}

export function cnpjValido(s: string) {
  const d = soDigitos(s);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r = pesos.reduce((a, p, i) => a + p * Number(d[i]), 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

export const nomeCompleto = (s: string | null | undefined) => (s ?? '').trim().split(/\s+/).length >= 2;

/** Mensagens das regras de cadastro (CPF, CNPJ, CRECI). */
export const ERROS_CADASTRO: Record<string, string> = {
  NOME_COMPLETO_OBRIGATORIO: 'Informe o nome completo (nome e sobrenome).',
  CPF_INVALIDO: 'O CPF não é válido. Confira os números.',
  CRECI_OBRIGATORIO: 'Informe o CRECI PF.',
  CNPJ_INVALIDO: 'O CNPJ não é válido. Confira os números.',
  CRECI_PJ_OBRIGATORIO: 'Informe o CRECI PJ da imobiliária.',
  CNPJ_EM_USO: 'Este CNPJ já está cadastrado em outra imobiliária.',
  NOME_EM_USO: 'Já existe uma imobiliária com esse nome.',
  NOME_OBRIGATORIO: 'Informe o nome da imobiliária.',
  SEM_PERMISSAO: 'Você não tem permissão para alterar estes dados.',
};

/** Chama o servidor (/api) com o login atual. */
export async function chamarApi(caminho: string, corpo: unknown): Promise<{ ok?: boolean; erro?: string; existente?: boolean; url?: string; nome_zip?: string; arquivos?: { nome: string; url: string }[] }> {
  const enviar = (token: string) => fetch(caminho, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo),
  });
  const { data } = await supabase.auth.getSession();
  try {
    let r = await enviar(data.session?.access_token ?? '');
    // sessão vencida (aba aberta há muito tempo): renova uma vez e tenta de novo
    if (r.status === 401) {
      const { data: novo } = await supabase.auth.refreshSession();
      if (novo.session) r = await enviar(novo.session.access_token);
    }
    return await r.json();
  } catch {
    return { erro: 'Sem conexão com o servidor. Verifique a internet.' };
  }
}

export function gerarSenha() {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const v = new Uint32Array(10);
  crypto.getRandomValues(v);
  return Array.from(v, (n) => letras[n % letras.length]).join('');
}

/** Resume uma lista de códigos para caber numa linha: "PR-0080 a PR-0109" quando
 *  são seguidos; "PR-0074, PR-0075 e mais 4" quando não. Até 3 itens, mostra todos. */
export function resumirLista(itens: string[]): string {
  if (itens.length <= 3) return itens.join(', ');
  const partes = itens.map((s) => /^(.*?)(\d+)$/.exec(s));
  const seguidos = partes.every((m, i) => m && m[1] === partes[0]![1]
    && (i === 0 || Number(m[2]) === Number(partes[i - 1]![2]) + 1));
  if (seguidos) return `${itens[0]} a ${itens[itens.length - 1]}`;
  return `${itens[0]}, ${itens[1]} e mais ${itens.length - 2}`;
}

/** VGV compacto para cards e colunas: "R$ 12,35 mi", "R$ 414 mil". */
export function fmtVgv(v: number): string {
  if (Math.abs(v) >= 1e6) return `R$ ${(v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
  if (Math.abs(v) >= 1e3) return `R$ ${Math.round(v / 1e3).toLocaleString('pt-BR')} mil`;
  return `R$ ${Math.round(v).toLocaleString('pt-BR')}`;
}
