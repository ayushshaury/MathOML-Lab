"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronDown, Hash, Loader2, ToggleLeft, Type } from "lucide-react";
import type { ColumnProfile, DataRow, DatasetProfile } from "@/lib/math/eda-engine";
import type { JobName, Jobs } from "@/lib/math/eda-jobs";
import type { Action, Table } from "@/lib/math/eda-recipe";
import { cn } from "@/lib/utils";

/** What every page of the studio gets to work with */
export interface Work {
  name: string;
  rows: DataRow[];
  headers: string[];
  table: Table;
  profile: DatasetProfile;
  apply: (...actions: Action[]) => boolean;
  /** opens a column on the Overview page */
  inspect: (column: string) => void;
}

/* ------------------------------------------------------------------ */
/* Words and numbers                                                   */
/* ------------------------------------------------------------------ */

/** A number short enough to read at a glance, with thousands marked and a true minus sign */
// Made once: a new formatter for every number takes most of the time of a large chart
const DIGITS = new Intl.NumberFormat("en", { maximumFractionDigits: 8 });
export function nice(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a < 1e-12) return "0";
  const s = a >= 1e9 || a < 1e-4 ? v.toExponential(2).replace("e+", "e") : a >= 1000 ? Math.round(v * 10 ** Math.max(digits - 1 - Math.floor(Math.log10(a)), 0)) / 10 ** Math.max(digits - 1 - Math.floor(Math.log10(a)), 0) : +v.toPrecision(digits);
  return (typeof s === "number" ? DIGITS.format(s) : s).replace(/-/g, "−");
}
export const pText = (p: number): string => (!Number.isFinite(p) ? "–" : p < 0.001 ? "< 0.001" : p.toFixed(3));
export const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : more}`;
export const share = (v: number, digits = 1) => `${(v * 100).toFixed(v && Math.abs(v) < 0.0995 ? digits : 0)}%`;
export const dateText = (t: number, step = "day") => new Date(t).toLocaleDateString("en-GB", { timeZone: "UTC", year: "numeric", ...(step === "year" ? {} : { month: "short" }), ...(step === "day" || step === "week" ? { day: "numeric" } : {}), ...(step === "hour" ? { day: "numeric", hour: "2-digit" } : {}) });

/* ------------------------------------------------------------------ */
/* Work that takes a while                                             */
/* ------------------------------------------------------------------ */

type Args<N extends JobName> = Parameters<Jobs[N]>;
type Out<N extends JobName> = ReturnType<Jobs[N]>;
export interface JobState<T> { result: T | null; error: string | null; busy: boolean }

/** Runs an analysis in the background. New arguments stop the old run; null means there is nothing to work out yet. Keep `args` in useMemo. */
export function useJob<N extends JobName>(name: N, args: Args<N> | null): JobState<Out<N>> {
  const [state, setState] = useState<{ args: Args<N> | null; result: Out<N> | null; error: string | null }>({ args: null, result: null, error: null });
  const finished = useRef<Args<N> | null>(null);
  useEffect(() => {
    // Effects run again when a hidden page is shown, but the answer is still there
    if (!args || finished.current === args) return;
    const worker = new Worker(new URL("../../lib/math/eda.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ ok?: Out<N>; error?: string }>) => {
      finished.current = args;
      setState({ args, result: data.ok ?? null, error: data.error ?? null });
      worker.terminate();
    };
    worker.onerror = () => {
      setState({ args, result: null, error: "This analysis stopped unexpectedly. Try fewer columns or rows." });
      worker.terminate();
    };
    worker.postMessage({ name, args });
    return () => worker.terminate();
  }, [name, args]);
  const done = state.args === args;
  // The last answer stays on screen, dimmed, until the new one is there
  return { result: args ? state.result : null, error: done ? state.error : null, busy: args !== null && !done };
}

/** Shows the last answer while the next is worked out */
export function Waiting({ job, text, children }: { job: JobState<unknown>; text: string; children: React.ReactNode }) {
  if (job.error) return <p className={EMPTY}>{job.error}</p>;
  if (!job.result) return <p className={cn(EMPTY, "gap-2")}><Loader2 className="h-4 w-4 animate-spin" />{text}</p>;
  return (
    <div className="relative h-full">
      <div className={cn("h-full transition-opacity duration-200", job.busy && "pointer-events-none opacity-40")}>{children}</div>
      {job.busy && <span role="status" className="glass-pill absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-zinc-700"><Loader2 className="h-3.5 w-3.5 animate-spin" />{text}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

export const EMPTY = "flex h-full min-h-32 items-center justify-center px-6 text-center text-[13px] leading-relaxed text-zinc-500";
export const INPUT = "h-9 w-full min-w-0 rounded-xl border border-white/80 bg-zinc-200/40 px-3 text-[12.5px] text-zinc-900 shadow-inner outline-none placeholder:text-zinc-400 focus:border-brand/50 dark:border-foreground/10";
export const ACTION = "apple-clay-surface inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold text-zinc-800 disabled:pointer-events-none disabled:opacity-45";
export const PRIMARY = "apple-clay-blue inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 text-xs font-semibold text-white transition-transform active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45";

export type Choices = readonly (string | { id: string; label: string; off?: boolean })[];

export function Pick({ label, value, options, onChange, hidden, className }: { label: string; value: string; options: Choices; onChange: (v: string) => void; /** the label is read out but not shown */ hidden?: boolean; className?: string }) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className={hidden ? "sr-only" : "mb-1 block text-[11px] font-medium text-zinc-500"}>{label}</span>
      <span className="relative block">
        <select value={value} onChange={(e) => onChange(e.target.value)} className={cn("apple-clay-surface w-full cursor-pointer appearance-none truncate rounded-xl pl-3 pr-7 text-[12px] font-medium text-zinc-800 outline-none focus-visible:ring-2 focus-visible:ring-brand/50", hidden ? "h-8" : "h-9")}>
          {options.map((o) => (typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.id} value={o.id} disabled={o.off}>{o.label}</option>))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
      </span>
    </label>
  );
}

export function Slide({ label, value, min, max, step = 1, onChange, format = String }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 flex justify-between gap-2 text-[11px] font-medium text-zinc-500"><span>{label}</span><span className="tabular-nums text-zinc-900">{format(value)}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="block h-5 w-full cursor-pointer accent-[var(--brand)]" />
    </label>
  );
}

/** A row of names to switch on and off */
export function Chips({ label, all, on, onChange, least = 1, extra }: { label: string; all: string[]; on: string[]; onChange: (v: string[]) => void; least?: number; extra?: React.ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <div className="mb-2 flex items-center justify-between gap-3 text-[11px] font-medium text-zinc-500">
        <span>{label} <span className="tabular-nums">({on.length} of {all.length})</span></span>
        {extra ?? (on.length < all.length && <button type="button" onClick={() => onChange(all)} className="cursor-pointer font-semibold text-brand">All</button>)}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {all.map((n) => {
          const is = on.includes(n);
          return (
            <button
              key={n} type="button" aria-pressed={is} disabled={is && on.length <= least}
              onClick={() => onChange(is ? on.filter((x) => x !== n) : all.filter((x) => x === n || on.includes(x)))}
              className={cn("max-w-44 cursor-pointer truncate rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors disabled:cursor-default", is ? "border-brand/25 bg-brand/10 text-brand" : "border-black/[0.07] text-zinc-500 hover:text-zinc-900 dark:border-foreground/10")}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** A few key numbers side by side */
export function Facts({ items, className }: { items: { name: string; value: React.ReactNode; note?: React.ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("flex flex-wrap gap-x-7 gap-y-3 tabular-nums", className)}>
      {items.map((f) => (
        <div key={f.name}>
          <dt className="text-[11px] text-zinc-500">{f.name}</dt>
          <dd className="text-[17px] font-bold leading-tight text-zinc-900">{f.value}</dd>
          {f.note && <dd className="mt-0.5 text-[11px] text-zinc-500">{f.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

const KINDS = { numerical: { icon: Hash, name: "Number" }, categorical: { icon: Type, name: "Category" }, boolean: { icon: ToggleLeft, name: "Yes or no" }, datetime: { icon: Calendar, name: "Date" } } as const;
export const kindName = (t: ColumnProfile["type"]) => KINDS[t].name;
export function KindIcon({ type, className }: { type: ColumnProfile["type"]; className?: string }) {
  const Icon = KINDS[type].icon;
  return <Icon aria-label={KINDS[type].name} className={cn("h-3.5 w-3.5 shrink-0 text-zinc-500", className)} />;
}

export const TH = "whitespace-nowrap px-3 py-2 text-left text-[11px] font-medium text-zinc-500 first:pl-0 last:pr-0";
export const TD = "whitespace-nowrap px-3 py-2 text-[12px] tabular-nums text-zinc-700 first:pl-0 last:pr-0";
export const TR = "border-t border-black/[0.05] dark:border-foreground/[0.07]";

/** A choice that falls back to the first option when the table no longer has the chosen one */
export function useChoice(options: string[], first?: string): [string, (v: string) => void] {
  const [value, setValue] = useState(first ?? options[0] ?? "");
  return [options.includes(value) ? value : first && options.includes(first) ? first : options[0] ?? "", setValue];
}

/** Ticks up only once the value has been still for a moment, for sliders in front of slow work */
export function useCalm<T>(value: T, wait = 250): T {
  const [calm, setCalm] = useState(value);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => setCalm(value), wait);
    return () => clearTimeout(t);
  }, [value, wait]);
  return calm;
}
