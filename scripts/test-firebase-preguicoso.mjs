#!/usr/bin/env node
// Testes do carregador preguiçoso do Firebase (src/lib/firebaseLazy.ts).
//   npm run test:firebase-lazy
//
// O risco desta mudança não é o pacote ficar menor — é quem TEM conta abrir o app deslogado.
// O sinalizador `focus_ja_entrou` é o que evita isso: ele diz "este navegador já entrou alguma
// vez", e é só por causa dele que o app sabe que precisa carregar o SDK para restaurar a sessão.
//
// Regra que estes testes travam: o sinalizador é uma DICA DE DESEMPENHO, nunca uma decisão de
// autenticação. Quem diz se há sessão é sempre o `onAuthStateChanged` do Firebase.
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

// localStorage de mentira, com a opção de simular o modo privado (que lança ao gravar).
let privado = false;
const guardado = new Map();
globalThis.localStorage = {
  getItem: (k) => (guardado.has(k) ? guardado.get(k) : null),
  setItem: (k, v) => { if (privado) throw new Error('modo privado'); guardado.set(k, String(v)); },
  removeItem: (k) => { if (privado) throw new Error('modo privado'); guardado.delete(k); },
};

// Conta quantas vezes o SDK seria baixado.
let baixadas = 0;
let falharNaCarga = false;
const sdkFalso = { auth: { currentUser: null }, db: {}, onAuthStateChanged: () => () => {} };

const lazy = require('../src/lib/firebaseLazy.ts');
// Troca o import() real por um contador. O módulo transpilado para CommonJS resolve o
// `import('./firebase')` por require, então interceptamos pelo cache.
const alvo = require.resolve('../src/lib/firebase.ts');
Object.defineProperty(require.cache, alvo, {
  configurable: true,
  get() { baixadas += 1; if (falharNaCarga) throw new Error('rede caiu'); return { id: alvo, exports: sdkFalso, loaded: true }; },
  set() {},
});

console.log('--- o sinalizador ---');
{
  guardado.clear();
  ok('navegador novo: nunca entrou', lazy.jaEntrouAlgumaVez() === false);
  lazy.lembrarQueEntrou();
  ok('depois de entrar, fica registrado', lazy.jaEntrouAlgumaVez() === true);
  ok('e é um valor simples, sem nada do aluno dentro', guardado.get('focus_ja_entrou') === '1',
    `guardou ${JSON.stringify(guardado.get('focus_ja_entrou'))}`);
  lazy.esquecerQueEntrou();
  ok('ao sair, deixa de ser registrado', lazy.jaEntrouAlgumaVez() === false);
}
{
  privado = true;
  guardado.clear();
  let explodiu = false;
  try { lazy.lembrarQueEntrou(); lazy.esquecerQueEntrou(); } catch { explodiu = true; }
  ok('modo privado (gravar lança) não derruba o app', !explodiu);
  ok('e nesse caso ele só assume que ninguém entrou', lazy.jaEntrouAlgumaVez() === false);
  privado = false;
}

console.log('\n--- a promessa: quem nunca entrou não baixa o SDK ---');
{
  guardado.clear();
  baixadas = 0;
  const token = await lazy.tokenDoAluno();
  ok('sem sinalizador, pedir o token devolve null', token === null);
  ok('e NÃO baixa o SDK', baixadas === 0,
    `baixou ${baixadas} vez(es) — são 614 KB que o aluno sem conta não precisa interpretar`);
}
{
  guardado.clear();
  lazy.lembrarQueEntrou();
  baixadas = 0;
  sdkFalso.auth.currentUser = { getIdToken: async () => 'token-de-teste' };
  const token = await lazy.tokenDoAluno();
  ok('com sinalizador, o token vem', token === 'token-de-teste');
  ok('e o SDK é baixado', baixadas >= 1);
  sdkFalso.auth.currentUser = null;
}
{
  // Sinalizador ligado mas sessão expirada: o token é null e o app segue como visitante.
  guardado.clear();
  lazy.lembrarQueEntrou();
  sdkFalso.auth.currentUser = null;
  const token = await lazy.tokenDoAluno();
  ok('sinalizador ligado com sessão expirada devolve null, sem quebrar', token === null,
    'é por isso que o sinalizador não pode decidir autenticação: ele só diz que já houve conta aqui');
}

console.log('\n--- o estado síncrono que o geminiService consulta ---');
{
  lazy.marcarSessao(false);
  ok('começa sem sessão', lazy.temSessaoAgora() === false);
  lazy.marcarSessao(true);
  ok('o App avisa quando entra', lazy.temSessaoAgora() === true);
  lazy.marcarSessao(false);
  ok('e quando sai', lazy.temSessaoAgora() === false);
  guardado.clear();
  lazy.lembrarQueEntrou();
  ok('o sinalizador NÃO é o mesmo que ter sessão aberta agora',
    lazy.jaEntrouAlgumaVez() === true && lazy.temSessaoAgora() === false,
    'confundir os dois faria o app achar que o aluno está logado só porque já logou um dia');
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
