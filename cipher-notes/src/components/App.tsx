"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { FeedbackProvider } from "./feedback";
import { ErrorBoundary } from "./ErrorBoundary";
import { LockScreen } from "./LockScreen";
import Workspace from "./Workspace";
import { Button, MonoLabel } from "./ui";
import { Repo, type LoadResult } from "@/lib/repo";
import { seedNotes } from "@/lib/seed";
import type { VaultConfig } from "@/lib/types";
import { useTheme } from "@/lib/stores";
import { downloadBlob, stamp } from "@/lib/utils";

type Phase =
  | { s: "boot" }
  | { s: "locked"; repo: Repo; vault: VaultConfig }
  | { s: "ready"; repo: Repo; data: LoadResult; vault: boolean; epoch: number }
  | { s: "fatal"; error: string };

const TRASH_TTL = 30 * 24 * 60 * 60 * 1000;

function BootScreen() {
  return (
    <div className="flex h-dvh items-center justify-center bg-bg bg-grid">
      <div className="flex flex-col items-center gap-3 animate-fade-in">
        <Loader2 size={18} className="animate-spin text-accent" />
        <MonoLabel>Initializing secure store</MonoLabel>
      </div>
    </div>
  );
}

function FaultScreen({ title, message, onRetry, repo }: { title: string; message: string; onRetry: () => void; repo?: Repo | null }) {
  return (
    <div className="flex h-dvh items-center justify-center bg-bg bg-grid p-4">
      <div className="brackets w-full max-w-md rounded-xl border border-line bg-panel p-6 shadow-[var(--shadow)]">
        <div className="mb-4 flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg border border-danger/30 bg-danger/10 text-danger">
            <TriangleAlert size={18} />
          </div>
          <div>
            <MonoLabel className="!text-danger">System fault</MonoLabel>
            <h1 className="mt-1 text-base font-semibold text-fg">{title}</h1>
          </div>
        </div>
        <p className="mb-2 text-sm leading-relaxed text-muted">Your notes are still safe in browser storage. Nothing was deleted.</p>
        <pre className="mb-5 max-h-32 overflow-auto rounded-md border border-line bg-sunken p-3 font-mono text-[11px] whitespace-pre-wrap text-fg-2">{message}</pre>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={onRetry}>
            <RefreshCw size={14} /> Try again
          </Button>
          <Button variant="secondary" onClick={() => location.reload()}>
            Reload app
          </Button>
          {repo && (
            <Button
              variant="ghost"
              onClick={() =>
                void repo
                  .rawDump()
                  .then((d) => downloadBlob(`cipher-notes-raw_${stamp()}.json`, new Blob([JSON.stringify(d, null, 2)], { type: "application/json" })))
              }
            >
              Emergency export
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function Shell() {
  useTheme();
  const [phase, setPhase] = useState<Phase>({ s: "boot" });
  const repoRef = useRef<Repo | null>(null);
  const [faultRepo, setFaultRepo] = useState<Repo | null>(null);

  const boot = useCallback(async () => {
    try {
      const repo = repoRef.current ?? (await Repo.open());
      repoRef.current = repo;
      const vault = await repo.vault();
      if (vault && !repo.unlocked) {
        setPhase({ s: "locked", repo, vault });
        return;
      }
      let data = await repo.loadAll();

      const cutoff = Date.now() - TRASH_TTL;
      const expired = new Set(data.notes.filter((n) => n.trashedAt && n.trashedAt < cutoff).map((n) => n.id));
      if (expired.size) {
        await repo.deleteNotes([...expired]).catch(() => {});
        data = { ...data, notes: data.notes.filter((n) => !expired.has(n.id)) };
      }

      let seeded = true;
      try {
        seeded = localStorage.getItem("cn-seeded") === "1";
      } catch {
        /* ignore */
      }
      if (!vault && !seeded && data.notes.length === 0) {
        const seeds = seedNotes();
        await repo.saveNotes(seeds);
        data = { ...data, notes: seeds };
        try {
          localStorage.setItem("cn-seeded", "1");
        } catch {
          /* ignore */
        }
      }
      setPhase({ s: "ready", repo, data, vault: !!vault, epoch: Date.now() });
    } catch (err) {
      console.error("[cipher-notes] boot failed", err);
      setFaultRepo(repoRef.current);
      setPhase({ s: "fatal", error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
    }
  }, []);

  useEffect(() => {
    void boot();
  }, [boot]);

  const reboot = useCallback(() => {
    repoRef.current?.lock();
    setPhase({ s: "boot" });
    void boot();
  }, [boot]);

  const fresh = useCallback(() => {
    repoRef.current = null;
    setPhase({ s: "boot" });
    void boot();
  }, [boot]);

  switch (phase.s) {
    case "boot":
      return <BootScreen />;
    case "locked":
      return <LockScreen repo={phase.repo} vault={phase.vault} onUnlocked={() => void boot()} onWiped={fresh} />;
    case "fatal":
      return <FaultScreen title="Storage could not be opened" message={phase.error} onRetry={fresh} repo={faultRepo} />;
    case "ready":
      return (
        <Workspace
          key={phase.epoch}
          repo={phase.repo}
          initial={phase.data}
          vaultEnabled={phase.vault}
          onLock={reboot}
          onReboot={reboot}
        />
      );
  }
}

export default function App() {
  return (
    <FeedbackProvider>
      <ErrorBoundary
        fallback={(err, reset) => <FaultScreen title="The interface crashed" message={err.stack ?? err.message} onRetry={reset} />}
      >
        <Shell />
      </ErrorBoundary>
    </FeedbackProvider>
  );
}
