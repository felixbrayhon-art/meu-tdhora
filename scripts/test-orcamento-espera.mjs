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

const { esperaDoProvedor, ESPERA_CURTA_MS, ESPERA_CURTA_PRECISA_MS, descansoAposFalha, prazoInformado,
        DESCANSO_TIMEOUT_MS, DESCANSO_GATEWAY_MS, DESCANSO_COTA_MS, DESCANSO_COTA_MIN_MS, DESCANSO_ROTA_SUMIDA_MS } = require('../utils/orcamentoDeEspera.ts');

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


console.log('\n--- quanto tempo um provedor que falhou fica fora ---');
ok('prazo estourado tira o provedor da geração inteira',
  descansoAposFalha('groq', 'TimeoutError: signal timed out') === DESCANSO_TIMEOUT_MS);
ok('"timed out" em minúsculas também',
  descansoAposFalha('cloudflare', 'Error: request timed out') === DESCANSO_TIMEOUT_MS);
ok('rede caída conta como prazo estourado',
  descansoAposFalha('groq', 'Failed to fetch') === DESCANSO_TIMEOUT_MS);
ok('502 é tropeço de gateway: descanso curto, para não perder um provedor bom',
  descansoAposFalha('cloudflare', 'cloudflare (@cf/qwen) HTTP 502') === DESCANSO_GATEWAY_MS);
ok('503 e 504 idem',
  descansoAposFalha('x', 'HTTP 503') === DESCANSO_GATEWAY_MS && descansoAposFalha('x', 'HTTP 504') === DESCANSO_GATEWAY_MS);
ok('cota (429) mantém o descanso de antes',
  descansoAposFalha('groq', 'HTTP 429 rate limit') === DESCANSO_COTA_MS);
ok('404 no freellmapi é rota sumida, descanso longo',
  descansoAposFalha('freellmapi', 'HTTP 404 not found') === DESCANSO_ROTA_SUMIDA_MS);
ok('404 em outro provedor NÃO vira descanso longo',
  descansoAposFalha('groq', 'HTTP 404 not found') === 0);
ok('falha desconhecida não tira ninguém da fila',
  descansoAposFalha('groq', 'alguma coisa estranha') === 0);
ok('mensagem vazia ou ausente não quebra',
  descansoAposFalha('groq', '') === 0 && descansoAposFalha('groq', undefined) === 0);

console.log('\n--- a ordem entre os motivos importa ---');
ok('cota ganha de prazo estourado (trocar de modelo não ajuda em 429)',
  descansoAposFalha('groq', 'HTTP 429 after timed out') === DESCANSO_COTA_MS);
ok('prazo estourado ganha de 502 quando a mensagem tem os dois',
  descansoAposFalha('cloudflare', 'HTTP 502 TimeoutError') === DESCANSO_TIMEOUT_MS);

console.log('\n--- o problema que isto conserta ---');
{
  // Medido em 06/12: a geração dura ~100 s e faz várias chamadas. Com 15 s de
  // descanso, o provedor que estourou o prazo voltava e estourava de novo.
  const duracaoDaGeracao = 100_000;
  ok('quem estourou o prazo fica fora por mais tempo do que uma geração típica demora a chamá-lo de novo',
    DESCANSO_TIMEOUT_MS >= duracaoDaGeracao * 0.8,
    `descanso ${DESCANSO_TIMEOUT_MS}ms contra geração de ${duracaoDaGeracao}ms`);
  ok('e o tropeço de gateway continua curto, para não custar um provedor bom',
    DESCANSO_GATEWAY_MS <= DESCANSO_TIMEOUT_MS / 2);
}


console.log('\n--- quando o provedor diz quanto falta, o prazo dele vale ---');
ok('"retry-after 7s" vira 7 s, não o minuto inteiro',
  descansoAposFalha('groq', 'Groq (openai/gpt-oss-120b) HTTP 429 retry-after 7s') === 7000);
ok('"try again in 12.4s" é arredondado para cima',
  prazoInformado('Rate limit reached. Please try again in 12.4s') === 13000);
ok('prazo curto demais sobe para o piso',
  descansoAposFalha('groq', 'HTTP 429 retry-after 1s') === DESCANSO_COTA_MIN_MS);
ok('prazo maior que o nosso é cortado no teto de sempre',
  descansoAposFalha('groq', 'HTTP 429 retry-after 600s') === DESCANSO_COTA_MS);
ok('429 sem prazo continua no minuto de sempre',
  descansoAposFalha('groq', 'Groq (openai/gpt-oss-120b) HTTP 429') === DESCANSO_COTA_MS);
ok('prazo bobo é ignorado', prazoInformado('retry-after 0s') === null && prazoInformado('sem prazo aqui') === null);
ok('prazo em mensagem que não é 429 não encurta um timeout',
  descansoAposFalha('groq', 'TimeoutError') === DESCANSO_TIMEOUT_MS);

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
