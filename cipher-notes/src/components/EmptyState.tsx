"use client";

import { Command, FileUp, Plus } from "lucide-react";
import { RiShieldKeyholeLine } from "react-icons/ri";
import { useActions, useWs } from "./workspace-context";
import { Button, Kbd, MonoLabel } from "./ui";
import { useModKey } from "@/lib/stores";

export function EmptyState({ count }: { count: number }) {
  const a = useActions();
  const ws = useWs();
  const mod = useModKey();
  const shortcuts: Array<[string, string]> = [
    ["New note", "Alt N"],
    ["Command palette", `${mod} K`],
    ["Search", `${mod} ⇧ F`],
    ["Cycle view", `${mod} E`],
    ["Focus mode", `${mod} \\`],
    ["Lock vault", `${mod} ⇧ L`],
  ];
  return (
    <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-grid p-6">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,var(--panel)_70%)]" />
      <div className="brackets relative w-full max-w-md rounded-xl border border-line bg-panel/90 p-7 shadow-[var(--shadow)] backdrop-blur animate-pop-in">
        <div className="mb-5 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
            <RiShieldKeyholeLine size={22} />
          </div>
          <div>
            <MonoLabel>{"// Standby"}</MonoLabel>
            <h2 className="mt-1.5 text-lg font-semibold text-fg">No note selected</h2>
          </div>
        </div>
        <p className="mb-5 text-sm leading-relaxed text-muted">
          {count === 0
            ? "Your vault is empty. Create your first note or import existing Markdown files."
            : `${count} note${count === 1 ? "" : "s"} ready. Pick one from the list or start something new.`}
        </p>
        <div className="mb-6 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => a.createNote()}>
            <Plus size={15} /> New note
          </Button>
          <Button variant="secondary" onClick={() => a.openModal("palette")}>
            <Command size={14} /> Commands
          </Button>
          <Button variant="ghost" onClick={a.pickImport}>
            <FileUp size={14} /> Import
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-x-5 gap-y-2 border-t border-dashed border-line pt-4">
          {shortcuts.map(([label, keys]) => (
            <div key={label} className="flex items-center justify-between gap-2 text-xs text-muted">
              <span>{label}</span>
              <Kbd>{keys}</Kbd>
            </div>
          ))}
        </div>
        <p className="mt-5 font-mono text-[10px] tracking-wide text-muted/80">
          STORAGE: {ws.storageKind.toUpperCase()} · {ws.vaultEnabled ? "AES-256-GCM SEALED" : "PLAINTEXT"} · ZERO NETWORK
        </p>
      </div>
    </div>
  );
}
