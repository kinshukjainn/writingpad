"use client";

import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline";
type Size = "sm" | "md" | "icon" | "icon-sm";

const variants: Record<Variant, string> = {
  primary:
    "bg-accent text-accent-fg font-semibold shadow-[0_0_0_1px_var(--accent),0_6px_20px_-8px_var(--glow)] hover:brightness-110 active:brightness-95",
  secondary: "bg-panel-2 text-fg border border-line hover:border-line-strong hover:bg-sunken",
  ghost: "text-muted hover:text-fg hover:bg-sunken",
  danger: "bg-danger/10 text-danger border border-danger/30 hover:bg-danger/15 hover:border-danger/50",
  outline: "border border-line text-fg-2 hover:text-fg hover:border-accent/50",
};

const sizes: Record<Size, string> = {
  sm: "h-7 px-2.5 text-xs gap-1.5",
  md: "h-9 px-3.5 text-sm gap-2",
  icon: "h-8 w-8",
  "icon-sm": "h-7 w-7",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ className, variant = "secondary", size = "md", type = "button", ref, ...props }: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md font-medium whitespace-nowrap transition-[color,background-color,border-color,filter,box-shadow] duration-150 select-none disabled:pointer-events-none disabled:opacity-45",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-panel-2 px-1.5 font-mono text-[10px] font-medium text-muted shadow-[0_1px_0_var(--line)]",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export function MonoLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mono-label", className)}>{children}</div>;
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50",
        checked ? "border-accent bg-accent" : "border-line-strong bg-sunken",
      )}
    >
      <span
        className={cn(
          "inline-block h-3.5 w-3.5 rounded-full shadow transition-transform",
          checked ? "translate-x-[18px] bg-accent-fg" : "translate-x-[2px] bg-muted",
        )}
      />
    </button>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "md",
  ariaLabel,
}: {
  value: T;
  options: SegmentOption<T>[];
  onChange: (v: T) => void;
  size?: "sm" | "md";
  ariaLabel: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex rounded-lg border border-line bg-sunken p-0.5">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={o.label}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors",
              size === "sm" ? "h-6 px-2 text-[11px]" : "h-7 px-2.5 text-xs",
              active ? "bg-panel text-fg shadow-sm ring-1 ring-line" : "text-muted hover:text-fg",
            )}
          >
            {o.icon}
            <span className={o.icon ? "hidden sm:inline" : undefined}>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  children,
  className,
  label,
  align = "top",
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  label: string;
  align?: "top" | "center";
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const target = panel?.querySelector<HTMLElement>("[data-autofocus]") ?? panel;
    target?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
      } else if (e.key === "Tab" && panel) {
        const focusables = panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex justify-center bg-black/35 p-3 backdrop-blur-[3px] animate-fade-in sm:p-6 dark:bg-black/60",
        align === "top" ? "items-start pt-[8vh] sm:pt-[12vh]" : "items-center",
      )}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={cn(
          "brackets w-full rounded-xl border border-line bg-panel shadow-[var(--shadow)] outline-none animate-pop-in",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function ModalHeader({
  title,
  kicker,
  icon,
  onClose,
}: {
  title: string;
  kicker?: string;
  icon?: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
      {icon && (
        <div className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-panel-2 text-accent">{icon}</div>
      )}
      <div className="min-w-0 flex-1">
        {kicker && <MonoLabel className="mb-1">{kicker}</MonoLabel>}
        <h2 className="truncate text-[15px] font-semibold text-fg">{title}</h2>
      </div>
      <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close">
        <X size={16} />
      </Button>
    </div>
  );
}

export function EmptyHint({ icon, title, body, children }: { icon: ReactNode; title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-3 grid h-10 w-10 place-items-center rounded-lg border border-dashed border-line-strong text-muted">{icon}</div>
      <MonoLabel className="mb-2">{title}</MonoLabel>
      {body && <p className="max-w-[240px] text-xs leading-relaxed text-muted">{body}</p>}
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
