"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  BookOpen,
  Columns2,
  Command,
  CornerDownLeft,
  Download,
  FileArchive,
  FilePlus2,
  FileText,
  FileUp,
  FolderPlus,
  History,
  Keyboard,
  Lock,
  Maximize2,
  Monitor,
  Moon,
  PanelRight,
  PenLine,
  Pin,
  Search,
  Settings2,
  ShieldCheck,
  Sun,
  Trash2,
} from "lucide-react";
import { useActions, useWs } from "./workspace-context";
import { Kbd, Modal } from "./ui";
import { displayTitle, getMeta } from "@/lib/meta";
import { fuzzyScore } from "@/lib/search";
import { useModKey, useNow, useTheme } from "@/lib/stores";
import { cn, formatRelative } from "@/lib/utils";

interface Item {
  id: string;
  group: "Notes" | "Actions" | "Create";
  label: string;
  sub?: string;
  icon: ReactNode;
  hint?: string;
  keywords?: string;
  run: () => void;
}

function PaletteBody() {
  const ws = useWs();
  const a = useActions();
  const theme = useTheme();
  const mod = useModKey();
  const now = useNow();
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const sel = ws.selected;

  const commands = useMemo<Item[]>(() => {
    const c: Item[] = [
      { id: "new", group: "Actions", label: "New note", icon: <FilePlus2 size={15} />, hint: "Alt N", run: () => a.createNote() },
      { id: "folder", group: "Actions", label: "New folder", icon: <FolderPlus size={15} />, run: () => a.createFolder() },
      { id: "search", group: "Actions", label: "Search notes", icon: <Search size={15} />, hint: `${mod}⇧F`, run: a.focusSearch },
      { id: "v-edit", group: "Actions", label: "View: Write", icon: <PenLine size={15} />, keywords: "mode editor", run: () => a.updateSettings({ viewMode: "edit" }) },
      { id: "v-split", group: "Actions", label: "View: Split", icon: <Columns2 size={15} />, keywords: "mode side by side", run: () => a.updateSettings({ viewMode: "split" }) },
      { id: "v-read", group: "Actions", label: "View: Read", icon: <BookOpen size={15} />, keywords: "mode preview", run: () => a.updateSettings({ viewMode: "preview" }) },
      { id: "focus", group: "Actions", label: ws.settings.focusMode ? "Exit focus mode" : "Enter focus mode", icon: <Maximize2 size={15} />, hint: `${mod}\\`, run: () => a.updateSettings({ focusMode: !ws.settings.focusMode }) },
      { id: "inspector", group: "Actions", label: ws.settings.showInspector ? "Hide inspector" : "Show inspector", icon: <PanelRight size={15} />, hint: `${mod}.`, keywords: "outline backlinks", run: () => a.updateSettings({ showInspector: !ws.settings.showInspector }) },
      { id: "t-light", group: "Actions", label: "Theme: Light", icon: <Sun size={15} />, run: () => theme.setPref("light") },
      { id: "t-dark", group: "Actions", label: "Theme: Dark", icon: <Moon size={15} />, run: () => theme.setPref("dark") },
      { id: "t-system", group: "Actions", label: "Theme: System", icon: <Monitor size={15} />, run: () => theme.setPref("system") },
      ws.vaultEnabled
        ? { id: "lock", group: "Actions", label: "Lock vault", icon: <Lock size={15} />, hint: `${mod}⇧L`, run: a.lock }
        : { id: "encrypt", group: "Actions", label: "Encrypt vault with a passphrase", icon: <ShieldCheck size={15} />, keywords: "security password", run: () => a.openModal("settings", "security") },
      { id: "export", group: "Actions", label: "Export backup (.json)", icon: <Download size={15} />, run: () => void a.exportBackup() },
      { id: "export-md", group: "Actions", label: "Export all as Markdown (.zip)", icon: <FileArchive size={15} />, run: () => void a.exportMarkdownZip() },
      { id: "import", group: "Actions", label: "Import notes…", icon: <FileUp size={15} />, keywords: "markdown json backup restore", run: a.pickImport },
      { id: "settings", group: "Actions", label: "Open settings", icon: <Settings2 size={15} />, run: () => a.openModal("settings") },
      { id: "shortcuts", group: "Actions", label: "Keyboard shortcuts", icon: <Keyboard size={15} />, hint: `${mod}/`, run: () => a.openModal("shortcuts") },
      { id: "go-all", group: "Actions", label: "Go to All notes", icon: <FileText size={15} />, run: () => a.setView({ kind: "all" }) },
      { id: "go-pinned", group: "Actions", label: "Go to Pinned", icon: <Pin size={15} />, run: () => a.setView({ kind: "pinned" }) },
      { id: "go-archive", group: "Actions", label: "Go to Archive", icon: <Archive size={15} />, run: () => a.setView({ kind: "archive" }) },
      { id: "go-trash", group: "Actions", label: "Go to Trash", icon: <Trash2 size={15} />, run: () => a.setView({ kind: "trash" }) },
    ];
    if (sel && !sel.trashedAt) {
      c.splice(
        1,
        0,
        { id: "pin", group: "Actions", label: sel.pinned ? "Unpin current note" : "Pin current note", icon: <Pin size={15} />, run: () => a.togglePin(sel.id) },
        { id: "history", group: "Actions", label: "Version history of current note", icon: <History size={15} />, hint: `${mod}⇧H`, run: () => a.openModal("history") },
        { id: "export-note", group: "Actions", label: "Export current note (.md)", icon: <Download size={15} />, run: () => a.exportNote(sel.id) },
        { id: "trash", group: "Actions", label: "Move current note to trash", icon: <Trash2 size={15} />, run: () => a.trashNote(sel.id) },
      );
    }
    return c;
  }, [a, mod, sel, theme, ws.settings.focusMode, ws.settings.showInspector, ws.vaultEnabled]);

  const items = useMemo<Item[]>(() => {
    const raw = q.trim();
    const commandOnly = raw.startsWith(">");
    const query = commandOnly ? raw.slice(1).trim() : raw;
    const ql = query.toLowerCase();

    const noteItems: Item[] = commandOnly
      ? []
      : Object.values(ws.notes)
          .filter((n) => !n.trashedAt)
          .map((n) => {
            let s = query ? fuzzyScore(displayTitle(n), query) : n.updatedAt / 1e12;
            if (query && s === 0 && ql.length > 2 && getMeta(n).lowerBody.includes(ql)) s = 3;
            return { n, s };
          })
          .filter((x) => x.s > 0)
          .sort((x, y) => y.s - x.s)
          .slice(0, query ? 8 : 6)
          .map(({ n }) => ({
            id: `note-${n.id}`,
            group: "Notes" as const,
            label: displayTitle(n),
            sub: `${formatRelative(n.updatedAt, now)}${n.archived ? " · archived" : ""}`,
            icon: n.pinned ? <Pin size={15} className="rotate-45" /> : <FileText size={15} />,
            run: () => a.select(n.id),
          }));

    const cmdItems = commands
      .map((c) => ({ c, s: query ? Math.max(fuzzyScore(c.label, query), c.keywords ? fuzzyScore(c.keywords, query) * 0.6 : 0) : 1 }))
      .filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s)
      .slice(0, query ? 10 : 8)
      .map((x) => x.c);

    const out = [...noteItems, ...cmdItems];
    if (query && !commandOnly && !Object.values(ws.notes).some((n) => n.title.trim().toLowerCase() === ql)) {
      out.push({
        id: "create",
        group: "Create",
        label: `Create note “${query}”`,
        icon: <FilePlus2 size={15} />,
        run: () => a.createNote({ title: query }),
      });
    }
    return out;
  }, [q, ws.notes, commands, a, now]);

  const active = Math.min(index, Math.max(0, items.length - 1));

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const exec = (it: Item | undefined) => {
    if (!it) return;
    a.closeModal();
    // Let the palette unmount before running (some commands open other dialogs).
    requestAnimationFrame(() => it.run());
  };

  let lastGroup = "";

  return (
    <div>
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Command size={16} className="shrink-0 text-accent" />
        <input
          data-autofocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((active + 1) % Math.max(items.length, 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((active - 1 + items.length) % Math.max(items.length, 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              exec(items[active]);
            }
          }}
          placeholder="Search notes or type > for commands…"
          aria-label="Command palette"
          className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-muted"
          autoComplete="off"
          spellCheck={false}
        />
        <Kbd>ESC</Kbd>
      </div>
      <div ref={listRef} className="max-h-[min(60vh,440px)] overflow-y-auto p-1.5" role="listbox">
        {items.length === 0 && <p className="px-3 py-8 text-center font-mono text-xs text-muted">{"// no results"}</p>}
        {items.map((it, i) => {
          const header = it.group !== lastGroup ? it.group : null;
          lastGroup = it.group;
          return (
            <div key={it.id}>
              {header && <div className="mono-label px-3 pt-3 pb-1.5">{header}</div>}
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                data-index={i}
                onMouseMove={() => i !== active && setIndex(i)}
                onClick={() => exec(it)}
                className={cn(
                  "flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-[13.5px] transition-colors",
                  i === active ? "bg-sunken text-fg" : "text-fg-2",
                )}
              >
                <span className={cn("shrink-0", i === active ? "text-accent" : "text-muted")}>{it.icon}</span>
                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                {it.sub && <span className="shrink-0 font-mono text-[10.5px] text-muted">{it.sub}</span>}
                {it.hint && <Kbd>{it.hint}</Kbd>}
                {i === active && <CornerDownLeft size={13} className="shrink-0 text-muted" />}
              </button>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4 border-t border-line px-4 py-2 font-mono text-[10px] text-muted">
        <span>↑↓ navigate</span>
        <span>↵ open</span>
        <span>&gt; commands only</span>
      </div>
    </div>
  );
}

export function CommandPalette({ open }: { open: boolean }) {
  const a = useActions();
  return (
    <Modal open={open} onClose={a.closeModal} label="Command palette" className="max-w-xl overflow-hidden">
      {open && <PaletteBody />}
    </Modal>
  );
}
