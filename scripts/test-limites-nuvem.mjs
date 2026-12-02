#!/usr/bin/env node
// Testes dos limites da nuvem (utils/limitesNuvem.ts) e do que o plano faz com o que ficou
// de fora (utils/cloudSync.ts, parâmetro `intocaveis`).
//   npm run test:limites
//
// A promessa aqui tem duas metades, e a segunda é a que quase me escapou:
//   1. um cartão fora do formato não derruba o envio dos outros;
//   2. e NÃO é apagado da nuvem por ficar de fora — a validação que protege o aluno não pode
//      destruir justamente o cartão que ela recusou.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = require('node:fs').readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename }).outputText, filename);
};
// cloudSync importa firebase/firestore; aqui só interessam as funções puras.
const resolvido = require.resolve('firebase/firestore');
require.cache[resolvido] = { id: resolvido, filename: resolvido, loaded: true, exports: { doc: () => ({}), writeBatch: () => ({}) } };

const { LIMITES, motivoDeRecusaDoCartao, motivoDeRecusaDoCaderno, avisoDoQueFicouDeFora } = require('../utils/limitesNuvem.ts');
const { planejar, assinar, chaveDe } = require('../utils/cloudSync.ts');

let falhas = 0;
const ok = (nome, condicao, detalhe = '') => {
  if (condicao) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}${detalhe ? `\n     ${detalhe}` : ''}`); }
};

const cartaoBom = () => ({ id: 'abc-123', topic: 'Direito Penal', question: 'Qual o prazo?', answer: '5 dias' });

console.log('--- o que a nuvem aceita de um cartão ---');
{
  ok('cartão normal passa', motivoDeRecusaDoCartao(cartaoBom()) === null);
  ok('pergunta no limite exato passa',
    motivoDeRecusaDoCartao({ ...cartaoBom(), question: 'x'.repeat(LIMITES.pergunta) }) === null);
  ok('um caractere acima do limite é recusado',
    /pergunta grande demais/.test(motivoDeRecusaDoCartao({ ...cartaoBom(), question: 'x'.repeat(LIMITES.pergunta + 1) }) || ''));
  ok('resposta grande demais é recusada',
    /resposta grande demais/.test(motivoDeRecusaDoCartao({ ...cartaoBom(), answer: 'x'.repeat(LIMITES.resposta + 1) }) || ''));
  ok('assunto ausente é recusado (as regras exigem o campo)',
    /sem assunto/.test(motivoDeRecusaDoCartao({ id: 'a', question: 'q', answer: 'r' }) || ''));
  ok('assunto vazio ainda passa (vazio é texto)',
    motivoDeRecusaDoCartao({ ...cartaoBom(), topic: '' }) === null);
  ok('id com caractere que as regras não aceitam é recusado',
    /identificador com caracteres/.test(motivoDeRecusaDoCartao({ ...cartaoBom(), id: 'tem espaço' }) || ''));
  ok('id com acento também',
    /identificador com caracteres/.test(motivoDeRecusaDoCartao({ ...cartaoBom(), id: 'cartão' }) || ''));
  ok('id vazio é recusado', /sem identificador/.test(motivoDeRecusaDoCartao({ ...cartaoBom(), id: '' }) || ''));
  ok('a mensagem diz o tamanho, para o aluno saber o quanto cortar',
    /6000 de 5000/.test(motivoDeRecusaDoCartao({ ...cartaoBom(), question: 'x'.repeat(6000) }) || ''));
}

console.log('\n--- e de um caderno ---');
{
  const bom = { id: 'cad1', name: 'Caderno 1', questions: [], createdAt: 1 };
  ok('caderno normal passa', motivoDeRecusaDoCaderno(bom) === null);
  ok('500 questões passam', motivoDeRecusaDoCaderno({ ...bom, questions: new Array(500).fill(0) }) === null);
  ok('501 questões são recusadas',
    /questões demais \(501 de 500\)/.test(motivoDeRecusaDoCaderno({ ...bom, questions: new Array(501).fill(0) }) || ''));
  ok('resumo grande demais é recusado',
    /resumo grande demais/.test(motivoDeRecusaDoCaderno({ ...bom, summary: 'x'.repeat(LIMITES.resumoDoCaderno + 1) }) || ''));
  ok('sem nome é recusado', /sem nome/.test(motivoDeRecusaDoCaderno({ ...bom, name: '' }) || ''));
}

console.log('\n--- o aviso que o aluno lê ---');
{
  const um = avisoDoQueFicouDeFora('cartão', [{ nome: 'Prazo do HC', motivo: 'tem a pergunta grande demais (6000 de 5000 caracteres)' }]);
  ok('nomeia o cartão e diz o motivo', /Prazo do HC/.test(um) && /6000 de 5000/.test(um));
  ok('avisa que não se perdeu nada', /salvo neste navegador/.test(um), um);
  ok('não culpa a conexão', !/conex/i.test(um), um);
  const varios = avisoDoQueFicouDeFora('cartão', [
    { nome: 'A', motivo: 'é grande' }, { nome: 'B', motivo: 'é grande' }, { nome: 'C', motivo: 'é grande' },
  ]);
  ok('com mais de um, diz quantos faltam no plural certo', /Mais 2 cartões/.test(varios), varios);
  ok('e nunca "cartãos"', !/cartãos/.test(varios), varios);
  const dois = avisoDoQueFicouDeFora('caderno', [{ nome: 'A', motivo: 'x' }, { nome: 'B', motivo: 'y' }]);
  ok('com dois, usa o singular', /Mais 1 caderno na mesma/.test(dois), dois);
}

console.log('\n--- a armadilha: ficar de fora não pode virar exclusão ---');
{
  const chave = (id) => chaveDe(['flashcards', id]);
  const doc = (id, pergunta) => ({ caminho: ['flashcards', id], dados: { id, question: pergunta } });

  // Três cartões já na nuvem.
  const naNuvem = new Map();
  for (const op of planejar(naNuvem, [doc('a', 'P1'), doc('b', 'P2'), doc('c', 'P3')])) naNuvem.set(chaveDe(op.caminho), op.assinatura);
  ok('os três subiram', naNuvem.size === 3);

  // Agora "b" cresceu demais: sai do envio e entra em `intocaveis`.
  const plano = planejar(naNuvem, [doc('a', 'P1'), doc('c', 'P3')], new Set([chave('b')]));
  ok('o cartão recusado NÃO é apagado da nuvem',
    !plano.some((o) => o.tipo === 'apagar' && chaveDe(o.caminho) === chave('b')),
    `o plano fez: ${JSON.stringify(plano.map((o) => `${o.tipo} ${chaveDe(o.caminho)}`))} — apagá-lo seria a validação destruindo o que ela recusou`);
  ok('e também não é gravado', !plano.some((o) => chaveDe(o.caminho) === chave('b')));
  ok('os outros continuam sincronizando normalmente', plano.length === 0);

  // Sem `intocaveis`, seria apagado — é exatamente o bug que o parâmetro evita.
  const semProtecao = planejar(naNuvem, [doc('a', 'P1'), doc('c', 'P3')]);
  ok('(controle) sem a proteção, ele seria apagado',
    semProtecao.some((o) => o.tipo === 'apagar' && chaveDe(o.caminho) === chave('b')));

  // Excluir de verdade continua funcionando.
  const excluido = planejar(naNuvem, [doc('a', 'P1'), doc('c', 'P3')], new Set());
  ok('cartão realmente excluído pelo aluno ainda é apagado',
    excluido.some((o) => o.tipo === 'apagar' && chaveDe(o.caminho) === chave('b')));

  // E uma edição que conserta o tamanho volta a subir.
  const consertado = planejar(naNuvem, [doc('a', 'P1'), doc('b', 'P2 menor'), doc('c', 'P3')]);
  ok('depois de encolher o cartão, ele sobe de novo',
    consertado.length === 1 && consertado[0].tipo === 'gravar' && chaveDe(consertado[0].caminho) === chave('b'));
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
