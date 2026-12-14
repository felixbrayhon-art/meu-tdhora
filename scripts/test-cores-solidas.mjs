/**
 * Cor chapada, não degradê.
 *
 * Pedido do Brayhon em 14/12/2026, olhando os cartões "Meu edital" e "Meu
 * ciclo de estudo": ele não gosta do efeito de degradê e prefere cor sólida.
 * O cartão do ciclo ia de #fecc73 a #ffb22a no claro e de #8c2c0b a #42251d
 * no escuro; dois outros cartões do Hub tinham degradê de uma cor para ela
 * mesma, que é nome de efeito sem efeito nenhum.
 *
 * Em 14/12/2026 ele apontou que a parte das explicações do TDHQuestões
 * continuava com degradê: o botão de Aula Guiada que fica logo abaixo da
 * explicação, e o botão redondo do rodapé.
 *
 * Este teste tranca as telas já convertidas. As que ainda têm degradê estão
 * listadas em PENDENTES: quando uma for convertida, mova-a para LIMPAS.
 */
import { readFileSync } from 'node:fs';

const LIMPAS = ['components/Hub.tsx', 'components/TDHQuestoes.tsx', 'components/QuizPlayer.tsx'];

// Ainda com degradê, à espera da decisão do Brayhon.
const PENDENTES = [
  'components/FlashcardView.tsx',
  'components/VadeMecumView.tsx',
  'components/ProfileView.tsx',
  'components/LoadingFish.tsx',
  'components/LivingLessonView.tsx',
];

let falhas = 0;
const ok = (nome, cond) => { console.log(`${cond ? 'ok  ' : 'FALHA'} ${nome}`); if (!cond) falhas++; };

const ler = (caminho) => readFileSync(new URL(`../${caminho}`, import.meta.url), 'utf8');
const temDegrade = (texto) => /bg-gradient|linear-gradient\(|radial-gradient\(/.test(texto);

for (const arquivo of LIMPAS) {
  ok(`${arquivo} sem degradê`, !temDegrade(ler(arquivo)));
}

// Se um pendente for limpo sem passar por aqui, a lista mente. Isso é aviso,
// não falha: só mantém a lista honesta.
for (const arquivo of PENDENTES) {
  if (!temDegrade(ler(arquivo))) console.log(`aviso ${arquivo} já está limpo — mova para LIMPAS`);
}

// O degradê também mora no CSS, não só nas classes do Tailwind: a primeira
// limpeza passou batido por aqui e o cartão de foco do Painel continuou com
// degradê no modo escuro. Estas regras pintam superfície e têm de ser chapadas.
const css = ler('index.css');
const REGRAS_CHAPADAS = ['.gradient-yellow', '.gradient-orange', '.gradient-dark', '.hub-focus-card'];
for (const regra of REGRAS_CHAPADAS) {
  // Pega cada bloco que começa por esse seletor, inclusive os prefixados
  // (`.dark .gradient-yellow`, `html.dark .hub-focus-card`).
  const blocos = [...css.matchAll(new RegExp(`[^{}\\n]*\\${regra}\\b[^{}]*\\{([^}]*)\\}`, 'g'))];
  ok(`${regra} existe no CSS`, blocos.length > 0);
  ok(`${regra} sem degradê em nenhum modo`, blocos.every((b) => !temDegrade(b[1])));
}

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
