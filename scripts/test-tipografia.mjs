/**
 * Piso de leitura da interface.
 *
 * Medido em 14/12/2026, no app rodando, em 11 telas: de 1.073 blocos de texto,
 * 251 (23%) estavam abaixo de 12px — 92 em 10px, 91 em 9px, 41 em 8px. Eram
 * justamente os rótulos que orientam a tela ("DIAS ESTENDIDOS", "CARDS PARA
 * HOJE"), lidos de relance e em caixa alta, que é o pior caso para o olho.
 *
 * O piso agora é 11px. Fica de fora o desenho do baralho 3D dos Flashcards,
 * que é ilustração em miniatura e não texto para ler (classes
 * .flashcard-deck-3d__*, no index.css, em 6px).
 *
 * Também tranca:
 *   - as fontes servidas por nós, sem folha de estilo do Google (ver o
 *     comentário no index.html);
 *   - o espaçamento entre letras, no teto de 0,3em: acima disso o rótulo em
 *     caixa alta vira soletração.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';

let falhas = 0;
const ok = (nome, cond) => { console.log(`${cond ? 'ok  ' : 'FALHA'} ${nome}`); if (!cond) falhas++; };
const url = (c) => new URL(`../${c}`, import.meta.url);
const ler = (c) => readFileSync(url(c), 'utf8');

const arquivos = [...readdirSync(url('components')).filter((f) => f.endsWith('.tsx')).map((f) => `components/${f}`), 'App.tsx'];

// --- piso de 11px ------------------------------------------------------
const miudos = [];
for (const arquivo of arquivos) {
  ler(arquivo).split('\n').forEach((linha, i) => {
    for (const m of linha.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)) {
      if (parseFloat(m[1]) < 11) miudos.push(`${arquivo}:${i + 1} ${m[0]}`);
    }
  });
}
ok(`nenhum texto da interface abaixo de 11px${miudos.length ? ` (${miudos.slice(0, 5).join(', ')})` : ''}`, miudos.length === 0);

// --- espaçamento entre letras -----------------------------------------
const espalhados = [];
for (const arquivo of arquivos) {
  for (const m of ler(arquivo).matchAll(/tracking-\[(\d*\.?\d+)em\]/g)) {
    if (parseFloat(m[1]) > 0.3) espalhados.push(`${arquivo} ${m[0]}`);
  }
}
ok(`nenhum rótulo com mais de 0,3em entre letras${espalhados.length ? ` (${espalhados.slice(0, 4).join(', ')})` : ''}`,
  espalhados.length === 0);

// --- fontes servidas por nós ------------------------------------------
const html = ler('index.html');
ok('nenhuma folha de estilo do Google Fonts', !html.includes('fonts.googleapis.com'));
ok('nada vindo do gstatic', !html.includes('fonts.gstatic.com'));
ok('a Gilroy Light não é mais pré-carregada (nada no app usa peso < 600)', !html.includes('preload') || !html.includes('gilroy-light'));

for (const arquivo of ['atkinson-400-latin.woff2', 'atkinson-400-latin-ext.woff2',
  'atkinson-700-latin.woff2', 'atkinson-700-latin-ext.woff2', 'gilroy-extrabold.woff2']) {
  ok(`${arquivo} está no repositório`, existsSync(url(`public/fonts/${arquivo}`)));
}

const css = ler('index.css');
ok('a Atkinson tem @font-face próprio', (css.match(/font-family: 'Atkinson Hyperlegible';/g) || []).length >= 4);

// --- títulos do conteúdo de estudo maiores que o corpo ------------------
const md = ler('components/MarkdownContent.tsx');
const corpo = Number((md.match(/p: \(\{ node, \.\.\.props \}\) => <p[^>]*?\$\{(\d+) \* fontSizeMultiplier\}/) || [])[1]);
const h3 = Number((md.match(/<h3[\s\S]*?\$\{(\d+) \* fontSizeMultiplier\}/) || [])[1]);
const h4 = Number((md.match(/h4: \([\s\S]*?\$\{(\d+) \* fontSizeMultiplier\}/) || [])[1]);
ok(`título do conteúdo maior que o corpo (h3 ${h3} > h4 ${h4} > corpo ${corpo})`, h3 > h4 && h4 > corpo);

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
