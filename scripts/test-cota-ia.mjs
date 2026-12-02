#!/usr/bin/env node
// Testes da identidade usada na cota de IA (api/ai.ts e functions/_lib/nodeAdapter.ts).
//   npm run test:cota
//
// A cota de visitante (50 por dia) só vale alguma coisa se o visitante não puder se renomear.
// Antes dava: `x-forwarded-for` vem do cliente, o adaptador preservava o valor recebido e o
// gateway lia o PRIMEIRO item dessa lista — então bastava mandar um número diferente a cada
// chamada para ser um "visitante novo" toda vez. Estes testes travam isso.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = require('node:fs').readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename }).outputText, filename);
};

const { clientIp } = require('../api/ai.ts');
const { runNodeHandler } = require('../functions/_lib/nodeAdapter.ts');

let falhas = 0;
const ok = (nome, condicao, detalhe = '') => {
  if (condicao) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}${detalhe ? `\n     ${detalhe}` : ''}`); }
};

const pedido = (headers, remoteAddress = undefined) => ({ headers, socket: { remoteAddress } });

console.log('--- de quem o gateway aceita o IP ---');
{
  const comBorda = pedido({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '1.2.3.4' });
  ok('o cabeçalho da borda vence o que o cliente mandou',
    clientIp(comBorda) === '203.0.113.7',
    `deu ${clientIp(comBorda)} — se desse 1.2.3.4, a cota voltaria a ser escolhida pelo visitante`);

  ok('sem cf-connecting-ip, x-real-ip serve (também é da borda)',
    clientIp(pedido({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '1.2.3.4' })) === '203.0.113.9');

  // Na cadeia do x-forwarded-for, o que o proxy mais próximo acrescenta vai no FIM;
  // os itens da frente podem ter vindo de fora.
  ok('na cadeia crua, vale o último item e não o primeiro',
    clientIp(pedido({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8, 198.51.100.2' })) === '198.51.100.2',
    `deu ${clientIp(pedido({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8, 198.51.100.2' }))}`);

  ok('sem cabeçalho nenhum, cai no soquete', clientIp(pedido({}, '198.51.100.5')) === '198.51.100.5');
  ok('sem nada mesmo, não quebra', clientIp(pedido({})) === 'unknown');
  ok('cabeçalho repetido (array) não confunde',
    clientIp(pedido({ 'cf-connecting-ip': ['203.0.113.7', '1.2.3.4'] })) === '203.0.113.7');
  ok('valor vazio não vira identidade',
    clientIp(pedido({ 'cf-connecting-ip': '   ', 'x-real-ip': '203.0.113.11' })) === '203.0.113.11');
}

console.log('\n--- a promessa: um atacante não consegue virar vários visitantes ---');
{
  // Mesmo IP de verdade, inventando um x-forwarded-for diferente a cada chamada.
  const identidades = new Set();
  for (let i = 0; i < 200; i += 1) {
    identidades.add(clientIp(pedido({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': `10.0.0.${i}` })));
  }
  ok('200 chamadas com 200 cabeçalhos inventados = 1 identidade só',
    identidades.size === 1 && identidades.has('203.0.113.7'),
    `virou ${identidades.size} identidade(s) — cada identidade a mais é mais 50 pedidos de IA na sua chave`);

  // E dois alunos de verdade continuam sendo dois.
  const a = clientIp(pedido({ 'cf-connecting-ip': '203.0.113.7' }));
  const b = clientIp(pedido({ 'cf-connecting-ip': '203.0.113.8' }));
  ok('dois IPs diferentes continuam sendo dois visitantes', a !== b);
}

console.log('\n--- o adaptador da Cloudflare não repassa o cabeçalho do cliente ---');
{
  const vistos = async (headers) => {
    let capturado = null;
    const handler = (req, res) => {
      capturado = { xff: req.headers['x-forwarded-for'], ip: clientIp(req) };
      res.statusCode = 200;
      res.end('{}');
    };
    await runNodeHandler(handler, {
      request: new Request('https://meu-tdhora.pages.dev/api/ai?provider=groq', { method: 'POST', headers, body: '{}' }),
      env: {},
    });
    return capturado;
  };

  const falsificado = await vistos({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '1.2.3.4' });
  ok('o x-forwarded-for do cliente é substituído pelo da borda',
    falsificado.xff === '203.0.113.7',
    `chegou ao handler como ${falsificado.xff} — antes o valor do cliente era preservado`);
  ok('e a identidade da cota sai certa', falsificado.ip === '203.0.113.7');

  const semBorda = await vistos({ 'x-forwarded-for': '1.2.3.4' });
  ok('sem cabeçalho da borda, o do cliente é descartado e não vira identidade',
    semBorda.xff === undefined && semBorda.ip !== '1.2.3.4',
    `xff=${semBorda.xff} ip=${semBorda.ip}`);

  const limpo = await vistos({ 'cf-connecting-ip': '203.0.113.7' });
  ok('o caminho normal continua funcionando', limpo.xff === '203.0.113.7' && limpo.ip === '203.0.113.7');
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
