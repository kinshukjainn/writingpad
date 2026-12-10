export type ID = string;

export interface Note {
  id: ID;
  title: string;
  content: string;
  folderId: ID | null;
  pinned: boolean;
  archived: boolean;
  trashedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface Folder {
  id: ID;
  name: string;
  createdAt: number;
}

export type RevisionReason = "auto" | "manual" | "restore";

export interface Revision {
  id: ID;
  noteId: ID;
  title: string;
  content: string;
  createdAt: number;
  reason: RevisionReason;
}

export interface Sealed {
  iv: string;
  ct: string;
}

export interface VaultConfig {
  v: 1;
  kdf: "PBKDF2-SHA256";
  cipher: "AES-256-GCM";
  salt: string;
  iterations: number;
  check: Sealed;
  createdAt: number;
}

export type Envelope<T> =
  | { v: 1; enc: false; data: T }
  | { v: 1; enc: true; iv: string; ct: string };

export type View =
  | { kind: "all" }
  | { kind: "pinned" }
  | { kind: "archive" }
  | { kind: "trash" }
  | { kind: "folder"; id: ID }
  | { kind: "tag"; tag: string };

export type ViewMode = "edit" | "split" | "preview";
export type SortMode = "updated" | "created" | "title";
export type LineWidth = "narrow" | "normal" | "wide";

export interface Settings {
  editorFont: "mono" | "sans";
  fontSize: number;
  lineWidth: LineWidth;
  spellcheck: boolean;
  viewMode: ViewMode;
  sort: SortMode;
  showInspector: boolean;
  focusMode: boolean;
  autoLockMinutes: number;
  lockOnHide: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  editorFont: "mono",
  fontSize: 15,
  lineWidth: "normal",
  spellcheck: true,
  viewMode: "split",
  sort: "updated",
  showInspector: true,
  focusMode: false,
  autoLockMinutes: 15,
  lockOnHide: false,
};

export interface Backup {
  app: "cipher-notes";
  version: 1;
  exportedAt: number;
  notes: Note[];
  folders: Folder[];
}

export type SaveState = "idle" | "pending" | "saving" | "saved" | "error";

export type StorageKind = "indexeddb" | "localstorage" | "memory";
