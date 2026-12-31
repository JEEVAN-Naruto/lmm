/**
 * IndexedDB Offline Asset Store (`lm_scanner_offline_db`)
 *
 * Browsers cap `localStorage` at ~5 MB total, which fills up after 3–4 high-res
 * packaging photos. IndexedDB provides hundreds of megabytes of local disk storage
 * so the installed offline application can store N high-resolution label images
 * and generated PDF/DOCX report binaries completely offline.
 */

import type { CaptureMetadata } from '../types';

const DB_NAME = 'lm_scanner_offline_db';
const DB_VERSION = 2;
const IMAGE_STORE = 'image_blobs';
const REPORT_STORE = 'report_blobs';
const QUEUE_STORE = 'sync_queue';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IMAGE_STORE)) {
          const store = db.createObjectStore(IMAGE_STORE, { keyPath: 'id' });
          store.createIndex('inspection_id', 'inspection_id', { unique: false });
        }
        if (!db.objectStoreNames.contains(REPORT_STORE)) {
          db.createObjectStore(REPORT_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(QUEUE_STORE)) {
          db.createObjectStore(QUEUE_STORE, { keyPath: 'seq', autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        console.warn('IndexedDB unavailable, falling back to memory/localStorage:', req.error);
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export interface StoredOfflineImage {
  id: string;
  inspection_id: string;
  image_url: string;
  image_type: string;
  storage_path?: string;
  uploaded_at: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
  width?: number;
  height?: number;
  quality_warning?: string;
  capture?: CaptureMetadata;
}

/** One undelivered write. `seq` is delivery order; `key` identifies what it writes. */
export interface SyncItem {
  seq?: number;
  key: string;
  kind: 'inspection' | 'image' | 'audit';
  inspection_id: string;
  ref?: string; // image id: the bytes stay in the image store
  body?: unknown;
  attempts: number;
  next_at: number;
  last_error?: string;
  local_done?: boolean;
  rejected?: boolean;
}

// Used only when IndexedDB is unavailable (private browsing), so the session still works.
const memoryQueue: SyncItem[] = [];
let memorySeq = 1;

// Fast in-memory session cache so repeated reads in the same session are instant
const memoryImageCache = new Map<string, StoredOfflineImage>();

function queueTx<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db!.transaction(QUEUE_STORE, mode);
        const req = work(tx.objectStore(QUEUE_STORE));
        tx.oncomplete = () => resolve(req ? req.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      })
  );
}

export const offlineStorage = {
  async getImage(id: string): Promise<StoredOfflineImage | null> {
    const db = await openDb();
    if (!db) return memoryImageCache.get(id) ?? null;
    return new Promise((resolve) => {
      const req = db.transaction(IMAGE_STORE, 'readonly').objectStore(IMAGE_STORE).get(id);
      req.onsuccess = () => resolve((req.result as StoredOfflineImage) ?? memoryImageCache.get(id) ?? null);
      req.onerror = () => resolve(memoryImageCache.get(id) ?? null);
    });
  },

  /**
   * Adds a write in delivery order. A newer update of the same record replaces the older one and moves to the
   * back, so it can never overtake the photos and events recorded before it.
   */
  async putQueued(item: SyncItem): Promise<void> {
    const older = (await this.listQueue()).filter((q) => q.key === item.key);
    if (!(await openDb())) {
      for (const o of older) memoryQueue.splice(memoryQueue.indexOf(o), 1);
      memoryQueue.push({ ...item, seq: memorySeq++ });
      return;
    }
    await queueTx('readwrite', (store) => {
      for (const o of older) store.delete(o.seq!);
      store.add(item);
    });
  },

  async listQueue(): Promise<SyncItem[]> {
    if (!(await openDb())) return [...memoryQueue];
    return (await queueTx<SyncItem[]>('readonly', (store) => store.getAll())) ?? [];
  },

  /** Writes back delivery state, unless the item was replaced meanwhile. */
  async updateQueued(item: SyncItem): Promise<void> {
    if (!(await openDb())) return;
    await queueTx('readwrite', (store) => {
      const get = store.getKey(item.seq!);
      get.onsuccess = () => {
        if (get.result !== undefined) store.put(item);
      };
    });
  },

  async removeQueued(item: SyncItem): Promise<void> {
    if (!(await openDb())) {
      memoryQueue.splice(memoryQueue.findIndex((q) => q.seq === item.seq), 1);
      return;
    }
    await queueTx('readwrite', (store) => {
      store.delete(item.seq!);
    });
  },

  async saveImage(img: StoredOfflineImage): Promise<void> {
    memoryImageCache.set(img.id, img);
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IMAGE_STORE, 'readwrite');
        tx.objectStore(IMAGE_STORE).put(img);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  },

  async updateImageType(imageId: string, imageType: string): Promise<void> {
    const mem = memoryImageCache.get(imageId);
    if (mem) {
      memoryImageCache.set(imageId, { ...mem, image_type: imageType });
    }
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IMAGE_STORE, 'readwrite');
        const store = tx.objectStore(IMAGE_STORE);
        const getReq = store.get(imageId);
        getReq.onsuccess = () => {
          if (getReq.result) {
            store.put({ ...getReq.result, image_type: imageType });
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  },

  async deleteImage(imageId: string): Promise<void> {
    memoryImageCache.delete(imageId);
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IMAGE_STORE, 'readwrite');
        tx.objectStore(IMAGE_STORE).delete(imageId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  },

  async getImagesByInspection(inspectionId: string): Promise<StoredOfflineImage[]> {
    const db = await openDb();
    const fromMem = Array.from(memoryImageCache.values()).filter(
      (img) => img.inspection_id === inspectionId
    );
    if (!db) return fromMem;

    const fromDb = await new Promise<StoredOfflineImage[]>((resolve) => {
      try {
        const tx = db.transaction(IMAGE_STORE, 'readonly');
        const idx = tx.objectStore(IMAGE_STORE).index('inspection_id');
        const req = idx.getAll(inspectionId);
        req.onsuccess = () => resolve((req.result as StoredOfflineImage[]) || []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });

    const merged = new Map<string, StoredOfflineImage>();
    for (const item of fromDb) {
      merged.set(item.id, item);
      memoryImageCache.set(item.id, item);
    }
    for (const item of fromMem) {
      merged.set(item.id, item);
    }
    return Array.from(merged.values()).sort((a, b) =>
      (a.uploaded_at || '').localeCompare(b.uploaded_at || '')
    );
  },

  async getAllImages(): Promise<StoredOfflineImage[]> {
    const db = await openDb();
    if (!db) return Array.from(memoryImageCache.values());

    return new Promise<StoredOfflineImage[]>((resolve) => {
      try {
        const tx = db.transaction(IMAGE_STORE, 'readonly');
        const req = tx.objectStore(IMAGE_STORE).getAll();
        req.onsuccess = () => {
          const list = (req.result as StoredOfflineImage[]) || [];
          for (const img of list) memoryImageCache.set(img.id, img);
          resolve(list);
        };
        req.onerror = () => resolve(Array.from(memoryImageCache.values()));
      } catch {
        resolve(Array.from(memoryImageCache.values()));
      }
    });
  },
};
