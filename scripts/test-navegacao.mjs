/**
 * Nenhuma tela pode ficar sem porta.
 *
 * A barra de cima e a lateral foram enxugadas várias vezes: abas viraram
 * opções dentro de outra aba, itens parecidos foram fundidos num só. Cada
 * fusão corre o risco de deixar uma tela existindo no código e inalcançável
 * no app — foi o que quase aconteceu com "Meu Mascote".
 *
 * Este teste lê os dois arquivos de navegação e confere que toda tela que o
 * aluno abre pelos menus continua tendo caminho: item da lateral, aba de cima
 * ou opção de dentro de uma aba.
 */
import { readFileSync } from 'node:fs';

const lateral = readFileSync(new URL('../components/Sidebar.tsx', import.meta.url), 'utf8');
const barra = readFileSync(new URL('../components/ToolTabs.tsx', import.meta.url), 'utf8');
const tipos = readFileSync(new URL('../types.ts', import.meta.url), 'utf8');

let falhas = 0;
const ok = (nome, cond) => { console.log(`${cond ? 'ok  ' : 'FALHA'} ${nome}`); if (!cond) falhas++; };

const TODAS = (tipos.match(/export type AppView = ([^;]+);/)[1].match(/'([A-Z_]+)'/g) || [])
  .map((s) => s.replace(/'/g, ''));

// Telas que se abrem de dentro de outra tela, de propósito: não têm nem devem
// ter item de menu.
const POR_DENTRO = new Set([
  'QUIZ_PLAYER',        // abre ao iniciar um caderno/questões
  'PROFILE',            // botão do perfil no topo
  'COMMUNITY',          // dentro do módulo social
  'FOCUS_MODE',         // começa um bloco de foco a partir do timer
  'EDITAL_SETUP',       // primeira vez do modo edital
  'EDITAL_VIEW',        // dentro do painel > edital
  'STUDY_PLAN',         // dentro do painel > organização
  'STUDY_CYCLE',        // dentro do painel > organização
  'FISH_CATALOG',       // coleção, a partir do mascote
  'VR_METHOD',          // dentro de revisão
  'ADMIN_QUESTION_REVIEW', // só admin, por link
]);

// Itens da lateral: o id de cada entrada de navGroups.
const bloco = lateral.slice(lateral.indexOf('const navGroups'), lateral.indexOf('const isGroupOpen'));
const naLateral = new Set([...bloco.matchAll(/\{ id: '([A-Z_]+)', label:/g)].map((m) => m[1]));
// O Painel entra pelo botão próprio, fora dos grupos.
if (/view=\{'HUB'\}|setView\('HUB'\)/.test(lateral)) naLateral.add('HUB');

// Barra de cima: abas e as opções de dentro de cada aba.
const naBarra = new Set([
  ...[...barra.matchAll(/view: '([A-Z_]+)'/g)].map((m) => m[1]),
]);

const comPorta = new Set([...naLateral, ...naBarra]);

ok('a lateral tem pelo menos 10 itens', naLateral.size >= 10);
ok('a lateral tem no máximo 14 itens (foi enxugada)', naLateral.size <= 14);
ok('a barra de cima tem no máximo 7 abas', [...barra.matchAll(/\{ chave: '/g)].length <= 7);

for (const tela of TODAS) {
  if (POR_DENTRO.has(tela)) continue;
  ok(`${tela} tem caminho nos menus`, comPorta.has(tela));
}

// Toda opção de dentro de uma aba precisa dizer em que aba mora, senão a
// linha de opções nunca aparece quando o aluno está naquela tela.
const chavesComOpcoes = [...barra.matchAll(/^  ([A-Z_]+): \[/gm)].map((m) => m[1]);
const itemDaTela = barra.slice(barra.indexOf('const ITEM_DA_TELA'), barra.indexOf('interface ToolTabsProps'));
for (const chave of chavesComOpcoes) {
  ok(`opções de ${chave} são alcançadas por alguma tela`, itemDaTela.includes(`'${chave}'`));
}

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
