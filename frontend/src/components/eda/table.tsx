"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Search, X } from "lucide-react";
import { useSize } from "@/components/surface/charts";
import { Toggle } from "@/components/surface/parts";
import { numbersOf } from "@/lib/math/eda-frame";
import { quantile, sorted } from "@/lib/math/eda-stats";
import { cn } from "@/lib/utils";
import { EMPTY, INPUT, KindIcon, many, nice, type Work } from "./bits";
import { Spark } from "./overview";
import { Card, fade, useLook } from "./plot";

const [ROW, HEAD] = [32, 78];

export function DataTable({ work }: { work: Work }) {
  const { profile, rows, inspect } = work;
  const look = useLook();
  const [box, { h }] = useSize<HTMLDivElement>();
  const [top, setTop] = useState(0);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ column: string; down: boolean } | null>(null);
  const [shade, setShade] = useState(true);
  const [open, setOpen] = useState<number | null>(null);

  const order = useMemo(() => {
    const words = query.trim().toLowerCase();
    let at = rows.map((_, i) => i);
    if (words) at = at.filter((i) => Object.values(rows[i]).some((v) => v !== null && String(v).toLowerCase().includes(words)));
    const by = sort && profile.columns.some((c) => c.name === sort.column) ? sort : null;
    if (by) at.sort((a, b) => {
      const [x, y] = [rows[a][by.column], rows[b][by.column]];
      if (x === null || x === undefined) return y === null || y === undefined ? a - b : 1; // gaps stay at the end
      if (y === null || y === undefined) return -1;
      const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      return (by.down ? -d : d) || a - b;
    });
    return at;
  }, [rows, query, sort, profile]);
  const ends = useMemo(() => new Map(profile.columns.filter((c) => c.numStats && c.uniqueCount > 1).map((c) => {
    const v = sorted(numbersOf(rows, c.name).filter(Number.isFinite));
    return [c.name, [quantile(v, 0.02), quantile(v, 0.98)] as const];
  })), [rows, profile]);

  const first = Math.max(Math.floor(top / ROW) - 6, 0);
  const some = order.slice(first, first + Math.ceil((h || 600) / ROW) + 12);
  const width = (name: string) => Math.min(Math.max(name.length * 7.6 + 46, 116), 210);
  const grid = { gridTemplateColumns: `60px ${profile.columns.map((c) => `minmax(${width(c.name)}px, 1fr)`).join(" ")}` };
  const total = 60 + profile.columns.reduce((s, c) => s + width(c.name), 0);
  const record = open !== null ? rows[open] : null;
  return (
    <Card
      title="Data" note={query ? `${order.length.toLocaleString("en")} of ${many(rows.length, "row")} match` : `${many(rows.length, "row")}, ${many(profile.columnCount, "column")}`}
      height="h-[clamp(420px,calc(100svh-330px),900px)]"
      extra={(
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="w-40"><Toggle label="Shade numbers" on={shade} onChange={setShade} /></div>
          <label className="relative block w-56">
            <span className="sr-only">Search all columns</span>
            <Search aria-hidden className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input value={query} onChange={(e) => { setQuery(e.target.value); setTop(0); box.current?.scrollTo({ top: 0 }); }} placeholder="Search all columns" className={cn(INPUT, "pl-8")} />
          </label>
        </div>
      )}
    >
      <div className="relative flex h-full gap-3">
        <div ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)} className="h-full min-w-0 flex-1 overflow-auto rounded-xl border border-black/[0.06] [scrollbar-width:thin] dark:border-foreground/[0.08]" tabIndex={0} role="region" aria-label="Table of the data">
          <div role="table" aria-rowcount={order.length} style={{ minWidth: total }}>
            <div role="row" className="sticky top-0 z-10 grid border-b border-black/[0.08] bg-white dark:border-foreground/10" style={{ ...grid, height: HEAD }}>
              <span className="sticky left-0 z-10 flex items-end bg-white px-3 pb-2 text-[11px] text-zinc-500">Row</span>
              {profile.columns.map((c) => {
                const on = sort?.column === c.name;
                return (
                  <button
                    key={c.name} type="button" role="columnheader" aria-sort={on ? (sort.down ? "descending" : "ascending") : "none"}
                    onClick={() => setSort(!on ? { column: c.name, down: false } : sort.down ? null : { column: c.name, down: true })}
                    className="flex min-w-0 cursor-pointer flex-col justify-end gap-1.5 px-3 pb-2 text-left hover:bg-black/[0.02] dark:hover:bg-foreground/[0.04]"
                  >
                    <Spark rows={rows} column={c} width={84} height={24} />
                    <span className="flex w-full min-w-0 items-center gap-1.5 text-[11.5px] font-semibold text-zinc-900"><KindIcon type={c.type} className="h-3 w-3" /><span className="truncate">{c.name}</span>{on && (sort.down ? <ArrowDown className="h-3 w-3 shrink-0 text-brand" /> : <ArrowUp className="h-3 w-3 shrink-0 text-brand" />)}</span>
                  </button>
                );
              })}
            </div>
            <div className="relative" style={{ height: order.length * ROW }}>
              {some.map((i, k) => (
                <div key={i} role="row" onClick={() => setOpen(i === open ? null : i)} className={cn("absolute inset-x-0 grid cursor-pointer items-center border-b border-black/[0.035] text-[12px] tabular-nums dark:border-foreground/[0.05]", open === i ? "bg-brand/10" : "hover:bg-black/[0.02] dark:hover:bg-foreground/[0.04]")} style={{ ...grid, height: ROW, top: (first + k) * ROW }}>
                  <span className="sticky left-0 flex h-full items-center bg-white px-3 text-[11px] text-zinc-400">{i + 1}</span>
                  {profile.columns.map((c) => {
                    const v = rows[i][c.name];
                    const e = shade && typeof v === "number" ? ends.get(c.name) : undefined;
                    return (
                      <span key={c.name} role="cell" className={cn("flex h-full min-w-0 items-center px-3", typeof v === "number" ? "justify-end text-zinc-900" : "text-zinc-700", (v === null || v === undefined) && "text-zinc-400")} style={e && e[1] > e[0] ? { background: fade(look.series[0], 0.02 + 0.24 * Math.min(Math.max(((v as number) - e[0]) / (e[1] - e[0]), 0), 1)) } : v === null || v === undefined ? { background: fade(look.series[1], 0.07) } : undefined}>
                        <span className="truncate">{v === null || v === undefined ? "empty" : typeof v === "number" ? nice(v, 7) : String(v)}</span>
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          {!order.length && <p className={EMPTY}>No row contains “{query}”.</p>}
        </div>
        {record && (
          <aside aria-label={`Row ${open! + 1}`} className="w-64 shrink-0 overflow-y-auto rounded-xl border border-black/[0.06] bg-white p-4 [scrollbar-width:thin] dark:border-foreground/[0.08] max-sm:absolute max-sm:inset-y-0 max-sm:right-0 max-sm:z-20 max-sm:shadow-xl">
            <div className="mb-2 flex items-center justify-between"><h3 className="text-[13px] font-bold text-zinc-900">Row {open! + 1}</h3><button type="button" onClick={() => setOpen(null)} aria-label="Close the row" className="cursor-pointer text-zinc-500 hover:text-zinc-900"><X className="h-4 w-4" /></button></div>
            <dl>
              {profile.columns.map((c) => {
                const v = record[c.name];
                const s = c.numStats;
                const z = s && typeof v === "number" && s.stdDev > 0 ? (v - s.mean) / s.stdDev : null;
                return (
                  <div key={c.name} className="border-t border-black/[0.05] py-1.5 dark:border-foreground/[0.07]">
                    <dt><button type="button" onClick={() => inspect(c.name)} className="cursor-pointer text-[11px] text-zinc-500 hover:text-brand">{c.name}</button></dt>
                    <dd className="flex items-baseline justify-between gap-2 text-[12.5px] font-semibold tabular-nums text-zinc-900"><span className="min-w-0 break-words">{v === null || v === undefined ? <span className="font-normal text-zinc-400">empty</span> : typeof v === "number" ? nice(v, 7) : String(v)}</span>{z !== null && <span className={cn("shrink-0 text-[10.5px] font-medium", Math.abs(z) > 3 ? "text-rose-600" : "text-zinc-500")} title="Standard deviations from the mean">{z > 0 ? "+" : "−"}{Math.abs(z).toFixed(1)} SD</span>}</dd>
                  </div>
                );
              })}
            </dl>
          </aside>
        )}
      </div>
    </Card>
  );
}
