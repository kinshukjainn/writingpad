"use client";

import { Database, HardDrive, Moon, Sun } from "lucide-react";
import { TbShieldCheck, TbShieldExclamation } from "react-icons/tb";
import { useActions, useWs } from "./workspace-context";
import { getMeta } from "@/lib/meta";
import { useCursor, useTheme } from "@/lib/stores";
import { cn, formatClock } from "@/lib/utils";

function Cursor() {
  const c = useCursor();
  return (
    <span className="hidden tabular-nums sm:inline">
      LN {c.line}, COL {c.col}
    </span>
  );
}

export function StatusBar({ noteCount }: { noteCount: number }) {
  const ws = useWs();
  const a = useActions();
  const theme = useTheme();
  const words = ws.selected ? getMeta(ws.selected).words : null;

  const save = {
    idle: { label: "READY", tone: "text-muted" },
    pending: { label: "EDITING", tone: "text-fg-2" },
    saving: { label: "WRITING…", tone: "text-info" },
    saved: { label: ws.lastSavedAt ? `SAVED ${formatClock(ws.lastSavedAt)}` : "SAVED", tone: "text-accent" },
    error: { label: "WRITE FAILED · RETRYING", tone: "text-danger" },
  }[ws.saveState];

  const healthy = ws.saveState !== "error" && ws.storageKind !== "memory";

  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 overflow-hidden border-t border-line bg-panel px-3 font-mono text-[10px] tracking-[0.08em] text-muted select-none">
      <span className="flex items-center gap-1.5">
        <span className={cn("status-dot", !healthy && "!bg-danger")} />
        <span className={healthy ? "text-fg-2" : "text-danger"}>{healthy ? "SYS OK" : "SYS FAULT"}</span>
      </span>

      <button
        type="button"
        onClick={() => a.openModal("settings", "security")}
        className={cn("flex items-center gap-1.5 hover:text-fg", ws.vaultEnabled ? "text-accent" : "text-warn")}
        title="Vault settings"
      >
        {ws.vaultEnabled ? <TbShieldCheck size={12} /> : <TbShieldExclamation size={12} />}
        {ws.vaultEnabled ? "AES-256-GCM" : "UNENCRYPTED"}
      </button>

      <button type="button" onClick={() => a.openModal("settings", "data")} className="hidden items-center gap-1.5 hover:text-fg md:flex" title="Storage settings">
        {ws.storageKind === "indexeddb" ? <Database size={11} /> : <HardDrive size={11} />}
        {ws.storageKind === "indexeddb" ? "INDEXEDDB" : ws.storageKind === "localstorage" ? "LOCALSTORAGE" : "MEMORY ONLY"}
      </button>

      <span className="hidden md:inline">{noteCount} NOTES</span>

      <span className={cn("truncate", save.tone)}>{save.label}</span>

      <span className="ml-auto flex items-center gap-4">
        {words !== null && <span className="hidden tabular-nums sm:inline">{words.toLocaleString()} WORDS</span>}
        {ws.selected && ws.settings.viewMode !== "preview" && <Cursor />}
        <button type="button" onClick={theme.toggle} className="flex items-center gap-1.5 hover:text-fg" title="Toggle theme" aria-label="Toggle theme">
          {theme.resolved === "dark" ? <Moon size={11} /> : <Sun size={11} />}
          <span className="hidden sm:inline">{theme.resolved.toUpperCase()}</span>
        </button>
      </span>
    </footer>
  );
}
