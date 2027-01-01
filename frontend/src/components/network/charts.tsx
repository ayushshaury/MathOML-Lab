"use client";

import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import { useSize } from "@/components/surface/charts";
import { stopsFor, tint } from "@/components/surface/palettes";
import { ChartCard, num } from "@/components/surface/parts";
import { createSurfaceView, type SurfaceView } from "@/components/surface/scene";
import { classScores, type Landscape, type Mark } from "@/lib/math/neural";
import { sampleGrid, ticks } from "@/lib/math/surface";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Tip } from "./answer";
import { css, heat, paintFor } from "./paint";

/* ------------------------------------------------------------------ */
/* Training so far                                                     */
/* ------------------------------------------------------------------ */

/** Training in grey, test in blue: the test is what counts */
export function SetKey() {
  return (
    <div className="flex shrink-0 gap-3 text-[11px] text-zinc-600">
      <span className="flex items-center gap-1.5"><span aria-hidden className="h-[2.5px] w-3.5 rounded-full bg-zinc-400" />Training</span>
      <span className="flex items-center gap-1.5"><span aria-hidden className="h-[2.5px] w-3.5 rounded-full bg-brand" />Test</span>
    </div>
  );
}

interface HistoryProps {
  marks: Mark[];
  value: (m: Mark, set: "train" | "test") => number;
  name: string;
  format: (v: number) => string;
  /** the top of the scale, when it is known */
  most?: number;
  /** each grid line ten times the last */
  log?: boolean;
}

export const History = memo(function History({ marks, value: real, name, format, most, log }: HistoryProps) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const { dark, line } = useInk();
  const [L, R, T, B] = [42, 12, 8, 24];
  const p = paintFor(dark);
  const fade = useId();
  const value = useMemo(() => (log ? (m: Mark, set: "train" | "test") => Math.log10(Math.max(real(m, set), 1e-6)) : real), [real, log]);
  const write = (v: number) => format(log ? 10 ** v : v);
  const end = Math.max(marks[marks.length - 1].epoch, 10);
  const [lo, hi] = useMemo(() => {
    const all = marks.flatMap((m) => [value(m, "train"), value(m, "test")]).filter(Number.isFinite);
    if (!all.length) return [0, most ?? 1];
    const low = Math.min(...all);
    if (log) return [Math.floor(low), Math.max(Math.ceil(Math.max(...all)), Math.floor(low) + 1)];
    // One wild start should not flatten everything after it
    const sorted = [...all].sort((a, b) => a - b);
    const high = most ?? Math.min(sorted[sorted.length - 1], sorted[Math.floor(sorted.length * 0.98)] * 1.6) * 1.05;
    return [Math.max(Math.min(low, 0), -1), Math.max(high, 1e-3)];
  }, [marks, value, most, log]);
  const X = (e: number) => L + (e / end) * (w - L - R);
  const Y = (v: number) => T + ((hi - Math.min(Math.max(v, lo), hi)) / (hi - lo)) * (h - T - B);
  const paths = useMemo(() => {
    const step = Math.max(1, Math.floor(marks.length / Math.max(w, 100)));
    const some = marks.filter((_, i) => i % step === 0 || i === marks.length - 1);
    return (["train", "test"] as const).map((set) => {
      const pts = some.filter((m) => Number.isFinite(value(m, set))).map((m) => `${X(m.epoch).toFixed(1)},${Y(value(m, set)).toFixed(1)}`);
      return pts.length > 1 ? `M${pts.join("L")}` : "";
    });
  }, [marks, value, w, h, lo, hi, end]);
  const here = at === null ? null : marks.reduce((a, b) => (Math.abs(b.epoch - at) < Math.abs(a.epoch - at) ? b : a));
  const last = marks[marks.length - 1];
  return (
    <div
      ref={ref}
      className="relative h-full w-full"
      onPointerMove={(e) => {
        const x = ((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / (w - L - R)) * end;
        setAt(x >= 0 && x <= end ? x : null);
      }}
      onPointerLeave={() => setAt(null)}
    >
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={`${name} over ${last.epoch} epochs. Now ${write(value(last, "train"))} on the training set and ${write(value(last, "test"))} on the test set`} className="absolute inset-0 block">
          <g className="fill-zinc-500 text-[10.5px] font-medium">
            {(log ? Array.from({ length: hi - lo + 1 }, (_, i) => lo + i) : ticks(lo, hi, 4)).map((t) => (
              <g key={t}>
                <line x1={L} x2={w - R} y1={Y(t)} y2={Y(t)} stroke={line(t === (log ? lo : 0) ? 0.16 : 0.06)} />
                <text x={L - 7} y={Y(t)} textAnchor="end" dominantBaseline="central">{write(t)}</text>
              </g>
            ))}
            {ticks(0, end, w < 300 ? 3 : 5).map((t) => <text key={t} x={X(t)} y={h - 7} textAnchor="middle">{num(t)}</text>)}
          </g>
          <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={css(p.sides[0])} stopOpacity="0.2" /><stop offset="1" stopColor={css(p.sides[0])} stopOpacity="0" /></linearGradient>
          {paths[1] && <path d={`${paths[1]}L${X(last.epoch)},${h - B}L${X(0)},${h - B}Z`} fill={`url(#${fade})`} />}
          <path d={paths[0]} fill="none" className="stroke-zinc-400" strokeWidth="2" strokeLinejoin="round" />
          <path d={paths[1]} fill="none" className="stroke-brand" strokeWidth="2" strokeLinejoin="round" />
          {here && <line x1={X(here.epoch)} x2={X(here.epoch)} y1={T} y2={h - B} stroke={line(0.22)} />}
          {(["train", "test"] as const).map((set) => {
            const v = value(here ?? last, set);
            return Number.isFinite(v) && <circle key={set} cx={X((here ?? last).epoch)} cy={Y(v)} r="4.2" className={set === "train" ? "fill-zinc-400" : "fill-brand"} stroke={dark ? "#0d0d0f" : "#fff"} strokeWidth="2" />;
          })}
        </svg>
      )}
      {here && (
        <Tip x={X(here.epoch)} y={Math.max(Y(Math.max(value(here, "train"), value(here, "test")) || lo), 0)} w={w}>
          Epoch {here.epoch}<br />
          <span className="font-normal text-zinc-600">Training {write(value(here, "train"))}, test {write(value(here, "test"))}</span>
        </Tip>
      )}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* Confusion matrix                                                    */
/* ------------------------------------------------------------------ */

export const Confusion = memo(function Confusion({ counts, names }: { counts: number[][]; names: string[] }) {
  const { dark } = useInk();
  const p = paintFor(dark);
  const many = names.length > 4;
  const scores = classScores(counts);
  return (
    <div className="flex h-full flex-col">
      <div className="grid min-h-0 flex-1 gap-[2px]" style={{ gridTemplateColumns: `${many ? 18 : 62}px repeat(${names.length}, minmax(0, 1fr))${many ? "" : " 62px"}`, gridTemplateRows: `18px repeat(${names.length}, minmax(0, 1fr))` }} role="table" aria-label="What each test point is, against what the network answered">
        <div role="row" className="contents">
          <span role="columnheader" aria-label="Really" />
          {names.map((n) => <span key={n} role="columnheader" className="truncate text-center text-[11px] text-zinc-500">{n}</span>)}
          {!many && <span role="columnheader" className="text-center text-[11px] text-zinc-500">Recall</span>}
        </div>
        {counts.map((row, t) => (
          <div key={t} role="row" className="contents">
            <span role="rowheader" className="flex items-center text-[11px] text-zinc-500">{names[t]}</span>
            {row.map((v, a) => {
              const share = scores[t].count ? v / scores[t].count : 0;
              return (
                <span
                  key={a}
                  role="cell"
                  title={`${v} of ${scores[t].count} samples of ${names[t]} were predicted as ${names[a]}`}
                  className={cn("flex flex-col items-center justify-center rounded-md tabular-nums", many ? "text-[11px]" : "text-xl font-bold", share > 0.35 ? "text-white" : "text-zinc-900", !v && "text-zinc-400")}
                  // The share of the row, in one hue: a good network lights up the diagonal
                  style={{ background: css(heat(p, false, v ? 0.12 + share * (dark ? 0.46 : 0.66) : 0)) }}
                >
                  {many && !v ? "" : v}
                  {!many && v > 0 && <span className="text-[11px] font-medium opacity-75">{Math.round(share * 100)}%</span>}
                </span>
              );
            })}
            {!many && <span role="cell" className="flex items-center justify-center text-xs tabular-nums text-zinc-600">{scores[t].count ? `${Math.round(scores[t].recall * 100)}%` : "none"}</span>}
          </div>
        ))}
      </div>
      <p className="mt-2 text-center text-[11px] text-zinc-500">Actual class down, predicted class across</p>
    </div>
  );
});

/** For a curve: what it said against what was true. Perfect answers lie on the line. */
export const TruthPlot = memo(function TruthPlot({ pairs }: { pairs: [truth: number, said: number][] }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const { dark, line } = useInk();
  const p = paintFor(dark);
  const all = pairs.flat().filter(Number.isFinite);
  const [a, b] = [Math.min(...all, -1), Math.max(...all, 1)];
  const [lo, hi] = [a - (b - a) * 0.06, b + (b - a) * 0.06];
  const X = (v: number) => 40 + ((v - lo) / (hi - lo)) * (w - 52);
  const Y = (v: number) => 8 + ((hi - v) / (hi - lo)) * (h - 46);
  return (
    <div ref={ref} className="relative h-full w-full">
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="What the network said for each test point, against the true value" className="absolute inset-0 block">
          <g className="fill-zinc-500 text-[10.5px] font-medium">
            {ticks(lo, hi, 5).map((t) => (
              <g key={t}>
                <line x1="40" x2={w - 12} y1={Y(t)} y2={Y(t)} stroke={line(0.06)} />
                <text x="33" y={Y(t)} textAnchor="end" dominantBaseline="central">{num(t)}</text>
                <text x={X(t)} y={h - 24} textAnchor="middle">{num(t)}</text>
              </g>
            ))}
            <text x={(w + 28) / 2} y={h - 6} textAnchor="middle">Actual value</text>
          </g>
          <line x1={X(lo)} y1={Y(lo)} x2={X(hi)} y2={Y(hi)} stroke={line(0.3)} strokeWidth="1.5" />
          {pairs.map(([t, s], i) => <circle key={i} cx={X(t)} cy={Y(s)} r="4" fill={css(p.sides[0], 0.85)} stroke={css(p.paper)} strokeWidth="1.5"><title>{`Actual ${num(t, 3)}, predicted ${num(s, 3)}`}</title></circle>)}
        </svg>
      )}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* The loss landscape                                                  */
/* ------------------------------------------------------------------ */

export const LandscapeCard = memo(function LandscapeCard({ land, run, className, height }: { land: Landscape | null; run: number; className?: string; height: string }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<SurfaceView | null>(null);
  const before = useRef<{ run: number; n: number } | null>(null);
  const [life, setLife] = useState(0);
  const [failed, setFailed] = useState(false);
  const { dark } = useInk();
  useEffect(() => {
    if (!host.current) return;
    const made = createSurfaceView(host.current, { onHover: () => {}, onPick: () => {}, onRestored: () => setLife((n) => n + 1) }, window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    view.current = made;
    before.current = null;
    if (!made) queueMicrotask(() => setFailed(true));
    made?.setLook({ style: "solid", mesh: true, contours: true, bands: 14, floor: true, axes: true, relief: 1, spin: false });
    made?.zoom(0.88);
    return () => {
      made?.destroy();
      view.current = null;
    };
  }, [life]);
  useEffect(() => view.current?.setStops(stopsFor("studio", "height", dark), dark), [dark, life]);
  useEffect(() => {
    if (!view.current || !land) return;
    const { n, x, y, z, path } = land;
    const f = (a: number, b: number) => {
      const u = Math.min(Math.max(((a - x[0]) / (x[1] - x[0])) * n, 0), n);
      const v = Math.min(Math.max(((b - y[0]) / (y[1] - y[0])) * n, 0), n);
      const [i, j] = [Math.min(Math.floor(u), n - 1), Math.min(Math.floor(v), n - 1)];
      const at = (p: number, q: number) => z[q * (n + 1) + p];
      const [s, t] = [u - i, v - j];
      return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
    };
    const grid = sampleGrid(f, { x, y }, n);
    // A dead flat landscape still needs some height to be drawn
    if (!(grid.high - grid.low > 1e-9)) [grid.low, grid.high] = [grid.low - 0.5, grid.low + 0.5];
    const same = before.current?.run === run && before.current.n === n;
    before.current = { run, n };
    view.current.setSurface(grid, tint(grid, "height", "studio"), f, same);
    view.current.setMarks({
      points: [], probe: null, tangent: false, slices: false, level: null,
      paths: path.length > 2 ? [{ id: `run-${run}`, seconds: 1.6, color: css(paintFor(dark).sides[1]), points: path.map(([a, b]) => [a, b, f(a, b)]) }] : [],
    });
  }, [land, run, dark, life]);
  return (
    <ChartCard
      title="Loss landscape"
      className={className}
      height={height}
      note={!land ? "Working it out" : land.path.length > 2 ? `Optimiser path in the two main directions of this run (PCA, ${Math.round(land.held * 100)}% of its movement)` : "Loss over the weights around this network. Train it to see the path"}
    >
      <div ref={host} className="relative h-full w-full cursor-grab touch-pan-y select-none overflow-hidden active:cursor-grabbing" role="img" aria-label="The loss for weights around the ones the network has now, as a surface. Drag to turn it">
        {failed && <p className="absolute inset-0 flex items-center justify-center text-center text-[13px] text-zinc-500">Your browser can&apos;t draw in 3D here.</p>}
      </div>
    </ChartCard>
  );
});
