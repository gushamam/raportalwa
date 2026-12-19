import type { ERaporDatabase, PublicUser } from '../types';

export type CachedBootstrapPayload = Omit<ERaporDatabase, 'initialized'> & { user: PublicUser };

export const USER_ACCESS_CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4 jam
export const APP_INIT_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 jam
export const BOOTSTRAP_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 jam

const USER_ACCESS_KEY_PREFIX = 'erapor_user_access_v1_';
const APP_INIT_KEY = 'erapor_app_init_v1';
const BOOTSTRAP_META_KEY_PREFIX = 'erapor_bootstrap_meta_v1_';
const BOOTSTRAP_LS_FALLBACK_PREFIX = 'erapor_bootstrap_ls_v1_';

const IDB_NAME = 'erapor_browser_cache_v1';
const IDB_STORE = 'snapshots';
const IDB_VERSION = 1;

export interface CachedUserAccessEntry {
  uid: string;
  emailLower: string;
  signature: string;
  user: PublicUser;
  cachedAt: number;
}

export interface CachedAppInitEntry {
  initialized: boolean;
  schoolName: string;
  activeYear: string;
  activeSemester: 1 | 2;
  cachedAt: number;
}

export interface CachedBootstrapEntry {
  scopeKey: string;
  cachedAt: number;
  payload: CachedBootstrapPayload;
}

function safeGetStorage(storage: Storage | undefined, key: string): string | null {
  try {
    return storage ? storage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetStorage(storage: Storage | undefined, key: string, value: string): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemoveStorage(storage: Storage | undefined, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // ignore
  }
}

function getLocalStorage(): Storage | undefined {
  return typeof localStorage !== 'undefined' ? localStorage : undefined;
}

function getSessionStorage(): Storage | undefined {
  return typeof sessionStorage !== 'undefined' ? sessionStorage : undefined;
}

// ---------- User Profile & Role Access Cache (localStorage + sessionStorage) ----------

export function readCachedUserAccess(
  uid: string,
  emailLower: string,
  allowExpired = false
): CachedUserAccessEntry | null {
  if (!uid || !emailLower) return null;
  const key = `${USER_ACCESS_KEY_PREFIX}${uid}`;
  const raw =
    safeGetStorage(getSessionStorage(), key) ??
    safeGetStorage(getLocalStorage(), key);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<CachedUserAccessEntry>;
    if (
      parsed.uid !== uid ||
      parsed.emailLower !== emailLower ||
      !parsed.user ||
      typeof parsed.cachedAt !== 'number'
    ) {
      return null;
    }
    if (!allowExpired && Date.now() - parsed.cachedAt >= USER_ACCESS_CACHE_TTL_MS) {
      return null;
    }
    return parsed as CachedUserAccessEntry;
  } catch {
    return null;
  }
}

export function writeCachedUserAccess(
  uid: string,
  emailLower: string,
  signature: string,
  user: PublicUser
): void {
  if (!uid || !emailLower) return;
  const key = `${USER_ACCESS_KEY_PREFIX}${uid}`;
  const entry: CachedUserAccessEntry = {
    uid,
    emailLower,
    signature,
    user,
    cachedAt: Date.now(),
  };
  const serialized = JSON.stringify(entry);
  safeSetStorage(getSessionStorage(), key, serialized);
  safeSetStorage(getLocalStorage(), key, serialized);
}

export function clearCachedUserAccess(uid?: string): void {
  if (uid) {
    const key = `${USER_ACCESS_KEY_PREFIX}${uid}`;
    safeRemoveStorage(getSessionStorage(), key);
    safeRemoveStorage(getLocalStorage(), key);
    return;
  }
  const storages = [getSessionStorage(), getLocalStorage()];
  for (const st of storages) {
    if (!st) continue;
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < st.length; i++) {
        const k = st.key(i);
        if (k && k.startsWith(USER_ACCESS_KEY_PREFIX)) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => st.removeItem(k));
    } catch {
      // ignore
    }
  }
}

// ---------- App Initialization / Settings Status Cache ----------

export function readCachedAppInit(allowExpired = false): CachedAppInitEntry | null {
  const raw =
    safeGetStorage(getSessionStorage(), APP_INIT_KEY) ??
    safeGetStorage(getLocalStorage(), APP_INIT_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<CachedAppInitEntry>;
    if (typeof parsed.initialized !== 'boolean' || typeof parsed.cachedAt !== 'number') {
      return null;
    }
    if (!allowExpired && Date.now() - parsed.cachedAt >= APP_INIT_CACHE_TTL_MS) {
      return null;
    }
    return {
      initialized: parsed.initialized,
      schoolName: String(parsed.schoolName || ''),
      activeYear: String(parsed.activeYear || '2026/2027'),
      activeSemester: parsed.activeSemester === 2 ? 2 : 1,
      cachedAt: parsed.cachedAt,
    };
  } catch {
    return null;
  }
}

export function writeCachedAppInit(entry: Omit<CachedAppInitEntry, 'cachedAt'>): void {
  const payload: CachedAppInitEntry = {
    ...entry,
    cachedAt: Date.now(),
  };
  const serialized = JSON.stringify(payload);
  safeSetStorage(getSessionStorage(), APP_INIT_KEY, serialized);
  safeSetStorage(getLocalStorage(), APP_INIT_KEY, serialized);
}

export function clearCachedAppInit(): void {
  safeRemoveStorage(getSessionStorage(), APP_INIT_KEY);
  safeRemoveStorage(getLocalStorage(), APP_INIT_KEY);
}

// ---------- Full Bootstrap Snapshot Cache (IndexedDB + localStorage metadata/fallback) ----------

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'scopeKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readCachedBootstrapSnapshot(
  scopeKey: string,
  allowExpired = false
): Promise<CachedBootstrapEntry | null> {
  if (!scopeKey) return null;

  // Quick TTL check via localStorage metadata before opening IndexedDB when not allowing expired
  if (!allowExpired) {
    const metaRaw =
      safeGetStorage(getSessionStorage(), `${BOOTSTRAP_META_KEY_PREFIX}${scopeKey}`) ??
      safeGetStorage(getLocalStorage(), `${BOOTSTRAP_META_KEY_PREFIX}${scopeKey}`);
    if (metaRaw) {
      try {
        const meta = JSON.parse(metaRaw) as { cachedAt?: number };
        if (typeof meta.cachedAt === 'number' && Date.now() - meta.cachedAt >= BOOTSTRAP_CACHE_TTL_MS) {
          return null;
        }
      } catch {
        // continue to read store
      }
    }
  }

  const db = await openCacheDb();
  if (db) {
    try {
      const entry = await new Promise<CachedBootstrapEntry | null>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(scopeKey);
        req.onsuccess = () => resolve((req.result as CachedBootstrapEntry | undefined) || null);
        req.onerror = () => resolve(null);
      });
      db.close();
      if (entry && entry.payload && typeof entry.cachedAt === 'number') {
        if (allowExpired || Date.now() - entry.cachedAt < BOOTSTRAP_CACHE_TTL_MS) {
          return entry;
        }
        return null;
      }
    } catch {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
  }

  // Fallback to localStorage if IndexedDB unavailable or empty
  const raw = safeGetStorage(getLocalStorage(), `${BOOTSTRAP_LS_FALLBACK_PREFIX}${scopeKey}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CachedBootstrapEntry>;
    if (!parsed.payload || typeof parsed.cachedAt !== 'number') return null;
    if (!allowExpired && Date.now() - parsed.cachedAt >= BOOTSTRAP_CACHE_TTL_MS) {
      return null;
    }
    return parsed as CachedBootstrapEntry;
  } catch {
    return null;
  }
}

export async function hasCachedBootstrapSnapshot(
  scopeKey: string,
  allowExpired = false
): Promise<boolean> {
  const entry = await readCachedBootstrapSnapshot(scopeKey, allowExpired);
  return Boolean(entry);
}

export async function writeCachedBootstrapSnapshot(
  scopeKey: string,
  payload: CachedBootstrapPayload
): Promise<void> {
  if (!scopeKey) return;
  const cachedAt = Date.now();
  const entry: CachedBootstrapEntry = {
    scopeKey,
    cachedAt,
    payload,
  };

  const meta = JSON.stringify({ cachedAt });
  safeSetStorage(getSessionStorage(), `${BOOTSTRAP_META_KEY_PREFIX}${scopeKey}`, meta);
  safeSetStorage(getLocalStorage(), `${BOOTSTRAP_META_KEY_PREFIX}${scopeKey}`, meta);

  const db = await openCacheDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();
      return;
    } catch {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
  }

  // Fallback for environments without IndexedDB (only if compact enough for localStorage)
  try {
    const serialized = JSON.stringify(entry);
    if (serialized.length < 3_000_000) {
      safeSetStorage(getLocalStorage(), `${BOOTSTRAP_LS_FALLBACK_PREFIX}${scopeKey}`, serialized);
    }
  } catch {
    // ignore localStorage quota errors
  }
}

export async function clearCachedBootstrapSnapshot(scopeKey?: string): Promise<void> {
  if (scopeKey) {
    safeRemoveStorage(getSessionStorage(), `${BOOTSTRAP_META_KEY_PREFIX}${scopeKey}`);
    safeRemoveStorage(getLocalStorage(), `${BOOTSTRAP_META_KEY_PREFIX}${scopeKey}`);
    safeRemoveStorage(getLocalStorage(), `${BOOTSTRAP_LS_FALLBACK_PREFIX}${scopeKey}`);
  } else {
    for (const st of [getSessionStorage(), getLocalStorage()]) {
      if (!st) continue;
      try {
        const toRemove: string[] = [];
        for (let i = 0; i < st.length; i++) {
          const k = st.key(i);
          if (
            k &&
            (k.startsWith(BOOTSTRAP_META_KEY_PREFIX) || k.startsWith(BOOTSTRAP_LS_FALLBACK_PREFIX))
          ) {
            toRemove.push(k);
          }
        }
        toRemove.forEach((k) => st.removeItem(k));
      } catch {
        // ignore
      }
    }
  }

  const db = await openCacheDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      if (scopeKey) {
        store.delete(scopeKey);
      } else {
        store.clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
}
