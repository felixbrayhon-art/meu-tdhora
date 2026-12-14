#!/usr/bin/env node
// Guarda das regras de cor por seletor de atributo (index.css).
//   npm run test:css-variantes
//
// O `index.css` repinta cores do app com regras que casam a classe do
// Tailwind por texto, tipo `[class*="bg-[#fecc73]"]`. Casar por pedaço de
// texto é o que vem mordendo este app:
//
//   - 03/12: `[class*="bg-[#473c33]"]` pegava também `dark:bg-[#473c33]`, e
//     qualquer elemento que só DECLARASSE a cor escura para o modo escuro
//     saía marrom no modo claro;
//   - 07/12: a mesma família pegou `group-hover:bg-[#fecc73]` no card
//     "Ativar modo Edital" e pintou a caixa do ícone de buttercream com
//     !important — a mesma cor que outra regra tinha dado ao ícone. Resultado:
//     um ícone invisível dentro de um quadrado amarelo, sem ninguém passar o
//     mouse.
//
// A regra desta casa, então: `[class*="..."]` só vale ancorado no começo de
// uma classe. Ou o texto procurado começa com espaço (`[class*=" bg-[#x]"]`,
// metade do par `:is([class^="bg-[#x]"], [class*=" bg-[#x]"])`), ou ele diz
// explicitamente de que variante está falando (`[class*="dark:bg-[#d9772b]"]`).
// Qualquer outro caso pega variante por acidente.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(raiz, 'index.css'), 'utf8');
const linhas = css.split('\n');

const soltos = [];
linhas.forEach((linha, i) => {
  for (const m of linha.matchAll(/\[class\*="([^"]+)"\]/g)) {
    const alvo = m[1];
    if (alvo.startsWith(' ') || alvo.includes(':')) continue;
    soltos.push({ linha: i + 1, alvo, texto: linha.trim().slice(0, 100) });
  }
});

// Um caso que o teste acima NÃO pega, porque o seletor está ancorado como
// manda a regra: `[class*=" bg-white"]` casa também as variantes de opacidade
// (bg-white/5, /10, /20...). Elas são VÉU por cima de outra cor e têm regra
// própria mais acima; pintá-las com a superfície sólida apagava o que estava
// embaixo — foi o que pôs um borrão marrom no cartão "Dica de memória" e
// encheu de marrom os quadrados de ícone. O modo claro já tinha a ressalva;
// o escuro ganhou a dele em 14/12/2026. Se alguém tirar, isso volta.
const inicioSuperficie = css.indexOf('html.dark :is([class^="bg-white"]');
const regraSuperficie = inicioSuperficie < 0 ? '' : css.slice(inicioSuperficie, css.indexOf('}', inicioSuperficie));
if (!regraSuperficie.includes('[class*=" bg-white"]):not([class^="bg-white/"]):not([class*=" bg-white/"])')) {
  console.error('\n\u2717 a superfície sólida do escuro voltou a pegar bg-white/5, /10, /20...');
  process.exit(1);
}
console.log('bg-white translúcido continua de fora da superfície sólida do escuro');

const ancorados = [...css.matchAll(/\[class\*=" [^"]+"\]/g)].length;
const explicitos = [...css.matchAll(/\[class\*="[^"]*:[^"]*"\]/g)].length;

console.log(`${ancorados} seletores ancorados no começo da classe`);
console.log(`${explicitos} seletores que nomeiam a variante de propósito`);

if (soltos.length === 0) {
  console.log('\nTodos os testes passaram.');
  process.exit(0);
}

console.error(`\n✗ ${soltos.length} seletor(es) casando a classe por pedaço solto de texto:`);
for (const s of soltos.slice(0, 20)) {
  console.error(`     index.css:${s.linha}  [class*="${s.alvo}"]`);
  console.error(`        ${s.texto}`);
}
console.error(`
     Isso pega variantes por acidente: um elemento que só declara
     \`hover:${soltos[0].alvo}\` ou \`dark:${soltos[0].alvo}\` leva a regra o tempo todo.
     Troque por  :is([class^="${soltos[0].alvo}"], [class*=" ${soltos[0].alvo}"])
     ou diga a variante dentro do texto, se é dela que a regra fala.`);
process.exit(1);
