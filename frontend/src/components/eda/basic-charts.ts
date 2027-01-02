/** The classic charts of the builder: distributions, scatters, matrices and shares. */
import type { Aggregate } from "@/lib/math/eda-time";
import { AGGREGATES } from "@/lib/math/eda-time";
import { groupable, labelsOf, numbersOf } from "@/lib/math/eda-frame";
import { ward } from "@/lib/math/eda-patterns";
import { density, finite, histogram, normalAt, pearson, quantile, sampleIndex, shapeStats, sorted } from "@/lib/math/eda-stats";
import { nice } from "./bits";
import { brief, colorbar, combine, compact, complete, drawn, field, figure, groupsOf, highest, isGrouped, lowest, markScale, NONE, nothing, painted, reach, rowText, scaleOf, short, thinned, trendOf, typeOf, type Ask, type Loose, type Spec } from "./chart-kit";
import { along, cellAxes, fade, onCells, tint } from "./plot";

/** The figure, or null when the type belongs to another file */
export function buildBasic(ask: Ask): Spec | null {
  const { rows, profile, cfg, look, xLabel, yLabel, zLabel, base } = ask;
  const [blue, rose] = look.series;
  const { ink } = look;
  const title = (text: string) => cfg.customTitle || text;
  const grouped = isGrouped(ask);
  const by = grouped ? ` by ${cfg.colorCol}` : "";

  switch (cfg.chartType) {
    /* ------------------------------ distributions ------------------------------ */

    case "histogram": {
      const groups = groupsOf(rows, cfg.xCol, cfg.colorCol);
      const all = groups.flatMap((g) => g.v);
      if (!all.length) return nothing(ask, `${xLabel} has no numbers.`);
      const range: [number, number] = [lowest(all), highest(all)];
      const shown = { rows: (n: number) => n, share: (n: number, of: number) => n / of, density: (n: number, of: number, step: number) => n / (of * step) }[cfg.unit];
      const data = groups.flatMap((g, k): Loose[] => {
        const h = histogram(g.v, cfg.bins, range);
        const color = grouped ? look.of(k) : blue;
        const curve = density(g.v, 160, 1, range);
        const lift = cfg.unit === "density" ? 1 : cfg.unit === "share" ? h.step : g.v.length * h.step;
        const text = h.counts.map((n, i) => `${nice(h.from + i * h.step)} to ${nice(h.from + (i + 1) * h.step)}<br>${n.toLocaleString("en")} rows, ${((100 * n) / g.v.length).toFixed(1)}%`);
        const line = { type: "scatter", mode: "lines", x: curve.x, y: curve.y.map((y) => y * lift), line: { color, width: 2.2 }, hoverinfo: "skip", showlegend: false };
        // Bars of several groups would cover each other, so each group is an outline
        if (grouped) return [{ type: "scatter", mode: "lines", name: g.name, x: [h.from, ...h.counts.map((_, i) => h.from + i * h.step), h.from + h.counts.length * h.step], y: [0, ...h.counts.map((n) => shown(n, g.v.length, h.step)), 0], line: { color: fade(color, 0.55), width: 1.2, shape: "hv" }, fill: "tozeroy", fillcolor: fade(color, 0.15), customdata: ["", ...text, ""], hovertemplate: `${g.name}<br>%{customdata}<extra></extra>` }, ...(curve.x.length ? [line] : [])];
        return [
          { type: "bar", name: g.name, x: h.counts.map((_, i) => h.from + (i + 0.5) * h.step), y: h.counts.map((n) => shown(n, g.v.length, h.step)), width: h.step, marker: { color: fade(color, 0.45), line: { color: ink.paper, width: 0.8 } }, customdata: text, hovertemplate: "%{customdata}<extra></extra>" },
          ...(curve.x.length ? [line] : []),
        ];
      });
      const s = shapeStats(all)!;
      return figure(data, { ...base, showlegend: grouped, barmode: "overlay", bargap: 0, xaxis: { title: xLabel }, yaxis: { title: { rows: "Rows", share: "Share of rows", density: "Density" }[cfg.unit], ...(cfg.unit === "share" ? { tickformat: ".0%" } : cfg.unit === "density" && { exponentformat: "none" }) } }, title(`Distribution of ${xLabel}${by}`), { note: `Mean ${nice(s.mean)}, median ${nice(s.median)}, standard deviation ${nice(s.sd)}, ${s.n.toLocaleString("en")} rows` });
    }

    case "kde": {
      const groups = groupsOf(rows, cfg.xCol, cfg.colorCol).filter((g) => g.v.length > 1);
      if (!groups.length) return nothing(ask, "At least two numbers are needed.");
      const curves = groups.map((g) => density(g.v, 220, cfg.kdeBandwidth));
      const top = Math.max(...curves.flatMap((c) => c.y));
      const peaks = curves.map((c) => c.x[c.y.indexOf(Math.max(...c.y))]);
      return figure(groups.flatMap((g, k) => {
        const color = look.of(k);
        const some = thinned(g.v, 260);
        return [
          { type: "scatter", mode: "lines", name: g.name, x: curves[k].x, y: curves[k].y, fill: "tozeroy", fillcolor: fade(color, grouped ? 0.1 : 0.16), line: { color, width: 2.4 }, hovertemplate: `${grouped ? `${g.name}<br>` : ""}%{x:.4g}<br>density %{y:.3g}<extra></extra>` },
          // Single rows as ticks under the curve
          { type: "scatter", mode: "markers", x: some, y: some.map(() => -top * (0.035 + 0.035 * k)), marker: { color: fade(color, 0.45), size: 7, symbol: "line-ns-open", line: { width: 1 } }, hoverinfo: "x", showlegend: false },
        ];
      }), { ...base, showlegend: grouped, xaxis: { title: xLabel }, yaxis: { title: "Density", zeroline: false, rangemode: "normal", exponentformat: "none" } }, title(`Density of ${xLabel}${by}`), { note: `${groups.length > 1 ? `Peaks: ${groups.slice(0, 4).map((g, k) => `${g.name} ${nice(peaks[k], 3)}`).join(", ")}` : `Peak near ${nice(peaks[0], 3)}`}. Each tick is a row` });
    }

    case "box":
    case "violin": {
      const groups = groupsOf(rows, cfg.xCol, cfg.colorCol);
      if (!groups.length) return nothing(ask, `${xLabel} has no numbers.`);
      const box = cfg.chartType === "box";
      const log = box && cfg.logX;
      return figure(groups.map((g, k) => {
        const color = grouped ? look.of(k) : blue;
        const v = thinned(log ? g.v.filter((q) => q > 0) : g.v, ask.plain ? 1500 : 4000);
        const one = groups.length === 1;
        return { type: cfg.chartType, name: one ? xLabel : g.name, y: v, line: { color, width: 1.7 }, fillcolor: fade(color, 0.16), marker: { color: fade(color, one ? 0.35 : 0.6), size: 4 }, ...(box ? { boxmean: true, boxpoints: one && v.length <= 1500 ? "all" : "outliers", jitter: 0.5, pointpos: one ? -1.7 : 0, width: one ? 0.34 : undefined } : { box: { visible: true, width: 0.16 }, meanline: { visible: true }, points: false, spanmode: "hard" }), hoverinfo: "y+name" };
      }), { ...base, showlegend: false, boxgap: 0.35, violingap: 0.12, xaxis: { title: grouped ? cfg.colorCol : "", type: "category", ...(groups.length === 1 && { showticklabels: false }) }, yaxis: { title: xLabel, ...(log && { type: "log" }) } }, title(`${xLabel}${by}`), {
        note: groups.length > 1 ? `Medians: ${groups.slice(0, 5).map((g) => `${g.name} ${nice(quantile(sorted(g.v), 0.5), 3)}`).join(", ")}` : (() => { const s = shapeStats(groups[0].v)!; return `Median ${nice(s.median)}, middle half ${nice(s.q1)} to ${nice(s.q3)}. The dashed line is the mean`; })(),
      });
    }

    case "qq": {
      const list = sorted(finite(numbersOf(rows, cfg.xCol)));
      const s = shapeStats(list);
      if (!s || s.n < 4 || !(s.sd > 0)) return nothing(ask, "At least four different numbers are needed.");
      const at = list.length > 1500 ? sampleIndex(list.length, 1500) : list.map((_, i) => i);
      const p = at.map((i) => (i + 0.5) / list.length);
      const z = p.map(normalAt);
      // Where 95% of the dots would lie if the values were normal
      const give = z.map((q, k) => 1.96 * s.sd * Math.sqrt((p[k] * (1 - p[k])) / list.length) * Math.sqrt(2 * Math.PI) * Math.exp((q * q) / 2));
      const line = z.map((q) => s.mean + q * s.sd);
      const out = at.filter((i, k) => Math.abs(list[i] - line[k]) > give[k]).length / at.length;
      return figure([
        { type: "scatter", mode: "lines", x: [...z, ...[...z].reverse()], y: [...line.map((v, k) => v + give[k]), ...line.map((v, k) => v - give[k]).reverse()], fill: "toself", fillcolor: fade(rose, 0.12), line: { width: 0 }, name: "95% band", hoverinfo: "skip" },
        { type: "scatter", mode: "lines", name: "Normal", x: [z[0], z[z.length - 1]], y: [line[0], line[line.length - 1]], line: { color: rose, width: 1.8, dash: "5px,4px" }, hoverinfo: "skip" },
        { type: "scatter", mode: "markers", name: xLabel, x: z, y: at.map((i) => list[i]), marker: { color: fade(blue, 0.75), size: cfg.markerSize }, hovertemplate: `${xLabel} %{y:.4g}<br>normal score %{x:.2f}<extra></extra>` },
      ], { ...base, showlegend: true, xaxis: { title: "Normal score" }, yaxis: { title: xLabel } }, title(`Is ${xLabel} normally distributed?`), { note: `${(out * 100).toFixed(0)}% of the dots lie outside the band where a normal distribution would put 95% of them` });
    }

    /* ------------------------------ relationships ------------------------------ */

    case "scatter":
    case "bubble": {
      const bubble = cfg.chartType === "bubble";
      const { at, all } = complete(ask, bubble ? [cfg.xCol, cfg.yCol, cfg.sizeCol] : [cfg.xCol, cfg.yCol]);
      if (!all) return nothing(ask, "No row has a number in every one of these columns.");
      const [x, y] = [numbersOf(rows, cfg.xCol), numbersOf(rows, cfg.yCol)];
      const size = bubble ? numbersOf(rows, cfg.sizeCol) : null;
      const [s0, s1] = size ? [lowest(finite(size)), highest(finite(size))] : [0, 1];
      const big = size ? (i: number) => 5 + 29 * Math.sqrt((size[i] - s0) / (s1 - s0 || 1)) : null; // by area, as the eye compares areas
      const gl = !ask.plain && !bubble && at.length > 1200;
      const parts = painted(ask, at);
      const dots = parts.map((p): Loose => ({
        type: gl ? "scattergl" : "scatter", mode: "markers", name: p.name || "Rows", showlegend: Boolean(p.name), x: p.at.map((i) => x[i]), y: p.at.map((i) => y[i]), customdata: p.at, text: rowText(ask, p.at, [cfg.xCol, cfg.yCol, ...(bubble ? [cfg.sizeCol] : []), cfg.colorCol]), hovertemplate: "%{text}<extra></extra>",
        marker: { ...p.marker, size: big ? p.at.map(big) : cfg.markerSize, opacity: bubble ? 0.55 : at.length > 1500 ? 0.5 : 0.75, line: { width: gl ? 0 : 0.7, color: ink.paper } },
      }));
      // The trend uses every row, not only those drawn
      const every = complete({ ...ask, only: null }, [cfg.xCol, cfg.yCol], Infinity).at;
      const split = cfg.perGroup && grouped && cfg.trend !== "none";
      const overall = trendOf(ask, every.map((i) => x[i]), every.map((i) => y[i]), grouped ? ink.strong : rose, cfg.trend === "curve" ? "Parabola" : cfg.trend === "local" ? "Local trend" : "Straight line");
      const l = split ? labelsOf(rows, cfg.colorCol, 9) : null;
      const lines = l ? l.levels.flatMap((name, k) => { const mine = every.filter((i) => l.codes[i] === k); return trendOf(ask, mine.map((i) => x[i]), mine.map((i) => y[i]), look.of(k), name, false).traces.map((t) => ({ ...t, showlegend: false })); }) : overall.traces;
      const hidden = every.filter((i) => (cfg.logX && x[i] <= 0) || (cfg.logY && y[i] <= 0)).length;
      return figure([...dots, ...lines], {
        ...base, showlegend: parts.some((p) => p.name) || (lines.length > 0 && !split),
        xaxis: { title: xLabel, ...(cfg.logX && { type: "log" }), ...(ask.only && { range: reach(x, cfg.logX) }) }, yaxis: { title: yLabel, ...(cfg.logY && { type: "log" }), ...(ask.only && { range: reach(y, cfg.logY) }) },
      }, title(`${yLabel} against ${xLabel}`), {
        note: [overall.note, bubble && `Area shows ${cfg.sizeCol}, ${nice(s0, 3)} to ${nice(s1, 3)}`, ask.only ? `${overall.note ? "These are for all rows, of which " : ""}${at.length.toLocaleString("en")} ${overall.note ? "are shown" : "rows"}` : drawn(at, all)].filter(Boolean).join(". "),
        warning: hidden ? `${hidden.toLocaleString("en")} rows at or below 0 have no place on a log axis.` : undefined,
      });
    }

    case "density_contour": {
      const { at, all } = complete(ask, [cfg.xCol, cfg.yCol], 3000);
      if (at.length < 5) return nothing(ask, "Too few rows have both numbers.");
      const [a, b] = [numbersOf(rows, cfg.xCol), numbersOf(rows, cfg.yCol)];
      const [x, y] = [at.map((i) => a[i]), at.map((i) => b[i])];
      const f = field(x, y, 0.85, 72);
      const dots = at.slice(0, 900);
      const scale = scaleOf(ask);
      scale.splice(0, 1, [0, fade(scale[0][1], 0)], [0.07, fade(scale[0][1], 0)]); // nothing where there are no rows
      return figure([
        { type: "contour", x: f.x, y: f.y, z: f.z, ncontours: 14, colorscale: scale, showscale: false, contours: { coloring: "fill" }, line: { width: 0.7, color: fade(ink.strong, 0.25), smoothing: 1.2 }, hoverinfo: "skip" },
        { type: "scatter", mode: "markers", x: dots.map((i) => a[i]), y: dots.map((i) => b[i]), customdata: dots, text: rowText(ask, dots, [cfg.xCol, cfg.yCol]), hovertemplate: "%{text}<extra></extra>", marker: { size: 3.2, color: fade(ink.strong, 0.35) } },
      ], { ...base, showlegend: false, xaxis: { title: xLabel, showgrid: false, zeroline: false, range: [f.x[0], f.x[f.x.length - 1]] }, yaxis: { title: yLabel, showgrid: false, zeroline: false, range: [f.y[0], f.y[f.y.length - 1]] } }, title(`Where ${xLabel} and ${yLabel} crowd together`), { note: `Smoothed from ${drawn(at, all).replace(" drawn", "")}. Each line joins places that are equally crowded` });
    }

    case "heatmap": {
      const [p, q] = [placesOf(ask, cfg.xCol), placesOf(ask, cfg.yCol)];
      const v = cfg.aggMethod === "count" ? null : numbersOf(rows, cfg.zCol);
      const cells = q.names.map(() => p.names.map((): number[] => []));
      for (let i = 0; i < rows.length; i++) if (p.codes[i] >= 0 && q.codes[i] >= 0 && (!v || Number.isFinite(v[i]))) cells[q.codes[i]][p.codes[i]].push(v ? v[i] : 1);
      const z = cells.map((r) => r.map((c) => (c.length ? combine(c, cfg.aggMethod as Aggregate) : null)));
      const known = z.flat().filter((c): c is number => c !== null);
      if (!known.length) return nothing(ask, "No row has a value in all three columns.");
      const [lo, hi] = [lowest(known), highest(known)];
      const how = v ? `${AGGREGATES[cfg.aggMethod as Aggregate]} of ${zLabel}` : "Rows";
      const few = p.names.length * q.names.length <= 170;
      const at = known.length > 1 ? cells.flatMap((r, j) => r.map((_, i) => [i, j] as const)).filter(([i, j]) => z[j][i] !== null).reduce((a, c) => (z[c[1]][c[0]]! > z[a[1]][a[0]]! ? c : a)) : null;
      const axes = cellAxes(p.names.length, q.names.length);
      return figure([{ type: "heatmap", x: p.names, y: q.names, z, colorscale: scaleOf(ask), zmin: lo, zmax: hi, colorbar: colorbar(look, how), xgap: 2, ygap: 2, hoverongaps: false, customdata: cells.map((r) => r.map((c) => c.length)), hovertemplate: `${xLabel}: %{x}<br>${yLabel}: %{y}<br>${how}: %{z:.5g}<br>%{customdata} rows<extra></extra>` }, ...(few ? [onCells(p.names, q.names, z, scaleOf(ask), [lo, hi], v ? compact : (c) => c.toLocaleString("en"))] : [])],
        { ...base, showlegend: false, xaxis: { ...axes.xaxis, title: xLabel }, yaxis: { ...axes.yaxis, title: yLabel } }, title(`${how} by ${xLabel} and ${yLabel}`), { note: at ? `Highest where ${xLabel} is ${p.names[at[0]]} and ${yLabel} is ${q.names[at[1]]}: ${nice(z[at[1]][at[0]]!)}` : undefined });
    }

    /* ------------------------------ many columns ------------------------------ */

    case "correlation_heatmap": {
      const names = profile.correlations.columns;
      const source = cfg.corrMethod === "spearman" ? profile.correlations.spearmanMatrix : profile.correlations.pearsonMatrix;
      if (names.length < 2) return nothing(ask, "At least two number columns are needed.");
      const order = alike(source);
      const z = order.map((i, r) => order.map((j, c) => (c < r ? source[i][j] : null))).slice(1);
      const n = order.length;
      const best = order.flatMap((i, r) => order.slice(0, r).map((j) => [i, j] as const)).reduce((a, c) => (Math.abs(source[c[0]][c[1]]) > Math.abs(source[a[0]][a[1]]) ? c : a));
      const [across, down, cells] = [order.slice(0, -1).map((i) => names[i]), order.slice(1).map((i) => names[i]), z.map((r) => r.slice(0, -1))];
      const axes = cellAxes(n - 1, n - 1, true);
      return figure([{ type: "heatmap", x: across, y: down, z: cells, zmin: -1, zmax: 1, colorscale: look.diverging, colorbar: colorbar(look, cfg.corrMethod === "spearman" ? "Spearman ρ" : "Pearson r"), xgap: 3, ygap: 3, hoverongaps: false, hovertemplate: "%{x} and %{y}: %{z:.3f}<extra></extra>" }, ...(n <= 16 ? [onCells(across, down, cells, look.diverging, [-1, 1], (v) => v.toFixed(2).replace("-", "−"), n > 10 ? 9.5 : 11.5)] : [])],
        { ...base, showlegend: false, xaxis: { ...axes.xaxis, tickangle: n > 6 ? -35 : 0 }, yaxis: axes.yaxis }, title(`${cfg.corrMethod === "spearman" ? "Rank correlation" : "Correlation"} of every pair`), { note: `Strongest: ${names[best[0]]} and ${names[best[1]]}, ${nice(source[best[0]][best[1]], 2)}. Columns that are alike stand next to each other` });
    }

    case "pairplot": return pairs(ask, title);

    case "parcoords": {
      const names = cfg.multiCols.slice(0, 9);
      const { at, all } = complete(ask, names, ask.plain ? 800 : 3000);
      if (!at.length) return nothing(ask, "No row has a number in every one of these columns.");
      const label = grouped ? labelsOf(rows, cfg.colorCol, 9) : null;
      const by = !label && cfg.colorCol !== NONE ? cfg.colorCol : names[names.length - 1];
      const v = numbersOf(rows, by);
      const use = label ? at.filter((i) => label.codes[i] >= 0) : at.filter((i) => Number.isFinite(v[i]));
      const known = sorted(finite(v)); // a few far-off values would leave every other line pale
      const k = label?.levels.length ?? 0;
      const steps = label && k > 1 ? label.levels.flatMap((_, i) => [[i / k, look.of(i)], [(i + 1) / k, look.of(i)]]) : null;
      return figure([{
        type: "parcoords", line: { color: use.map((i) => (label ? label.codes[i] : v[i])), ...(label ? { cmin: -0.5, cmax: k - 0.5, colorscale: steps ?? [[0, blue], [1, blue]], colorbar: { ...colorbar(look, cfg.colorCol), tickvals: label.levels.map((_, i) => i), ticktext: label.levels.map((s) => short(s)) } } : { colorscale: markScale(ask), colorbar: colorbar(look, by), cmin: quantile(known, 0.02), cmax: quantile(known, 0.98) }), showscale: true },
        dimensions: names.map((n, j) => { const c = numbersOf(rows, n); return { label: brief(names)[j], values: use.map((i) => c[i]) }; }), unselected: { line: { color: look.quiet, opacity: 0.12 } }, labelfont: { size: 11.5, color: ink.strong }, tickfont: { size: 10, color: look.soft }, rangefont: { size: 9.5, color: "rgba(0,0,0,0)" },
      }], { ...base, showlegend: false, margin: { l: 56, r: 40, t: 44, b: 22 } }, title(`Every row across ${names.length} columns`), { note: `${drawn(use, all)}${all < rows.length ? `, ${(rows.length - all).toLocaleString("en")} with an empty cell left out` : ""}`, hint: "Drag along an axis to keep only those rows" });
    }

    case "missing": {
      const list = [...profile.columns].sort((a, b) => b.missingCount - a.missingCount).slice(0, 40);
      const top = Math.max(...list.map((c) => c.missingPct), 1);
      const some = list.filter((c) => c.missingCount).length;
      return figure([{ type: "bar", orientation: "h", x: list.map((c) => c.missingPct / 100), y: list.map((c) => c.name), customdata: list.map((c) => c.missingCount), text: list.map((c) => (c.missingCount ? `${c.missingCount.toLocaleString("en")} (${c.missingPct}%)` : "none")), textposition: "outside", cliponaxis: false, textfont: { size: 10.5, color: look.soft }, marker: { color: fade(rose, 0.8), cornerradius: 4 }, hovertemplate: "%{y}: %{customdata} empty cells<extra></extra>" }],
        { ...base, showlegend: false, bargap: 0.35, xaxis: { title: "Share of rows that are empty", tickformat: ".0%", range: [0, (top / 100) * 1.25] }, yaxis: { autorange: "reversed", showgrid: false } }, title("Empty cells in each column"), { note: some ? `${profile.totalMissingCells.toLocaleString("en")} empty cells in ${some} of ${profile.columnCount} columns` : "No cell is empty" });
    }

    /* ------------------------------ parts of a whole ------------------------------ */

    case "pie":
    case "donut": {
      const l = labelsOf(rows, cfg.xCol, 9);
      const v = cfg.aggMethod === "count" || !cfg.yCol ? null : numbersOf(rows, cfg.yCol);
      const sums = l.levels.map(() => 0);
      for (let i = 0; i < rows.length; i++) if (l.codes[i] >= 0 && (!v || Number.isFinite(v[i]))) sums[l.codes[i]] += v ? v[i] : 1;
      if (sums.some((s) => s < 0)) return nothing(ask, `${yLabel} has negative totals, which have no place in a pie.`);
      const all = sums.reduce((a, b) => a + b, 0);
      if (!all) return nothing(ask, "There is nothing to divide.");
      const order = sums.map((_, k) => k).sort((a, b) => sums[b] - sums[a]);
      const donut = cfg.chartType === "donut";
      return figure([{ type: "pie", labels: order.map((k) => l.levels[k]), values: order.map((k) => sums[k]), sort: false, direction: "clockwise", hole: donut ? 0.6 : 0, textinfo: "label+percent", textposition: "outside", automargin: true, outsidetextfont: { size: 11.5, color: ink.strong }, marker: { colors: order.map((k) => look.of(k)), line: { color: ink.paper, width: 2.5 } }, hovertemplate: "%{label}<br>%{value:,.5~g}, %{percent}<extra></extra>" }],
        { ...base, showlegend: false, margin: { l: 30, r: 30, t: 24, b: 24 }, ...(donut && { annotations: [{ text: `<b>${nice(all)}</b><br><span style="font-size:11px">${v ? `total ${short(yLabel, 16)}` : "rows"}</span>`, showarrow: false, font: { size: 19, color: ink.strong } }] }) }, title(v ? `${yLabel} by ${xLabel}` : `Rows by ${xLabel}`), { note: `${l.levels[order[0]]} is the largest with ${((100 * sums[order[0]]) / all).toFixed(1)}%${order.length > 5 ? ". With this many shares, bars are easier to compare" : ""}` });
    }

    case "treemap":
    case "sunburst": return nested(ask, title);

    case "waterfall": {
      const l = labelsOf(rows, cfg.xCol, 16);
      const v = numbersOf(rows, cfg.yCol);
      const sums = l.levels.map(() => 0);
      for (let i = 0; i < rows.length; i++) if (l.codes[i] >= 0 && Number.isFinite(v[i])) sums[l.codes[i]] += v[i];
      const order = sums.map((_, k) => k).sort((a, b) => sums[b] - sums[a]);
      const all = sums.reduce((a, b) => a + b, 0);
      return figure([{ type: "waterfall", x: [...order.map((k) => l.levels[k]), "Total"], y: [...order.map((k) => sums[k]), 0], measure: [...order.map(() => "relative"), "total"], text: [...order.map((k) => nice(sums[k], 3)), nice(all, 3)], textposition: "outside", cliponaxis: false, textfont: { size: 10.5, color: look.soft }, connector: { line: { color: ink.line(0.25), width: 1 } }, increasing: { marker: { color: fade(blue, 0.85) } }, decreasing: { marker: { color: fade(rose, 0.85) } }, totals: { marker: { color: look.soft } }, hovertemplate: "%{x}: %{delta:,.5~g}<extra></extra>" }],
        { ...base, showlegend: false, waterfallgap: 0.3, xaxis: { title: xLabel, type: "category" }, yaxis: { title: `Sum of ${yLabel}` } }, title(`How each ${xLabel} adds to ${yLabel}`), { note: `Total ${nice(all)}. ${l.levels[order[0]]} adds the most, ${nice(sums[order[0]])}` });
    }

    case "dumbbell": {
      const how = cfg.aggMethod as Aggregate;
      const [l, g] = [labelsOf(rows, cfg.xCol, 20), labelsOf(rows, cfg.colorCol, 6)];
      const v = how === "count" ? null : numbersOf(rows, cfg.yCol);
      const cells = l.levels.map(() => g.levels.map((): number[] => []));
      for (let i = 0; i < rows.length; i++) if (l.codes[i] >= 0 && g.codes[i] >= 0 && (!v || Number.isFinite(v[i]))) cells[l.codes[i]][g.codes[i]].push(v ? v[i] : 1);
      const value = cells.map((r) => r.map((c) => (c.length ? combine(c, how) : NaN)));
      const gap = value.map((r) => { const q = finite(r); return q.length > 1 ? highest(q) - lowest(q) : 0; });
      const order = l.levels.map((_, k) => k).filter((k) => finite(value[k]).length).sort((a, b) => gap[a] - gap[b]);
      if (!order.length) return nothing(ask, "No row has a value in all of these columns.");
      const wide = order[order.length - 1];
      return figure([
        { type: "scatter", mode: "lines", x: order.flatMap((k) => { const q = finite(value[k]); return [lowest(q), highest(q), null]; }), y: order.flatMap((k) => [l.levels[k], l.levels[k], null]), line: { color: ink.line(0.18), width: 5 }, hoverinfo: "skip", showlegend: false },
        ...g.levels.map((name, j) => ({ type: "scatter", mode: "markers", name, x: order.map((k) => (Number.isFinite(value[k][j]) ? value[k][j] : null)), y: order.map((k) => l.levels[k]), customdata: order.map((k) => cells[k][j].length), marker: { color: look.of(j), size: 13, line: { color: ink.paper, width: 2 } }, hovertemplate: `%{y}, ${name}<br>%{x:.5g} from %{customdata} rows<extra></extra>` })),
      ], { ...base, showlegend: true, xaxis: { title: v ? `${AGGREGATES[how]} of ${yLabel}` : "Rows" }, yaxis: { type: "category", showgrid: false, title: xLabel, range: [-0.6, order.length - 0.4] } }, title(`${v ? yLabel : "Rows"} by ${cfg.colorCol}, within each ${xLabel}`), { note: `The gap is widest in ${l.levels[wide]}: ${nice(gap[wide])}` });
    }

    default: return null;
  }

  /* ------------------------------ helpers that need the switch's names ------------------------------ */

  function pairs(a: Ask, name: (t: string) => string): Spec {
    const names = cfg.multiCols.slice(0, 6);
    const n = names.length;
    const { at, all } = complete(a, names, a.plain ? 250 : n > 4 ? 700 : 1200);
    if (at.length < 3) return nothing(a, "Too few rows have a number in every one of these columns.");
    const v = names.map((c) => numbersOf(rows, c));
    const full = complete(a, names, 20_000).at;
    const parts = painted(a, at);
    const ends = v.map((c) => reach(full.map((i) => c[i])));
    const layout: Loose = { ...base, showlegend: parts.some((p) => p.name), margin: { l: 62, r: 10, t: 10, b: 44 }, annotations: [] as Loose[], shapes: [] as Loose[] };
    const data: Loose[] = [];
    const spot = (k: number) => [(k + 0.03) / n, (k + 0.97) / n] as [number, number];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const id = r * n + c ? String(r * n + c + 1) : "";
      const [dx, dy] = [spot(c), spot(n - 1 - r)];
      layout[`xaxis${id}`] = { domain: dx, anchor: `y${id}`, range: ends[c], nticks: 4, showticklabels: r === n - 1, zeroline: false, ...(r === n - 1 && { title: brief(names)[c] }), ...(c > r && { visible: false }) };
      layout[`yaxis${id}`] = { domain: dy, anchor: `x${id}`, ...(r !== c && { range: ends[r] }), nticks: 4, showticklabels: c === 0 && r > 0, zeroline: false, ...(c === 0 && { title: brief(names)[r] }), ...(r === c && { showgrid: false }), ...(c > r && { visible: false }) };
      const on = { xaxis: `x${id}`, yaxis: `y${id}` };
      if (r === c) {
        // Its own shape, for each group
        const groups = parts.some((p) => p.name) && grouped ? parts : [{ name: "", at, marker: { color: blue } }];
        for (const g of groups) {
          const d = density(g.at.map((i) => v[c][i]), 80, 1, ends[c]);
          if (d.x.length) data.push({ type: "scatter", mode: "lines", x: d.x, y: d.y, fill: "tozeroy", fillcolor: fade(String(g.marker.color), 0.14), line: { color: g.marker.color, width: 1.7 }, showlegend: false, hoverinfo: "skip", ...on });
        }
      } else if (c < r) {
        for (const p of parts) data.push({ type: a.plain ? "scatter" : "scattergl", mode: "markers", name: p.name, legendgroup: p.name, showlegend: Boolean(p.name) && r === 1 && c === 0, x: p.at.map((i) => v[c][i]), y: p.at.map((i) => v[r][i]), customdata: p.at, text: rowText(a, p.at, [names[c], names[r], cfg.colorCol]), hovertemplate: "%{text}<extra></extra>", marker: { ...p.marker, showscale: false, size: Math.max(cfg.markerSize - 2, 2.5), opacity: 0.6 }, ...on });
      } else {
        // The strength of the link, in words the eye can read from afar
        const rho = pearson(full.map((i) => v[c][i]), full.map((i) => v[r][i]));
        (layout.shapes as Loose[]).push({ type: "rect", xref: "paper", yref: "paper", x0: dx[0], x1: dx[1], y0: dy[0], y1: dy[1], fillcolor: along(look.sides, 0.5 + rho / 2), line: { width: 0 }, layer: "below" });
        (layout.annotations as Loose[]).push({ text: `<b>${nice(rho, 2)}</b>`, xref: "paper", yref: "paper", x: (dx[0] + dx[1]) / 2, y: (dy[0] + dy[1]) / 2, xanchor: "center", yanchor: "middle", showarrow: false, font: { size: 12 + 9 * Math.abs(rho), color: Math.abs(rho) > 0.6 ? "#ffffff" : ink.strong } });
      }
    }
    return figure(data, layout, name(`Every pair of ${n} columns`), { note: `${drawn(at, all)}. Numbers are Pearson correlations; on the diagonal, each column's own shape` });
  }

  function nested(a: Ask, name: (t: string) => string): Spec {
    const names = cfg.multiCols.slice(0, 4);
    const count = cfg.aggMethod === "count";
    const v = count ? null : numbersOf(rows, cfg.yCol);
    const levels = names.map((c) => labelsOf(rows, c, 14));
    interface Node { id: string; label: string; parent: string; value: number; top: number; deep: number }
    const nodes = new Map<string, Node>();
    for (let i = 0; i < rows.length; i++) {
      if (levels.some((l) => l.codes[i] < 0) || (v && !Number.isFinite(v[i]))) continue;
      let id = "";
      levels.forEach((l, deep) => {
        const parent = id;
        id = `${id}/${l.codes[i]}`;
        const node = nodes.get(id) ?? { id, label: l.levels[l.codes[i]], parent, value: 0, top: levels[0].codes[i], deep };
        node.value += v ? v[i] : 1;
        nodes.set(id, node);
      });
    }
    const list = [...nodes.values()];
    if (!list.length) return nothing(a, "No row has a value in all of these columns.");
    if (list.some((q) => q.value < 0)) return nothing(a, `${yLabel} has negative totals, which have no area.`);
    const first = list.filter((q) => q.deep === 0);
    const all = first.reduce((s, q) => s + q.value, 0);
    const best = first.reduce((x, y) => (y.value > x.value ? y : x));
    const what = v ? yLabel : "rows";
    return figure([{
      type: cfg.chartType, ids: list.map((q) => q.id), labels: list.map((q) => q.label), parents: list.map((q) => q.parent), values: list.map((q) => q.value), branchvalues: "total",
      marker: { colors: list.map((q) => tint(look.of(q.top), ink.paper, Math.max(0.85 - q.deep * 0.24, 0.25))), line: { color: ink.paper, width: 1.6 }, ...(cfg.chartType === "treemap" && { cornerradius: 5, pad: { t: 20, l: 4, r: 4, b: 4 } }) },
      textinfo: "label+percent root", insidetextfont: { size: 11.5 }, ...(cfg.chartType === "treemap" ? { tiling: { pad: 3 }, pathbar: { visible: false } } : { insidetextorientation: "auto" }), hovertemplate: `%{label}<br>%{value:,.5~g} ${v ? what : "rows"}<br>%{percentParent:.1%} of the level above<extra></extra>`,
    }], { ...base, showlegend: false, margin: { l: 6, r: 6, t: 8, b: 8 } }, name(`${v ? yLabel : "Rows"} by ${names.join(", then ")}`), { note: `${nice(all)} ${what} in all. ${best.label} holds ${((100 * best.value) / all).toFixed(1)}%`, hint: "Click a part to open it" });
  }
}

/** A column as places along an axis: its values when there are few, or equal steps through its numbers */
function placesOf({ rows, profile }: Ask, name: string): { codes: ArrayLike<number>; names: string[] } {
  const column = profile.columns.find((c) => c.name === name);
  if (typeOf(profile, name) !== "numerical" || (column?.uniqueCount ?? 0) <= 20 || groupable(profile).includes(name)) {
    const l = labelsOf(rows, name, 20);
    return { codes: l.codes, names: l.levels };
  }
  const v = numbersOf(rows, name);
  const list = sorted(finite(v));
  const [lo, hi] = [quantile(list, 0.005), quantile(list, 0.995)];
  // Steps of 1, 2 or 5 times a power of ten read better than exact twelfths
  const rough = (hi - lo) / 11 || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((m) => m >= rough)!;
  const from = Math.floor(lo / step) * step;
  const n = Math.max(Math.ceil((hi - from) / step), 1);
  return { codes: Int32Array.from(v, (x) => (Number.isFinite(x) ? Math.min(Math.max(Math.floor((x - from) / step), 0), n - 1) : -1)), names: Array.from({ length: n }, (_, i) => `${nice(from + i * step, 3)}–${nice(from + (i + 1) * step, 3)}`) };
}

/** Columns in an order that puts those with similar links side by side */
function alike(m: number[][]): number[] {
  const n = m.length;
  if (n < 3) return m.map((_, i) => i);
  const merges = ward(m.map((r) => Float64Array.from(r, Math.abs)));
  const walk = (i: number): number[] => (i < n ? [i] : [...walk(merges[i - n].a), ...walk(merges[i - n].b)]);
  return walk(n + merges.length - 1);
}

