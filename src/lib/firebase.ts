import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
// Reexportados para quem já importava daqui. Quem só precisa destes dois deve importar de
// './firestoreUtils' direto: assim não arrasta o SDK do Firebase para o pacote inicial.
import { OperationType, cleanData } from './firestoreUtils';
export { OperationType, cleanData };

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, (firebaseConfig as any).firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export { signInWithPopup, signInWithRedirect, onAuthStateChanged };
export type { FirebaseUser };

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  // Full detail (including auth PII) stays local to this browser's console for debugging.
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  // The thrown error must never carry PII (email/uid/tenantId) — it can end up in
  // crash reporters (Sentry, window.onerror, etc.) that ship it to a third party.
  throw new Error(`Firestore ${operationType} failed${path ? ` at ${path}` : ''}: ${errInfo.error}`);
}

