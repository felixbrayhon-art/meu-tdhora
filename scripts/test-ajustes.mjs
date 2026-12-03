#!/usr/bin/env node
// Testes dos ajustes do app (utils/ajustes.ts).
//   npm run test:ajustes
//
// A promessa: nenhum valor guardado em disco consegue deixar o app ilegível ou
// quebrar justamente a tela onde o aluno iria consertar as coisas.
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

const { sanear, aplicarNaPagina, emPorcento, PADRAO, MIN_ESCALA, MAX_ESCALA, MIN_FOCO, MAX_FOCO } = require('../utils/ajustes.ts');

console.log('--- nada vindo do disco derruba a tela ---');
ok('sem nada guardado, vêm os padrões', JSON.stringify(sanear(undefined)) === JSON.stringify(PADRAO));
ok('null vira padrão', JSON.stringify(sanear(null)) === JSON.stringify(PADRAO));
ok('texto no lugar do objeto vira padrão', JSON.stringify(sanear('qualquer coisa')) === JSON.stringify(PADRAO));
ok('campo de outro tipo cai no padrão daquele campo', sanear({ modoEscuro: 'sim' }).modoEscuro === PADRAO.modoEscuro);
ok('campo desconhecido é ignorado', sanear({ coisaAntiga: 42 }).escalaDaAula === 1);

console.log('\n--- os limites do tamanho do texto ---');
ok('escala gigante é aparada no teto', sanear({ escalaDaAula: 12 }).escalaDaAula === MAX_ESCALA);
ok('escala minúscula é aparada no piso', sanear({ escalaDaAula: 0.1 }).escalaDaAula === MIN_ESCALA);
ok('escala zero não passa (deixaria a aula invisível)', sanear({ escalaDaAula: 0 }).escalaDaAula === MIN_ESCALA);
ok('escala negativa não passa', sanear({ escalaDaAula: -3 }).escalaDaAula === MIN_ESCALA);
ok('NaN vira o padrão', sanear({ escalaDaAula: NaN }).escalaDaAula === 1);
// Infinity não é uma medida que alguém quis: cair no padrão é mais honesto
// do que fingir que o aluno pediu o tamanho máximo.
ok('Infinity vira o padrão, não o teto', sanear({ escalaDaAula: Infinity }).escalaDaAula === PADRAO.escalaDaAula);
ok('número em texto é aceito', sanear({ escalaDaAula: '1.2' }).escalaDaAula === 1.2);
ok('valor válido passa intacto', sanear({ escalaDaAula: 1.25 }).escalaDaAula === 1.25);

console.log('\n--- minutos de foco ---');
ok('minutos viram inteiro', sanear({ minutosDeFoco: 25.7 }).minutosDeFoco === 26);
ok('minutos acima do teto são aparados', sanear({ minutosDeFoco: 600 }).minutosDeFoco === MAX_FOCO);
ok('minutos abaixo do piso são aparados', sanear({ minutosDeFoco: 1 }).minutosDeFoco === MIN_FOCO);
ok('zero minutos não passa (bloco que acaba antes de começar)', sanear({ minutosDeFoco: 0 }).minutosDeFoco === MIN_FOCO);

console.log('\n--- o que o CSS recebe ---');
{
  const escrito = {};
  const raiz = { style: { setProperty: (k, v) => { escrito[k] = v; } } };
  aplicarNaPagina(sanear({ escalaDaAula: 1.3, linhasFolgadas: true }), raiz);
  ok('a escala vai para a variável que o zoom usa', escrito['--aula-escala'] === '1.3', JSON.stringify(escrito));
  ok('linhas folgadas mudam a altura da linha', escrito['--aula-altura-linha'] === '1.9');

  const escrito2 = {};
  aplicarNaPagina(sanear({ linhasFolgadas: false }), { style: { setProperty: (k, v) => { escrito2[k] = v; } } });
  ok('sem folga, volta à altura normal', escrito2['--aula-altura-linha'] === '1.6');
}
{
  // Um valor absurdo no disco não pode virar um zoom absurdo na página.
  const escrito = {};
  aplicarNaPagina(sanear({ escalaDaAula: 99 }), { style: { setProperty: (k, v) => { escrito[k] = v; } } });
  ok('escala absurda no disco chega ao CSS já aparada', escrito['--aula-escala'] === String(MAX_ESCALA));
}

console.log('\n--- como o tamanho aparece para quem lê ---');
ok('1 é 100%', emPorcento(1) === '100%');
ok('1,15 é 115%', emPorcento(1.15) === '115%');
ok('arredonda em vez de mostrar dízima', emPorcento(1.0500000000000003) === '105%');

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
