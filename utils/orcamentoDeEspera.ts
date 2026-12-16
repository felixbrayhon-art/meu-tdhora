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

/**
 * Quanto tempo um provedor que falhou fica fora da fila.
 *
 * Medido numa Aula Guiada em 06/12: a geração faz várias chamadas e dura ~100
 * segundos. Com o descanso de 15 s que havia para tudo, um provedor que
 * acabava de estourar o prazo **voltava no meio da mesma aula e estourava de
 * novo** — dá para ver na sequência medida: 12 s de timeout e, mais adiante,
 * outros 20 s no mesmo provedor.
 *
 * Os motivos de falha não valem o mesmo:
 *
 *   - **Estourou o prazo.** É o provedor dizendo que não dá conta deste
 *     pedido agora. Quinze segundos depois ele não vai dar. Fica fora o
 *     bastante para não cobrar o pedágio duas vezes na mesma geração.
 *   - **502/503/504.** Tropeço de gateway, que costuma passar rápido. Fica
 *     fora pouco, para não perder um provedor bom por um soluço.
 *   - **429.** Cota da conta: trocar de modelo não ajuda, e o prazo é do
 *     provedor. Mantido como estava.
 *   - **404 no FreeLLMAPI.** Rota que não existe; não adianta insistir.
 */
export const DESCANSO_TIMEOUT_MS = 90_000;
export const DESCANSO_GATEWAY_MS = 30_000;
export const DESCANSO_COTA_MS = 60_000;
export const DESCANSO_ROTA_SUMIDA_MS = 5 * 60_000;

/**
 * O provedor costuma dizer quanto falta ("retry-after 7s", "try again in 7.2s"). Sem ler isso, um
 * 429 de sete segundos tirava o melhor provedor do ar por um minuto inteiro — o resto do simulado
 * saía dos modelos menores. O prazo lido vale entre 5 s (não vale a pena recomeçar antes) e o
 * minuto de sempre (não confiamos num prazo maior que o nosso).
 */
export const DESCANSO_COTA_MIN_MS = 5_000;
export const prazoInformado = (texto: string): number | null => {
  const achou = texto.match(/retry[_ -]?after[:\s]*([\d.]+)\s*s?\b/i) || texto.match(/try again in\s*([\d.]+)\s*s/i);
  const segundos = achou ? Number.parseFloat(achou[1]) : NaN;
  if (!Number.isFinite(segundos) || segundos <= 0) return null;
  return Math.min(DESCANSO_COTA_MS, Math.max(DESCANSO_COTA_MIN_MS, Math.ceil(segundos) * 1000));
};

export const descansoAposFalha = (providerId: string, mensagem: string): number => {
  const texto = String(mensagem ?? '');
  if (/\b429\b|RESOURCE_EXHAUSTED|rate[ _-]?limit/i.test(texto)) return prazoInformado(texto) ?? DESCANSO_COTA_MS;
  if (providerId === 'freellmapi' && /\b404\b|not found/i.test(texto)) return DESCANSO_ROTA_SUMIDA_MS;
  // O prazo estourado vem antes do gateway: uma mensagem pode ter os dois, e
  // o timeout é o sinal mais forte sobre a capacidade do provedor agora.
  if (/TimeoutError|timed out|Failed to fetch/i.test(texto)) return DESCANSO_TIMEOUT_MS;
  if (/\b(502|503|504)\b/.test(texto)) return DESCANSO_GATEWAY_MS;
  return 0;
};
