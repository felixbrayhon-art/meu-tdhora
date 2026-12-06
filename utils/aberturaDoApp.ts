/**
 * Quanto tempo a tela de abertura ainda deve ficar.
 *
 * Ela segurava o app por 5.000 ms fixos mais 700 ms de saída, em toda
 * abertura — independente de o app já estar pronto. Para quem não entra com
 * conta (que é quase todo mundo, e o dono do app inclusive), a inicialização
 * termina em alguns milissegundos: o aluno ficava quase seis segundos olhando
 * o logo de um app que já estava de pé.
 *
 * Numa ferramenta de estudo para quem tem TDAH, seis segundos entre decidir
 * estudar e conseguir estudar é exatamente onde a intenção se perde.
 *
 * A regra passa a ser: **a abertura cobre o carregamento, não o estende.**
 * Ela some assim que o app estiver pronto, respeitando um mínimo curto para
 * não dar um piscar feio quando tudo já está em cache.
 */

/** Mínimo visível, para a marca não piscar na tela e sumir. */
export const MINIMO_MS = 900;

/** Com "menos movimento" ligado no sistema, o mínimo é só o necessário para não piscar. */
export const MINIMO_SEM_MOVIMENTO_MS = 300;

/** Teto de segurança: se a inicialização travar, a abertura não prende o app para sempre. */
export const TETO_MS = 8_000;

export interface EstadoDaAbertura {
  /** Milissegundos desde que a tela de abertura apareceu. */
  decorridoMs: number;
  /** O app terminou de inicializar. */
  pronto: boolean;
  /** O sistema pediu menos movimento. */
  menosMovimento?: boolean;
}

/**
 * Se a tela de abertura já pode sair.
 *
 * Sai quando o app está pronto e o mínimo passou — ou quando o teto estoura,
 * porque uma inicialização emperrada não pode deixar o aluno preso no logo.
 */
export const podeSairDaAbertura = ({ decorridoMs, pronto, menosMovimento = false }: EstadoDaAbertura): boolean => {
  const minimo = menosMovimento ? MINIMO_SEM_MOVIMENTO_MS : MINIMO_MS;
  if (decorridoMs >= TETO_MS) return true;
  return pronto && decorridoMs >= minimo;
};

/**
 * Quanto ainda falta esperar, em milissegundos. Serve para agendar a saída em
 * vez de ficar perguntando de novo a cada quadro.
 */
export const faltaParaSair = (estado: EstadoDaAbertura): number => {
  if (podeSairDaAbertura(estado)) return 0;
  const minimo = estado.menosMovimento ? MINIMO_SEM_MOVIMENTO_MS : MINIMO_MS;
  const ateOMinimo = Math.max(0, minimo - estado.decorridoMs);
  const ateOTeto = Math.max(0, TETO_MS - estado.decorridoMs);
  // Sem estar pronto, o que resta é esperar o teto; pronto, basta o mínimo.
  return estado.pronto ? ateOMinimo : ateOTeto;
};
