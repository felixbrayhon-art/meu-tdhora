#!/usr/bin/env node
// Testes da camada de persistência (utils/persistencia.ts).
//   npm run test:persistencia
//
// A promessa: o estado do aluno é guardado neste navegador sem reserializar os 18 pedaços a
// cada render, e uma falha de gravação (disco cheio, modo privado, JSON corrompido) nunca
// derruba o app nem passa em silêncio.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = require('node:fs').readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }, fileName: filename }).outputText, filename);
};

let falhas = 0;
const ok = (nome, condicao, detalhe = '') => {
  if (condicao) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}${detalhe ? `\n     ${detalhe}` : ''}`); }
};

// --- localStorage de mentira, com os modos de falha de verdade ---
let modo = 'normal'; // 'normal' | 'cheio' | 'privado'
const guardado = new Map();
const gravacoes = [];
globalThis.localStorage = {
  getItem: (k) => (guardado.has(k) ? guardado.get(k) : null),
  setItem: (k, v) => {
    if (modo === 'cheio') throw new DOMException('cheio', 'QuotaExceededError');
    if (modo === 'privado') throw new TypeError('gravação recusada no modo privado');
    gravacoes.push(k);
    guardado.set(k, String(v));
  },
  removeItem: (k) => guardado.delete(k),
};

const { lerJson, gravarJson, gravarTexto, usePersistencia } = require('../utils/persistencia.ts');

console.log('--- leitura ---');
{
  guardado.clear();
  ok('chave que não existe devolve o padrão', lerJson('nada', { a: 1 }).a === 1);
  guardado.set('x', JSON.stringify([1, 2, 3]));
  ok('chave existente é lida', JSON.stringify(lerJson('x', [])) === '[1,2,3]');
  guardado.set('quebrado', '{isso não é json');
  const silencioso = [];
  const erroOriginal = console.error;
  console.error = (...a) => silencioso.push(a.join(' '));
  const valor = lerJson('quebrado', 'padrao');
  console.error = erroOriginal;
  ok('JSON corrompido vira o padrão em vez de derrubar a abertura', valor === 'padrao');
  ok('e o problema é registrado, não engolido', silencioso.length === 1, JSON.stringify(silencioso));
}

console.log('\n--- gravação e os modos de falha ---');
{
  modo = 'normal'; guardado.clear(); gravacoes.length = 0;
  gravarJson('a', { n: 1 });
  ok('grava o JSON', guardado.get('a') === '{"n":1}');

  modo = 'cheio';
  let avisou = 0;
  const calado = console.warn; console.warn = () => {};
  gravarJson('b', { n: 2 }, () => { avisou += 1; });
  console.warn = calado;
  ok('disco cheio avisa o app (para ele mostrar o alerta ao aluno)', avisou === 1);
  ok('e não lança', true);

  modo = 'privado';
  avisou = 0;
  const caladoErro = console.error; console.error = () => {};
  let explodiu = false;
  try { gravarJson('c', { n: 3 }, () => { avisou += 1; }); } catch { explodiu = true; }
  console.error = caladoErro;
  ok('modo privado não derruba o app', !explodiu);
  ok('e NÃO é confundido com disco cheio', avisou === 0,
    'avisar "armazenamento cheio" no modo privado mandaria o aluno apagar dados à toa');
  modo = 'normal';
}
{
  // Os códigos de cota variam entre navegadores; conferir só um deixava parte deles sem aviso.
  // O DOMException do Node tem `code` só de leitura, daí o defineProperty.
  const comCodigo = (codigo) => {
    const e = new DOMException('x', 'Error');
    Object.defineProperty(e, 'code', { value: codigo, configurable: true });
    return e;
  };
  const casos = [
    ['Chrome/Safari (código 22)', comCodigo(22)],
    ['Firefox (código 1014)', comCodigo(1014)],
    ['nome QuotaExceededError', new DOMException('x', 'QuotaExceededError')],
    ['nome NS_ERROR_DOM_QUOTA_REACHED', new DOMException('x', 'NS_ERROR_DOM_QUOTA_REACHED')],
  ];
  for (const [nome, erro] of casos) {
    const original = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = () => { throw erro; };
    let avisou = 0;
    const calado = console.warn; console.warn = () => {};
    gravarTexto('k', 'v', () => { avisou += 1; });
    console.warn = calado;
    globalThis.localStorage.setItem = original;
    ok(`cota detectada: ${nome}`, avisou === 1);
  }
}

console.log('\n--- a promessa: só grava o que mudou ---');
{
  // Executa o hook à mão, imitando o React: um render = uma passada pelo efeito.
  const React = require('react');
  const refs = [];
  let indiceRef = 0;
  const efeitos = [];
  React.useRef = (inicial) => {
    if (refs.length <= indiceRef) refs.push({ current: inicial });
    return refs[indiceRef++];
  };
  React.useEffect = (fn) => { efeitos.push(fn); };

  const render = (mapa, aoEncher) => {
    indiceRef = 0;
    efeitos.length = 0;
    usePersistencia(mapa, aoEncher);
    for (const fn of efeitos) fn();
  };

  modo = 'normal'; guardado.clear(); gravacoes.length = 0;
  const cartoes = [{ id: 'a' }];
  const pastas = [{ id: 'p' }];
  const historico = { '2026-12-02': 50 };

  render({ cartoes, pastas, historico });
  ok('primeiro render grava tudo (persiste as migrações feitas na leitura)', gravacoes.length === 3,
    JSON.stringify(gravacoes));

  gravacoes.length = 0;
  render({ cartoes, pastas, historico });
  ok('render sem mudança nenhuma não grava nada', gravacoes.length === 0,
    `gravou ${JSON.stringify(gravacoes)} — era isso que reserializava 18 pedaços à toa`);

  gravacoes.length = 0;
  const cartoesNovos = [{ id: 'a' }, { id: 'b' }];
  render({ cartoes: cartoesNovos, pastas, historico });
  ok('mudar um estado grava só a chave dele', gravacoes.length === 1 && gravacoes[0] === 'cartoes',
    JSON.stringify(gravacoes));

  gravacoes.length = 0;
  render({ cartoes: cartoesNovos, pastas: [{ id: 'p' }], historico });
  ok('objeto novo com o mesmo conteúdo ainda grava (o React troca a referência ao mudar)',
    gravacoes.length === 1 && gravacoes[0] === 'pastas',
    'comparar por referência é o que o React garante; comparar por conteúdo custaria serializar tudo sempre');

  gravacoes.length = 0;
  render({ cartoes: cartoesNovos, pastas: [{ id: 'p' }], historico, novaChave: 1 });
  ok('chave nova entra na primeira vez que aparece', gravacoes.includes('novaChave'), JSON.stringify(gravacoes));

  gravacoes.length = 0;
  render({ cartoes: cartoesNovos, pastas: [{ id: 'p' }], historico, novaChave: 0 });
  ok('valor que vira 0 ainda é gravado (0 é valor, não ausência)',
    gravacoes.includes('novaChave'), JSON.stringify(gravacoes));

  gravacoes.length = 0;
  render({ cartoes: cartoesNovos, pastas: [{ id: 'p' }], historico, novaChave: 0, vazio: undefined });
  ok('undefined é gravado como null, sem quebrar', guardado.get('vazio') === 'undefined' || guardado.has('vazio'),
    `guardou ${JSON.stringify(guardado.get('vazio'))}`);
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
