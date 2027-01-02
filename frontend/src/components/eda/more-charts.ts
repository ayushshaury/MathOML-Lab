/** The newer charts of the builder. Each returns a Plotly figure; the builder adds fonts, axes and colours that all share. */
import type { DataRow, DatasetProfile } from "@/lib/math/eda-engine";
import { labelsOf, numbersOf, timesOf } from "@/lib/math/eda-frame";
import { bandwidth, density, finite, histogram, lineFit, medianOf, quantile, sampleIndex, shapeStats, sorted } from "@/lib/math/eda-stats";
import { AGGREGATES, seriesOf, startOf, STEPS, usualStep, type Aggregate, type Step } from "@/lib/math/eda-time";
import { dateText, many, nice } from "./bits";
import type { PlotlyChartConfig } from "./charts";
import { brief, colorsOf, combine, complete, drawn, field, figure, groupsOf, highest, lowest, NONE, nothing, rowText, scaleOf, short, stepOf, typeOf, type Ask, type Group, type Loose, type Spec } from "./chart-kit";
import { along, fade, type Look } from "./plot";

/** Each group as a half-violin, its rows, and its mean with a 95% interval */
export function rainSpec(groups: Group[], value: string, look: Look): { data: Loose[]; layout: Loose } {
  const all = groups.flatMap((g) => g.v);
  const [lo, hi] = [lowest(all), highest(all)];
  const curves = groups.map((g) => density(g.v, 120, 1, [lo - (hi - lo) * 0.04, hi + (hi - lo) * 0.04]));
  const top = Math.max(...curves.flatMap((c) => c.y), 1e-12);
  return {
    data: groups.flatMap((g, k) => {
      const color = look.of(k);
      const s = shapeStats(g.v)!;
      const some = sampleIndex(g.v.length, 350, k + 1);
      return [
        { type: "scatter", mode: "lines", x: [...curves[k].x, ...[...curves[k].x].reverse()], y: [...curves[k].y.map((y) => k + 0.08 + (y / top) * 0.6), ...curves[k].x.map(() => k + 0.08)], fill: "toself", fillcolor: fade(color, 0.22), line: { color, width: 1.5 }, hoverinfo: "skip" },
        { type: "scattergl", mode: "markers", x: some.map((i) => g.v[i]), y: some.map((i) => k - 0.12 - (0.2 * (((Math.sin(i * 78.233) * 43758.5453) % 1) + 1)) / 2), marker: { color: fade(color, 0.4), size: 4 }, hovertemplate: `${g.name}<br>%{x:.4g}<extra></extra>` },
        { type: "scatter", mode: "markers", x: [s.mean], y: [k], error_x: { type: "data", array: [s.ci[1] - s.mean], color: look.ink.strong, thickness: 2, width: groups.length > 6 ? 2.5 : 5 }, marker: { color: look.ink.strong, size: 8, line: { color: look.ink.paper, width: 1.5 } }, hovertemplate: `${g.name}<br>mean ${nice(s.mean)}<br>95% interval ${nice(s.ci[0])} to ${nice(s.ci[1])}<extra></extra>` },
      ];
    }),
    layout: { showlegend: false, xaxis: { title: value }, yaxis: { tickvals: groups.map((_, k) => k), ticktext: groups.map((g) => short(g.name)), range: [-0.5, groups.length - 0.2], showgrid: false, zeroline: false } },
  };
}

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY = 86_400_000;

/** The last year as a calendar. null when there are too few days to make one. */
export function calendarSpec(times: Float64Array, values: Float64Array, how: Aggregate, scale: unknown): { data: Loose[]; layout: Loose } | null {
  const s = seriesOf(times, values, "day", how);
  if (s.times.length < 21 || s.filled.length > s.times.length * 0.5) return null;
  const from = Math.max(s.times.length - 371, 0);
  const gap = new Set(s.filled);
  const monday = (t: number) => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
  const first = monday(s.times[from]);
  const weeks = Math.round((monday(s.times[s.times.length - 1]) - first) / (7 * DAY)) + 1;
  const z = WEEKDAYS.map(() => new Array<number | null>(weeks).fill(null));
  const text = WEEKDAYS.map(() => new Array<string>(weeks).fill(""));
  for (let i = from; i < s.times.length; i++) if (!gap.has(i)) {
    const d = Math.round((s.times[i] - first) / DAY);
    z[d % 7][Math.floor(d / 7)] = s.values[i];
    text[d % 7][Math.floor(d / 7)] = dateText(s.times[i]);
  }
  const known = sorted(z.flat().filter((q): q is number => q !== null));
  return {
    data: [{ type: "heatmap", x: Array.from({ length: weeks }, (_, i) => new Date(first + i * 7 * DAY).toISOString()), y: WEEKDAYS, z, text, zmin: quantile(known, 0.03), zmax: quantile(known, 0.97), colorscale: scale, showscale: false, xgap: 2, ygap: 2, hoverongaps: false, hovertemplate: "%{text}<br>%{z:.5g}<extra></extra>" }],
    layout: { margin: { l: 36, r: 6, t: 4, b: 24 }, yaxis: { autorange: "reversed", showgrid: false }, xaxis: { type: "date", showgrid: false } },
  };
}

const ORDER = Object.keys(STEPS) as Step[];
/** The finest step at which lines hold together: not too many places, and no group that is absent from most of them */
function fittingStep(times: Float64Array, v: Float64Array, l: { codes: ArrayLike<number>; groups: number } | null): Step {
  const own = usualStep(times);
  const can = ORDER.slice(ORDER.indexOf(own));
  return can.find((step) => {
    const seen = Array.from({ length: l?.groups ?? 1 }, () => ({ rows: 0, places: new Set<number>() }));
    const all = new Set<number>();
    for (let i = 0; i < times.length; i++) {
      const g = l ? l.codes[i] : 0;
      if (g < 0 || !Number.isFinite(times[i]) || !Number.isFinite(v[i])) continue;
      const t = startOf(times[i], step);
      seen[g].rows++;
      seen[g].places.add(t);
      all.add(t);
    }
    const rows = seen.reduce((s, q) => s + q.rows, 0);
    return all.size <= (l ? 260 : 800) && seen.every((q) => q.rows < rows * 0.05 || q.places.size > all.size * 0.7);
  }) ?? own;
}

/** The step a line over dates is drawn in. null when its x is not a date. */
export function lineStep(rows: DataRow[], profile: DatasetProfile, cfg: PlotlyChartConfig): Step | null {
  if (typeOf(profile, cfg.xCol) !== "datetime") return null;
  if (cfg.per !== "auto") return cfg.per;
  const l = cfg.colorCol === NONE ? null : labelsOf(rows, cfg.colorCol, 9);
  return fittingStep(timesOf(rows, cfg.xCol), numbersOf(rows, cfg.yCol), l ? { codes: l.codes, groups: l.levels.length } : null);
}

/** A number in order of a date, a number or a category, with the rows at each place combined */
function ordered({ rows, profile, cfg }: Ask): { lines: { name: string; x: (string | number)[]; /** null where a group has no rows */ y: (number | null)[] }[]; date: boolean; per: string | null; /** the width of the steps a number is gathered in, or 0 */ step: number } {
  const how = cfg.aggMethod as Aggregate;
  const v = numbersOf(rows, cfg.yCol);
  const grouped = cfg.colorCol !== "__NONE__";
  const l = grouped ? labelsOf(rows, cfg.colorCol, 9) : null;
  const parts = l ? l.levels.map((name, k) => ({ name, has: (i: number) => l.codes[i] === k })) : [{ name: cfg.yCol, has: () => true }];
  const type = profile.columns.find((c) => c.name === cfg.xCol)?.type;
  if (type === "datetime") {
    const times = timesOf(rows, cfg.xCol);
    const step = lineStep(rows, profile, cfg)!;
    return {
      date: true, step: 0, per: STEPS[step].toLowerCase(), lines: parts.map((p) => {
        const s = seriesOf(times.map((t, i) => (p.has(i) ? t : NaN)), v, step, how);
        const gap = new Set(s.filled);
        return { name: p.name, x: s.times.map((t) => new Date(t).toISOString()), y: s.values.map((q, i) => (gap.has(i) && how !== "count" ? null : q)) };
      }),
    };
  }
  const number = type === "numerical";
  const wide = stepOf(profile, cfg.xCol);
  const places = (v: number) => Number(((Math.floor(v / wide + 1e-9) + 0.5) * wide).toPrecision(12));
  const at = number ? (wide ? numbersOf(rows, cfg.xCol).map(places) : numbersOf(rows, cfg.xCol)) : null;
  return {
    date: false, per: null, step: wide, lines: parts.map((p) => {
      const found = new Map<string | number, number[]>();
      for (let i = 0; i < rows.length; i++) {
        const x = at ? at[i] : rows[i][cfg.xCol] === null || rows[i][cfg.xCol] === undefined ? NaN : String(rows[i][cfg.xCol]);
        if (!p.has(i) || (typeof x === "number" && !Number.isFinite(x)) || !Number.isFinite(v[i])) continue;
        const list = found.get(x);
        if (list) list.push(v[i]);
        else found.set(x, [v[i]]);
      }
      const keys = [...found.keys()].sort((a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true })));
      return { name: p.name, x: keys, y: keys.map((k) => combine(found.get(k)!, how)) };
    }),
  };
}

/** How many rows have each pair of categories */
function crossed(rows: DataRow[], a: string, b: string, most = 16) {
  const [p, q] = [labelsOf(rows, a, most), labelsOf(rows, b, 9)];
  const table = p.levels.map(() => q.levels.map(() => 0));
  for (let i = 0; i < rows.length; i++) if (p.codes[i] >= 0 && q.codes[i] >= 0) table[p.codes[i]][q.codes[i]]++;
  return { a: p.levels, b: q.levels, table, sums: table.map((r) => r.reduce((x, y) => x + y, 0)) };
}

const CYCLES = {
  weekday: { names: WEEKDAYS, of: (d: Date) => (d.getUTCDay() + 6) % 7, each: "weekday" },
  month: { names: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], of: (d: Date) => d.getUTCMonth(), each: "month" },
  hour: { names: Array.from({ length: 24 }, (_, i) => `${i}:00`), of: (d: Date) => d.getUTCHours(), each: "hour" },
};

export function buildMore(ask: Ask): Spec {
  const { rows, profile, cfg, look, xLabel, yLabel, base } = ask;
  const [blue, rose, amber] = look.series;
  const grouped = cfg.colorCol !== "__NONE__";
  const title = (text: string) => cfg.customTitle || text;
  const how = AGGREGATES[cfg.aggMethod as Aggregate];
  const n = (v: number) => v.toLocaleString("en");
  const medians = (groups: Group[]) => groups.map((g) => ({ name: g.name, m: medianOf(g.v) })).sort((a, b) => b.m - a.m);
  const ends = (groups: Group[]) => { const m = medians(groups); return m.length > 1 ? `Highest median: ${m[0].name}, ${nice(m[0].m)}. Lowest: ${m[m.length - 1].name}, ${nice(m[m.length - 1].m)}` : undefined; };

  switch (cfg.chartType) {
    case "ecdf": {
      const groups = groupsOf(rows, cfg.xCol, cfg.colorCol);
      if (!groups.length) return nothing(ask, `${xLabel} has no numbers.`);
      return figure(groups.map((g, k) => {
        const list = sorted(g.v);
        const at = sampleIndex(list.length, 1500);
        return { type: "scatter", mode: "lines", name: g.name, x: at.map((i) => list[i]), y: at.map((i) => (i + 1) / list.length), line: { color: look.of(k), width: 2.2, shape: "hv" }, ...(groups.length === 1 && { fill: "tozeroy", fillcolor: fade(blue, 0.07) }), hovertemplate: `${grouped ? `${g.name}<br>` : ""}%{y:.1%} at most %{x:.4g}<extra></extra>` };
      }), { ...base, showlegend: grouped, xaxis: { title: xLabel }, yaxis: { title: "Share of rows", tickformat: ".0%", range: [0, 1.02] }, shapes: [0.25, 0.5, 0.75].map((q) => ({ type: "line", x0: 0, x1: 1, xref: "paper", y0: q, y1: q, line: { color: look.ink.line(0.16), width: 1, dash: "3px,3px" } })) }, title(`Cumulative distribution of ${xLabel}${grouped ? ` by ${cfg.colorCol}` : ""}`), { note: groups.length > 1 ? ends(groups) : (() => { const s = shapeStats(groups[0].v)!; return `A quarter of the rows are below ${nice(s.q1)}, half below ${nice(s.median)}, three quarters below ${nice(s.q3)}`; })() });
    }

    case "raincloud": {
      const groups = groupsOf(rows, cfg.xCol, cfg.colorCol);
      if (!groups.length) return nothing(ask, `${xLabel} has no numbers.`);
      const r = rainSpec(groups, xLabel, look);
      return figure(r.data, { ...base, ...r.layout }, title(`${xLabel} by ${cfg.colorCol}`), { note: ends(groups) });
    }

    case "ridgeline": {
      const groups = groupsOf(rows, cfg.xCol, cfg.colorCol).filter((g) => g.v.length > 2).sort((a, b) => medianOf(a.v) - medianOf(b.v));
      if (!groups.length) return nothing(ask, "No group has three values or more.");
      const all = groups.flatMap((g) => g.v);
      const pad = bandwidth(all) * 2;
      const curves = groups.map((g) => density(g.v, 160, cfg.kdeBandwidth, [lowest(all) - pad, highest(all) + pad]));
      const top = Math.max(...curves.flatMap((c) => c.y), 1e-12);
      const colors = colorsOf(ask);
      const middle = groups.map((g) => medianOf(g.v));
      const [lo, hi] = [lowest(middle), highest(middle)];
      // Drawn from the top down, so each curve stands in front of the one above it
      const data = groups.map((g, k) => {
        const c = curves[k];
        return { type: "scatter", mode: "lines", x: [...c.x, ...[...c.x].reverse()], y: [...c.y.map((y) => k + (y / top) * 1.7), ...c.x.map(() => k)], fill: "toself", fillcolor: fade(along(colors, 0.3 + (0.6 * (middle[k] - lo)) / (hi - lo || 1)).replace("rgb(", "rgba(").replace(")", ",1)"), 0.8), line: { color: look.ink.paper, width: 1.8 }, hoverinfo: "skip" };
      }).reverse();
      return figure([...data, { type: "scatter", mode: "markers", x: middle, y: groups.map((_, k) => k + 0.06), marker: { color: look.ink.strong, size: 9, symbol: "line-ns-open", line: { width: 2 } }, text: groups.map((g) => g.name), hovertemplate: "%{text}<br>median %{x:.4g}<extra></extra>" }],
        { ...base, showlegend: false, xaxis: { title: xLabel }, yaxis: { tickvals: groups.map((_, k) => k), ticktext: groups.map((g) => short(g.name)), range: [-0.15, groups.length + 0.9], showgrid: false, zeroline: false } }, title(`${xLabel} by ${cfg.colorCol}`), { note: ends(groups) });
    }

    case "strip": {
      const groups = groupsOf(rows, cfg.xCol, cfg.colorCol).map((g) => ({ ...g, v: cfg.logX ? g.v.filter((q) => q > 0) : g.v })).filter((g) => g.v.length);
      if (!groups.length) return nothing(ask, `${xLabel} has no numbers to draw.`);
      return figure([
        ...groups.map((g, k) => {
          const v = sampleIndex(g.v.length, ask.plain ? 250 : 900, k + 1).map((i) => g.v[i]);
          // As wide as the values are crowded, so the outline is the distribution
          const d = density(cfg.logX ? v.map(Math.log10) : v, 90);
          const top = Math.max(...d.y, 1e-12);
          const wide = (q: number) => (d.x.length ? d.y[Math.min(Math.max(Math.round(((q - d.x[0]) / (d.x[89] - d.x[0])) * 89), 0), 89)] / top : 0.4);
          return { type: ask.plain || v.length * groups.length < 1200 ? "scatter" : "scattergl", mode: "markers", x: v.map((q, i) => k + (((Math.sin((i + 1) * 12.9898) * 43758.5453) % 1)) * 0.38 * wide(cfg.logX ? Math.log10(q) : q)), y: v, marker: { color: fade(look.of(k), 0.55), size: cfg.markerSize }, hovertemplate: `${g.name}<br>%{y:.4g}<extra></extra>` };
        }),
        { type: "scatter", mode: "lines", x: groups.flatMap((_, k) => [k - 0.3, k + 0.3, null]), y: groups.flatMap((g) => [medianOf(g.v), medianOf(g.v), null]), line: { color: look.ink.strong, width: 2.6 }, hovertemplate: "median %{y:.4g}<extra></extra>" },
      ], { ...base, showlegend: false, xaxis: { title: cfg.colorCol, tickvals: groups.map((_, k) => k), ticktext: groups.map((g) => short(g.name)), showgrid: false, zeroline: false, range: [-0.5, groups.length - 0.5] }, yaxis: { title: xLabel, ...(cfg.logX && { type: "log" }) } }, title(`${xLabel} by ${cfg.colorCol}`), { note: ends(groups) });
    }

    case "joint": {
      const { at, all } = complete(ask, [cfg.xCol, cfg.yCol], ask.plain ? 900 : 4000);
      if (at.length < 5) return nothing(ask, "Too few rows have both numbers.");
      const [a, b] = [numbersOf(rows, cfg.xCol), numbersOf(rows, cfg.yCol)];
      const [x, y] = [at.map((i) => a[i]), at.map((i) => b[i])];
      const some = sampleIndex(at.length, 2000);
      const f = field(some.map((i) => x[i]), some.map((i) => y[i]), 0.9, 64);
      const edge = { showticklabels: false, showgrid: false, zeroline: false };
      const [hx, hy] = [histogram(x, 44), histogram(y, 44)];
      const mid = (h: typeof hx) => h.counts.map((_, i) => h.from + (i + 0.5) * h.step);
      const line = lineFit(x, y);
      return figure([
        { type: ask.plain || at.length < 1200 ? "scatter" : "scattergl", mode: "markers", x, y, customdata: at, text: rowText(ask, at, [cfg.xCol, cfg.yCol]), marker: { color: fade(blue, at.length > 1500 ? 0.3 : 0.5), size: cfg.markerSize }, hovertemplate: "%{text}<extra></extra>" },
        { type: "contour", x: f.x, y: f.y, z: f.z, ncontours: 9, contours: { coloring: "none" }, line: { color: fade(look.ink.strong, 0.7), width: 1.2, smoothing: 1.2 }, showscale: false, hoverinfo: "skip" },
        { type: "bar", x: mid(hx), y: hx.counts, width: hx.step, yaxis: "y2", marker: { color: fade(blue, 0.45), line: { color: look.ink.paper, width: 0.6 } }, hovertemplate: "%{x:.4g}: %{y} rows<extra></extra>" },
        { type: "bar", orientation: "h", y: mid(hy), x: hy.counts, width: hy.step, xaxis: "x2", marker: { color: fade(blue, 0.45), line: { color: look.ink.paper, width: 0.6 } }, hovertemplate: "%{y:.4g}: %{x} rows<extra></extra>" },
      ], { ...base, showlegend: false, bargap: 0, xaxis: { title: xLabel, domain: [0, 0.84] }, yaxis: { title: yLabel, domain: [0, 0.82] }, xaxis2: { ...edge, domain: [0.86, 1] }, yaxis2: { ...edge, domain: [0.85, 1] } }, title(`${yLabel} and ${xLabel} together`), { note: `${line ? `Pearson r ${nice(Math.sign(line.slope) * Math.sqrt(line.r2), 2)}. ` : ""}${drawn(at, all)}` });
    }

    case "hexbin": {
      const [a, b] = [numbersOf(rows, cfg.xCol), numbersOf(rows, cfg.yCol)];
      const { at } = complete(ask, [cfg.xCol, cfg.yCol], Infinity);
      const [x0, x1, y0, y1] = [lowest(at.map((i) => a[i])), highest(at.map((i) => a[i])), lowest(at.map((i) => b[i])), highest(at.map((i) => b[i]))];
      if (!(x1 > x0 && y1 > y0)) return nothing(ask, "Both columns need at least two different values.");
      const across = Math.max(cfg.bins, 6);
      const wide = (x1 - x0) / across;
      const tall = ((y1 - y0) / across) * 1.7 * 0.75; // from one row of hexagons to the next
      const cells = new Map<string, { q: number; r: number; n: number }>();
      for (const i of at) {
        // The nearer centre of the two interleaved grids
        const [u, v] = [(a[i] - x0) / wide, (b[i] - y0) / tall];
        let best = { q: 0, r: 0, d: Infinity };
        for (const r of [Math.floor(v), Math.floor(v) + 1]) {
          const shift = r & 1 ? 0.5 : 0;
          const q = Math.round(u - shift);
          const d = (u - shift - q) ** 2 + 0.75 * (v - r) ** 2;
          if (d < best.d) best = { q, r, d };
        }
        const key = `${best.q},${best.r}`;
        const cell = cells.get(key);
        if (cell) cell.n++;
        else cells.set(key, { q: best.q, r: best.r, n: 1 });
      }
      const list = [...cells.values()];
      const top = Math.max(...list.map((c) => c.n));
      const LEVELS = 12;
      const levels = Array.from({ length: LEVELS }, () => ({ x: [] as (number | null)[], y: [] as (number | null)[] }));
      const centre = (c: { q: number; r: number }) => [x0 + (c.q + (c.r & 1 ? 0.5 : 0)) * wide, y0 + c.r * tall] as const;
      for (const c of list) {
        const k = Math.min(Math.floor(Math.sqrt(c.n / top) * LEVELS), LEVELS - 1); // by the root, so thin places still show
        const [cx, cy] = centre(c);
        for (const [dx, dy] of [[0.5, 1 / 3], [0, 2 / 3], [-0.5, 1 / 3], [-0.5, -1 / 3], [0, -2 / 3], [0.5, -1 / 3], [0.5, 1 / 3]]) {
          levels[k].x.push(cx + dx * wide);
          levels[k].y.push(cy + dy * tall);
        }
        levels[k].x.push(null);
        levels[k].y.push(null);
      }
      const colors = colorsOf(ask);
      const ticks = [1, top / 4, top / 2, top].map(Math.round).filter((v, i, all) => v > 0 && all.indexOf(v) === i);
      return figure([
        ...levels.flatMap((l, k) => (l.x.length ? [{ type: "scatter", mode: "lines", x: l.x, y: l.y, fill: "toself", fillcolor: along(colors, 0.1 + (0.9 * k) / (LEVELS - 1)), line: { width: 0.8, color: look.ink.paper }, hoverinfo: "skip" }] : [])),
        // One see-through layer of markers carries the counts and the colour bar
        { type: "scatter", mode: "markers", x: list.map((c) => centre(c)[0]), y: list.map((c) => centre(c)[1]), text: list.map((c) => `${n(c.n)} ${c.n === 1 ? "row" : "rows"}`), marker: { size: 15, opacity: 0, color: list.map((c) => Math.sqrt(c.n)), cmin: 0, cmax: Math.sqrt(top), colorscale: scaleOf(ask), showscale: true, colorbar: { title: { text: "Rows", font: { size: 11, color: look.soft }, side: "right" }, thickness: 10, len: 0.8, outlinewidth: 0, tickfont: { size: 10, color: look.soft }, tickvals: ticks.map(Math.sqrt), ticktext: ticks.map(n) } }, hovertemplate: "%{text}<extra></extra>" },
      ], { ...base, showlegend: false, xaxis: { title: xLabel, zeroline: false }, yaxis: { title: yLabel, zeroline: false } }, title(`${yLabel} against ${xLabel}, counted in cells`), { note: `${n(at.length)} rows in ${n(list.length)} cells, up to ${n(top)} in one` });
    }

    case "facets": {
      const l = labelsOf(rows, cfg.colorCol, 9);
      const [a, b] = [numbersOf(rows, cfg.xCol), numbersOf(rows, cfg.yCol)];
      const across = ask.narrow ? Math.min(l.levels.length, 2) : l.levels.length === 4 ? 2 : Math.min(l.levels.length, 3);
      const down = Math.ceil(l.levels.length / across);
      const layout: Loose = { ...base, showlegend: false, margin: { l: 56, r: 14, t: 22, b: 44 }, annotations: [] as Loose[] };
      const has = Array.from(l.codes.keys()).filter((i) => l.codes[i] >= 0 && Number.isFinite(a[i]) && Number.isFinite(b[i]));
      const all = sampleIndex(has.length, 500).map((i) => has[i]);
      const slopes: { name: string; r: number }[] = [];
      const data = l.levels.flatMap((name, k) => {
        const [c, r] = [k % across, Math.floor(k / across)];
        const id = k ? String(k + 1) : "";
        const [x0, x1, y1, y0] = [(c + 0.02) / across, (c + 0.97) / across, 1 - (r + 0.1) / down, 1 - (r + 0.9) / down];
        layout[`xaxis${id}`] = { domain: [x0, x1], anchor: `y${id}`, ...(k && { matches: "x" }), nticks: 5, showticklabels: k + across >= l.levels.length, ...(k + across >= l.levels.length && { title: short(xLabel, Math.floor((ask.narrow ? 44 : 108) / across)) }) };
        layout[`yaxis${id}`] = { domain: [y0, y1], anchor: `x${id}`, ...(k && { matches: "y" }), nticks: 5, showticklabels: c === 0, ...(c === 0 && { title: short(yLabel, Math.max(Math.floor(54 / down), 14)) }) };
        const mine = has.filter((i) => l.codes[i] === k);
        const some = sampleIndex(mine.length, ask.plain ? 200 : 900).map((i) => mine[i]);
        const line = lineFit(mine.map((i) => a[i]), mine.map((i) => b[i]));
        const rho = line ? Math.sign(line.slope) * Math.sqrt(line.r2) : NaN;
        if (line) slopes.push({ name, r: rho });
        (layout.annotations as Loose[]).push({ text: `<b>${short(name, 24)}</b>${line ? `  r ${nice(rho, 2)}` : ""}`, x: x0, y: y1, xref: "paper", yref: "paper", xanchor: "left", yanchor: "bottom", showarrow: false, font: { size: 11.5, color: look.ink.strong } });
        const on = { xaxis: `x${id}`, yaxis: `y${id}` };
        return [
          // All rows in grey behind, to compare each group with
          { type: "scatter", mode: "markers", x: all.map((i) => a[i]), y: all.map((i) => b[i]), marker: { color: fade(look.soft, 0.13), size: 3.5 }, hoverinfo: "skip", ...on },
          { type: ask.plain || some.length * l.levels.length < 1500 ? "scatter" : "scattergl", mode: "markers", x: some.map((i) => a[i]), y: some.map((i) => b[i]), customdata: some, text: rowText(ask, some, [cfg.xCol, cfg.yCol, cfg.colorCol]), marker: { color: fade(look.of(k), 0.6), size: Math.max(cfg.markerSize - 1, 3) }, hovertemplate: "%{text}<extra></extra>", ...on },
          ...(line ? [{ type: "scatter", mode: "lines", x: line.x, y: line.y, line: { color: look.ink.strong, width: 1.8 }, hovertemplate: `R² ${line.r2.toFixed(2)}, slope ${nice(line.slope, 3)}<extra></extra>`, ...on }] : []),
        ];
      });
      const best = slopes.sort((p, q) => Math.abs(q.r) - Math.abs(p.r));
      return figure(data, layout, title(`${yLabel} against ${xLabel}, for each ${cfg.colorCol}`), { note: best.length > 1 ? `The link is strongest in ${best[0].name}, r ${nice(best[0].r, 2)}, and weakest in ${best[best.length - 1].name}, r ${nice(best[best.length - 1].r, 2)}. Grey dots are all rows` : undefined });
    }

    case "bar": {
      const count = cfg.aggMethod === "count";
      const l = labelsOf(rows, cfg.xCol, 25);
      const v = count ? null : numbersOf(rows, cfg.yCol);
      const s = grouped && cfg.colorCol !== cfg.xCol ? labelsOf(rows, cfg.colorCol, 9) : null;
      const cells = l.levels.map(() => (s?.levels ?? [""]).map((): number[] => []));
      for (let i = 0; i < rows.length; i++) {
        const g = s ? s.codes[i] : 0;
        if (l.codes[i] >= 0 && g >= 0 && (!v || Number.isFinite(v[i]))) cells[l.codes[i]][g].push(v ? v[i] : 1);
      }
      const whole = cells.map((c) => combine(c.flat(), cfg.aggMethod as Aggregate));
      const order = l.levels.map((_, k) => k).filter((k) => Number.isFinite(whole[k]));
      if (!order.length) return nothing(ask, "No row has a value in both columns.");
      const numbers = l.levels.every((q) => q !== "" && Number.isFinite(Number(q)));
      const ranked = [...order].sort((x, y) => whole[y] - whole[x]);
      if (!numbers) order.sort((x, y) => whole[y] - whole[x]);
      const few = order.length * (s?.levels.length ?? 1) <= 30;
      const data = (s?.levels ?? [yLabel]).map((name, g) => {
        const y = order.map((k) => combine(cells[k][g], cfg.aggMethod as Aggregate));
        const reach = order.map((k) => { const q = shapeStats(cells[k][g]); return q && q.n > 2 ? q.ci[1] - q.mean : 0; });
        return { type: "bar", name, x: order.map((k) => l.levels[k]), y: y.map((q) => (Number.isFinite(q) ? q : null)), marker: { color: s ? look.of(g) : fade(blue, 0.85), cornerradius: 5 }, customdata: order.map((k) => n(cells[k][g].length)), ...(cfg.aggMethod === "mean" ? { error_y: { type: "data", array: reach, color: look.ink.strong, thickness: 1.3, width: 3.5 } } : few && { text: y.map((q) => nice(q, 3)), textposition: "outside", textfont: { size: 10.5, color: look.soft }, cliponaxis: false }), hovertemplate: `%{x}${s ? `, ${name}` : ""}<br>%{y:,.5~g}${count ? " rows" : " from %{customdata} rows"}<extra></extra>` };
      });
      const [hi, lo] = [ranked[0], ranked[ranked.length - 1]];
      return figure(data, { ...base, showlegend: Boolean(s), barmode: "group", bargap: 0.26, bargroupgap: 0.06, xaxis: { title: xLabel, type: "category" }, yaxis: { title: count ? "Rows" : `${how} of ${yLabel}` } }, title(count ? `Rows for each ${xLabel}` : `${how} of ${yLabel} by ${xLabel}${s ? ` and ${cfg.colorCol}` : ""}`), { note: `${ranked.length > 1 ? `Highest: ${l.levels[hi]}, ${nice(whole[hi])}. Lowest: ${l.levels[lo]}, ${nice(whole[lo])}` : ""}${cfg.aggMethod === "mean" ? ". Lines show 95% intervals" : ""}` });
    }

    case "pareto": {
      const count = cfg.aggMethod === "count";
      const l = labelsOf(rows, cfg.xCol, 25);
      const v = count ? null : numbersOf(rows, cfg.yCol);
      const sums = l.levels.map(() => 0);
      for (let i = 0; i < rows.length; i++) if (l.codes[i] >= 0 && (!v || Number.isFinite(v[i]))) sums[l.codes[i]] += v ? v[i] : 1;
      if (sums.some((s) => s < 0)) return nothing(ask, `${yLabel} has negative totals, so its shares don't add up to a whole.`);
      const all = sums.reduce((a, b) => a + b, 0) || 1;
      const order = sums.map((_, k) => k).sort((a, b) => sums[b] - sums[a]);
      let run = 0;
      const total = order.map((k) => (run += sums[k] / all));
      const enough = total.findIndex((t) => t >= 0.8) + 1;
      const x = order.map((k) => l.levels[k]);
      return figure([
        { type: "bar", x, y: order.map((k) => sums[k] / all), marker: { color: order.map((_, i) => fade(blue, i < enough ? 0.9 : 0.35)), cornerradius: 5 }, customdata: order.map((k) => sums[k]), hovertemplate: "%{x}: %{y:.1%}<br>%{customdata:,.5~g}<extra></extra>" },
        { type: "scatter", mode: "lines+markers", x, y: total, line: { color: amber, width: 2.2 }, marker: { size: 6 }, hovertemplate: "Up to %{x}: %{y:.1%}<extra></extra>" },
      ], { ...base, showlegend: false, bargap: 0.24, xaxis: { title: xLabel, type: "category" }, yaxis: { title: count ? "Share of rows" : `Share of all ${yLabel}`, tickformat: ".0%", range: [0, 1.04] }, shapes: [{ type: "line", x0: 0, x1: 1, xref: "paper", y0: 0.8, y1: 0.8, line: { color: look.soft, width: 1, dash: "4px,3px" } }] },
      title(`Which ${xLabel} makes up most of ${count ? "the rows" : yLabel}?`), { note: `${enough} of ${order.length} make up 80%. The line adds them up from the left` });
    }

    case "stacked":
    case "mosaic": {
      const c = crossed(rows, cfg.xCol, cfg.colorCol);
      const use = c.a.map((_, i) => i).filter((i) => c.sums[i]);
      const all = use.reduce((s, i) => s + c.sums[i], 0) || 1;
      const mosaic = cfg.chartType === "mosaic";
      let run = 0;
      const from = use.map((i) => (run += c.sums[i] / all) - c.sums[i] / all);
      const wide = use.map((i) => c.sums[i] / all);
      const data = c.b.map((name, g) => ({
        type: "bar", name, y: use.map((i) => c.table[i][g] / c.sums[i]), ...(mosaic ? { x: from, width: wide.map((w) => Math.max(w - 0.004, 0.001)), offset: 0 } : { x: use.map((i) => c.a[i]) }),
        marker: { color: look.of(g), line: { color: look.ink.paper, width: 1.4 } }, customdata: use.map((i) => [c.a[i], n(c.table[i][g]), n(c.sums[i])]), text: use.map((i, k) => (c.table[i][g] / c.sums[i] > 0.07 && (!mosaic || wide[k] > 0.045) ? `${Math.round((100 * c.table[i][g]) / c.sums[i])}%` : "")), textposition: "inside", insidetextanchor: "middle", textangle: 0, textfont: { size: 10.5, color: "#ffffff" },
        hovertemplate: `%{customdata[0]}, ${name}<br>%{y:.1%}: %{customdata[1]} of %{customdata[2]} rows<extra></extra>`,
      }));
      // The level whose share differs most from one category to the next. In a handful of rows, any share can occur.
      const large = use.filter((i) => c.sums[i] >= Math.max(10, all * 0.02));
      const spread = c.b.map((name, g) => { const q = large.map((i) => c.table[i][g] / c.sums[i]); return { name, lo: lowest(q), hi: highest(q) }; }).sort((p, q) => q.hi - q.lo - (p.hi - p.lo))[0];
      const between = large.length < use.length ? "between the larger groups" : `from one ${xLabel} to the next`;
      return figure(data, { ...base, showlegend: true, barmode: "stack", bargap: mosaic ? 0 : 0.22, xaxis: mosaic ? { title: `${xLabel}, width by rows`, tickvals: use.map((_, k) => from[k] + wide[k] / 2), ticktext: use.map((i, k) => (wide[k] > 0.03 ? short(c.a[i], 12) : "")), range: [0, 1], showgrid: false, zeroline: false } : { title: xLabel, type: "category" }, yaxis: { title: `Share of ${cfg.colorCol}`, tickformat: ".0%", range: [0, 1] } }, title(`${cfg.colorCol} within each ${xLabel}`), { note: large.length < 2 || !spread ? undefined : spread.hi - spread.lo < 0.03 ? `The shares hardly differ ${between}` : `${spread.name} varies most ${between}, from ${(spread.lo * 100).toFixed(0)}% to ${(spread.hi * 100).toFixed(0)}%` });
    }

    case "radar": {
      const l = labelsOf(rows, cfg.colorCol, 7);
      const names = cfg.multiCols.slice(0, 9);
      if (names.length < 3) return nothing(ask, "Choose at least three number columns.");
      const columns = names.map((c) => {
        const v = numbersOf(rows, c);
        const list = sorted(finite(v));
        return { v, lo: quantile(list, 0.05), hi: quantile(list, 0.95) };
      });
      const data = l.levels.map((name, g) => {
        const means = columns.map(({ v }) => combine(Array.from(v).filter((q, i) => l.codes[i] === g && Number.isFinite(q)), "mean"));
        const r = means.map((m, j) => Math.min(Math.max((m - columns[j].lo) / (columns[j].hi - columns[j].lo || 1), 0), 1));
        return { type: "scatterpolar", name, r: [...r, r[0]], theta: [...names, names[0]].map((c) => short(c)), customdata: [...means, means[0]], fill: "toself", fillcolor: fade(look.of(g), 0.1), line: { color: look.of(g), width: 2.2 }, hovertemplate: `${name}<br>%{theta}: %{customdata:.4g} on average<extra></extra>` };
      });
      const top = Math.max(...data.flatMap((d) => d.r.filter(Number.isFinite)), 0.1);
      const line = { gridcolor: look.ink.line(0.1), linecolor: look.ink.line(0.1), tickfont: { size: 11.5, color: look.ink.strong }, ticks: "" };
      return figure(data, { ...base, showlegend: true, margin: { l: 60, r: 60, t: 34, b: 34 }, polar: { bgcolor: "rgba(0,0,0,0)", radialaxis: { ...line, range: [0, Math.min(top * 1.1, 1)], showticklabels: false, showline: false }, angularaxis: line } }, title(`Average profile of each ${cfg.colorCol}`), { note: "From the 5th percentile of each column in the middle to the 95th at the edge" });
    }

    case "sankey": {
      const names = cfg.multiCols.slice(0, 5);
      const stages = names.map((c) => labelsOf(rows, c, 9));
      const start = stages.map((_, i) => stages.slice(0, i).reduce((s, l) => s + l.levels.length, 0));
      const links = stages.slice(1).flatMap((to, i) => {
        const from = stages[i];
        const t = from.levels.map(() => to.levels.map(() => 0));
        for (let r = 0; r < rows.length; r++) if (from.codes[r] >= 0 && to.codes[r] >= 0) t[from.codes[r]][to.codes[r]]++;
        return t.flatMap((row, a) => row.flatMap((value, b) => (value ? [{ source: start[i] + a, target: start[i + 1] + b, value, color: fade(look.of(a), 0.26) }] : [])));
      });
      const best = links.reduce((a, b) => (b.value > a.value ? b : a), links[0]);
      const label = stages.flatMap((l) => l.levels);
      return figure([{
        type: "sankey", arrangement: "snap", textfont: { size: 11.5, color: look.ink.strong }, node: { label: label.map((c) => short(c, 22)), color: stages.flatMap((l) => l.levels.map((_, k) => look.of(k))), pad: 16, thickness: 14, line: { width: 0 }, customdata: stages.flatMap((l, i) => l.levels.map(() => names[i])), hovertemplate: "%{customdata}: %{label}<br>%{value:,} rows<extra></extra>" },
        link: { source: links.map((k) => k.source), target: links.map((k) => k.target), value: links.map((k) => k.value), color: links.map((k) => k.color), hovertemplate: "%{source.label} to %{target.label}<br>%{value:,} rows<extra></extra>" },
      }], { ...base, margin: { l: 10, r: 10, t: 30, b: 18 }, annotations: names.map((c, i) => ({ text: `<b>${short(c)}</b>`, x: i / (names.length - 1), y: 1.02, xref: "paper", yref: "paper", xanchor: i === 0 ? "left" : i === names.length - 1 ? "right" : "center", yanchor: "bottom", showarrow: false, font: { size: 11.5, color: look.soft } })) }, title(`From ${names.join(" to ")}`), { note: best && `The largest flow is ${label[best.source]} to ${label[best.target]} with ${n(best.value)} rows` });
    }

    case "parcats": {
      const names = cfg.multiCols.slice(0, 6);
      const stages = names.map((c) => labelsOf(rows, c, 9));
      const paths = new Map<string, number>();
      for (let r = 0; r < rows.length; r++) if (stages.every((l) => l.codes[r] >= 0)) {
        const key = stages.map((l) => l.codes[r]).join(",");
        paths.set(key, (paths.get(key) ?? 0) + 1);
      }
      const list = [...paths].map(([k, c]) => ({ at: k.split(",").map(Number), n: c })).sort((a, b) => b.n - a.n);
      if (!list.length) return nothing(ask, "No row has a value in all of these columns.");
      const first = stages[0].levels.length;
      return figure([{
        type: "parcats", dimensions: brief(names, ask.narrow ? 14 : 26).map((label, j) => ({ label, values: list.map((p) => stages[j].levels[p.at[j]]), categoryorder: "array", categoryarray: stages[j].levels })), counts: list.map((p) => p.n), labelfont: { size: 12, color: look.ink.strong }, tickfont: { size: 11, color: look.ink.strong },
        line: { color: list.map((p) => p.at[0]), cmin: 0, cmax: Math.max(first - 1, 1), colorscale: first < 2 ? [[0, blue], [1, blue]] : stages[0].levels.map((_, k) => [k / (first - 1), look.of(k)]), shape: "hspline" }, hoverinfo: "count+probability",
      }], { ...base, margin: { l: 40, r: 60, t: 34, b: 18 } }, title(`Combinations of ${names.join(", ")}`), { note: `${n(list.length)} combinations occur. The most common is ${list[0].at.map((c, j) => stages[j].levels[c]).join(", ")} with ${n(list[0].n)} rows` });
    }

    case "line": {
      const { lines, date, per, step } = ordered(ask);
      const long = Math.max(...lines.map((l) => l.x.length));
      if (!long) return nothing(ask, "No row has a value in both columns.");
      const one = lines.length === 1 ? lines[0] : null;
      const best = one ? one.y.reduce<number>((b, y, i) => (y !== null && (one.y[b] === null || y > one.y[b]!) ? i : b), 0) : 0;
      // A dotted line leads over places where a group has no rows
      const bridges = lines.flatMap((l, k) => (l.y.some((y) => y === null) ? [{ type: "scatter", mode: "lines", x: l.x, y: l.y, connectgaps: true, line: { color: fade(look.of(k), 0.55), width: 1.3, dash: "2px,3px" }, hoverinfo: "skip", showlegend: false }] : []));
      return figure([...bridges, ...lines.map((l, k) => ({ type: "scatter", mode: long > 60 ? "lines" : "lines+markers", name: l.name, x: l.x, y: l.y, line: { color: look.of(k), width: long > 200 ? 1.5 : 2.2 }, marker: { size: 6 }, ...(one && { fill: "tozeroy", fillcolor: fade(blue, cfg.logY ? 0 : 0.06) }), hovertemplate: `${lines.length > 1 ? `${l.name}<br>` : ""}${date ? "%{x|%d %b %Y}" : "%{x}"}: %{y:,.5~g}<extra></extra>` }))],
        { ...base, showlegend: lines.length > 1, xaxis: { title: date ? "" : xLabel, ...(date && { type: "date" }) }, yaxis: { title: `${how} of ${yLabel}`, ...(cfg.logY && { type: "log" }), ...(one && { autorange: true, rangemode: "normal" }) } }, title(`${how} of ${yLabel} ${per ? `per ${per}` : `by ${xLabel}`}`), { note: [(one && one.y[best] !== null ? `Highest ${nice(one.y[best]!)} ${date ? `on ${dateText(Date.parse(String(one.x[best])))}` : `at ${one.x[best]}`}` : lines.length > 1 ? (() => { const m = lines.map((l) => ({ name: l.name, m: combine(l.y.filter((q): q is number => q !== null), "mean") })).sort((a, b) => b.m - a.m); return `Highest on average: ${m[0].name}, ${nice(m[0].m)}. Lowest: ${m[m.length - 1].name}, ${nice(m[m.length - 1].m)}`; })() : undefined), step && `${xLabel} is gathered in steps of ${nice(step)}`, bridges.length && "Dotted where there are no rows"].filter(Boolean).join(". ") || undefined });
    }

    case "area": {
      const { lines, date, per } = ordered(ask);
      // No rows add nothing to a sum, but they don't make an average 0
      const adds = cfg.aggMethod === "sum" || cfg.aggMethod === "count";
      if (lines.some((l) => l.y.some((y) => y !== null && y < 0))) return nothing(ask, `${yLabel} has negative values, which can't be stacked.`);
      // Every layer needs a value at every place
      const places = [...new Set(lines.flatMap((l) => l.x))].sort((a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true })));
      const sums = lines.map((l) => l.y.reduce<number>((s, y) => s + (y ?? 0), 0));
      const all = sums.reduce((a, b) => a + b, 0) || 1;
      const best = sums.indexOf(Math.max(...sums));
      return figure(lines.map((l, k) => {
        const of = new Map(l.x.map((x, i) => [x, l.y[i]]));
        const at = adds ? places : places.filter((p) => typeof of.get(p) === "number");
        return { type: "scatter", mode: "lines", stackgroup: "one", stackgaps: adds ? "infer zero" : "interpolate", name: l.name, x: at, y: at.map((p) => of.get(p) ?? 0), line: { color: look.of(k), width: 0.8 }, fillcolor: fade(look.of(k), 0.6), hovertemplate: `${l.name}<br>${date ? "%{x|%d %b %Y}" : "%{x}"}: %{y:,.5~g}<extra></extra>` };
      }), { ...base, showlegend: true, xaxis: { title: date ? "" : xLabel, ...(date && { type: "date" }) }, yaxis: { title: `${how} of ${yLabel}` } }, title(`${how} of ${yLabel} ${per ? `per ${per}` : `by ${xLabel}`}, by ${cfg.colorCol}`), { note: `${lines[best].name} makes up ${((100 * sums[best]) / all).toFixed(0)}% of the area` });
    }

    case "range": {
      const [times, v] = [timesOf(rows, cfg.xCol), numbersOf(rows, cfg.yCol)];
      const gather = (step: Step) => { const of = new Map<number, number[]>(); for (let i = 0; i < times.length; i++) if (Number.isFinite(times[i]) && Number.isFinite(v[i])) { const t = startOf(times[i], step); const l = of.get(t); if (l) l.push(v[i]); else of.set(t, [v[i]]); } return [...of].sort((a, b) => a[0] - b[0]); };
      // The finest step with enough rows in each for quartiles to mean something
      const steps = (["hour", "day", "week", "month", "quarter", "year"] as Step[]).map((s) => ({ s, list: gather(s) }));
      const use = steps.find(({ list }) => list.length > 2 && list.length <= 220 && medianOf(list.map((l) => l[1].length)) >= 8);
      if (!use) return nothing(ask, "Each week, month or year needs about 8 rows or more.");
      const list = use.list.filter((l) => l[1].length > 2).map(([t, q]) => ({ t, q: sorted(q) }));
      const x = list.map((l) => new Date(l.t).toISOString());
      const at = (p: number) => list.map((l) => quantile(l.q, p));
      const band = (lo: number, hi: number, a: number, name: string) => ({ type: "scatter", mode: "lines", name, x: [...x, ...[...x].reverse()], y: [...at(hi), ...at(lo).reverse()], fill: "toself", fillcolor: fade(blue, a), line: { width: 0 }, hoverinfo: "skip" });
      const m = at(0.5);
      return figure([band(0.05, 0.95, 0.12, "90% of rows"), band(0.25, 0.75, 0.24, "Middle half"), { type: "scatter", mode: "lines", name: "Median", x, y: m, customdata: list.map((l) => [nice(quantile(l.q, 0.25)), nice(quantile(l.q, 0.75)), l.q.length]), line: { color: blue, width: 2.5 }, hovertemplate: "%{x|%d %b %Y}<br>median %{y:.5g}<br>middle half %{customdata[0]} to %{customdata[1]}<br>%{customdata[2]} rows<extra></extra>" }],
        { ...base, showlegend: true, xaxis: { type: "date" }, yaxis: { title: yLabel } }, title(`Spread of ${yLabel} per ${STEPS[use.s].toLowerCase()}`), { note: `Median from ${nice(m[0])} to ${nice(m[m.length - 1])}. About ${many(Math.round(medianOf(list.map((l) => l.q.length))), "row")} in each ${STEPS[use.s].toLowerCase()}` });
    }

    case "rose": {
      const times = timesOf(rows, cfg.xCol);
      const v = cfg.aggMethod === "count" ? null : numbersOf(rows, cfg.yCol);
      const c = CYCLES[cfg.cycle];
      const cells = c.names.map((): number[] => []);
      for (let i = 0; i < times.length; i++) if (Number.isFinite(times[i]) && (!v || Number.isFinite(v[i]))) cells[c.of(new Date(times[i]))].push(v ? v[i] : 1);
      const r = cells.map((q) => (q.length ? combine(q, cfg.aggMethod as Aggregate) : 0));
      if (!cells.some((q) => q.length)) return nothing(ask, "No row has both a date and a number.");
      if (r.some((q) => q < 0)) return nothing(ask, `${yLabel} is negative in some places, which a circle can't show.`);
      const full = cells.map((_, k) => k).filter((k) => cells[k].length);
      if (full.length < 2) return nothing(ask, `All rows fall on the same ${c.each}. Choose another cycle.`);
      const [hi, lo] = [full.reduce((a, b) => (r[b] > r[a] ? b : a)), full.reduce((a, b) => (r[b] < r[a] ? b : a))];
      const colors = colorsOf(ask);
      const mean = full.reduce((s, k) => s + r[k], 0) / full.length;
      const line = { gridcolor: look.ink.line(0.1), linecolor: "rgba(0,0,0,0)", tickfont: { size: 11, color: look.soft }, ticks: "" };
      return figure([
        { type: "barpolar", theta: c.names, r, customdata: cells.map((q) => n(q.length)), marker: { color: r.map((q) => along(colors, 0.3 + (0.6 * (q - r[lo])) / (r[hi] - r[lo] || 1))), line: { color: look.ink.paper, width: 1.5 } }, hovertemplate: "%{theta}<br>%{r:,.5~g} from %{customdata} rows<extra></extra>" },
        { type: "scatterpolar", mode: "lines", theta: [...c.names, c.names[0]], r: [...c.names, 0].map(() => mean), line: { color: look.ink.strong, width: 1.4, dash: "4px,3px", shape: "spline" }, hoverinfo: "skip" },
      ], { ...base, showlegend: false, margin: { l: 50, r: 50, t: 30, b: 30 }, polar: { bgcolor: "rgba(0,0,0,0)", bargap: 0.04, radialaxis: { ...line, rangemode: "tozero", angle: 90, tickangle: 90, nticks: 4 }, angularaxis: { ...line, direction: "clockwise", rotation: 90, type: "category", categoryarray: c.names, categoryorder: "array", tickfont: { size: 11.5, color: look.ink.strong } } } }, title(`${v ? `${how} of ${yLabel}` : "Rows"} by ${c.each}`), { note: `Highest: ${c.names[hi]}, ${nice(r[hi])}. Lowest: ${c.names[lo]}, ${nice(r[lo])}. The dashed line is the average` });
    }

    case "calendar": {
      const c = calendarSpec(timesOf(rows, cfg.xCol), numbersOf(rows, cfg.yCol), cfg.aggMethod as Aggregate, scaleOf(ask));
      return c ? figure(c.data, { ...base, ...c.layout, showlegend: false }, title(`${how} of ${yLabel} on each day`), { note: "One column for each week, up to the last day in the table" }) : nothing(ask, "A calendar needs at least three weeks with data on most days.");
    }

    case "density3d": {
      const { at, all } = complete(ask, [cfg.xCol, cfg.yCol], 3000);
      if (at.length < 5) return nothing(ask, "Too few rows have both values.");
      const [a, b] = [numbersOf(rows, cfg.xCol), numbersOf(rows, cfg.yCol)];
      const f = field(at.map((i) => a[i]), at.map((i) => b[i]), cfg.kdeBandwidth, 96);
      let [px, py, top] = [0, 0, 0];
      f.z.forEach((r, j) => r.forEach((q, i) => { if (q > top) [px, py, top] = [i, j, q]; }));
      return figure([{ type: "surface", x: f.x, y: f.y, z: f.z, colorscale: scaleOf(ask), showscale: false, opacityscale: [[0, 0], [0.03, 0.25], [0.12, 1], [1, 1]], contours: { z: { show: true, usecolormap: true, project: { z: true }, width: 1 } }, lighting: { ambient: 0.75, diffuse: 0.5, specular: 0.1 }, hovertemplate: `${xLabel} %{x:.4g}<br>${yLabel} %{y:.4g}<extra></extra>` }],
        { ...base, showlegend: false, scene: { xaxis: { title: xLabel }, yaxis: { title: yLabel }, zaxis: { title: "Density", showticklabels: false }, aspectratio: { x: 1.1, y: 1.1, z: 0.75 }, camera: { eye: { x: 1.35, y: -1.35, z: 1 }, center: { x: 0, y: 0, z: -0.18 } } } }, title(`Where ${xLabel} and ${yLabel} crowd together`), { is3D: true, note: `The peak is near ${xLabel} ${nice(f.x[px], 3)} and ${yLabel} ${nice(f.y[py], 3)}. ${drawn(at, all).replace(" drawn", " used")}` });
    }

    default:
      void profile;
      return nothing(ask, "This chart is not available.");
  }
}
