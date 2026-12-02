/**
 * Sincronização incremental com o Firestore.
 *
 * Antes, cada mudança em um flashcard reescrevia a coleção inteira na nuvem:
 *
 * 1. **Cota.** Uma sessão revisando 50 cartões de um baralho de 300 gerava ~15.000
 *    escritas. O plano grátis dá 20.000 por dia — um dia de estudo normal esgotava a
 *    cota e derrubava a sincronização.
 * 2. **Perda de edição.** Duas mudanças seguidas disparavam duas sincronizações em
 *    paralelo; a que começou primeiro podia terminar por último e gravar o conteúdo
 *    velho em cima do novo. O aluno editava um cartão e na volta o texto antigo estava lá.
 * 3. **Quebra permanente.** `writeBatch` tem limite rígido de 500 operações. Com 500+
 *    cartões o `commit()` sempre falhava, o erro era engolido e a nuvem nunca mais
 *    sincronizava — com a mensagem errada ("verifique sua conexão").
 *
 * Aqui: grava só o documento que mudou de verdade, uma sincronização por vez, em lotes
 * dentro do limite do Firestore.
 */
/**
 * As duas funções do Firestore que este módulo usa, recebidas por parâmetro em vez de
 * importadas. Assim o `cloudSync` não puxa o SDK do Firebase para o pacote inicial do
 * navegador — quem chama é que carrega o SDK, e só quando há alguém logado.
 */
export interface FerramentasFirestore {
  doc: (db: unknown, ...caminho: string[]) => unknown;
  writeBatch: (db: unknown) => {
    set: (referencia: any, dados: Record<string, unknown>) => void;
    delete: (referencia: any) => void;
    commit: () => Promise<void>;
  };
}

/** O limite do Firestore é 500 operações por lote; a margem evita surpresa. */
const MAX_POR_LOTE = 450;

/**
 * JSON com as chaves em ordem alfabética: dois objetos com o mesmo conteúdo geram
 * sempre a mesma assinatura, mesmo vindos de lugares diferentes (estado local x
 * documento lido da nuvem, onde a ordem das chaves não é garantida).
 */
export const assinar = (valor: unknown): string => {
  if (valor === null || valor === undefined) return 'null';
  if (typeof valor !== 'object') return JSON.stringify(valor);
  if (Array.isArray(valor)) return `[${valor.map(assinar).join(',')}]`;
  const entradas = Object.entries(valor as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entradas.map(([k, v]) => `${JSON.stringify(k)}:${assinar(v)}`).join(',')}}`;
};

export interface DocDesejado {
  /** Caminho a partir de users/{uid}: ['flashcards', 'abc'] ou ['quizFolders', 'f1', 'notebooks', 'n1']. */
  caminho: string[];
  dados: Record<string, unknown>;
}

export type Operacao =
  | { tipo: 'gravar'; caminho: string[]; dados: Record<string, unknown>; assinatura: string }
  | { tipo: 'apagar'; caminho: string[] };

export const chaveDe = (caminho: string[]) => caminho.join('/');

/**
 * O que precisa ir para a nuvem: só os documentos cuja assinatura mudou, mais os que
 * saíram daqui — sem apagar, um flashcard excluído ressuscita no outro aparelho.
 *
 * `intocaveis` são chaves que não entram em nenhuma das duas listas: nem gravadas, nem apagadas.
 * Serve para o que ficou de fora do envio por não caber nas regras do Firestore
 * (utils/limitesNuvem.ts). Sem isso, um cartão que já estava na nuvem e cresceu demais seria
 * tratado como "sumiu daqui" e APAGADO de lá — a validação que existe para proteger o aluno
 * acabaria destruindo justamente o cartão que ela recusou.
 */
export const planejar = (
  naNuvem: Map<string, string>,
  desejados: DocDesejado[],
  intocaveis: ReadonlySet<string> = new Set(),
): Operacao[] => {
  const operacoes: Operacao[] = [];
  const vivos = new Set<string>();
  for (const { caminho, dados } of desejados) {
    const chave = chaveDe(caminho);
    if (intocaveis.has(chave)) continue;
    vivos.add(chave);
    const assinatura = assinar(dados);
    if (naNuvem.get(chave) !== assinatura) operacoes.push({ tipo: 'gravar', caminho, dados, assinatura });
  }
  for (const chave of naNuvem.keys()) {
    if (!vivos.has(chave) && !intocaveis.has(chave)) operacoes.push({ tipo: 'apagar', caminho: chave.split('/') });
  }
  return operacoes;
};

/**
 * Envia as operações em lotes dentro do limite do Firestore. `naNuvem` é atualizado
 * lote por lote, e não só no fim: se um lote falhar, o que já passou não é reenviado e
 * o que faltou volta no próximo plano, em vez de ficar perdido.
 */
export const aplicar = async (
  fs: FerramentasFirestore,
  db: unknown,
  uid: string,
  operacoes: Operacao[],
  naNuvem: Map<string, string>,
): Promise<void> => {
  for (let inicio = 0; inicio < operacoes.length; inicio += MAX_POR_LOTE) {
    const fatia = operacoes.slice(inicio, inicio + MAX_POR_LOTE);
    const lote = fs.writeBatch(db);
    for (const operacao of fatia) {
      const referencia = fs.doc(db, 'users', uid, ...operacao.caminho);
      if (operacao.tipo === 'gravar') lote.set(referencia, operacao.dados);
      else lote.delete(referencia);
    }
    await lote.commit();
    for (const operacao of fatia) {
      const chave = chaveDe(operacao.caminho);
      if (operacao.tipo === 'gravar') naNuvem.set(chave, operacao.assinatura);
      else naNuvem.delete(chave);
    }
  }
};

export interface Sincronizador<T> {
  /** Agenda o envio do estado mais recente; chamadas seguidas se fundem numa só. */
  enfileirar: (estado: T) => void;
  /** Descarta o que estava agendado (troca de conta, desmontagem da tela). */
  descartar: () => void;
}

/**
 * Uma sincronização por vez, sempre convergindo para o último estado.
 *
 * Enquanto um envio está no ar, um estado novo só fica guardado; o laço abaixo pega o
 * mais recente quando o envio anterior termina. É isso que impede duas sincronizações
 * concorrentes de gravarem uma em cima da outra fora de ordem.
 *
 * O `atrasoMs` é um acelerador, não um atraso puro: o primeiro pedido marca a hora do
 * envio e todas as mudanças que chegarem até lá entram juntas. Uma edição contínua
 * (uma revisão de baralho, por exemplo) não consegue adiar a gravação para sempre.
 */
export const criarSincronizador = <T,>(
  enviar: (estado: T) => Promise<void>,
  aoFalhar: (erro: unknown) => void,
  atrasoMs = 1_500,
): Sincronizador<T> => {
  let pendente: { estado: T } | null = null;
  let rodando = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const rodar = async () => {
    if (rodando) return;
    rodando = true;
    try {
      while (pendente) {
        const { estado } = pendente;
        pendente = null;
        try {
          await enviar(estado);
        } catch (erro) {
          aoFalhar(erro);
        }
      }
    } finally {
      rodando = false;
    }
  };

  return {
    enfileirar(estado: T) {
      pendente = { estado };
      // Já tem envio no ar: o laço acima pega este estado quando terminar.
      if (rodando || timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void rodar();
      }, atrasoMs);
    },
    descartar() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      pendente = null;
    },
  };
};
