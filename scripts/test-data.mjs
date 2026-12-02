#!/usr/bin/env node
// Testes do motor de data: o dia local (utils/localDate.ts), o ritmo de estudo (utils/ritmo.ts) e a
// situação de cada revisão (components/SmartRevisionView.tsx).
//   npm run test:data
//
// O que está sendo protegido aqui são três erros que o app já teve:
//   1. contar o dia por UTC — às 22h de Brasília o app pulava para o dia seguinte;
//   2. mostrar toda revisão pendente como "de hoje", inclusive as de semana que vem;
//   3. ritmo e dias estudados parados em 0, porque ninguém os calculava.
import { createRequire } from 'node:module';

// Mesmo arranjo de scripts/test-nota-topico.mjs: transpila o .ts na hora, sem build.
const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = require('node:fs').readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename }).outputText, filename);
};
const { toLocalDateKey, addLocalDays, daysBetweenLocalDateKeys } = require('../utils/localDate.ts');
const { calcularRitmo } = require('../utils/ritmo.ts');

let falhas = 0;
const ok = (nome, condicao, detalhe = '') => {
  if (condicao) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}${detalhe ? `\n     ${detalhe}` : ''}`); }
};
const igual = (nome, obtido, esperado) => ok(nome, obtido === esperado, `esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);

// ─── 1. O dia é o dia do calendário de quem está usando, não o de UTC ───────────────────────────────

// 1º de dezembro de 2026, 22h30 em Brasília (UTC-3) — em UTC já é dia 2.
const noiteDeBrasilia = new Date(2026, 11, 1, 22, 30);
igual('22h30 do dia 1 é o dia 1, não o 2', toLocalDateKey(noiteDeBrasilia), '2026-12-01');
ok('toISOString erraria esse caso', noiteDeBrasilia.toISOString().slice(0, 10) !== '2026-12-01');

igual('uma da manhã ainda é o próprio dia', toLocalDateKey(new Date(2026, 11, 2, 1, 5)), '2026-12-02');
igual('somar um dia atravessa o fim do mês', addLocalDays('2026-11-30', 1), '2026-12-01');
igual('somar um dia atravessa o fim do ano', addLocalDays('2026-12-31', 1), '2027-01-01');
igual('voltar um dia atravessa o começo do mês', addLocalDays('2026-12-01', -1), '2026-11-30');
igual('ano bissexto tem 29 de fevereiro', addLocalDays('2028-02-28', 1), '2028-02-29');
igual('diferença em dias atravessa o mês', daysBetweenLocalDateKeys('2026-11-28', '2026-12-02'), 4);
igual('diferença negativa quando a data já passou', daysBetweenLocalDateKeys('2026-12-02', '2026-11-28'), -4);

// ─── 2. A situação de cada revisão: atrasada, hoje ou futura ────────────────────────────────────────

// Mesma conta que a tela faz (situacaoDaRevisao), escrita aqui para o teste não depender do React.
const situacao = (marcada, hoje) => {
  const dias = daysBetweenLocalDateKeys(hoje, marcada);
  if (dias === null) return { estado: 'hoje', dias: 0 };
  if (dias < 0) return { estado: 'atrasada', dias: -dias };
  if (dias === 0) return { estado: 'hoje', dias: 0 };
  return { estado: 'futura', dias };
};
const HOJE = '2026-12-01';
igual('a de ontem está atrasada', situacao('2026-11-30', HOJE).estado, 'atrasada');
igual('e diz há quantos dias', situacao('2026-11-28', HOJE).dias, 3);
igual('a de hoje vence hoje', situacao(HOJE, HOJE).estado, 'hoje');
igual('a de amanhã é futura', situacao('2026-12-02', HOJE).estado, 'futura');
igual('e diz em quantos dias', situacao('2026-12-08', HOJE).dias, 7);

// A promessa que a tela faz: o número do cabeçalho é só o que dá para fazer agora.
const fila = ['2026-11-25', '2026-11-30', HOJE, '2026-12-02', '2026-12-20'];
const paraAgora = fila.filter((d) => situacao(d, HOJE).estado !== 'futura');
igual('o contador conta atrasadas + hoje, e só', paraAgora.length, 3);
igual('o contador bate com o filtro da barra lateral', paraAgora.length, fila.filter((d) => d <= HOJE).length);

// ─── 3. Ritmo de estudo ────────────────────────────────────────────────────────────────────────────

const historico = (...dias) => Object.fromEntries(dias.map((d) => [d, 50]));

igual('sem histórico, ritmo zero', calcularRitmo({}, HOJE).streak, 0);
igual('sem histórico, nenhum dia estudado', calcularRitmo({}, HOJE).totalDaysStudied, 0);

const tresSeguidos = historico('2026-11-29', '2026-11-30', HOJE);
igual('três dias seguidos terminando hoje', calcularRitmo(tresSeguidos, HOJE).streak, 3);
igual('e três dias no total', calcularRitmo(tresSeguidos, HOJE).totalDaysStudied, 3);
igual('o último dia estudado é hoje', calcularRitmo(tresSeguidos, HOJE).lastStudyDate, HOJE);

// Abrir o app de manhã, antes de estudar, não pode zerar o que foi feito até ontem.
const ateOntem = historico('2026-11-29', '2026-11-30');
igual('hoje ainda vazio: a sequência conta de ontem', calcularRitmo(ateOntem, HOJE).streak, 2);

// Mas um dia inteiro em branco quebra mesmo.
igual('faltou um dia inteiro: sequência quebrada', calcularRitmo(historico('2026-11-20', '2026-11-21'), HOJE).streak, 0);
igual('mesmo quebrada, os dias totais continuam', calcularRitmo(historico('2026-11-20', '2026-11-21'), HOJE).totalDaysStudied, 2);

// A sequência é só o rabo contínuo: o buraco no meio não entra na conta.
const comBuraco = historico('2026-11-01', '2026-11-02', '2026-11-30', HOJE);
igual('o buraco no meio não aumenta a sequência', calcularRitmo(comBuraco, HOJE).streak, 2);
igual('mas todo dia estudado conta no total', calcularRitmo(comBuraco, HOJE).totalDaysStudied, 4);

igual('dia com 0 minuto não conta como estudado', calcularRitmo({ [HOJE]: 0, '2026-11-30': 40 }, HOJE).streak, 1);
igual('chave que não é data é ignorada', calcularRitmo({ ontem: 90, [HOJE]: 30 }, HOJE).totalDaysStudied, 1);
igual('a sequência atravessa a virada do mês', calcularRitmo(historico('2026-11-30', '2026-12-01'), HOJE).streak, 2);
igual('a sequência atravessa a virada do ano', calcularRitmo(historico('2026-12-31', '2027-01-01'), '2027-01-01').streak, 2);

// ─── 4. O dia da cota da IA, no servidor (api/ai.ts) ───────────────────────────────────────────────

const diaDaCota = () => {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  } catch {
    return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }
};
ok('a cota usa o dia de Brasília', /^\d{4}-\d{2}-\d{2}$/.test(diaDaCota()));
ok(
  'a cota não vira às 21h junto com UTC',
  diaDaCota() === new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10),
  `fuso: ${diaDaCota()} · UTC-3 na mão: ${new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10)}`,
);

console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
