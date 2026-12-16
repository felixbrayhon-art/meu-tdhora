#!/usr/bin/env node
// Testes do filtro de questões geradas (utils/questoesUsaveis.ts).
//   npm run test:questoes
//
// A promessa: nenhuma questão boa é jogada fora por notação (gabarito em letra, alternativa
// numerada pelo modelo), e nenhuma questão quebrada passa — nem em silêncio: todo descarte
// aparece no console com o motivo.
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

const { normalizeQuestion, motivoDescarte, isUsableQuestion, questoesUsaveis, semPrefixoDeLetra } = require('../utils/questoesUsaveis.ts');

const cinco = ['Alfa', 'Beta', 'Gama', 'Delta', 'Épsilon'];
const boa = (extra = {}) => ({ question: 'Qual é a capital?', options: [...cinco], correctAnswer: 2, ...extra });

console.log('--- o que é notação vira índice, não descarte ---');
ok('gabarito em letra maiúscula vira índice', normalizeQuestion(boa({ correctAnswer: 'C' })).correctAnswer === 2);
ok('gabarito em letra minúscula também', normalizeQuestion(boa({ correctAnswer: 'a' })).correctAnswer === 0);
ok('gabarito entre parênteses também', normalizeQuestion(boa({ correctAnswer: '(E)' })).correctAnswer === 4);
ok('gabarito como texto numérico vira número', normalizeQuestion(boa({ correctAnswer: '3' })).correctAnswer === 3);
ok('alternativa numerada pelo modelo perde o prefixo',
  normalizeQuestion(boa({ options: ['A) Alfa', 'B) Beta', 'C) Gama', 'D) Delta', 'E) Épsilon'] })).options[0] === 'Alfa');
ok('prefixo com ponto e com traço também', semPrefixoDeLetra('b. Beta') === 'Beta' && semPrefixoDeLetra('c - Gama') === 'Gama');
ok('palavra que começa com letra de alternativa fica inteira', semPrefixoDeLetra('E-mail do servidor') === 'E-mail do servidor');
ok('"A pena é de reclusão" não perde o "A"', semPrefixoDeLetra('A pena é de reclusão') === 'A pena é de reclusão');
ok('questão já normalizada não muda', normalizeQuestion(boa()).correctAnswer === 2);

console.log('\n--- o que é conteúdo continua reprovando, com motivo ---');
ok('enunciado vazio', motivoDescarte(boa({ question: '   ' })) === 'enunciado vazio');
ok('quatro alternativas', motivoDescarte(boa({ options: cinco.slice(0, 4) })) === '4 alternativas (precisa de 5)');
ok('alternativa vazia', motivoDescarte(boa({ options: ['Alfa', ' ', 'Gama', 'Delta', 'Épsilon'] })) === 'alternativa vazia');
ok('alternativas repetidas (acento e caixa não salvam)',
  motivoDescarte(boa({ options: ['Alfa', 'ALFA', 'Gama', 'Delta', 'Épsilon'] })) === 'alternativas repetidas');
ok('gabarito fora da faixa', motivoDescarte(boa({ correctAnswer: 7 })) === 'gabarito fora da faixa');
ok('gabarito ausente', motivoDescarte(boa({ correctAnswer: undefined })) === 'gabarito fora da faixa');
ok('questão boa não tem motivo', motivoDescarte(boa()) === null && isUsableQuestion(boa()));
ok('nulo não derruba o filtro', motivoDescarte(null) === 'enunciado vazio');

console.log('\n--- o lote inteiro ---');
const avisos = [];
const warnOriginal = console.warn;
console.warn = (...args) => avisos.push(args.map(String).join(' '));
const lote = questoesUsaveis([
  boa({ correctAnswer: 'C' }),                     // só notação: passa
  boa({ options: ['A) Alfa', 'B) Beta', 'C) Gama', 'D) Delta', 'E) Épsilon'], correctAnswer: 'B' }), // idem
  boa({ options: cinco.slice(0, 4) }),             // conteúdo: cai
  null,                                            // cai
], 'teste');
console.warn = warnOriginal;
ok('o que era só notação sobrevive', lote.length === 2, `sobraram ${lote.length}`);
ok('o gabarito traduzido continua certo', lote[0].correctAnswer === 2 && lote[1].correctAnswer === 1);
ok('o prefixo saiu das alternativas', lote[1].options[4] === 'Épsilon');
ok('o descarte aparece no console com o motivo',
  avisos.length === 1 && avisos[0].includes('2 de 4 descartadas (teste)'), avisos.join(' | '));
ok('lote vazio não avisa nada', questoesUsaveis([], 'teste').length === 0);
ok('entrada que não é lista não quebra', questoesUsaveis(undefined, 'teste').length === 0);

console.log(falhas === 0 ? '\nQUESTOES_OK — notação é traduzida, conteúdo quebrado é descartado com motivo.' : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 1 - 1 : 1);
