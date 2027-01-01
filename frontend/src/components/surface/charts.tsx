"use client";

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { contourLines, niceStep, sampleGrid, ticks, type Domain, type Feature, type Fn, type Grid } from "@/lib/math/surface";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { num } from "./parts";
import { colorAt, stopsFor, tint as tintOf, type PaletteId, type RGB, type Tint } from "./palettes";
import { arrow, symbol, type Path } from "./scene";

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, size] as const;
}

/* ------------------------------------------------------------------ */
/* Seen from above                                                     */
/* ------------------------------------------------------------------ */

interface MapProps {
  grid: Grid;
  tint: Tint;
  stops: RGB[];
  f: Fn;
  bands: number;
  arrows: boolean;
  features: Feature[];
  paths: Path[];
  at: [number, number] | null;
  level: number | null;
  onHover: (at: [number, number] | null) => void;
  onPick: (at: [number, number]) => void;
}

const PAD = { l: 34, r: 8, t: 8, b: 22 };

export const ContourMap = memo(function ContourMap({ grid, tint, stops, f, bands, arrows, features, paths, at, level, onHover, onPick }: MapProps) {
  const [ref, size] = useSize<HTMLDivElement>();
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const { dark, strong } = useInk();
  const { domain } = grid;
  const spanX = domain.x[1] - domain.x[0];
  const spanY = domain.y[1] - domain.y[0];
  // One unit is as long across as it is up, so circles stay circles
  const scale = Math.max(0.0001, Math.min((size.w - PAD.l - PAD.r) / spanX, (size.h - PAD.t - PAD.b) / spanY));
  const [w, h] = [spanX * scale, spanY * scale];
  const left = PAD.l + (size.w - PAD.l - PAD.r - w) / 2;
  const top = PAD.t + (size.h - PAD.t - PAD.b - h) / 2;

  const ready = (canvas: HTMLCanvasElement | null) => {
    const c = canvas?.getContext("2d");
    if (!canvas || !c || !size.w) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.font = `500 10.5px ${getComputedStyle(canvas).fontFamily}`;
    return c;
  };

  useEffect(() => {
    const c = ready(under.current);
    if (!c) return;
    const S = grid.n + 1;
    const step = niceStep(grid.high - grid.low, bands);
    const picture = document.createElement("canvas");
    picture.width = picture.height = S;
    const p = picture.getContext("2d")!;
    const image = p.createImageData(S, S);
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const k = j * S + i;
        const z = grid.z[k];
        if (!(z >= grid.low - 1e-9 && z <= grid.high + 1e-9) || !(tint.t[k] === tint.t[k])) continue;
        image.data.set([...colorAt(stops, tint.t[k]), 255], ((S - 1 - j) * S + i) * 4);
      }
    }
    p.putImageData(image, 0, 0);
    c.save();
    c.beginPath();
    c.roundRect(left, top, w, h, 10);
    c.clip();
    c.fillStyle = dark ? "#141417" : "#f1f1f4";
    c.fillRect(left, top, w, h);
    c.imageSmoothingQuality = "high";
    c.drawImage(picture, left, top, w, h);
    const X = (x: number) => left + (x - domain.x[0]) * scale;
    const Y = (y: number) => top + (domain.y[1] - y) * scale;
    for (let v = Math.ceil(grid.low / step) * step; v <= grid.high; v += step) {
      const lines = contourLines(grid, v, grid.n > 150 ? 2 : 1);
      const [r, g, b] = colorAt(stops, tint.ofHeight(v));
      const light = r * 0.3 + g * 0.59 + b * 0.11 > 140;
      c.strokeStyle = light ? "rgba(10,25,60,0.38)" : "rgba(255,255,255,0.42)";
      c.lineWidth = 1;
      c.beginPath();
      for (let i = 0; i < lines.length; i += 4) {
        c.moveTo(X(lines[i]), Y(lines[i + 1]));
        c.lineTo(X(lines[i + 2]), Y(lines[i + 3]));
      }
      c.stroke();
    }
    if (arrows) {
      const N = 13;
      const e = Math.max(spanX, spanY) * 1e-5;
      const all = Array.from({ length: N * N }, (_, k) => {
        const x = domain.x[0] + (((k % N) + 0.5) / N) * spanX;
        const y = domain.y[0] + ((Math.floor(k / N) + 0.5) / N) * spanY;
        return [x, y, (f(x + e, y) - f(x - e, y)) / (2 * e), (f(x, y + e) - f(x, y - e)) / (2 * e)];
      }).filter((q) => Number.isFinite(q[2]) && Number.isFinite(q[3]));
      const lengths = all.map((q) => Math.hypot(q[2], q[3])).sort((a, b) => a - b);
      const long = lengths[Math.floor(lengths.length * 0.9)] || 1;
      const cell = Math.min(w, h) / N;
      for (const [x, y, gx, gy] of all) {
        const g = Math.hypot(gx, gy);
        const l = cell * 0.42 * Math.min(1, Math.sqrt(g / long));
        if (!(l > 1)) continue;
        const [dx, dy] = [(gx / g) * l, (-gy / g) * l];
        const a = Math.atan2(dy, dx);
        for (const [style, width] of [[dark ? "rgba(0,0,0,.6)" : "rgba(255,255,255,.75)", 3.2], [strong, 1.3]] as const) {
          c.strokeStyle = style;
          c.lineWidth = width;
          c.lineCap = "round";
          c.beginPath();
          c.moveTo(X(x) - dx, Y(y) - dy);
          c.lineTo(X(x) + dx, Y(y) + dy);
          c.lineTo(X(x) + dx - Math.cos(a - 0.6) * 4, Y(y) + dy - Math.sin(a - 0.6) * 4);
          c.moveTo(X(x) + dx, Y(y) + dy);
          c.lineTo(X(x) + dx - Math.cos(a + 0.6) * 4, Y(y) + dy - Math.sin(a + 0.6) * 4);
          c.stroke();
        }
      }
    }
    c.restore();
    c.fillStyle = dark ? "#a1a1aa" : "#63636b";
    c.textAlign = "center";
    c.textBaseline = "top";
    for (const x of ticks(...domain.x, w < 220 ? 4 : 6)) c.fillText(num(x), X(x), top + h + 6);
    c.textAlign = "right";
    c.textBaseline = "middle";
    for (const y of ticks(...domain.y, h < 220 ? 4 : 6)) c.fillText(num(y), left - 6, Y(y));
  }, [grid, tint, stops, bands, arrows, size, dark]);

  useEffect(() => {
    const c = ready(over.current);
    if (!c) return;
    const X = (x: number) => left + (x - domain.x[0]) * scale;
    const Y = (y: number) => top + (domain.y[1] - y) * scale;
    c.save();
    c.beginPath();
    c.roundRect(left, top, w, h, 10);
    c.clip();
    if (level !== null) {
      const lines = contourLines(grid, level, grid.n > 150 ? 2 : 1);
      c.strokeStyle = dark ? "#ff7a99" : "#d1174a";
      c.lineWidth = 2;
      c.beginPath();
      for (let i = 0; i < lines.length; i += 4) {
        c.moveTo(X(lines[i]), Y(lines[i + 1]));
        c.lineTo(X(lines[i + 2]), Y(lines[i + 3]));
      }
      c.stroke();
    }
    if (at) {
      for (const [color, a, b] of [[dark ? "#2997ff" : "#0071e3", [left, Y(at[1])], [left + w, Y(at[1])]], [dark ? "#d98a1f" : "#c2620a", [X(at[0]), top], [X(at[0]), top + h]]] as const) {
        for (const [style, width] of [[dark ? "rgba(0,0,0,.55)" : "rgba(255,255,255,.8)", 3.6], [color, 1.6]] as const) {
          c.strokeStyle = style;
          c.lineWidth = width;
          c.beginPath();
          c.moveTo(a[0], a[1]);
          c.lineTo(b[0], b[1]);
          c.stroke();
        }
      }
    }
    for (const p of paths) {
      c.lineJoin = c.lineCap = "round";
      for (const [style, width] of [[dark ? "rgba(0,0,0,.6)" : "rgba(255,255,255,.85)", 4.4], [p.color, 2]] as const) {
        c.strokeStyle = style;
        c.lineWidth = width;
        c.beginPath();
        p.points.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))));
        c.stroke();
      }
    }
    for (const p of features) symbol(c, X(p.x), Y(p.y), p.kind, features.length > 60 ? 3 : 4.6, dark);
    if (at) {
      c.beginPath();
      c.arc(X(at[0]), Y(at[1]), 4.6, 0, 7);
      c.fillStyle = strong;
      c.strokeStyle = dark ? "#000" : "#fff";
      c.lineWidth = 2;
      c.fill();
      c.stroke();
    }
    c.restore();
    if (arrows && at) {
      const e = Math.max(spanX, spanY) * 1e-5;
      const gx = f(at[0] + e, at[1]) - f(at[0] - e, at[1]);
      const gy = f(at[0], at[1] + e) - f(at[0], at[1] - e);
      const g = Math.hypot(gx, gy);
      if (g > e * 1e-6) arrow(c, X(at[0]), Y(at[1]), X(at[0]) + (gx / g) * 30, Y(at[1]) - (gy / g) * 30, strong, dark ? "#000" : "#fff");
    }
  }, [grid, at, paths, features, level, size, dark, arrows]);

  const where = (e: { clientX: number; clientY: number; currentTarget: Element }): [number, number] | null => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = domain.x[0] + (e.clientX - box.left - left) / scale;
    const y = domain.y[1] - (e.clientY - box.top - top) / scale;
    return x < domain.x[0] || x > domain.x[1] || y < domain.y[0] || y > domain.y[1] ? null : [x, y];
  };
  return (
    <div
      ref={ref}
      role="img"
      aria-label="The surface seen from above, with lines of equal height"
      className="relative h-full w-full cursor-crosshair"
      onPointerMove={(e) => e.pointerType !== "touch" && onHover(where(e))}
      onPointerLeave={() => onHover(null)}
      onClick={(e) => {
        const p = where(e);
        if (p) onPick(p);
      }}
    >
      <canvas ref={under} className="absolute inset-0 h-full w-full" />
      <canvas ref={over} className="absolute inset-0 h-full w-full" />
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* A cut through the surface                                           */
/* ------------------------------------------------------------------ */

interface LineChartProps {
  f: (v: number) => number;
  range: [number, number];
  /** where on the line the point is */
  here: number;
  color: string;
  /** what the line shows, for screen readers */
  name: string;
  /** the heights to fit; worked out from the line itself when left out */
  low?: number;
  high?: number;
  tangent?: boolean;
  dash?: string;
  onHover: (v: number | null) => void;
  onPick: (v: number) => void;
}

export const LineChart = memo(function LineChart({ f, range, here, color, name, low, high, tangent = true, dash, onHover, onPick }: LineChartProps) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const { dark, line } = useInk();
  const id = useId();
  const [from, to] = range;
  const [least, most] = useMemo(() => {
    if (low !== undefined && high !== undefined) return [low, high];
    const v = Array.from({ length: 240 }, (_, i) => f(from + ((to - from) * (i + 0.5)) / 240)).filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return [-1, 1];
    // Leave out the last few points when they shoot off to a pole
    const [a, b] = [v[Math.floor(v.length * 0.05)], v[Math.floor(v.length * 0.95)]];
    const room = (b - a) * 1.5;
    const [lo, hi] = [Math.max(v[0], a - room), Math.min(v[v.length - 1], b + room)];
    return hi - lo > 1e-9 * (1 + Math.abs(hi)) ? [Math.min(lo, 0), Math.max(hi, 0)] : [Math.min(lo, 0) - 1, Math.max(lo, 0) + 1];
  }, [f, from, to, low, high]);
  const pad = (most - least) * 0.08;
  const [lo, hi] = [least - pad, most + pad];
  const L = 40, R = 10, T = 8, B = 22;
  const X = (v: number) => L + ((v - from) / (to - from)) * (w - L - R);
  const Y = (z: number) => T + ((hi - z) / (hi - lo)) * (h - T - B);

  const curve = useMemo(() => {
    if (!w) return { line: "", area: "" };
    const N = Math.min(400, Math.round(w));
    let path = "";
    let area = "";
    let run: string[] = [];
    let prev = NaN;
    const base = Y(Math.min(Math.max(0, lo), hi)).toFixed(1);
    const close = () => {
      if (run.length > 1) {
        path += `M${run.join("L")}`;
        area += `M${run[0].split(",")[0]},${base}L${run.join("L")}L${run[run.length - 1].split(",")[0]},${base}Z`;
      }
      run = [];
    };
    for (let i = 0; i <= N; i++) {
      const v = from + ((to - from) * i) / N;
      const z = f(v);
      const jump = Math.abs(z - prev) > (hi - lo) * 1.5; // across a pole
      if (!Number.isFinite(z) || jump) close();
      if (Number.isFinite(z)) run.push(`${X(v).toFixed(1)},${Y(Math.min(Math.max(z, lo - (hi - lo)), hi + (hi - lo))).toFixed(1)}`);
      prev = z;
    }
    close();
    return { line: path, area };
  }, [f, from, to, lo, hi, w, h]);

  const z = f(here);
  const e = (to - from) * 1e-5;
  const slope = (f(here + e) - f(here - e)) / (2 * e);
  // The tangent, drawn the same length on screen whatever its slope
  const kx = (w - L - R) / (to - from);
  const ky = (h - T - B) / (hi - lo);
  const reach = 46 / Math.hypot(kx, slope * ky);
  const where = (ev: { clientX: number; currentTarget: Element }) => {
    const v = from + ((ev.clientX - ev.currentTarget.getBoundingClientRect().left - L) / (w - L - R)) * (to - from);
    return v < from || v > to ? null : v;
  };
  return (
    <div
      ref={ref}
      className="relative h-full w-full cursor-crosshair"
      onPointerMove={(ev) => ev.pointerType !== "touch" && onHover(where(ev))}
      onPointerLeave={() => onHover(null)}
      onClick={(ev) => {
        const v = where(ev);
        if (v !== null) onPick(v);
      }}
    >
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={`${name}. At ${num(here)} it is ${num(z)}`} className="absolute inset-0 block">
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity={dark ? 0.26 : 0.16} />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
            <clipPath id={`${id}-box`}><rect x={L} y={T} width={Math.max(0, w - L - R)} height={Math.max(0, h - T - B)} /></clipPath>
          </defs>
          <g className="fill-zinc-500 text-[10.5px] font-medium">
            {ticks(least, most, 4).map((t) => (
              <g key={t}>
                <line x1={L} x2={w - R} y1={Y(t)} y2={Y(t)} stroke={line(t === 0 ? 0.16 : 0.06)} />
                <text x={L - 7} y={Y(t)} textAnchor="end" dominantBaseline="central">{num(t)}</text>
              </g>
            ))}
            {ticks(...range, w < 300 ? 4 : 6).map((t) => (
              <text key={t} x={X(t)} y={h - 6} textAnchor="middle">{num(t)}</text>
            ))}
          </g>
          <g clipPath={`url(#${id}-box)`}>
            <path d={curve.area} fill={`url(#${id})`} />
            <path d={curve.line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeDasharray={dash} />
            {tangent && Number.isFinite(z) && Number.isFinite(slope) && (
              <line x1={X(here - reach)} y1={Y(z - slope * reach)} x2={X(here + reach)} y2={Y(z + slope * reach)} className="stroke-zinc-900" strokeWidth="1.5" strokeDasharray="4 4" strokeLinecap="round" />
            )}
          </g>
          <line x1={X(here)} x2={X(here)} y1={T} y2={h - B} stroke={line(0.22)} />
          {Number.isFinite(z) && z >= lo && z <= hi && <circle cx={X(here)} cy={Y(z)} r="4.6" className="fill-zinc-900" stroke={dark ? "#000" : "#fff"} strokeWidth="2" />}
        </svg>
      )}
    </div>
  );
});

interface SliceProps {
  f: Fn;
  along: "x" | "y";
  /** the fixed value of the other letter */
  fixed: number;
  /** where on this cut the point is */
  here: number;
  domain: Domain;
  low: number;
  high: number;
  onHover: (v: number | null) => void;
  onPick: (v: number) => void;
}

export function SliceChart({ f, along, fixed, domain, ...rest }: SliceProps) {
  const { dark } = useInk();
  const color = along === "x" ? (dark ? "#2997ff" : "#0071e3") : dark ? "#d98a1f" : "#c2620a";
  const cut = useCallback((v: number) => (along === "x" ? f(v, fixed) : f(fixed, v)), [f, along, fixed]);
  return <LineChart f={cut} range={domain[along]} color={color} name={`Height along ${along}`} {...rest} />;
}

/** A small picture of a surface from above, for the library. */
export const Thumb = memo(function Thumb({ f, palette, dark, className }: { f: Fn; palette: PaletteId; dark: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (!c) return;
    const N = 44;
    const grid = sampleGrid(f, { x: [-5, 5], y: [-5, 5] }, N - 1);
    const { t } = tintOf(grid, "height", palette);
    const stops = stopsFor(palette, "height", dark);
    const image = c.createImageData(N, N);
    t.forEach((v, k) => v === v && image.data.set([...colorAt(stops, v), 255], ((N - 1 - Math.floor(k / N)) * N + (k % N)) * 4));
    c.putImageData(image, 0, 0);
  }, [f, palette, dark]);
  return <canvas ref={ref} width={44} height={44} aria-hidden className={cn("shrink-0 rounded-[10px] ring-1 ring-black/10 dark:ring-white/15", className)} />;
});
