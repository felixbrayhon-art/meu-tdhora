import {
  doc, getDoc, setDoc, deleteDoc, addDoc, collection, query, where, orderBy, onSnapshot,
} from 'firebase/firestore';
import { db } from '../src/lib/firebase';
import { FriendProfile, FriendRequest, DirectMessage } from '../types';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I to avoid ambiguity

const randomCode = (): string =>
  Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

export const pairId = (a: string, b: string): string => (a < b ? `${a}_${b}` : `${b}_${a}`);

/** Os campos que a regra `isValidUser` do firestore.rules exige no documento. */
export interface PerfilMinimo {
  name: string;
  avatarColor: string;
  level: number;
  xp: number;
  streak: number;
}

// Returns this user's existing friend code, or mints a new one (retrying on
// the rare collision) and stores the code->uid mapping in userDirectory.
//
// `perfil` existe porque a gravação do código é um merge em users/{uid}, e um
// merge num documento que ainda não existe é uma criação: chegava ao servidor
// só com `{ friendCode }`, e a regra `isValidUser` exige name, avatarColor,
// level, xp e streak. Numa conta cujo documento ainda não tinha sido escrito —
// o aluno que entra com conta e vai direto ao Social, antes de a sincronização
// de perfil do App.tsx rodar — a gravação era recusada, as cinco tentativas
// falhavam e o aluno ficava sem código, sem saber por quê.
export type PassoDoCodigo = 'lendo-perfil' | 'reservando-codigo' | 'guardando-codigo';

/** Nome de cada passo para quem lê a tela, sem jargão. */
export const NOME_DO_PASSO: Record<PassoDoCodigo, string> = {
  'lendo-perfil': 'lendo seu perfil',
  'reservando-codigo': 'reservando o código',
  'guardando-codigo': 'guardando o código',
};

// `aoPassar` existe porque uma gravação do Firestore que não alcança o servidor
// NÃO falha: ela fica pendurada até reconectar, e a promessa nunca termina. Sem
// saber em que passo parou, "preso em gerando..." não diz nada a ninguém.
export const ensureFriendCode = async (
  uid: string,
  perfil?: PerfilMinimo,
  aoPassar?: (passo: PassoDoCodigo) => void,
): Promise<string> => {
  const userRef = doc(db, 'users', uid);
  aoPassar?.('lendo-perfil');
  const userSnap = await getDoc(userRef);
  const existing = userSnap.data()?.friendCode;
  if (typeof existing === 'string' && existing) return existing;
  // Só manda o perfil junto quando o documento ainda não existe: existindo, os
  // valores da nuvem podem estar à frente dos locais e não é este o lugar de
  // decidir isso (quem sincroniza o perfil é o App.tsx).
  const base = userSnap.exists() ? {} : (perfil ?? {});

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    try {
      aoPassar?.('reservando-codigo');
      await setDoc(doc(db, 'userDirectory', code), { uid });
    } catch {
      // Esta é a colisão de verdade: o código sorteado já é de outra pessoa,
      // e as regras negam update em userDirectory. Sorteia outro.
      continue;
    }
    // Daqui para a frente o código é nosso. Um erro agora NÃO é colisão: é
    // falha de gravação, e sortear outro código só deixaria entradas órfãs em
    // userDirectory, que não aceita delete. O erro sobe com a mensagem real.
    aoPassar?.('guardando-codigo');
    await setDoc(userRef, { ...base, friendCode: code }, { merge: true });
    return code;
  }
  throw new Error('Os cinco códigos sorteados já estavam em uso. Tente de novo.');
};

export interface PublicProfileInput {
  name: string;
  avatarColor: string;
  characterId?: string;
  level: number;
  xp: number;
  status: 'ONLINE' | 'STUDYING' | 'OFFLINE';
}

export const syncPublicProfile = async (uid: string, profile: PublicProfileInput): Promise<void> => {
  await setDoc(doc(db, 'publicProfiles', uid), { ...profile, lastActive: Date.now() }, { merge: true });
};

export const lookupUserByCode = async (code: string): Promise<{ uid: string; name: string } | null> => {
  const dirSnap = await getDoc(doc(db, 'userDirectory', code.trim().toUpperCase()));
  const uid = dirSnap.data()?.uid as string | undefined;
  if (!uid) return null;
  const profileSnap = await getDoc(doc(db, 'publicProfiles', uid));
  const name = profileSnap.data()?.name as string | undefined;
  return { uid, name: name || 'Estudante' };
};

export const sendFriendRequest = async (
  fromUid: string, fromName: string, fromAvatarColor: string, toUid: string
): Promise<void> => {
  if (fromUid === toUid) throw new Error('Você não pode adicionar você mesmo.');
  await setDoc(doc(db, 'friendRequests', `${fromUid}_${toUid}`), {
    fromUid, toUid, fromName, fromAvatarColor, createdAt: Date.now(),
  });
};

// A amizade é gravada PRIMEIRO e o pedido é apagado depois, em duas escritas, e não mais
// num writeBatch só. Motivo: a regra de /friendships passou a exigir que exista um pedido
// endereçado a quem está aceitando (senão qualquer conta se declarava amiga de qualquer
// aluno e já abria mensagem direta). Se as duas escritas fossem no mesmo lote, a regra
// dependeria de o `exists` enxergar ou não a exclusão feita pelo próprio lote — e a
// documentação do Firestore não diz qual dos dois acontece (ela só documenta `getAfter`
// para olhar o estado DEPOIS do lote, que aqui seria justamente o errado). Separando, o
// pedido está sem dúvida no estado já gravado quando a regra avalia a amizade.
//
// Troca honesta: perde-se a atomicidade. Se a amizade for criada e a exclusão do pedido
// falhar, o pedido reaparece na lista; aceitar de novo regrava a mesma amizade (a regra de
// `update` permite, desde que os participantes não mudem) e apaga o pedido. Ou seja, o erro
// se resolve sozinho na segunda tentativa, em vez de deixar o aluno sem conseguir aceitar.
export const respondFriendRequest = async (request: FriendRequest, myUid: string, accept: boolean): Promise<void> => {
  if (accept) {
    await setDoc(doc(db, 'friendships', pairId(request.fromUid, request.toUid)), {
      participants: [request.fromUid, request.toUid],
      createdAt: Date.now(),
    });
  }
  await deleteDoc(doc(db, 'friendRequests', request.id));
};

export const cancelFriendRequest = async (requestId: string): Promise<void> => {
  await deleteDoc(doc(db, 'friendRequests', requestId));
};

export const removeFriend = async (friendshipId: string): Promise<void> => {
  await deleteDoc(doc(db, 'friendships', friendshipId));
};

export const listenFriendRequests = (
  uid: string, direction: 'incoming' | 'outgoing', cb: (requests: FriendRequest[]) => void
): (() => void) => {
  const field = direction === 'incoming' ? 'toUid' : 'fromUid';
  const q = query(collection(db, 'friendRequests'), where(field, '==', uid));
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequest, 'id'>) })));
  });
};

// Listens to this user's friendships and keeps a live profile subscription
// for each friend, emitting the combined list whenever anything changes.
export const listenFriends = (myUid: string, cb: (friends: FriendProfile[]) => void): (() => void) => {
  const profileUnsubs = new Map<string, () => void>();
  const profiles = new Map<string, FriendProfile>();
  const emit = () => cb(Array.from(profiles.values()));

  const friendshipsQ = query(collection(db, 'friendships'), where('participants', 'array-contains', myUid));
  const unsubFriendships = onSnapshot(friendshipsQ, (snap) => {
    const friendUids = new Set<string>(
      snap.docs.map((d) => (d.data().participants as string[]).find((p) => p !== myUid)).filter(Boolean) as string[]
    );

    for (const [uid, unsub] of profileUnsubs) {
      if (!friendUids.has(uid)) {
        unsub();
        profileUnsubs.delete(uid);
        profiles.delete(uid);
      }
    }

    friendUids.forEach((friendUid) => {
      if (profileUnsubs.has(friendUid)) return;
      const unsub = onSnapshot(doc(db, 'publicProfiles', friendUid), (profSnap) => {
        const data = profSnap.data();
        if (!data) return;
        profiles.set(friendUid, {
          id: friendUid,
          name: data.name,
          avatarColor: data.avatarColor,
          characterId: data.characterId,
          level: data.level,
          xp: data.xp,
          status: data.status,
          lastActive: data.lastActive,
        });
        emit();
      });
      profileUnsubs.set(friendUid, unsub);
    });
    emit();
  });

  return () => {
    unsubFriendships();
    profileUnsubs.forEach((unsub) => unsub());
  };
};

export const sendMessage = async (chatId: string, senderId: string, senderName: string, text: string): Promise<void> => {
  const trimmed = text.trim();
  if (!trimmed) return;
  await addDoc(collection(db, 'chats', chatId, 'messages'), {
    senderId, senderName, text: trimmed, timestamp: Date.now(),
  });
};

export const listenMessages = (chatId: string, cb: (messages: DirectMessage[]) => void): (() => void) => {
  const q = query(collection(db, 'chats', chatId, 'messages'), orderBy('timestamp', 'asc'));
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DirectMessage, 'id'>) })));
  });
};
