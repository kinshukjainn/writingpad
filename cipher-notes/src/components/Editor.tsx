"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bold,
  BookOpen,
  Brackets,
  Camera,
  ChevronRight,
  ClipboardCopy,
  Code,
  Columns2,
  CopyPlus,
  Download,
  FilePlus2,
  Folder as FolderIcon,
  Heading1,
  Heading2,
  Heading3,
  History,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  MoreHorizontal,
  PanelRight,
  PenLine,
  Pin,
  PinOff,
  Quote,
  RotateCcw,
  SquareCode,
  Strikethrough,
  Table,
  Trash2,
} from "lucide-react";
import { useActions, useWs } from "./workspace-context";
import { MarkdownView, type MdHandlers } from "./MarkdownView";
import { Inspector } from "./Inspector";
import { Button, Segmented } from "./ui";
import * as cmd from "@/lib/editor-commands";
import { caretCoords } from "@/lib/caret";
import { docStats, extractHeadings, toggleTaskAtLine, type Heading } from "@/lib/markdown";
import { displayTitle, getMeta } from "@/lib/meta";
import { fuzzyScore } from "@/lib/search";
import { setCursor, useModKey, useNow } from "@/lib/stores";
import type { LineWidth, Note, ViewMode } from "@/lib/types";
import { cn, formatRelative } from "@/lib/utils";

const widthClass: Record<LineWidth, string> = {
  narrow: "max-w-[660px]",
  normal: "max-w-[800px]",
  wide: "max-w-none",
};

interface Suggest {
  start: number;
  query: string;
  index: number;
  top: number;
  left: number;
}

type SuggestItem = { kind: "note"; note: Note } | { kind: "new"; title: string };

/* ------------------------------------------------------------------ menu */

function MoreMenu({ items }: { items: Array<{ label: string; icon: ReactNode; run: () => void; danger?: boolean; hint?: string } | "sep"> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <Button variant="ghost" size="icon" aria-label="More actions" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <MoreHorizontal size={17} />
      </Button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-30 mt-1.5 w-56 rounded-lg border border-line bg-panel p-1 shadow-[var(--shadow)] animate-pop-in">
          {items.map((it, i) =>
            it === "sep" ? (
              <div key={`s${i}`} className="my-1 h-px bg-line" />
            ) : (
              <button
                key={it.label}
                role="menuitem"
                type="button"
                onClick={() => {
                  setOpen(false);
                  it.run();
                }}
                className={cn(
                  "flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] transition-colors",
                  it.danger ? "text-danger hover:bg-danger/10" : "text-fg-2 hover:bg-sunken hover:text-fg",
                )}
              >
                <span className="opacity-80">{it.icon}</span>
                <span className="flex-1">{it.label}</span>
                {it.hint && <span className="font-mono text-[10px] text-muted">{it.hint}</span>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- toolbar */

function ToolButton({ label, onRun, children }: { label: string; onRun: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onRun}
      className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-sunken hover:text-fg"
    >
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------- editor */

export function Editor({ note }: { note: Note }) {
  const ws = useWs();
  const a = useActions();
  const mod = useModKey();
  const now = useNow();
  const { settings } = ws;
  const readOnly = note.trashedAt !== null;
  const mode: ViewMode = readOnly ? "preview" : settings.viewMode;

  const taRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const editScrollRef = useRef<HTMLDivElement>(null);
  const previewScrollRef = useRef<HTMLDivElement>(null);
  const [suggest, setSuggest] = useState<Suggest | null>(null);

  const stats = useMemo(() => docStats(note.content), [note.content]);
  const headings = useMemo(() => extractHeadings(note.content), [note.content]);
  const tags = getMeta(note).tags;
  const folderName = note.folderId ? ws.folders.find((f) => f.id === note.folderId)?.name : undefined;

  /* -- focus title for brand-new notes */
  useEffect(() => {
    if (a.consumeTitleFocus(note.id)) titleRef.current?.focus();
  }, [a, note.id]);

  /* -- auto-growing textarea */
  const fit = useCallback(() => {
    const ta = taRef.current;
    if (!ta) return;
    const sc = editScrollRef.current;
    const st = sc?.scrollTop ?? 0;
    ta.style.height = "auto";
    ta.style.height = `${ta.scrollHeight}px`;
    if (sc && sc.scrollTop !== st) sc.scrollTop = st;
  }, []);

  useLayoutEffect(() => {
    fit();
  }, [fit, note.content, mode, settings.fontSize, settings.lineWidth, settings.editorFont, settings.showInspector, settings.focusMode]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta || typeof ResizeObserver === "undefined") return;
    let width = ta.clientWidth;
    const ro = new ResizeObserver(() => {
      if (ta.clientWidth !== width) {
        width = ta.clientWidth;
        fit();
      }
    });
    ro.observe(ta);
    return () => ro.disconnect();
  }, [fit, mode]);

  const reportCursor = useCallback(() => {
    const ta = taRef.current;
    if (!ta) return;
    const { line, col } = cmd.caretLineCol(ta.value, ta.selectionStart);
    setCursor(line, col);
  }, []);

  /* -- [[wiki link]] autocomplete */
  const suggestItems = useMemo<SuggestItem[]>(() => {
    if (!suggest) return [];
    const q = suggest.query.trim();
    const scored = Object.values(ws.notes)
      .filter((n) => n.id !== note.id && !n.trashedAt)
      .map((n) => ({ n, s: q ? fuzzyScore(displayTitle(n), q) : 1 + n.updatedAt / 1e13 }))
      .filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s)
      .slice(0, 7)
      .map((x): SuggestItem => ({ kind: "note", note: x.n }));
    const exact = scored.some((it) => it.kind === "note" && it.note.title.trim().toLowerCase() === q.toLowerCase());
    if (q && !exact) scored.push({ kind: "new", title: q });
    return scored;
  }, [suggest, ws.notes, note.id]);

  const refreshSuggest = (ta: HTMLTextAreaElement) => {
    const pos = ta.selectionStart;
    if (pos !== ta.selectionEnd) {
      if (suggest) setSuggest(null);
      return;
    }
    const before = ta.value.slice(Math.max(0, pos - 80), pos);
    const m = /\[\[([^[\]\n|]{0,60})$/.exec(before);
    if (!m) {
      if (suggest) setSuggest(null);
      return;
    }
    const start = pos - m[1].length;
    const c = caretCoords(ta, start);
    const wrapper = ta.parentElement;
    const maxLeft = (wrapper?.clientWidth ?? 600) - 290;
    setSuggest((s) => ({
      start,
      query: m[1],
      index: s && s.start === start ? s.index : 0,
      top: ta.offsetTop + c.top + c.height + 4,
      left: Math.max(0, Math.min(ta.offsetLeft + c.left - 8, maxLeft)),
    }));
  };

  const acceptSuggest = (item: SuggestItem) => {
    const ta = taRef.current;
    if (!ta || !suggest) return;
    const title = item.kind === "note" ? displayTitle(item.note) : item.title.trim();
    const end = ta.selectionStart;
    const hasClose = ta.value.slice(end, end + 2) === "]]";
    const insert = title + "]]";
    cmd.applyEdit(ta, {
      from: suggest.start,
      to: hasClose ? end + 2 : end,
      insert,
      selStart: suggest.start + insert.length,
      selEnd: suggest.start + insert.length,
    });
    setSuggest(null);
  };

  /* -- edits */
  const run = (fn: (s: cmd.Sel) => cmd.Edit) => {
    const ta = taRef.current;
    if (!ta || readOnly) return;
    cmd.applyEdit(ta, fn({ value: ta.value, start: ta.selectionStart, end: ta.selectionEnd }));
    reportCursor();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    if (suggest && suggestItems.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const d = e.key === "ArrowDown" ? 1 : -1;
        setSuggest({ ...suggest, index: (suggest.index + d + suggestItems.length) % suggestItems.length });
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        acceptSuggest(suggestItems[Math.min(suggest.index, suggestItems.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSuggest(null);
        return;
      }
    }
    if (e.nativeEvent.isComposing) return;
    const modk = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    const sel: cmd.Sel = { value: ta.value, start: ta.selectionStart, end: ta.selectionEnd };
    let edit: cmd.Edit | null = null;

    if (modk && !e.shiftKey && !e.altKey && k === "b") edit = cmd.wrap(sel, "**");
    else if (modk && !e.shiftKey && !e.altKey && k === "i") edit = cmd.wrap(sel, "*");
    else if (modk && e.shiftKey && k === "k") edit = cmd.link(sel);
    else if (modk && e.shiftKey && k === "x") edit = cmd.wrap(sel, "~~");
    else if (modk && e.altKey && /^Digit[1-3]$/.test(e.code)) edit = cmd.setHeading(sel, Number(e.code.slice(5)));
    else if (modk && e.shiftKey && e.code === "Digit7") edit = cmd.toggleList(sel, "number");
    else if (modk && e.shiftKey && e.code === "Digit8") edit = cmd.toggleList(sel, "bullet");
    else if (modk && e.shiftKey && e.code === "Digit9") edit = cmd.toggleList(sel, "task");
    else if (modk && e.key === "Enter") edit = cmd.toggleTaskAtCaret(sel);
    else if (e.key === "Tab" && !modk && !e.altKey) edit = cmd.indent(sel, e.shiftKey);
    else if (e.key === "Enter" && !e.shiftKey && !modk && !e.altKey) edit = cmd.continueList(sel);
    else if (e.key === "Escape") {
      ta.blur();
      return;
    }

    if (edit) {
      e.preventDefault();
      cmd.applyEdit(ta, edit);
      reportCursor();
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const text = e.clipboardData.getData("text/plain").trim();
    const { selectionStart: s, selectionEnd: en } = ta;
    if (s !== en && /^https?:\/\/\S+$/i.test(text)) {
      e.preventDefault();
      const label = ta.value.slice(s, en);
      const insert = `[${label}](${text})`;
      cmd.applyEdit(ta, { from: s, to: en, insert, selStart: s + insert.length, selEnd: s + insert.length });
    }
  };

  /* -- preview handlers */
  const titles = useMemo(
    () => new Set(Object.values(ws.notes).filter((n) => !n.trashedAt).map((n) => n.title.trim().toLowerCase())),
    [ws.notes],
  );

  const content = note.content;
  const noteId = note.id;
  const handlers = useMemo<MdHandlers>(
    () => ({
      onToggleTask: readOnly
        ? undefined
        : (line) => {
            const next = toggleTaskAtLine(content, line);
            if (next !== content) a.updateNote(noteId, { content: next });
          },
      onOpenWiki: (t) => a.openWiki(t),
      wikiExists: (t) => titles.has(t.trim().toLowerCase()),
    }),
    [a, content, noteId, readOnly, titles],
  );

  /* -- scroll sync + outline navigation */
  const onEditScroll = () => {
    if (mode !== "split") return;
    const s = editScrollRef.current;
    const p = previewScrollRef.current;
    if (!s || !p) return;
    const max = s.scrollHeight - s.clientHeight;
    const ratio = max > 0 ? s.scrollTop / max : 0;
    p.scrollTop = ratio * (p.scrollHeight - p.clientHeight);
  };

  const jumpTo = (h: Heading) => {
    if (mode === "preview") {
      const p = previewScrollRef.current;
      const el = p?.querySelector<HTMLElement>(`[id="${CSS.escape(h.slug)}"]`);
      if (p && el) p.scrollTo({ top: el.offsetTop - 20, behavior: "smooth" });
      return;
    }
    const ta = taRef.current;
    const sc = editScrollRef.current;
    if (!ta || !sc) return;
    const off = cmd.offsetOfLine(ta.value, h.line);
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(off, off);
    const c = caretCoords(ta, off);
    sc.scrollTo({ top: ta.offsetTop + c.top - 28, behavior: "smooth" });
    reportCursor();
  };

  const modeOptions = [
    { value: "edit" as const, label: "Write", icon: <PenLine size={13} /> },
    { value: "split" as const, label: "Split", icon: <Columns2 size={13} /> },
    { value: "preview" as const, label: "Read", icon: <BookOpen size={13} /> },
  ];

  const fontStyle = { fontSize: `${settings.fontSize}px` };
  const editorFont = settings.editorFont === "mono" ? "font-mono" : "font-sans";

  return (
    <div className="flex h-full min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-2 sm:px-4">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={a.showList} aria-label="Back to notes">
            <ArrowLeft size={17} />
          </Button>
          <div className="flex min-w-0 flex-1 items-center gap-1.5 font-mono text-[11px] text-muted">
            <span className="hidden items-center gap-1.5 sm:inline-flex">
              <FolderIcon size={12} />
              {folderName ?? (note.archived ? "Archive" : readOnly ? "Trash" : "Notes")}
              <ChevronRight size={12} />
            </span>
            <span className="truncate text-fg-2">{displayTitle(note)}</span>
          </div>
          {!readOnly && (
            <Segmented ariaLabel="View mode" size="sm" value={settings.viewMode} options={modeOptions} onChange={(v) => a.updateSettings({ viewMode: v })} />
          )}
          <div className="flex items-center">
            {!readOnly && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={note.pinned ? "Unpin" : "Pin"}
                title={note.pinned ? "Unpin" : "Pin to top"}
                onClick={() => a.togglePin(note.id)}
                className={note.pinned ? "text-accent hover:text-accent" : undefined}
              >
                {note.pinned ? <PinOff size={16} /> : <Pin size={16} />}
              </Button>
            )}
            <Button variant="ghost" size="icon" aria-label="Version history" title={`Version history (${mod}⇧H)`} onClick={() => a.openModal("history")}>
              <History size={16} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={cn("hidden xl:inline-flex", settings.showInspector && "text-fg")}
              aria-label="Toggle inspector"
              title={`Inspector (${mod}.)`}
              onClick={() => a.updateSettings({ showInspector: !settings.showInspector })}
            >
              <PanelRight size={16} />
            </Button>
            <MoreMenu
              items={
                readOnly
                  ? [
                      { label: "Restore note", icon: <RotateCcw size={14} />, run: () => a.restoreNote(note.id) },
                      { label: "Export .md", icon: <Download size={14} />, run: () => a.exportNote(note.id) },
                      "sep",
                      { label: "Delete forever", icon: <Trash2 size={14} />, run: () => void a.deleteForever(note.id), danger: true },
                    ]
                  : [
                      { label: "Snapshot version", icon: <Camera size={14} />, hint: `${mod}S`, run: () => void a.snapshot(note.id) },
                      { label: "Duplicate", icon: <CopyPlus size={14} />, run: () => a.duplicateNote(note.id) },
                      { label: "Copy markdown", icon: <ClipboardCopy size={14} />, run: () => void a.copyNote(note.id) },
                      { label: "Export .md", icon: <Download size={14} />, run: () => a.exportNote(note.id) },
                      {
                        label: note.archived ? "Unarchive" : "Archive",
                        icon: note.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />,
                        run: () => a.toggleArchive(note.id),
                      },
                      "sep",
                      { label: "Move to trash", icon: <Trash2 size={14} />, run: () => a.trashNote(note.id), danger: true },
                    ]
              }
            />
          </div>
        </header>

        {readOnly && (
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-danger/25 bg-danger/[0.06] px-4 py-2.5 sm:px-8">
            <Trash2 size={15} className="text-danger" />
            <p className="flex-1 text-[13px] text-fg-2">
              In Trash since {formatRelative(note.trashedAt ?? now, now)} — read-only.
            </p>
            <Button size="sm" variant="secondary" onClick={() => a.restoreNote(note.id)}>
              <RotateCcw size={13} /> Restore
            </Button>
            <Button size="sm" variant="danger" onClick={() => void a.deleteForever(note.id)}>
              Delete forever
            </Button>
          </div>
        )}

        {/* Title & meta */}
        <div className="shrink-0 px-4 pt-5 pb-3 sm:px-8">
          <div className={cn("mx-auto", mode !== "split" && widthClass[settings.lineWidth])}>
            <input
              ref={titleRef}
              value={note.title}
              readOnly={readOnly}
              placeholder="Untitled"
              aria-label="Note title"
              maxLength={300}
              onChange={(e) => a.updateNote(note.id, { title: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" || (e.key === "ArrowDown" && e.currentTarget.selectionStart === e.currentTarget.value.length)) {
                  e.preventDefault();
                  const ta = taRef.current;
                  if (ta) {
                    ta.focus();
                    ta.setSelectionRange(0, 0);
                  }
                }
              }}
              className="w-full bg-transparent text-[24px] leading-tight font-semibold tracking-[-0.02em] text-fg outline-none placeholder:text-muted/50 sm:text-[28px]"
            />
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 font-mono text-[11px] text-muted">
              <label className="relative inline-flex items-center gap-1.5 rounded-md border border-line bg-panel-2 py-0.5 pr-1.5 pl-2 hover:border-line-strong">
                <FolderIcon size={11} />
                <select
                  value={note.folderId ?? ""}
                  disabled={readOnly}
                  onChange={(e) => a.updateNote(note.id, { folderId: e.target.value || null })}
                  className="max-w-[160px] cursor-pointer appearance-none truncate bg-transparent pr-1 text-fg-2 outline-none"
                  aria-label="Folder"
                >
                  <option value="">No folder</option>
                  {ws.folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <span title={new Date(note.updatedAt).toLocaleString()}>edited {formatRelative(note.updatedAt, now)}</span>
              <span className="opacity-40">/</span>
              <span>{stats.words.toLocaleString()} words</span>
              <span className="opacity-40">/</span>
              <span>{stats.readingMinutes} min</span>
              {stats.tasksTotal > 0 && (
                <>
                  <span className="opacity-40">/</span>
                  <span className={stats.tasksDone === stats.tasksTotal ? "text-accent" : undefined}>
                    {stats.tasksDone}/{stats.tasksTotal} tasks
                  </span>
                </>
              )}
              {tags.map((t) => (
                <button key={t} type="button" onClick={() => a.setView({ kind: "tag", tag: t })} className="text-accent/90 hover:text-accent hover:underline">
                  #{t}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Formatting toolbar */}
        {mode !== "preview" && (
          <div className="shrink-0 border-y border-line bg-panel-2/60">
            <div className="flex items-center gap-0.5 overflow-x-auto px-3 py-1 [scrollbar-width:none] sm:px-7">
              <ToolButton label={`Heading 1 (${mod}⌥1)`} onRun={() => run((s) => cmd.setHeading(s, 1))}>
                <Heading1 size={15} />
              </ToolButton>
              <ToolButton label={`Heading 2 (${mod}⌥2)`} onRun={() => run((s) => cmd.setHeading(s, 2))}>
                <Heading2 size={15} />
              </ToolButton>
              <ToolButton label={`Heading 3 (${mod}⌥3)`} onRun={() => run((s) => cmd.setHeading(s, 3))}>
                <Heading3 size={15} />
              </ToolButton>
              <span className="mx-1 h-4 w-px shrink-0 bg-line" />
              <ToolButton label={`Bold (${mod}B)`} onRun={() => run((s) => cmd.wrap(s, "**"))}>
                <Bold size={15} />
              </ToolButton>
              <ToolButton label={`Italic (${mod}I)`} onRun={() => run((s) => cmd.wrap(s, "*"))}>
                <Italic size={15} />
              </ToolButton>
              <ToolButton label={`Strikethrough (${mod}⇧X)`} onRun={() => run((s) => cmd.wrap(s, "~~"))}>
                <Strikethrough size={15} />
              </ToolButton>
              <ToolButton label="Inline code" onRun={() => run((s) => cmd.wrap(s, "`", "`", "code"))}>
                <Code size={15} />
              </ToolButton>
              <span className="mx-1 h-4 w-px shrink-0 bg-line" />
              <ToolButton label={`Bulleted list (${mod}⇧8)`} onRun={() => run((s) => cmd.toggleList(s, "bullet"))}>
                <List size={15} />
              </ToolButton>
              <ToolButton label={`Numbered list (${mod}⇧7)`} onRun={() => run((s) => cmd.toggleList(s, "number"))}>
                <ListOrdered size={15} />
              </ToolButton>
              <ToolButton label={`Checklist (${mod}⇧9)`} onRun={() => run((s) => cmd.toggleList(s, "task"))}>
                <ListChecks size={15} />
              </ToolButton>
              <ToolButton label="Quote" onRun={() => run((s) => cmd.toggleList(s, "quote"))}>
                <Quote size={15} />
              </ToolButton>
              <span className="mx-1 h-4 w-px shrink-0 bg-line" />
              <ToolButton label={`Link (${mod}⇧K)`} onRun={() => run(cmd.link)}>
                <Link2 size={15} />
              </ToolButton>
              <ToolButton label="Link to note [[ ]]" onRun={() => run(cmd.wikiLink)}>
                <Brackets size={15} />
              </ToolButton>
              <ToolButton label="Image" onRun={() => run((s) => cmd.wrap(s, "![", "](https://)", "alt text"))}>
                <ImageIcon size={15} />
              </ToolButton>
              <ToolButton label="Code block" onRun={() => run(cmd.codeBlock)}>
                <SquareCode size={15} />
              </ToolButton>
              <ToolButton label="Table" onRun={() => run((s) => cmd.insertBlock(s, cmd.TABLE_TEMPLATE, 2))}>
                <Table size={15} />
              </ToolButton>
              <ToolButton label="Divider" onRun={() => run((s) => cmd.insertBlock(s, "---"))}>
                <Minus size={15} />
              </ToolButton>
              <div className="ml-auto hidden shrink-0 pl-3 font-mono text-[10px] whitespace-nowrap text-muted 2xl:block">
                type <span className="text-fg-2">[[</span> to link a note
              </div>
            </div>
          </div>
        )}

        {/* Body */}
        <div className={cn("flex min-h-0 flex-1", mode === "preview" && "border-t border-line")}>
          {mode !== "preview" && (
            <div
              ref={editScrollRef}
              onScroll={onEditScroll}
              className={cn("relative min-w-0 flex-1 overflow-y-auto", mode === "split" && "md:border-r md:border-line")}
            >
              <div className={cn("relative mx-auto px-4 pt-6 pb-[40vh] sm:px-8", mode === "edit" && widthClass[settings.lineWidth])}>
                <textarea
                  ref={taRef}
                  value={note.content}
                  onChange={(e) => {
                    a.updateNote(note.id, { content: e.target.value });
                    refreshSuggest(e.target);
                    reportCursor();
                  }}
                  onKeyDown={onKeyDown}
                  onKeyUp={(e) => {
                    if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") {
                      reportCursor();
                      if (suggest && (e.key === "ArrowLeft" || e.key === "ArrowRight")) refreshSuggest(e.currentTarget);
                    }
                  }}
                  onClick={(e) => {
                    reportCursor();
                    if (suggest) refreshSuggest(e.currentTarget);
                  }}
                  onFocus={reportCursor}
                  onBlur={() => setTimeout(() => setSuggest(null), 120)}
                  onPaste={onPaste}
                  spellCheck={settings.spellcheck}
                  placeholder={"Start writing…\n\nMarkdown works here — # heading, - list, - [ ] task, **bold**, [[Note]] links, #tags."}
                  aria-label="Note content"
                  className={cn("editor-textarea min-h-[50vh] leading-[1.75]", editorFont)}
                  style={fontStyle}
                />
                {suggest && suggestItems.length > 0 && (
                  <div
                    role="listbox"
                    aria-label="Link to note"
                    className="absolute z-20 w-[280px] overflow-hidden rounded-lg border border-line bg-panel p-1 shadow-[var(--shadow)] animate-pop-in"
                    style={{ top: suggest.top, left: suggest.left }}
                  >
                    <div className="mono-label px-2 pt-1.5 pb-2">Link to note</div>
                    {suggestItems.map((it, i) => (
                      <button
                        key={it.kind === "note" ? it.note.id : "__new"}
                        type="button"
                        role="option"
                        aria-selected={i === suggest.index}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          acceptSuggest(it);
                        }}
                        className={cn(
                          "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px]",
                          i === suggest.index ? "bg-sunken text-fg" : "text-fg-2",
                        )}
                      >
                        {it.kind === "note" ? <Brackets size={13} className="shrink-0 text-muted" /> : <FilePlus2 size={13} className="shrink-0 text-accent" />}
                        <span className="truncate">{it.kind === "note" ? displayTitle(it.note) : `Create “${it.title}”`}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {mode !== "edit" && (
            <div
              ref={previewScrollRef}
              className={cn("relative min-w-0 flex-1 overflow-y-auto", mode === "split" && "hidden bg-panel-2/40 md:block")}
            >
              <div className={cn("mx-auto px-4 pt-6 pb-[30vh] sm:px-8", mode === "preview" && widthClass[settings.lineWidth])} style={fontStyle}>
                {note.content.trim() ? (
                  <MarkdownView content={note.content} handlers={handlers} />
                ) : (
                  <p className="font-mono text-xs text-muted">{"// nothing to render yet"}</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {settings.showInspector && (
        <Inspector note={note} headings={headings} stats={stats} onJump={jumpTo} vaultEnabled={ws.vaultEnabled} />
      )}
    </div>
  );
}
