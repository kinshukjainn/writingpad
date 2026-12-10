import type { StorageKind } from "./types";

export type Op = { type: "set"; key: string; value: unknown } | { type: "del"; key: string };

export interface KV {
  readonly kind: StorageKind;
  get<T>(key: string): Promise<T | undefined>;
  /** Applies all operations atomically where the backend supports it. */
  batch(ops: Op[]): Promise<void>;
  entries<T>(prefix: string): Promise<Array<[string, T]>>;
  clear(): Promise<void>;
}

const DB_NAME = "cipher-notes";
const STORE = "kv";

function prefixRange(prefix: string): IDBKeyRange {
  return IDBKeyRange.bound(prefix, prefix + "￿");
}

class IndexedDbKV implements KV {
  readonly kind = "indexeddb" as const;
  private db: IDBDatabase | null = null;
  private opening: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (this.db) return Promise.resolve(this.db);
    if (this.opening) return this.opening;
    const p = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          this.db = null;
        };
        db.onclose = () => {
          this.db = null;
        };
        this.db = db;
        resolve(db);
      };
      req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
      req.onblocked = () => reject(new Error("IndexedDB is blocked by another tab"));
    });
    this.opening = p;
    p.then(
      () => (this.opening = null),
      () => (this.opening = null),
    );
    return p;
  }

  /** Runs fn with a live connection, reconnecting once if the browser closed it. */
  private async run<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
    try {
      return await fn(await this.open());
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "InvalidStateError" || name === "TransactionInactiveError") {
        this.db = null;
        return fn(await this.open());
      }
      throw err;
    }
  }

  get<T>(key: string): Promise<T | undefined> {
    return this.run(
      (db) =>
        new Promise<T | undefined>((resolve, reject) => {
          const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
          req.onsuccess = () => resolve(req.result as T | undefined);
          req.onerror = () => reject(req.error);
        }),
    );
  }

  batch(ops: Op[]): Promise<void> {
    if (ops.length === 0) return Promise.resolve();
    return this.run(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE, "readwrite");
          const store = tx.objectStore(STORE);
          for (const op of ops) {
            if (op.type === "set") store.put(op.value, op.key);
            else store.delete(op.key);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
          tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
        }),
    );
  }

  entries<T>(prefix: string): Promise<Array<[string, T]>> {
    return this.run(
      (db) =>
        new Promise<Array<[string, T]>>((resolve, reject) => {
          const tx = db.transaction(STORE, "readonly");
          const store = tx.objectStore(STORE);
          const range = prefixRange(prefix);
          const keysReq = store.getAllKeys(range);
          const valsReq = store.getAll(range);
          tx.oncomplete = () => {
            const keys = keysReq.result as IDBValidKey[];
            const vals = valsReq.result as T[];
            resolve(keys.map((k, i) => [String(k), vals[i]]));
          };
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        }),
    );
  }

  clear(): Promise<void> {
    return this.run(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        }),
    );
  }

  async probe(): Promise<void> {
    const key = "__probe__";
    await this.batch([{ type: "set", key, value: 1 }]);
    const v = await this.get<number>(key);
    await this.batch([{ type: "del", key }]);
    if (v !== 1) throw new Error("IndexedDB probe mismatch");
  }
}

class LocalStorageKV implements KV {
  readonly kind = "localstorage" as const;
  private readonly p = "cn:kv:";

  async get<T>(key: string): Promise<T | undefined> {
    const raw = localStorage.getItem(this.p + key);
    return raw == null ? undefined : (JSON.parse(raw) as T);
  }

  async batch(ops: Op[]): Promise<void> {
    // Serialize everything first so a JSON error can't leave a half-applied batch.
    const prepared = ops.map((op) =>
      op.type === "set" ? { key: this.p + op.key, raw: JSON.stringify(op.value) } : { key: this.p + op.key, raw: null },
    );
    const backup = prepared.map(({ key }) => [key, localStorage.getItem(key)] as const);
    try {
      for (const { key, raw } of prepared) {
        if (raw == null) localStorage.removeItem(key);
        else localStorage.setItem(key, raw);
      }
    } catch (err) {
      for (const [key, raw] of backup) {
        try {
          if (raw == null) localStorage.removeItem(key);
          else localStorage.setItem(key, raw);
        } catch {
          /* best effort rollback */
        }
      }
      throw err;
    }
  }

  async entries<T>(prefix: string): Promise<Array<[string, T]>> {
    const out: Array<[string, T]> = [];
    const full = this.p + prefix;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(full)) continue;
      const raw = localStorage.getItem(k);
      if (raw == null) continue;
      try {
        out.push([k.slice(this.p.length), JSON.parse(raw) as T]);
      } catch {
        /* skip corrupt entry */
      }
    }
    return out;
  }

  async clear(): Promise<void> {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(this.p)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  }
}

class MemoryKV implements KV {
  readonly kind = "memory" as const;
  private map = new Map<string, unknown>();
  async get<T>(key: string) {
    return this.map.get(key) as T | undefined;
  }
  async batch(ops: Op[]) {
    for (const op of ops) {
      if (op.type === "set") this.map.set(op.key, structuredClone(op.value));
      else this.map.delete(op.key);
    }
  }
  async entries<T>(prefix: string) {
    return [...this.map.entries()]
      .filter(([k]) => k.startsWith(prefix))
      .map(([k, v]) => [k, v as T] as [string, T]);
  }
  async clear() {
    this.map.clear();
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Picks the most durable storage backend the browser allows. */
export async function createKV(): Promise<KV> {
  if (typeof indexedDB !== "undefined") {
    try {
      const idb = new IndexedDbKV();
      await withTimeout(idb.probe(), 5000);
      return idb;
    } catch (err) {
      console.warn("[cipher-notes] IndexedDB unavailable, falling back", err);
    }
  }
  try {
    const k = "cn:probe";
    localStorage.setItem(k, "1");
    localStorage.removeItem(k);
    return new LocalStorageKV();
  } catch {
    console.warn("[cipher-notes] localStorage unavailable, using memory (data will not persist)");
    return new MemoryKV();
  }
}
