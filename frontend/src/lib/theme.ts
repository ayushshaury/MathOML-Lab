"use client";

import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

export type Theme = "light" | "dark";

const KEY = "theme"; // also read by the script in app/layout.tsx
const listeners = new Set<() => void>();

const current = (): Theme => (document.documentElement.classList.contains("dark") ? "dark" : "light");

function apply(theme: Theme) {
  const root = document.documentElement;
  root.classList.add("theme-switching"); // everything changes at once, with no half-faded colours
  root.classList.toggle("dark", theme === "dark");
  listeners.forEach((notify) => notify());
  void root.offsetHeight;
  root.classList.remove("theme-switching");
}

const onOtherTab = (e: StorageEvent) => {
  if (e.key === KEY) apply(e.newValue === "dark" ? "dark" : "light");
};

function subscribe(notify: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", onOtherTab);
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) window.removeEventListener("storage", onOtherTab);
  };
}

export const useTheme = () => useSyncExternalStore<Theme>(subscribe, current, () => "light");

/** Saves the choice and opens the new theme as a circle from the given element, where the browser can. */
export function switchTheme(theme: Theme, from: Element) {
  if (theme === current()) return;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Storage is blocked: the choice still holds until the page is closed
  }
  if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    apply(theme);
    return;
  }
  const box = from.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document
    .startViewTransition(() => flushSync(() => apply(theme)))
    .ready.then(() =>
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 550, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
      )
    )
    .catch(() => {}); // the browser skipped the animation; the theme has changed all the same
}

/**
 * Colours for charts that paint their own pixels (canvas, WebGL, Plotly), where CSS classes cannot reach.
 * The dark set was checked for contrast and colour-blind separation on the black card.
 */
const INKS = {
  light: {
    dark: false,
    paper: "#ffffff",
    strong: "#18181b",
    line: (alpha: number) => `rgba(0, 0, 0, ${alpha})`,
    blue: (alpha = 1) => `rgba(0, 113, 227, ${alpha})`,
    rose: (alpha = 1) => `rgba(225, 29, 72, ${alpha})`,
    green: (alpha = 1) => `rgba(5, 150, 105, ${alpha})`,
    amber: (alpha = 1) => `rgba(217, 119, 6, ${alpha})`,
    violet: "#6366f1",
  },
  dark: {
    dark: true,
    paper: "#0d0d0f",
    strong: "#f5f5f7",
    line: (alpha: number) => `rgba(255, 255, 255, ${Math.min(alpha * 1.5, 1)})`, // hairlines need more on black
    blue: (alpha = 1) => `rgba(41, 151, 255, ${alpha})`,
    rose: (alpha = 1) => `rgba(240, 56, 92, ${alpha})`,
    green: (alpha = 1) => `rgba(5, 150, 105, ${alpha})`,
    amber: (alpha = 1) => `rgba(217, 119, 6, ${alpha})`,
    violet: "#9333ea",
  },
};

export type Ink = (typeof INKS)[Theme];
/** for pictures that go on white paper, whatever the theme */
export const PRINT_INK: Ink = INKS.light;

export const useInk = (): Ink => INKS[useTheme()];
