"use client";

import { Moon, Sun } from "lucide-react";
import { switchTheme, useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * Both controls let CSS show the current theme (dark: classes) instead of waiting for React,
 * so a saved dark theme never shows the light state first.
 */

/** One-tap button for the top bar. */
export function ThemeToggle({ className }: { className?: string }) {
  const next = useTheme() === "dark" ? "light" : "dark";
  const label = `Switch to ${next} theme`;
  return (
    <button
      type="button"
      onClick={(e) => switchTheme(next, e.currentTarget)}
      aria-label={label}
      title={label}
      className={cn(
        "flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900",
        className
      )}
    >
      <Moon className="h-4 w-4 dark:hidden" />
      <Sun className="hidden h-4 w-4 dark:block" />
    </button>
  );
}

/** Labelled Light / Dark pair for the sidebar. */
export function ThemeSegment() {
  const theme = useTheme();
  const option = "relative flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60";
  return (
    <div
      role="group"
      aria-label="Theme"
      className="relative grid grid-cols-2 rounded-[10px] bg-sidebar-accent p-[3px] text-xs font-medium"
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-[3px] left-[3px] w-[calc(50%-3px)] rounded-[7px] bg-raised shadow-[0_1px_2px_rgba(0,0,0,0.1),0_0_0_0.5px_rgba(0,0,0,0.05)] dark:translate-x-full"
      />
      <button
        type="button"
        aria-pressed={theme === "light"}
        onClick={(e) => switchTheme("light", e.currentTarget)}
        className={cn(option, "text-sidebar-accent-foreground dark:text-sidebar-foreground dark:hover:text-sidebar-accent-foreground")}
      >
        <Sun className="h-3.5 w-3.5" /> Light
      </button>
      <button
        type="button"
        aria-pressed={theme === "dark"}
        onClick={(e) => switchTheme("dark", e.currentTarget)}
        className={cn(option, "text-sidebar-foreground hover:text-sidebar-accent-foreground dark:text-sidebar-accent-foreground")}
      >
        <Moon className="h-3.5 w-3.5" /> Dark
      </button>
    </div>
  );
}
