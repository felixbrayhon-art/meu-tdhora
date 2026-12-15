// Tranca a escala de tempo das transições, fechada em 15/12/2026.
//
// O app tinha sete durações diferentes (150, 200, 300, 500, 700 e 1000ms nas
// classes, mais 180, 350, 420, 620ms e alguns valores em segundos no CSS
// escrito à mão). Nenhuma escolha era deliberada: o mesmo gesto — abrir um
// cartão, acender um botão — demorava tempos diferentes em telas diferentes,
// e o app parecia instável sem que desse para apontar onde.
//
// A escala agora tem três degraus, e cada um responde a uma pergunta:
//
//   150ms  o dedo ainda está em cima    passar o mouse, apertar, acender
//   300ms  a tela muda de ideia         abrir, fechar, trocar de aba
//   700ms  olhar acompanhar             barra enchendo, página virando
//
// Fora disso só ficam: 1ms (o desligamento por `prefers-reduced-motion`) e as
// animações em loop medidas em segundos (pulsar, flutuar, a abertura).

import { readFileSync, readdirSync } from 'node:fs';

const raiz = new URL('../', import.meta.url);
const PERMITIDOS = new Set(['150', '300', '700']);
const erros = [];

// 1) classes duration-N dos componentes
const arquivos = [
  'App.tsx',
  ...readdirSync(new URL('components/', raiz)).filter((f) => f.endsWith('.tsx')).map((f) => `components/${f}`),
];
for (const arq of arquivos) {
  const linhas = readFileSync(new URL(arq, raiz), 'utf8').split('\n');
  linhas.forEach((linha, i) => {
    for (const m of linha.matchAll(/\bduration-(\d+)(?![\w-])/g)) {
      if (!PERMITIDOS.has(m[1])) {
        erros.push(`${arq}:${i + 1} ${m[0]} — use duration-150, duration-300 ou duration-700`);
      }
    }
  });
}

// 2) durações em ms no CSS escrito à mão
const css = readFileSync(new URL('index.css', raiz), 'utf8').split('\n');
css.forEach((linha, i) => {
  for (const m of linha.matchAll(/(\d+)ms/g)) {
    if (m[1] === '1') continue; // o desligamento do prefers-reduced-motion
    if (!PERMITIDOS.has(m[1])) {
      erros.push(`index.css:${i + 1} ${m[0]} — use 150ms, 300ms ou 700ms`);
    }
  }
});

if (erros.length) {
  console.error('\n✗ transições:');
  erros.forEach((e) => console.error('   - ' + e));
  process.exit(1);
}
console.log('✓ transições: só 150ms, 300ms e 700ms (mais o 1ms do reduced-motion)');
