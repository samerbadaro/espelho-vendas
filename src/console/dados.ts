// Console Gestor SV: banco próprio (projeto "console") e chamadas ao servidor para mexer no sistema dos clientes.
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_CONSOLE_SUPABASE_URL as string | undefined;
const chave = import.meta.env.VITE_CONSOLE_PUBLISHABLE_KEY as string | undefined;
export const consoleConfigurado = !!(url && chave);

export const cs = createClient(url || 'http://localhost', chave || 'sem-chave', {
  auth: { storageKey: 'gestorsv-console', persistSession: true, autoRefreshToken: true },
});

export type Papel = 'admin' | 'comercial' | 'leitura';
export type Situacao = 'prospect' | 'negociacao' | 'implantacao' | 'ativo' | 'suspenso' | 'encerrado';
export const SITUACOES: { v: Situacao; r: string }[] = [
  { v: 'prospect', r: 'Prospect' }, { v: 'negociacao', r: 'Em negociação' }, { v: 'implantacao', r: 'Implantação' },
  { v: 'ativo', r: 'Ativo' }, { v: 'suspenso', r: 'Suspenso' }, { v: 'encerrado', r: 'Encerrado' },
];
export const nomeSituacao = (s: string) => SITUACOES.find((x) => x.v === s)?.r ?? s;

export const PLANOS = [
  { v: 'essencial', r: 'Essencial', sugerido: 930 },
  { v: 'comercial', r: 'Comercial', sugerido: 1867.5 },
  { v: 'completo', r: 'Completo', sugerido: 3180 },
  { v: 'plataforma', r: 'Plataforma da incorporadora', sugerido: 555 },
  { v: 'posvenda', r: 'Pós-venda', sugerido: 300 },
] as const;
export const nomePlano = (p: string | null | undefined) => PLANOS.find((x) => x.v === p)?.r ?? p ?? '—';

export interface Cliente {
  id: string; nome: string; slug: string | null; cnpj: string | null; cidade: string | null; uf: string | null;
  contato_nome: string | null; contato_email: string | null; contato_telefone: string | null;
  situacao: Situacao; responsavel: string | null; origem: string | null; observacoes: string | null;
  sistema_incorporadora_id: string | null; criado_em: string; atualizado_em: string;
}
export interface Contrato {
  id: string; cliente_id: string; empreendimento_nome: string | null; sistema_empreendimento_id: string | null;
  plano: string; valor_mensal: number; implantacao: number; desconto_pct: number; inicio: string | null;
  vigencia_meses: number | null; situacao: 'proposta' | 'ativo' | 'encerrado'; observacoes: string | null;
}
export interface Briefing {
  id: string; cliente_id: string; nome: string; dados: DadosBriefing; status: 'rascunho' | 'criado';
  sistema_empreendimento_id: string | null; demanda: string | null; demanda_status: 'aberta' | 'em_andamento' | 'entregue' | null;
  criado_por: string | null; criado_em: string;
}
export interface DadosBriefing {
  slug?: string; sigla?: string; tipo?: 'vertical' | 'horizontal'; plano?: string; cidade?: string; endereco?: string;
  lancamento?: string; entrega?: string;
  predio?: { primeiro?: number; ultimo?: number; por_andar?: number; finais?: { area?: string; tipologia?: string }[] };
  estrutura?: import('../estrutura').Estrutura;
  quadras?: string; tabelas?: string; captacoes?: string; pix_obrigatorio?: boolean; aprovacao?: string;
  imobiliarias?: string; cores?: string; minuta?: string; d4sign?: string; observacoes?: string;
}
export interface Membro { email: string; nome: string; papel: Papel; ativo: boolean }

// --- o que vem do sistema
export interface IncSistema { id: string; slug: string; nome: string; ativo: boolean; plano_padrao: string; modulos: string[]; usuarios: number; ultimo_acesso: string | null }
export interface EmpSistema {
  id: string; incorporadora_id: string; nome: string; slug: string; sigla: string; tipo: string; ativo: boolean; plano: string;
  modulos: string[]; desligados_pela_empresa?: string[]; unidades: number; vendidas: number; pastas_mes: number; criado_em: string;
}
export interface Resumo {
  incorporadoras: IncSistema[]; empreendimentos: EmpSistema[];
  ajustes: { incorporadora_id: string; empreendimento_id: string | null; modulo: string; ligado: boolean }[];
  modulos: { codigo: string; nome: string; nivel: 'empreendimento' | 'incorporadora'; grupo: string; descricao: string | null; depende: string | null }[];
  planos: { codigo: string; nome: string; nivel: string; modulos: string[] }[];
}

/** Chama o servidor (Worker) com o login do Console. */
export async function apiConsole<T = Record<string, unknown>>(caminho: string, corpo: unknown = {}): Promise<T & { erro?: string }> {
  const { data } = await cs.auth.getSession();
  try {
    const r = await fetch(`/api/console/${caminho}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` },
      body: JSON.stringify(corpo),
    });
    return await r.json();
  } catch {
    return { erro: 'Sem conexão com o servidor. Tente de novo.' } as T & { erro?: string };
  }
}

export const brl = (v: number | null | undefined) => (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const dataBR = (s: string | null | undefined) => (s ? new Date(s.length === 10 ? s + 'T12:00:00' : s).toLocaleDateString('pt-BR') : '—');
export const slugDe = (nome: string) => nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
/** Domínio dos endereços das incorporadoras (o do próprio Console, sem o "console."). */
export const dominio = () => {
  const h = window.location.hostname.split('.');
  return h[0] === 'console' && h.length > 2 ? h.slice(1).join('.') : 'gestorsv.com.br';
};
