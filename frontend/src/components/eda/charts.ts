/**
 * The chart types of the builder. Each says which columns it needs, so the builder can offer only what the table has and
 * fill in sensible ones. The figures themselves are made in basic-charts, more-charts and space-charts.
 */
import type { Layout } from "plotly.js-dist-min";
import type { DataRow, DatasetProfile } from "@/lib/math/eda-engine";
import { groupable, labelsOf, measures, numbersOf, timesOf } from "@/lib/math/eda-frame";
import { finite, quantile, sorted } from "@/lib/math/eda-stats";
import { startOf, type Step } from "@/lib/math/eda-time";
import { buildBasic } from "./basic-charts";
import { dateText, nice } from "./bits";
import { NONE, type Ask, type Spec } from "./chart-kit";
import { buildMore } from "./more-charts";
import type { Look } from "./plot";
import { buildSpace } from "./space-charts";

export { NONE, SCALE_NAMES, type Spec } from "./chart-kit";
export { CAMERA } from "./space-charts";

export type Kind = "number" | "label" | "date" | "order" | "place";
type Slot = readonly [name: string, kind: Kind];
export type Option = "agg" | "total" | "bins" | "smooth" | "marker" | "scale" | "corr" | "trend" | "plane" | "logx" | "logy" | "unit" | "shadows" | "skin" | "cycle" | "play" | "per" | "trim";
export interface Form {
  id: string; label: string; group: "Distribution" | "Relationship" | "Groups" | "Parts" | "Over time" | "Many columns" | "3D"; about: string;
  x?: Slot; y?: Slot; z?: Slot; size?: Slot; vector?: boolean;
  /** "groups": a category must be chosen; "any": numbers colour by scale */
  color?: "any" | "label" | "groups";
  multi?: "number" | "label";
  /** the fewest columns to choose under `multi`; 2 unless given */
  least?: number;
  rows?: number; options?: Option[];
}
const N = (name: string): Slot => [name, "number"];
const CATEGORY: Slot = ["Category", "label"];
export const FORMS = [
  { id: "histogram", label: "Histogram", group: "Distribution", about: "How often each range of values occurs", x: N("Value"), color: "label", options: ["bins", "unit", "trim"] },
  { id: "kde", label: "Density curve", group: "Distribution", about: "A smooth version of the histogram", x: N("Value"), color: "label", options: ["smooth", "trim"] },
  { id: "ecdf", label: "Cumulative (ECDF)", group: "Distribution", about: "The share of rows at or below each value. Nothing is binned or smoothed", x: N("Value"), color: "label", options: ["trim"] },
  { id: "box", label: "Box plot", group: "Distribution", about: "Median, middle half and outliers", x: N("Value"), color: "label", options: ["logx", "trim"] },
  { id: "violin", label: "Violin plot", group: "Distribution", about: "Shape and quartiles together", x: N("Value"), color: "label", options: ["trim"] },
  { id: "raincloud", label: "Raincloud", group: "Distribution", about: "Shape, single rows and the mean with its 95% interval", x: N("Value"), color: "groups", options: ["trim"] },
  { id: "ridgeline", label: "Ridgeline", group: "Distribution", about: "One density curve for each group, ordered by median", x: N("Value"), color: "groups", options: ["smooth", "scale", "trim"] },
  { id: "strip", label: "Strip plot", group: "Distribution", about: "Every row as a dot, as wide as the values are crowded", x: N("Value"), color: "groups", options: ["marker", "logx", "trim"] },
  { id: "qq", label: "Normal Q–Q", group: "Distribution", about: "On the line, the values are normally distributed", x: N("Value"), options: ["marker"] },
  { id: "scatter", label: "Scatter and trend", group: "Relationship", about: "Two numbers, and the trend through them", x: N("Across"), y: N("Up"), color: "any", options: ["trend", "marker", "scale", "logx", "logy", "trim", "play"] },
  { id: "bubble", label: "Bubble chart", group: "Relationship", about: "A third number as the area of each dot", x: N("Across"), y: N("Up"), size: N("Size"), color: "any", options: ["trend", "scale", "logx", "logy", "trim", "play"] },
  { id: "joint", label: "Joint distribution", group: "Relationship", about: "A scatter with density lines, and each column's own shape at the edge", x: N("Across"), y: N("Up"), options: ["marker", "trim"] },
  { id: "hexbin", label: "Hexbin", group: "Relationship", about: "Counts rows in hexagons, for when dots would cover each other", x: N("Across"), y: N("Up"), options: ["bins", "scale", "trim"] },
  { id: "density_contour", label: "Density contours", group: "Relationship", about: "Where the rows crowd together, as a map", x: N("Across"), y: N("Up"), options: ["scale", "trim"] },
  { id: "facets", label: "Small multiples", group: "Relationship", about: "The same scatter for each group, on shared axes", x: N("Across"), y: N("Up"), color: "groups", options: ["marker", "trim"] },
  { id: "heatmap", label: "Heatmap", group: "Relationship", about: "One number over two columns of any kind", x: ["Across", "place"], y: ["Up", "place"], z: N("Colour"), options: ["agg", "scale"] },
  { id: "bar", label: "Bar chart", group: "Groups", about: "One number for each category. Means show a 95% interval", x: CATEGORY, y: N("Value"), color: "label", options: ["agg"] },
  { id: "dumbbell", label: "Dumbbell", group: "Groups", about: "How far groups lie apart within each category", x: CATEGORY, y: N("Value"), color: "groups", options: ["agg"] },
  { id: "pareto", label: "Pareto", group: "Groups", about: "Which few categories make up most of the total", x: CATEGORY, y: N("Value"), options: ["total"] },
  { id: "stacked", label: "Stacked to 100%", group: "Groups", about: "The mix of one category within another", x: CATEGORY, color: "groups" },
  { id: "mosaic", label: "Mosaic", group: "Groups", about: "As stacked bars, but width shows how many rows each has", x: CATEGORY, color: "groups" },
  { id: "radar", label: "Radar", group: "Groups", about: "The average of each group across several numbers", color: "groups", multi: "number", least: 3 },
  { id: "treemap", label: "Treemap", group: "Parts", about: "Shares as areas, level within level", y: N("Area"), multi: "label", least: 1, options: ["total"] },
  { id: "sunburst", label: "Sunburst", group: "Parts", about: "Shares as rings, from the centre outwards", y: N("Size"), multi: "label", least: 1, options: ["total"] },
  { id: "sankey", label: "Sankey", group: "Parts", about: "How rows flow from one category to the next", multi: "label" },
  { id: "parcats", label: "Parallel categories", group: "Parts", about: "Which combinations of categories occur together. Drag to reorder", multi: "label" },
  { id: "waterfall", label: "Waterfall", group: "Parts", about: "How each category adds to or takes from the total", x: CATEGORY, y: N("Value") },
  { id: "donut", label: "Donut chart", group: "Parts", about: "Shares of the whole", x: CATEGORY, y: N("Value"), options: ["total"] },
  { id: "pie", label: "Pie chart", group: "Parts", about: "Shares of the whole", x: CATEGORY, y: N("Value"), options: ["total"] },
  { id: "line", label: "Line chart", group: "Over time", about: "A number in order of another column. Rows at the same place are combined", x: ["In order of", "order"], y: N("Value"), color: "label", options: ["agg", "per", "logy"] },
  { id: "area", label: "Stacked area", group: "Over time", about: "How a total and its parts change", x: ["In order of", "order"], y: N("Value"), color: "groups", options: ["agg", "per"] },
  { id: "range", label: "Spread over time", group: "Over time", about: "The median, the middle half and 90% of the rows in each period", x: ["Date", "date"], y: N("Value") },
  { id: "rose", label: "Cycle", group: "Over time", about: "The days of a week, the months of a year or the hours of a day, in a circle", x: ["Date", "date"], y: N("Value"), options: ["agg", "cycle", "scale"] },
  { id: "calendar", label: "Calendar", group: "Over time", about: "One cell for each day of the last year", x: ["Date", "date"], y: N("Value"), options: ["agg", "scale"] },
  { id: "correlation_heatmap", label: "Correlation matrix", group: "Many columns", about: "Every pair of numbers at once", rows: 3, options: ["corr"] },
  { id: "pairplot", label: "Pair plot", group: "Many columns", about: "A scatter for every pair, with their correlations", multi: "number", color: "any", options: ["marker", "scale", "trim"] },
  { id: "parcoords", label: "Parallel coordinates", group: "Many columns", about: "Each row is a line. Drag along an axis to filter", multi: "number", color: "any", options: ["scale", "trim"] },
  { id: "missing", label: "Missing values", group: "Many columns", about: "Empty cells in each column" },
  { id: "scatter3d", label: "3D scatter", group: "3D", about: "Three numbers in space", x: N("X"), y: N("Y"), z: N("Z"), color: "any", options: ["plane", "shadows", "marker", "scale", "trim", "play"] },
  { id: "bubble3d", label: "3D bubble", group: "3D", about: "A fourth number as size", x: N("X"), y: N("Y"), z: N("Z"), size: N("Size"), color: "any", options: ["shadows", "scale", "trim", "play"] },
  { id: "density3d", label: "3D density", group: "3D", about: "Where rows crowd together, as a landscape", x: N("X"), y: N("Y"), options: ["smooth", "scale", "trim"] },
  { id: "surface", label: "3D surface", group: "3D", about: "The average of Z over X and Y", x: N("X"), y: N("Y"), z: N("Z"), rows: 9, options: ["smooth", "scale", "trim"] },
  { id: "mesh3d", label: "3D mesh", group: "3D", about: "A skin around the rows, or through them", x: N("X"), y: N("Y"), z: N("Z"), options: ["skin", "marker", "scale", "trim"] },
  { id: "line3d", label: "3D line", group: "3D", about: "A path in order of X", x: N("X"), y: N("Y"), z: N("Z"), color: "any", options: ["marker", "scale", "trim"] },
  { id: "volume", label: "3D volume", group: "3D", about: "A value that fills a space", x: N("X"), y: N("Y"), z: N("Z"), size: N("Value"), rows: 27, options: ["scale"] },
  { id: "isosurface", label: "3D isosurface", group: "3D", about: "Shells of equal value", x: N("X"), y: N("Y"), z: N("Z"), size: N("Value"), rows: 27, options: ["scale"] },
  { id: "cone", label: "3D cones", group: "3D", about: "Direction and speed at each place", x: N("X"), y: N("Y"), z: N("Z"), vector: true, rows: 8, options: ["scale"] },
  { id: "streamtube", label: "3D streamtubes", group: "3D", about: "Paths through a flow. The places must form a grid", x: N("X"), y: N("Y"), z: N("Z"), vector: true, rows: 8, options: ["scale"] },
] as const satisfies readonly Form[];
export type PlotlyChartType = (typeof FORMS)[number]["id"];
export const formOf = (id: PlotlyChartType): Form => FORMS.find((f) => f.id === id)! as Form;

export interface PlotlyChartConfig {
  chartType: PlotlyChartType;
  xCol: string; yCol: string; zCol: string; sizeCol: string;
  /** NONE for none */
  colorCol: string;
  uCol: string; vCol: string; wCol: string;
  multiCols: string[];
  aggMethod: "mean" | "median" | "sum" | "count" | "min" | "max";
  bins: number; kdeBandwidth: number;
  /** what the bars of a histogram count */
  unit: "rows" | "share" | "density";
  corrMethod: "pearson" | "spearman";
  trend: "line" | "curve" | "local" | "none";
  /** a trend for each colour instead of one for all rows */
  perGroup: boolean;
  logX: boolean; logY: boolean;
  /** dots repeated on the walls of a 3D chart */
  shadows: boolean;
  skin: "hull" | "points";
  cycle: "weekday" | "month" | "hour";
  /** the step between two places on a line over time */
  per: "auto" | Step;
  /** leave out rows that lie far from all others */
  trim: boolean;
  /** the column a chart plays through, or NONE */
  playCol: string;
  colorScale: string; markerSize: number;
  customTitle: string; customXLabel: string; customYLabel: string; customZLabel: string;
}
export const FRESH: PlotlyChartConfig = {
  chartType: "scatter", xCol: "", yCol: "", zCol: "", sizeCol: "", colorCol: NONE, uCol: "", vCol: "", wCol: "", multiCols: [], aggMethod: "mean", bins: 24, kdeBandwidth: 1, unit: "rows", corrMethod: "pearson",
  trend: "line", perGroup: false, logX: false, logY: false, shadows: false, skin: "hull", cycle: "weekday", per: "auto", trim: false, playCol: NONE, colorScale: "Blue", markerSize: 6, customTitle: "", customXLabel: "", customYLabel: "", customZLabel: "",
};

/** The columns that can fill a place in a chart, the most useful first */
export function columnsFor(kind: Kind, profile: DatasetProfile): string[] {
  const good = measures(profile);
  const numbers = [...good, ...profile.numericalColumns.filter((c) => !good.includes(c))];
  const labels = [...new Set([...groupable(profile, 24), ...profile.categoricalColumns, ...profile.booleanColumns])];
  return kind === "number" ? numbers : kind === "label" ? labels : kind === "date" ? profile.datetimeColumns : kind === "order" ? [...new Set([...profile.datetimeColumns, ...numbers, ...labels])] : [...new Set([...labels, ...numbers])];
}

/** Why a chart can't be drawn from this table, or null */
export function missingFor(id: PlotlyChartType, profile: DatasetProfile): string | null {
  const f = formOf(id);
  const slots = [f.x, f.y, f.z, f.size].filter((s): s is Slot => Boolean(s));
  const numbers = id === "correlation_heatmap" ? 2 : slots.filter((s) => s[1] === "number").length + (f.vector ? 3 : 0) + (f.multi === "number" ? f.least ?? 2 : 0);
  const labels = slots.filter((s) => s[1] === "label").length + (f.color === "groups" ? 1 : 0) + (f.multi === "label" ? f.least ?? 2 : 0);
  const say = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
  if (profile.numericalColumns.length < numbers) return `Needs ${say(numbers, "number column")}`;
  if (groupable(profile, 200).length < labels) return `Needs ${say(labels, "category column")}`;
  if (slots.some((s) => s[1] === "date") && !profile.datetimeColumns.length) return "Needs a date column";
  if (profile.rowCount < (f.rows ?? 2)) return `Needs at least ${f.rows ?? 2} rows`;
  return null;
}

/** The same settings with every place filled by a column that suits it */
export function fitted(cfg: PlotlyChartConfig, profile: DatasetProfile): PlotlyChartConfig {
  const f = formOf(cfg.chartType);
  const out = { ...FRESH, ...cfg };
  const used: string[] = [];
  const fill = (key: "xCol" | "yCol" | "zCol" | "sizeCol" | "uCol" | "vCol" | "wCol", slot?: Slot) => {
    if (!slot) return;
    const can = columnsFor(slot[1], profile);
    if (!can.includes(out[key]) || used.includes(out[key])) out[key] = can.find((c) => !used.includes(c)) ?? can[0] ?? "";
    used.push(out[key]);
  };
  fill("xCol", f.x);
  fill("yCol", f.y);
  fill("zCol", f.z);
  fill("sizeCol", f.size);
  if (f.vector) (["uCol", "vCol", "wCol"] as const).forEach((k) => fill(k, N(k)));
  const colors = f.color === "any" ? profile.columns.filter((c) => c.type !== "datetime").map((c) => c.name) : groupable(profile, 200);
  if (!f.color || !colors.includes(out.colorCol)) out.colorCol = NONE;
  if (f.color === "groups" && (out.colorCol === NONE || out.colorCol === out.xCol)) out.colorCol = colors.find((c) => c !== out.xCol && c !== out.yCol) ?? colors[0] ?? NONE;
  if (f.multi) {
    const least = f.least ?? 2;
    const can = f.multi === "number" ? columnsFor("number", profile) : groupable(profile, 40);
    const kept = out.multiCols.filter((c) => can.includes(c));
    out.multiCols = kept.length >= least ? kept : can.slice(0, f.multi === "label" ? (least === 1 ? 2 : 3) : 5);
  }
  // Parts of a whole have to add up, which averages don't
  if (f.options?.includes("total") && out.aggMethod !== "count") out.aggMethod = "sum";
  if (!f.options?.includes("play") || !playable(profile).includes(out.playCol)) out.playCol = NONE;
  return out;
}

/* ------------------------------------------------------------------ */
/* Playing a chart through a column                                    */
/* ------------------------------------------------------------------ */

/** Columns with few enough stages to play through: dates by period, categories, and numbers with few values */
export const playable = (p: DatasetProfile): string[] => p.columns.filter((c) => c.type === "datetime" ? c.uniqueCount > 2 : !c.isPotentialId && c.uniqueCount >= 2 && c.uniqueCount <= 40).map((c) => c.name);

export interface Stages { names: string[]; of: ArrayLike<number> }
export function stagesOf(rows: DataRow[], profile: DatasetProfile, name: string): Stages | null {
  if (name === NONE || !name) return null;
  if (profile.columns.find((c) => c.name === name)?.type !== "datetime") {
    const l = labelsOf(rows, name, 40);
    return { names: l.levels, of: l.codes };
  }
  const t = timesOf(rows, name);
  for (const step of ["hour", "day", "week", "month", "quarter", "year"] as Step[]) {
    const at = Float64Array.from(t, (v) => (Number.isFinite(v) ? startOf(v, step) : NaN));
    const list = [...new Set(at)].filter(Number.isFinite).sort((a, b) => a - b);
    if (list.length > 40) continue;
    const place = new Map(list.map((v, i) => [v, i]));
    return { names: list.map((v) => dateText(v, step)), of: Int32Array.from(at, (v) => place.get(v) ?? -1) };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* The figure                                                          */
/* ------------------------------------------------------------------ */

interface More { /** lighter, for many charts on one page */ plain?: boolean; narrow?: boolean; only?: ((row: number) => boolean) | null }

/** The number columns a chart shows, by which a row can be far off */
export function nearBy(cfg: PlotlyChartConfig): string[] {
  const f = formOf(cfg.chartType);
  return [...([["xCol", f.x], ["yCol", f.y], ["zCol", f.z], ["sizeCol", f.size]] as const).filter(([, slot]) => slot?.[1] === "number").map(([k]) => cfg[k]), ...(f.multi === "number" ? cfg.multiCols.slice(0, cfg.chartType === "pairplot" ? 6 : 9) : [])];
}

const kept = new WeakMap<DataRow[], Map<string, { rows: DataRow[]; index: number[] } | null>>();
/** The rows without those more than four times the middle half's width away from it, in any number the chart shows. null when there are none. */
export function nearRows(rows: DataRow[], cfg: PlotlyChartConfig): { rows: DataRow[]; index: number[] } | null {
  const f = formOf(cfg.chartType);
  if (!f.options?.includes("trim")) return null;
  const columns = nearBy(cfg);
  const known = kept.get(rows) ?? new Map<string, { rows: DataRow[]; index: number[] } | null>();
  kept.set(rows, known);
  const key = columns.join("\0");
  if (known.has(key)) return known.get(key)!;
  const fences = columns.flatMap((c) => {
    const v = numbersOf(rows, c);
    const list = sorted(finite(v));
    const [a, b] = [quantile(list, 0.25), quantile(list, 0.75)];
    return b > a ? [{ v, lo: a - 4 * (b - a), hi: b + 4 * (b - a) }] : [];
  });
  const index: number[] = [];
  for (let i = 0; i < rows.length; i++) if (!fences.some((q) => q.v[i] < q.lo || q.v[i] > q.hi)) index.push(i);
  const out = index.length < rows.length && index.length > 3 ? { rows: index.map((i) => rows[i]), index } : null;
  known.set(key, out);
  return out;
}

/** The figure, with its title apart: the card around the chart shows it */
export function chartSpec(all: DataRow[], profile: DatasetProfile, cfg: PlotlyChartConfig, look: Look, { plain = false, narrow = false, only = null }: More = {}): Spec & { title: string } {
  const flat = formOf(cfg.chartType).group !== "3D";
  const near = cfg.trim ? nearRows(all, cfg) : null;
  const rows = near?.rows ?? all;
  const ask: Ask = {
    rows, profile, cfg, look, plain, narrow, index: near?.index ?? null, only: only && near ? (i) => only(near.index[i]) : only, most: plain ? 1000 : 4000, xLabel: cfg.customXLabel || cfg.xCol || "X", yLabel: cfg.customYLabel || cfg.yCol || "Y", zLabel: cfg.customZLabel || cfg.zCol || "Z",
    base: { margin: flat ? { l: 56, r: 16, t: 12, b: 44 } : { l: 0, r: 0, t: 8, b: 0 } },
  };
  const spec = buildBasic(ask) ?? buildSpace(ask) ?? buildMore(ask);
  const { title, ...layout } = spec.layout as { title?: { text?: string } };
  const far = all.length - rows.length;
  return { ...spec, index: near?.index, ...(far && { note: [spec.note, `${far.toLocaleString("en")} far-off ${far === 1 ? "row" : "rows"} left out`].filter(Boolean).join(". ") }), layout: layout as Partial<Layout>, title: title?.text ?? formOf(cfg.chartType).label };
}

/** A short word for each stage of a play, such as a month or a store */
export const stageText = (s: Stages, i: number | null): string => (i === null ? "All" : s.names[i] ?? nice(i));
