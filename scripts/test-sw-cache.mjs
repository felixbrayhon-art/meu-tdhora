#!/usr/bin/env node
// Teste do guarda-cache do service worker (public/sw.js).
//   npm run test:sw
//
// O que ele protege: quando um arquivo ainda não subiu, o servidor devolve a própria index.html com status
// 200 (regra de SPA). Se o service worker guardar esse HTML no lugar do .js, a tela que depende daquele
// pedaço quebra em toda visita — e como /assets/ é servido do cache primeiro, não adianta recarregar.
//
// Aconteceu em 23/11/2026: sete arquivos ficaram guardados como HTML e o app abria em "OPS! O SISTEMA
// PAROU DE RESPIRAR / Cannot read properties of undefined (reading 'default')".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const fonte = fs.readFileSync(path.join(raiz, 'public', 'sw.js'), 'utf8')
  .replace('__PRECACHE__', '[]')
  .replace('__RESTO__', '[]')
  .replace('__BUILD__', 'teste');

// O arquivo é um service worker: roda só o pedaço que interessa, sem os listeners.
const corpo = fonte.slice(fonte.indexOf('function orfaos'), fonte.indexOf('async function redeDepoisCache'));
const respostaCoerente = new Function(`${corpo}; return respostaCoerente;`)();
const orfaos = new Function(`${corpo}; return orfaos;`)();

const resposta = (tipo, ok = true) => ({ ok, headers: { get: () => tipo } });

const casos = [
  ['js de verdade', '/assets/App-abc.js', resposta('application/javascript'), true],
  ['js como text/javascript', '/assets/App-abc.js', resposta('text/javascript; charset=utf-8'), true],
  ['js que veio como HTML (o bug)', '/assets/App-abc.js', resposta('text/html; charset=utf-8'), false],
  ['css de verdade', '/assets/estilo-abc.css', resposta('text/css'), true],
  ['css que veio como HTML', '/assets/estilo-abc.css', resposta('text/html'), false],
  ['fonte continua passando', '/assets/Gilroy.woff2', resposta('font/woff2'), true],
  ['página é HTML mesmo', '/', resposta('text/html'), true],
  ['resposta de erro nunca entra', '/assets/App-abc.js', resposta('application/javascript', false), false],
  ['resposta ausente nunca entra', '/assets/App-abc.js', null, false],
];

let falhas = 0;
for (const [nome, url, res, esperado] of casos) {
  const saiu = !!respostaCoerente(url, res);
  if (saiu !== esperado) { falhas += 1; console.error(`✗ ${nome}: esperado ${esperado}, saiu ${saiu}`); }
  else console.log(`ok   ${nome}`);
}

if (falhas) { console.error(`\n${falhas} teste(s) falharam`); process.exit(1); }

// --- o que apagar quando o app atualiza ---
//
// Antes o cache tinha o nome com a data do build: toda publicação criava um
// cache novo e jogava o antigo fora, então o app instalado rebaixava os ~197
// arquivos em segundo plano. Com o nome fixo, só sai o que ninguém pede mais.
const U = (c) => 'https://meu-tdhora.pages.dev' + c;
const casosOrfaos = [
  [
    'pedaço que a versão nova não pede mais sai',
    [U('/assets/App-velho.js'), U('/assets/App-novo.js')],
    ['/', '/assets/App-novo.js'],
    [U('/assets/App-velho.js')],
  ],
  [
    'o que a versão nova ainda pede fica (é isto que evita rebaixar tudo)',
    [U('/assets/index-abc.js'), U('/assets/estilo-abc.css'), U('/assets/Gilroy.woff2')],
    ['/', '/assets/index-abc.js', '/assets/estilo-abc.css', '/assets/Gilroy.woff2'],
    [],
  ],
  [
    'a página nunca é apagada, mesmo não estando em /assets/',
    [U('/'), U('/assets/App-novo.js')],
    ['/', '/assets/App-novo.js'],
    [],
  ],
  [
    'a página fica mesmo se a lista não a citasse',
    [U('/')],
    ['/assets/App-novo.js'],
    [],
  ],
  [
    'arquivo de outra pasta não é mexido (vademecum vive em outro cache)',
    [U('/vademecum/leis/indice.json'), U('/sw.js'), U('/manifest.json')],
    ['/'],
    [],
  ],
  [
    'cache vazio não quebra',
    [],
    ['/', '/assets/App-novo.js'],
    [],
  ],
  [
    'URL estranha é ignorada em vez de derrubar a limpeza',
    ['nao é uma url', U('/assets/velho.js')],
    ['/'],
    [U('/assets/velho.js')],
  ],
];

for (const [nome, guardados, desejados, esperado] of casosOrfaos) {
  const obtido = orfaos(guardados, desejados);
  const igual = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (igual) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}\n     esperava ${JSON.stringify(esperado)}\n     veio     ${JSON.stringify(obtido)}`); }
}

console.log('\ntodos os testes passaram');
