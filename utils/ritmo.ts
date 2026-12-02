// Ritmo de estudo: quantos dias seguidos e quantos dias no total.
//
// Até aqui `streak` e `totalDaysStudied` nasciam em 0 (App.tsx) e NINGUÉM escrevia neles — o cabeçalho
// mostrava "RITMO: 0" para sempre e a patente do peixe nunca subia. O histórico por dia já existia
// (`focus_history`: { 'AAAA-MM-DD': minutos }); só faltava contar.
//
// A conta é feita a partir do histórico, e não guardada incrementando: assim ela se corrige sozinha se o
// aparelho ficar com a data errada por um dia, e continua certa depois de restaurar um backup.

import { addLocalDays, toLocalDateKey } from './localDate';

export interface Ritmo {
  /** Dias seguidos estudando, contando de hoje (ou de ontem, se hoje ainda não estudou). */
  streak: number;
  /** Quantos dias diferentes já tiveram estudo. */
  totalDaysStudied: number;
  /** O último dia com estudo, em AAAA-MM-DD. Vazio se nunca estudou. */
  lastStudyDate: string;
}

/** Só os dias com minutos de verdade, em ordem. Dia com 0 minuto não conta como estudado. */
const diasEstudados = (history: Record<string, number>): string[] =>
  Object.entries(history || {})
    .filter(([dia, minutos]) => /^\d{4}-\d{2}-\d{2}$/.test(dia) && Number(minutos) > 0)
    .map(([dia]) => dia)
    .sort();

/**
 * Lê o histórico e devolve o ritmo.
 *
 * A sequência não quebra por abrir o app de madrugada antes de estudar: se hoje ainda está vazio, ela é
 * contada a partir de ontem. Quebra de verdade só quando passa um dia inteiro sem nada.
 */
export const calcularRitmo = (history: Record<string, number>, hoje = toLocalDateKey()): Ritmo => {
  const dias = diasEstudados(history);
  if (dias.length === 0) return { streak: 0, totalDaysStudied: 0, lastStudyDate: '' };

  const tem = new Set(dias);
  const ultimo = dias[dias.length - 1];
  const ontem = addLocalDays(hoje, -1);

  // De onde a contagem começa: hoje se já estudou hoje, ontem se não. Se nem ontem tem estudo, a
  // sequência está quebrada — mas os dias totais continuam valendo.
  let cursor = tem.has(hoje) ? hoje : tem.has(ontem) ? ontem : '';
  let streak = 0;
  while (cursor && tem.has(cursor)) {
    streak += 1;
    cursor = addLocalDays(cursor, -1);
  }

  return { streak, totalDaysStudied: dias.length, lastStudyDate: ultimo };
};
