/**
 * Quanto esperar por um provedor de IA antes de passar para o próximo.
 *
 * Medido numa Aula Guiada real em 03/12: a geração levou ~100 segundos, e
 * **68 deles foram espera por dois modelos que não iam responder** — um
 * timeout de 22 s e outro de 46 s. Quando algum provedor responde, responde em
 * cerca de 1 segundo (`Server-Timing: fontes=681 modelo=437`).
 *
 * O erro não era o tamanho do prazo, era ele ser o mesmo nos dois casos. Há
 * duas situações bem diferentes:
 *
 *   - **Ainda há provedor na fila.** Esperar muito aqui é puro desperdício: se
 *     este demora, o próximo pode responder em 1 s. Vale desistir cedo.
 *   - **É o último.** Desistir aqui não leva a lugar nenhum — ou se espera, ou
 *     o aluno fica sem a aula. Vale toda a paciência.
 *
 * Esta função é só a regra, separada para poder ser testada sem rede.
 */

/** Teto de espera quando ainda existe alternativa. Vale para geração comum. */
export const ESPERA_CURTA_MS = 12_000;

/**
 * Teto quando ainda há alternativa, mas o pedido é "preciso" (JSON grande, como
 * a Aula Guiada). Mais folgado que o comum, porque uma resposta longa leva mais
 * tempo até o primeiro sinal — e ainda assim bem abaixo dos 40 s de antes.
 */
export const ESPERA_CURTA_PRECISA_MS = 18_000;

export interface Situacao {
  /** Prazo que o provedor usaria se fosse o último da fila. */
  padraoMs: number;
  /** Quantos provedores ainda podem ser tentados depois deste. */
  alternativasRestantes: number;
  /** Pedido longo/estruturado, que legitimamente demora mais. */
  preciso?: boolean;
}

export const esperaDoProvedor = ({ padraoMs, alternativasRestantes, preciso = false }: Situacao): number => {
  // Sem alternativa, o prazo é o do provedor: encurtar aqui só tira do aluno a
  // única resposta que ainda podia vir.
  if (!Number.isFinite(alternativasRestantes) || alternativasRestantes <= 0) return padraoMs;
  const teto = preciso ? ESPERA_CURTA_PRECISA_MS : ESPERA_CURTA_MS;
  // Nunca aumenta o prazo de um provedor que já era mais rápido que o teto.
  return Math.min(padraoMs, teto);
};
