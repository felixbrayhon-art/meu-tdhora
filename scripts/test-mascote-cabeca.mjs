#!/usr/bin/env node
// Testes da cabeça do mascote (components/VoxelAvatar.tsx).
//   npm run test:mascote-cabeca
//
// Duas promessas, as duas sobre cubos que se atravessam:
//
// 1. A orelha não fica enterrada no cabelo. O CSS 3D não recorta dois cubos
//    que ocupam o mesmo espaço: ele escolhe um para pintar inteiro na frente
//    do outro. Com cabelo comprido a orelha ganhava essa disputa e aparecia
//    como um retângulo cor de pele no meio da mecha. A regra é: todo corte
//    cuja mecha lateral invade a caixa da orelha precisa estar na lista
//    CABELO_COBRE_ORELHA, e todo corte da lista precisa mesmo invadir — senão
//    a lista está escondendo orelha que aparecia bem.
//
// 2. O corte de faces em repouso mantém a face de baixo. Sem ela abre um
//    buraco embaixo do queixo (a cabeça inclina 16° só estudando) e na sola
//    do sapato (o pé gira caminhando).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename }).outputText, filename);
};

let falhas = 0;
const ok = (nome, condicao, detalhe = '') => {
  if (condicao) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}${detalhe ? `\n     ${detalhe}` : ''}`); }
};

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fonte = readFileSync(join(raiz, 'components/VoxelAvatar.tsx'), 'utf8');

// --- a caixa da orelha, lida da própria fonte ---------------------------------
const linhaOrelha = fonte.match(/B\(cabeca, (\d+), (\d+), (\d+), -(\d+), -(\d+), (\d+), cfg\.skin\)/);
if (!linhaOrelha) {
  console.error('✗ não achei a chamada que desenha a orelha humana em VoxelAvatar.tsx');
  process.exit(1);
}
const [, oW, oH, oD, oX, oY, oZ] = linhaOrelha.map(Number);
const orelha = caixa(oW, oH, oD, oX, -oY, oZ);

function caixa(w, h, d, x, y, z) {
  return { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2, z0: z - d / 2, z1: z + d / 2 };
}
// Quanto da orelha fica dentro da união dos cubos do penteado. Encostar não
// basta: o afro pega só o alto da orelha e ela continua lendo como orelha; o
// comprido toma 88% dela e vira um retângulo de pele no meio do cabelo.
// Amostragem de 1 em 1 unidade — a orelha tem 2.600 pontos, é instantâneo.
const COBERTURA_QUE_ENGOLE = 0.6;
const fracaoCoberta = (alvo, cubos) => {
  let dentro = 0;
  let total = 0;
  for (let x = alvo.x0 + 0.5; x < alvo.x1; x += 1)
    for (let y = alvo.y0 + 0.5; y < alvo.y1; y += 1)
      for (let z = alvo.z0 + 0.5; z < alvo.z1; z += 1) {
        total += 1;
        if (cubos.some((c) => x > c.x0 && x < c.x1 && y > c.y0 && y < c.y1 && z > c.z0 && z < c.z1)) dentro += 1;
      }
  return total ? dentro / total : 0;
};

// --- os cubos de cada penteado ------------------------------------------------
// Só interessam os valores que dá para ler sem rodar o código: número solto,
// número negativo e `lado * N`, que é como as receitas escrevem o par
// esquerda/direita. O resto (cubos dentro de forEach com índice, cachos
// calculados) é detalhe pequeno no alto da cabeça, longe da orelha.
const valores = (texto) => {
  const limpo = texto.trim();
  if (/^-?\d+(\.\d+)?$/.test(limpo)) return [Number(limpo)];
  const lado = limpo.match(/^lado \* (-?\d+)$/);
  if (lado) return [Number(lado[1]), -Number(lado[1])];
  const soma = limpo.match(/^lado \* \((\d+) \+ /);
  if (soma) return [Number(soma[1]), -Number(soma[1])];
  return null;
};

const corpoDoPenteado = (nome) => {
  const inicio = fonte.indexOf(`\n  ${nome}: (h, c) => {`);
  if (inicio < 0) return null;
  const fim = fonte.indexOf('\n  },', inicio);
  return fonte.slice(inicio, fim);
};

const cubosDe = (corpo) => {
  const achados = [];
  const re = /B\(h, ([^,]+), ([^,]+), ([^,]+), ([^,]+), ([^,]+), ([^,]+),/g;
  let m;
  while ((m = re.exec(corpo))) {
    const partes = m.slice(1).map(valores);
    if (partes.some((p) => p === null)) continue;
    const [w, h, d, xs, ys, zs] = partes;
    for (const x of xs) for (const y of ys) for (const z of zs) achados.push(caixa(w[0], h[0], d[0], x, y, z));
  }
  return achados;
};

const estilos = [...fonte.matchAll(/\n  ([a-zA-Z]+): \(h, c\) => \{/g)].map((m) => m[1]);
ok('as receitas de cabelo foram encontradas', estilos.length > 10, `achei ${estilos.length}`);

const listados = new Set(
  (fonte.match(/const CABELO_COBRE_ORELHA = new Set\(\[([^\]]+)\]\)/) || [, ''])[1]
    .split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean),
);
ok('a lista CABELO_COBRE_ORELHA existe e não está vazia', listados.size > 0);

console.log('\n--- a orelha e as mechas laterais ---');
for (const estilo of estilos) {
  const corpo = corpoDoPenteado(estilo);
  const coberta = fracaoCoberta(orelha, cubosDe(corpo));
  const pct = `${Math.round(coberta * 100)}% da orelha dentro do cabelo`;
  if (coberta >= COBERTURA_QUE_ENGOLE) {
    ok(`${estilo}: o cabelo engole a orelha (${pct}), então ela não é desenhada`, listados.has(estilo),
      `falta ${estilo} em CABELO_COBRE_ORELHA: a orelha vai atravessar o cabelo`);
  } else {
    ok(`${estilo}: a orelha continua à mostra (${pct}), então ela fica`, !listados.has(estilo),
      `${estilo} está em CABELO_COBRE_ORELHA sem precisar; tirar a orelha deixa o lado da cabeça pelado`);
  }
}

console.log('\n--- o corte de faces em repouso ---');
{
  const { POSES_QUE_VIRAM, POSES_AGITADAS } = require('../utils/ritmoDoMascote.ts');
  for (const pose of POSES_AGITADAS) {
    ok(`${pose} é montada com as seis faces`, POSES_QUE_VIRAM.has(pose));
  }
  ok('dormindo é montada com as seis faces (o corpo deita 90°)', POSES_QUE_VIRAM.has('dormindo'));
  ok('distraido-olhar é montada com as seis faces (a cabeça vira 35°)', POSES_QUE_VIRAM.has('distraido-olhar'));
  ok('estudando é cortada (é a pose do dia inteiro)', !POSES_QUE_VIRAM.has('estudando'));
  ok('parado é cortada', !POSES_QUE_VIRAM.has('parado'));

  ok('o corte em repouso pede para manter a base',
    /cortarFacesPara\(angulo \?\? -20, true, true\)/.test(fonte),
    'o boneco animado em repouso tem de ser montado com manterBase');
  ok('o corte do boneco animado é reversível (modo suave)',
    /cortarFacesPara\(angulo \?\? -20, true, true\)/.test(fonte),
    'o terceiro argumento liga o modo suave: a face cortada nasce desligada em vez de não nascer');
  ok('e a última regra de cortarFacesPara não derruba a base de novo',
    /lado !== 'topo' && lado !== 'base'/.test(fonte),
    "sem tirar 'base' dessa linha o manterBase não serve para nada");
  ok('o boneco parado de verdade continua cortando as três faces',
    /if \(estatico\) cortarFacesPara\(angulo \?\? -20\);/.test(fonte));
}

// --- a pose não pode remontar o boneco --------------------------------------
//
// A árvore de mil nós é construída à mão dentro de um efeito que, ao limpar,
// faz `palco.textContent = ''`. Enquanto `facesCheias` (derivada da pose) foi
// dependência desse efeito, TODA troca entre um grupo de poses e outro demolia
// e reconstruía o boneco inteiro: ao adormecer aos 90 s parado, ao acordar no
// primeiro movimento de quem volta para a aba, ao andar e a cada olhada de
// lado. Medido no app: 721 nós viravam 1001 e voltavam, quatro vezes em pouco
// mais de um minuto. Era a travada que se sentia ao voltar para o aplicativo.
//
// Se alguém devolver `facesCheias` à lista de dependências, a travada volta
// junto e ninguém vai ligar uma coisa à outra. Por isso este teste existe.
{
  console.log('\n--- a pose não remonta o boneco ---');
  const efeito = fonte.match(/\}, \[idBase, criado, altura, chaveMascote[^\]]*\]\);/);
  ok('o efeito que monta o boneco foi encontrado', Boolean(efeito));
  ok('facesCheias NÃO é dependência do efeito que monta o boneco',
    Boolean(efeito) && !/facesCheias/.test(efeito[0]),
    'com facesCheias na lista, trocar de pose demole e reconstrói os mil nós do boneco');
  ok('a pose acende ou apaga as faces por classe, sem tocar na árvore',
    /classList\.toggle\('voxel-palco-cortado'/.test(fonte),
    'é a classe no palco que troca o grupo de faces agora');
  ok('a face cortada do modo suave nasce marcada para o CSS',
    /f\.className = 'voxel-face-oculta'/.test(fonte));

  const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
  ok('o CSS apaga mesmo a face marcada',
    /\.voxel-palco-cortado \.voxel-face-oculta \{ display: none; \}/.test(css),
    'sem a regra, as faces de dentro do boneco aparecem por cima dele');
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
