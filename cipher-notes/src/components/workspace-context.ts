"use client";

import { createContext, useContext } from "react";
import type { Folder, ID, Note, Revision, RevisionReason, SaveState, Settings, StorageKind, View } from "@/lib/types";
import type { Repo } from "@/lib/repo";

export type ModalKind = "palette" | "settings" | "history" | "shortcuts";
export type SettingsTab = "appearance" | "editor" | "security" | "data" | "shortcuts";
export type NotePatch = Partial<Pick<Note, "title" | "content" | "folderId" | "pinned" | "archived">>;

export interface WorkspaceState {
  repo: Repo;
  notes: Record<ID, Note>;
  folders: Folder[];
  settings: Settings;
  view: View;
  query: string;
  selected: Note | null;
  saveState: SaveState;
  lastSavedAt: number | null;
  vaultEnabled: boolean;
  storageKind: StorageKind;
  modal: ModalKind | null;
  settingsTab: SettingsTab;
}

export interface WorkspaceActions {
  select: (id: ID | null) => void;
  createNote: (init?: Partial<Note>) => Note;
  updateNote: (id: ID, patch: NotePatch) => void;
  trashNote: (id: ID) => void;
  restoreNote: (id: ID) => void;
  deleteForever: (id: ID) => Promise<void>;
  duplicateNote: (id: ID) => void;
  togglePin: (id: ID) => void;
  toggleArchive: (id: ID) => void;
  emptyTrash: () => Promise<void>;
  createFolder: (name?: string) => Folder | null;
  renameFolder: (id: ID, name: string) => void;
  deleteFolder: (id: ID) => Promise<void>;
  openWiki: (title: string) => void;
  snapshot: (id: ID, reason?: RevisionReason) => Promise<void>;
  restoreRevision: (rev: Revision) => void;
  setView: (v: View) => void;
  setQuery: (q: string) => void;
  updateSettings: (p: Partial<Settings>) => void;
  openModal: (m: ModalKind, tab?: SettingsTab) => void;
  closeModal: () => void;
  lock: () => void;
  flush: () => Promise<void>;
  exportBackup: () => Promise<void>;
  exportMarkdownZip: () => Promise<void>;
  exportNote: (id: ID) => void;
  copyNote: (id: ID) => Promise<void>;
  importFiles: (files: File[]) => Promise<void>;
  pickImport: () => void;
  enableVault: (passphrase: string) => Promise<void>;
  changePassphrase: (current: string, next: string) => Promise<boolean>;
  disableVault: (current: string) => Promise<boolean>;
  wipeAll: () => Promise<void>;
  showList: () => void;
  openDrawer: () => void;
  focusSearch: () => void;
  registerSearchInput: (el: HTMLInputElement | null) => void;
  /** Returns true once if the editor for this note should focus its title. */
  consumeTitleFocus: (id: ID) => boolean;
}

export const StateCtx = createContext<WorkspaceState | null>(null);
export const ActionsCtx = createContext<WorkspaceActions | null>(null);

export function useWs(): WorkspaceState {
  const v = useContext(StateCtx);
  if (!v) throw new Error("useWs outside workspace");
  return v;
}

export function useActions(): WorkspaceActions {
  const v = useContext(ActionsCtx);
  if (!v) throw new Error("useActions outside workspace");
  return v;
}
