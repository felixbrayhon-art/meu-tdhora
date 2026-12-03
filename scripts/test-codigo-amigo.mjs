#!/usr/bin/env node
// Testes do código de amigo (services/socialService.ts → ensureFriendCode).
//   npm run test:codigo-amigo
//
// A promessa: o aluno logado sempre consegue um código, inclusive na primeira
// vez, antes de o perfil dele ter sido sincronizado; e quando não consegue, o
// motivo de verdade chega a quem chamou, em vez de virar três pontinhos.
//
// O Firestore aqui é de mentira, mas a regra `isValidUser` do firestore.rules
// é reproduzida fielmente: é ela que recusava a gravação.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');

let falhas = 0;
const ok = (nome, condicao, detalhe = '') => {
  if (condicao) console.log(`ok   ${nome}`);
  else { falhas += 1; console.error(`✗ ${nome}${detalhe ? `\n     ${detalhe}` : ''}`); }
};

// --- Firestore de mentira, com as regras que importam ---
const banco = new Map();          // 'colecao/id' -> dados
let gravacoesRecusadas = [];

// Cópia fiel de isValidUser (firestore.rules:40). Com merge, o servidor avalia
// o documento JÁ MESCLADO, e não só os campos enviados.
const isValidUser = (d) =>
  ['name', 'avatarColor', 'level', 'xp', 'streak'].every((k) => k in d) &&
  typeof d.name === 'string' && d.name.length <= 100 &&
  typeof d.avatarColor === 'string' && d.avatarColor.length <= 20 &&
  typeof d.level === 'number' && typeof d.xp === 'number' && typeof d.streak === 'number';

// Cópia de isValidDirectoryEntry (firestore.rules:86) + "update, delete: if false".
const podeCriarNoDiretorio = (caminho, dados, uid) =>
  !banco.has(caminho) && typeof dados.uid === 'string' && dados.uid === uid;

const recusa = (msg) => Object.assign(new Error(msg), { code: 'permission-denied' });

const fakeFirestore = (uid) => ({
  doc: (_db, colecao, id) => `${colecao}/${id}`,
  getDoc: async (caminho) => ({
    exists: () => banco.has(caminho),
    data: () => banco.get(caminho),
  }),
  setDoc: async (caminho, dados, opcoes) => {
    if (caminho.startsWith('userDirectory/')) {
      if (!podeCriarNoDiretorio(caminho, dados, uid)) {
        gravacoesRecusadas.push(caminho);
        throw recusa('Missing or insufficient permissions.');
      }
      banco.set(caminho, dados);
      return;
    }
    const anterior = banco.get(caminho) ?? {};
    const mesclado = opcoes?.merge ? { ...anterior, ...dados } : { ...dados };
    if (!isValidUser(mesclado)) {
      gravacoesRecusadas.push(caminho);
      throw recusa('Missing or insufficient permissions.');
    }
    banco.set(caminho, mesclado);
  },
});

const UID = 'uid-do-aluno';
const PERFIL = { name: 'Brayhon', avatarColor: '#fb4d00', level: 3, xp: 420, streak: 7 };

// Carrega o módulo com o Firestore de mentira no lugar do de verdade.
const carregar = (uid = UID) => {
  for (const k of Object.keys(require.cache)) delete require.cache[k];
  const falso = fakeFirestore(uid);
  require.cache[require.resolve('../src/lib/firebase.ts')] = { exports: { db: {}, auth: {} }, loaded: true, id: 'fb', paths: [] };
  require.cache[require.resolve('firebase/firestore')] = {
    exports: new Proxy(falso, { get: (alvo, chave) => alvo[chave] ?? (() => { throw new Error(`firebase/firestore.${String(chave)} não esperado no teste`); }) }),
    loaded: true, id: 'fs', paths: [],
  };
  require.extensions['.ts'] = (module, filename) => {
    const source = require('node:fs').readFileSync(filename, 'utf8');
    module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename }).outputText, filename);
  };
  return require('../services/socialService.ts');
};

console.log('--- a primeira vez: o documento do aluno ainda não existe ---');
{
  banco.clear(); gravacoesRecusadas = [];
  const { ensureFriendCode } = carregar();
  let code = null, erro = null;
  try { code = await ensureFriendCode(UID, PERFIL); } catch (e) { erro = e; }
  ok('o aluno recebe um código mesmo sem perfil na nuvem', typeof code === 'string' && code.length === 6,
    erro ? `falhou com: ${erro.message}` : `recebeu ${JSON.stringify(code)}`);
  ok('nenhuma gravação foi recusada pelo caminho', gravacoesRecusadas.length === 0,
    JSON.stringify(gravacoesRecusadas));
  const guardado = banco.get(`users/${UID}`);
  ok('o documento criado tem os campos que a regra exige', guardado && isValidUser(guardado),
    JSON.stringify(guardado));
  ok('e o código ficou guardado nele', guardado?.friendCode === code);
  ok('e o diretório aponta de volta para o aluno', banco.get(`userDirectory/${code}`)?.uid === UID);
}

console.log('\n--- o bug que isto conserta: mandar só o friendCode ---');
{
  // Controle. Sem o perfil junto, a criação chega ao servidor com um campo só
  // e a regra recusa — que é exatamente o "..." que o aluno via na tela.
  banco.clear(); gravacoesRecusadas = [];
  const { ensureFriendCode } = carregar();
  let erro = null;
  try { await ensureFriendCode(UID); } catch (e) { erro = e; }
  ok('sem o perfil, a gravação é recusada (era este o "...")', erro !== null,
    'se este teste falhar, a regra isValidUser mudou e o conserto pode ser desfeito');
  ok('e o erro que sobe é o do servidor, não um genérico de colisão',
    /permission/i.test(erro?.message ?? ''), erro?.message);
}

console.log('\n--- quem já tem código ---');
{
  banco.clear(); gravacoesRecusadas = [];
  banco.set(`users/${UID}`, { ...PERFIL, friendCode: 'ABC123' });
  banco.set('userDirectory/ABC123', { uid: UID });
  const { ensureFriendCode } = carregar();
  const code = await ensureFriendCode(UID, PERFIL);
  ok('recebe o mesmo código de sempre', code === 'ABC123');
  ok('e nada é gravado de novo', banco.size === 2);
}
{
  // O perfil não pode passar por cima da nuvem num documento que já existe:
  // os valores de lá podem estar à frente dos locais.
  banco.clear();
  banco.set(`users/${UID}`, { name: 'Nome da nuvem', avatarColor: '#000000', level: 9, xp: 9999, streak: 40 });
  const { ensureFriendCode } = carregar();
  await ensureFriendCode(UID, PERFIL);
  const guardado = banco.get(`users/${UID}`);
  ok('documento que já existe não tem o perfil local escrito por cima',
    guardado.name === 'Nome da nuvem' && guardado.xp === 9999,
    JSON.stringify(guardado));
  ok('e mesmo assim ganha o código', typeof guardado.friendCode === 'string');
}

console.log('\n--- colisão de código ---');
{
  banco.clear(); gravacoesRecusadas = [];
  // Ocupa os primeiros sorteios com códigos de outra pessoa.
  const { ensureFriendCode } = carregar();
  const originalRandom = Math.random;
  let chamada = 0;
  // Dois primeiros sorteios caem num código já tomado; o terceiro é livre.
  const sorteios = ['AAAAAA', 'AAAAAA', 'BBBBBB'];
  banco.set('userDirectory/AAAAAA', { uid: 'outra-pessoa' });
  let i = 0;
  Math.random = () => {
    const code = sorteios[Math.min(i, sorteios.length - 1)];
    const letra = code['ABCDEFGHJKLMNPQRSTUVWXYZ23456789'.length ? chamada % 6 : 0];
    chamada += 1;
    if (chamada % 6 === 0) i += 1;
    return 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'.indexOf(letra) / 32 + 0.001;
  };
  let code = null, erro = null;
  try { code = await ensureFriendCode(UID, PERFIL); } catch (e) { erro = e; }
  Math.random = originalRandom;
  ok('código já tomado faz sortear outro, sem desistir', code === 'BBBBBB',
    erro ? `falhou: ${erro.message}` : `saiu ${code}`);
  ok('e o código de outra pessoa continua dela', banco.get('userDirectory/AAAAAA').uid === 'outra-pessoa');
}
{
  // A diferença que importa: falha ao gravar no documento do aluno NÃO é
  // colisão. Antes, o catch tratava tudo como colisão e sorteava outro código,
  // deixando até cinco entradas órfãs em userDirectory — que nega delete.
  banco.clear(); gravacoesRecusadas = [];
  const { ensureFriendCode } = carregar();
  let erro = null;
  try { await ensureFriendCode(UID, { ...PERFIL, streak: 'não é número' }); } catch (e) { erro = e; }
  ok('falha ao gravar no aluno sobe como erro, não vira cinco tentativas', erro !== null);
  const orfaos = [...banco.keys()].filter((k) => k.startsWith('userDirectory/'));
  ok('e deixa no máximo uma entrada no diretório, não cinco', orfaos.length <= 1,
    `deixou ${orfaos.length}: ${JSON.stringify(orfaos)}`);
}

console.log('\n--- os passos informados à tela ---');
{
  banco.clear();
  const { ensureFriendCode, NOME_DO_PASSO } = carregar();
  const passos = [];
  await ensureFriendCode(UID, PERFIL, (p) => passos.push(p));
  ok('informa os três passos, na ordem',
    JSON.stringify(passos) === JSON.stringify(['lendo-perfil', 'reservando-codigo', 'guardando-codigo']),
    JSON.stringify(passos));
  ok('e cada passo tem um nome legível para a tela',
    passos.every((p) => typeof NOME_DO_PASSO[p] === 'string' && NOME_DO_PASSO[p].length > 0),
    JSON.stringify(NOME_DO_PASSO));
}
{
  // Quem já tem código não passa por gravação nenhuma: o aviso tem de parar
  // no primeiro passo, senão a tela diz que está guardando algo que não vai
  // gravar.
  banco.clear();
  banco.set(`users/${UID}`, { ...PERFIL, friendCode: 'ABC123' });
  const { ensureFriendCode } = carregar();
  const passos = [];
  await ensureFriendCode(UID, PERFIL, (p) => passos.push(p));
  ok('quem já tem código só passa por "lendo-perfil"',
    JSON.stringify(passos) === JSON.stringify(['lendo-perfil']), JSON.stringify(passos));
}
{
  // O passo informado tem de ser o que está travando de verdade: é por ele
  // que a mensagem do prazo de 20 s diz onde parou.
  banco.clear();
  const { ensureFriendCode } = carregar();
  let ultimo = null;
  const travado = ensureFriendCode(UID, { ...PERFIL, streak: 'não é número' }, (p) => { ultimo = p; });
  await travado.catch(() => {});
  ok('a falha ao gravar no aluno é informada como "guardando-codigo"', ultimo === 'guardando-codigo',
    `último passo informado: ${ultimo}`);
}

console.log(falhas === 0 ? '\nTodos os testes passaram.' : `\n${falhas} teste(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
