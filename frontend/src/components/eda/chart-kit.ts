/** What the chart files share: the shape of a figure, and how rows become dots, groups and colours. */
import type { Data, Layout } from "plotly.js-dist-min";
import type { DataRow, DatasetProfile } from "@/lib/math/eda-engine";
import { labelsOf, numbersOf } from "@/lib/math/eda-frame";
import { bandwidth, finite, invert, lineFit, lowess, medianOf, quantile, sampleIndex, sorted } from "@/lib/math/eda-stats";
import type { Aggregate } from "@/lib/math/eda-time";
import { shortNames } from "@/lib/report/names";
import { nice } from "./bits";
import type { PlotlyChartConfig } from "./charts";
import { fade, type Look } from "./plot";

export type Loose = Record<string, unknown>;
export const NONE = "__NONE__";

export interface Spec {
  data: Data[];
  layout: Partial<Layout>;
  is3D: boolean;
  /** what the chart says, in a line of numbers */
  note?: string;
  /** what can be done with it on the screen */
  hint?: string;
  /** why it can't be drawn, or what to know before reading it */
  warning?: string;
  /** the place in the table of each row the chart was given, when it was not given all of them */
  index?: number[] | null;
}

export interface Ask {
  rows: DataRow[];
  profile: DatasetProfile;
  cfg: PlotlyChartConfig;
  look: Look;
  xLabel: string;
  yLabel: string;
  zLabel: string;
  base: Loose;
  /** the most rows to draw one by one */
  most: number;
  /** without WebGL: a browser allows only a few such charts on one page */
  plain: boolean;
  /** for a phone */
  narrow: boolean;
  /** the place of each row in the whole table, when some are left out */
  index: number[] | null;
  /** only these rows, while a chart plays through a column. The axes stay as they are for all rows. */
  only: ((row: number) => boolean) | null;
}

export const figure = (data: Loose[], layout: Loose, title: string, more: Partial<Spec> = {}): Spec => ({ data: data as unknown as Data[], layout: { ...layout, title: { text: title } } as unknown as Partial<Layout>, is3D: false, ...more });
export const noteOf = (s: Spec): string => [s.note, s.hint].filter(Boolean).join(". ");
export const nothing = (ask: Ask, warning: string): Spec => figure([], ask.base, "No chart", { warning });
/** A form with a grid of questions puts the part that differs last: “How satisfied were you with these? [Food]” */
export function short(s: string, most = 18): string {
  const part = s.length > 40 ? s.match(/\[([^\]]{2,36})\]\s*$/)?.[1].trim() ?? s : s;
  return part.length > most ? `${part.slice(0, most - 1)}…` : part;
}
/** Short column names that can still be told apart */
export function brief(names: string[], most = 22): string[] {
  const of = shortNames(names);
  return names.map((n) => short(of.get(n) ?? n, most));
}
export const lowest = (v: ArrayLike<number>) => { let m = Infinity; for (let i = 0; i < v.length; i++) if (v[i] < m) m = v[i]; return m; };
export const highest = (v: ArrayLike<number>) => { let m = -Infinity; for (let i = 0; i < v.length; i++) if (v[i] > m) m = v[i]; return m; };
export const typeOf = (p: DatasetProfile, name: string) => p.columns.find((c) => c.name === name)?.type;

export function combine(v: number[], how: Aggregate): number {
  if (how === "count") return v.length;
  if (!v.length) return NaN;
  const sum = v.reduce((a, b) => a + b, 0);
  return how === "sum" ? sum : how === "mean" ? sum / v.length : how === "median" ? medianOf(v) : how === "min" ? lowest(v) : highest(v);
}

const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 3 });
/** A number that fits on a cell: 1.36k */
export const compact = (v: number) => COMPACT.format(v).replace("K", "k").replace("-", "−");

/** A number with very many different values is gathered in round steps, or a line through it would be noise. 0 when it is fine as it is. */
export function stepOf(p: DatasetProfile, name: string): number {
  const c = p.columns.find((q) => q.name === name);
  if (c?.type !== "numerical" || !c.numStats || c.uniqueCount <= 80) return 0;
  const raw = (c.numStats.max - c.numStats.min) / 45;
  const ten = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * ten).find((s) => s >= raw * 0.999)!;
}

/* ------------------------------------------------------------------ */
/* Colours                                                             */
/* ------------------------------------------------------------------ */

const SCALES: Record<string, string[]> = {
  Viridis: ["#440154", "#482878", "#3e4989", "#31688e", "#26828e", "#1f9e89", "#35b779", "#6ece58", "#b5de2b", "#fde725"],
  Plasma: ["#0d0887", "#46039f", "#7201a8", "#9c179e", "#bd3786", "#d8576b", "#ed7953", "#fb9f3a", "#fdca26", "#f0f921"],
  Inferno: ["#000004", "#1b0c41", "#4a0c6b", "#781c6d", "#a52c60", "#cf4446", "#ed6925", "#fb9b06", "#f7d13d", "#fcffa4"],
  Turbo: ["#30123b", "#4145ab", "#4675ed", "#39a2fc", "#1bcfd4", "#24eca6", "#61fc6c", "#a4fc3b", "#d1e834", "#f3c63a", "#fe9b2d", "#f36315", "#d93806", "#b11901", "#7a0402"],
  Cividis: ["#00224e", "#123570", "#3b496c", "#575d6d", "#707173", "#8a8678", "#a59c74", "#c3b369", "#e1cc55", "#fee838"],
  Portland: ["#0c3383", "#0a88ba", "#f2d338", "#f28f38", "#d91e1e"],
};
export const SCALE_NAMES = [{ id: "Blue", label: "Blue" }, { id: "RdBu", label: "Red to blue" }, ...Object.keys(SCALES).map((id) => ({ id, label: id }))];
/** The chosen colours from little to much */
export const colorsOf = ({ cfg, look }: Pick<Ask, "cfg" | "look">): string[] => (cfg.colorScale === "RdBu" ? look.sides : SCALES[cfg.colorScale] ?? look.more);
export const scaleOf = (ask: Pick<Ask, "cfg" | "look">): [number, string][] => colorsOf(ask).map((c, i, all) => [i / (all.length - 1), c]);
/** For dots and lines, which are too thin for the palest colours */
export const markScale = (ask: Pick<Ask, "cfg" | "look">): [number, string][] => {
  const all = colorsOf(ask);
  const use = all === ask.look.more ? all.slice(2) : all === ask.look.sides ? all.map((c, i) => (i === 2 ? ask.look.quiet : c)) : all;
  return use.map((c, i) => [i / (use.length - 1), c]);
};
export const colorbar = (look: Look, title: string): Loose => ({ title: { text: short(title, 22), font: { size: 11, color: look.soft }, side: "right" }, thickness: 10, len: 0.8, outlinewidth: 0, tickfont: { size: 10, color: look.soft } });

/** The dots split by colour: one part for each group, one on a scale for a number, or one for all. Rows without a value turn grey instead of being counted as 0. */
export function painted(ask: Ask, at: number[]): { name: string; at: number[]; marker: Loose }[] {
  const { rows, profile, cfg, look } = ask;
  const type = cfg.colorCol === NONE ? undefined : typeOf(profile, cfg.colorCol);
  if (!type) return [{ name: "", at, marker: { color: look.series[0] } }];
  const rest = (list: number[]) => (list.length ? [{ name: `No ${cfg.colorCol}`, at: list, marker: { color: look.quiet } }] : []);
  if (type === "numerical") {
    const v = numbersOf(rows, cfg.colorCol);
    const has = at.filter((i) => Number.isFinite(v[i]));
    const known = sorted(finite(v));
    return [
      { name: "", at: has, marker: { color: has.map((i) => v[i]), colorscale: markScale(ask), cmin: quantile(known, 0.02), cmax: quantile(known, 0.98), showscale: true, colorbar: colorbar(look, cfg.colorCol) } },
      ...rest(at.filter((i) => !Number.isFinite(v[i]))),
    ];
  }
  const l = labelsOf(rows, cfg.colorCol, 9);
  return [...l.levels.map((name, k) => ({ name, at: at.filter((i) => l.codes[i] === k), marker: { color: look.of(k) } })).filter((p) => p.at.length || ask.only), ...rest(at.filter((i) => l.codes[i] < 0))];
}
export const isGrouped = (ask: Ask) => ask.cfg.colorCol !== NONE && typeOf(ask.profile, ask.cfg.colorCol) !== "numerical";

/* ------------------------------------------------------------------ */
/* Rows                                                                */
/* ------------------------------------------------------------------ */

/** The rows with a number in every one of these columns, thinned out at random past `most` */
export function complete(ask: Ask, columns: string[], most = ask.most): { at: number[]; all: number } {
  const v = columns.map((c) => numbersOf(ask.rows, c));
  const has: number[] = [];
  for (let i = 0; i < ask.rows.length; i++) if (v.every((q) => Number.isFinite(q[i]))) has.push(i);
  const some = has.length > most ? sampleIndex(has.length, most).map((i) => has[i]) : has;
  return { at: ask.only ? some.filter(ask.only) : some, all: has.length };
}
export const drawn = (at: number[], all: number) => (at.length < all ? `${at.length.toLocaleString("en")} of ${all.toLocaleString("en")} rows drawn` : `${all.toLocaleString("en")} rows`);

const say = (v: unknown) => (v === null || v === undefined ? "empty" : typeof v === "number" ? nice(v, 5) : String(v));
/** What a dot says when pointed at */
export const rowText = (ask: Ask, at: number[], columns: string[]): string[] => {
  const list = [...new Set(columns.filter((c) => c && c !== NONE))];
  return at.map((i) => [`<b>Row ${nice((ask.index ? ask.index[i] : i) + 1, 9)}</b>`, ...list.map((c) => `${c}: ${say(ask.rows[i][c])}`)].join("<br>"));
};

export interface Group { name: string; v: number[] }
/** The numbers of a column split by a category; one group when none is chosen */
export function groupsOf(rows: DataRow[], value: string, by: string): Group[] {
  const v = numbersOf(rows, value);
  if (!by || by === NONE) return [{ name: value, v: finite(v) }];
  const l = labelsOf(rows, by, 9);
  const out = l.levels.map((name): Group => ({ name, v: [] }));
  for (let i = 0; i < v.length; i++) if (l.codes[i] >= 0 && Number.isFinite(v[i])) out[l.codes[i]].v.push(v[i]);
  return out.filter((g) => g.v.length);
}
export const thinned = (v: number[], most: number) => (v.length > most ? sampleIndex(v.length, most).map((i) => v[i]) : v);

/** A little more than the values need, so that no dot is cut by the edge */
export function reach(v: ArrayLike<number>, log = false): [number, number] {
  const list = finite(v).filter((q) => !log || q > 0).map((q) => (log ? Math.log10(q) : q));
  const [lo, hi] = [lowest(list), highest(list)];
  const pad = (hi - lo) * 0.05 || Math.abs(hi) * 0.1 || 1;
  return [lo - pad, hi + pad];
}

/* ------------------------------------------------------------------ */
/* Lines through dots                                                  */
/* ------------------------------------------------------------------ */

/** A parabola of least squares */
export function curveFit(x: number[], y: number[], points = 60): { x: number[]; y: number[]; r2: number } | null {
  const n = x.length;
  const [lo, hi] = [lowest(x), highest(x)];
  if (n < 4 || !(hi > lo)) return null;
  const u = x.map((v) => (2 * (v - lo)) / (hi - lo) - 1); // from −1 to 1, which keeps the sums well behaved
  const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => u.reduce((s, v) => s + v ** (i + j), 0)));
  const back = invert(m);
  if (!back) return null;
  const b = [0, 1, 2].map((i) => u.reduce((s, v, k) => s + v ** i * y[k], 0));
  const c = back.map((r) => r.reduce((s, v, j) => s + v * b[j], 0));
  const of = (v: number) => c[0] + c[1] * v + c[2] * v * v;
  const mean = y.reduce((s, v) => s + v, 0) / n;
  const [left, total] = y.reduce(([a, t], v, i) => [a + (v - of(u[i])) ** 2, t + (v - mean) ** 2], [0, 0]);
  const at = Array.from({ length: points }, (_, i) => -1 + (2 * i) / (points - 1));
  return { x: at.map((v) => lo + ((v + 1) / 2) * (hi - lo)), y: at.map(of), r2: total > 0 ? 1 - left / total : 0 };
}

/** The chosen trend through some dots. On a log axis it is worked out from the logs, so that a straight line looks straight. */
export function trendOf({ cfg, look }: Ask, xs: number[], ys: number[], color: string, name: string, band = true): { traces: Loose[]; note: string } {
  if (cfg.trend === "none") return { traces: [], note: "" };
  const use = xs.map((_, i) => i).filter((i) => (!cfg.logX || xs[i] > 0) && (!cfg.logY || ys[i] > 0));
  const [x, y] = [use.map((i) => (cfg.logX ? Math.log10(xs[i]) : xs[i])), use.map((i) => (cfg.logY ? Math.log10(ys[i]) : ys[i]))];
  const [X, Y] = [(v: number) => (cfg.logX ? 10 ** v : v), (v: number) => (cfg.logY ? 10 ** v : v)];
  const line = (at: number[], to: number[], r2: number | null): Loose => ({ type: "scatter", mode: "lines", name, x: at.map(X), y: to.map(Y), line: { color, width: 2.4 }, hovertemplate: `${name}${r2 === null ? "" : `<br>R² ${r2.toFixed(3)}`}<extra></extra>` });
  if (cfg.trend === "curve") {
    const c = curveFit(x, y);
    return c ? { traces: [line(c.x, c.y, c.r2)], note: `R² ${c.r2.toFixed(2)}` } : { traces: [], note: "" };
  }
  if (cfg.trend === "local") {
    const l = lowess(x, y);
    return { traces: l.x.length ? [line(l.x, l.y, null)] : [], note: "" };
  }
  const f = lineFit(x, y);
  if (!f) return { traces: [], note: "" };
  return {
    traces: [...(band ? [{ type: "scatter", mode: "lines", x: [...f.x, ...[...f.x].reverse()].map(X), y: [...f.high, ...[...f.low].reverse()].map(Y), fill: "toself", fillcolor: fade(color, 0.14), line: { width: 0 }, hoverinfo: "skip", showlegend: false }] : []), line(f.x, f.y, f.r2)],
    // With both axes in logs the slope has a meaning of its own
    note: cfg.logX && cfg.logY ? `1% more ${cfg.xCol} goes with ${nice(f.slope, 2)}% ${f.slope < 0 ? "change in" : "more"} ${cfg.yCol}, R² ${f.r2.toFixed(2)}` : `r ${nice(Math.sign(f.slope) * Math.sqrt(f.r2), 2)}, R² ${f.r2.toFixed(2)}${cfg.logX || cfg.logY ? "" : `, slope ${nice(f.slope, 3)}`}`,
  };
}

/* ------------------------------------------------------------------ */
/* Smooth maps                                                         */
/* ------------------------------------------------------------------ */

/** The average of a third number around each place, by kernel regression. Places with hardly any rows near them stay open. */
export function smoothSurface(x: number[], y: number[], z: number[], widen = 1, side = 52): { x: number[]; y: number[]; z: (number | null)[][]; open: number } {
  const [hx, hy] = [bandwidth(x) * 1.5 * widen, bandwidth(y) * 1.5 * widen];
  const line = (v: number[]) => { const [lo, hi] = [lowest(v), highest(v)]; return Array.from({ length: side }, (_, i) => lo + ((hi - lo) * i) / (side - 1)); };
  const [gx, gy] = [line(x), line(y)];
  const near = (g: number[], v: number[], h: number) => g.map((q) => Float64Array.from(v, (p) => Math.exp(-0.5 * ((q - p) / h) ** 2)));
  const [kx, ky] = [near(gx, x, hx), near(gy, y, hy)];
  let open = 0;
  const out = ky.map((row) => kx.map((col) => {
    let [s, w] = [0, 0];
    for (let i = 0; i < z.length; i++) { const k = row[i] * col[i]; w += k; s += k * z[i]; }
    if (w < 1.2) { open++; return null; }
    return s / w;
  }));
  return { x: gx, y: gy, z: out, open: open / (side * side) };
}

/** The six pyramids that make up a box, by its corners */
const PYRAMIDS = [[0, 1, 3, 7], [0, 1, 5, 7], [0, 2, 3, 7], [0, 2, 6, 7], [0, 4, 5, 7], [0, 4, 6, 7]];
/** Surfaces of equal value through a grid with open places. Plotly draws nothing at all once one value is missing, so these are built here, only between places that are known. */
export function shells(axes: number[][], value: number[], levels: number[]): { x: number[]; y: number[]; z: number[]; i: number[]; j: number[]; k: number[]; intensity: number[] } {
  const [, n1, n2] = axes.map((a) => a.length);
  const out = { x: [] as number[], y: [] as number[], z: [] as number[], i: [] as number[], j: [] as number[], k: [] as number[], intensity: [] as number[] };
  const spot = (p: number) => [Math.floor(p / (n1 * n2)), Math.floor(p / n2) % n1, p % n2];
  const boxes: number[][] = [];
  for (let a = 0; a < axes[0].length - 1; a++) for (let b = 0; b < n1 - 1; b++) for (let c = 0; c < n2 - 1; c++) {
    const box = Array.from({ length: 8 }, (_, q) => ((a + (q & 1)) * n1 + b + ((q >> 1) & 1)) * n2 + c + (q >> 2));
    if (box.every((p) => Number.isFinite(value[p]))) boxes.push(box);
  }
  for (const level of levels) {
    const made = new Map<number, { id: number; at: number[] }>();
    // The point between two places where the value passes the level, shared by all triangles that meet there
    const cross = (p: number, q: number) => {
      const key = Math.min(p, q) * value.length + Math.max(p, q);
      const old = made.get(key);
      if (old) return old;
      const t = (level - value[p]) / (value[q] - value[p]);
      const [from, to] = [spot(p), spot(q)];
      const at = from.map((f, d) => f + t * (to[d] - f));
      const point = { id: out.x.length, at };
      [out.x, out.y, out.z].forEach((list, d) => list.push(axes[d][from[d]] + t * (axes[d][to[d]] - axes[d][from[d]])));
      out.intensity.push(level);
      made.set(key, point);
      return point;
    };
    for (const box of boxes) for (const pyramid of PYRAMIDS) {
      const corners = pyramid.map((q) => box[q]);
      const [above, below] = [corners.filter((p) => value[p] >= level), corners.filter((p) => value[p] < level)];
      if (!above.length || !below.length) continue;
      const edge = above.length === 2 ? [cross(above[0], below[0]), cross(above[0], below[1]), cross(above[1], below[1]), cross(above[1], below[0])] : above.length === 1 ? below.map((q) => cross(above[0], q)) : above.map((p) => cross(p, below[0]));
      // Every triangle faces away from the higher side, or the light would flicker over the surface
      const [u, v] = [1, 2].map((e) => edge[e].at.map((c, d) => c - edge[0].at[d]));
      const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const mid = (list: number[], d: number) => list.reduce((t, p) => t + spot(p)[d], 0) / list.length;
      const away = normal.reduce((t, c, d) => t + c * (mid(below, d) - mid(above, d)), 0) >= 0;
      for (let e = 1; e < edge.length - 1; e++) { out.i.push(edge[0].id); out.j.push(edge[away ? e : e + 1].id); out.k.push(edge[away ? e + 1 : e].id); }
    }
  }
  return out;
}

/** How crowded each place is, as a smooth field. The two directions are worked out once each and multiplied. */
export function field(x: number[], y: number[], widen = 1, side = 56): { x: number[]; y: number[]; z: number[][] } {
  const [hx, hy] = [bandwidth(x) * 1.25 * widen, bandwidth(y) * 1.25 * widen];
  const line = (v: number[], h: number) => { const [lo, hi] = [lowest(v) - 2 * h, highest(v) + 2 * h]; return Array.from({ length: side }, (_, i) => lo + ((hi - lo) * i) / (side - 1)); };
  const [gx, gy] = [line(x, hx), line(y, hy)];
  const near = (g: number[], v: number[], h: number) => g.map((q) => Float64Array.from(v, (p) => Math.exp(-0.5 * ((q - p) / h) ** 2)));
  const [kx, ky] = [near(gx, x, hx), near(gy, y, hy)];
  const unit = 1 / (x.length * 2 * Math.PI * hx * hy);
  return { x: gx, y: gy, z: ky.map((row) => kx.map((col) => { let s = 0; for (let i = 0; i < x.length; i++) s += row[i] * col[i]; return s * unit; })) };
}
