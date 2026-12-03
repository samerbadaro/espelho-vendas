// Acesso ao banco do cronograma de incorporação.
import { supabase } from '../dados';
import type { Status, TarefaEntrada } from './motor';

export type Tarefa = TarefaEntrada & {
  id: string; projeto_id: string; responsavel: string | null; emails: string[]; impedimento_desde: string | null;
  inicio_prev: string | null; fim_prev: string | null; folga: number | null; critica: boolean;
  observacao: string | null; atualizado_em: string; atualizado_por: string | null;
  antes_concluir: { status: Status; pct: number; inicio_real: string | null } | null;
};
export type CronoProjeto = {
  id: string; nome: string; cidade: string | null; empreendimento_id: string | null; gestao_projeto_id: string | null;
  inicio: string | null; base_em: string | null; observacao: string | null; arquivado: boolean; criado_em: string;
};
export async function listarCronoProjetos(): Promise<CronoProjeto[]> {
  const { data, error } = await supabase.from('crono_projetos').select('*').order('arquivado').order('criado_em', { ascending: false });
  if (error) throw error;
  return (data ?? []) as CronoProjeto[];
}
export async function lerCronoProjeto(id: string): Promise<CronoProjeto | null> {
  const { data } = await supabase.from('crono_projetos').select('*').eq('id', id).maybeSingle();
  return data as CronoProjeto | null;
}
export type Evento = { id: number; tarefa_id: string | null; quando: string; quem: string | null; o_que: string };
export type Modelo = { id: string; nome: string; padrao: boolean };
export type Feriado = { id: string; data: string; nome: string; cidade: string | null };

export async function lerTarefas(projeto: string): Promise<Tarefa[]> {
  const { data, error } = await supabase.from('crono_tarefas').select('*').eq('projeto_id', projeto).order('ordem');
  if (error) throw error;
  return (data ?? []) as Tarefa[];
}
export async function lerEventos(projeto: string, limite = 60): Promise<Evento[]> {
  const { data } = await supabase.from('crono_eventos').select('id, tarefa_id, quando, quem, o_que').eq('projeto_id', projeto).order('quando', { ascending: false }).limit(limite);
  return (data ?? []) as Evento[];
}
export async function lerModelos(): Promise<Modelo[]> {
  const { data } = await supabase.from('crono_modelos').select('id, nome, padrao').order('padrao', { ascending: false }).order('nome');
  return (data ?? []) as Modelo[];
}
/** Feriados nacionais + os da cidade do projeto (comparação sem acento e sem caixa). */
export async function lerFeriados(cidade: string | null): Promise<Feriado[]> {
  const { data } = await supabase.from('feriados').select('id, data, nome, cidade').order('data');
  const norm = (s: string | null) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[-,/]/)[0].trim();
  return ((data ?? []) as Feriado[]).filter((f) => !f.cidade || (cidade && norm(f.cidade) === norm(cidade)));
}
export async function atualizarTarefa(id: string, campos: Partial<Tarefa>) {
  const { error } = await supabase.from('crono_tarefas').update(campos).eq('id', id);
  if (error) throw error;
}
export const ROTULO_STATUS: Record<Status, string> = { nao_iniciada: 'Não iniciada', em_andamento: 'Em andamento', concluida: 'Concluída' };
export const mensagemCrono = (e: unknown) => {
  const t = String((e as { message?: string })?.message ?? e ?? '');
  if (t.includes('CRONOGRAMA_INICIADO')) return 'O cronograma já tem ações iniciadas ou concluídas: não dá para recriar a partir do modelo.';
  if (t.includes('SEM_PERMISSAO')) return 'Somente o administrador altera o cronograma.';
  if (t.includes('predecessoras')) return 'Predecessoras: use números separados por ";" (ex.: 14;15II;16+3).';
  if (t.includes('duplicate') || t.includes('unique')) return 'Já existe um item com esse nome ou código.';
  return 'Não foi possível salvar. Tente de novo.';
};
