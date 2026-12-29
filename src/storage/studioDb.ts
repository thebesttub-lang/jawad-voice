import type { LogEntry, PresetDefinition, RecoveryChunk, RecordingRecord, StudioSettings } from '../audio/types';
import { DEFAULT_STUDIO_SETTINGS } from '../audio/presets';

const DB_NAME = 'jawad_voice_studio_v1';
const DB_VERSION = 1;

const STORE_RECORDINGS = 'recordings';
const STORE_RECOVERY = 'recovery_chunks';
const STORE_PRESETS = 'presets';
const STORE_SETTINGS = 'settings';
const STORE_LOGS = 'logs';

let dbPromise: Promise<IDBDatabase> | null = null;

function openStudioDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB غير متوفر في هذا المتصفح.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RECORDINGS)) {
        db.createObjectStore(STORE_RECORDINGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_RECOVERY)) {
        const store = db.createObjectStore(STORE_RECOVERY, { keyPath: 'id', autoIncrement: true });
        store.createIndex('sessionId', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PRESETS)) {
        db.createObjectStore(STORE_PRESETS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_LOGS)) {
        db.createObjectStore(STORE_LOGS, { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('تعذر فتح قاعدة البيانات المحلية.'));
  });
  return dbPromise;
}

export async function listRecordings(): Promise<RecordingRecord[]> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDINGS, 'readonly');
    const req = tx.objectStore(STORE_RECORDINGS).getAll();
    req.onsuccess = () => {
      const items = (req.result as RecordingRecord[]) ?? [];
      items.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveRecording(record: RecordingRecord): Promise<void> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
    tx.objectStore(STORE_RECORDINGS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteRecording(id: string): Promise<void> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
    tx.objectStore(STORE_RECORDINGS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveRecoveryChunk(chunk: RecoveryChunk): Promise<void> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECOVERY, 'readwrite');
    tx.objectStore(STORE_RECOVERY).add(chunk);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listRecoveryChunks(): Promise<RecoveryChunk[]> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECOVERY, 'readonly');
    const req = tx.objectStore(STORE_RECOVERY).getAll();
    req.onsuccess = () => resolve((req.result as RecoveryChunk[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function clearRecoverySession(sessionId?: string): Promise<void> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECOVERY, 'readwrite');
    const store = tx.objectStore(STORE_RECOVERY);
    if (!sessionId) {
      store.clear();
    } else {
      const idx = store.index('sessionId');
      const req = idx.getAllKeys(IDBKeyRange.only(sessionId));
      req.onsuccess = () => {
        for (const k of req.result) store.delete(k);
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listCustomPresets(): Promise<PresetDefinition[]> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PRESETS, 'readonly');
    const req = tx.objectStore(STORE_PRESETS).getAll();
    req.onsuccess = () => resolve((req.result as PresetDefinition[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCustomPreset(preset: PresetDefinition): Promise<void> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PRESETS, 'readwrite');
    tx.objectStore(STORE_PRESETS).put(preset);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCustomPreset(id: string): Promise<void> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PRESETS, 'readwrite');
    tx.objectStore(STORE_PRESETS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadStudioSettings(): Promise<StudioSettings> {
  const db = await openStudioDb();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_SETTINGS, 'readonly');
    const req = tx.objectStore(STORE_SETTINGS).get('studio_settings');
    req.onsuccess = () => {
      const res = req.result as { key: string; value: StudioSettings } | undefined;
      resolve(res ? { ...DEFAULT_STUDIO_SETTINGS, ...res.value } : DEFAULT_STUDIO_SETTINGS);
    };
    req.onerror = () => resolve(DEFAULT_STUDIO_SETTINGS);
  });
}

export async function saveStudioSettings(settings: StudioSettings): Promise<void> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    tx.objectStore(STORE_SETTINGS).put({
      key: 'studio_settings',
      value: { ...settings, lastUpdated: new Date().toISOString() },
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function appendLog(entry: Omit<LogEntry, 'id' | 'timestamp'>): Promise<void> {
  try {
    const db = await openStudioDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_LOGS, 'readwrite');
      const store = tx.objectStore(STORE_LOGS);
      store.add({
        ...entry,
        timestamp: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage failures when logging
  }
}

export async function listLogs(limit = 120): Promise<LogEntry[]> {
  try {
    const db = await openStudioDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_LOGS, 'readonly');
      const req = tx.objectStore(STORE_LOGS).getAll();
      req.onsuccess = () => {
        const items = (req.result as LogEntry[]) ?? [];
        items.sort((a, b) => (b.timestamp > a.timestamp ? 1 : -1));
        resolve(items.slice(0, limit));
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function clearLogs(): Promise<void> {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LOGS, 'readwrite');
    tx.objectStore(STORE_LOGS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function estimateBrowserStorage(): Promise<{ usageMb: number; quotaMb: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    return {
      usageMb: (est.usage ?? 0) / (1024 * 1024),
      quotaMb: (est.quota ?? 0) / (1024 * 1024),
    };
  } catch {
    return null;
  }
}
