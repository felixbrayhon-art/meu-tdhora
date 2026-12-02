/**
 * Carrega o SDK do Firebase sob demanda, em vez de embutido no pacote inicial.
 *
 * Por que: o login do ToDaHORA é OPCIONAL — dá para estudar o app inteiro sem conta, e é o que
 * quase todo mundo faz, o dono incluído. Mesmo assim, todo aluno que abria o app baixava e
 * interpretava o SDK inteiro (app + auth + firestore) antes de qualquer coisa aparecer na tela.
 * Em celular barato o custo nem é o download: é o tempo de interpretar o JavaScript.
 *
 * O problema de carregar o Firebase só no login é que o app deixaria de saber, ao abrir, que o
 * aluno já tem uma sessão aberta — essa informação mora no IndexedDB do próprio SDK. A saída é
 * o sinalizador abaixo: quando alguém entra, fica registrado neste navegador que ele já entrou
 * alguma vez. Na próxima abertura o app carrega o SDK por causa do sinalizador e restaura a
 * sessão normalmente. Quem nunca entrou nunca baixa o SDK.
 *
 * O sinalizador é só uma dica de desempenho: se ele se perder, o pior que acontece é o aluno
 * precisar tocar em "entrar" uma vez. Ele nunca decide se alguém está autenticado — isso
 * continua sendo o `onAuthStateChanged` do Firebase.
 */

/** O módulo src/lib/firebase.ts inteiro, já inicializado. */
export type ModuloFirebase = typeof import('./firebase');

let carga: Promise<ModuloFirebase> | null = null;

/** Baixa e inicializa o Firebase. Memoizado: chamadas seguintes reaproveitam a mesma carga. */
export const carregarFirebase = (): Promise<ModuloFirebase> => {
  if (!carga) {
    carga = import('./firebase').catch((erro) => {
      carga = null; // uma falha de rede não pode deixar o app travado sem Firebase para sempre
      throw erro;
    });
  }
  return carga;
};

/** As funções do Firestore que o utils/cloudSync.ts precisa receber. */
export const ferramentasDoFirestore = async () => {
  const { doc, writeBatch } = await import('firebase/firestore');
  return { doc, writeBatch } as unknown as import('../../utils/cloudSync').FerramentasFirestore;
};

const CHAVE = 'focus_ja_entrou';

/** Este navegador já entrou com conta alguma vez? */
export const jaEntrouAlgumaVez = (): boolean => {
  try {
    return localStorage.getItem(CHAVE) === '1';
  } catch {
    return false; // modo privado: sem sinalizador, o aluno toca em "entrar" quando quiser
  }
};

export const lembrarQueEntrou = (): void => {
  try {
    localStorage.setItem(CHAVE, '1');
  } catch { /* modo privado */ }
};

export const esquecerQueEntrou = (): void => {
  try {
    localStorage.removeItem(CHAVE);
  } catch { /* modo privado */ }
};

// ---------------------------------------------------------------------------
// Estado da sessão, para quem precisa saber disso sem poder esperar (código síncrono).
// ---------------------------------------------------------------------------

let sessaoAberta = false;

/** Chamado pelo App.tsx a cada mudança de autenticação, para o valor abaixo ser exato. */
export const marcarSessao = (aberta: boolean): void => { sessaoAberta = aberta; };

/** Há alguém logado AGORA? Síncrono, para quem não pode esperar o SDK. */
export const temSessaoAgora = (): boolean => sessaoAberta;

/**
 * Token de quem está logado, para mandar ao nosso /api/ai. Devolve null sem baixar o SDK
 * quando este navegador nunca entrou — que é o caso da maioria dos alunos.
 */
export const tokenDoAluno = async (): Promise<string | null> => {
  if (!jaEntrouAlgumaVez()) return null;
  try {
    const fb = await carregarFirebase();
    return (await fb.auth.currentUser?.getIdToken()) ?? null;
  } catch {
    return null; // sem token o pedido segue como visitante, que é o comportamento de sempre
  }
};
