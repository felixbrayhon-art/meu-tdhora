/**
 * Escala de raio de canto — 15/12/2026.
 *
 * O app usava 30 raios diferentes: 22 arbitrários (de `rounded-[4px]` a
 * `rounded-[60px]`, com 30px aparecendo 68 vezes e 40px 57) mais 8 nomeados.
 * Lado a lado ninguém distingue 28 de 30, mas a soma fazia os cartões
 * parecerem recortados de telas diferentes.
 *
 * Agora são seis degraus, e cada antigo foi para o mais próximo:
 *
 *     rounded-lg      8px   controle miúdo, chip, ícone
 *     rounded-xl     12px   campo, botão pequeno
 *     rounded-2xl    16px   cartão pequeno, caixa de texto
 *     rounded-3xl    24px   cartão
 *     rounded-[32px]        painel
 *     rounded-[45px]        cartão grande, herói
 *     rounded-full          pílula e avatar (à vontade)
 *
 * `rounded-md` e `rounded-sm` saíram: 6px e 2px ao lado de 8px não separam
 * nada. `rounded-none` continua, que é a ausência do raio, não um degrau.
 */
import { readFileSync, readdirSync } from 'node:fs';

const url = (c) => new URL(`../${c}`, import.meta.url);
const arquivos = [
  ...readdirSync(url('components')).filter((f) => f.endsWith('.tsx')).map((f) => `components/${f}`),
  'App.tsx',
];

const PERMITIDOS = new Set(['lg', 'xl', '2xl', '3xl', 'full', 'none', '[32px]', '[45px]']);
const fora = [];

for (const arquivo of arquivos) {
  readFileSync(url(arquivo), 'utf8').split('\n').forEach((linha, i) => {
    for (const m of linha.matchAll(/\brounded(?:-[a-z]{1,2})?-(\[[\d.]+(?:px|rem)\]|[a-z0-9]+)(?![\w-])/g)) {
      if (!PERMITIDOS.has(m[1])) fora.push(`${arquivo}:${i + 1} ${m[0]}`);
    }
  });
}

if (fora.length) {
  console.error(`\n✗ ${fora.length} raio(s) fora da escala de seis degraus:`);
  fora.slice(0, 12).forEach((f) => console.error('   - ' + f));
  console.error('   degraus: rounded-lg, -xl, -2xl, -3xl, -[32px], -[45px], -full, -none');
  process.exit(1);
}
console.log('✓ raios: seis degraus, nada solto');
