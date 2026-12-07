/**
 * De quantos em quantos milissegundos o mascote precisa ser redesenhado.
 *
 * O companheiro fica na tela em todas as telas do app (App.tsx monta o
 * FishCompanion em tudo menos o estúdio) e cada quadro dele reescreve a
 * transformação de uma árvore 3D de 799 nós, cada nó um contexto 3D próprio.
 * Medido no Hub publicado, o recálculo de estilo e layout da página custava
 * 4,53 ms com o boneco e 1,67 ms sem ele: 63% do custo da página inteira para
 * um boneco respirando enquanto o aluno lia um enunciado.
 *
 * A saída é não parar o boneco — um mascote congelado parece quebrado — e sim
 * separar o que precisa de 60 quadros por segundo do que não precisa:
 *
 *   - Em repouso ele respira (1,6 rad/s), pisca e olha em volta (0,72 rad/s).
 *     A 10 quadros por segundo isso tem 24 amostras por ciclo e sai idêntico.
 *   - Caminhar, voltar, dançar, festejar e acenar são rápidos, e o tremor do
 *     alarme é de 6,7 Hz: esses precisam de todo quadro que o navegador der.
 *   - Logo depois de trocar de pose os braços são interpolados até assentar.
 *     Nesse meio tempo o desenho volta a 60, senão a troca sai aos trancos.
 *
 * Fica aqui fora, e não dentro do laço, para poder ser testado: o laço do
 * VoxelAvatar é uma função de 300 linhas que só roda com DOM e com
 * requestAnimationFrame, e aba de fundo não entrega quadro nenhum.
 */
import type { VoxelPose } from '../services/voxelCharacters';

/** Poses cujo movimento é rápido demais para 10 quadros por segundo. */
export const POSES_AGITADAS: ReadonlySet<VoxelPose> = new Set<VoxelPose>([
  'andando',
  'voltando',
  'dancando',
  'festejando',
  'tchau',
]);

/** Passo entre dois quadros de repouso. 100 ms = 10 quadros por segundo. */
export const MS_REPOUSO = 100;

/** Quanto tempo o desenho segue a 60 quadros depois de uma troca de pose. */
export const MS_ASSENTANDO = 500;

export interface EstadoDoMascote {
  pose: VoxelPose;
  /** O despertador tocando faz o corpo inteiro vibrar a 6,7 Hz. */
  alarme: boolean;
  /** Marca de tempo (do mesmo relógio do requestAnimationFrame) até quando os
   *  braços ainda estão sendo interpolados depois de uma troca de pose. */
  assentandoAte: number;
  /** Marca de tempo do último quadro desenhado; 0 antes do primeiro. */
  ultimoDesenho: number;
}

/** Se este quadro está em movimento rápido e não pode ser salteado. */
export const estaAgitado = (estado: EstadoDoMascote, agora: number): boolean =>
  POSES_AGITADAS.has(estado.pose) || estado.alarme || agora < estado.assentandoAte;

/**
 * Se o quadro deve ser desenhado agora. O primeiro quadro sempre é — é ele que
 * põe o boneco na pose certa.
 */
export const deveDesenhar = (estado: EstadoDoMascote, agora: number): boolean => {
  if (estaAgitado(estado, agora)) return true;
  if (!estado.ultimoDesenho) return true;
  return agora - estado.ultimoDesenho >= MS_REPOUSO;
};

/**
 * Poses em que o boneco vira, deita ou olha para longe do descanso.
 *
 * Em repouso a câmera só vê metade de cada cubo: as costas e o lado escondido
 * nunca aparecem, e as faces correspondentes não precisam existir — são 28%
 * dos nós do boneco, numa árvore que sozinha responde por 1.016 dos 1.424
 * elementos da página. Nestas poses, não: andar gira o boneco 76°, dormir o
 * deita 90°, e `distraido-olhar` sozinho vira a cabeça 35°, o bastante para
 * passar do descanso de -20° e trazer o lado cortado para a frente. Nelas o
 * boneco é montado inteiro, com as seis faces.
 *
 * A face de baixo fica em todas: a cabeça inclina 16° só estudando e o pé gira
 * caminhando, e sem ela aparece um buraco embaixo do queixo e na sola.
 */
export const POSES_QUE_VIRAM: ReadonlySet<VoxelPose> = new Set<VoxelPose>([
  ...POSES_AGITADAS,
  'dormindo',
  'distraido-olhar',
]);
