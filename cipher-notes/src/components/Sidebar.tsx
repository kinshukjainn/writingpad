"use client";

import { memo, useState, type DragEvent, type ReactNode } from "react";
import {
  Archive,
  ChevronRight,
  FileText,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  Hash,
  Lock,
  Monitor,
  Moon,
  Pencil,
  Pin,
  Plus,
  Settings2,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { RiShieldKeyholeFill } from "react-icons/ri";
import { TbShieldLock, TbShieldX } from "react-icons/tb";
import { useActions } from "./workspace-context";
import { Button, Kbd, MonoLabel } from "./ui";
import type { Folder, ID, View } from "@/lib/types";
import { useTheme, type ThemePref } from "@/lib/stores";
import { cn } from "@/lib/utils";

export const NOTE_DRAG_TYPE = "application/x-cipher-note";

interface Props {
  view: View;
  folders: Folder[];
  counts: { all: number; pinned: number; archive: number; trash: number };
  perFolder: Record<ID, number>;
  tags: Array<[string, number]>;
  vaultEnabled: boolean;
}

function sameView(a: View, b: View): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "folder" && b.kind === "folder") return a.id === b.id;
  if (a.kind === "tag" && b.kind === "tag") return a.tag === b.tag;
  return true;
}

function NavItem({
  icon,
  label,
  count,
  active,
  onClick,
  onDropNote,
  trailing,
  onDoubleClick,
}: {
  icon: ReactNode;
  label: ReactNode;
  count?: number;
  active: boolean;
  onClick: () => void;
  onDropNote?: (id: ID) => void;
  trailing?: ReactNode;
  onDoubleClick?: () => void;
}) {
  const [over, setOver] = useState(false);
  const dropProps = onDropNote
    ? {
        onDragOver: (e: DragEvent) => {
          if (!e.dataTransfer.types.includes(NOTE_DRAG_TYPE)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (e: DragEvent) => {
          const id = e.dataTransfer.getData(NOTE_DRAG_TYPE);
          setOver(false);
          if (id) {
            e.preventDefault();
            e.stopPropagation();
            onDropNote(id);
          }
        },
      }
    : {};
  return (
    <div className="group relative" {...dropProps}>
      <button
        type="button"
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        className={cn(
          "flex h-8 w-full items-center gap-2.5 rounded-md pr-2 pl-2.5 text-left text-[13px] transition-colors",
          active ? "bg-sunken font-medium text-fg" : "text-fg-2 hover:bg-sunken/70 hover:text-fg",
          over && "bg-accent/10 ring-1 ring-accent/50",
        )}
      >
        {active && <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-accent" />}
        <span className={cn("shrink-0", active ? "text-accent" : "text-muted")}>{icon}</span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {count !== undefined && count > 0 && (
          <span className={cn("font-mono text-[10.5px] tabular-nums", !!trailing && "group-hover:hidden", active ? "text-fg-2" : "text-muted")}>
            {count}
          </span>
        )}
      </button>
      {trailing && <div className="absolute top-1/2 right-1 hidden -translate-y-1/2 items-center group-hover:flex">{trailing}</div>}
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-5">
      <div className="mb-1.5 flex h-6 items-center justify-between pr-1 pl-2.5">
        <MonoLabel>{"// " + title}</MonoLabel>
        {action}
      </div>
      <div className="space-y-px">{children}</div>
    </div>
  );
}

const themeOptions: Array<{ value: ThemePref; icon: ReactNode; label: string }> = [
  { value: "light", icon: <Sun size={13} />, label: "Light" },
  { value: "dark", icon: <Moon size={13} />, label: "Dark" },
  { value: "system", icon: <Monitor size={13} />, label: "System" },
];

function SidebarImpl({ view, folders, counts, perFolder, tags, vaultEnabled }: Props) {
  const a = useActions();
  const theme = useTheme();
  const [editing, setEditing] = useState<ID | null>(null);
  const [draft, setDraft] = useState("");
  const [tagsOpen, setTagsOpen] = useState(true);

  const startRename = (f: Folder) => {
    setEditing(f.id);
    setDraft(f.name);
  };
  const commitRename = () => {
    if (editing) a.renameFolder(editing, draft);
    setEditing(null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Brand */}
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <div className="relative grid h-8 w-8 place-items-center rounded-lg bg-accent text-accent-fg shadow-[0_0_18px_-4px_var(--glow)]">
          <RiShieldKeyholeFill size={17} />
        </div>
        <div className="min-w-0 leading-none">
          <div className="text-[14px] font-semibold tracking-tight text-fg">Cipher</div>
          <div className="mono-label mt-1 !text-[9px]">Notes · local vault</div>
        </div>
      </div>

      <div className="px-3 pt-3">
        <Button variant="primary" className="w-full justify-between" onClick={() => a.createNote()}>
          <span className="inline-flex items-center gap-2">
            <Plus size={15} strokeWidth={2.5} /> New note
          </span>
          <Kbd className="border-accent-fg/20 bg-accent-fg/10 text-accent-fg/80 shadow-none">Alt N</Kbd>
        </Button>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <Section title="Library">
          <NavItem
            icon={<FileText size={15} />}
            label="All notes"
            count={counts.all}
            active={sameView(view, { kind: "all" })}
            onClick={() => a.setView({ kind: "all" })}
            onDropNote={(id) => a.updateNote(id, { folderId: null, archived: false })}
          />
          <NavItem
            icon={<Pin size={15} />}
            label="Pinned"
            count={counts.pinned}
            active={sameView(view, { kind: "pinned" })}
            onClick={() => a.setView({ kind: "pinned" })}
            onDropNote={(id) => a.updateNote(id, { pinned: true })}
          />
          <NavItem
            icon={<Archive size={15} />}
            label="Archive"
            count={counts.archive}
            active={sameView(view, { kind: "archive" })}
            onClick={() => a.setView({ kind: "archive" })}
            onDropNote={(id) => a.updateNote(id, { archived: true })}
          />
          <NavItem
            icon={<Trash2 size={15} />}
            label="Trash"
            count={counts.trash}
            active={sameView(view, { kind: "trash" })}
            onClick={() => a.setView({ kind: "trash" })}
            onDropNote={(id) => a.trashNote(id)}
          />
        </Section>

        <Section
          title="Folders"
          action={
            <button
              type="button"
              aria-label="New folder"
              title="New folder"
              className="grid h-6 w-6 place-items-center rounded text-muted hover:bg-sunken hover:text-fg"
              onClick={() => {
                const f = a.createFolder();
                if (f) startRename(f);
              }}
            >
              <FolderPlus size={14} />
            </button>
          }
        >
          {folders.length === 0 && <p className="px-2.5 py-1 text-xs text-muted">No folders yet. Drag notes onto a folder to file them.</p>}
          {folders.map((f) => {
            const active = sameView(view, { kind: "folder", id: f.id });
            if (editing === f.id) {
              return (
                <div key={f.id} className="flex h-8 items-center gap-2 rounded-md bg-sunken px-2.5">
                  <FolderOpen size={15} className="shrink-0 text-accent" />
                  <input
                    autoFocus
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none"
                    value={draft}
                    maxLength={80}
                    onChange={(e) => setDraft(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitRename();
                      if (e.key === "Escape") setEditing(null);
                    }}
                    aria-label="Folder name"
                  />
                </div>
              );
            }
            return (
              <NavItem
                key={f.id}
                icon={active ? <FolderOpen size={15} /> : <FolderIcon size={15} />}
                label={f.name}
                count={perFolder[f.id] ?? 0}
                active={active}
                onClick={() => a.setView({ kind: "folder", id: f.id })}
                onDoubleClick={() => startRename(f)}
                onDropNote={(id) => a.updateNote(id, { folderId: f.id, archived: false })}
                trailing={
                  <>
                    <button
                      type="button"
                      aria-label={`Rename ${f.name}`}
                      className="grid h-6 w-6 place-items-center rounded text-muted hover:bg-panel hover:text-fg"
                      onClick={() => startRename(f)}
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${f.name}`}
                      className="grid h-6 w-6 place-items-center rounded text-muted hover:bg-panel hover:text-danger"
                      onClick={() => void a.deleteFolder(f.id)}
                    >
                      <X size={13} />
                    </button>
                  </>
                }
              />
            );
          })}
        </Section>

        <Section
          title="Tags"
          action={
            tags.length > 0 ? (
              <button
                type="button"
                aria-label={tagsOpen ? "Collapse tags" : "Expand tags"}
                className="grid h-6 w-6 place-items-center rounded text-muted hover:bg-sunken hover:text-fg"
                onClick={() => setTagsOpen((v) => !v)}
              >
                <ChevronRight size={14} className={cn("transition-transform", tagsOpen && "rotate-90")} />
              </button>
            ) : undefined
          }
        >
          {tags.length === 0 && (
            <p className="px-2.5 py-1 text-xs text-muted">
              Write <code className="font-mono text-fg-2">#tag</code> in a note to create one.
            </p>
          )}
          {tagsOpen && tags.length > 0 && (
            <div className="flex flex-wrap gap-1 px-1.5 pt-0.5">
              {tags.map(([tag, n]) => {
                const active = sameView(view, { kind: "tag", tag });
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => a.setView(active ? { kind: "all" } : { kind: "tag", tag })}
                    className={cn(
                      "inline-flex h-6 max-w-full items-center gap-1 rounded-md border px-1.5 font-mono text-[11px] transition-colors",
                      active
                        ? "border-accent/50 bg-accent/10 text-accent"
                        : "border-line bg-panel-2 text-fg-2 hover:border-line-strong hover:text-fg",
                    )}
                  >
                    <Hash size={11} className="shrink-0 opacity-60" />
                    <span className="truncate">{tag}</span>
                    <span className="opacity-50">{n}</span>
                  </button>
                );
              })}
            </div>
          )}
        </Section>
      </nav>

      {/* Footer: vault + theme */}
      <div className="shrink-0 space-y-2.5 border-t border-line p-3">
        <button
          type="button"
          onClick={() => (vaultEnabled ? a.lock() : a.openModal("settings", "security"))}
          className={cn(
            "group flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors",
            vaultEnabled ? "border-accent/25 bg-accent/[0.06] hover:border-accent/50" : "border-warn/30 bg-warn/[0.07] hover:border-warn/60",
          )}
        >
          <span className={vaultEnabled ? "text-accent" : "text-warn"}>
            {vaultEnabled ? <TbShieldLock size={18} /> : <TbShieldX size={18} />}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className={cn("mono-label block !text-[9.5px]", vaultEnabled ? "!text-accent" : "!text-warn")}>
              {vaultEnabled ? "Vault sealed" : "Unencrypted"}
            </span>
            <span className="mt-1 block truncate text-[11.5px] text-muted">
              {vaultEnabled ? "AES-256-GCM · click to lock" : "Set a passphrase →"}
            </span>
          </span>
          {vaultEnabled && <Lock size={14} className="text-muted group-hover:text-fg" />}
        </button>

        <div className="flex items-center gap-2">
          <div className="flex flex-1 rounded-lg border border-line bg-sunken p-0.5" role="radiogroup" aria-label="Theme">
            {themeOptions.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={theme.pref === o.value}
                aria-label={o.label}
                title={o.label}
                onClick={() => theme.setPref(o.value)}
                className={cn(
                  "grid h-7 flex-1 place-items-center rounded-md transition-colors",
                  theme.pref === o.value ? "bg-panel text-fg shadow-sm ring-1 ring-line" : "text-muted hover:text-fg",
                )}
              >
                {o.icon}
              </button>
            ))}
          </div>
          <Button variant="secondary" size="icon" aria-label="Settings" title="Settings" onClick={() => a.openModal("settings")}>
            <Settings2 size={15} />
          </Button>
        </div>
      </div>
    </div>
  );
}

export const Sidebar = memo(SidebarImpl);
