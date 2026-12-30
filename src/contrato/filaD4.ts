// Previsão da fila de envio da D4Sign (migração 141): simula a cota por hora para dizer quando cada envelope sai.
export interface ConfigFila { limite_hora: number; hora_inicio: number; hora_fim: number; pausada: boolean; pausa_ate: string | null }
export interface ItemFila { envelope: string; proposta: string | null; situacao: 'aguardando' | 'enviando' | 'erro'; faltam: number; erro: string | null; entrou_em: string; entrou_por: string | null; unidade: string | null; codigo: string | null; cliente: string | null }
export interface SituacaoFila { config: ConfigFila; chamadas: string[]; itens: ItemFila[] }

const HORA = 3_600_000, MIN = 60_000, BRT = 3 * HORA; // Brasília: UTC-3, sem horário de verão

/** Se a hora cair fora do horário de envio automático, leva para a próxima abertura. */
function noHorario(t: number, c: ConfigFila): number {
  const local = new Date(t - BRT), h = local.getUTCHours();
  if (h >= c.hora_inicio && h < c.hora_fim) return t;
  const dia = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + BRT;
  return dia + (h < c.hora_inicio ? 0 : 24 * HORA) + c.hora_inicio * HORA;
}

/** Hora prevista de cada envelope que aguarda (nulo com a fila pausada). */
export function preverFila(s: SituacaoFila, agora = Date.now()): Map<string, number | null> {
  const saida = new Map<string, number | null>();
  const usadas = s.chamadas.map((x) => new Date(x).getTime()).sort((a, b) => a - b);
  let t = Math.max(agora, s.config.pausa_ate ? new Date(s.config.pausa_ate).getTime() : 0);
  for (const i of s.itens) {
    if (i.situacao === 'erro') continue;
    if (i.situacao === 'enviando') { for (let k = 0; k < i.faltam; k++) usadas.push(agora); continue; }
    if (s.config.pausada) { saida.set(i.envelope, null); continue; }
    t = noHorario(t, s.config);
    // espera as chamadas mais antigas completarem 1 hora até caber o envio inteiro
    const janela = usadas.filter((x) => x > t - HORA).sort((a, b) => a - b);
    const sobra = janela.length + i.faltam - s.config.limite_hora;
    if (sobra > 0) t = noHorario(Math.max(t, janela[Math.min(sobra, janela.length) - 1] + HORA), s.config);
    saida.set(i.envelope, t);
    for (let k = 0; k < i.faltam; k++) usadas.push(t);
    t += MIN; // a rotina envia um por minuto
  }
  return saida;
}

/** "agora", "hoje às 14:10", "amanhã às 07:00" ou "02/01 às 07:00". */
export function textoPrevisao(t: number | null | undefined, agora = Date.now()): string {
  if (t == null) return 'fila pausada';
  if (t - agora < 2 * MIN) return 'em instantes';
  const dia = (x: number) => Math.floor((x - BRT) / (24 * HORA));
  const d = new Date(t - BRT), p = (n: number) => String(n).padStart(2, '0');
  const hora = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  const dif = dia(t) - dia(agora);
  return `${dif === 0 ? 'hoje' : dif === 1 ? 'amanhã' : `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}`} por volta das ${hora}`;
}
