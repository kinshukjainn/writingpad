"use client";

import { memo, useCallback, useDeferredValue, useMemo, type ReactNode } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowDownWideNarrow,
  FileText,
  Folder as FolderIcon,
  Menu,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { useActions, useWs } from "./workspace-context";
import { NOTE_DRAG_TYPE } from "./Sidebar";
import { Button, EmptyHint, Kbd } from "./ui";
import type { Folder, ID, Note, SortMode, View } from "@/lib/types";
import { displayTitle, getMeta } from "@/lib/meta";
import { excerpt, parseQuery } from "@/lib/search";
import { useNow } from "@/lib/stores";
import { cn, formatRelative } from "@/lib/utils";

function viewTitle(view: View, folders: Folder[]): string {
  switch (view.kind) {
    case "all":
      return "All notes";
    case "pinned":
      return "Pinned";
    case "archive":
      return "Archive";
    case "trash":
      return "Trash";
    case "folder":
      return folders.find((f) => f.id === view.id)?.name ?? "Folder";
    case "tag":
      return `#${view.tag}`;
  }
}

function highlight(text: string, terms: string[]): ReactNode {
  if (!terms.length || !text) return text;
  const escaped = terms.filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!escaped.length) return text;
  const re = new RegExp(`(${escaped.join("|")})`, "gi");
  return text.split(re).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="rounded-[3px] bg-accent/20 px-px text-fg">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

const sortLabels: Record<SortMode, string> = { updated: "Last edited", created: "Created", title: "Title A→Z" };

interface RowProps {
  note: Note;
  active: boolean;
  folderName: string | null;
  terms: string[];
}

const NoteRow = memo(function NoteRow({ note, active, folderName, terms }: RowProps) {
  const a = useActions();
  const now = useNow();
  const meta = getMeta(note);
  const body = (terms.length ? excerpt(note.content, terms, 70) : null) ?? meta.snippet;
  const trashed = note.trashedAt !== null;

  const quick = (label: string, icon: ReactNode, run: () => void, danger = false) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        run();
      }}
      className={cn(
        "grid h-6 w-6 place-items-center rounded-md border border-transparent text-muted transition-colors hover:border-line hover:bg-panel",
        danger ? "hover:text-danger" : "hover:text-fg",
      )}
    >
      {icon}
    </button>
  );

  return (
    <li>
      <div
        role="button"
        tabIndex={0}
        draggable={!trashed}
        onDragStart={(e) => {
          e.dataTransfer.setData(NOTE_DRAG_TYPE, note.id);
          e.dataTransfer.setData("text/plain", displayTitle(note));
          e.dataTransfer.effectAllowed = "move";
        }}
        onClick={() => a.select(note.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            a.select(note.id);
          }
        }}
        aria-current={active ? "true" : undefined}
        className={cn(
          "group relative block cursor-pointer rounded-lg border px-3 py-2.5 transition-[background-color,border-color] outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
          active ? "border-line-strong bg-panel shadow-[var(--shadow)]" : "border-transparent hover:border-line hover:bg-panel/70",
        )}
      >
        {active && <span className="absolute top-3 bottom-3 -left-px w-[2px] rounded-full bg-accent" />}
        <div className="flex items-start gap-2">
          <h3 className={cn("min-w-0 flex-1 truncate text-[13.5px] leading-5 font-semibold", note.title.trim() ? "text-fg" : "text-muted italic")}>
            {highlight(displayTitle(note), terms)}
          </h3>
          {note.pinned && !trashed && <Pin size={12} className="mt-1 shrink-0 rotate-45 text-accent group-hover:hidden" />}
          <div className="-mt-0.5 -mr-1 hidden shrink-0 items-center group-hover:flex">
            {trashed ? (
              <>
                {quick("Restore", <RotateCcw size={12} />, () => a.restoreNote(note.id))}
                {quick("Delete forever", <X size={13} />, () => void a.deleteForever(note.id), true)}
              </>
            ) : (
              <>
                {quick(note.pinned ? "Unpin" : "Pin", note.pinned ? <PinOff size={12} /> : <Pin size={12} />, () => a.togglePin(note.id))}
                {quick(note.archived ? "Unarchive" : "Archive", note.archived ? <ArchiveRestore size={12} /> : <Archive size={12} />, () =>
                  a.toggleArchive(note.id),
                )}
                {quick("Move to trash", <Trash2 size={12} />, () => a.trashNote(note.id), true)}
              </>
            )}
          </div>
        </div>
        <p className="mt-1 line-clamp-2 text-[12.5px] leading-[1.45] text-muted">
          {body ? highlight(body, terms) : <span className="opacity-60">Empty note</span>}
        </p>
        <div className="mt-2 flex items-center gap-2 font-mono text-[10.5px] text-muted">
          <span className="shrink-0 tabular-nums">{formatRelative(trashed && note.trashedAt ? note.trashedAt : note.updatedAt, now)}</span>
          {folderName && (
            <span className="inline-flex min-w-0 items-center gap-1 truncate">
              <FolderIcon size={10} className="shrink-0" />
              <span className="truncate">{folderName}</span>
            </span>
          )}
          {meta.tags.slice(0, 2).map((t) => (
            <span key={t} className="truncate text-accent/80">
              #{t}
            </span>
          ))}
          <span className="ml-auto shrink-0 tabular-nums opacity-70">{meta.words}w</span>
        </div>
      </div>
    </li>
  );
});

function NoteListImpl({ notes, selectedId, folders }: { notes: Note[]; selectedId: ID | null; folders: Folder[] }) {
  const ws = useWs();
  const a = useActions();
  const deferredQuery = useDeferredValue(ws.query);
  const terms = useMemo(() => parseQuery(deferredQuery).terms, [deferredQuery]);
  const folderNames = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders]);
  const isTrash = ws.view.kind === "trash";
  const sorts: SortMode[] = ["updated", "created", "title"];
  const { registerSearchInput } = a;
  const searchRef = useCallback((el: HTMLInputElement | null) => registerSearchInput(el), [registerSearchInput]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3">
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" onClick={a.openDrawer}>
          <Menu size={17} />
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[14px] font-semibold text-fg">{viewTitle(ws.view, folders)}</h2>
          <p className="mono-label mt-1 !text-[9.5px]">
            {notes.length} {notes.length === 1 ? "note" : "notes"}
            {ws.query ? " · filtered" : ""}
          </p>
        </div>
        {isTrash ? (
          <Button variant="danger" size="sm" disabled={notes.length === 0} onClick={() => void a.emptyTrash()}>
            <Trash2 size={13} /> Empty
          </Button>
        ) : (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Sort: ${sortLabels[ws.settings.sort]}`}
              title={`Sort: ${sortLabels[ws.settings.sort]} (click to change)`}
              onClick={() => a.updateSettings({ sort: sorts[(sorts.indexOf(ws.settings.sort) + 1) % sorts.length] })}
            >
              <ArrowDownWideNarrow size={16} />
            </Button>
            <Button variant="secondary" size="icon" aria-label="New note" title="New note (Alt+N)" onClick={() => a.createNote()}>
              <SquarePen size={15} />
            </Button>
          </>
        )}
      </div>

      <div className="shrink-0 px-3 pt-3 pb-2">
        <label className="group relative block">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input
            ref={searchRef}
            type="search"
            value={ws.query}
            onChange={(e) => a.setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                a.setQuery("");
                e.currentTarget.blur();
              } else if (e.key === "Enter" && notes[0]) {
                a.select(notes[0].id);
              }
            }}
            placeholder="Search notes, #tags, “phrases”"
            aria-label="Search notes"
            className="field !h-9 pr-16 pl-8 [&::-webkit-search-cancel-button]:hidden"
          />
          <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
            {ws.query ? (
              <button type="button" aria-label="Clear search" className="grid h-5 w-5 place-items-center rounded text-muted hover:text-fg" onClick={() => a.setQuery("")}>
                <X size={13} />
              </button>
            ) : (
              <Kbd className="hidden sm:inline-flex">/</Kbd>
            )}
          </span>
        </label>
        {!isTrash && (
          <div className="mt-2 flex items-center justify-between px-0.5">
            <span className="mono-label !text-[9.5px]">Sorted · {sortLabels[ws.settings.sort]}</span>
          </div>
        )}
        {isTrash && <p className="mt-2 px-0.5 text-[11px] text-muted">Notes in Trash are destroyed after 30 days.</p>}
      </div>

      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3" aria-label="Notes">
        {notes.map((n) => (
          <NoteRow key={n.id} note={n} active={n.id === selectedId} folderName={n.folderId ? (folderNames.get(n.folderId) ?? null) : null} terms={terms} />
        ))}
        {notes.length === 0 && (
          <EmptyHint
            icon={ws.query ? <Search size={18} /> : <FileText size={18} />}
            title={ws.query ? "No matches" : isTrash ? "Trash is empty" : "Nothing here yet"}
            body={ws.query ? "Try fewer words, or search a #tag." : isTrash ? "Deleted notes land here first." : "Create a note to get started."}
          >
            {!ws.query && !isTrash && (
              <Button variant="primary" size="sm" onClick={() => a.createNote()}>
                <SquarePen size={13} /> New note
              </Button>
            )}
          </EmptyHint>
        )}
      </ul>
    </div>
  );
}

export const NoteList = memo(NoteListImpl);
