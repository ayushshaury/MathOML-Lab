"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useSize } from "@/components/surface/charts";
import { num } from "@/components/surface/parts";
import { embed, type Net, type Roc, type Sample, type Task } from "@/lib/math/neural";
import { ticks } from "@/lib/math/surface";
import { useInk } from "@/lib/theme";
import { Tip } from "./answer";
import { classColor, css, heat, paintFor, shape, shapeOf, sharpen } from "./paint";

/* ------------------------------------------------------------------ */
/* ROC                                                                 */
/* ------------------------------------------------------------------ */

/** One curve for each class: how many it finds against how many false alarms, over every threshold */
export const RocChart = memo(function RocChart({ curves, names, task }: { curves: { c: number; roc: Roc }[]; names: string[]; task: Task }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const { dark, line } = useInk();
  const p = paintFor(dark);
  const many = curves.length > 3;
  const [L, R, T, B] = [40, 10, 8, 38];
  const X = (v: number) => L + v * (w - L - R);
  const Y = (v: number) => T + (1 - v) * (h - T - B);
  const color = (c: number) => (many ? css(p.strong, 0.3) : css(classColor(p, task, c)));
  const found = ({ points }: Roc, x: number) => points.reduce((best, [a, b]) => (a <= x + 1e-9 ? Math.max(best, b) : best), 0);
  const mean = curves.reduce((s, { roc }) => s + roc.auc, 0) / curves.length;
  return (
    <div
      ref={ref}
      className="relative h-full w-full"
      onPointerMove={(e) => {
        const x = (e.clientX - e.currentTarget.getBoundingClientRect().left - L) / (w - L - R);
        setAt(x >= 0 && x <= 1 ? x : null);
      }}
      onPointerLeave={() => setAt(null)}
    >
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={`ROC curve. Area under it ${mean.toFixed(3)}`} className="absolute inset-0 block">
          <g className="fill-zinc-500 text-[10.5px] font-medium">
            {[0, 0.25, 0.5, 0.75, 1].map((t) => (
              <g key={t}>
                <line x1={L} x2={w - R} y1={Y(t)} y2={Y(t)} stroke={line(t ? 0.06 : 0.16)} />
                <text x={L - 7} y={Y(t)} textAnchor="end" dominantBaseline="central">{t}</text>
                <text x={X(t)} y={h - 22} textAnchor={t === 1 ? "end" : "middle"}>{t}</text>
              </g>
            ))}
            <text x={(L + w - R) / 2} y={h - 5} textAnchor="middle">False positive rate</text>
          </g>
          <line x1={X(0)} y1={Y(0)} x2={X(1)} y2={Y(1)} stroke={line(0.28)} strokeDasharray="4 4" />
          {curves.length === 1 && <path d={`M${curves[0].roc.points.map(([a, b]) => `${X(a)},${Y(b)}`).join("L")}L${X(1)},${Y(0)}L${X(0)},${Y(0)}Z`} fill={css(p.sides[0], 0.09)} />}
          {curves.map(({ c, roc }) => <path key={c} d={`M${roc.points.map(([a, b]) => `${X(a).toFixed(1)},${Y(b).toFixed(1)}`).join("L")}`} fill="none" stroke={color(c)} strokeWidth={many ? 1.4 : 2} strokeLinejoin="round" />)}
          {at !== null && <line x1={X(at)} x2={X(at)} y1={T} y2={h - B} stroke={line(0.22)} />}
          {at !== null && !many && curves.map(({ c, roc }) => <circle key={c} cx={X(at)} cy={Y(found(roc, at))} r="4" fill={color(c)} stroke={css(p.paper)} strokeWidth="2" />)}
        </svg>
      )}
      <div className="pointer-events-none absolute right-5 text-right" style={{ bottom: B + 12 }}>
        <p className="text-[11px] text-zinc-500">{curves.length > 1 ? "Mean AUC" : "AUC"}</p>
        <p className="text-xl font-bold leading-tight tabular-nums text-zinc-900">{mean.toFixed(3)}</p>
        {curves.length > 1 && !many && curves.map(({ c, roc }) => <p key={c} className="mt-0.5 flex items-center justify-end gap-1.5 text-[11px] tabular-nums text-zinc-600"><span aria-hidden className="h-[2.5px] w-3 rounded-full" style={{ background: color(c) }} />{names[c]} {roc.auc.toFixed(3)}</p>)}
      </div>
      {at !== null && (
        <Tip x={X(at)} y={Y(Math.max(...curves.map(({ roc }) => found(roc, at))))} w={w}>
          False positives {Math.round(at * 100)}%<br /><span className="font-normal text-zinc-600">True positives {many ? `${Math.round((curves.reduce((s, { roc }) => s + found(roc, at), 0) / curves.length) * 100)}% on average` : curves.map(({ c, roc }) => `${curves.length > 1 ? `${names[c]} ` : ""}${Math.round(found(roc, at) * 100)}%`).join(", ")}</span>
        </Tip>
      )}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* Latent space                                                        */
/* ------------------------------------------------------------------ */

interface LatentProps { net: Net; samples: Sample[]; said: number[]; names: string[]; task: Task; onPick: (i: number) => void }

/** The samples as the last hidden layer sees them, flattened to the two directions that vary most */
export const LatentChart = memo(function LatentChart({ net, samples, said, names, task, onPick }: LatentProps) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [over, setOver] = useState<number | null>(null);
  const { dark } = useInk();
  const { at } = useMemo(() => embed(net, samples), [net, samples]);
  const many = names.length > 3;
  const reach = useMemo(() => at.reduce((m, [x, y]) => [Math.max(m[0], Math.abs(x)), Math.max(m[1], Math.abs(y))], [1e-6, 1e-6]), [at]);
  const unit = Math.min((w / 2 - 14) / reach[0], (h / 2 - 24) / reach[1]);
  const place = ([x, y]: [number, number]): [number, number] => [w / 2 + x * unit, (h - 16) / 2 - y * unit];
  useEffect(() => {
    const c = canvas.current && sharpen(canvas.current, w, h);
    if (!c) return;
    const p = paintFor(dark);
    const font = getComputedStyle(canvas.current!).fontFamily;
    c.strokeStyle = css(p.strong, 0.1);
    c.beginPath();
    c.moveTo(0, (h - 16) / 2);
    c.lineTo(w, (h - 16) / 2);
    c.moveTo(w / 2, 0);
    c.lineTo(w / 2, h - 18);
    c.stroke();
    c.textAlign = "center";
    c.textBaseline = "middle";
    const top = task === "curve" ? samples.reduce((m, s) => Math.max(m, Math.abs(s.t)), 1e-9) : 1;
    samples.forEach((s, i) => {
      const [x, y] = place(at[i]);
      const wrong = task !== "curve" && said[i] !== s.t;
      if (many) {
        c.font = `600 11px ${font}`;
        c.fillStyle = wrong ? css(p.sides[1]) : css(p.strong, 0.72);
        c.fillText(names[s.t], x, y);
        return;
      }
      shape(c, x, y, task === "curve" ? 0 : shapeOf(task, s.t), 3.2);
      c.fillStyle = task === "curve" ? css(heat(p, dark, 0.15 + 0.85 * ((s.t / top + 1) / 2))) : css(classColor(p, task, s.t), 0.85);
      c.fill();
      c.lineWidth = 0.8;
      c.strokeStyle = css(p.paper);
      c.stroke();
      if (!wrong) return;
      c.beginPath();
      c.arc(x, y, 5.6, 0, 7);
      c.lineWidth = 1.1;
      c.strokeStyle = css(p.strong, 0.6);
      c.stroke();
    });
    c.font = `500 10.5px ${font}`;
    c.fillStyle = p.soft;
    c.fillText("Principal component 1", w / 2, h - 6);
  }, [at, samples, said, names, task, w, h, dark, many, unit]);
  const near = (e: React.PointerEvent | React.MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    let [best, far] = [-1, 14];
    at.forEach((q, i) => {
      const [x, y] = place(q);
      const d = Math.hypot(x - e.clientX + box.left, y - e.clientY + box.top);
      if (d < far) [best, far] = [i, d];
    });
    return best < 0 ? null : best;
  };
  const shown = over !== null && samples[over] ? over : null;
  return (
    <div ref={ref} className="relative h-full w-full cursor-pointer" role="img" aria-label="Each sample as the last hidden layer sees it, in two dimensions" onPointerMove={(e) => setOver(near(e))} onPointerLeave={() => setOver(null)} onClick={(e) => { const i = near(e); if (i !== null) onPick(i); }}>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      {shown !== null && <Tip x={place(at[shown])[0]} y={place(at[shown])[1]} w={w}>{task === "curve" ? `Target ${num(samples[shown].t, 3)}` : names[samples[shown].t]}<br /><span className="font-normal text-zinc-600">Predicted {task === "curve" ? num(said[shown], 3) : names[said[shown]]}</span></Tip>}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* Gradient flow                                                       */
/* ------------------------------------------------------------------ */

/** The powers of ten the gradients of this run lie between, at least two apart */
function decades(flows: number[][]): [number, number] {
  let [lo, hi] = [Infinity, -Infinity];
  for (const f of flows) for (const v of f) if (v > 0) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  if (!(hi > 0)) return [-2, 0];
  const top = Math.ceil(Math.log10(hi));
  return [Math.max(Math.min(Math.floor(Math.log10(lo)), top - 2), top - 8), top];
}

/** Size of the gradient in each layer, epoch by epoch, on a logarithmic scale */
export const GradientFlow = memo(function GradientFlow({ flows, names }: { flows: number[][]; names: string[] }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [at, setAt] = useState<{ e: number; l: number } | null>(null);
  const { dark } = useInk();
  const [L, R, B] = [62, 58, 24];
  const wide = Math.max(w - L - R, 1);
  const row = (h - B) / names.length;
  const now = flows[flows.length - 1];
  const [lo, hi] = decades(flows);
  useEffect(() => {
    const c = canvas.current && sharpen(canvas.current, w, h);
    if (!c) return;
    const ink = paintFor(dark);
    const columns = Math.max(Math.min(flows.length, Math.floor(wide / 2)), 1);
    names.forEach((_, l) => {
      c.save();
      c.beginPath();
      c.roundRect(L, l * row + 1, wide, row - 2, 5);
      c.clip();
      for (let k = 0; k < columns; k++) {
        const v = flows[Math.floor((k * flows.length) / columns)][l];
        c.fillStyle = css(heat(ink, dark, v > 0 ? 0.08 + 0.92 * Math.min(Math.max((Math.log10(v) - lo) / (hi - lo), 0), 1) : 0));
        const [a, b] = [Math.floor((k * wide) / columns), Math.ceil(((k + 1) * wide) / columns)];
        c.fillRect(L + a, l * row, b - a, row);
      }
      c.restore();
    });
  }, [flows, names, w, h, dark, wide, row, lo, hi]);
  return (
    <div
      ref={ref}
      className="relative h-full w-full"
      role="img"
      aria-label={`Gradient size by layer. Now ${names.map((n, l) => `${n} ${now[l].toExponential(1)}`).join(", ")}`}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        const [x, y] = [(e.clientX - box.left - L) / wide, (e.clientY - box.top) / row];
        setAt(x >= 0 && x < 1 && y >= 0 && y < names.length ? { e: Math.floor(x * flows.length), l: Math.floor(y) } : null);
      }}
      onPointerLeave={() => setAt(null)}
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      {w > 0 && (
        <svg width={w} height={h} aria-hidden className="absolute inset-0 block text-[11px] font-medium">
          {names.map((n, l) => (
            <g key={n}>
              <text x="0" y={(l + 0.5) * row} dominantBaseline="central" className="fill-zinc-600">{n}</text>
              <text x={w} y={(l + 0.5) * row} textAnchor="end" dominantBaseline="central" className="fill-zinc-900 font-mono text-[10.5px]">{now[l] ? now[l].toExponential(1).replace("-", "−") : "0"}</text>
            </g>
          ))}
          <g className="fill-zinc-500 text-[10.5px]">{ticks(0, flows.length, 5).filter((t) => t > 0).map((t) => <text key={t} x={L + ((t - 0.5) / flows.length) * wide} y={h - 6} textAnchor="middle">{num(t)}</text>)}</g>
        </svg>
      )}
      {at && flows[at.e] && <Tip x={L + ((at.e + 0.5) / flows.length) * wide} y={at.l * row} w={w}>{names[at.l]}, epoch {at.e + 1}<br /><span className="font-normal text-zinc-600">Gradient {flows[at.e][at.l].toExponential(2)}</span></Tip>}
    </div>
  );
});

export function HeatKey({ flows }: { flows: number[][] }) {
  const { dark } = useInk();
  const p = paintFor(dark);
  const [lo, hi] = decades(flows);
  return (
    <div className="flex shrink-0 items-center gap-2 text-[10.5px] text-zinc-500">
      <span>10<sup>{String(lo).replace("-", "−")}</sup></span>
      <span aria-hidden className="h-2 w-20 rounded-full" style={{ background: `linear-gradient(to right, ${[0.08, 0.25, 0.45, 0.6, 0.8, 1].map((t) => css(heat(p, dark, t))).join()})` }} />
      <span>{hi ? <>10<sup>{String(hi).replace("-", "−")}</sup></> : 1}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Weight distributions                                                */
/* ------------------------------------------------------------------ */

const POINTS = 90;

/** One smooth hill for each layer: where its weights are now, and where they began */
export const WeightRidges = memo(function WeightRidges({ net, first, names }: { net: Net; first: Float64Array; names: string[] }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [over, setOver] = useState<number | null>(null);
  const { dark, line } = useInk();
  const p = paintFor(dark);
  const { hills, reach } = useMemo(() => {
    const layers = net.layers.map((l, i) => {
      const from = net.layers.slice(0, i).reduce((sum, q) => sum + q.w.length + q.b.length, 0);
      return { now: l.w, then: first.slice(from, from + l.w.length) };
    });
    const far = layers.reduce((m, l) => [...l.now, ...l.then].reduce((a, v) => Math.max(a, Math.abs(v)), m), 0);
    const top = (far || 1) * 1.12;
    const hill = (values: Float64Array) => {
      const mean = values.reduce((a, v) => a + v, 0) / values.length;
      const sd = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length);
      const wide = Math.max(1.06 * sd * Math.pow(values.length, -0.2), top * 0.018);
      const curve = Array.from({ length: POINTS }, (_, i) => {
        const x = -top + (2 * top * i) / (POINTS - 1);
        let sum = 0;
        for (const v of values) sum += Math.exp(-0.5 * ((x - v) / wide) ** 2);
        return sum / (values.length * wide);
      });
      return { mean, sd, curve };
    };
    return { reach: top, hills: layers.map((l) => ({ now: hill(l.now), then: hill(l.then) })) };
  }, [net, first]);
  const L = 62;
  const row = (h - 24) / hills.length;
  const X = (v: number) => L + ((v + reach) / (2 * reach)) * (w - L - 8);
  return (
    <div ref={ref} className="relative h-full w-full" onPointerMove={(e) => { const l = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / row); setOver(l >= 0 && l < hills.length ? l : null); }} onPointerLeave={() => setOver(null)}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="How the weights of each layer are spread, now and at the start" className="absolute inset-0 block text-[11px] font-medium">
          <line x1={X(0)} x2={X(0)} y1="0" y2={h - 24} stroke={line(0.16)} />
          {hills.map(({ now, then }, l) => {
            const base = (l + 1) * row - 4;
            // Equal areas; the taller of the two fills the row, unless the start was one sharp spike
            const tall = (row - 10) / Math.max(...now.curve, Math.min(Math.max(...then.curve), Math.max(...now.curve) * 4));
            const path = (c: number[]) => c.map((v, i) => `${X(-reach + (2 * reach * i) / (POINTS - 1)).toFixed(1)},${(base - Math.min(v * tall, row - 8)).toFixed(1)}`).join("L");
            return (
              <g key={l} opacity={over === null || over === l ? 1 : 0.45}>
                <line x1={L} x2={w - 8} y1={base} y2={base} stroke={line(0.1)} />
                <path d={`M${X(-reach)},${base}L${path(now.curve)}L${X(reach)},${base}Z`} fill={css(p.sides[0], 0.16)} />
                <path d={`M${path(then.curve)}`} fill="none" stroke={css(p.strong, 0.35)} strokeWidth="1.3" strokeDasharray="3 3" />
                <path d={`M${path(now.curve)}`} fill="none" stroke={css(p.sides[0])} strokeWidth="1.8" strokeLinejoin="round" />
                <text x="0" y={base - row / 2 + 4} dominantBaseline="central" className="fill-zinc-600">{names[l]}</text>
              </g>
            );
          })}
          <g className="fill-zinc-500 text-[10.5px]">{ticks(-reach, reach, 5).map((t) => <text key={t} x={X(t)} y={h - 6} textAnchor="middle">{num(t)}</text>)}</g>
        </svg>
      )}
      {over !== null && hills[over] && <Tip x={L + (w - L) / 2} y={over * row + 8} w={w}>{names[over]}<br /><span className="font-normal text-zinc-600">Mean {num(hills[over].now.mean, 2)}, standard deviation {num(hills[over].now.sd, 2)}</span></Tip>}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* Residuals                                                           */
/* ------------------------------------------------------------------ */

/** For a regression: how far off each test prediction is */
export const Residuals = memo(function Residuals({ pairs }: { pairs: [truth: number, said: number][] }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [over, setOver] = useState<number | null>(null);
  const { dark, line } = useInk();
  const p = paintFor(dark);
  const BINS = 15; // an odd number, so that one bar stands on zero
  const off = pairs.map(([t, s]) => s - t).filter(Number.isFinite);
  const reach = off.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-3) * 1.02;
  const bins = new Array<number>(BINS).fill(0);
  for (const v of off) bins[Math.min(Math.floor(((v + reach) / (2 * reach)) * BINS), BINS - 1)]++;
  const wide = (w - 12) / BINS;
  const tall = (n: number) => (n / Math.max(...bins, 1)) * (h - 52);
  return (
    <div ref={ref} className="relative h-full w-full" onPointerLeave={() => setOver(null)}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="How many test predictions are off by how much" className="absolute inset-0 block text-[10.5px] font-medium">
          {bins.map((n, i) => {
            const t = Math.max(tall(n), n ? 3 : 0);
            const r = Math.min(t, 4);
            return (
              <g key={i} onPointerEnter={() => setOver(i)}>
                <rect x={6 + i * wide} y="0" width={wide} height={h - 38} fill="transparent" />
                {t > 0 && <path d={`M${7 + i * wide},${h - 38}v${r - t}q0,${-r} ${r},${-r}h${Math.max(wide - 2 - 2 * r, 0)}q${r},0 ${r},${r}v${t - r}z`} fill={css(p.sides[0], over === null || over === i ? 0.9 : 0.45)} />}
              </g>
            );
          })}
          <line x1="6" x2={w - 6} y1={h - 38} y2={h - 38} stroke={line(0.16)} />
          <g className="fill-zinc-500">
            {ticks(-reach, reach, 4).map((t) => <text key={t} x={6 + ((t + reach) / (2 * reach)) * (w - 12)} y={h - 22} textAnchor="middle">{num(t)}</text>)}
            <text x={w / 2} y={h - 5} textAnchor="middle">Predicted minus actual</text>
          </g>
        </svg>
      )}
      {over !== null && <Tip x={6 + (over + 0.5) * wide} y={h - 38 - tall(bins[over])} w={w}>{bins[over]} {bins[over] === 1 ? "sample" : "samples"}</Tip>}
    </div>
  );
});
