#!/usr/bin/env node
// Testes da sincronização incremental com a nuvem (utils/cloudSync.ts).
//   npm run test:sync
//
// Não testa a API do Firestore: testa as PROMESSAS feitas ao aluno, que são exatamente os três
// defeitos que este módulo existe para corrigir —
//   1. editar um cartão não reescreve o baralho inteiro (a cota do plano grátis não estoura);
//   2. duas mudanças seguidas nunca gravam a versão velha em cima da nova (não se perde edição);
//   3. acima de 500 cartões a sincronização continua funcionando (o limite do lote é respeitado).
import { createRequire } from 'node:module';

// Mesmo arranjo de scripts/test-nota-topico.mjs: transpila o .ts na hora, sem build.
const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = require('node:fs').readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename }).outputText, filename);
};

// --- Firestore de mentira: registra os lotes em vez de falar com a rede ---
let lotes = [];
let falharNoLote = -1;
const firestoreFalso = {
  doc: (_db, ...segmentos) => ({ caminho: segmentos.slice(2).join('/') }), // tira 'users' e o uid
  writeBatch: () => {
    const operacoes = [];
    return {
      set: (ref, dados) => operacoes.push({ tipo: 'set', caminho: ref.caminho, dados }),
      delete: (ref) => operacoes.push({ tipo: 'delete', caminho: ref.caminho }),
      commit: async () => {
        const indice = lotes.length;
        lotes.push(operacoes);
        if (indice === falharNoLote) throw new Error('lote recusado');
      },
    };
  },
};
// Nada de mexer no require.cache: o cloudSync recebe estas funções por parâmetro, justamente
// para não conhecer o Firebase (é o que o tira do pacote inicial do navegador).
const { assinar, planejar, aplicar, chaveDe, criarSincronizador } = require('../utils/cloudSync.ts');

let falhas = 0;
const ok = (nome, condicao, detalhe = '') => {
  if (condicao) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}${detalhe ? `\n     ${detalhe}` : ''}`); }
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const zerar = () => { lotes = []; falharNoLote = -1; };
const todasAsOperacoes = () => lotes.flat();
const cartao = (id, pergunta) => ({ caminho: ['flashcards', id], dados: { id, question: pergunta, topic: 'Penal' } });

console.log('--- assinatura ---');
{
  ok('a ordem das chaves não muda a assinatura',
    assinar({ a: 1, b: 2 }) === assinar({ b: 2, a: 1 }),
    'o estado local e o documento lido da nuvem não vêm na mesma ordem; se a ordem contasse, tudo seria reescrito sempre');
  ok('conteúdo diferente, assinatura diferente', assinar({ a: 1 }) !== assinar({ a: 2 }));
  ok('ordem dentro de lista conta', assinar([1, 2]) !== assinar([2, 1]));
  ok('objeto encaixado também é ordenado', assinar({ x: { a: 1, b: 2 } }) === assinar({ x: { b: 2, a: 1 } }));
  ok('undefined e null se encontram no mesmo lugar', assinar({ a: undefined }) === assinar({}));
}

console.log('\n--- plano: grava só o que mudou ---');
{
  const naNuvem = new Map();
  const tres = [cartao('a', 'P1'), cartao('b', 'P2'), cartao('c', 'P3')];
  const primeiro = planejar(naNuvem, tres);
  ok('baralho novo: grava os três', primeiro.length === 3 && primeiro.every((o) => o.tipo === 'gravar'));

  // Simula o que `aplicar` faria.
  for (const op of primeiro) naNuvem.set(chaveDe(op.caminho), op.assinatura);

  ok('sem mudança nenhuma, não grava nada', planejar(naNuvem, tres).length === 0,
    'era isso que fazia uma sessão de revisão reescrever a coleção toda a cada cartão');

  const editado = [cartao('a', 'P1'), { ...cartao('b', 'P2 editada') }, cartao('c', 'P3')];
  const plano = planejar(naNuvem, editado);
  ok('editar um cartão grava um documento, não três',
    plano.length === 1 && plano[0].tipo === 'gravar' && chaveDe(plano[0].caminho) === 'flashcards/b',
    JSON.stringify(plano.map((o) => chaveDe(o.caminho))));

  const semB = planejar(naNuvem, [cartao('a', 'P1'), cartao('c', 'P3')]);
  ok('cartão excluído aqui é apagado lá (não ressuscita no outro aparelho)',
    semB.length === 1 && semB[0].tipo === 'apagar' && chaveDe(semB[0].caminho) === 'flashcards/b');
}

console.log('\n--- a promessa da cota ---');
{
  // 300 cartões no baralho; o aluno revisa 50 (o FSRS muda nextReview/estabilidade de cada um).
  const baralho = Array.from({ length: 300 }, (_, i) => cartao(`c${i}`, `pergunta ${i}`));
  const naNuvem = new Map();
  for (const op of planejar(naNuvem, baralho)) naNuvem.set(chaveDe(op.caminho), op.assinatura);

  let escritas = 0;
  for (let revisao = 0; revisao < 50; revisao += 1) {
    baralho[revisao] = { ...baralho[revisao], dados: { ...baralho[revisao].dados, nextReview: 1000 + revisao } };
    const plano = planejar(naNuvem, baralho);
    escritas += plano.length;
    for (const op of plano) naNuvem.set(chaveDe(op.caminho), op.assinatura);
  }
  ok('revisar 50 cartões de um baralho de 300 grava 50 documentos',
    escritas === 50,
    `deu ${escritas}; antes eram 50 × 300 = 15.000, e o plano grátis do Firestore dá 20.000 por dia`);
}

console.log('\n--- o limite de 500 operações por lote ---');
{
  zerar();
  const naNuvem = new Map();
  const muitos = Array.from({ length: 1200 }, (_, i) => cartao(`c${i}`, `p${i}`));
  await aplicar(firestoreFalso, {}, 'uid1', planejar(naNuvem, muitos), naNuvem);
  ok('1.200 cartões são enviados (antes o lote único era recusado para sempre)',
    todasAsOperacoes().length === 1200, `foram ${todasAsOperacoes().length}`);
  ok('nenhum lote passa de 500 operações',
    lotes.every((l) => l.length <= 500), `maior lote: ${Math.max(...lotes.map((l) => l.length))}`);
  ok('as assinaturas dos 1.200 ficaram guardadas', naNuvem.size === 1200);
  ok('e no envio seguinte nada é reescrito', planejar(naNuvem, muitos).length === 0);
}

console.log('\n--- um lote que falha não derruba nem repete o que já passou ---');
{
  zerar();
  falharNoLote = 1; // o segundo lote é recusado
  const naNuvem = new Map();
  const muitos = Array.from({ length: 1000 }, (_, i) => cartao(`c${i}`, `p${i}`));
  let explodiu = false;
  try { await aplicar(firestoreFalso, {}, 'uid1', planejar(naNuvem, muitos), naNuvem); } catch { explodiu = true; }
  ok('a falha é propagada (o app mostra o aviso)', explodiu);
  ok('o que já tinha sido aceito não é reenviado', naNuvem.size === 450, `guardou ${naNuvem.size}`);

  zerar();
  const faltando = planejar(naNuvem, muitos);
  ok('o que faltou volta no próximo plano, em vez de ficar perdido',
    faltando.length === 550, `faltaram ${faltando.length}`);
}

console.log('\n--- pastas e cadernos ---');
{
  const comoDesejado = (pastas) => {
    const saida = [];
    for (const pasta of pastas) {
      const { notebooks, ...meta } = pasta;
      saida.push({ caminho: ['quizFolders', pasta.id], dados: meta });
      for (const caderno of notebooks || []) saida.push({ caminho: ['quizFolders', pasta.id, 'notebooks', caderno.id], dados: caderno });
    }
    return saida;
  };
  const pastas = [{ id: 'f1', name: 'Penal', notebooks: [{ id: 'n1', name: 'Caderno 1' }, { id: 'n2', name: 'Caderno 2' }] }];
  const naNuvem = new Map();
  for (const op of planejar(naNuvem, comoDesejado(pastas))) naNuvem.set(chaveDe(op.caminho), op.assinatura);
  ok('pasta e cadernos sobem juntos', naNuvem.size === 3);

  const apagada = planejar(naNuvem, comoDesejado([]));
  ok('apagar a pasta apaga os cadernos dela também',
    apagada.length === 3 && apagada.every((o) => o.tipo === 'apagar'),
    JSON.stringify(apagada.map((o) => `${o.tipo} ${chaveDe(o.caminho)}`)));

  const soUmCaderno = planejar(naNuvem, comoDesejado([{ ...pastas[0], notebooks: [{ id: 'n1', name: 'Caderno 1 renomeado' }] }]));
  ok('renomear um caderno e tirar o outro: uma gravação e uma exclusão',
    soUmCaderno.filter((o) => o.tipo === 'gravar').length === 1 && soUmCaderno.filter((o) => o.tipo === 'apagar').length === 1,
    JSON.stringify(soUmCaderno.map((o) => `${o.tipo} ${chaveDe(o.caminho)}`)));
}

console.log('\n--- a promessa de não perder edição ---');
{
  const ordem = [];
  const sinc = criarSincronizador(async (estado) => {
    ordem.push(`inicio:${estado}`);
    await espera(30);
    ordem.push(`fim:${estado}`);
  }, () => {}, 5);

  sinc.enfileirar('A');
  await espera(15);        // o envio de A já começou
  sinc.enfileirar('B');    // chega no meio do envio de A
  sinc.enfileirar('C');    // e logo depois a versão mais nova
  await espera(120);

  let sobrepostos = false;
  let dentro = false;
  for (const evento of ordem) {
    if (evento.startsWith('inicio:')) { if (dentro) sobrepostos = true; dentro = true; } else dentro = false;
  }
  ok('nunca há dois envios ao mesmo tempo', !sobrepostos, ordem.join(' '));
  ok('o último envio é o estado mais novo, nunca o velho',
    ordem[ordem.length - 1] === 'fim:C',
    `${ordem.join(' ')} — era aqui que a edição antiga sobrescrevia a nova`);
  ok('o estado intermediário é fundido, não enviado à parte',
    !ordem.includes('inicio:B'), ordem.join(' '));

  sinc.descartar();
}
{
  // Mudança contínua não pode adiar a gravação para sempre.
  let enviados = 0;
  const sinc = criarSincronizador(async () => { enviados += 1; }, () => {}, 20);
  const fim = Date.now() + 120;
  while (Date.now() < fim) { sinc.enfileirar(Date.now()); await espera(2); }
  await espera(60);
  ok('editando sem parar, a gravação acontece de qualquer jeito', enviados >= 2, `enviou ${enviados} vez(es)`);
  ok('e não uma gravação por tecla', enviados < 20, `enviou ${enviados} vezes`);
  sinc.descartar();
}
{
  const erros = [];
  let tentativas = 0;
  const sinc = criarSincronizador(async () => { tentativas += 1; if (tentativas === 1) throw new Error('sem permissão'); },
    (e) => erros.push(String(e.message)), 5);
  sinc.enfileirar('x');
  await espera(40);
  sinc.enfileirar('y');
  await espera(40);
  ok('uma falha avisa o app', erros.length === 1 && erros[0] === 'sem permissão');
  ok('e não mata a fila: a mudança seguinte ainda sincroniza', tentativas === 2, `tentou ${tentativas} vez(es)`);
  sinc.descartar();
}
{
  const enviados = [];
  const sinc = criarSincronizador(async (e) => { enviados.push(e); }, () => {}, 10);
  sinc.enfileirar('vai sumir');
  sinc.descartar();
  await espera(40);
  ok('descartar (saiu da conta) cancela o que estava na fila', enviados.length === 0, JSON.stringify(enviados));
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
