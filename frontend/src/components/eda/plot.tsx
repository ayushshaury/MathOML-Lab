"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Maximize2, Minimize2 } from "lucide-react";
import type { Data, Layout, PlotlyHTMLElement } from "plotly.js-dist-min";
import { useSize } from "@/components/surface/charts";
import { Frost } from "@/components/surface/parts";
import { shortNames } from "@/lib/report/names";
import { useInk, type Ink } from "@/lib/theme";
import { cn } from "@/lib/utils";

type PlotlyModule = typeof import("plotly.js-dist-min");
let loading: Promise<PlotlyModule> | null = null;
/** Plotly is large, so it is fetched once, when the first chart needs it */
export const loadPlotly = () => (loading ??= import("plotly.js-dist-min").then((m) => ((m as unknown as { default?: PlotlyModule }).default ?? m) as PlotlyModule));

/* ------------------------------------------------------------------ */
/* Colours                                                             */
/* ------------------------------------------------------------------ */

const SCALES = {
  light: { more: ["#f1f6fe", "#cfe3fb", "#93c5f8", "#4fa0f0", "#0071e3", "#004a99"], sides: ["#e11d48", "#f08ba0", "#f1f1f4", "#7db5ee", "#0071e3"] },
  dark: { more: ["#14171f", "#102c50", "#0b4c91", "#0a6fd6", "#2997ff", "#9fd2ff"], sides: ["#ff5c80", "#8f2f48", "#25252a", "#1b5796", "#2997ff"] },
};
const even = (colors: string[]): [number, string][] => colors.map((c, i) => [i / (colors.length - 1), c]);

export function lookOf(ink: Ink) {
  const { more, sides } = SCALES[ink.dark ? "dark" : "light"];
  const series = [ink.blue(), ink.rose(), ink.amber(), ink.green(), ink.dark ? "#a78bfa" : "#7c3aed", ink.dark ? "#22b8cf" : "#0e8fa8", ink.dark ? "#f472b6" : "#c026a3", ink.dark ? "#a3b545" : "#6b7f12"];
  return {
    ink, series, more, sides,
    /** from little to much */
    scale: even(more),
    /** from below through nothing to above */
    diverging: even(sides),
    soft: ink.dark ? "#9b9ba4" : "#71717a",
    quiet: ink.dark ? "#4b4b53" : "#c9c9d0",
    /** Groups past the eighth share one grey: more colours than that can't be told apart */
    of: (i: number) => series[i] ?? (ink.dark ? "#6b6b74" : "#a1a1aa"),
  };
}
export type Look = ReturnType<typeof lookOf>;
export function useLook(): Look {
  const ink = useInk();
  return useMemo(() => lookOf(ink), [ink]);
}

/** The same colour, see-through */
export function fade(color: string, a: number): string {
  if (color.startsWith("#")) return `rgba(${[1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)).join(",")},${a})`;
  return color.replace(/[\d.]+\)$/, `${a})`);
}

const parts = (color: string): number[] => (color.startsWith("#") ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) : (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number));
const mix = (a: string, b: string, t: number) => `rgb(${parts(a).map((v, i) => Math.round(v * (1 - t) + parts(b)[i] * t)).join(",")})`;
/** The same colour as `fade` gives over the page, but solid, for marks that lie on each other */
export const tint = (color: string, paper: string, a: number): string => mix(paper, color, a);
/** The colour a share of the way along a list of colours */
export function along(colors: string[], t: number): string {
  const k = Math.min(Math.max(t, 0), 1) * (colors.length - 1);
  const i = Math.min(Math.floor(k), colors.length - 2);
  return mix(colors[i], colors[i + 1], k - i);
}

/** White or near-black, whichever reads better on a colour */
export function inkOn(color: string): string {
  const [r, g, b] = parts(color).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  return 1.05 / light > light / 0.0593 ? "#ffffff" : "#18181b";
}
/** The numbers on the cells of a heat map, each in the ink that reads best there. Plotly's own are grey on mid-tones. */
export function onCells(x: (string | number)[], y: (string | number)[], z: (number | null)[][], scale: [number, string][], [lo, hi]: [number, number], text: (v: number, row: number, column: number) => string, size = 10.5): Loose {
  const colors = scale.map((s) => s[1]);
  const cells = z.flatMap((r, j) => r.flatMap((v, i) => (v === null || !Number.isFinite(v) ? [] : [{ x: x[i], y: y[j], text: text(v, j, i), ink: inkOn(along(colors, (v - lo) / (hi - lo || 1))) }])));
  return { type: "scatter", mode: "text", x: cells.map((c) => c.x), y: cells.map((c) => c.y), text: cells.map((c) => c.text), textfont: { size, color: cells.map((c) => c.ink) }, hoverinfo: "skip", showlegend: false };
}
/** Axes that end where the cells of a heat map end */
export const cellAxes = (columns: number, rows: number, down = false) => ({ xaxis: { type: "category", showgrid: false, zeroline: false, range: [-0.5, columns - 0.5] }, yaxis: { type: "category", showgrid: false, zeroline: false, range: down ? [rows - 0.5, -0.5] : [-0.5, rows - 0.5] } });

/* ------------------------------------------------------------------ */
/* One chart                                                           */
/* ------------------------------------------------------------------ */

const FONT = '"Plus Jakarta Sans", -apple-system, "Segoe UI", sans-serif';
type Loose = Record<string, unknown>;

const clipped = (s: string, most: number) => (s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s);
/** A long category over up to three lines, so that its label leaves room for the chart */
function wrapped(s: string, line = 22): string {
  const lines: string[] = [];
  for (const word of s.split(" ")) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + word.length < line) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.slice(0, 3).map((l) => clipped(l, line + 4)).join("<br>") + (lines.length > 3 ? "…" : "");
}
/** The long categories on one axis, each with the label to print for it */
function longLabels(data: Loose[], key: string): Loose | undefined {
  const side = key[0];
  const long = new Set<string>();
  for (const t of data) {
    if ((t[`${side}axis`] ?? side) !== key.replace("axis", "")) continue;
    // Boxes and violins stand at their own name
    const values = Array.isArray(t[side]) ? (t[side] as unknown[]) : side === "x" && (t.type === "box" || t.type === "violin") ? [t.name] : [];
    for (const v of values) if (typeof v === "string" && v.length > 24) long.add(v);
  }
  if (!long.size) return undefined;
  // Questions that begin alike would all get the same label
  const names = [...long];
  const labels = names.map((v) => wrapped(v));
  const brief = shortNames(names);
  return Object.fromEntries(names.map((v, i) => [v, labels.indexOf(labels[i]) === labels.lastIndexOf(labels[i]) ? labels[i] : wrapped(brief.get(v) ?? v)]));
}

/** Fonts, axes and colours of the site on a figure */
export function dress(layout: Loose, look: Look, data: Loose[] = []): Loose {
  const { ink } = look;
  const axis = { gridcolor: ink.line(0.06), zerolinecolor: ink.line(0.14), linecolor: ink.line(0.14), tickfont: { size: 10.5, color: look.soft }, title: { font: { size: 11, color: look.soft }, standoff: 8 }, automargin: true, ticks: "" };
  // WebGL draws see-through lines far too bright on black, so these are solid
  const wall = { gridcolor: tint(ink.strong, ink.paper, ink.dark ? 0.17 : 0.1), linecolor: tint(ink.strong, ink.paper, 0.2), tickfont: axis.tickfont, ticks: "", showbackground: false, zerolinecolor: tint(ink.strong, ink.paper, 0.24) };
  const out: Loose = {
    paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", margin: { l: 44, r: 12, t: 8, b: 36 }, showlegend: false, hovermode: "closest", bargap: 0.06,
    legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { size: 11, color: look.soft }, bgcolor: "rgba(0,0,0,0)" },
    hoverlabel: { bgcolor: ink.dark ? "#1d1d21" : "#ffffff", bordercolor: ink.line(0.12), font: { family: FONT, size: 11.5, color: ink.strong }, align: "left" },
    colorway: look.series, ...layout,
    font: { family: FONT, size: 11, color: look.soft },
  };
  for (const key of new Set([...Object.keys(layout).filter((k) => /^[xy]axis\d*$/.test(k)), ...(layout.scene ? [] : ["xaxis", "yaxis"])])) {
    const own = (layout[key] ?? {}) as Loose;
    const title = typeof own.title === "string" ? { text: own.title } : ((own.title ?? {}) as Loose);
    out[key] = { ...axis, labelalias: longLabels(data, key), ...own, title: { ...axis.title, ...title } };
  }
  for (const key of Object.keys(layout).filter((k) => /^scene\d*$/.test(k))) {
    const own = layout[key] as Loose;
    out[key] = { ...own, ...Object.fromEntries(["xaxis", "yaxis", "zaxis"].map((a) => {
      const mine = (own[a] ?? {}) as Loose;
      return [a, { ...wall, ...mine, title: typeof mine.title === "string" ? { text: clipped(mine.title, 34), font: { size: 11, color: look.soft } } : mine.title }];
    })) };
  }
  return out;
}

/** New text for the axis titles that run out of the picture, which Plotly lets a very long column name do */
function cutTitles(node: HTMLElement): Loose {
  const box = node.getBoundingClientRect();
  const out: Loose = {};
  for (const el of node.querySelectorAll(".infolayer text")) {
    const [, axis, n] = /^([xy])(\d*)title$/.exec(el.getAttribute("class") ?? "") ?? [];
    if (!axis) continue;
    const at = el.getBoundingClientRect();
    const [from, to, low, high] = axis === "x" ? [at.left, at.right, box.left, box.right] : [at.top, at.bottom, box.top, box.bottom];
    const room = 2 * Math.min((from + to) / 2 - low, high - (from + to) / 2);
    const text = el.textContent ?? "";
    if (to - from > room) out[`${axis}axis${n}.title.text`] = clipped(text, Math.max(8, Math.floor((text.length * room * 0.9) / (to - from))));
  }
  return out;
}

/** Gives the card around a chart a way to save its picture */
const Shot = createContext<((el: HTMLElement | null) => void) | null>(null);

interface PlotProps {
  data: Data[] | Loose[];
  layout?: Loose;
  /** what the chart shows, for people who can't see it */
  label: string;
  onPick?: (point: { curve: number; index: number; data: unknown }) => void;
  /** the zoom or the angle after the user has moved it */
  onView?: (v: { camera?: unknown; ranges: Loose }) => void;
  className?: string;
}

export function Plot({ data, layout, label, onPick, onView, className }: PlotProps) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const el = useRef<HTMLDivElement>(null);
  const plotly = useRef<PlotlyModule | null>(null);
  const [ready, setReady] = useState(false);
  const look = useLook();
  const shot = useContext(Shot);
  const pick = useRef(onPick);
  const view = useRef(onView);
  useEffect(() => {
    pick.current = onPick;
    view.current = onView;
  });
  useEffect(() => {
    let here = true;
    void loadPlotly().then((m) => {
      if (!here) return;
      plotly.current = m;
      setReady(true);
    });
    const node = el.current;
    return () => {
      here = false;
      if (!node) return;
      // Plotly leaves its WebGL contexts open, and a browser stalls once about 16 are
      const canvases = [...node.querySelectorAll("canvas")];
      plotly.current?.purge(node);
      for (const c of canvases) (c.getContext("webgl") ?? c.getContext("webgl2"))?.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);
  useEffect(() => {
    shot?.(el.current);
    return () => shot?.(null);
  }, [shot]);

  useEffect(() => {
    const node = el.current;
    if (!ready || !node || !w || !h) return;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const full = { dragmode: layout?.scene ? "orbit" : touch ? false : "zoom", ...dress(layout ?? {}, look, data as Loose[]), width: w, height: h };
    void plotly.current!.react(node, data as Data[], full as Partial<Layout>, { displayModeBar: false, scrollZoom: Boolean(layout?.scene), doubleClick: "reset" }).then(async () => {
      const g = node as unknown as PlotlyHTMLElement & { removeAllListeners?: (e: string) => void };
      const deaf = () => ["plotly_click", "plotly_relayout"].forEach((e) => g.removeAllListeners?.(e));
      deaf();
      const titles = cutTitles(node);
      if (Object.keys(titles).length) await plotly.current!.relayout(node, titles as Partial<Layout>);
      // The chart may have left the page in the meantime
      if (!g.on) return;
      deaf();
      g.on("plotly_click", (e) => {
        const p = e.points[0] as unknown as { curveNumber: number; pointIndex?: number; pointNumber?: number; customdata?: unknown };
        if (p) pick.current?.({ curve: p.curveNumber, index: p.pointIndex ?? p.pointNumber ?? 0, data: p.customdata });
      });
      g.on("plotly_relayout", () => {
        const now = g.layout as unknown as Loose;
        view.current?.({ camera: (now.scene as Loose | undefined)?.camera, ranges: Object.fromEntries(Object.entries(now).filter(([k]) => /^[xy]axis\d*$/.test(k)).map(([k, a]) => [k, (a as Loose).range])) });
      });
    });
  }, [ready, data, layout, look, w, h]);

  return (
    <div ref={box} className={cn("relative h-full w-full", className)} role="img" aria-label={label}>
      <div ref={el} className={cn("absolute inset-0 transition-opacity duration-300", ready ? "opacity-100" : "opacity-0")} />
      {!ready && <div className="absolute inset-0 flex items-center justify-center text-xs text-zinc-500">Loading chart…</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The card around it                                                  */
/* ------------------------------------------------------------------ */

interface CardProps { title: string; note?: React.ReactNode; extra?: React.ReactNode; height?: string; className?: string; /** no full screen or picture, for lists and forms */ plain?: boolean; children: React.ReactNode }

const TOOL = "flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-black/[0.05] hover:text-zinc-900 dark:hover:bg-foreground/[0.08]";

export function Card({ title, note, extra, height, className, plain, children }: CardProps) {
  const [full, setFull] = useState(false);
  const [chart, setChart] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!full) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", esc);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", esc);
    };
  }, [full]);
  const save = async () => {
    if (!chart) return;
    const m = await loadPlotly();
    const { data, layout } = chart as unknown as { data: Data[]; layout: Loose };
    const paper = getComputedStyle(document.documentElement).getPropertyValue("--card").trim() || "#ffffff";
    const margin = layout.margin as { t: number };
    const strong = (layout.hoverlabel as { font: { color: string } }).font.color;
    // A copy, so the chart on the page does not flicker; the picture needs its title, which the card shows here
    const picture = { data, layout: { ...layout, width: undefined, height: undefined, paper_bgcolor: paper, title: { text: title, x: 0.02, xanchor: "left", y: 0.975, yanchor: "top", font: { size: 17, color: strong } }, margin: { ...margin, t: margin.t + 44 } } };
    await m.downloadImage(picture as never, { format: "png", width: 1280, height: 760, filename: title.toLowerCase().replace(/[^a-z0-9]+/g, "-") });
  };
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col", full ? "fixed inset-0 z-[60] bg-background p-2 sm:p-3" : "relative", className)}>
      <Frost className={cn("apple-glass-card rounded-[22px]", full && "!inset-2 sm:!inset-3")} />
      <div className="relative flex min-h-0 flex-1 flex-col p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-40">
            <h2 className="brand-wordmark text-sm font-bold text-zinc-900">{title}</h2>
            {note && <p className="mt-0.5 text-[11px] leading-snug tabular-nums text-zinc-500">{note}</p>}
          </div>
          {extra}
          {!plain && (
            <div className="-mr-1.5 flex items-center">
              {chart && <button type="button" className={TOOL} onClick={() => void save()} aria-label={`Save a picture of ${title}`} title="Save as PNG"><Camera className="h-3.5 w-3.5" /></button>}
              <button type="button" className={TOOL} onClick={() => setFull((v) => !v)} aria-label={full ? "Leave full screen" : `Show ${title} in full screen`} title={full ? "Leave full screen (Esc)" : "Full screen"}>{full ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}</button>
            </div>
          )}
        </div>
        <div className={cn("mt-3 min-h-0", full ? "flex-1 overflow-auto" : height)}>
          <Shot.Provider value={setChart}>{children}</Shot.Provider>
        </div>
      </div>
    </section>
  );
}
