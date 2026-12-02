#!/usr/bin/env node
// Testes do ritmo de desenho do mascote (utils/ritmoDoMascote.ts).
//   npm run test:ritmo-mascote
//
// A promessa: o boneco em repouso é redesenhado 10 vezes por segundo em vez de
// 60, e nada do que se mexe rápido perde um quadro por causa disso.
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

const { deveDesenhar, estaAgitado, POSES_AGITADAS, MS_REPOUSO, MS_ASSENTANDO } = require('../utils/ritmoDoMascote.ts');

const repouso = (extra = {}) => ({ pose: 'parado', alarme: false, assentandoAte: 0, ultimoDesenho: 0, ...extra });

console.log('--- o primeiro quadro ---');
{
  ok('o primeiro quadro sempre é desenhado (é ele que põe o boneco na pose)',
    deveDesenhar(repouso(), 1000));
  ok('e com ele o boneco não fica preso na montagem',
    deveDesenhar(repouso({ ultimoDesenho: 0 }), 0));
}

console.log('\n--- em repouso: 10 quadros por segundo ---');
{
  const e = repouso({ ultimoDesenho: 1000 });
  ok('16 ms depois do último (o quadro seguinte a 60fps) é salteado', !deveDesenhar(e, 1016));
  ok('50 ms depois ainda é salteado', !deveDesenhar(e, 1050));
  ok('99 ms depois ainda é salteado', !deveDesenhar(e, 1099));
  ok('100 ms depois é desenhado', deveDesenhar(e, 1100));
  ok('muito depois também (aba que volta do fundo não fica parada)', deveDesenhar(e, 9000));
}
{
  // Conta quantos quadros de 60fps sobrevivem num segundo de repouso.
  let ultimoDesenho = 0, desenhados = 0;
  for (let i = 0; i < 60; i++) {
    const ms = 1000 + i * (1000 / 60);
    if (deveDesenhar(repouso({ ultimoDesenho }), ms)) { desenhados += 1; ultimoDesenho = ms; }
  }
  ok('um segundo de repouso vira 10 ou 11 desenhos, não 60', desenhados === 10 || desenhados === 11,
    `desenhou ${desenhados}`);
  ok('e isso é uma queda de pelo menos 80% das escritas no DOM', desenhados <= 12,
    `${desenhados} de 60 = ${Math.round((desenhados / 60) * 100)}%`);
}

console.log('\n--- o que não pode perder quadro ---');
{
  for (const pose of ['andando', 'voltando', 'dancando', 'festejando', 'tchau']) {
    ok(`${pose} desenha todo quadro`, deveDesenhar(repouso({ pose, ultimoDesenho: 1000 }), 1001),
      'caminhar e dançar mexem rápido demais para 10 quadros por segundo');
  }
  ok('o tremor do alarme (6,7 Hz) desenha todo quadro, em qualquer pose',
    deveDesenhar(repouso({ alarme: true, ultimoDesenho: 1000 }), 1001));
  ok('e o alarme vale até dormindo, que é quando ele toca',
    deveDesenhar(repouso({ pose: 'dormindo', alarme: true, ultimoDesenho: 1000 }), 1001));
}
{
  // A lista de agitadas é fechada de propósito: quem não está nela respira.
  const emRepouso = ['parado', 'estudando', 'lendo', 'dormindo', 'distraido-olhar', 'distraido-maos', 'distraido-pes'];
  for (const pose of emRepouso) {
    ok(`${pose} é tratada como repouso`, !POSES_AGITADAS.has(pose) && !deveDesenhar(repouso({ pose, ultimoDesenho: 1000 }), 1016));
  }
}

console.log('\n--- a janela depois de trocar de pose ---');
{
  // Trocar de pose interpola os braços; a 10 quadros por segundo a troca
  // apareceria aos trancos, então a janela volta a 60.
  const trocou = repouso({ assentandoAte: 1000 + MS_ASSENTANDO, ultimoDesenho: 1000 });
  ok('logo depois da troca volta a desenhar todo quadro', deveDesenhar(trocou, 1016));
  ok('no meio da janela ainda está a 60', deveDesenhar(trocou, 1300));
  ok('terminada a janela volta ao repouso', !deveDesenhar({ ...trocou, ultimoDesenho: 1490 }, 1501),
    'passado o assentamento, 11 ms depois do último desenho tem de ser salteado');
  ok('a janela dura meio segundo', MS_ASSENTANDO === 500);
}

console.log('\n--- as constantes que o laço promete ---');
{
  ok('o passo de repouso é 100 ms', MS_REPOUSO === 100);
  ok('estaAgitado e deveDesenhar concordam no caso agitado',
    estaAgitado(repouso({ pose: 'andando' }), 0) && deveDesenhar(repouso({ pose: 'andando', ultimoDesenho: 1 }), 2));
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
