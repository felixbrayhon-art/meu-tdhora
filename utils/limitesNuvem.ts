/**
 * Os limites que as regras do Firestore (firestore.rules) impõem, conferidos AQUI, antes de
 * enviar.
 *
 * Por que isto existe: as regras recusam a escrita de um documento fora do formato, e a
 * sincronização manda vários documentos no mesmo lote. Um único cartão com a pergunta grande
 * demais — uma explicação longa da IA, ou uma imagem colada em base64 — fazia o lote inteiro ser
 * negado. O erro era engolido e o aluno via "verifique sua conexão", que não tinha nada a ver: a
 * conexão estava ótima, o problema era um cartão.
 *
 * Conferindo antes, o cartão problemático fica de fora do envio (continua salvo neste navegador)
 * e o app consegue dizer QUAL é e por quê, em vez de culpar a internet.
 *
 * Se mudar `isValidFlashcard` ou `isValidNotebook` nas regras, mude aqui junto.
 */

export const LIMITES = {
  id: 128,
  pergunta: 5_000,
  resposta: 10_000,
  topico: 200,
  nomeDaPasta: 200,
  questoesPorCaderno: 500,
  resumoDoCaderno: 20_000,
} as const;

/** `isValidId` nas regras: só letras sem acento, números, hífen e sublinhado. */
const ID_ACEITO = /^[a-zA-Z0-9_-]+$/;

const tamanho = (valor: unknown): number => (typeof valor === 'string' ? valor.length : 0);

const motivoDoId = (id: unknown): string | null => {
  if (typeof id !== 'string' || !id) return 'está sem identificador';
  if (id.length > LIMITES.id) return `tem um identificador longo demais (${id.length} de ${LIMITES.id} caracteres)`;
  if (!ID_ACEITO.test(id)) return 'tem um identificador com caracteres que a nuvem não aceita';
  return null;
};

export interface CartaoParaConferir {
  id?: unknown;
  topic?: unknown;
  question?: unknown;
  answer?: unknown;
}

/**
 * Por que a nuvem recusaria este cartão, em português, ou null se estiver tudo bem.
 * A frase é montada para completar "Este cartão ...".
 */
export const motivoDeRecusaDoCartao = (cartao: CartaoParaConferir): string | null => {
  const doId = motivoDoId(cartao.id);
  if (doId) return doId;
  // As regras exigem que `topic` exista e seja texto, mesmo vazio.
  if (typeof cartao.topic !== 'string') return 'está sem assunto';
  if (cartao.topic.length > LIMITES.topico) return `tem um assunto longo demais (${cartao.topic.length} de ${LIMITES.topico} caracteres)`;
  if (typeof cartao.question !== 'string') return 'está sem pergunta';
  if (cartao.question.length > LIMITES.pergunta) return `tem a pergunta grande demais (${cartao.question.length} de ${LIMITES.pergunta} caracteres)`;
  if (typeof cartao.answer !== 'string') return 'está sem resposta';
  if (cartao.answer.length > LIMITES.resposta) return `tem a resposta grande demais (${cartao.answer.length} de ${LIMITES.resposta} caracteres)`;
  return null;
};

export interface CadernoParaConferir {
  id?: unknown;
  name?: unknown;
  questions?: unknown;
  createdAt?: unknown;
  summary?: unknown;
}

/** O mesmo para um caderno de questões. Completa "Este caderno ...". */
export const motivoDeRecusaDoCaderno = (caderno: CadernoParaConferir): string | null => {
  const doId = motivoDoId(caderno.id);
  if (doId) return doId;
  if (typeof caderno.name !== 'string' || !caderno.name) return 'está sem nome';
  if (caderno.name.length > LIMITES.nomeDaPasta) return `tem um nome longo demais (${caderno.name.length} de ${LIMITES.nomeDaPasta} caracteres)`;
  if (!Array.isArray(caderno.questions)) return 'está sem a lista de questões';
  if (caderno.questions.length > LIMITES.questoesPorCaderno) {
    return `tem questões demais (${caderno.questions.length} de ${LIMITES.questoesPorCaderno})`;
  }
  if (typeof caderno.createdAt !== 'number') return 'está sem a data de criação';
  if (tamanho(caderno.summary) > LIMITES.resumoDoCaderno) {
    return `tem um resumo grande demais (${tamanho(caderno.summary)} de ${LIMITES.resumoDoCaderno} caracteres)`;
  }
  return null;
};

/** O plural não dá para montar pregando "s": cartão vira cartões, não "cartãos". */
const PLURAL = { 'cartão': 'cartões', 'caderno': 'cadernos' } as const;

/** A frase que o app mostra quando alguma coisa ficou de fora do envio. */
export const avisoDoQueFicouDeFora = (
  tipo: keyof typeof PLURAL,
  recusados: Array<{ nome: string; motivo: string }>,
): string => {
  const [primeiro] = recusados;
  const resto = recusados.length - 1;
  const umSo = `O ${tipo} "${primeiro.nome}" ${primeiro.motivo}, então ficou fora da nuvem.`;
  const comResto = resto === 1
    ? ` Mais 1 ${tipo} na mesma situação.`
    : ` Mais ${resto} ${PLURAL[tipo]} na mesma situação.`;
  return `${umSo}${resto > 0 ? comResto : ''} Continua salvo neste navegador, e o resto sincronizou normalmente.`;
};
