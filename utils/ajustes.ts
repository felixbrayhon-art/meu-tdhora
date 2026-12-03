/**
 * Os ajustes do app, num lugar só.
 *
 * Até aqui cada preferência morava onde calhou: o modo escuro numa chave, a IA
 * noutra, o lado do mascote numa terceira, o tamanho do texto em lugar nenhum.
 * Quem quisesse mudar alguma coisa tinha de descobrir em que tela ela estava.
 *
 * Aqui ficam o formato, os padrões e a higiene dos valores. Quem guarda é a
 * camada de persistência (utils/persistencia.ts), e quem mostra é a tela
 * components/AjustesView.tsx.
 */

export interface Ajustes {
  /** Multiplicador do texto das aulas. 1 é o tamanho de hoje. */
  escalaDaAula: number;
  /** Texto mais espaçado, para linhas que não se embaralham ao ler. */
  linhasFolgadas: boolean;
  /** Fundo escuro no app inteiro. */
  modoEscuro: boolean;
  /** Recursos de IA ligados. */
  iaLigada: boolean;
  /** Modo edital: o app passa a trabalhar em cima do conteúdo programático. */
  modoEdital: boolean;
  /** Minutos de um bloco de foco. */
  minutosDeFoco: number;
}

/** Os limites existem para o aluno não conseguir deixar o app inutilizável. */
export const MIN_ESCALA = 0.85;
export const MAX_ESCALA = 1.6;
export const PASSO_ESCALA = 0.05;
export const MIN_FOCO = 5;
export const MAX_FOCO = 90;

export const PADRAO: Ajustes = {
  escalaDaAula: 1,
  linhasFolgadas: false,
  modoEscuro: false,
  iaLigada: true,
  modoEdital: false,
  minutosDeFoco: 25,
};

const numeroEntre = (valor: unknown, minimo: number, maximo: number, padrao: number): number => {
  const n = typeof valor === 'number' ? valor : Number(valor);
  if (!Number.isFinite(n)) return padrao;
  return Math.min(maximo, Math.max(minimo, n));
};

const booleano = (valor: unknown, padrao: boolean): boolean =>
  typeof valor === 'boolean' ? valor : padrao;

/**
 * Lê o que estava guardado e devolve algo sempre utilizável.
 *
 * Nada aqui confia no disco: um valor de versão antiga, um campo que virou
 * texto, um JSON de outro app — tudo cai no padrão em vez de quebrar a tela de
 * ajustes, que é justamente onde o aluno iria para consertar as coisas.
 */
export const sanear = (bruto: unknown): Ajustes => {
  const d = (bruto && typeof bruto === 'object' ? bruto : {}) as Record<string, unknown>;
  return {
    escalaDaAula: numeroEntre(d.escalaDaAula, MIN_ESCALA, MAX_ESCALA, PADRAO.escalaDaAula),
    linhasFolgadas: booleano(d.linhasFolgadas, PADRAO.linhasFolgadas),
    modoEscuro: booleano(d.modoEscuro, PADRAO.modoEscuro),
    iaLigada: booleano(d.iaLigada, PADRAO.iaLigada),
    modoEdital: booleano(d.modoEdital, PADRAO.modoEdital),
    minutosDeFoco: Math.round(numeroEntre(d.minutosDeFoco, MIN_FOCO, MAX_FOCO, PADRAO.minutosDeFoco)),
  };
};

/** Como o tamanho aparece para quem lê: "100%", "115%". */
export const emPorcento = (escala: number): string => `${Math.round(escala * 100)}%`;

/**
 * Escreve na raiz do documento o que o CSS precisa saber.
 *
 * O tamanho do texto das aulas é aplicado com `zoom` numa classe só
 * (.aula-escalada, em index.css), e não mexendo em cada tamanho de fonte: as
 * aulas usam dezenas de tamanhos diferentes — título, citação, tabela, nota de
 * rodapé —, e aumentar só a fonte do parágrafo desmontaria a página. Com zoom,
 * tudo cresce junto e a proporção que foi desenhada continua de pé.
 */
export const aplicarNaPagina = (ajustes: Ajustes, raiz?: { style: { setProperty: (k: string, v: string) => void } }): void => {
  const alvo = raiz ?? (typeof document === 'undefined' ? null : document.documentElement);
  if (!alvo) return;
  alvo.style.setProperty('--aula-escala', String(ajustes.escalaDaAula));
  alvo.style.setProperty('--aula-altura-linha', ajustes.linhasFolgadas ? '1.9' : '1.6');
};
