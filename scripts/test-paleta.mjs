// Tranca a paleta de 15/12/2026.
//
// O app tinha 754 hex soltos e 1.287 usos das escalas padrão do Tailwind —
// `gray` e `slate` são cinzas FRIOS sobre um fundo marrom quente, e eram a
// origem da maior parte dos blocos ilegíveis no modo escuro. A correção não
// repintou classe por classe: redefiniu as escalas no @theme mantendo o L* de
// cada degrau. Este teste impede que isso se desfaça em silêncio.

import { readFileSync, readdirSync } from 'node:fs';
import { gerarEscalas, ANCORA } from './gerar-paleta.mjs';

const raiz = new URL('../', import.meta.url);
const css = readFileSync(new URL('index.css', raiz), 'utf8');
const erros = [];

// 1) index.css bate com o gerador, degrau por degrau
for (const linha of gerarEscalas().split('\n')) {
  const t = linha.trim();
  if (t.startsWith('--color-') && !css.includes(t)) {
    erros.push(`escala fora de sincronia com gerar-paleta.mjs: ${t}`);
  }
}

// 2) os nomes da paleta continuam declarados (é o vocabulário do código novo)
const NOMES = ['papel', 'superficie', 'tinta', 'tinta-fraca', 'acento', 'acento-escuro',
               'creme', 'creme-fraco', 'creme-apagado', 'escuro', 'escuro-2', 'escuro-3', 'escuro-4'];
for (const n of NOMES) {
  if (!css.includes(`--color-${n}:`)) erros.push(`sumiu o token --color-${n} do @theme`);
}

// 3) nenhuma familia do Tailwind usada nos componentes ficou sem reaquecer.
//    Se alguem escrever `text-teal-500` amanha, o teal frio entra no app sem
//    que ninguem perceba — e o motivo de o app ter ficado sujo foi exatamente
//    esse, uma familia de cada vez.
const FAMILIAS = ['slate','gray','zinc','neutral','stone','red','orange','amber','yellow','lime',
                  'green','emerald','teal','cyan','sky','blue','indigo','violet','purple','fuchsia','pink','rose'];
const alvo = new RegExp(
  String.raw`\b(?:bg|text|border|from|to|via|ring|fill|stroke|decoration|outline|divide|shadow|accent|caret|placeholder)-(${FAMILIAS.join('|')})-\d{2,3}\b`,
  'g',
);
const arquivos = [
  ...readdirSync(new URL('components/', raiz)).filter((f) => f.endsWith('.tsx')).map((f) => `components/${f}`),
  'App.tsx',
];
const semMapa = new Map();
for (const arq of arquivos) {
  const fonte = readFileSync(new URL(arq, raiz), 'utf8');
  for (const m of fonte.matchAll(alvo)) {
    if (!ANCORA[m[1]]) {
      if (!semMapa.has(m[1])) semMapa.set(m[1], new Set());
      semMapa.get(m[1]).add(arq);
    }
  }
}
for (const [familia, onde] of semMapa) {
  erros.push(
    `a familia "${familia}" do Tailwind e usada em ${[...onde].slice(0, 3).join(', ')}` +
    ` mas nao tem ancora em gerar-paleta.mjs — ela entra no app na cor fria original.` +
    ` Acrescente ${familia} em ANCORA e rode: node scripts/gerar-paleta.mjs`,
  );
}

// 4) nada de degradê numa superfície que o aluno lê em cima.
//    A regra da casa é cor chapada: um degradê sobre um fundo quente embaralha
//    a leitura de contraste (um elemento com gradiente tem background-color
//    transparente, então nem dá para medir) e, em cima de texto, o mesmo tom
//    passa e não passa dependendo do canto. Sobram só as peças que DESENHAM
//    alguma coisa — a sombra que faz um objeto parecer 3D, a pauta do papel,
//    o véu que escurece a borda de uma ilustração. Essas estão na lista
//    abaixo, uma a uma, com o motivo. Acrescentar uma linha aqui é uma
//    decisão; esquecer um degradê novo não é.
const DEGRADE_PERMITIDO = new Map([
  ['components/LoadingFish.tsx', 'véu que escurece o pé da ilustração do peixe'],
  ['components/VadeMecumView.tsx', 'sombra da dobra entre as duas páginas do livro'],
]);
for (const arq of arquivos) {
  const linhas = readFileSync(new URL(arq, raiz), 'utf8').split('\n');
  linhas.forEach((linha, i) => {
    if (!/\bbg-gradient-to-/.test(linha)) return;
    if (DEGRADE_PERMITIDO.has(arq)) return;
    erros.push(
      `${arq}:${i + 1} usa bg-gradient-* numa superficie — a regra e cor chapada.` +
      ` Se for desenho (sombra 3D, pauta de papel, veu), acrescente o arquivo em` +
      ` DEGRADE_PERMITIDO aqui com o motivo.`,
    );
  });
}

if (erros.length) {
  console.error('\n✗ paleta:');
  erros.forEach((e) => console.error('   - ' + e));
  process.exit(1);
}
console.log('✓ paleta: escalas em sincronia, nomes presentes, nenhuma familia fria solta, nenhum degrade novo');
