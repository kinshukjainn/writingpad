"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  Database,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FileUp,
  Keyboard,
  KeyRound,
  Loader2,
  Lock,
  Monitor,
  Moon,
  Palette,
  PenLine,
  ShieldCheck,
  Sun,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { TbShieldLock } from "react-icons/tb";
import { useActions, useWs, type SettingsTab } from "./workspace-context";
import { Button, Kbd, Modal, ModalHeader, MonoLabel, Segmented, Switch } from "./ui";
import { useFeedback } from "./feedback";
import { cryptoAvailable, estimateEntropy, PBKDF2_ITERATIONS } from "@/lib/crypto";
import { useModKey, useTheme } from "@/lib/stores";
import { cn, downloadBlob, formatBytes, formatDateTime, stamp } from "@/lib/utils";
import type { VaultConfig } from "@/lib/types";

/* ------------------------------------------------------------- primitives */

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-line py-4 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium text-fg">{label}</div>
        {hint && <div className="mt-0.5 text-xs leading-relaxed text-muted">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Card({ children, tone = "default", className }: { children: ReactNode; tone?: "default" | "ok" | "warn" | "danger"; className?: string }) {
  return (
    <div
      className={cn(
        "rounded-lg border p-4",
        tone === "ok" && "border-accent/30 bg-accent/[0.05]",
        tone === "warn" && "border-warn/35 bg-warn/[0.06]",
        tone === "danger" && "border-danger/30 bg-danger/[0.04]",
        tone === "default" && "border-line bg-panel-2",
        className,
      )}
    >
      {children}
    </div>
  );
}

function PassInput({ value, onChange, label, autoFocus, autoComplete }: { value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      <span className="mono-label">{label}</span>
      <span className="relative mt-1.5 block">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="field pr-10 font-mono"
          autoComplete={autoComplete}
          spellCheck={false}
          data-autofocus={autoFocus ? true : undefined}
        />
        <button
          type="button"
          aria-label={show ? "Hide passphrase" : "Show passphrase"}
          className="absolute top-1/2 right-2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-muted hover:text-fg"
          onClick={() => setShow((v) => !v)}
        >
          {show ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      </span>
    </label>
  );
}

function Strength({ pass }: { pass: string }) {
  const bits = estimateEntropy(pass);
  const level = bits >= 80 ? 4 : bits >= 60 ? 3 : bits >= 40 ? 2 : bits > 0 ? 1 : 0;
  const labels = ["—", "Weak", "Fair", "Strong", "Excellent"];
  const colors = ["bg-line", "bg-danger", "bg-warn", "bg-accent", "bg-accent"];
  return (
    <div className="mt-2">
      <div className="flex gap-1">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className={cn("h-1 flex-1 rounded-full transition-colors", i <= level ? colors[level] : "bg-line")} />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[10px] text-muted">
        <span>STRENGTH · {labels[level].toUpperCase()}</span>
        <span>~{bits} BITS</span>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- security */

function SecurityPanel() {
  const ws = useWs();
  const a = useActions();
  const [cfg, setCfg] = useState<VaultConfig | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [current, setCurrent] = useState("");
  const [ack, setAck] = useState(false);
  const [mode, setMode] = useState<"change" | "disable" | null>(null);
  const available = cryptoAvailable();

  useEffect(() => {
    let alive = true;
    ws.repo
      .vault()
      .then((v) => {
        if (alive) setCfg(v ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ws.repo, ws.vaultEnabled]);

  const reset = () => {
    setP1("");
    setP2("");
    setCurrent("");
    setAck(false);
    setMode(null);
    setError(null);
  };

  const validNew = p1.length >= 8 && p1 === p2;

  const enable = async (e: FormEvent) => {
    e.preventDefault();
    if (!validNew || !ack) return;
    setBusy("Deriving key & sealing every record…");
    setError(null);
    try {
      await a.enableVault(p1);
      reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const change = async (e: FormEvent) => {
    e.preventDefault();
    if (!validNew || !current) return;
    setBusy("Re-encrypting with a new key…");
    setError(null);
    try {
      const ok = await a.changePassphrase(current, p1);
      if (ok) reset();
      else setError("Current passphrase is incorrect.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const disable = async (e: FormEvent) => {
    e.preventDefault();
    if (!current) return;
    setBusy("Decrypting every record…");
    setError(null);
    try {
      const ok = await a.disableVault(current);
      if (ok) reset();
      else setError("Passphrase is incorrect.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  if (!available) {
    return (
      <Card tone="warn">
        <div className="flex gap-3">
          <TriangleAlert size={18} className="shrink-0 text-warn" />
          <p className="text-sm text-fg-2">
            The Web Crypto API is unavailable. Encryption requires a secure context (HTTPS or localhost). Your Vercel deployment is served over HTTPS, so it will work there.
          </p>
        </div>
      </Card>
    );
  }

  const busyBox = busy && (
    <div className="mt-4 flex items-center gap-2 font-mono text-[11px] text-accent">
      <Loader2 size={13} className="animate-spin" /> {busy}
    </div>
  );
  const errorBox = error && <p className="mt-3 text-[12.5px] text-danger">{error}</p>;

  return (
    <div className="space-y-4">
      <Card tone={ws.vaultEnabled ? "ok" : "warn"}>
        <div className="flex items-start gap-3">
          <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg border", ws.vaultEnabled ? "border-accent/30 text-accent" : "border-warn/40 text-warn")}>
            {ws.vaultEnabled ? <TbShieldLock size={20} /> : <TriangleAlert size={18} />}
          </div>
          <div className="min-w-0 flex-1">
            <MonoLabel className={ws.vaultEnabled ? "!text-accent" : "!text-warn"}>
              {ws.vaultEnabled ? "Encryption at rest · active" : "Encryption at rest · off"}
            </MonoLabel>
            <p className="mt-1.5 text-[13px] leading-relaxed text-fg-2">
              {ws.vaultEnabled
                ? "Every note, folder and history entry is sealed before it is written to disk. The key exists only in memory while unlocked."
                : "Notes are stored as plaintext in this browser. Anyone with access to this device profile could read them."}
            </p>
            {ws.vaultEnabled && cfg && (
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[10.5px] text-muted sm:grid-cols-4">
                <span>CIPHER {cfg.cipher}</span>
                <span>KDF {cfg.kdf}</span>
                <span>ROUNDS {cfg.iterations.toLocaleString()}</span>
                <span>SINCE {new Date(cfg.createdAt).toLocaleDateString()}</span>
              </div>
            )}
          </div>
        </div>
      </Card>

      {!ws.vaultEnabled && (
        <form onSubmit={enable} className="space-y-3">
          <input type="text" name="username" autoComplete="username" value="cipher-notes-vault" readOnly hidden />
          <MonoLabel>{"// Set vault passphrase"}</MonoLabel>
          <PassInput label="Passphrase (min 8 chars)" value={p1} onChange={setP1} autoComplete="new-password" />
          <Strength pass={p1} />
          <PassInput label="Confirm passphrase" value={p2} onChange={setP2} autoComplete="new-password" />
          {p2 && p1 !== p2 && <p className="text-xs text-danger">Passphrases don’t match.</p>}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-panel-2 p-3 text-[12.5px] leading-relaxed text-fg-2">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 shrink-0 accent-[var(--accent)]" />
            <span>
              I understand there is <strong className="text-fg">no recovery</strong>. If I forget this passphrase my notes cannot be decrypted by anyone.
            </span>
          </label>
          <div className="flex items-center gap-3">
            <Button type="submit" variant="primary" disabled={!validNew || !ack || !!busy}>
              <ShieldCheck size={15} /> Encrypt vault
            </Button>
            <span className="font-mono text-[10.5px] text-muted">AES-256-GCM · PBKDF2 × {PBKDF2_ITERATIONS.toLocaleString()}</span>
          </div>
          {busyBox}
          {errorBox}
        </form>
      )}

      {ws.vaultEnabled && (
        <>
          <Field label="Lock now" hint="Clears the key and every decrypted note from memory, in all open tabs.">
            <Button variant="secondary" onClick={a.lock}>
              <Lock size={14} /> Lock vault
            </Button>
          </Field>
          <Field label="Auto-lock after inactivity" hint="Locks when there’s no keyboard, mouse or touch input.">
            <select
              className="field !w-40"
              value={ws.settings.autoLockMinutes}
              onChange={(e) => a.updateSettings({ autoLockMinutes: Number(e.target.value) })}
              aria-label="Auto-lock timeout"
            >
              {[0, 1, 5, 15, 30, 60, 240].map((m) => (
                <option key={m} value={m}>
                  {m === 0 ? "Never" : m < 60 ? `${m} minute${m === 1 ? "" : "s"}` : `${m / 60} hour${m === 60 ? "" : "s"}`}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Lock when tab is hidden" hint="Seals the vault as soon as you switch tabs or minimise the window.">
            <Switch label="Lock when hidden" checked={ws.settings.lockOnHide} onChange={(v) => a.updateSettings({ lockOnHide: v })} />
          </Field>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant={mode === "change" ? "secondary" : "outline"} size="sm" onClick={() => { reset(); setMode(mode === "change" ? null : "change"); }}>
              <KeyRound size={13} /> Change passphrase
            </Button>
            <Button variant={mode === "disable" ? "danger" : "outline"} size="sm" onClick={() => { reset(); setMode(mode === "disable" ? null : "disable"); }}>
              Disable encryption
            </Button>
          </div>

          {mode === "change" && (
            <form onSubmit={change} className="space-y-3 rounded-lg border border-line p-4 animate-fade-in">
          <input type="text" name="username" autoComplete="username" value="cipher-notes-vault" readOnly hidden />
              <PassInput label="Current passphrase" value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
              <PassInput label="New passphrase (min 8 chars)" value={p1} onChange={setP1} autoComplete="new-password" />
              <Strength pass={p1} />
              <PassInput label="Confirm new passphrase" value={p2} onChange={setP2} autoComplete="new-password" />
              <Button type="submit" variant="primary" disabled={!validNew || !current || !!busy}>
                Re-encrypt with new passphrase
              </Button>
              {busyBox}
              {errorBox}
            </form>
          )}

          {mode === "disable" && (
            <form onSubmit={disable} className="space-y-3 rounded-lg border border-danger/30 p-4 animate-fade-in">
          <input type="text" name="username" autoComplete="username" value="cipher-notes-vault" readOnly hidden />
              <p className="text-[12.5px] text-fg-2">All notes will be decrypted and stored as plaintext.</p>
              <PassInput label="Current passphrase" value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
              <Button type="submit" variant="danger" disabled={!current || !!busy}>
                Decrypt & disable
              </Button>
              {busyBox}
              {errorBox}
            </form>
          )}
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------- data */

function DataPanel() {
  const ws = useWs();
  const a = useActions();
  const { toast } = useFeedback();
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [revs, setRevs] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    navigator.storage
      ?.estimate?.()
      .then((e) => alive && setUsage({ used: e.usage ?? 0, quota: e.quota ?? 0 }))
      .catch(() => {});
    navigator.storage
      ?.persisted?.()
      .then((p) => alive && setPersisted(p))
      .catch(() => {});
    ws.repo
      .revisionCount()
      .then((n) => alive && setRevs(n))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ws.repo]);

  const all = Object.values(ws.notes);
  const trash = all.filter((n) => n.trashedAt).length;

  const requestPersist = async () => {
    const ok = (await navigator.storage?.persist?.()) ?? false;
    setPersisted(ok);
    toast(ok ? { kind: "success", title: "Persistent storage granted" } : { kind: "warn", title: "Browser declined", body: "Installing the site or bookmarking it usually helps." });
  };

  const rawDump = async () => {
    const dump = await ws.repo.rawDump();
    downloadBlob(`cipher-notes-raw_${stamp()}.json`, new Blob([JSON.stringify(dump, null, 2)], { type: "application/json" }));
  };

  const pct = usage && usage.quota ? Math.min(100, (usage.used / usage.quota) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Engine", ws.storageKind === "indexeddb" ? "IndexedDB" : ws.storageKind === "localstorage" ? "localStorage" : "Memory"],
          ["Notes", String(all.length)],
          ["Versions", revs === null ? "…" : String(revs)],
          ["Persistent", persisted === null ? "…" : persisted ? "Yes" : "Best-effort"],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-line bg-panel-2 px-3 py-2.5">
            <MonoLabel className="!text-[9px]">{k}</MonoLabel>
            <div className="mt-1.5 truncate font-mono text-[13px] text-fg">{v}</div>
          </div>
        ))}
      </div>

      {usage && (
        <div>
          <div className="mb-1.5 flex justify-between font-mono text-[10.5px] text-muted">
            <span>ORIGIN STORAGE</span>
            <span>
              {formatBytes(usage.used)} / {formatBytes(usage.quota)}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-sunken">
            <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(pct, 1)}%` }} />
          </div>
        </div>
      )}

      {persisted === false && (
        <Field label="Request persistent storage" hint="Asks the browser not to evict your notes under storage pressure.">
          <Button variant="secondary" size="sm" onClick={() => void requestPersist()}>
            <Database size={13} /> Request
          </Button>
        </Field>
      )}

      <div>
        <MonoLabel className="mb-2">{"// Backup & portability"}</MonoLabel>
        <div className="grid gap-2 sm:grid-cols-3">
          <Button variant="secondary" className="justify-start" onClick={() => void a.exportBackup()}>
            <Download size={14} /> Backup (.json)
          </Button>
          <Button variant="secondary" className="justify-start" onClick={() => void a.exportMarkdownZip()}>
            <FileArchive size={14} /> Markdown (.zip)
          </Button>
          <Button variant="secondary" className="justify-start" onClick={a.pickImport}>
            <FileUp size={14} /> Import…
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted">Import accepts Cipher Notes backups and any .md / .txt files. You can also drag files onto the window.</p>
      </div>

      <Card tone="danger">
        <MonoLabel className="mb-3 !text-danger">{"// Danger zone"}</MonoLabel>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!trash} onClick={() => void a.emptyTrash()}>
            <Trash2 size={13} /> Empty trash ({trash})
          </Button>
          <Button variant="outline" size="sm" onClick={() => void rawDump()} title="Exports raw records exactly as stored (encrypted records stay encrypted)">
            <Database size={13} /> Raw storage dump
          </Button>
          <Button variant="danger" size="sm" onClick={() => void a.wipeAll()}>
            Wipe everything
          </Button>
        </div>
      </Card>
    </div>
  );
}

/* --------------------------------------------------------------- shortcuts */

export function ShortcutList() {
  const mod = useModKey();
  const groups: Array<[string, Array<[string, string]>]> = [
    [
      "Global",
      [
        ["Command palette", `${mod} K`],
        ["New note", "Alt N"],
        ["Search notes", `/  or  ${mod} ⇧ F`],
        ["Save + snapshot", `${mod} S`],
        ["Cycle Write / Split / Read", `${mod} E`],
        ["Focus mode", `${mod} \\`],
        ["Toggle inspector", `${mod} .`],
        ["Version history", `${mod} ⇧ H`],
        ["Lock vault", `${mod} ⇧ L`],
        ["Shortcuts", `${mod} /`],
      ],
    ],
    [
      "Editor",
      [
        ["Bold / Italic", `${mod} B / I`],
        ["Strikethrough", `${mod} ⇧ X`],
        ["Link", `${mod} ⇧ K`],
        ["Heading 1–3", `${mod} ⌥ 1–3`],
        ["Numbered / bullet / task list", `${mod} ⇧ 7 / 8 / 9`],
        ["Toggle task on line", `${mod} ↵`],
        ["Indent / outdent", "Tab / ⇧ Tab"],
        ["Link to note", "[["],
        ["Leave editor", "Esc"],
      ],
    ],
  ];
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      {groups.map(([title, rows]) => (
        <div key={title}>
          <MonoLabel className="mb-2">{"// " + title}</MonoLabel>
          <div>
            {rows.map(([label, keys]) => (
              <div key={label} className="flex items-center justify-between gap-3 border-b border-dashed border-line py-2 text-[13px] text-fg-2 last:border-0">
                <span>{label}</span>
                <Kbd>{keys}</Kbd>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------- modal */

export function SettingsModal({ open }: { open: boolean }) {
  const ws = useWs();
  const a = useActions();
  const theme = useTheme();
  const tab: SettingsTab = ws.modal === "shortcuts" ? "shortcuts" : ws.settingsTab;

  const tabs: Array<{ id: SettingsTab; label: string; icon: ReactNode }> = [
    { id: "appearance", label: "Appearance", icon: <Palette size={15} /> },
    { id: "editor", label: "Editor", icon: <PenLine size={15} /> },
    { id: "security", label: "Security", icon: <ShieldCheck size={15} /> },
    { id: "data", label: "Data", icon: <Database size={15} /> },
    { id: "shortcuts", label: "Shortcuts", icon: <Keyboard size={15} /> },
  ];
  const s = ws.settings;

  return (
    <Modal open={open} onClose={a.closeModal} label="Settings" className="max-w-3xl overflow-hidden">
      <ModalHeader title="Control panel" kicker="Settings" icon={<TbShieldLock size={17} />} onClose={a.closeModal} />
      <div className="flex max-h-[min(72vh,620px)] min-h-[420px] flex-col sm:flex-row">
        <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-line p-2 sm:w-48 sm:flex-col sm:border-r sm:border-b-0" aria-label="Settings sections">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => a.openModal("settings", t.id)}
              className={cn(
                "flex h-9 shrink-0 items-center gap-2.5 rounded-md px-3 text-[13px] transition-colors",
                tab === t.id ? "bg-sunken font-medium text-fg" : "text-muted hover:bg-sunken/60 hover:text-fg",
              )}
            >
              <span className={tab === t.id ? "text-accent" : undefined}>{t.icon}</span>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {tab === "appearance" && (
            <div>
              <Field label="Theme" hint="Follows your OS setting when set to System.">
                <Segmented
                  ariaLabel="Theme"
                  value={theme.pref}
                  onChange={theme.setPref}
                  options={[
                    { value: "light", label: "Light", icon: <Sun size={13} /> },
                    { value: "dark", label: "Dark", icon: <Moon size={13} /> },
                    { value: "system", label: "System", icon: <Monitor size={13} /> },
                  ]}
                />
              </Field>
              <Field label="Text size" hint={`${s.fontSize}px in the editor and preview.`}>
                <input
                  type="range"
                  min={13}
                  max={20}
                  step={1}
                  value={s.fontSize}
                  onChange={(e) => a.updateSettings({ fontSize: Number(e.target.value) })}
                  className="w-44 accent-[var(--accent)]"
                  aria-label="Text size"
                />
              </Field>
              <Field label="Line width" hint="Maximum width of the writing column.">
                <Segmented
                  ariaLabel="Line width"
                  value={s.lineWidth}
                  onChange={(v) => a.updateSettings({ lineWidth: v })}
                  options={[
                    { value: "narrow", label: "Narrow" },
                    { value: "normal", label: "Normal" },
                    { value: "wide", label: "Full" },
                  ]}
                />
              </Field>
              <Field label="Focus mode" hint="Hide the sidebar and note list.">
                <Switch label="Focus mode" checked={s.focusMode} onChange={(v) => a.updateSettings({ focusMode: v })} />
              </Field>
              <Field label="Inspector panel" hint="Outline, backlinks and stats on wide screens.">
                <Switch label="Inspector" checked={s.showInspector} onChange={(v) => a.updateSettings({ showInspector: v })} />
              </Field>
            </div>
          )}

          {tab === "editor" && (
            <div>
              <Field label="Editor font" hint="Monospace keeps markdown syntax aligned.">
                <Segmented
                  ariaLabel="Editor font"
                  value={s.editorFont}
                  onChange={(v) => a.updateSettings({ editorFont: v })}
                  options={[
                    { value: "mono", label: "Mono" },
                    { value: "sans", label: "Sans" },
                  ]}
                />
              </Field>
              <Field label="Default view" hint={<>Cycle any time with <Kbd>Ctrl/⌘ E</Kbd></>}>
                <Segmented
                  ariaLabel="Default view"
                  value={s.viewMode}
                  onChange={(v) => a.updateSettings({ viewMode: v })}
                  options={[
                    { value: "edit", label: "Write" },
                    { value: "split", label: "Split" },
                    { value: "preview", label: "Read" },
                  ]}
                />
              </Field>
              <Field label="Spellcheck" hint="Uses your browser’s dictionary.">
                <Switch label="Spellcheck" checked={s.spellcheck} onChange={(v) => a.updateSettings({ spellcheck: v })} />
              </Field>
              <Field label="Sort notes by">
                <Segmented
                  ariaLabel="Sort"
                  value={s.sort}
                  onChange={(v) => a.updateSettings({ sort: v })}
                  options={[
                    { value: "updated", label: "Edited" },
                    { value: "created", label: "Created" },
                    { value: "title", label: "Title" },
                  ]}
                />
              </Field>
              <Field label="Version history" hint="A snapshot is taken automatically every 5 minutes of editing; up to 60 per note.">
                <span className="font-mono text-xs text-muted">AUTO</span>
              </Field>
            </div>
          )}

          {tab === "security" && <SecurityPanel />}
          {tab === "data" && <DataPanel />}
          {tab === "shortcuts" && <ShortcutList />}
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-line bg-panel-2/60 px-5 py-2.5 font-mono text-[10px] text-muted">
        <span>CIPHER NOTES · LOCAL-FIRST · NO TELEMETRY</span>
        <span>{ws.lastSavedAt ? `LAST WRITE ${formatDateTime(ws.lastSavedAt)}` : "NO WRITES THIS SESSION"}</span>
      </div>
    </Modal>
  );
}
