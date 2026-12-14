/**
 * No modo escuro, cartão não tem sombra.
 *
 * Pedido do Brayhon em 14/12/2026: "esse brilho de fundo deixa umas rebarba".
 * A sombra é preta, e preto sobre o marrom da tela não lê como profundidade —
 * lê como rastro. Medido nos Flashcards antes da correção, descendo da borda
 * do cartão: #351e16 encostado, voltando ao #40251e do painel só 55px depois.
 *
 * A defesa tem duas partes, e as duas são trancadas aqui:
 *
 *   1. uma regra no index.css desliga, no escuro, as sombras de tamanho do
 *      Tailwind (shadow-sm/md/lg/xl/2xl), menos as internas (inset) e menos o
 *      que flutua sobre fundo escurecido (classe `fixed`);
 *   2. as sombras escritas à mão — shadow-[0_14px_34px_...] — não casam com
 *      essa regra, então cada uma leva `dark:shadow-none` no componente.
 */
import { readFileSync, readdirSync } from 'node:fs';

let falhas = 0;
const ok = (nome, cond) => { console.log(`${cond ? 'ok  ' : 'FALHA'} ${nome}`); if (!cond) falhas++; };
const ler = (caminho) => readFileSync(new URL(`../${caminho}`, import.meta.url), 'utf8');

// --- parte 1: a regra geral --------------------------------------------
const css = ler('index.css');
const inicio = css.indexOf('html.dark :is(.shadow-sm,');
const texto = inicio < 0 ? '' : css.slice(inicio, css.indexOf('}', inicio) + 1);
ok('a regra do escuro existe', texto.length > 0);
if (texto) {
  for (const tamanho of ['shadow-sm', 'shadow-md', 'shadow-lg', 'shadow-xl', 'shadow-2xl']) {
    ok(`a regra cobre ${tamanho}`, texto.includes(`.${tamanho},`) || texto.includes(`.${tamanho})`));
  }
  for (const variante of ['hover:shadow-md', 'hover:shadow-lg', 'hover:shadow-xl', 'hover:shadow-2xl']) {
    ok(`a regra cobre ${variante}`, texto.includes(variante.replace(':', String.fromCharCode(92) + ':')));
  }
  ok('a regra poupa a sombra interna', !texto.includes('shadow-inner'));
  ok('a regra poupa o que flutua (fixed)', texto.includes(':not([class~="fixed"])'));
  ok('a regra apaga a sombra', /box-shadow:\s*none/.test(texto));
}

// --- parte 2: as sombras escritas à mão --------------------------------
// Ficam de fora os desenhos em que a sombra É o desenho: a pilha de páginas
// do livro (entrada e escolha de perfil) e a pasta 3D.
const FORA = new Set(['LoginModal.tsx', 'ProfileSelection.tsx', 'Folder3D.tsx']);
const alvo = /shadow-\[0_[0-9]+px[^\]]*\]/g;

const arquivos = readdirSync(new URL('../components', import.meta.url)).filter((f) => f.endsWith('.tsx'));
const faltando = [];
for (const arquivo of [...arquivos.map((f) => `components/${f}`), 'App.tsx']) {
  if (FORA.has(arquivo.split('/').pop())) continue;
  const texto = ler(arquivo);
  texto.split('\n').forEach((linha, i) => {
    const achados = linha.match(alvo);
    if (achados && !linha.includes('dark:shadow-none')) faltando.push(`${arquivo}:${i + 1}`);
  });
}
ok(`nenhuma sombra escrita à mão sem dark:shadow-none${faltando.length ? ` (${faltando.join(', ')})` : ''}`,
  faltando.length === 0);

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
