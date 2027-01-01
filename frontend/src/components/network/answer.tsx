"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Eraser, Shuffle } from "lucide-react";
import { useSize } from "@/components/surface/charts";
import { num } from "@/components/surface/parts";
import type { RGB } from "@/components/surface/palettes";
import { PIXELS, type Stroke } from "@/lib/math/digits";
import { CURVES, DATA, REACH, type DataId, type Sample } from "@/lib/math/neural";
import { contourLines, ticks, type Grid } from "@/lib/math/surface";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { classColor, className, css, inkPicture, mixRgb, paintFor, picture, shape, shapeOf, sharpen, sideColor } from "./paint";

/* ------------------------------------------------------------------ */
/* Classes: the map it has drawn                                       */
/* ------------------------------------------------------------------ */

const PAD = { l: 26, r: 8, t: 8, b: 22 };

interface MapProps {
  data: DataId;
  /** the output of the network over the map, n × n, one list for each output */
  out: Float32Array[];
  n: number;
  train: Sample[];
  test: Sample[];
  picked: Sample | null;
  /** one neuron's own map, shown in place of the answer */
  unit?: Float32Array | null;
  onPoint: (x: number, y: number) => void;
}

export const AnswerMap = memo(function AnswerMap({ data, out, n, train, test, picked, unit, onPoint }: MapProps) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [at, setAt] = useState<[number, number] | null>(null);
  const { dark } = useInk();
  const { task, classes } = DATA[data];
  const side = Math.max(Math.min(w - PAD.l - PAD.r, h - PAD.t - PAD.b), 10);
  const left = PAD.l + (w - PAD.l - PAD.r - side) / 2;
  const top = PAD.t + (h - PAD.t - PAD.b - side) / 2;
  const X = (x: number) => left + ((x + REACH) / (2 * REACH)) * side;
  const Y = (y: number) => top + ((REACH - y) / (2 * REACH)) * side;

  useEffect(() => {
    const c = canvas.current && sharpen(canvas.current, w, h);
    if (!c) return;
    const p = paintFor(dark);
    const colors = Array.from({ length: classes }, (_, k) => classColor(p, task, k));
    const shares = (k: number) => (task === "binary" ? [1 - out[0][k], out[0][k]] : out.map((o) => o[k]));
    const most = unit?.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9) ?? 1;
    const image = picture(n, n, (k) => {
      if (unit) return sideColor(p, unit[k] / most);
      const all = shares(k);
      const mixed: RGB = [0, 0, 0];
      all.forEach((v, j) => colors[j].forEach((q, i) => (mixed[i] += q * v)));
      // The surer it is, the stronger the colour
      const sure = (Math.max(...all) - 1 / classes) / (1 - 1 / classes);
      return mixRgb(p.none, mixed, 0.04 + sure * (dark ? 0.3 : 0.27));
    });
    c.save();
    c.beginPath();
    c.roundRect(left, top, side, side, 12);
    c.clip();
    c.imageSmoothingQuality = "high";
    c.drawImage(image, left, top, side, side);
    const level = (z: Float64Array, v: number, alpha: number, wide: number) => {
      const lines = contourLines({ n: n - 1, domain: { x: [-REACH, REACH], y: [-REACH, REACH] }, z } as Grid, v);
      c.strokeStyle = css(p.strong, alpha);
      c.lineWidth = wide;
      c.beginPath();
      for (let i = 0; i < lines.length; i += 4) {
        c.moveTo(X(lines[i]), Y(lines[i + 1]));
        c.lineTo(X(lines[i + 2]), Y(lines[i + 3]));
      }
      c.stroke();
    };
    if (unit) for (const v of [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75]) level(Float64Array.from(unit), v * most, v ? 0.16 : 0.7, v ? 0.9 : 1.5);
    else if (task === "binary") for (const v of [0.05, 0.25, 0.75, 0.95]) level(Float64Array.from(out[0]), v, 0.2, 0.9);
    if (!unit) for (let j = task === "binary" ? 1 : 0; j < classes; j++) {
      const z = Float64Array.from({ length: n * n }, (_, k) => {
        const all = shares(k);
        return all[j] - Math.max(...all.filter((_, i) => i !== j));
      });
      level(z, 0, 0.8, 1.6);
    }
    const r = side < 260 ? 2.6 : 3.2;
    for (const [set, hollow] of [[train, false], [test, true]] as const) {
      for (const s of set) {
        shape(c, X(s.x), Y(s.y), shapeOf(task, s.t), r);
        c.fillStyle = css(hollow ? p.paper : colors[s.t]);
        c.strokeStyle = css(hollow ? colors[s.t] : p.paper);
        c.lineWidth = hollow ? 1.5 : 0.8;
        c.fill();
        c.stroke();
      }
    }
    if (picked) {
      c.beginPath();
      c.arc(X(picked.x), Y(picked.y), r + 6, 0, 7);
      c.strokeStyle = css(p.strong);
      c.lineWidth = 2;
      c.stroke();
    }
    c.restore();
    c.fillStyle = p.soft;
    c.font = `500 10.5px ${getComputedStyle(canvas.current!).fontFamily}`;
    c.textAlign = "center";
    c.textBaseline = "top";
    for (const v of ticks(-REACH, REACH, 6)) c.fillText(num(v), X(v), top + side + 6);
    c.textAlign = "right";
    c.textBaseline = "middle";
    for (const v of ticks(-REACH, REACH, 6)) c.fillText(num(v), left - 6, Y(v));
  }, [out, n, train, test, picked, unit, w, h, dark, data]);

  const where = (e: { clientX: number; clientY: number; currentTarget: Element }): [number, number] | null => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = -REACH + ((e.clientX - box.left - left) / side) * 2 * REACH;
    const y = REACH - ((e.clientY - box.top - top) / side) * 2 * REACH;
    return Math.abs(x) > REACH || Math.abs(y) > REACH ? null : [x, y];
  };
  const reading = useMemo(() => {
    if (!at) return null;
    const cell = (v: number) => Math.round(((v + REACH) / (2 * REACH)) * (n - 1));
    const k = cell(at[1]) * n + cell(at[0]);
    if (unit) return `Activation ${num(unit[k], 3)}`;
    const all = task === "binary" ? [1 - out[0][k], out[0][k]] : out.map((o) => o[k]);
    const best = all.indexOf(Math.max(...all));
    return `${className(data, best)}, probability ${all[best].toFixed(2)}`;
  }, [at, out, n, task, data, unit]);
  return (
    <div
      ref={ref}
      role="img"
      aria-label="Map of what the network answers at every place, with the points it learned from"
      className={cn("relative h-full w-full", data === "own" ? "cursor-crosshair" : "cursor-pointer")}
      onPointerMove={(e) => e.pointerType !== "touch" && setAt(where(e))}
      onPointerLeave={() => setAt(null)}
      onClick={(e) => {
        const p = where(e);
        if (p) onPoint(...p);
      }}
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      {at && reading && <Tip x={X(at[0])} y={Y(at[1])} w={w}>{reading}</Tip>}
    </div>
  );
});

export function Tip({ x, y, w, tall, children }: { x: number; y: number; w: number; tall?: boolean; children: React.ReactNode }) {
  const above = y > (tall ? 190 : 44);
  return (
    <div
      className="glass-pill pointer-events-none absolute z-10 w-max max-w-[220px] rounded-xl !bg-white/95 px-2.5 py-1.5 text-[11.5px] font-medium leading-snug text-zinc-900 dark:!bg-[#1d1d21]/95"
      style={{ left: Math.min(Math.max(x, 84), Math.max(w - 84, 84)), top: y, translate: `-50% ${above ? "calc(-100% - 12px)" : tall ? "42px" : "16px"}` }}
    >
      {children}
    </div>
  );
}

/** What a neuron wants to see in a digit: ink on blue speaks for it, ink on rose against it */
export function LooksFor({ weights }: { weights: Float64Array }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { dark } = useInk();
  useEffect(() => {
    if (!ref.current) return;
    const top = weights.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9);
    picture(PIXELS, PIXELS, (k) => sideColor(paintFor(dark), weights[k] / top), true, ref.current);
  }, [weights, dark]);
  return <canvas ref={ref} aria-hidden className="mt-1.5 h-24 w-24 rounded-lg [image-rendering:pixelated]" />;
}

/* ------------------------------------------------------------------ */
/* A curve: the line it has bent                                       */
/* ------------------------------------------------------------------ */

export const AnswerCurve = memo(function AnswerCurve({ data, out, n, train, test, picked, onPoint }: MapProps) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const { dark, line } = useInk();
  const p = paintFor(dark);
  const blue = css(p.sides[0]);
  const [lo, hi] = useMemo(() => {
    const all = [...train, ...test].map((s) => s.t);
    const [a, b] = [Math.min(...all, -1), Math.max(...all, 1)];
    return [a - (b - a) * 0.1, b + (b - a) * 0.1];
  }, [train, test]);
  const [L, R, T, B] = [34, 10, 10, 24];
  const X = (x: number) => L + ((x + REACH) / (2 * REACH)) * (w - L - R);
  const Y = (y: number) => T + ((hi - y) / (hi - lo)) * (h - T - B);
  const truth = CURVES[data]!;
  const f = out[0];
  const spot = (i: number) => -REACH + (2 * REACH * i) / (n - 1);
  const trace = (of: (x: number) => number, count: number) => "M" + Array.from({ length: count }, (_, i) => -REACH + (2 * REACH * i) / (count - 1)).map((x) => `${X(x).toFixed(1)},${Y(of(x)).toFixed(1)}`).join("L");
  const read = (x: number) => {
    const k = ((x + REACH) / (2 * REACH)) * (n - 1);
    const i = Math.min(Math.max(Math.floor(k), 0), n - 2);
    return f[i] + (f[i + 1] - f[i]) * (k - i);
  };
  const where = (e: { clientX: number; currentTarget: Element }) => {
    const x = -REACH + ((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / (w - L - R)) * 2 * REACH;
    return Math.abs(x) > REACH ? null : x;
  };
  return (
    <div
      ref={ref}
      className="relative h-full w-full cursor-pointer"
      onPointerMove={(e) => e.pointerType !== "touch" && setAt(where(e))}
      onPointerLeave={() => setAt(null)}
      onClick={(e) => {
        const x = where(e);
        if (x === null) return;
        const box = e.currentTarget.getBoundingClientRect();
        onPoint(x, hi - ((e.clientY - box.top - T) / (h - T - B)) * (hi - lo));
      }}
    >
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="The points and the curve the network has fitted to them" className="absolute inset-0 block">
          <clipPath id="fit-box"><rect x={L} y={T} width={Math.max(0, w - L - R)} height={Math.max(0, h - T - B)} /></clipPath>
          <g className="fill-zinc-500 text-[10.5px] font-medium">
            {ticks(lo, hi, 5).map((t) => (
              <g key={t}>
                <line x1={L} x2={w - R} y1={Y(t)} y2={Y(t)} stroke={line(t === 0 ? 0.16 : 0.06)} />
                <text x={L - 7} y={Y(t)} textAnchor="end" dominantBaseline="central">{num(t)}</text>
              </g>
            ))}
            {ticks(-REACH, REACH, 6).map((t) => <text key={t} x={X(t)} y={h - 7} textAnchor="middle">{num(t)}</text>)}
          </g>
          <g clipPath="url(#fit-box)">
            <path d={trace(truth, 300)} fill="none" stroke={line(0.28)} strokeWidth="1.5" />
            {train.map((s, i) => <circle key={`a${i}`} cx={X(s.x)} cy={Y(s.t)} r="3.4" fill={css(p.strong, 0.62)} stroke={css(p.paper)} strokeWidth="1" />)}
            {test.map((s, i) => <circle key={`b${i}`} cx={X(s.x)} cy={Y(s.t)} r="3.2" fill={css(p.paper)} stroke={css(p.strong, 0.62)} strokeWidth="1.5" />)}
            <path d={"M" + Array.from(f, (v, i) => `${X(spot(i)).toFixed(1)},${Y(v).toFixed(1)}`).join("L")} fill="none" stroke={blue} strokeWidth="2.5" strokeLinejoin="round" />
            {picked && <circle cx={X(picked.x)} cy={Y(picked.t)} r="9" fill="none" stroke={css(p.strong)} strokeWidth="2" />}
            {at !== null && (
              <>
                <line x1={X(at)} x2={X(at)} y1={T} y2={h - B} stroke={line(0.22)} />
                <circle cx={X(at)} cy={Y(read(at))} r="5" fill={blue} stroke={css(p.paper)} strokeWidth="2" />
              </>
            )}
          </g>
        </svg>
      )}
      {at !== null && <Tip x={X(at)} y={Math.max(Y(read(at)), 0)} w={w}>x {num(at, 3)}, predicted {num(read(at), 3)}</Tip>}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* Digits: write one yourself                                          */
/* ------------------------------------------------------------------ */

const PAPER = 280;

interface PadProps {
  /** the picture going into the network now */
  ink: Float64Array;
  shares: Float64Array;
  trained: boolean;
  drawn: boolean;
  truth: number | null;
  onDraw: (strokes: Stroke[]) => void;
  onNext: () => void;
}

export const DigitPad = memo(function DigitPad({ ink, shares, trained, drawn, truth, onDraw, onNext }: PadProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const seen = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const pen = useRef(false);
  const { dark } = useInk();
  const p = paintFor(dark);
  const blank = !drawn;

  const redraw = () => {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, PAPER, PAPER);
    c.strokeStyle = c.fillStyle = css(p.strong);
    c.lineWidth = 17;
    c.lineCap = c.lineJoin = "round";
    for (const s of strokes.current) {
      c.beginPath();
      if (s.length === 1) {
        c.arc(...s[0], 8.5, 0, 7);
        c.fill();
      } else {
        s.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.stroke();
      }
    }
  };
  useEffect(redraw, [dark]);
  useEffect(() => {
    if (seen.current) inkPicture(p, ink, seen.current);
  }, [ink, dark]);
  useEffect(() => {
    if (drawn) return;
    strokes.current = [];
    redraw();
  }, [drawn]);

  const spot = (e: React.PointerEvent): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * PAPER, ((e.clientY - box.top) / box.height) * PAPER];
  };
  const wipe = () => {
    strokes.current = [];
    redraw();
    onDraw([]);
  };
  const best = shares.indexOf(Math.max(...shares));
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="relative min-h-0 w-full flex-1 [container-type:size]">
        <canvas
          ref={canvas}
          width={PAPER}
          height={PAPER}
          aria-label="Write a digit here"
          className="absolute inset-0 m-auto aspect-square w-[min(100cqw,100cqh)] cursor-crosshair touch-none rounded-2xl border border-white/80 bg-zinc-200/40 shadow-inner dark:border-white/10"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pen.current = true;
            strokes.current.push([spot(e)]);
            redraw();
            onDraw(strokes.current.map((s) => s.slice()));
          }}
          onPointerMove={(e) => {
            if (!pen.current) return;
            strokes.current[strokes.current.length - 1].push(spot(e));
            redraw();
            onDraw(strokes.current.map((s) => s.slice()));
          }}
          onPointerUp={() => (pen.current = false)}
          onPointerCancel={() => (pen.current = false)}
        />
        {blank && <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-center text-[13px] font-medium text-zinc-500">Write a digit here,<br />0 to 9</p>}
      </div>
      <div className="flex items-center gap-3">
        <canvas ref={seen} width={12} height={12} aria-label="The same digit as 12 by 12 pixels" title="What the network sees" className="h-12 w-12 shrink-0 rounded-[10px] ring-1 ring-black/10 [image-rendering:pixelated] dark:ring-white/15" />
        <p className="min-w-0 flex-1 text-[12px] leading-snug text-zinc-600">
          {trained ? <>Prediction <strong className="text-[15px] text-zinc-900">{best}</strong>, {Math.round(shares[best] * 100)}% confidence</> : "Not trained yet. Press play first."}
          <span className="block text-[11px] text-zinc-500">{drawn ? "Your handwriting" : truth !== null ? `Test sample, labelled ${truth}` : ""}</span>
        </p>
        <button type="button" onClick={wipe} disabled={blank} aria-label="Wipe the paper" title="Wipe the paper" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-zinc-700 disabled:cursor-default disabled:opacity-40"><Eraser className="h-4 w-4" /></button>
        <button type="button" onClick={onNext} aria-label="Show another test digit" title="Show another test digit" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-zinc-700"><Shuffle className="h-4 w-4" /></button>
      </div>
      <div className="grid h-[92px] shrink-0 grid-cols-10 gap-1" role="img" aria-label={`How sure it is of each digit. Highest: ${best}, ${Math.round(shares[best] * 100)}%`}>
        {Array.from(shares, (v, d) => (
          <div key={d} className="flex min-w-0 flex-col items-center justify-end gap-1" title={`${d}: ${(v * 100).toFixed(1)}%`}>
            <div className="flex w-full flex-1 items-end justify-center border-b border-black/10 dark:border-white/15">
              <div className={cn("w-full max-w-[18px] rounded-t-[4px] transition-[height] duration-150", d === best ? "bg-brand" : "bg-zinc-300")} style={{ height: `${Math.max(v * 100, 1.5)}%` }} />
            </div>
            <span className={cn("text-[11.5px] tabular-nums", d === best ? "font-bold text-zinc-900" : "text-zinc-500")}>{d}</span>
          </div>
        ))}
      </div>
    </div>
  );
});
