"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X } from "lucide-react";
import { Button, Modal } from "./ui";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ toasts */

type ToastKind = "info" | "success" | "warn" | "error";

export interface ToastInput {
  kind?: ToastKind;
  title: string;
  body?: string;
  action?: { label: string; run: () => void };
  duration?: number;
}

interface ToastItem extends ToastInput {
  id: number;
}

/* ----------------------------------------------------------------- confirm */

export interface ConfirmInput {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  /** When set, the user must type this word to confirm. */
  typeToConfirm?: string;
}

interface FeedbackApi {
  toast: (t: ToastInput) => void;
  dismissAll: () => void;
  confirm: (c: ConfirmInput) => Promise<boolean>;
}

const FeedbackCtx = createContext<FeedbackApi | null>(null);

export function useFeedback(): FeedbackApi {
  const ctx = useContext(FeedbackCtx);
  if (!ctx) throw new Error("useFeedback must be used inside <FeedbackProvider>");
  return ctx;
}

const icons: Record<ToastKind, ReactNode> = {
  info: <Info size={15} />,
  success: <CheckCircle2 size={15} />,
  warn: <AlertTriangle size={15} />,
  error: <ShieldAlert size={15} />,
};

const tone: Record<ToastKind, string> = {
  info: "text-info",
  success: "text-accent",
  warn: "text-warn",
  error: "text-danger",
};

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const [pending, setPending] = useState<(ConfirmInput & { resolve: (v: boolean) => void }) | null>(null);
  const [typed, setTyped] = useState("");

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback(
    (t: ToastInput) => {
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-3), { ...t, id }]);
      setTimeout(() => dismiss(id), t.duration ?? (t.action ? 6500 : 4000));
    },
    [dismiss],
  );

  const confirm = useCallback(
    (c: ConfirmInput) =>
      new Promise<boolean>((resolve) => {
        setTyped("");
        setPending({ ...c, resolve });
      }),
    [],
  );

  const settle = (v: boolean) => {
    pending?.resolve(v);
    setPending(null);
  };

  const dismissAll = useCallback(() => setToasts([]), []);
  const api = useMemo(() => ({ toast, confirm, dismissAll }), [toast, confirm, dismissAll]);
  const needsWord = pending?.typeToConfirm;
  const canConfirm = !needsWord || typed.trim().toUpperCase() === needsWord.toUpperCase();

  return (
    <FeedbackCtx.Provider value={api}>
      {children}

      <div className="pointer-events-none fixed right-3 bottom-10 z-[60] flex w-[min(360px,calc(100vw-24px))] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => {
          const kind = t.kind ?? "info";
          return (
            <div
              key={t.id}
              className="pointer-events-auto flex items-start gap-3 overflow-hidden rounded-lg border border-line bg-panel p-3 shadow-[var(--shadow)] animate-slide-up"
            >
              <span className={cn("mt-0.5", tone[kind])}>{icons[kind]}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-fg">{t.title}</p>
                {t.body && <p className="mt-0.5 text-xs leading-relaxed text-muted">{t.body}</p>}
              </div>
              {t.action && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    t.action?.run();
                    dismiss(t.id);
                  }}
                >
                  {t.action.label}
                </Button>
              )}
              <button type="button" aria-label="Dismiss" className="text-muted hover:text-fg" onClick={() => dismiss(t.id)}>
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>

      <Modal open={!!pending} onClose={() => settle(false)} label={pending?.title ?? "Confirm"} className="max-w-md" align="center">
        {pending && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (canConfirm) settle(true);
            }}
          >
            <div className="flex gap-3 p-5">
              <div
                className={cn(
                  "grid h-9 w-9 shrink-0 place-items-center rounded-lg border",
                  pending.danger ? "border-danger/30 bg-danger/10 text-danger" : "border-line bg-panel-2 text-accent",
                )}
              >
                {pending.danger ? <AlertTriangle size={17} /> : <Info size={17} />}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-[15px] font-semibold text-fg">{pending.title}</h2>
                {pending.body && <div className="mt-1.5 text-sm leading-relaxed text-muted">{pending.body}</div>}
                {needsWord && (
                  <label className="mt-4 block">
                    <span className="mono-label">Type {needsWord} to confirm</span>
                    <input
                      data-autofocus
                      className="field mt-2 font-mono uppercase"
                      value={typed}
                      onChange={(e) => setTyped(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </label>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-line bg-panel-2/60 px-5 py-3">
              <Button variant="ghost" onClick={() => settle(false)} data-autofocus={needsWord ? undefined : true}>
                Cancel
              </Button>
              <Button type="submit" variant={pending.danger ? "danger" : "primary"} disabled={!canConfirm}>
                {pending.confirmLabel ?? "Confirm"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </FeedbackCtx.Provider>
  );
}
