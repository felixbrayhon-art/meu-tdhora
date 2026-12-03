/**
 * Onde o app rola, e como lembrar o lugar.
 *
 * A janela nunca rola: a casca tem `h-[100dvh] overflow-hidden` e todo o
 * conteúdo vive dentro de uma caixa marcada com `data-main-scroll`
 * (App.tsx). Medido na página publicada, `document.documentElement` tem
 * scrollHeight igual a clientHeight — `window.scrollTo` é uma chamada que
 * nunca mexeu em nada.
 *
 * Três telas chamavam `window.scrollTo({ top: 0 })` nos botões "Voltar ao
 * Topo" e "Voltar ao enunciado", e os três botões não faziam coisa alguma.
 * Em vez de repetir o seletor por aí, ele mora aqui.
 */

/** Marca da caixa que rola. Quem precisar dela usa `areaPrincipal()`. */
export const SELETOR_AREA_PRINCIPAL = '[data-main-scroll]';

export const areaPrincipal = (): HTMLElement | null =>
  typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(SELETOR_AREA_PRINCIPAL);

/** Volta ao topo do conteúdo. Respeita quem pediu menos movimento no sistema. */
export const irAoTopo = (): void => {
  const area = areaPrincipal();
  if (!area) return;
  const menosMovimento = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  area.scrollTo({ top: 0, behavior: menosMovimento ? 'auto' : 'smooth' });
};

/**
 * Lembra onde cada tela estava.
 *
 * Antes, qualquer troca de tela ou de subtela zerava a rolagem. Isso conserta
 * a ida (a tela nova abria rolada) e estraga a volta: abrir uma pasta lá do
 * meio de uma lista longa e voltar devolvia o aluno ao topo, com o fio
 * perdido. Aqui a ida continua no topo — uma tela nunca vista começa em 0 —
 * e a volta cai onde parou.
 *
 * É um objeto, e não um `useRef` com Map solto no App.tsx, para poder ser
 * testado sem navegador.
 */
export interface MemoriaDeRolagem {
  /**
   * Troca de tela: devolve onde a nova deve ficar (0 se nunca foi vista).
   *
   * Não recebe a posição de saída de propósito. Medido no app: ao trocar de
   * tela, o `scrollTop` ainda vale 120 quando o clique retorna, mas quando o
   * efeito de layout roda o navegador já aparou o valor para 0, porque o
   * conteúdo novo é mais curto. Ler ali gravava esse 0 por cima do bom. Quem
   * registra a posição é `guardar`, chamado enquanto o aluno rola.
   */
  mudarPara: (chave: string) => number;
  /** Guarda a posição da tela corrente. Chamado a cada evento de rolagem. */
  guardar: (topo: number) => void;
  /** Esquece uma tela. Usado quando o conteúdo dela deixa de existir. */
  esquecer: (chave: string) => void;
}

export const criarMemoriaDeRolagem = (): MemoriaDeRolagem => {
  const posicoes = new Map<string, number>();
  let atual: string | null = null;
  return {
    mudarPara(chave) {
      // A troca de chave vem antes de qualquer gravação: o evento de rolagem
      // que o navegador dispara ao aparar o scroll chega depois daqui, e
      // assim é contado como posição da tela nova (0, que é o certo) em vez
      // de apagar a da tela antiga.
      atual = chave;
      return posicoes.get(chave) ?? 0;
    },
    guardar(topo) {
      if (atual !== null) posicoes.set(atual, topo);
    },
    esquecer(chave) {
      posicoes.delete(chave);
      if (atual === chave) atual = null;
    },
  };
};

/**
 * Faz a roda do mouse sobre um elemento fixo rolar o conteúdo do app.
 *
 * Um elemento `position: fixed` que mora fora da caixa rolável não tem
 * ancestral que role: o navegador sobe pela árvore do DOM procurando um, não
 * acha nenhum, e a roda não faz nada. É o caso do mascote, que fica no canto
 * inferior direito — onde o cursor de um destro descansa. Rolar ali era uma
 * zona morta.
 *
 * Só repassa o que ninguém mais quer: se o ponteiro estiver sobre uma caixa
 * rolável de dentro do próprio elemento (a conversa do mascote, por exemplo)
 * e ela ainda tiver para onde ir, o evento é dela.
 */
export const repassarRodaParaOApp = (elemento: HTMLElement): (() => void) => {
  const aoRodar = (evento: WheelEvent) => {
    const area = areaPrincipal();
    if (!area || evento.defaultPrevented) return;
    const indo = evento.deltaY;
    if (indo === 0) return;
    // Alguém de dentro dá conta sozinho?
    let no = evento.target as HTMLElement | null;
    while (no && no !== elemento.parentElement) {
      if (no.scrollHeight > no.clientHeight + 1) {
        const estilo = getComputedStyle(no).overflowY;
        if (estilo === 'auto' || estilo === 'scroll') {
          const sobra = indo > 0
            ? no.scrollHeight - no.clientHeight - no.scrollTop
            : no.scrollTop;
          if (sobra > 1) return;
        }
      }
      no = no.parentElement;
    }
    // Ninguém: o conteúdo do app recebe, como receberia se o mascote não
    // estivesse ali.
    area.scrollTop += indo;
    evento.preventDefault();
  };
  // Não passivo de propósito: sem preventDefault o navegador ainda tentaria
  // rolar a página (que não rola) e a rolagem sairia aos saltos no trackpad.
  elemento.addEventListener('wheel', aoRodar, { passive: false });
  return () => elemento.removeEventListener('wheel', aoRodar);
};
