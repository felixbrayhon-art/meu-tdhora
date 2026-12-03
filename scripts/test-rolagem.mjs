#!/usr/bin/env node
// Testes da rolagem (utils/rolagem.ts).
//   npm run test:rolagem
//
// A promessa: "Voltar ao Topo" rola a caixa onde o app de fato rola, voltar de
// uma subtela devolve o aluno onde ele parou, e a roda do mouse em cima do
// mascote deixa de ser uma zona morta.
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

// --- DOM de mentira, só com o que a rolagem usa ---
const criarElemento = (opcoes = {}) => {
  const el = {
    scrollTop: 0, scrollHeight: 0, clientHeight: 0,
    parentElement: null, ouvintes: {},
    __overflowY: opcoes.overflowY ?? 'visible',
    addEventListener(tipo, fn) { (this.ouvintes[tipo] ||= []).push(fn); },
    removeEventListener(tipo, fn) { this.ouvintes[tipo] = (this.ouvintes[tipo] || []).filter((f) => f !== fn); },
    scrollTo(opt) { this.scrollTop = typeof opt === 'number' ? opt : opt.top; this.__ultimoBehavior = opt?.behavior; },
    ...opcoes,
  };
  return el;
};

let area = null;
let menosMovimento = false;
globalThis.document = { querySelector: (sel) => (sel === '[data-main-scroll]' ? area : null) };
globalThis.window = { matchMedia: () => ({ matches: menosMovimento }) };
globalThis.getComputedStyle = (el) => ({ overflowY: el.__overflowY });

const { irAoTopo, areaPrincipal, criarMemoriaDeRolagem, repassarRodaParaOApp, SELETOR_AREA_PRINCIPAL } = require('../utils/rolagem.ts');

console.log('--- onde o app rola ---');
{
  area = criarElemento({ scrollTop: 900, scrollHeight: 4000, clientHeight: 700 });
  ok('acha a caixa pela marca data-main-scroll', areaPrincipal() === area);
  ok('e a marca é a que o App.tsx escreve', SELETOR_AREA_PRINCIPAL === '[data-main-scroll]');
  irAoTopo();
  ok('"Voltar ao Topo" leva a caixa ao topo (antes era window.scrollTo, que nunca mexeu em nada)',
    area.scrollTop === 0);
  ok('e rola suave por padrão', area.__ultimoBehavior === 'smooth');

  menosMovimento = true;
  area.scrollTop = 500;
  irAoTopo();
  ok('quem pediu menos movimento no sistema vai direto, sem animação', area.__ultimoBehavior === 'auto');
  menosMovimento = false;

  area = null;
  let explodiu = false;
  try { irAoTopo(); } catch { explodiu = true; }
  ok('sem a caixa na tela, não quebra', !explodiu);
}

console.log('\n--- lembrar onde cada tela estava ---');
{
  const m = criarMemoriaDeRolagem();
  ok('tela nunca vista abre no topo', m.mudarPara('FLASHCARDS') === 0);
  m.guardar(1840);                                   // o aluno rolou a lista
  ok('abrir a pasta começa no topo dela', m.mudarPara('FLASHCARDS|pasta-7') === 0);
  ok('voltar para a lista cai onde ele parou, não no topo', m.mudarPara('FLASHCARDS') === 1840,
    'este é o bug: antes zerava sempre e o aluno perdia o fio');
}
{
  const m = criarMemoriaDeRolagem();
  m.mudarPara('A');
  m.guardar(300);
  m.guardar(640);           // rolou mais
  m.mudarPara('B');
  ok('a última posição guardada é a que volta', m.mudarPara('A') === 640);
  ok('cada tela guarda a sua, sem herdar a da outra', m.mudarPara('B') === 0);
}
{
  // O caso que fez a correção falhar no app: ao trocar de tela o navegador
  // apara o scroll para caber no conteúdo novo e dispara um evento de
  // rolagem com 0. Ele chega DEPOIS da troca de chave, então tem de contar
  // para a tela nova, não apagar a posição da antiga.
  const m = criarMemoriaDeRolagem();
  m.mudarPara('A');
  m.guardar(120);
  m.mudarPara('B');
  m.guardar(0);             // o apare do navegador, já na tela B
  ok('o apare do navegador não apaga a posição da tela que ficou para trás',
    m.mudarPara('A') === 120,
    'era exatamente isto que devolvia o aluno ao topo');
}
{
  const m = criarMemoriaDeRolagem();
  m.mudarPara('A');
  m.guardar(500);
  ok('render repetido com a mesma chave devolve a mesma posição', m.mudarPara('A') === 500);
}
{
  const m = criarMemoriaDeRolagem();
  m.mudarPara('A');
  m.guardar(250);
  m.esquecer('A');
  ok('esquecer uma tela apaga a posição dela', m.mudarPara('A') === 0);
}

console.log('\n--- a zona morta do mascote ---');
{
  area = criarElemento({ scrollTop: 100, scrollHeight: 4000, clientHeight: 700 });
  const canto = criarElemento();
  const pai = criarElemento();
  canto.parentElement = pai;
  const boneco = criarElemento();
  boneco.parentElement = canto;

  repassarRodaParaOApp(canto);
  const rodar = (alvo, deltaY) => {
    let impedido = false;
    const ev = { target: alvo, deltaY, defaultPrevented: false, preventDefault: () => { impedido = true; } };
    canto.ouvintes.wheel.forEach((fn) => fn(ev));
    return impedido;
  };

  const impedido = rodar(boneco, 120);
  ok('rolar em cima do mascote agora rola o conteúdo do app', area.scrollTop === 220,
    `scrollTop ficou ${area.scrollTop}`);
  ok('e o evento é consumido, para o navegador não tentar rolar a janela (que não rola)', impedido);

  rodar(boneco, -80);
  ok('rolar para cima também', area.scrollTop === 140);

  rodar(boneco, 0);
  ok('roda parada não faz nada', area.scrollTop === 140);
}
{
  // A conversa do mascote tem rolagem própria: ela tem de ganhar do repasse
  // enquanto ainda tiver para onde ir, senão o aluno não lê o histórico.
  area = criarElemento({ scrollTop: 100, scrollHeight: 4000, clientHeight: 700 });
  const canto = criarElemento();
  canto.parentElement = criarElemento();
  const conversa = criarElemento({ overflowY: 'auto', scrollHeight: 1000, clientHeight: 300, scrollTop: 0 });
  conversa.parentElement = canto;
  const linha = criarElemento();
  linha.parentElement = conversa;

  repassarRodaParaOApp(canto);
  const rodar = (alvo, deltaY) => canto.ouvintes.wheel.forEach((fn) => fn({ target: alvo, deltaY, defaultPrevented: false, preventDefault() {} }));

  rodar(linha, 120);
  ok('a conversa do mascote fica com a roda enquanto tem para onde rolar', area.scrollTop === 100,
    `o app rolou para ${area.scrollTop} e roubou a rolagem da conversa`);

  conversa.scrollTop = 700; // no fim
  rodar(linha, 120);
  ok('no fim da conversa, a roda passa para o app', area.scrollTop === 220);

  conversa.scrollTop = 0;   // no começo
  rodar(linha, -120);
  ok('no começo da conversa, rolar para cima passa para o app', area.scrollTop === 100);
}
{
  area = criarElemento({ scrollTop: 50, scrollHeight: 4000, clientHeight: 700 });
  const canto = criarElemento();
  canto.parentElement = criarElemento();
  const soltar = repassarRodaParaOApp(canto);
  soltar();
  ok('soltar remove o ouvinte', (canto.ouvintes.wheel || []).length === 0);
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
