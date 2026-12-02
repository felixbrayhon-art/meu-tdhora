/**
 * Um lugar só para guardar o estado do app neste navegador.
 *
 * Antes eram 21 pontos de gravação espalhados pelo App.tsx, cada um no seu `useEffect`, todos
 * com a mesma forma:
 *
 *     useEffect(() => { safeSetItem('focus_attempts', JSON.stringify(attempts)); }, [attempts]);
 *
 * Dezoito cópias disso. Além do peso — o App.tsx tem 42 efeitos, e esses eram quase metade —
 * o problema era não existir um lugar para olhar quando a gravação desse errado: a detecção de
 * disco cheio, o tratamento de modo privado e o aviso ao aluno estavam repetidos ou faltando,
 * conforme o ponto. Os bugs de sincronização que apareceram na auditoria nasceram todos desse
 * mesmo espalhamento.
 *
 * Aqui a persistência vira declarativa: o App.tsx diz O QUE guardar, numa chamada só, e este
 * módulo decide QUANDO gravar (só o que mudou de verdade) e o que fazer quando falha.
 */
import { useEffect, useRef } from 'react';

/** Chamado quando o navegador recusa a gravação por falta de espaço. */
export type AvisoDeArmazenamentoCheio = () => void;

/**
 * Os navegadores sinalizam cota estourada de jeitos diferentes: Chrome e Safari mandam o código
 * 22, Firefox manda 1014 e o nome NS_ERROR_DOM_QUOTA_REACHED, e as versões novas usam o nome
 * QuotaExceededError. Conferir só um deles deixava o aluno sem aviso em parte dos navegadores.
 */
const ehCotaEstourada = (erro: unknown): boolean =>
  erro instanceof DOMException &&
  (erro.code === 22 ||
    erro.code === 1014 ||
    erro.name === 'QuotaExceededError' ||
    erro.name === 'NS_ERROR_DOM_QUOTA_REACHED');

/** Lê um valor guardado. Um JSON corrompido vira o padrão, em vez de derrubar a abertura. */
export const lerJson = <T,>(chave: string, padrao: T): T => {
  try {
    const guardado = localStorage.getItem(chave);
    return guardado ? (JSON.parse(guardado) as T) : padrao;
  } catch (erro) {
    console.error(`Não foi possível ler "${chave}" do armazenamento local:`, erro);
    return padrao;
  }
};

/** Grava um texto já pronto. Para quem guarda coisa que não é estado (preferências, marcas). */
export const gravarTexto = (chave: string, valor: string, aoEncher?: AvisoDeArmazenamentoCheio): void => {
  try {
    localStorage.setItem(chave, valor);
  } catch (erro) {
    if (ehCotaEstourada(erro)) {
      aoEncher?.();
      console.warn(`Armazenamento local cheio ao gravar "${chave}". A alteração não foi salva neste navegador.`);
    } else {
      // Modo privado de alguns navegadores recusa qualquer gravação: não é motivo para quebrar.
      console.error(`Não foi possível gravar "${chave}" no armazenamento local:`, erro);
    }
  }
};

export const gravarJson = (chave: string, valor: unknown, aoEncher?: AvisoDeArmazenamentoCheio): void =>
  gravarTexto(chave, JSON.stringify(valor), aoEncher);

/**
 * Mantém o armazenamento local em dia com o estado informado.
 *
 * Grava só as chaves cujo valor mudou de referência desde a última vez. Como o estado do React é
 * sempre substituído (nunca alterado por dentro), comparar a referência basta e é de graça — e é
 * o que evita reserializar os 18 pedaços a cada render.
 *
 * O efeito roda a cada render de propósito, sem lista de dependências: a lista teria de repetir
 * os 18 valores, e esquecer um ali seria um dado que para de ser salvo em silêncio — exatamente
 * o tipo de erro que esta refatoração existe para tornar impossível.
 */
export const usePersistencia = (
  mapa: Record<string, unknown>,
  aoEncher?: AvisoDeArmazenamentoCheio,
): void => {
  const ultimos = useRef<Record<string, unknown>>({});
  const avisar = useRef(aoEncher);
  avisar.current = aoEncher;

  useEffect(() => {
    for (const chave of Object.keys(mapa)) {
      const valor = mapa[chave];
      if (Object.prototype.hasOwnProperty.call(ultimos.current, chave) && ultimos.current[chave] === valor) continue;
      ultimos.current[chave] = valor;
      gravarJson(chave, valor, avisar.current);
    }
  });
};
