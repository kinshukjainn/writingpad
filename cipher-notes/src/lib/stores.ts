"use client";

import { useEffect, useSyncExternalStore } from "react";

/* ---------------------------------------------------------------- clock */

let now = Date.now();
const clockSubs = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | null = null;

function subscribeClock(cb: () => void) {
  clockSubs.add(cb);
  if (!clockTimer) {
    clockTimer = setInterval(() => {
      now = Date.now();
      clockSubs.forEach((f) => f());
    }, 30_000);
  }
  return () => {
    clockSubs.delete(cb);
    if (clockSubs.size === 0 && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  };
}

/** A render-safe "current time" that refreshes every 30s. */
export function useNow(): number {
  return useSyncExternalStore(subscribeClock, () => now, () => now);
}

export function tickNow(): void {
  now = Date.now();
  clockSubs.forEach((f) => f());
}

/* ---------------------------------------------------------------- cursor */

let cursor = { line: 1, col: 1 };
const cursorSubs = new Set<() => void>();

export function setCursor(line: number, col: number): void {
  if (cursor.line === line && cursor.col === col) return;
  cursor = { line, col };
  cursorSubs.forEach((f) => f());
}

export function useCursor(): { line: number; col: number } {
  return useSyncExternalStore(
    (cb) => {
      cursorSubs.add(cb);
      return () => cursorSubs.delete(cb);
    },
    () => cursor,
    () => cursor,
  );
}

/* ---------------------------------------------------------------- theme */

export type ThemePref = "light" | "dark" | "system";
const THEME_KEY = "cn-theme";
const themeSubs = new Set<() => void>();

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function systemDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyTheme(): void {
  const pref = readPref();
  const dark = pref === "dark" || (pref === "system" && systemDark());
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
}

function subscribeTheme(cb: () => void) {
  themeSubs.add(cb);
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_KEY) cb();
  };
  mq.addEventListener("change", cb);
  window.addEventListener("storage", onStorage);
  return () => {
    themeSubs.delete(cb);
    mq.removeEventListener("change", cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function setThemePref(pref: ThemePref): void {
  try {
    if (pref === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* ignore */
  }
  applyTheme();
  themeSubs.forEach((f) => f());
}

export function useTheme() {
  const snap = useSyncExternalStore(
    subscribeTheme,
    () => `${readPref()}|${systemDark() ? "dark" : "light"}`,
    () => "system|light",
  );
  const [pref, sys] = snap.split("|") as [ThemePref, "light" | "dark"];
  const resolved: "light" | "dark" = pref === "system" ? sys : pref;
  useEffect(() => {
    applyTheme();
  }, [snap]);
  return {
    pref,
    resolved,
    setPref: setThemePref,
    toggle: () => setThemePref(resolved === "dark" ? "light" : "dark"),
  };
}

/* --------------------------------------------------------------- platform */

const noop = () => () => {};

/** "⌘" on Apple platforms, "Ctrl" elsewhere. Hydration-safe. */
export function useModKey(): string {
  return useSyncExternalStore(
    noop,
    () => (/Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl"),
    () => "Ctrl",
  );
}
