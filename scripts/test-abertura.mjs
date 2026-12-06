#!/usr/bin/env node
// Testes da tela de abertura (utils/aberturaDoApp.ts).
//   npm run test:abertura
//
// A promessa: a abertura cobre o carregamento e não o estende — e, se a
// inicialização emperrar, ninguém fica preso no logo.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = require('node:fs').readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename }).outputText, filename);
};

let falhas = 0;
const ok = (nome, cond, detalhe = '') => {
  if (cond) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}${detalhe ? `\n     ${detalhe}` : ''}`); }
};

const { podeSairDaAbertura, faltaParaSair, MINIMO_MS, MINIMO_SEM_MOVIMENTO_MS, TETO_MS } = require('../utils/aberturaDoApp.ts');

console.log('--- o caso de quem não entra com conta (quase todo mundo) ---');
ok('app pronto em 5 ms ainda cumpre o mínimo, para a marca não piscar',
  !podeSairDaAbertura({ decorridoMs: 5, pronto: true }));
ok('e sai assim que o mínimo passa',
  podeSairDaAbertura({ decorridoMs: MINIMO_MS, pronto: true }));
ok(`o mínimo é curto (${MINIMO_MS}ms), não os 5000ms de antes`, MINIMO_MS <= 1000);
ok('com menos movimento, o mínimo é menor ainda',
  podeSairDaAbertura({ decorridoMs: MINIMO_SEM_MOVIMENTO_MS, pronto: true, menosMovimento: true })
  && MINIMO_SEM_MOVIMENTO_MS < MINIMO_MS);

console.log('\n--- enquanto o app não está pronto ---');
ok('não sai só porque o mínimo passou', !podeSairDaAbertura({ decorridoMs: 3000, pronto: false }));
ok('nem aos 7,9 s', !podeSairDaAbertura({ decorridoMs: 7900, pronto: false }));
ok('mas o teto solta no fim, para não prender ninguém no logo',
  podeSairDaAbertura({ decorridoMs: TETO_MS, pronto: false }));
ok('e depois do teto também', podeSairDaAbertura({ decorridoMs: 20000, pronto: false }));

console.log('\n--- quanto falta esperar ---');
ok('pronto e cedo: falta só o resto do mínimo',
  faltaParaSair({ decorridoMs: 200, pronto: true }) === MINIMO_MS - 200);
ok('não pronto: falta o resto do teto',
  faltaParaSair({ decorridoMs: 1000, pronto: false }) === TETO_MS - 1000);
ok('quando já pode sair, não falta nada',
  faltaParaSair({ decorridoMs: 5000, pronto: true }) === 0);
ok('nunca devolve número negativo',
  faltaParaSair({ decorridoMs: 99999, pronto: false }) === 0);

console.log('\n--- o ganho ---');
{
  const antes = 5000 + 700;
  const depois = MINIMO_MS + 400;
  ok(`abertura de quem já tem tudo em cache cai de ${antes}ms para ${depois}ms`, depois < antes / 3,
    `antes ${antes}, depois ${depois}`);
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
