"use client";

import { memo, useMemo, useRef, useState } from "react";
import { Filter, Tag, X } from "lucide-react";
import { useSize } from "@/components/surface/charts";
import { labelsOf, measures, numbersOf, timesOf } from "@/lib/math/eda-frame";
import type { Condition } from "@/lib/math/eda-recipe";
import { histogram, meanOf, sampleIndex, sdOf } from "@/lib/math/eda-stats";
import { cn } from "@/lib/utils";
import { ACTION, Chips, dateText, EMPTY, many, nice, Pick, PRIMARY, share, useChoice, type Work } from "./bits";
import { Card, fade, Plot, useLook } from "./plot";

type Brush = { kind: "range"; range: [number, number] } | { kind: "set"; values: (string | null)[] };
const MOST = 12;

/** Drag across any chart and all the others show only those rows */
export function Crossfilter({ work }: { work: Work }) {
  const { profile, rows, apply } = work;
  const look = useLook();
  const useful = useMemo(() => profile.columns.filter((c) => !c.isPotentialId && !c.isConstant && c.count > 1 && (c.type !== "categorical" || c.uniqueCount <= 60)).map((c) => c.name), [profile]);
  const [wanted, setWanted] = useState<string[] | null>(null);
  const shown = (wanted ?? useful.slice(0, MOST)).filter((n) => useful.includes(n));
  const [brushes, setBrushes] = useState<Record<string, Brush>>({});
  const active = Object.entries(brushes).filter(([n]) => useful.includes(n));

  /* For each row, how many brushes leave it out, and which one when it is only one: a chart is not narrowed by its own brush */
  const state = useMemo(() => {
    const out = new Uint8Array(rows.length);
    const by = new Int16Array(rows.length).fill(-1);
    active.forEach(([name, b], k) => {
      const kind = profile.columns.find((c) => c.name === name)!.type;
      const fails = b.kind === "range"
        ? (() => { const v = kind === "datetime" ? timesOf(rows, name) : numbersOf(rows, name); return (i: number) => !(v[i] >= b.range[0] && v[i] <= b.range[1]); })()
        : (() => { const l = labelsOf(rows, name, MOST); const set = new Set(b.values); return (i: number) => !set.has(l.codes[i] < 0 ? null : l.levels[l.codes[i]]); })();
      for (let i = 0; i < rows.length; i++) if (fails(i)) {
        out[i]++;
        by[i] = k;
      }
    });
    const kept: number[] = [];
    for (let i = 0; i < rows.length; i++) if (!out[i]) kept.push(i);
    return { out, by, kept };
     
  }, [rows, profile, brushes]);
  const passes = (name: string) => {
    const k = active.findIndex(([n]) => n === name);
    return (i: number) => state.out[i] === 0 || (state.out[i] === 1 && state.by[i] === k);
  };
  const set = (name: string, b: Brush | null) => setBrushes((all) => {
    const next = { ...all };
    if (b) next[name] = b;
    else delete next[name];
    return next;
  });
  const narrowed = state.kept.length < rows.length;

  const conditions = (): Condition[] => active.map(([column, b]) => {
    if (b.kind === "range") return { column, range: b.range, ...(profile.columns.find((c) => c.name === column)!.type === "datetime" && { date: true }) };
    // "Other" stands for every value that is not shown by name
    const l = labelsOf(rows, column, MOST);
    const other = l.folded ? l.levels[l.levels.length - 1] : null;
    if (!other || !b.values.includes(other)) return { column, values: b.values };
    const named = new Set(l.levels.slice(0, -1));
    return { column, values: [...b.values.filter((v) => v !== other), ...new Set(rows.map((r) => r[column]).filter((v) => v !== null && v !== undefined).map(String).filter((v) => !named.has(v)))] };
  });

  /* What sets the chosen rows apart */
  const apart = useMemo(() => {
    if (!narrowed || state.kept.length < 2) return [];
    const inside = new Uint8Array(rows.length);
    for (const i of state.kept) inside[i] = 1;
    return useful.filter((n) => !brushes[n]).flatMap((name) => {
      const c = profile.columns.find((p) => p.name === name)!;
      if (c.type === "numerical") {
        const v = numbersOf(rows, name);
        const [a, b]: [number[], number[]] = [[], []];
        for (let i = 0; i < v.length; i++) if (Number.isFinite(v[i])) (inside[i] ? a : b).push(v[i]);
        if (a.length < 2 || b.length < 2) return [];
        const [ma, mb] = [meanOf(a), meanOf(b)];
        const d = (ma - mb) / (sdOf([...a.slice(0, 20_000), ...b.slice(0, 20_000)]) || 1);
        return [{ name, size: Math.abs(d), up: d > 0, text: `${nice(ma, 3)} on average, ${nice(mb, 3)} for the rest` }];
      }
      if (c.type === "datetime") return [];
      const l = labelsOf(rows, name, MOST);
      const counts = l.levels.map(() => [0, 0]);
      for (let i = 0; i < rows.length; i++) if (l.codes[i] >= 0) counts[l.codes[i]][inside[i] ? 0 : 1]++;
      const [na, nb] = [0, 1].map((k) => counts.reduce((s, x) => s + x[k], 0) || 1);
      const gaps = counts.map(([a, b], k) => ({ k, d: a / na - b / nb, a: a / na, b: b / nb })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
      return [{ name: `${name}: ${l.levels[gaps[0].k]}`, size: 2 * Math.abs(gaps[0].d), up: gaps[0].d > 0, text: `${share(gaps[0].a)} of these rows, ${share(gaps[0].b)} of the rest` }];
    }).sort((a, b) => b.size - a.size).slice(0, 7);
  }, [narrowed, state, rows, useful, brushes, profile]);

  /* Any two numbers against each other */
  const numbers = useMemo(() => measures(profile), [profile]);
  const pair = profile.correlations.strongestPairs[0];
  const [x, setX] = useChoice(numbers, pair?.colA);
  const [y, setY] = useChoice(numbers, pair?.colB ?? numbers[1]);
  const cloud = useMemo(() => {
    if (!x || !y) return null;
    const [a, b] = [numbersOf(rows, x), numbersOf(rows, y)];
    const some = sampleIndex(rows.length, 5000);
    const [off, on] = [some.filter((i) => state.out[i]), some.filter((i) => !state.out[i])];
    const trace = (list: number[], color: string, size: number, name: string) => ({ type: "scattergl", mode: "markers", name, x: list.map((i) => a[i]), y: list.map((i) => b[i]), marker: { color, size }, hovertemplate: `${x} %{x:.4g}<br>${y} %{y:.4g}<extra></extra>` });
    return { data: [trace(off, fade(look.soft, 0.22), 4, "Left out"), trace(on, fade(look.series[0], 0.65), 5, "Selected")], layout: { xaxis: { title: x }, yaxis: { title: y } } };
  }, [rows, x, y, state, look]);

  if (!useful.length) return <p className={EMPTY}>There is no column to filter by.</p>;
  return (
    <div className="space-y-3 sm:space-y-4">
      <Card title={narrowed ? `${state.kept.length.toLocaleString("en")} of ${many(rows.length, "row")} selected` : "Select rows"} note={narrowed ? `${share(state.kept.length / rows.length)} of the table` : "Drag across a chart, or click its bars. Every other chart follows"} plain extra={(
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={ACTION} disabled={!active.length} onClick={() => setBrushes({})}><X className="h-3.5 w-3.5" />Clear</button>
          <button type="button" className={ACTION} disabled={!narrowed || !state.kept.length} onClick={() => apply({ type: "add_column", name: "Selected", values: rows.map((_, i) => state.out[i] === 0), source: "a selection", python: [`# "Selected" marks the rows where ${active.map(([n]) => n).join(", ")} lie in the chosen ranges`] })}><Tag className="h-3.5 w-3.5" />Mark in a new column</button>
          <button type="button" className={PRIMARY} disabled={!narrowed || !state.kept.length} onClick={() => { if (apply({ type: "filter_all", conditions: conditions() })) setBrushes({}); }}><Filter className="h-3.5 w-3.5" />Keep only these</button>
        </div>
      )}>
        {active.length > 0 && <div className="mb-3 flex flex-wrap gap-1.5">{active.map(([n, b]) => {
          const date = profile.columns.find((c) => c.name === n)!.type === "datetime";
          return <button key={n} type="button" onClick={() => set(n, null)} aria-label={`Remove the filter on ${n}`} className="flex cursor-pointer items-center gap-1.5 rounded-full bg-brand/10 px-2.5 py-1 text-[11.5px] font-medium tabular-nums text-brand">{n}: {b.kind === "range" ? `${date ? dateText(b.range[0]) : nice(b.range[0], 3)} to ${date ? dateText(b.range[1]) : nice(b.range[1], 3)}` : b.values.map((v) => v ?? "empty").join(", ")}<X className="h-3 w-3" /></button>;
        })}</div>}
        <Chips label="Charts" all={useful} on={shown} onChange={setWanted} />
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-4">
        {shown.map((n) => <Brushed key={n} work={work} name={n} passes={passes(n)} brush={brushes[n] ?? null} stamp={state} onBrush={(b) => set(n, b)} />)}
      </div>
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
        <Card title="What sets them apart" note={narrowed ? "The selected rows against all others, largest difference first" : "Select some rows to compare them with the rest"} plain height="min-h-[280px]">
          {apart.length ? (
            <ul className="space-y-3">
              {apart.map((a) => (
                <li key={a.name}>
                  <div className="flex items-baseline justify-between gap-3 text-[12.5px]"><span className="truncate font-semibold text-zinc-900">{a.name}</span><span className="shrink-0 text-[11px] font-semibold text-zinc-600">{a.size < 0.2 ? "about the same" : `${a.size > 0.8 ? "much " : ""}${a.up ? "higher" : "lower"}`}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/[0.06] dark:bg-foreground/[0.09]"><div className="h-full rounded-full" style={{ width: `${Math.min(a.size / 1.5, 1) * 100}%`, background: a.up ? look.series[0] : look.series[1] }} /></div>
                  <p className="mt-1 text-[11px] tabular-nums text-zinc-500">{a.text}</p>
                </li>
              ))}
            </ul>
          ) : <p className={EMPTY}>{narrowed ? "Too few rows are left to compare." : "Nothing is selected yet."}</p>}
        </Card>
        {cloud && (
          <Card title="Selected rows in the whole" note={`${y} against ${x}`} height="h-[340px]" extra={<div className="flex gap-2"><Pick label="Across" hidden value={x} options={numbers} onChange={setX} className="w-32" /><Pick label="Up" hidden value={y} options={numbers} onChange={setY} className="w-32" /></div>}>
            <Plot {...cloud} label={`${y} against ${x}, with the selected rows in blue`} />
          </Card>
        )}
      </div>
    </div>
  );
}

interface BrushedProps { work: Work; name: string; passes: (i: number) => boolean; brush: Brush | null; /** changes when any brush does */ stamp: unknown; onBrush: (b: Brush | null) => void }

const Brushed = memo(function Brushed({ work, name, passes, brush, stamp, onBrush }: BrushedProps) {
  const { rows, profile } = work;
  const column = profile.columns.find((c) => c.name === name)!;
  const look = useLook();
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const from = useRef<number | null>(null);
  const label = column.type === "categorical" || column.type === "boolean";
  const few = column.type === "numerical" && column.uniqueCount <= 24;

  const all = useMemo(() => {
    if (label) {
      const l = labelsOf(rows, name, MOST);
      const gaps = l.codes.reduce((s, c) => s + (c < 0 ? 1 : 0), 0);
      return { kind: "set" as const, codes: l.codes, levels: l.levels as string[], gaps };
    }
    const v = column.type === "datetime" ? timesOf(rows, name) : numbersOf(rows, name);
    const H = histogram(v, few ? Math.min(column.uniqueCount, 24) : 28);
    return { kind: "range" as const, v, ...H };
  }, [rows, name, label, column, few]);
  const counts = useMemo(() => {
    const size = all.kind === "set" ? all.levels.length + (all.gaps ? 1 : 0) : all.counts.length;
    const [total, on] = [new Array<number>(size).fill(0), new Array<number>(size).fill(0)];
    for (let i = 0; i < rows.length; i++) {
      const k = all.kind === "set" ? (all.codes[i] < 0 ? all.levels.length : all.codes[i]) : Number.isFinite(all.v[i]) ? Math.min(Math.floor((all.v[i] - all.from) / all.step), size - 1) : -1;
      if (k < 0) continue;
      total[k]++;
      if (passes(i)) on[k]++;
    }
    return { total, on };
     
  }, [all, rows, stamp]);
  const top = Math.max(...counts.total, 1);
  const say = (v: number) => (column.type === "datetime" ? dateText(v) : nice(v, 3));
  const note = brush?.kind === "range" ? `${say(brush.range[0])} to ${say(brush.range[1])}` : brush ? many(brush.values.length, "value") : column.type === "numerical" ? "Drag to select" : label ? "Click to select" : "Drag to select a period";

  let body: React.ReactNode;
  if (all.kind === "set") {
    const names: (string | null)[] = [...all.levels, ...(all.gaps ? [null] : [])];
    body = (
      <ul className="h-full space-y-1 overflow-y-auto pr-1 [scrollbar-width:thin]">
        {names.map((n, k) => {
          const on = !brush || (brush.kind === "set" && brush.values.includes(n));
          return (
            <li key={n ?? "\0"}>
              <button
                type="button" aria-pressed={Boolean(brush) && on}
                onClick={() => {
                  const now = brush?.kind === "set" ? brush.values : [];
                  const next = now.includes(n) ? now.filter((v) => v !== n) : [...now, n];
                  onBrush(next.length && next.length < names.length ? { kind: "set", values: next } : null);
                }}
                className={cn("block w-full cursor-pointer rounded-md text-left transition-opacity", !on && "opacity-45")}
              >
                <span className="flex justify-between gap-2 text-[11px] leading-4"><span className={cn("truncate font-medium", n === null ? "text-zinc-500" : "text-zinc-800")}>{n ?? "empty"}</span><span className="tabular-nums text-zinc-500">{counts.on[k].toLocaleString("en")}</span></span>
                <span className="relative block h-2 overflow-hidden rounded-[3px]" style={{ background: "transparent" }}>
                  <span className="absolute inset-y-0 left-0 rounded-[3px]" style={{ width: `${(counts.total[k] / top) * 100}%`, background: fade(look.soft, 0.22) }} />
                  <span className="absolute inset-y-0 left-0 rounded-[3px] transition-[width] duration-150" style={{ width: `${(counts.on[k] / top) * 100}%`, background: look.series[0] }} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  } else {
    const size = all.counts.length;
    const end = all.from + size * all.step;
    const tall = h - 18;
    const X = (v: number) => ((v - all.from) / (end - all.from)) * w;
    const V = (px: number) => all.from + (Math.min(Math.max(px, 0), w) / w) * (end - all.from);
    const range = brush?.kind === "range" ? brush.range : null;
    const at = (e: React.PointerEvent) => V(e.clientX - e.currentTarget.getBoundingClientRect().left);
    // The brush settles on the edges of the bars, so what is coloured is exactly what is kept
    const snap = (a: number, b: number): [number, number] => {
      const [lo, hi] = [Math.floor((Math.min(a, b) - all.from) / all.step), Math.ceil((Math.max(a, b) - all.from) / all.step)];
      return [all.from + Math.max(lo, 0) * all.step, hi >= size ? end : all.from + hi * all.step - all.step * 1e-6];
    };
    const nudge = (d: number, wide: number) => {
      const [lo, hi] = range ?? [all.from, end];
      onBrush({ kind: "range", range: snap(lo + d * all.step + all.step / 2, hi + (d + wide) * all.step - all.step / 2) });
    };
    body = (
      <div ref={ref} className="h-full w-full">
        {w > 0 && (
          <svg
            width={w} height={h} className="block cursor-crosshair touch-pan-y select-none outline-none focus-visible:ring-2 focus-visible:ring-brand/50" tabIndex={0} role="slider" aria-label={`Range of ${name}`} aria-valuemin={all.from} aria-valuemax={end} aria-valuenow={range?.[0] ?? all.from} aria-valuetext={range ? `${say(range[0])} to ${say(range[1])}` : "everything"}
            onPointerDown={(e) => { from.current = at(e); e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { if (from.current !== null && Math.abs(X(at(e)) - X(from.current)) > 3) onBrush({ kind: "range", range: snap(from.current, at(e)) }); }}
            onPointerUp={(e) => { if (from.current !== null && Math.abs(X(at(e)) - X(from.current)) <= 3) onBrush(null); from.current = null; }}
            onPointerCancel={() => { from.current = null; }}
            onKeyDown={(e) => {
              const act: Record<string, () => void> = { ArrowRight: () => nudge(1, 0), ArrowLeft: () => nudge(-1, 0), ArrowUp: () => nudge(0, 1), ArrowDown: () => nudge(0, -1), Escape: () => onBrush(null) };
              if (!act[e.key]) return;
              e.preventDefault();
              act[e.key]();
            }}
          >
            {range && <rect x={X(range[0])} y="0" width={Math.max(X(range[1]) - X(range[0]), 1)} height={tall} fill={fade(look.series[0], 0.1)} rx="3" />}
            {counts.total.map((n, k) => {
              const [x, wide] = [(k / size) * w + 0.5, w / size - 1];
              const [a, b] = [(n / top) * (tall - 2), (counts.on[k] / top) * (tall - 2)];
              const mid = all.from + (k + 0.5) * all.step;
              const on = !range || (mid >= range[0] && mid <= range[1]);
              return <g key={k}><rect x={x} y={tall - a} width={wide} height={a} fill={fade(look.soft, 0.22)} rx="1.5" /><rect x={x} y={tall - b} width={wide} height={b} fill={on ? look.series[0] : fade(look.series[0], 0.35)} rx="1.5" /></g>;
            })}
            <line x1="0" x2={w} y1={tall} y2={tall} stroke={look.ink.line(0.15)} />
            {range && [0, 1].map((k) => <line key={k} x1={X(range[k])} x2={X(range[k])} y1="0" y2={tall} stroke={look.series[0]} strokeWidth="1.5" />)}
            <g className="fill-zinc-500 text-[10.5px] font-medium"><text x="0" y={h - 3}>{say(all.from)}</text><text x={w} y={h - 3} textAnchor="end">{say(end)}</text></g>
          </svg>
        )}
      </div>
    );
  }
  return <Card title={name} note={note} plain height="h-[150px]" extra={brush ? <button type="button" onClick={() => onBrush(null)} aria-label={`Clear ${name}`} className="cursor-pointer text-zinc-500 hover:text-zinc-900"><X className="h-4 w-4" /></button> : undefined}>{body}</Card>;
});
