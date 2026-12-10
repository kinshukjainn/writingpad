"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { RiShieldKeyholeFill } from "react-icons/ri";
import { Button, MonoLabel } from "./ui";
import { useFeedback } from "./feedback";
import type { Repo } from "@/lib/repo";
import type { VaultConfig } from "@/lib/types";
import { useTheme } from "@/lib/stores";
import { cn } from "@/lib/utils";

const LOCK_KEY = "cn-lock";

interface Throttle {
  fails: number;
  until: number;
}

function readThrottle(): Throttle {
  try {
    const t = JSON.parse(localStorage.getItem(LOCK_KEY) ?? "null") as Throttle | null;
    if (t && typeof t.fails === "number" && typeof t.until === "number") return t;
  } catch {
    /* ignore */
  }
  return { fails: 0, until: 0 };
}

function writeThrottle(t: Throttle) {
  try {
    if (t.fails === 0) localStorage.removeItem(LOCK_KEY);
    else localStorage.setItem(LOCK_KEY, JSON.stringify(t));
  } catch {
    /* ignore */
  }
}

export function LockScreen({ repo, vault, onUnlocked, onWiped }: { repo: Repo; vault: VaultConfig; onUnlocked: () => void; onWiped: () => void }) {
  const { confirm, dismissAll } = useFeedback();
  useTheme();

  // Toasts can mention note titles: never show them over a sealed vault.
  useEffect(() => {
    dismissAll();
  }, [dismissAll]);
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [throttle, setThrottle] = useState<Throttle>(readThrottle);
  const [tick, setTick] = useState(() => Date.now());
  const [shake, setShake] = useState(0);
  const [forgot, setForgot] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const remaining = Math.max(0, Math.ceil((throttle.until - tick) / 1000));
  const cooling = remaining > 0;

  useEffect(() => {
    if (throttle.until <= Date.now()) return;
    const iv = setInterval(() => {
      const t = Date.now();
      setTick(t);
      if (t >= throttle.until) {
        clearInterval(iv);
        inputRef.current?.focus();
      }
    }, 250);
    return () => clearInterval(iv);
  }, [throttle.until]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pass || busy || cooling) return;
    setBusy(true);
    try {
      const ok = await repo.unlock(pass);
      if (ok) {
        writeThrottle({ fails: 0, until: 0 });
        setPass("");
        onUnlocked();
        return;
      }
      const fails = throttle.fails + 1;
      const until = fails >= 5 ? Date.now() + Math.min(15 * 60_000, 30_000 * 2 ** (fails - 5)) : 0;
      const next = { fails, until };
      writeThrottle(next);
      setThrottle(next);
      setTick(Date.now());
      setShake((n) => n + 1);
      setPass("");
      requestAnimationFrame(() => inputRef.current?.focus());
    } finally {
      setBusy(false);
    }
  };

  const wipe = async () => {
    const ok = await confirm({
      title: "Destroy the encrypted vault?",
      body: "Without the passphrase the data is unreadable. This permanently erases every note on this device so you can start fresh.",
      confirmLabel: "Destroy vault",
      danger: true,
      typeToConfirm: "WIPE",
    });
    if (!ok) return;
    await repo.wipe();
    ["cn-lock", "cn-ui", "cn-seeded"].forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        /* ignore */
      }
    });
    onWiped();
  };

  return (
    <div className="relative flex h-dvh items-center justify-center overflow-hidden bg-bg bg-grid p-4">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,var(--bg)_72%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1/3 overflow-hidden opacity-60">
        <div className="h-full w-full animate-[scan_6s_linear_infinite] bg-gradient-to-b from-transparent via-[var(--glow)] to-transparent opacity-20" />
      </div>

      <div
        key={shake}
        className={cn(
          "brackets relative w-full max-w-[400px] rounded-2xl border border-line bg-panel/95 shadow-[var(--shadow)] backdrop-blur",
          shake > 0 ? "animate-shake" : "animate-pop-in",
        )}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <MonoLabel>Secure vault</MonoLabel>
          <span className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.14em] text-warn">
            <span className="status-dot !bg-warn" /> LOCKED
          </span>
        </div>

        <div className="px-6 pt-7 pb-6">
          <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-2xl border border-accent/30 bg-accent/10 text-accent shadow-[0_0_40px_-8px_var(--glow)]">
            <RiShieldKeyholeFill size={30} />
          </div>
          <h1 className="text-center text-xl font-semibold tracking-tight text-fg">Vault sealed</h1>
          <p className="mx-auto mt-1.5 max-w-[280px] text-center text-[13px] leading-relaxed text-muted">
            Enter your passphrase to decrypt your notes on this device.
          </p>

          <form onSubmit={submit} className="mt-6 space-y-3">
            <input type="text" name="username" autoComplete="username" value="cipher-notes-vault" readOnly hidden />
            <label className="block">
              <span className="sr-only">Passphrase</span>
              <span className="relative block">
                <input
                  ref={inputRef}
                  autoFocus
                  type={show ? "text" : "password"}
                  value={pass}
                  disabled={busy || cooling}
                  onChange={(e) => setPass(e.target.value)}
                  placeholder={cooling ? `Locked out · ${remaining}s` : "Passphrase"}
                  autoComplete="current-password"
                  spellCheck={false}
                  className={cn("field !h-11 pr-11 font-mono !text-[15px] tracking-wide", throttle.fails > 0 && !cooling && "!border-danger/50")}
                />
                <button
                  type="button"
                  aria-label={show ? "Hide passphrase" : "Show passphrase"}
                  onClick={() => setShow((v) => !v)}
                  className="absolute top-1/2 right-2.5 grid h-7 w-7 -translate-y-1/2 place-items-center rounded text-muted hover:text-fg"
                >
                  {show ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </span>
            </label>
            <Button type="submit" variant="primary" className="h-11 w-full" disabled={!pass || busy || cooling}>
              {busy ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> Deriving key…
                </>
              ) : (
                <>
                  Unlock <ArrowRight size={15} />
                </>
              )}
            </Button>
            <div className="h-4 text-center font-mono text-[10.5px] tracking-wide">
              {cooling ? (
                <span className="text-danger">TOO MANY ATTEMPTS · RETRY IN {remaining}s</span>
              ) : throttle.fails > 0 ? (
                <span className="text-danger">
                  ACCESS DENIED · {throttle.fails} FAILED ATTEMPT{throttle.fails === 1 ? "" : "S"}
                </span>
              ) : null}
            </div>
          </form>
        </div>

        <div className="grid grid-cols-3 border-t border-line font-mono text-[9.5px] tracking-[0.1em] text-muted">
          <div className="border-r border-line px-3 py-2.5">
            <div className="opacity-60">CIPHER</div>
            <div className="mt-1 text-fg-2">AES-256-GCM</div>
          </div>
          <div className="border-r border-line px-3 py-2.5">
            <div className="opacity-60">KDF</div>
            <div className="mt-1 text-fg-2">PBKDF2</div>
          </div>
          <div className="px-3 py-2.5">
            <div className="opacity-60">ROUNDS</div>
            <div className="mt-1 text-fg-2">{(vault.iterations / 1000).toFixed(0)}K</div>
          </div>
        </div>

        <div className="border-t border-line px-5 py-3 text-center">
          {!forgot ? (
            <button type="button" className="text-xs text-muted hover:text-fg hover:underline" onClick={() => setForgot(true)}>
              Forgot passphrase?
            </button>
          ) : (
            <div className="space-y-2.5 text-left animate-fade-in">
              <p className="text-xs leading-relaxed text-muted">
                There’s no recovery — the key is derived only from your passphrase and is never stored. Your only option is to erase this vault (restore from a backup afterwards if you have one).
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setForgot(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="danger" onClick={() => void wipe()}>
                  Erase vault
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="absolute bottom-4 font-mono text-[10px] tracking-[0.14em] text-muted/70">CIPHER NOTES · DATA NEVER LEAVES THIS DEVICE</p>
    </div>
  );
}
