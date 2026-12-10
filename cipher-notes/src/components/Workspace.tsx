"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { FileUp } from "lucide-react";
import { useFeedback } from "./feedback";
import { ActionsCtx, StateCtx, type ModalKind, type SettingsTab, type WorkspaceActions, type WorkspaceState } from "./workspace-context";
import { Sidebar } from "./Sidebar";
import { NoteList } from "./NoteList";
import { Editor } from "./Editor";
import { EmptyState } from "./EmptyState";
import { StatusBar } from "./StatusBar";
import { CommandPalette } from "./CommandPalette";
import { SettingsModal } from "./SettingsModal";
import { HistoryModal } from "./HistoryModal";
import { ErrorBoundary } from "./ErrorBoundary";
import { Button } from "./ui";
import { Persister } from "@/lib/persister";
import type { LoadResult, Repo } from "@/lib/repo";
import { DEFAULT_SETTINGS, type Folder, type ID, type Note, type SaveState, type Settings, type View } from "@/lib/types";
import { getMeta, displayTitle } from "@/lib/meta";
import { parseQuery, scoreNote } from "@/lib/search";
import { backupBlob, buildBackup, markdownZip, noteToMarkdown, parseImportFiles } from "@/lib/io";
import { cn, downloadBlob, safeFilename, stamp, uid } from "@/lib/utils";
import { tickNow } from "@/lib/stores";

interface Props {
  repo: Repo;
  initial: LoadResult;
  vaultEnabled: boolean;
  onLock: () => void;
  onReboot: () => void;
}

const SETTINGS_KEY = "cn-settings";
const UI_KEY = "cn-ui";

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* ignore */
  }
  return DEFAULT_SETTINGS;
}

function loadUi(): { view?: View; selectedId?: ID | null } {
  try {
    return JSON.parse(localStorage.getItem(UI_KEY) ?? "{}") as { view?: View; selectedId?: ID | null };
  } catch {
    return {};
  }
}

function matchesView(n: Note, view: View): boolean {
  switch (view.kind) {
    case "trash":
      return n.trashedAt !== null;
    case "archive":
      return n.trashedAt === null && n.archived;
    case "pinned":
      return n.trashedAt === null && !n.archived && n.pinned;
    case "folder":
      return n.trashedAt === null && !n.archived && n.folderId === view.id;
    case "tag":
      return n.trashedAt === null && !n.archived && getMeta(n).tags.some((t) => t === view.tag || t.startsWith(view.tag + "/"));
    default:
      return n.trashedAt === null && !n.archived;
  }
}

export default function Workspace({ repo, initial, vaultEnabled: initialVault, onLock, onReboot }: Props) {
  const { toast, confirm } = useFeedback();

  const [tabId] = useState(uid);
  const [notes, setNotes] = useState<Record<ID, Note>>(() => Object.fromEntries(initial.notes.map((n) => [n.id, n])));
  const notesRef = useRef(notes);
  const [folders, setFolders] = useState<Folder[]>(initial.folders);
  const foldersRef = useRef(folders);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const settingsRef = useRef(settings);
  const [view, setViewState] = useState<View>(() => {
    const v = loadUi().view;
    if (v?.kind === "folder" && !initial.folders.some((f) => f.id === v.id)) return { kind: "all" };
    return v ?? { kind: "all" };
  });
  const viewRef = useRef(view);
  const [selectedId, setSelectedId] = useState<ID | null>(() => {
    const id = loadUi().selectedId;
    if (id && initial.notes.some((n) => n.id === id)) return id;
    const first = [...initial.notes].filter((n) => !n.trashedAt && !n.archived).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)[0];
    return first?.id ?? null;
  });
  const selectedIdRef = useRef(selectedId);
  const [query, setQueryState] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [vaultEnabled, setVaultEnabled] = useState(initialVault);
  const vaultRef = useRef(initialVault);
  const [modal, setModal] = useState<ModalKind | null>(null);
  const modalRef = useRef<ModalKind | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"list" | "editor">("list");
  const [dragging, setDragging] = useState(false);
  const visibleRef = useRef<Note[]>([]);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const titleFocusRef = useRef<ID | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const lockRef = useRef<() => void>(() => {});
  const errorToastAt = useRef(0);

  const [persister] = useState(() => new Persister(repo));

  useEffect(() => {
    persister.bind({
      getNote: (id) => notesRef.current[id],
      onState: (st, at) => {
        setSaveState(st);
        if (at) setLastSavedAt(at);
      },
      onError: (err) => {
        console.error("[cipher-notes] storage error", err);
      },
      onSaved: (id) => {
        try {
          channelRef.current?.postMessage({ t: "note", id, from: tabId });
        } catch {
          /* channel closed */
        }
      },
    });
  }, [persister, tabId]);

  /* ------------------------------------------------------------ actions */
  const actions = useMemo<WorkspaceActions>(() => {
    const snapAt = new Map<ID, number>();

    const post = (msg: Record<string, unknown>) => {
      try {
        channelRef.current?.postMessage({ ...msg, from: tabId });
      } catch {
        /* ignore */
      }
    };

    const mutate = (fn: (prev: Record<ID, Note>) => Record<ID, Note>) => {
      const next = fn(notesRef.current);
      notesRef.current = next;
      setNotes(next);
    };

    const put = (n: Note, wait?: number) => {
      mutate((m) => ({ ...m, [n.id]: n }));
      persister.schedule(n.id, "save", wait);
    };

    const commitFolders = (next: Folder[]) => {
      foldersRef.current = next;
      setFolders(next);
      void persister.enqueue(async () => {
        await repo.saveFolders(next);
        post({ t: "folders" });
      });
    };

    const select = (id: ID | null) => {
      selectedIdRef.current = id;
      setSelectedId(id);
      if (id) setMobilePane("editor");
      setDrawerOpen(false);
    };

    const setView = (v: View) => {
      viewRef.current = v;
      setViewState(v);
      setQueryState("");
      setDrawerOpen(false);
      setMobilePane("list");
    };

    const neighbourOf = (id: ID): ID | null => {
      const list = visibleRef.current;
      const i = list.findIndex((n) => n.id === id);
      if (i < 0) return null;
      return list[i + 1]?.id ?? list[i - 1]?.id ?? null;
    };

    const maybeSnapshot = (prev: Note) => {
      const now = Date.now();
      if (now - (snapAt.get(prev.id) ?? 0) < 5 * 60_000) return;
      snapAt.set(prev.id, now);
      if (!prev.content.trim() && !prev.title.trim()) return;
      const rev = { noteId: prev.id, title: prev.title, content: prev.content, createdAt: prev.updatedAt, reason: "auto" as const };
      void persister.enqueue(() => repo.addRevision(rev));
    };

    const createNote: WorkspaceActions["createNote"] = (init = {}) => {
      const v = viewRef.current;
      const now = Date.now();
      const note: Note = {
        id: uid(),
        title: "",
        content: v.kind === "tag" ? `\n\n#${v.tag}` : "",
        folderId: v.kind === "folder" ? v.id : null,
        pinned: v.kind === "pinned",
        archived: false,
        trashedAt: null,
        createdAt: now,
        updatedAt: now,
        ...init,
      };
      if (v.kind === "trash" || v.kind === "archive") {
        viewRef.current = { kind: "all" };
        setViewState({ kind: "all" });
      }
      setQueryState("");
      put(note, 0);
      snapAt.set(note.id, now);
      titleFocusRef.current = note.id;
      select(note.id);
      return note;
    };

    const updateNote: WorkspaceActions["updateNote"] = (id, patch) => {
      const prev = notesRef.current[id];
      if (!prev) return;
      const textChanged =
        (patch.title !== undefined && patch.title !== prev.title) ||
        (patch.content !== undefined && patch.content !== prev.content);
      const anyChanged = (Object.keys(patch) as Array<keyof typeof patch>).some((k) => patch[k] !== prev[k]);
      if (!anyChanged) return;
      if (textChanged) maybeSnapshot(prev);
      put({ ...prev, ...patch, updatedAt: textChanged ? Date.now() : prev.updatedAt });
    };

    const restoreNote = (id: ID) => {
      const n = notesRef.current[id];
      if (!n) return;
      put({ ...n, trashedAt: null });
      toast({ kind: "success", title: "Note restored" });
    };

    const trashNote = (id: ID) => {
      const n = notesRef.current[id];
      if (!n || n.trashedAt) return;
      const next = selectedIdRef.current === id ? neighbourOf(id) : selectedIdRef.current;
      put({ ...n, trashedAt: Date.now() }, 0);
      if (selectedIdRef.current === id) {
        selectedIdRef.current = next;
        setSelectedId(next);
        if (!next) setMobilePane("list");
      }
      toast({
        title: `Moved “${displayTitle(n)}” to Trash`,
        action: {
          label: "Undo",
          run: () => {
            const cur = notesRef.current[id];
            if (cur) put({ ...cur, trashedAt: null }, 0);
            select(id);
          },
        },
      });
    };

    const removeLocal = (ids: ID[]) => {
      mutate((m) => {
        const c = { ...m };
        ids.forEach((id) => delete c[id]);
        return c;
      });
      ids.forEach((id) => persister.schedule(id, "delete", 0));
      if (selectedIdRef.current && ids.includes(selectedIdRef.current)) {
        selectedIdRef.current = null;
        setSelectedId(null);
        setMobilePane("list");
      }
    };

    const deleteForever = async (id: ID) => {
      const n = notesRef.current[id];
      if (!n) return;
      const ok = await confirm({
        title: "Delete permanently?",
        body: `“${displayTitle(n)}” and its version history will be destroyed. This cannot be undone.`,
        confirmLabel: "Delete forever",
        danger: true,
      });
      if (ok) removeLocal([id]);
    };

    const emptyTrash = async () => {
      const ids = Object.values(notesRef.current).filter((n) => n.trashedAt).map((n) => n.id);
      if (!ids.length) return;
      const ok = await confirm({
        title: `Empty trash (${ids.length})?`,
        body: "All notes in Trash and their history will be permanently destroyed.",
        confirmLabel: "Empty trash",
        danger: true,
      });
      if (ok) {
        removeLocal(ids);
        toast({ kind: "success", title: `Destroyed ${ids.length} note${ids.length === 1 ? "" : "s"}` });
      }
    };

    const duplicateNote = (id: ID) => {
      const n = notesRef.current[id];
      if (!n) return;
      createNote({ title: n.title ? `${n.title} (copy)` : "", content: n.content, folderId: n.folderId });
      titleFocusRef.current = null;
      toast({ kind: "success", title: "Note duplicated" });
    };

    const togglePin = (id: ID) => {
      const n = notesRef.current[id];
      if (n) updateNote(id, { pinned: !n.pinned });
    };

    const toggleArchive = (id: ID) => {
      const n = notesRef.current[id];
      if (!n) return;
      updateNote(id, { archived: !n.archived });
      if (!n.archived) {
        toast({
          title: "Note archived",
          action: { label: "Undo", run: () => updateNote(id, { archived: false }) },
        });
      }
    };

    const createFolder = (name = "New folder") => {
      const base = name.trim() || "New folder";
      const existing = new Set(foldersRef.current.map((f) => f.name.toLowerCase()));
      let finalName = base;
      let i = 2;
      while (existing.has(finalName.toLowerCase())) finalName = `${base} ${i++}`;
      const f: Folder = { id: uid(), name: finalName, createdAt: Date.now() };
      commitFolders([...foldersRef.current, f]);
      return f;
    };

    const renameFolder = (id: ID, name: string) => {
      const clean = name.trim().slice(0, 80);
      if (!clean) return;
      commitFolders(foldersRef.current.map((f) => (f.id === id ? { ...f, name: clean } : f)));
    };

    const deleteFolder = async (id: ID) => {
      const f = foldersRef.current.find((x) => x.id === id);
      if (!f) return;
      const inside = Object.values(notesRef.current).filter((n) => n.folderId === id);
      const ok = await confirm({
        title: `Delete folder “${f.name}”?`,
        body: inside.length
          ? `${inside.length} note${inside.length === 1 ? "" : "s"} inside will be kept and moved to All notes.`
          : "The folder is empty.",
        confirmLabel: "Delete folder",
        danger: true,
      });
      if (!ok) return;
      inside.forEach((n) => put({ ...n, folderId: null }));
      commitFolders(foldersRef.current.filter((x) => x.id !== id));
      if (viewRef.current.kind === "folder" && viewRef.current.id === id) setView({ kind: "all" });
    };

    const openWiki = (title: string) => {
      const t = title.trim().toLowerCase();
      const all = Object.values(notesRef.current);
      const hit =
        all.find((n) => !n.trashedAt && n.title.trim().toLowerCase() === t) ??
        all.find((n) => n.title.trim().toLowerCase() === t);
      if (hit) {
        select(hit.id);
        return;
      }
      createNote({ title: title.trim(), folderId: null, content: "" });
      titleFocusRef.current = null;
      toast({ kind: "success", title: `Created “${title.trim()}”`, body: "New note from wiki link." });
    };

    const snapshot = async (id: ID, reason: "auto" | "manual" | "restore" = "manual") => {
      const n = notesRef.current[id];
      if (!n) return;
      await persister.flush();
      await persister.enqueue(() =>
        repo.addRevision({ noteId: n.id, title: n.title, content: n.content, createdAt: Date.now(), reason }),
      );
    };

    const restoreRevision: WorkspaceActions["restoreRevision"] = (rev) => {
      const cur = notesRef.current[rev.noteId];
      if (!cur) return;
      void persister.enqueue(() =>
        repo.addRevision({ noteId: cur.id, title: cur.title, content: cur.content, createdAt: Date.now(), reason: "restore" }),
      );
      snapAt.set(cur.id, Date.now());
      put({ ...cur, title: rev.title, content: rev.content, updatedAt: Date.now() }, 0);
      toast({ kind: "success", title: "Version restored", body: "The previous state was saved to history first." });
    };

    const updateSettings = (p: Partial<Settings>) => {
      const next = { ...settingsRef.current, ...p };
      settingsRef.current = next;
      setSettings(next);
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    };

    const openModal = (m: ModalKind, tab?: SettingsTab) => {
      if (tab) setSettingsTab(tab);
      modalRef.current = m;
      setModal(m);
    };
    const closeModal = () => {
      modalRef.current = null;
      setModal(null);
    };

    const lock = () => {
      if (!vaultRef.current) {
        openModal("settings", "security");
        toast({ kind: "warn", title: "Vault encryption is off", body: "Set a passphrase to enable locking." });
        return;
      }
      void persister.flush().then(() => {
        post({ t: "lock" });
        onLock();
      });
    };

    const plaintextOk = async () =>
      !vaultRef.current ||
      confirm({
        title: "Export unencrypted data?",
        body: "Exports are plaintext so they can be opened anywhere. Store the file somewhere safe.",
        confirmLabel: "Export",
      });

    const exportBackup = async () => {
      if (!(await plaintextOk())) return;
      await persister.flush();
      const all = Object.values(notesRef.current);
      downloadBlob(`cipher-notes-backup_${stamp()}.json`, backupBlob(buildBackup(all, foldersRef.current)));
      toast({ kind: "success", title: `Backup exported`, body: `${all.length} notes, ${foldersRef.current.length} folders.` });
    };

    const exportMarkdownZip = async () => {
      if (!(await plaintextOk())) return;
      await persister.flush();
      const all = Object.values(notesRef.current);
      downloadBlob(`cipher-notes-markdown_${stamp()}.zip`, markdownZip(all, foldersRef.current));
      toast({ kind: "success", title: "Markdown archive exported", body: `${all.length} files.` });
    };

    const exportNote = (id: ID) => {
      const n = notesRef.current[id];
      if (!n) return;
      const folder = foldersRef.current.find((f) => f.id === n.folderId)?.name;
      downloadBlob(`${safeFilename(n.title, "Untitled")}.md`, new Blob([noteToMarkdown(n, folder)], { type: "text/markdown" }));
    };

    const copyNote = async (id: ID) => {
      const n = notesRef.current[id];
      if (!n) return;
      try {
        await navigator.clipboard.writeText(n.content);
        toast({ kind: "success", title: "Markdown copied" });
      } catch {
        toast({ kind: "error", title: "Clipboard unavailable" });
      }
    };

    const importFiles = async (files: File[]) => {
      if (!files.length) return;
      const res = await parseImportFiles(files, foldersRef.current);
      const folderIds = new Set(foldersRef.current.map((f) => f.id));
      const newFolders = res.folders.filter((f) => !folderIds.has(f.id));
      newFolders.forEach((f) => folderIds.add(f.id));
      const toWrite: Note[] = [];
      let skipped = 0;
      for (const n of res.notes) {
        const existing = notesRef.current[n.id];
        if (existing && existing.updatedAt >= n.updatedAt) {
          skipped++;
          continue;
        }
        toWrite.push({ ...n, folderId: n.folderId && folderIds.has(n.folderId) ? n.folderId : null });
      }
      try {
        if (newFolders.length) {
          const merged = [...foldersRef.current, ...newFolders];
          foldersRef.current = merged;
          setFolders(merged);
          await repo.saveFolders(merged);
        }
        if (toWrite.length) {
          await repo.saveNotes(toWrite);
          mutate((m) => {
            const c = { ...m };
            toWrite.forEach((n) => (c[n.id] = n));
            return c;
          });
        }
        post({ t: "folders" });
        toWrite.forEach((n) => post({ t: "note", id: n.id }));
        toast({
          kind: res.errors.length ? "warn" : "success",
          title: `Imported ${toWrite.length} note${toWrite.length === 1 ? "" : "s"}`,
          body: [skipped ? `${skipped} already up to date.` : "", res.errors.slice(0, 3).join(" · ")].filter(Boolean).join(" ") || undefined,
        });
        if (toWrite.length === 1) select(toWrite[0].id);
      } catch (err) {
        toast({ kind: "error", title: "Import failed", body: err instanceof Error ? err.message : String(err) });
      }
    };

    const pickImport = () => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.accept = ".json,.md,.markdown,.txt,application/json,text/markdown,text/plain";
      input.onchange = () => void importFiles(Array.from(input.files ?? []));
      input.click();
    };

    const enableVault = async (passphrase: string) => {
      await persister.flush();
      await repo.enableVault(passphrase);
      vaultRef.current = true;
      setVaultEnabled(true);
      post({ t: "vault" });
      toast({ kind: "success", title: "Vault encrypted", body: "All notes and history are now sealed with AES-256-GCM." });
    };

    const changePassphrase = async (current: string, next: string) => {
      if (!(await repo.verify(current))) return false;
      await persister.flush();
      await repo.enableVault(next);
      post({ t: "vault" });
      toast({ kind: "success", title: "Passphrase changed", body: "Everything was re-encrypted with a new key." });
      return true;
    };

    const disableVault = async (current: string) => {
      if (!(await repo.verify(current))) return false;
      await persister.flush();
      await repo.disableVault();
      vaultRef.current = false;
      setVaultEnabled(false);
      post({ t: "vault" });
      toast({ kind: "warn", title: "Encryption disabled", body: "Notes are now stored as plaintext in this browser." });
      return true;
    };

    const wipeAll = async () => {
      const ok = await confirm({
        title: "Wipe every note on this device?",
        body: "All notes, folders, history and the vault will be destroyed. Export a backup first if you need one.",
        confirmLabel: "Wipe everything",
        danger: true,
        typeToConfirm: "WIPE",
      });
      if (!ok) return;
      persister.dispose();
      await repo.wipe();
      ["cn-settings", "cn-ui", "cn-seeded", "cn-lock"].forEach((k) => {
        try {
          localStorage.removeItem(k);
        } catch {
          /* ignore */
        }
      });
      post({ t: "vault" });
      onReboot();
    };

    return {
      select,
      createNote,
      updateNote,
      trashNote,
      restoreNote,
      deleteForever,
      duplicateNote,
      togglePin,
      toggleArchive,
      emptyTrash,
      createFolder,
      renameFolder,
      deleteFolder,
      openWiki,
      snapshot,
      restoreRevision,
      setView,
      setQuery: setQueryState,
      updateSettings,
      openModal,
      closeModal,
      lock,
      flush: () => persister.flush(),
      exportBackup,
      exportMarkdownZip,
      exportNote,
      copyNote,
      importFiles,
      pickImport,
      enableVault,
      changePassphrase,
      disableVault,
      wipeAll,
      showList: () => setMobilePane("list"),
      openDrawer: () => setDrawerOpen(true),
      registerSearchInput: (el: HTMLInputElement | null) => {
        searchRef.current = el;
      },
      consumeTitleFocus: (id: ID) => {
        if (titleFocusRef.current !== id) return false;
        titleFocusRef.current = null;
        return true;
      },
      focusSearch: () => {
        setMobilePane("list");
        const focus = () => {
          const el = searchRef.current;
          if (el && el.offsetParent !== null && document.activeElement !== el) {
            el.focus();
            el.select();
          }
        };
        focus(); // immediate when the list is already visible
        requestAnimationFrame(focus); // after the list pane mounts on mobile / focus mode
      },
    };
  }, [repo, persister, tabId, toast, confirm, onLock, onReboot]);

  /* ------------------------------------------------------- derived data */
  const deferredQuery = useDeferredValue(query);
  const noteList = useMemo(() => Object.values(notes), [notes]);

  const visible = useMemo(() => {
    const pq = parseQuery(deferredQuery);
    const base = noteList.filter((n) => matchesView(n, view));
    if (!pq.empty) {
      return base
        .map((n) => ({ n, s: scoreNote(getMeta(n), pq) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || b.n.updatedAt - a.n.updatedAt)
        .map((x) => x.n);
    }
    const cmp =
      settings.sort === "title"
        ? (a: Note, b: Note) => displayTitle(a).localeCompare(displayTitle(b), undefined, { sensitivity: "base", numeric: true })
        : settings.sort === "created"
          ? (a: Note, b: Note) => b.createdAt - a.createdAt
          : (a: Note, b: Note) => b.updatedAt - a.updatedAt;
    const pinFirst = view.kind !== "trash";
    return base.sort((a, b) => (pinFirst ? Number(b.pinned) - Number(a.pinned) : 0) || cmp(a, b));
  }, [noteList, view, deferredQuery, settings.sort]);

  const sidebarData = useMemo(() => {
    const counts = { all: 0, pinned: 0, archive: 0, trash: 0 };
    const perFolder: Record<ID, number> = {};
    const tagCounts = new Map<string, number>();
    for (const n of noteList) {
      if (n.trashedAt) {
        counts.trash++;
        continue;
      }
      if (n.archived) {
        counts.archive++;
        continue;
      }
      counts.all++;
      if (n.pinned) counts.pinned++;
      if (n.folderId) perFolder[n.folderId] = (perFolder[n.folderId] ?? 0) + 1;
      for (const t of getMeta(n).tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    }
    const tags = [...tagCounts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    return { counts, perFolder, tags };
  }, [noteList]);

  const selected = selectedId ? (notes[selectedId] ?? null) : null;

  /* ------------------------------------------------------------ effects */
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    lockRef.current = actions.lock;
  }, [actions]);

  useEffect(() => {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({ view, selectedId }));
    } catch {
      /* ignore */
    }
  }, [view, selectedId]);

  useEffect(() => {
    if (saveState === "saved") tickNow();
    if (saveState === "error" && Date.now() - errorToastAt.current > 15_000) {
      errorToastAt.current = Date.now();
      toast({
        kind: "error",
        title: "Storage write failed",
        body: "Retrying automatically. Export a backup from Settings → Data if this persists.",
      });
    }
  }, [saveState, toast]);

  // Initial notices + persistent storage request.
  useEffect(() => {
    if (initial.failed > 0) {
      toast({
        kind: "warn",
        title: `${initial.failed} record${initial.failed === 1 ? "" : "s"} could not be read`,
        body: "They were left untouched on disk. Export a raw dump from Settings → Data to inspect them.",
        duration: 9000,
      });
    }
    if (repo.kv.kind === "memory") {
      toast({ kind: "error", title: "Private storage unavailable", body: "This browser blocks storage — notes will vanish on reload. Export often.", duration: 12000 });
    }
    void navigator.storage?.persisted?.().then((p) => {
      if (!p) void navigator.storage.persist?.();
    });
  }, [initial.failed, repo, toast]);

  // Cross-tab sync.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel("cipher-notes");
    channelRef.current = ch;
    ch.onmessage = (e: MessageEvent) => {
      const msg = e.data as { t?: string; id?: string; from?: string } | null;
      if (!msg || msg.from === tabId) return;
      if (msg.t === "note" && msg.id) {
        const id = msg.id;
        if (persister.has(id)) return;
        repo
          .loadNote(id)
          .then((n) => {
            const next = { ...notesRef.current };
            if (n) next[id] = n;
            else delete next[id];
            notesRef.current = next;
            setNotes(next);
          })
          .catch(() => {});
      } else if (msg.t === "folders") {
        repo
          .loadFolders()
          .then((f) => {
            foldersRef.current = f;
            setFolders(f);
          })
          .catch(() => {});
      } else if (msg.t === "lock") {
        void persister.flush().then(onLock);
      } else if (msg.t === "vault") {
        persister.dispose();
        onReboot();
      }
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, [repo, persister, tabId, onLock, onReboot]);

  // Never lose a keystroke: flush when hidden / unloading.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") void persister.flush();
    };
    const onHide = () => void persister.flush();
    const onBefore = (e: BeforeUnloadEvent) => {
      if (persister.dirty || persister.isFailing) {
        void persister.flush();
        e.preventDefault();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onBefore);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onBefore);
      void persister.flush();
    };
  }, [persister]);

  // Auto-lock on inactivity / when hidden.
  useEffect(() => {
    if (!vaultEnabled) return;
    let last = Date.now();
    const bump = () => {
      last = Date.now();
    };
    const evs = ["pointerdown", "keydown", "wheel", "touchstart", "pointermove"] as const;
    evs.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
    const iv = setInterval(() => {
      const mins = settingsRef.current.autoLockMinutes;
      if (mins > 0 && Date.now() - last > mins * 60_000) lockRef.current();
    }, 5000);
    const onVis = () => {
      if (document.visibilityState === "hidden" && settingsRef.current.lockOnHide) lockRef.current();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      evs.forEach((ev) => window.removeEventListener(ev, bump));
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [vaultEnabled]);

  // Global keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && !e.shiftKey && !e.altKey && (k === "k" || k === "p")) {
        e.preventDefault();
        if (modalRef.current === "palette") actions.closeModal();
        else actions.openModal("palette");
        return;
      }
      if (modalRef.current) return;
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (e.key === "/" && !mod && !e.altKey && !typing) {
        e.preventDefault();
        actions.focusSearch();
        return;
      }
      if (e.altKey && !mod && e.code === "KeyN") {
        e.preventDefault();
        actions.createNote();
      } else if (mod && !e.shiftKey && k === "s") {
        e.preventDefault();
        const id = selectedIdRef.current;
        if (id) void actions.snapshot(id).then(() => toast({ kind: "success", title: "Saved · snapshot added to history" }));
        else void actions.flush();
      } else if (mod && !e.shiftKey && !e.altKey && k === "e") {
        e.preventDefault();
        const order = ["edit", "split", "preview"] as const;
        const cur = order.indexOf(settingsRef.current.viewMode);
        actions.updateSettings({ viewMode: order[(cur + 1) % order.length] });
      } else if (mod && e.key === "\\") {
        e.preventDefault();
        actions.updateSettings({ focusMode: !settingsRef.current.focusMode });
      } else if (mod && e.key === ".") {
        e.preventDefault();
        actions.updateSettings({ showInspector: !settingsRef.current.showInspector });
      } else if (mod && e.shiftKey && k === "f") {
        e.preventDefault();
        actions.focusSearch();
      } else if (mod && e.shiftKey && k === "l") {
        e.preventDefault();
        actions.lock();
      } else if (mod && (e.key === "/" || e.key === "?")) {
        e.preventDefault();
        actions.openModal("shortcuts");
      } else if (mod && e.shiftKey && k === "h") {
        e.preventDefault();
        if (selectedIdRef.current) actions.openModal("history");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions, toast]);

  /* ------------------------------------------------------------- render */
  const state: WorkspaceState = {
    repo,
    notes,
    folders,
    settings,
    view,
    query,
    selected,
    saveState,
    lastSavedAt,
    vaultEnabled,
    storageKind: repo.kv.kind,
    modal,
    settingsTab,
  };

  const onDragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if (!dragging) setDragging(true);
  };
  const onDrop = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    setDragging(false);
    void actions.importFiles(Array.from(e.dataTransfer.files));
  };

  const sidebar = (
    <Sidebar
      view={view}
      folders={folders}
      counts={sidebarData.counts}
      perFolder={sidebarData.perFolder}
      tags={sidebarData.tags}
      vaultEnabled={vaultEnabled}
    />
  );

  return (
    <StateCtx.Provider value={state}>
      <ActionsCtx.Provider value={actions}>
        <div
          className="flex h-dvh flex-col overflow-hidden"
          onDragOver={onDragOver}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target || !e.relatedTarget) setDragging(false);
          }}
          onDrop={onDrop}
        >
          <div className="flex min-h-0 flex-1">
            <aside className={cn("hidden w-[244px] shrink-0 flex-col border-r border-line bg-panel", !settings.focusMode && "lg:flex")}>
              {sidebar}
            </aside>

            {drawerOpen && (
              <div className="fixed inset-0 z-40 flex lg:hidden">
                <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px] animate-fade-in" onClick={() => setDrawerOpen(false)} />
                <aside className="relative flex w-[280px] max-w-[85vw] flex-col border-r border-line bg-panel shadow-2xl animate-slide-up">
                  {sidebar}
                </aside>
              </div>
            )}

            <section
              className={cn(
                "w-full shrink-0 flex-col border-r border-line bg-panel-2 md:w-[300px] xl:w-[340px]",
                mobilePane === "editor" ? "hidden md:flex" : "flex",
                settings.focusMode && "md:hidden",
              )}
            >
              <NoteList notes={visible} selectedId={selectedId} folders={folders} />
            </section>

            <main className={cn("min-w-0 flex-1 flex-col bg-panel", mobilePane === "list" ? "hidden md:flex" : "flex")}>
              <ErrorBoundary
                resetKey={selectedId}
                fallback={(err, reset) => (
                  <div className="m-auto max-w-sm p-6 text-center">
                    <p className="mono-label mb-2 text-danger">Editor fault</p>
                    <p className="mb-4 text-sm text-muted">{err.message}. Your note is safe in storage.</p>
                    <Button onClick={reset}>Reload editor</Button>
                  </div>
                )}
              >
                {selected ? <Editor key={selected.id} note={selected} /> : <EmptyState count={sidebarData.counts.all} />}
              </ErrorBoundary>
            </main>
          </div>

          <StatusBar noteCount={sidebarData.counts.all} />

          <CommandPalette open={modal === "palette"} />
          <SettingsModal open={modal === "settings" || modal === "shortcuts"} />
          {selected && <HistoryModal open={modal === "history"} note={selected} />}

          {dragging && (
            <div className="pointer-events-none fixed inset-0 z-[70] grid place-items-center bg-bg/70 backdrop-blur-sm animate-fade-in">
              <div className="brackets flex flex-col items-center gap-3 rounded-xl border border-dashed border-accent/60 bg-panel px-10 py-8">
                <FileUp className="text-accent" size={28} />
                <p className="mono-label">Drop to import</p>
                <p className="text-xs text-muted">.md · .txt · Cipher Notes .json backup</p>
              </div>
            </div>
          )}
        </div>
      </ActionsCtx.Provider>
    </StateCtx.Provider>
  );
}
