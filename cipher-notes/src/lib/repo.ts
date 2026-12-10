import { createVault, openVault, seal, unseal } from "./crypto";
import { createKV, type KV, type Op } from "./db";
import type { Envelope, Folder, ID, Note, Revision, VaultConfig } from "./types";
import { uid } from "./utils";

const K = {
  note: (id: ID) => `note:${id}`,
  rev: (id: ID) => `rev:${id}`,
  folders: "meta:folders",
  vault: "meta:vault",
} as const;

export const MAX_REVISIONS = 60;

export function normalizeNote(raw: unknown): Note | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const now = Date.now();
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const id = typeof r.id === "string" && r.id ? r.id : uid();
  const createdAt = num(r.createdAt, now);
  return {
    id,
    title: typeof r.title === "string" ? r.title : "",
    content: typeof r.content === "string" ? r.content : "",
    folderId: typeof r.folderId === "string" ? r.folderId : null,
    pinned: r.pinned === true,
    archived: r.archived === true,
    trashedAt: typeof r.trashedAt === "number" ? r.trashedAt : null,
    createdAt,
    updatedAt: num(r.updatedAt, createdAt),
  };
}

export function normalizeFolder(raw: unknown): Folder | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.name !== "string") return null;
  return { id: r.id, name: r.name, createdAt: typeof r.createdAt === "number" ? r.createdAt : Date.now() };
}

export interface LoadResult {
  notes: Note[];
  folders: Folder[];
  failed: number;
}

/**
 * Repository: every record passes through an envelope that is either plain
 * or AES-GCM sealed with the vault key. The key only ever lives in memory.
 */
export class Repo {
  private key: CryptoKey | null = null;

  constructor(readonly kv: KV) {}

  static async open(): Promise<Repo> {
    return new Repo(await createKV());
  }

  get unlocked(): boolean {
    return this.key !== null;
  }

  vault(): Promise<VaultConfig | undefined> {
    return this.kv.get<VaultConfig>(K.vault);
  }

  private async enc<T>(data: T, key: CryptoKey | null = this.key): Promise<Envelope<T>> {
    if (!key) return { v: 1, enc: false, data };
    const s = await seal(key, data);
    return { v: 1, enc: true, iv: s.iv, ct: s.ct };
  }

  private async dec<T>(env: Envelope<T> | undefined, key: CryptoKey | null = this.key): Promise<T> {
    if (!env || typeof env !== "object" || !("enc" in env)) throw new Error("Malformed record");
    if (!env.enc) return env.data;
    if (!key) throw new Error("Vault is locked");
    return unseal<T>(key, env);
  }

  async unlock(passphrase: string): Promise<boolean> {
    const cfg = await this.vault();
    if (!cfg) return true;
    const key = await openVault(cfg, passphrase);
    if (!key) return false;
    this.key = key;
    return true;
  }

  /** Checks a passphrase without changing state. */
  async verify(passphrase: string): Promise<boolean> {
    const cfg = await this.vault();
    if (!cfg) return true;
    return (await openVault(cfg, passphrase)) !== null;
  }

  lock(): void {
    this.key = null;
  }

  async loadAll(): Promise<LoadResult> {
    const [noteEntries, foldersEnv] = await Promise.all([
      this.kv.entries<Envelope<Note>>("note:"),
      this.kv.get<Envelope<Folder[]>>(K.folders),
    ]);
    let failed = 0;
    const notes: Note[] = [];
    await Promise.all(
      noteEntries.map(async ([, env]) => {
        try {
          const n = normalizeNote(await this.dec(env));
          if (n) notes.push(n);
          else failed++;
        } catch {
          failed++;
        }
      }),
    );
    let folders: Folder[] = [];
    if (foldersEnv) {
      try {
        const raw = await this.dec(foldersEnv);
        folders = (Array.isArray(raw) ? raw : []).map(normalizeFolder).filter((f): f is Folder => !!f);
      } catch {
        failed++;
      }
    }
    return { notes, folders, failed };
  }

  async loadNote(id: ID): Promise<Note | null> {
    const env = await this.kv.get<Envelope<Note>>(K.note(id));
    if (!env) return null;
    return normalizeNote(await this.dec(env));
  }

  async loadFolders(): Promise<Folder[]> {
    const env = await this.kv.get<Envelope<Folder[]>>(K.folders);
    if (!env) return [];
    const raw = await this.dec(env);
    return (Array.isArray(raw) ? raw : []).map(normalizeFolder).filter((f): f is Folder => !!f);
  }

  async saveNotes(notes: Note[]): Promise<void> {
    const ops: Op[] = [];
    for (const n of notes) ops.push({ type: "set", key: K.note(n.id), value: await this.enc(n) });
    await this.kv.batch(ops);
  }

  saveNote(note: Note): Promise<void> {
    return this.saveNotes([note]);
  }

  async deleteNotes(ids: ID[]): Promise<void> {
    await this.kv.batch(ids.flatMap((id) => [
      { type: "del", key: K.note(id) } as Op,
      { type: "del", key: K.rev(id) } as Op,
    ]));
  }

  async saveFolders(folders: Folder[]): Promise<void> {
    await this.kv.batch([{ type: "set", key: K.folders, value: await this.enc(folders) }]);
  }

  async revisions(noteId: ID): Promise<Revision[]> {
    const env = await this.kv.get<Envelope<Revision[]>>(K.rev(noteId));
    if (!env) return [];
    const list = await this.dec(env);
    return Array.isArray(list) ? list : [];
  }

  async addRevision(rev: Omit<Revision, "id">): Promise<void> {
    let list: Revision[] = [];
    try {
      list = await this.revisions(rev.noteId);
    } catch {
      list = [];
    }
    if (list[0] && list[0].content === rev.content && list[0].title === rev.title) return;
    list.unshift({ ...rev, id: uid() });
    if (list.length > MAX_REVISIONS) list.length = MAX_REVISIONS;
    await this.kv.batch([{ type: "set", key: K.rev(rev.noteId), value: await this.enc(list) }]);
  }

  async revisionCount(): Promise<number> {
    const entries = await this.kv.entries<Envelope<Revision[]>>("rev:");
    let total = 0;
    for (const [, env] of entries) {
      try {
        const list = await this.dec(env);
        total += Array.isArray(list) ? list.length : 0;
      } catch {
        /* ignore */
      }
    }
    return total;
  }

  /**
   * Re-encodes every record with a new key (or none) and writes the vault
   * config in the same atomic transaction, so a crash can never leave a mix.
   */
  private async rekey(newKey: CryptoKey | null, cfg: VaultConfig | undefined): Promise<void> {
    const [notes, revs, folders] = await Promise.all([
      this.kv.entries<Envelope<unknown>>("note:"),
      this.kv.entries<Envelope<unknown>>("rev:"),
      this.kv.get<Envelope<unknown>>(K.folders),
    ]);
    const ops: Op[] = [];
    for (const [key, env] of [...notes, ...revs]) {
      const data = await this.dec(env);
      ops.push({ type: "set", key, value: await this.enc(data, newKey) });
    }
    if (folders) {
      ops.push({ type: "set", key: K.folders, value: await this.enc(await this.dec(folders), newKey) });
    }
    ops.push(cfg ? { type: "set", key: K.vault, value: cfg } : { type: "del", key: K.vault });
    await this.kv.batch(ops);
    this.key = newKey;
  }

  async enableVault(passphrase: string): Promise<void> {
    const { config, key } = await createVault(passphrase);
    await this.rekey(key, config);
  }

  async disableVault(): Promise<void> {
    await this.rekey(null, undefined);
  }

  async wipe(): Promise<void> {
    await this.kv.clear();
    this.key = null;
  }

  /** Emergency raw dump (encrypted records stay encrypted). */
  async rawDump(): Promise<Record<string, unknown>> {
    const all = await this.kv.entries<unknown>("");
    return Object.fromEntries(all);
  }
}
