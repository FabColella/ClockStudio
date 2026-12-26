import type { ProjectConfig } from '../models/config';

const STORAGE_KEY = 'clock_studio_config_v1';
const DB_NAME = 'clock_studio_db';
const DB_VERSION = 2;
const FONT_STORE = 'custom_fonts';
const LIBRARY_STORE = 'saved_clocks';

export interface SavedClockEntry {
  id: string;
  name: string;
  updatedAt?: number;
  raw: Record<string, any>;
}

export function saveConfigToStorage(cfg: ProjectConfig): void {
  try {
    if (typeof localStorage === 'undefined' || typeof localStorage.setItem !== 'function') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function loadConfigFromStorage(): Record<string, any> | null {
  try {
    if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function openStudioDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FONT_STORE)) {
          db.createObjectStore(FONT_STORE);
        }
        if (!db.objectStoreNames.contains(LIBRARY_STORE)) {
          db.createObjectStore(LIBRARY_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCustomFontToDb(name: string, buf: ArrayBuffer): Promise<void> {
  const db = await openStudioDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(FONT_STORE, 'readwrite');
      tx.objectStore(FONT_STORE).put(buf, name);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadAllCustomFontsFromDb(): Promise<Record<string, ArrayBuffer>> {
  const db = await openStudioDb();
  if (!db) return {};
  return new Promise((resolve) => {
    const out: Record<string, ArrayBuffer> = {};
    try {
      const tx = db.transaction(FONT_STORE, 'readonly');
      const store = tx.objectStore(FONT_STORE);
      const keysReq = store.getAllKeys();
      const valsReq = store.getAll();
      tx.oncomplete = () => {
        const keys = keysReq.result || [];
        const vals = valsReq.result || [];
        for (let i = 0; i < keys.length; i++) {
          const k = String(keys[i]);
          const v = vals[i];
          if (v instanceof ArrayBuffer) {
            out[k] = v;
          }
        }
        db.close();
        resolve(out);
      };
      tx.onerror = () => {
        db.close();
        resolve(out);
      };
    } catch {
      db.close();
      resolve(out);
    }
  });
}

export async function loadSavedClocksLibrary(): Promise<SavedClockEntry[]> {
  const LEGACY_KEY = 'clock_studio_user_clocks';
  let legacy: SavedClockEntry[] = [];
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const s = localStorage.getItem(LEGACY_KEY);
      if (s) legacy = JSON.parse(s);
    }
  } catch {
    legacy = [];
  }

  const db = await openStudioDb();
  if (!db) return legacy;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LIBRARY_STORE, 'readwrite');
      const store = tx.objectStore(LIBRARY_STORE);
      const req = store.getAll();
      tx.oncomplete = () => {
        let items: SavedClockEntry[] = Array.isArray(req.result) ? req.result : [];
        if (items.length === 0 && legacy.length > 0) {
          items = legacy;
          const migrateTx = db.transaction(LIBRARY_STORE, 'readwrite');
          const ms = migrateTx.objectStore(LIBRARY_STORE);
          legacy.forEach((it) => ms.put(it));
          migrateTx.oncomplete = () => db.close();
        } else {
          db.close();
        }
        items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(items);
      };
      tx.onerror = () => {
        db.close();
        resolve(legacy);
      };
    } catch {
      db.close();
      resolve(legacy);
    }
  });
}

export async function upsertSavedClockInLibrary(entry: SavedClockEntry): Promise<void> {
  const db = await openStudioDb();
  if (!db) {
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
        const cur = await loadSavedClocksLibrary();
        const filtered = cur.filter((c) => c.id !== entry.id);
        filtered.unshift(entry);
        localStorage.setItem('clock_studio_user_clocks', JSON.stringify(filtered));
      }
    } catch {
      // ignore
    }
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LIBRARY_STORE, 'readwrite');
      tx.objectStore(LIBRARY_STORE).put(entry);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function deleteSavedClockFromLibrary(id: string): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const s = localStorage.getItem('clock_studio_user_clocks');
      if (s) {
        const list = (JSON.parse(s) as SavedClockEntry[]).filter((c) => c.id !== id);
        localStorage.setItem('clock_studio_user_clocks', JSON.stringify(list));
      }
    }
  } catch {
    // ignore
  }
  const db = await openStudioDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LIBRARY_STORE, 'readwrite');
      tx.objectStore(LIBRARY_STORE).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64u: string): Uint8Array<ArrayBuffer> {
  let b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  return new Uint8Array(base64ToArrayBuffer(b64));
}

export async function encodeProjectToUrlToken(cfg: ProjectConfig): Promise<string> {
  const json = JSON.stringify(cfg);
  const rawBytes = new TextEncoder().encode(json);
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(rawBytes);
      writer.close();
      const compressed = await new Response(cs.readable).arrayBuffer();
      return 'z.' + bytesToBase64Url(new Uint8Array(compressed));
    } catch {
      // fall through to uncompressed base64url
    }
  }
  return 'u.' + bytesToBase64Url(rawBytes);
}

export async function decodeProjectFromUrlToken(token: string): Promise<Record<string, any> | null> {
  if (!token) return null;
  try {
    if (token.startsWith('z.') && typeof DecompressionStream !== 'undefined') {
      const bytes = base64UrlToBytes(token.slice(2));
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const decompressed = await new Response(ds.readable).arrayBuffer();
      const json = new TextDecoder().decode(decompressed);
      return JSON.parse(json);
    }
    const clean = token.startsWith('u.') ? token.slice(2) : token;
    const bytes = base64UrlToBytes(clean);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
