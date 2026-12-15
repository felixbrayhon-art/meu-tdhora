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
 *
 * 15/12/2026 — a escala e os pesos.
 *
 * O piso de 11px tinha virado o tamanho PADRÃO: 621 usos de `text-[11px]`
 * contra 283 de `text-xs` (12px) e 232 de `text-sm` (14px). Três degraus em
 * 3px não separam nada, e a hierarquia ficou achatada embaixo. Agora a escala
 * pequena tem dois degraus e só:
 *
 *     text-xs    12px   rótulo, no máximo 4 palavras, pode ser caixa alta
 *     text-sm    14px   descrição e texto secundário, sempre caixa baixa
 *     text-base  16px   corpo
 *     text-lg+          títulos
 *
 * Os pesos: as duas fontes do app têm DOIS arquivos cada — Atkinson 400 e 700,
 * Gilroy 300 e 800. `font-black`, `font-extrabold` e `font-semibold` caem
 * todos em 700, exatamente como `font-bold`; `font-normal` cai em 400, como
 * `font-medium`. O app declarava cinco pesos e desenhava dois, o que fazia
 * "deixar em font-black para destacar" não mudar nada na tela. Ficaram só
 * `font-bold` e `font-medium`.
 *
 * E a caixa alta: 834 ocorrências, usadas também em FRASES inteiras, que é o
 * pior caso — a versal apaga o formato da palavra e obriga a soletrar. Agora
 * vale para rótulo; frase de 6 palavras ou mais em corpo pequeno, não.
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
      if (parseFloat(m[1]) < 14) miudos.push(`${arquivo}:${i + 1} ${m[0]}`);
    }
  });
}
ok(`abaixo de 14px só pela escala nomeada, text-xs e text-sm${miudos.length ? ` (${miudos.slice(0, 5).join(', ')})` : ''}`,
  miudos.length === 0);

// --- dois pesos, que é o que as fontes têm -----------------------------
const pesosFalsos = [];
for (const arquivo of arquivos) {
  ler(arquivo).split('\n').forEach((linha, i) => {
    for (const m of linha.matchAll(/\bfont-(thin|extralight|light|normal|semibold|extrabold|black)\b/g)) {
      pesosFalsos.push(`${arquivo}:${i + 1} ${m[0]}`);
    }
  });
}
ok(`só font-bold e font-medium: as fontes não têm os outros pesos${pesosFalsos.length ? ` (${pesosFalsos.slice(0, 4).join(', ')})` : ''}`,
  pesosFalsos.length === 0);

// --- caixa alta é para rótulo, não para frase --------------------------
// Pega <tag className="...uppercase..." ...>frase</tag> em corpo pequeno.
const PEQ = /(?:^|\s)text-(?:xs|sm)(?=\s|$)/;
const GRANDE = /(?:^|\s)(?:font-logo|text-(?:base|lg|xl|[2-9]xl))(?=\s|$)/;
const frases = [];
for (const arquivo of arquivos) {
  const fonte = ler(arquivo);
  for (const m of fonte.matchAll(/<(\w+)[^>]*?className="([^"]*)"[^>]*?>([^<>{}]{12,400})<\/\1>/g)) {
    const cls = m[2].split(/\s+/).join(' ');
    if (!cls.includes('uppercase') || !PEQ.test(cls) || GRANDE.test(cls)) continue;
    const txt = m[3].trim().split(/\s+/);
    if (txt.length >= 6) frases.push(`${arquivo} "${txt.slice(0, 6).join(' ')}..."`);
  }
}
ok(`nenhuma frase de 6+ palavras em caixa alta no corpo pequeno${frases.length ? ` (${frases.slice(0, 3).join('; ')})` : ''}`,
  frases.length === 0);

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
