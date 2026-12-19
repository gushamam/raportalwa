import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const BOOTSTRAP_ADMIN_EMAIL = 'spmalihsanwattaqwa@gmail.com';
export const ADMIN_AUTH_EMAIL = 'admin.alwa@erapor.local';
export const PASSWORD_GURU_EMAIL = 'guru.alwa@erapor.local';
export const PASSWORD_WALI_EMAIL = 'wali.alwa@erapor.local';
export const PUBLIC_ACCESS_EMAIL = 'publik.alwa@erapor.local';
const PUBLIC_INTERNAL_TOKEN = 'publikalwa_readonly_2026';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGoogle(): Promise<FirebaseUser> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function signInWithAdminAuthenticator(
  authEmail: string,
  authCredential: string
): Promise<FirebaseUser> {
  const targetEmail = String(authEmail || ADMIN_AUTH_EMAIL).trim().toLowerCase();
  const secretPass = String(authCredential || '').trim();
  if (!secretPass) {
    throw new Error('Kredensial autentikasi Admin tidak valid.');
  }

  try {
    const cred = await signInWithEmailAndPassword(auth, targetEmail, secretPass);
    return cred.user;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'auth/operation-not-allowed: Aktifkan metode Email/Password di Firebase Console untuk login Admin Authenticator.'
      );
    }
    if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
      try {
        const created = await createUserWithEmailAndPassword(auth, targetEmail, secretPass);
        return created.user;
      } catch (createErr: unknown) {
        const createCode = (createErr as { code?: string })?.code || '';
        if (createCode === 'auth/email-already-in-use') {
          throw new Error(
            'Akun Admin Authenticator di Firebase terikat pada ADMIN_TOTP_SECRET sebelumnya. Gunakan ADMIN_TOTP_SECRET yang sama atau login via Email Google spmalihsanwattaqwa@gmail.com.'
          );
        }
        if (createCode === 'auth/operation-not-allowed') {
          throw new Error(
            'auth/operation-not-allowed: Aktifkan metode Email/Password di Firebase Console.'
          );
        }
        throw createErr;
      }
    }
    throw err;
  }
}

export async function signInWithStaffPassword(passwordInput: string): Promise<FirebaseUser> {
  const pwd = String(passwordInput || '').trim();
  const targetEmail =
    pwd === 'gurualwa'
      ? PASSWORD_GURU_EMAIL
      : pwd === 'walialwa'
        ? PASSWORD_WALI_EMAIL
        : '';

  if (!targetEmail) {
    throw new Error('Password tidak dikenali. Periksa kembali password Guru atau Wali Kelas.');
  }

  try {
    const cred = await signInWithEmailAndPassword(auth, targetEmail, pwd);
    return cred.user;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'auth/operation-not-allowed: Metode login Email/Password belum diaktifkan di Firebase Console.'
      );
    }
    if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
      try {
        const created = await createUserWithEmailAndPassword(auth, targetEmail, pwd);
        return created.user;
      } catch (createErr: unknown) {
        const createCode = (createErr as { code?: string })?.code || '';
        if (createCode === 'auth/operation-not-allowed') {
          throw new Error(
            'auth/operation-not-allowed: Metode login Email/Password belum diaktifkan di Firebase Console.'
          );
        }
        throw createErr;
      }
    }
    throw err;
  }
}

export async function signInPublicAccess(): Promise<FirebaseUser> {
  try {
    const cred = await signInWithEmailAndPassword(auth, PUBLIC_ACCESS_EMAIL, PUBLIC_INTERNAL_TOKEN);
    return cred.user;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
      try {
        const created = await createUserWithEmailAndPassword(
          auth,
          PUBLIC_ACCESS_EMAIL,
          PUBLIC_INTERNAL_TOKEN
        );
        return created.user;
      } catch (createErr: unknown) {
        const createCode = (createErr as { code?: string })?.code || '';
        if (createCode !== 'auth/operation-not-allowed') {
          throw createErr;
        }
      }
    } else if (code !== 'auth/operation-not-allowed') {
      throw err;
    }

    try {
      const anonCred = await signInAnonymously(auth);
      return anonCred.user;
    } catch (anonErr: unknown) {
      const anonCode = (anonErr as { code?: string })?.code || '';
      if (anonCode === 'auth/operation-not-allowed' || anonCode === 'auth/admin-restricted-operation') {
        throw new Error(
          'auth/operation-not-allowed: Aktifkan metode Email/Password atau Anonymous di Firebase Console untuk akses Publik.'
        );
      }
      throw anonErr;
    }
  }
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

export function emailToRoleKey(email: string): string {
  return String(email || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 128);
}

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || `ID_${Date.now()}`).slice(0, 128);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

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
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isTransientOfflineError(error: unknown): boolean {
  const code = String((error as { code?: unknown })?.code || '').toLowerCase();
  const msg = String(error instanceof Error ? error.message : error || '').toLowerCase();
  if (
    code.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions') ||
    code.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded')
  ) {
    return false;
  }
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('network-request-failed') ||
    msg.includes('unavailable')
  );
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isTransientOfflineError(error)) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
