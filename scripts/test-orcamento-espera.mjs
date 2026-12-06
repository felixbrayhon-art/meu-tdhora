#!/usr/bin/env node
// Testes do orçamento de espera por provedor de IA (utils/orcamentoDeEspera.ts).
//   npm run test:espera
//
// A promessa: nenhuma geração perde uma resposta que ia chegar, e nenhuma
// gasta 40 segundos num provedor quando há outro na fila que responde em 1.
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

const { esperaDoProvedor, ESPERA_CURTA_MS, ESPERA_CURTA_PRECISA_MS } = require('../utils/orcamentoDeEspera.ts');

console.log('--- com alternativa na fila, desiste cedo ---');
ok('geração comum é cortada no teto curto',
  esperaDoProvedor({ padraoMs: 20000, alternativasRestantes: 2 }) === ESPERA_CURTA_MS);
ok('geração precisa tem teto mais folgado, mas bem menor que 40 s',
  esperaDoProvedor({ padraoMs: 40000, alternativasRestantes: 2, preciso: true }) === ESPERA_CURTA_PRECISA_MS);
ok('uma única alternativa já basta para encurtar',
  esperaDoProvedor({ padraoMs: 40000, alternativasRestantes: 1, preciso: true }) === ESPERA_CURTA_PRECISA_MS);

console.log('\n--- sendo o último, espera tudo ---');
ok('sem alternativa, o prazo do provedor é respeitado',
  esperaDoProvedor({ padraoMs: 40000, alternativasRestantes: 0, preciso: true }) === 40000);
ok('idem na geração comum',
  esperaDoProvedor({ padraoMs: 20000, alternativasRestantes: 0 }) === 20000);
ok('número inválido é tratado como "é o último" (nunca encurta por engano)',
  esperaDoProvedor({ padraoMs: 40000, alternativasRestantes: NaN, preciso: true }) === 40000);
ok('negativo também',
  esperaDoProvedor({ padraoMs: 40000, alternativasRestantes: -1 }) === 40000);

console.log('\n--- nunca piora ninguém ---');
ok('provedor que já era mais rápido que o teto não ganha prazo extra',
  esperaDoProvedor({ padraoMs: 8000, alternativasRestantes: 3 }) === 8000);
ok('nem na variante precisa',
  esperaDoProvedor({ padraoMs: 5000, alternativasRestantes: 3, preciso: true }) === 5000);

console.log('\n--- o ganho que isto promete ---');
{
  // O caso medido: Cloudflare (20 s) e Groq preciso (40 s) falharam, com fila
  // atrás deles, antes de um terceiro responder.
  const antes = 20000 + 40000;
  const depois = esperaDoProvedor({ padraoMs: 20000, alternativasRestantes: 2, preciso: true })
               + esperaDoProvedor({ padraoMs: 40000, alternativasRestantes: 1, preciso: true });
  ok(`espera no pior caso cai de ${antes / 1000}s para ${depois / 1000}s`, depois <= antes / 1.6,
    `antes ${antes}ms, depois ${depois}ms`);
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
