"use client";

import { useEffect, useMemo, useState } from "react";
import { Camera, Clock3, Copy, History, Loader2, RotateCcw } from "lucide-react";
import { useActions, useWs } from "./workspace-context";
import { MarkdownView } from "./MarkdownView";
import { Button, EmptyHint, Modal, ModalHeader, Segmented } from "./ui";
import { useFeedback } from "./feedback";
import { diffLines } from "@/lib/diff";
import { displayTitle } from "@/lib/meta";
import type { Note, Revision } from "@/lib/types";
import { useNow } from "@/lib/stores";
import { cn, formatDateTime, formatRelative } from "@/lib/utils";

const NO_HANDLERS = {};

function HistoryBody({ note }: { note: Note }) {
  const ws = useWs();
  const a = useActions();
  const { toast } = useFeedback();
  const now = useNow();
  const [revs, setRevs] = useState<Revision[] | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [view, setView] = useState<"diff" | "preview" | "raw">("diff");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    a.flush()
      .then(() => ws.repo.revisions(note.id))
      .then((r) => {
        if (alive) setRevs(r);
      })
      .catch(() => {
        if (alive) setRevs([]);
      });
    return () => {
      alive = false;
    };
  }, [a, ws.repo, note.id, reload]);

  const selected = revs?.find((r) => r.id === selId) ?? revs?.[0] ?? null;

  const diff = useMemo(() => (selected && view === "diff" ? diffLines(selected.content, note.content) : []), [selected, note.content, view]);
  const changes = diff.filter((d) => d.type !== "same").length;

  const snapshotNow = async () => {
    await a.snapshot(note.id);
    setReload((n) => n + 1);
    toast({ kind: "success", title: "Snapshot saved" });
  };

  return (
    <>
      <ModalHeader title={displayTitle(note)} kicker="Version history" icon={<History size={16} />} onClose={a.closeModal} />
      <div className="flex h-[min(70vh,600px)] flex-col sm:flex-row">
        <div className="flex max-h-48 shrink-0 flex-col border-b border-line sm:max-h-none sm:w-64 sm:border-r sm:border-b-0">
          <div className="flex items-center justify-between px-3 py-2.5">
            <span className="mono-label">{revs ? `${revs.length} versions` : "Loading"}</span>
            {!note.trashedAt && (
              <Button size="sm" variant="secondary" onClick={() => void snapshotNow()}>
                <Camera size={12} /> Snapshot
              </Button>
            )}
          </div>
          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
            {revs === null && (
              <div className="flex justify-center py-8 text-muted">
                <Loader2 size={16} className="animate-spin" />
              </div>
            )}
            {revs?.length === 0 && (
              <EmptyHint icon={<Clock3 size={18} />} title="No versions yet" body="Versions are captured automatically as you edit, or press Ctrl/⌘ S." />
            )}
            {revs?.map((r) => {
              const active = selected?.id === r.id;
              const delta = note.content.length - r.content.length;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelId(r.id)}
                  className={cn(
                    "relative w-full rounded-md border px-2.5 py-2 text-left transition-colors",
                    active ? "border-line-strong bg-panel shadow-sm" : "border-transparent hover:bg-sunken",
                  )}
                >
                  {active && <span className="absolute top-2 bottom-2 left-0 w-[2px] rounded-full bg-accent" />}
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12.5px] font-medium text-fg">{formatRelative(r.createdAt, now)}</span>
                    <span
                      className={cn(
                        "rounded px-1.5 py-px font-mono text-[9px] uppercase",
                        r.reason === "manual" ? "bg-accent/15 text-accent" : r.reason === "restore" ? "bg-warn/15 text-warn" : "bg-sunken text-muted",
                      )}
                    >
                      {r.reason}
                    </span>
                  </div>
                  <div className="mt-0.5 flex justify-between font-mono text-[10px] text-muted">
                    <span>{formatDateTime(r.createdAt)}</span>
                    <span className={delta > 0 ? "text-accent" : delta < 0 ? "text-danger" : undefined}>
                      {delta > 0 ? `+${delta}` : delta}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {selected ? (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
                <Segmented
                  ariaLabel="Comparison view"
                  size="sm"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "diff", label: "Changes" },
                    { value: "preview", label: "Preview" },
                    { value: "raw", label: "Source" },
                  ]}
                />
                {view === "diff" && <span className="font-mono text-[10.5px] text-muted">{changes} changed lines → current</span>}
                <div className="ml-auto flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(selected.content)
                        .then(() => toast({ kind: "success", title: "Version copied" }))
                        .catch(() => toast({ kind: "error", title: "Clipboard unavailable" }))
                    }
                  >
                    <Copy size={12} /> Copy
                  </Button>
                  {!note.trashedAt && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        a.restoreRevision(selected);
                        a.closeModal();
                      }}
                    >
                      <RotateCcw size={12} /> Restore
                    </Button>
                  )}
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                {selected.title !== note.title && (
                  <div className="border-b border-dashed border-line px-4 py-2 font-mono text-[11px] text-muted">
                    TITLE: <span className="text-danger line-through">{selected.title || "Untitled"}</span> →{" "}
                    <span className="text-accent">{note.title || "Untitled"}</span>
                  </div>
                )}
                {view === "diff" && (
                  <pre className="p-0 font-mono text-[12px] leading-[1.65]">
                    {diff.map((d, i) => (
                      <div
                        key={i}
                        className={cn(
                          "px-4 whitespace-pre-wrap",
                          d.type === "add" && "bg-accent/10 text-fg",
                          d.type === "del" && "bg-danger/10 text-fg-2 line-through decoration-danger/40",
                          d.type === "same" && "text-muted",
                        )}
                      >
                        <span className="mr-3 inline-block w-3 select-none opacity-60">{d.type === "add" ? "+" : d.type === "del" ? "−" : " "}</span>
                        {d.text || " "}
                      </div>
                    ))}
                    {changes === 0 && <div className="px-4 py-6 text-muted">{"// identical to current version"}</div>}
                  </pre>
                )}
                {view === "preview" && (
                  <div className="p-5">
                    <MarkdownView content={selected.content} handlers={NO_HANDLERS} />
                  </div>
                )}
                {view === "raw" && <pre className="p-4 font-mono text-[12px] leading-[1.65] whitespace-pre-wrap text-fg-2">{selected.content}</pre>}
              </div>
            </>
          ) : (
            revs !== null && <div className="m-auto font-mono text-xs text-muted">{"// select a version"}</div>
          )}
        </div>
      </div>
    </>
  );
}

export function HistoryModal({ open, note }: { open: boolean; note: Note }) {
  const a = useActions();
  return (
    <Modal open={open} onClose={a.closeModal} label="Version history" className="max-w-4xl overflow-hidden">
      {open && <HistoryBody note={note} />}
    </Modal>
  );
}
