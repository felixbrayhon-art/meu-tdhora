/**
 * O que a sincronização precisa e que NÃO depende do SDK do Firebase.
 *
 * Estava tudo dentro de src/lib/firebase.ts, que inicializa o app, o Auth e o Firestore no
 * topo do módulo. Como o App.tsx importava `cleanData` e `OperationType` de lá, bastava isso
 * para o SDK inteiro entrar no pacote inicial do navegador — e ser baixado e interpretado por
 * todo aluno, inclusive os que nunca entram com conta (que é quase todo mundo, o dono
 * incluído, já que o login é opcional).
 *
 * Separando aqui, quem só precisa destas duas coisas não arrasta o Firebase junto.
 */

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

/**
 * O Firestore recusa `undefined` dentro de um documento. Esta função troca `undefined` e
 * `null` por `null` e desce em listas e objetos, para o app poder mandar o estado como ele é.
 */
export function cleanData(obj: any): any {
  if (obj === null || obj === undefined) return null;
  if (Array.isArray(obj)) {
    return obj.map((item) => cleanData(item));
  }
  if (typeof obj === 'object') {
    const cleaned: any = {};
    for (const key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        const val = obj[key];
        if (val !== undefined) {
          cleaned[key] = cleanData(val);
        }
      }
    }
    return cleaned;
  }
  return obj;
}
