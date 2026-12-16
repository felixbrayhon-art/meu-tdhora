/**
 * Quando uma questão gerada serve, e por que ela não serve.
 *
 * Isto morava dentro de services/geminiService.ts como um booleano só. Um lote inteiro podia cair
 * por notação — gabarito escrito como letra, alternativas numeradas pelo próprio modelo — e o
 * aluno recebia "a IA não devolveu questões válidas" sem nenhum rastro de qual regra reprovou o
 * quê. Aqui o motivo é texto, o que é notação é traduzido antes de julgar, e o arquivo é puro
 * para caber num teste (scripts/test-questoes-usaveis.mjs).
 */

// Two options that read the same make the answer key meaningless (seen in generated sets: options 0 and 4 identical).
export const foldOption = (o: string) => o.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Modelos menores devolvem o gabarito como letra ("C"), numeram as próprias alternativas
// ("A) ...") ou deixam espaço sobrando. Isso é tradução, não conserto: o que é conteúdo
// (número de alternativas, repetição, gabarito fora da faixa) continua reprovando abaixo.
// O espaço antes da pontuação é aceito porque os modelos escrevem tanto "b) ..." quanto "c - ...".
// O espaço DEPOIS dela é obrigatório: sem ele, "E-mail do servidor" viraria "mail do servidor".
const PREFIXO_DE_LETRA = /^\s*\(?[a-eA-E]\s*[)\].:–—-]\s+/;
export const semPrefixoDeLetra = (o: string) => o.replace(PREFIXO_DE_LETRA, '').trim();

export const normalizeQuestion = (q: any): any => {
  if (!q || typeof q !== 'object') return q;
  const options = Array.isArray(q.options)
    ? q.options.map((o: unknown) => (typeof o === 'string' ? semPrefixoDeLetra(o) : o))
    : q.options;
  let correctAnswer = q.correctAnswer;
  if (typeof correctAnswer === 'string') {
    const letra = correctAnswer.trim().match(/^\(?([a-eA-E])\)?$/);
    correctAnswer = letra
      ? letra[1].toLowerCase().charCodeAt(0) - 'a'.charCodeAt(0)
      : Number.parseInt(correctAnswer.trim(), 10);
  }
  return { ...q, options, correctAnswer };
};

/** O motivo em palavras, ou null quando a questão serve. */
export const motivoDescarte = (q: any): string | null => {
  if (!q || typeof q.question !== 'string' || q.question.trim().length === 0) return 'enunciado vazio';
  if (!Array.isArray(q.options) || q.options.length !== 5) return `${Array.isArray(q.options) ? q.options.length : 0} alternativas (precisa de 5)`;
  if (!q.options.every((o: unknown) => typeof o === 'string' && o.trim().length > 0)) return 'alternativa vazia';
  if (new Set(q.options.map((o: string) => foldOption(o))).size !== q.options.length) return 'alternativas repetidas';
  if (!Number.isInteger(q.correctAnswer) || q.correctAnswer < 0 || q.correctAnswer >= q.options.length) return 'gabarito fora da faixa';
  return null;
};

export const isUsableQuestion = (q: any): boolean => motivoDescarte(q) === null;

/** Normaliza, filtra e conta os descartes por motivo no console, nomeando a origem do lote. */
export const questoesUsaveis = (lista: any[], origem: string): any[] => {
  const normalizadas = (Array.isArray(lista) ? lista : []).map(normalizeQuestion);
  const motivos = normalizadas.map(motivoDescarte).filter((m): m is string => m !== null);
  if (motivos.length > 0) {
    const contagem: Record<string, number> = {};
    for (const motivo of motivos) contagem[motivo] = (contagem[motivo] ?? 0) + 1;
    console.warn(`[questoes] ${motivos.length} de ${normalizadas.length} descartadas (${origem}):`, contagem);
  }
  return normalizadas.filter(isUsableQuestion);
};
