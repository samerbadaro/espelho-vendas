// Motor do cronograma de incorporação: datas em dias úteis, predecessoras, folga e caminho crítico.
// Puro (sem banco e sem tela), testado em testes/cronograma.ts.
//
// Convenção igual à da planilha (DIATRABALHO do Excel): término = início + duração em dias úteis
// (duração 0 = marco, termina no mesmo dia) e a sucessora começa no dia do término da predecessora.
// Predecessoras: "5" ou "5TI" (término→início), "5II" (início→início), "5TT" (término→término),
// "5IT" (início→término), com atraso opcional: "5+3", "5II-2". Várias separadas por ";".

export type Status = 'nao_iniciada' | 'em_andamento' | 'concluida';
export type TarefaEntrada = {
  codigo: number; pai: number | null; ordem: number; nome: string; nivel: number; grupo: boolean; aplica: boolean;
  duracao: number; predecessoras: string; status: Status; pct: number; impedimento: string | null;
  inicio_real: string | null; fim_real: string | null; inicio_base: string | null; fim_base: string | null;
};
export type Situacao = 'concluida' | 'em_andamento' | 'impedida' | 'liberada' | 'aguardando' | 'nao_aplica';
export type TarefaCalculada = {
  codigo: number; inicio: string; fim: string; folga: number | null; critica: boolean; situacao: Situacao;
  liberada: boolean; vencida: boolean; atraso: number | null; pct: number; aguardando: number[];
};
export type Cronograma = {
  tarefas: Map<number, TarefaCalculada>;
  inicio: string; fim: string; fimBase: string | null; atraso: number | null;
  avisos: string[];
};

type Ligacao = { de: number; tipo: 'TI' | 'II' | 'TT' | 'IT'; atraso: number };

// ------------------------------------------------------------------ calendário de dias úteis
export class Calendario {
  private feriados: Set<string>;
  constructor(feriados: string[]) { this.feriados = new Set(feriados); }
  util(d: string) {
    const w = new Date(`${d}T12:00:00Z`).getUTCDay();
    return w !== 0 && w !== 6 && !this.feriados.has(d);
  }
  /** Como DIATRABALHO: anda n dias úteis (n < 0 volta); com n = 0 devolve a própria data. */
  somar(d: string, n: number): string {
    let x = new Date(`${d}T12:00:00Z`);
    const passo = n >= 0 ? 1 : -1;
    let falta = Math.abs(n);
    while (falta > 0) {
      x = new Date(x.getTime() + passo * 86400000);
      if (this.util(x.toISOString().slice(0, 10))) falta--;
    }
    return x.toISOString().slice(0, 10);
  }
  /** Dias úteis de a até b (positivo se b depois de a). */
  entre(a: string, b: string): number {
    if (a === b) return 0;
    const sinal = b > a ? 1 : -1;
    const [de, ate] = sinal > 0 ? [a, b] : [b, a];
    let n = 0;
    let x = new Date(`${de}T12:00:00Z`);
    const f = new Date(`${ate}T12:00:00Z`).getTime();
    while (x.getTime() < f) { x = new Date(x.getTime() + 86400000); if (this.util(x.toISOString().slice(0, 10))) n++; }
    return n * sinal;
  }
}

export function lerPredecessoras(t: string): { ligacoes: Ligacao[]; invalidas: string[] } {
  const ligacoes: Ligacao[] = []; const invalidas: string[] = [];
  for (const parte of (t || '').split(/[;,]/).map((s) => s.trim()).filter(Boolean)) {
    const m = parte.toUpperCase().replace(/\s+/g, '').match(/^(\d+)(TI|II|TT|IT|FS|SS|FF|SF)?([+-]\d+)?(D|DU)?$/);
    if (!m) { invalidas.push(parte); continue; }
    const mapa: Record<string, Ligacao['tipo']> = { TI: 'TI', FS: 'TI', II: 'II', SS: 'II', TT: 'TT', FF: 'TT', IT: 'IT', SF: 'IT' };
    ligacoes.push({ de: Number(m[1]), tipo: mapa[m[2] ?? 'TI'], atraso: m[3] ? Number(m[3]) : 0 });
  }
  return { ligacoes, invalidas };
}

export function calcularCronograma(tarefas: TarefaEntrada[], inicioProjeto: string, feriados: string[], hoje: string): Cronograma {
  const cal = new Calendario(feriados);
  const avisos: string[] = [];
  const porCodigo = new Map(tarefas.map((t) => [t.codigo, t]));
  const filhos = new Map<number, TarefaEntrada[]>();
  for (const t of tarefas) if (t.pai != null) filhos.set(t.pai, [...(filhos.get(t.pai) ?? []), t]);
  const ehGrupo = (t: TarefaEntrada) => t.grupo || (filhos.get(t.codigo)?.length ?? 0) > 0;
  const folhasDe = (c: number): TarefaEntrada[] => {
    const t = porCodigo.get(c); if (!t) return [];
    if (!ehGrupo(t)) return [t];
    return (filhos.get(c) ?? []).flatMap((f) => folhasDe(f.codigo));
  };
  const folhas = tarefas.filter((t) => !ehGrupo(t));
  const inicio0 = cal.util(inicioProjeto) ? inicioProjeto : cal.somar(inicioProjeto, 1);

  // ligações entre folhas (predecessora que é grupo vira as folhas dele)
  const preds = new Map<number, Ligacao[]>();
  const sucs = new Map<number, Ligacao[]>();
  for (const t of folhas) {
    const { ligacoes, invalidas } = lerPredecessoras(t.predecessoras);
    if (invalidas.length) avisos.push(`Predecessora inválida em ${t.codigo} (${t.nome}): ${invalidas.join(', ')}`);
    const lista: Ligacao[] = [];
    for (const l of ligacoes) {
      if (!porCodigo.has(l.de)) { avisos.push(`A ação ${t.codigo} (${t.nome}) aponta para a predecessora ${l.de}, que não existe.`); continue; }
      if (l.de === t.codigo) continue;
      const alvo = folhasDe(l.de);
      if (l.tipo === 'TI' || l.tipo === 'TT') for (const f of alvo) lista.push({ ...l, de: f.codigo });
      else if (alvo[0]) lista.push({ ...l, de: [...alvo].sort((a, b) => a.ordem - b.ordem)[0].codigo });
    }
    preds.set(t.codigo, lista);
    for (const l of lista) sucs.set(l.de, [...(sucs.get(l.de) ?? []), { ...l, de: t.codigo }]);
  }

  // ordem topológica (ciclo = aviso e a ligação de volta é ignorada)
  const ordem: number[] = []; const estado = new Map<number, 1 | 2>();
  const visitar = (c: number, caminho: number[]) => {
    if (estado.get(c) === 2) return;
    if (estado.get(c) === 1) { avisos.push(`Predecessoras em círculo: ${[...caminho, c].join(' → ')}`); return; }
    estado.set(c, 1);
    for (const l of preds.get(c) ?? []) {
      if (estado.get(l.de) === 1) { avisos.push(`Predecessoras em círculo entre ${l.de} e ${c}: a ligação foi ignorada.`); preds.set(c, (preds.get(c) ?? []).filter((x) => x !== l)); continue; }
      visitar(l.de, [...caminho, c]);
    }
    estado.set(c, 2); ordem.push(c);
  };
  for (const t of [...folhas].sort((a, b) => a.ordem - b.ordem)) visitar(t.codigo, []);

  // passada para frente
  const ini = new Map<number, string>(), fim = new Map<number, string>(), fimSemHoje = new Map<number, string>();
  const dur = (t: TarefaEntrada) => (t.aplica ? Math.max(0, Math.round(t.duracao)) : 0);
  for (const c of ordem) {
    const t = porCodigo.get(c)!;
    const d = dur(t);
    let s = inicio0;
    let fimMin: string | null = null;
    for (const l of preds.get(c) ?? []) {
      const ps = ini.get(l.de)!, pf = fim.get(l.de)!;
      if (l.tipo === 'TI') { const x = cal.somar(pf, l.atraso); if (x > s) s = x; }
      else if (l.tipo === 'II') { const x = cal.somar(ps, l.atraso); if (x > s) s = x; }
      else if (l.tipo === 'TT') { const x = cal.somar(pf, l.atraso); if (!fimMin || x > fimMin) fimMin = x; }
      else { const x = cal.somar(ps, l.atraso); if (!fimMin || x > fimMin) fimMin = x; }
    }
    if (fimMin) { const s2 = cal.somar(fimMin, -d); if (s2 > s) s = s2; }
    const fSem = cal.somar(s, d);
    fimSemHoje.set(c, fSem);
    let f = fSem;
    if (t.aplica && t.status === 'concluida') {
      s = t.inicio_real ?? s; f = t.fim_real ?? f;
      if (f < s) f = s;
    } else if (t.aplica && t.status === 'em_andamento') {
      s = t.inicio_real ?? s;
      const resta = Math.ceil(d * (1 - Math.min(99, t.pct) / 100));
      const pelaData = cal.somar(s, d);
      const pelaRestante = cal.somar(hoje > s ? hoje : s, resta);
      f = pelaData > pelaRestante ? pelaData : pelaRestante;
    } else if (t.aplica && s < hoje) {
      // ainda não começou: não pode começar no passado
      s = cal.util(hoje) ? hoje : cal.somar(hoje, 1);
      f = cal.somar(s, d);
    }
    ini.set(c, s); fim.set(c, f);
  }

  const aplicaveis = folhas.filter((t) => t.aplica);
  const fimProjeto = aplicaveis.reduce((m, t) => (fim.get(t.codigo)! > m ? fim.get(t.codigo)! : m), inicio0);

  // passada para trás (folga e caminho crítico)
  const lf = new Map<number, string>();
  for (const c of [...ordem].reverse()) {
    const t = porCodigo.get(c)!;
    const d = dur(t);
    let limite = fimProjeto;
    for (const l of sucs.get(c) ?? []) {
      const sd = dur(porCodigo.get(l.de)!);
      const lfS = lf.get(l.de) ?? fimProjeto;
      const lsS = cal.somar(lfS, -sd);
      let x: string;
      if (l.tipo === 'TI') x = cal.somar(lsS, -l.atraso);
      else if (l.tipo === 'II') x = cal.somar(cal.somar(lsS, -l.atraso), d);
      else if (l.tipo === 'TT') x = cal.somar(lfS, -l.atraso);
      else x = cal.somar(cal.somar(lfS, -l.atraso), d);
      if (x < limite) limite = x;
    }
    lf.set(c, limite);
  }

  const out = new Map<number, TarefaCalculada>();
  // ação que não se aplica é "transparente": vale o que ela própria esperava
  const satisfeita = (l: Ligacao, vistos = new Set<number>()): boolean => {
    const p = porCodigo.get(l.de)!;
    if (!p.aplica) {
      if (vistos.has(p.codigo)) return true;
      vistos.add(p.codigo);
      return (preds.get(p.codigo) ?? []).every((x) => satisfeita(x, vistos));
    }
    return l.tipo === 'TI' || l.tipo === 'TT' ? p.status === 'concluida' : p.status !== 'nao_iniciada';
  };
  const pendentesDe = (l: Ligacao, vistos = new Set<number>()): number[] => {
    const p = porCodigo.get(l.de)!;
    if (p.aplica) return satisfeita(l) ? [] : [p.codigo];
    if (vistos.has(p.codigo)) return [];
    vistos.add(p.codigo);
    return (preds.get(p.codigo) ?? []).flatMap((x) => pendentesDe(x, vistos));
  };
  for (const t of folhas) {
    const c = t.codigo;
    const ligs = preds.get(c) ?? [];
    const pendentes = ligs.flatMap((l) => pendentesDe(l));
    const liberada = t.aplica && t.status === 'nao_iniciada' && pendentes.length === 0;
    const folga = t.aplica && t.status !== 'concluida' ? cal.entre(fim.get(c)!, lf.get(c)!) : null;
    const situacao: Situacao = !t.aplica ? 'nao_aplica' : t.status === 'concluida' ? 'concluida' : t.impedimento ? 'impedida'
      : t.status === 'em_andamento' ? 'em_andamento' : liberada ? 'liberada' : 'aguardando';
    out.set(c, {
      codigo: c, inicio: ini.get(c)!, fim: fim.get(c)!, folga, critica: folga != null && folga <= 0,
      situacao, liberada, vencida: t.aplica && t.status !== 'concluida' && fimSemHoje.get(c)! < hoje,
      atraso: t.fim_base && t.aplica ? cal.entre(t.fim_base, fim.get(c)!) : null,
      pct: t.status === 'concluida' ? 100 : t.aplica ? t.pct : 0, aguardando: [...new Set(pendentes)],
    });
  }
  // grupos: datas das folhas, % ponderado pela duração
  const resumo = (c: number): TarefaCalculada => {
    const t = porCodigo.get(c)!;
    const fs = folhasDe(c).filter((x) => x.aplica);
    const calc = fs.map((x) => out.get(x.codigo)!).filter(Boolean);
    if (!calc.length) {
      const r: TarefaCalculada = { codigo: c, inicio: inicio0, fim: inicio0, folga: null, critica: false, situacao: 'nao_aplica', liberada: false, vencida: false, atraso: null, pct: 0, aguardando: [] };
      out.set(c, r); return r;
    }
    const peso = (x: TarefaEntrada) => Math.max(1, dur(x));
    const totalPeso = fs.reduce((s, x) => s + peso(x), 0);
    const pct = Math.round(fs.reduce((s, x) => s + peso(x) * out.get(x.codigo)!.pct, 0) / totalPeso);
    const inicio = calc.reduce((m, x) => (x.inicio < m ? x.inicio : m), calc[0].inicio);
    const fimG = calc.reduce((m, x) => (x.fim > m ? x.fim : m), calc[0].fim);
    const todas = calc.every((x) => x.situacao === 'concluida');
    const algum = calc.some((x) => x.situacao !== 'aguardando' && x.situacao !== 'liberada');
    const folgas = calc.map((x) => x.folga).filter((x): x is number => x != null);
    const fimBase = fs.map((x) => x.fim_base).filter((x): x is string => !!x).sort().pop() ?? null;
    const r: TarefaCalculada = {
      codigo: c, inicio, fim: fimG, folga: folgas.length ? Math.min(...folgas) : null, critica: calc.some((x) => x.critica),
      situacao: todas ? 'concluida' : calc.some((x) => x.situacao === 'impedida') ? 'impedida' : algum ? 'em_andamento' : calc.some((x) => x.liberada) ? 'liberada' : 'aguardando',
      liberada: false, vencida: calc.some((x) => x.vencida), atraso: fimBase ? cal.entre(fimBase, fimG) : null, pct, aguardando: [],
    };
    void t; out.set(c, r); return r;
  };
  for (const t of [...tarefas].filter(ehGrupo).sort((a, b) => b.nivel - a.nivel)) resumo(t.codigo);

  const fimBase = aplicaveis.map((t) => t.fim_base).filter((x): x is string => !!x).sort().pop() ?? null;
  return { tarefas: out, inicio: inicio0, fim: fimProjeto, fimBase, atraso: fimBase ? cal.entre(fimBase, fimProjeto) : null, avisos: [...new Set(avisos)] };
}
