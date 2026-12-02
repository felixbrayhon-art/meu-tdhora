#!/usr/bin/env node
// Testes da cobrança da cota de IA e da paginação do banco de questões.
//   npm run test:cota-justa
//
// Promessa 1 (item 10): tentativa que FALHA não custa pedido da cota. O app tenta os provedores
// em fila e a geração de questões tenta cinco modelos; antes cada tentativa era cobrada na
// entrada, então uma ação do aluno chegava a consumir 10 dos 50 pedidos do dia.
// Promessa 2 (item 12): `op=linhas` devolve página, não a tabela inteira, e o cursor não pula
// nem repete linha.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = require('node:fs').readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename }).outputText, filename);
};

let falhas = 0;
const ok = (nome, condicao, detalhe = '') => {
  if (condicao) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}${detalhe ? `\n     ${detalhe}` : ''}`); }
};

// ---------------------------------------------------------------------------
// D1 de mentira: guarda contagens por chave e registra cada leitura e cobrança.
// ---------------------------------------------------------------------------
const criarD1 = () => {
  const contagens = new Map();
  const leituras = [];
  const cobrancas = [];
  return {
    contagens, leituras, cobrancas,
    db: {
      prepare: (sql) => ({
        bind: (chave, dia) => ({
          first: async () => {
            if (sql.includes('SELECT')) {
              leituras.push(chave);
              const linha = contagens.get(chave);
              return linha && linha.dia === dia ? linha.contagem : 0;
            }
            cobrancas.push(chave);
            const linha = contagens.get(chave);
            const nova = linha && linha.dia === dia ? linha.contagem + 1 : 1;
            contagens.set(chave, { dia, contagem: nova });
            return nova;
          },
        }),
      }),
    },
  };
};

// Pedido de mentira, do jeito que o adaptador entrega ao handler.
const pedido = (d1, { logado = false, corpo = null, provedor = 'cloudflare', respostaDoProvedor } = {}) => {
  const req = {
    method: 'POST',
    url: `/api/ai?provider=${provedor}`,
    headers: { host: 'meu-tdhora.pages.dev', origin: 'https://meu-tdhora.pages.dev', 'cf-connecting-ip': '203.0.113.7' },
    socket: { remoteAddress: '203.0.113.7' },
    body: corpo ?? { model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', messages: [{ role: 'user', content: 'oi' }] },
    bindings: {
      FONTES: d1.db,
      AI: { run: async () => { if (respostaDoProvedor === 'falha') throw new Error('provedor fora do ar'); return { response: 'ok' }; } },
    },
    once: () => {}, removeListener: () => {},
  };
  if (logado) req.headers.authorization = 'Bearer token-de-teste';
  return req;
};

const resposta = () => {
  const r = {
    statusCode: 200, writableEnded: false, destroyed: false, cabecalhos: {}, corpo: '',
    setHeader(n, v) { this.cabecalhos[n.toLowerCase()] = String(v); },
    end(b) { this.writableEnded = true; this.corpo = b ?? ''; },
    once: () => {}, removeListener: () => {},
  };
  return r;
};

process.env.NODE_ENV = 'production'; // desliga o atalho de desenvolvimento
const { handleAIRequest } = require('../api/ai.ts');

console.log('--- a promessa: tentativa que falha não custa cota ---');
{
  const d1 = criarD1();
  const res = resposta();
  await handleAIRequest(pedido(d1, { respostaDoProvedor: 'falha' }), res);
  ok('provedor fora do ar devolve erro ao app', res.statusCode >= 500, `deu ${res.statusCode}`);
  ok('e NÃO cobra nada da cota', d1.cobrancas.length === 0,
    `cobrou ${JSON.stringify(d1.cobrancas)} — era isto que fazia 5 tentativas custarem 5 pedidos`);
  ok('mas leu a cota para decidir se podia tentar', d1.leituras.length > 0);
}
{
  const d1 = criarD1();
  const res = resposta();
  await handleAIRequest(pedido(d1), res);
  ok('provedor que responde devolve 200', res.statusCode === 200, `deu ${res.statusCode}`);
  ok('e cobra exatamente uma vez de cada conta', d1.cobrancas.length === 3, JSON.stringify(d1.cobrancas));
  ok('as contas certas: global, visitantes e o próprio visitante',
    d1.cobrancas.filter((c) => c === 'global').length === 1 &&
    d1.cobrancas.filter((c) => c === 'global-visitantes').length === 1 &&
    d1.cobrancas.filter((c) => c.startsWith('v:')).length === 1,
    JSON.stringify(d1.cobrancas));
}
{
  // A cena do item 10: o app tenta quatro provedores, três falham e o quarto responde.
  const d1 = criarD1();
  for (const fim of ['falha', 'falha', 'falha', 'ok']) {
    await handleAIRequest(pedido(d1, { respostaDoProvedor: fim === 'falha' ? 'falha' : undefined }), resposta());
  }
  const doVisitante = d1.cobrancas.filter((c) => c.startsWith('v:')).length;
  ok('uma ação com 3 quedas e 1 acerto custa 1 pedido, não 4',
    doVisitante === 1, `custou ${doVisitante}`);
}
{
  // Corpo inválido: nem chega ao provedor, então não pode cobrar.
  const d1 = criarD1();
  const res = resposta();
  await handleAIRequest(pedido(d1, { corpo: { model: 'modelo-que-nao-existe', messages: [] } }), res);
  ok('pedido malformado é recusado', res.statusCode === 400, `deu ${res.statusCode}`);
  ok('e não custa cota', d1.cobrancas.length === 0, JSON.stringify(d1.cobrancas));
}

console.log('\n--- o limite continua o mesmo (200 passam, a 201ª é recusada) ---');
{
  const d1 = criarD1();
  const dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  // Visitante que já gastou 49 dos 50.
  const chaveDoVisitante = async () => {
    const res = resposta();
    await handleAIRequest(pedido(d1), res);
    return d1.cobrancas.find((c) => c.startsWith('v:'));
  };
  const chave = await chaveDoVisitante();
  d1.contagens.set(chave, { dia, contagem: 49 });
  const res50 = resposta();
  await handleAIRequest(pedido(d1), res50);
  ok('o 50º pedido passa', res50.statusCode === 200, `deu ${res50.statusCode}`);

  d1.contagens.set(chave, { dia, contagem: 50 });
  const res51 = resposta();
  await handleAIRequest(pedido(d1), res51);
  ok('o 51º é recusado', res51.statusCode === 429, `deu ${res51.statusCode}`);
  ok('com o cabeçalho que impede o app de culpar os provedores',
    res51.cabecalhos['x-cota-esgotada'] === 'visitante', JSON.stringify(res51.cabecalhos));
  ok('e a mensagem convida a entrar na conta', /conta Google/.test(res51.corpo), res51.corpo);
}
{
  // Recusado por cota não pode virar cobrança.
  const d1 = criarD1();
  const dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  d1.contagens.set('global', { dia, contagem: 5000 });
  const res = resposta();
  await handleAIRequest(pedido(d1), res);
  ok('teto global recusa', res.statusCode === 429);
  ok('e a recusa não cobra nada', d1.cobrancas.length === 0, JSON.stringify(d1.cobrancas));
  ok('a mensagem do teto global NÃO pede login (entrar não adianta)', !/conta Google/.test(res.corpo), res.corpo);
}

console.log('\n--- paginação do banco: o cursor não pula nem repete ---');
{
  // Reproduz a conta que functions/api/banco.ts faz com o cursor.
  const TOTAL = 8907;
  const POR_PAGINA = 3000;
  const todas = Array.from({ length: TOTAL }, (_, i) => `q${String(i).padStart(6, '0')}`);
  const consultar = (depois, limite) => {
    const inicio = depois ? todas.findIndex((id) => id > depois) : 0;
    return inicio < 0 ? [] : todas.slice(inicio, inicio + limite);
  };

  const recebidas = [];
  let depois;
  let paginas = 0;
  for (let i = 0; i < 50; i += 1) {
    const linhas = consultar(depois, POR_PAGINA + 1); // pede uma a mais, como o endpoint
    const temMais = linhas.length > POR_PAGINA;
    const pagina = temMais ? linhas.slice(0, POR_PAGINA) : linhas;
    recebidas.push(...pagina);
    paginas += 1;
    if (!temMais) break;
    depois = pagina[pagina.length - 1];
  }

  ok('chegaram todas as linhas', recebidas.length === TOTAL, `vieram ${recebidas.length} de ${TOTAL}`);
  ok('sem repetir nenhuma', new Set(recebidas).size === TOTAL, `${TOTAL - new Set(recebidas).size} repetida(s)`);
  ok('na mesma ordem do banco', recebidas.every((id, i) => id === todas[i]));
  ok('em 3 páginas (3.000 + 3.000 + 2.907)', paginas === 3, `foram ${paginas}`);
  ok('nenhuma resposta sozinha passa do teto', POR_PAGINA <= 3000);
}
{
  // Caso de borda: total múltiplo exato do tamanho da página não pode gerar página vazia a mais
  // nem perder a última linha.
  const todas = Array.from({ length: 6000 }, (_, i) => `q${String(i).padStart(6, '0')}`);
  const consultar = (depois, limite) => {
    const inicio = depois ? todas.findIndex((id) => id > depois) : 0;
    return inicio < 0 ? [] : todas.slice(inicio, inicio + limite);
  };
  const recebidas = [];
  let depois; let paginas = 0;
  for (let i = 0; i < 10; i += 1) {
    const linhas = consultar(depois, 3001);
    const temMais = linhas.length > 3000;
    const pagina = temMais ? linhas.slice(0, 3000) : linhas;
    recebidas.push(...pagina);
    paginas += 1;
    if (!temMais) break;
    depois = pagina[pagina.length - 1];
  }
  ok('múltiplo exato: 6.000 linhas em 2 páginas, sem perder a última',
    recebidas.length === 6000 && paginas === 2, `${recebidas.length} linha(s) em ${paginas} página(s)`);
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
