#!/usr/bin/env node
// Testes do motor do cronômetro (utils/relogio.ts).
//   npm run test:relogio
//
// Testa as duas promessas que estavam quebradas:
//   8. o ciclo acaba na hora que tem de acabar, mesmo com a aba em segundo plano;
//   9. o histórico recebe o tempo que o aluno estudou de verdade, não um 25 fixo.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = require('node:fs').readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename }).outputText, filename);
};
const { restamSegundos, minutosEstudados } = require('../utils/relogio.ts');

let falhas = 0;
const ok = (nome, condicao, detalhe = '') => {
  if (condicao) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}${detalhe ? `\n     ${detalhe}` : ''}`); }
};

const MIN = 60_000;
const T0 = 1_700_000_000_000; // instante qualquer, fixo, para as contas serem reprodutíveis

console.log('--- quanto falta ---');
{
  const prazo = T0 + 25 * MIN;
  ok('no começo, falta o ciclo inteiro', restamSegundos(prazo, T0) === 1500);
  ok('na metade, falta a metade', restamSegundos(prazo, T0 + 12.5 * MIN) === 750);
  ok('no fim, falta zero', restamSegundos(prazo, prazo) === 0);
  ok('passou da hora, não fica negativo', restamSegundos(prazo, prazo + 5 * MIN) === 0);
  ok('arredonda para o segundo mais próximo', restamSegundos(prazo, prazo - 1400) === 1);
}

console.log('\n--- a promessa 8: a aba em segundo plano não congela o ciclo ---');
{
  // O navegador estrangula a aba escondida: no lugar de 1 disparo por segundo, 1 por minuto.
  // No modelo antigo (decremento por disparo) é isso que acontecia:
  const prazo = T0 + 25 * MIN;
  let antigo = 1500;
  for (let minuto = 0; minuto < 25; minuto += 1) antigo -= 1; // um disparo por minuto, -1 s cada
  ok('o modelo antigo deixava 24m35s "faltando" depois de 25 minutos reais',
    antigo === 1475, `deu ${antigo}s`);

  // No modelo por prazo, o número de disparos não importa:
  ok('por prazo, 25 minutos reais = ciclo encerrado, com disparo ou sem',
    restamSegundos(prazo, T0 + 25 * MIN) === 0);
  ok('e no meio do caminho a conta bate com o relógio de parede',
    restamSegundos(prazo, T0 + 10 * MIN) === 900);

  // Disparos irregulares (aba estrangulada e depois liberada) não acumulam erro.
  const saltos = [0, 0.4, 3, 3.2, 17, 17.5, 24.9];
  const certos = saltos.every((m) => restamSegundos(prazo, T0 + m * MIN) === Math.round((25 - m) * 60));
  ok('disparos irregulares não acumulam atraso', certos);
}

console.log('\n--- a promessa 9: o histórico recebe o tempo real ---');
{
  ok('bloco de 50 minutos registra 50, não 25',
    minutosEstudados(0, T0, T0 + 50 * MIN) === 50,
    `deu ${minutosEstudados(0, T0, T0 + 50 * MIN)} — era este 25 fixo que corrompia o RITMO`);
  ok('bloco de 25 continua registrando 25', minutosEstudados(0, T0, T0 + 25 * MIN) === 25);
  ok('quebra-inércia de 5 registra 5', minutosEstudados(0, T0, T0 + 5 * MIN) === 5);
  ok('bloco de 90 registra 90', minutosEstudados(0, T0, T0 + 90 * MIN) === 90);
}
{
  // Pausar e voltar: o tempo parado não conta, o tempo rodando sim.
  // 20 min rodando, pausa, mais 30 min rodando = 50.
  ok('pausa no meio: soma só o tempo que o relógio rodou',
    minutosEstudados(20 * MIN, T0, T0 + 30 * MIN) === 50);
  ok('relógio parado (ligadoDesde = 0) conta só o acumulado',
    minutosEstudados(37 * MIN, 0, T0 + 99 * MIN) === 37,
    'o instante "agora" não pode entrar quando o relógio está parado');
  ok('três trechos somam certo', minutosEstudados(10 * MIN + 15 * MIN, T0, T0 + 25 * MIN) === 50);
}
{
  ok('uma sessão que acabou nunca vale zero no histórico',
    minutosEstudados(0, T0, T0 + 900) === 1,
    'arredondar 15 segundos para baixo apagaria a sessão do histórico, e com ela o dia do RITMO');
  ok('relógio adiantado (horário do sistema mudou) não vira tempo negativo',
    minutosEstudados(0, T0 + 10 * MIN, T0) === 1);
  ok('arredonda para o minuto mais próximo', minutosEstudados(0, T0, T0 + 25.6 * MIN) === 26);
}

console.log('\n--- as duas juntas, como acontece no app ---');
{
  // O aluno põe 50 minutos, começa, vai para outra aba no minuto 5 e só volta no minuto 52.
  const prazo = T0 + 50 * MIN;
  const voltou = T0 + 52 * MIN;
  ok('ao voltar, o ciclo aparece encerrado', restamSegundos(prazo, voltou) === 0);
  ok('e o histórico recebe os 50 minutos do bloco',
    minutosEstudados(0, T0, prazo) === 50);
  // A conferência só roda quando a aba volta. Sem teto, o atraso da percepção vira estudo:
  // 2 minutos viram 52, e uma tampa fechada a noite inteira viraria oito horas.
  ok('sem teto, o atraso da percepção entra como estudo (é o motivo do teto existir)',
    minutosEstudados(0, T0, voltou) === 52);
  ok('com o teto do bloco, um bloco de 50 registra 50 mesmo percebido 2 minutos depois',
    minutosEstudados(0, T0, voltou, 50 * MIN) === 50,
    `deu ${minutosEstudados(0, T0, voltou, 50 * MIN)}`);
  ok('tampa fechada a noite inteira não vira oito horas de estudo',
    minutosEstudados(0, T0, T0 + 8 * 60 * MIN, 50 * MIN) === 50,
    `deu ${minutosEstudados(0, T0, T0 + 8 * 60 * MIN, 50 * MIN)} minutos`);
  ok('o teto não corta quem acabou antes do prazo',
    minutosEstudados(0, T0, T0 + 30 * MIN, 50 * MIN) === 30);
  ok('pausa + teto: o teto é o bloco, não o trecho',
    minutosEstudados(20 * MIN, T0, T0 + 30 * MIN, 50 * MIN) === 50);
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
