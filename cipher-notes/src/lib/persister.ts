import type { Repo } from "./repo";
import type { ID, Note, SaveState } from "./types";

type PendingOp = "save" | "delete";

interface Hooks {
  getNote: (id: ID) => Note | undefined;
  onState: (s: SaveState, at?: number) => void;
  onError: (err: unknown) => void;
  onSaved: (id: ID) => void;
}

/**
 * Debounced, ordered, retrying write-behind queue.
 * Writes are serialized so a slow write can never overwrite a newer one.
 */
export class Persister {
  private pending = new Map<ID, PendingOp>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private retryDelay = 1000;
  private failing = false;
  private disposed = false;

  private hooks: Hooks = {
    getNote: () => undefined,
    onState: () => {},
    onError: () => {},
    onSaved: () => {},
  };

  constructor(private repo: Repo) {}

  /** Binds UI callbacks (done from an effect so render stays pure). */
  bind(hooks: Hooks): void {
    this.hooks = hooks;
  }

  get dirty(): boolean {
    return this.pending.size > 0;
  }

  has(id: ID): boolean {
    return this.pending.has(id);
  }

  schedule(id: ID, op: PendingOp = "save", wait = 350): void {
    if (this.disposed) return;
    this.pending.set(id, op);
    this.hooks.onState("pending");
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), wait);
  }

  /** Runs an arbitrary storage task in order with note writes. */
  enqueue(task: () => Promise<void>): Promise<void> {
    const run = async () => {
      try {
        await task();
      } catch (err) {
        this.hooks.onError(err);
      }
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }

  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pending.size === 0 || this.disposed) return this.queue;
    const batch = new Map(this.pending);
    this.pending.clear();
    this.hooks.onState("saving");

    const run = async () => {
      const failed: Array<[ID, PendingOp]> = [];
      const toSave: Note[] = [];
      const toDelete: ID[] = [];
      for (const [id, op] of batch) {
        if (op === "delete") toDelete.push(id);
        else {
          const n = this.hooks.getNote(id);
          if (n) toSave.push(n);
        }
      }
      try {
        if (toSave.length) await this.repo.saveNotes(toSave);
        toSave.forEach((n) => this.hooks.onSaved(n.id));
      } catch (err) {
        this.hooks.onError(err);
        toSave.forEach((n) => failed.push([n.id, "save"]));
      }
      try {
        if (toDelete.length) await this.repo.deleteNotes(toDelete);
        toDelete.forEach((id) => this.hooks.onSaved(id));
      } catch (err) {
        this.hooks.onError(err);
        toDelete.forEach((id) => failed.push([id, "delete"]));
      }

      if (failed.length) {
        for (const [id, op] of failed) if (!this.pending.has(id)) this.pending.set(id, op);
        this.failing = true;
        this.hooks.onState("error");
        const d = this.retryDelay;
        this.retryDelay = Math.min(d * 2, 30_000);
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.flush(), d);
      } else {
        this.retryDelay = 1000;
        this.failing = false;
        if (this.pending.size === 0) this.hooks.onState("saved", Date.now());
      }
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }

  get isFailing(): boolean {
    return this.failing;
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
