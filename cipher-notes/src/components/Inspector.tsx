"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, FilePlus2, ListTree, Network, ScanText } from "lucide-react";
import { TbLockSquareRounded, TbLockOpen } from "react-icons/tb";
import { useActions, useWs } from "./workspace-context";
import { MonoLabel } from "./ui";
import type { DocStats, Heading } from "@/lib/markdown";
import { displayTitle, getMeta } from "@/lib/meta";
import type { Note } from "@/lib/types";
import { cn, formatDateTime } from "@/lib/utils";

type Tab = "outline" | "links" | "info";

function Row({ k, v, mono = true }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-dashed border-line py-2 last:border-0">
      <dt className="mono-label !text-[9.5px]">{k}</dt>
      <dd className={cn("min-w-0 truncate text-right text-[12px] text-fg-2", mono && "font-mono tabular-nums")}>{v}</dd>
    </div>
  );
}

export function Inspector({
  note,
  headings,
  stats,
  onJump,
  vaultEnabled,
}: {
  note: Note;
  headings: Heading[];
  stats: DocStats;
  onJump: (h: Heading) => void;
  vaultEnabled: boolean;
}) {
  const ws = useWs();
  const a = useActions();
  const [tab, setTab] = useState<Tab>("outline");

  const { backlinks, outgoing } = useMemo(() => {
    const me = note.title.trim().toLowerCase();
    const all = Object.values(ws.notes).filter((n) => !n.trashedAt);
    const byTitle = new Map(all.map((n) => [n.title.trim().toLowerCase(), n]));
    const back = me ? all.filter((n) => n.id !== note.id && getMeta(n).links.includes(me)) : [];
    const out = getMeta(note).links.map((t) => ({ title: t, note: byTitle.get(t) ?? null }));
    return { backlinks: back, outgoing: out };
  }, [ws.notes, note]);

  const minLevel = headings.reduce((m, h) => Math.min(m, h.level), 6);
  const tabs: Array<{ id: Tab; label: string; icon: ReactNode; count?: number }> = [
    { id: "outline", label: "Outline", icon: <ListTree size={13} />, count: headings.length },
    { id: "links", label: "Links", icon: <Network size={13} />, count: backlinks.length + outgoing.length },
    { id: "info", label: "Info", icon: <ScanText size={13} /> },
  ];

  return (
    <aside className="hidden w-[264px] shrink-0 flex-col border-l border-line bg-panel-2/50 xl:flex" aria-label="Inspector">
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md text-[12px] font-medium transition-colors",
              tab === t.id ? "bg-panel text-fg shadow-sm ring-1 ring-line" : "text-muted hover:text-fg",
            )}
          >
            {t.icon}
            {t.label}
            {!!t.count && <span className="font-mono text-[10px] opacity-60">{t.count}</span>}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {tab === "outline" && (
          <>
            <MonoLabel className="mb-3 px-1">{"// Document map"}</MonoLabel>
            {headings.length === 0 ? (
              <p className="px-1 text-xs leading-relaxed text-muted">Add headings with # to build an outline.</p>
            ) : (
              <ul className="relative space-y-px border-l border-line">
                {headings.map((h, i) => (
                  <li key={`${h.slug}-${i}`}>
                    <button
                      type="button"
                      onClick={() => onJump(h)}
                      className="-ml-px block w-full truncate border-l border-transparent py-1.5 pr-1 text-left text-[12.5px] text-fg-2 transition-colors hover:border-accent hover:text-fg"
                      style={{ paddingLeft: 10 + (h.level - minLevel) * 12 }}
                      title={h.text}
                    >
                      {h.text}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {tab === "links" && (
          <div className="space-y-5">
            <section>
              <MonoLabel className="mb-2 flex items-center gap-1.5 px-1">
                <ArrowDownLeft size={11} /> Backlinks · {backlinks.length}
              </MonoLabel>
              {backlinks.length === 0 ? (
                <p className="px-1 text-xs leading-relaxed text-muted">
                  No notes link here yet. Reference this note with{" "}
                  <code className="font-mono text-fg-2">[[{displayTitle(note)}]]</code>.
                </p>
              ) : (
                <ul className="space-y-1">
                  {backlinks.map((n) => (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => a.select(n.id)}
                        className="w-full rounded-md border border-line bg-panel px-2.5 py-2 text-left transition-colors hover:border-accent/50"
                      >
                        <div className="truncate text-[12.5px] font-medium text-fg">{displayTitle(n)}</div>
                        <div className="mt-0.5 line-clamp-2 text-[11px] text-muted">{getMeta(n).snippet}</div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <MonoLabel className="mb-2 flex items-center gap-1.5 px-1">
                <ArrowUpRight size={11} /> Outgoing · {outgoing.length}
              </MonoLabel>
              {outgoing.length === 0 ? (
                <p className="px-1 text-xs text-muted">This note doesn’t link to other notes.</p>
              ) : (
                <ul className="space-y-px">
                  {outgoing.map((o) => (
                    <li key={o.title}>
                      <button
                        type="button"
                        onClick={() => (o.note ? a.select(o.note.id) : a.openWiki(o.title))}
                        className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[12.5px] text-fg-2 hover:bg-sunken hover:text-fg"
                      >
                        {o.note ? <ArrowUpRight size={13} className="shrink-0 text-accent" /> : <FilePlus2 size={13} className="shrink-0 text-warn" />}
                        <span className="truncate">{o.note ? displayTitle(o.note) : o.title}</span>
                        {!o.note && <span className="ml-auto font-mono text-[10px] text-warn">new</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {tab === "info" && (
          <div className="space-y-4">
            <div
              className={cn(
                "flex items-center gap-2.5 rounded-lg border px-3 py-2.5",
                vaultEnabled ? "border-accent/30 bg-accent/[0.06] text-accent" : "border-warn/30 bg-warn/[0.06] text-warn",
              )}
            >
              {vaultEnabled ? <TbLockSquareRounded size={18} /> : <TbLockOpen size={18} />}
              <div className="leading-tight">
                <div className="mono-label !text-[9.5px] !text-current">{vaultEnabled ? "Encrypted at rest" : "Plaintext at rest"}</div>
                <div className="mt-1 text-[11px] text-muted">{vaultEnabled ? "AES-256-GCM · per-record IV" : "Enable the vault in Settings"}</div>
              </div>
            </div>
            <dl>
              <Row k="Words" v={stats.words.toLocaleString()} />
              <Row k="Characters" v={stats.chars.toLocaleString()} />
              <Row k="Lines" v={stats.lines.toLocaleString()} />
              <Row k="Reading" v={`${stats.readingMinutes} min`} />
              <Row k="Tasks" v={stats.tasksTotal ? `${stats.tasksDone} / ${stats.tasksTotal}` : "—"} />
              <Row k="Headings" v={headings.length} />
              <Row k="Created" v={formatDateTime(note.createdAt)} mono={false} />
              <Row k="Modified" v={formatDateTime(note.updatedAt)} mono={false} />
              <Row k="ID" v={<span title={note.id}>{note.id.slice(0, 13)}…</span>} />
            </dl>
            {stats.tasksTotal > 0 && (
              <div>
                <div className="mb-1.5 flex justify-between">
                  <MonoLabel className="!text-[9.5px]">Task progress</MonoLabel>
                  <span className="font-mono text-[10px] text-muted">{Math.round((stats.tasksDone / stats.tasksTotal) * 100)}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-sunken">
                  <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${(stats.tasksDone / stats.tasksTotal) * 100}%` }} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
