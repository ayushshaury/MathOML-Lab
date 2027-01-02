"use client";

import { useMemo, useState } from "react";
import { Tag } from "lucide-react";
import { Segments } from "@/components/surface/parts";
import { fieldsOf, labelsOf, numbersOf } from "@/lib/math/eda-frame";
import { finite, histogram, meanOf, quantile, sdOf, sorted } from "@/lib/math/eda-stats";
import type { Merge } from "@/lib/math/eda-patterns";
import { cn } from "@/lib/utils";
import { ACTION, Chips, EMPTY, many, nice, Pick, share, Slide, TD, TH, TR, useCalm, useJob, Waiting, type Work } from "./bits";
import { highest, lowest } from "./chart-kit";
import { Card, cellAxes, fade, onCells, Plot, useLook } from "./plot";

const MAPS = [{ id: "pca", label: "PCA" }, { id: "pca3", label: "PCA 3D" }, { id: "tsne", label: "t-SNE" }] as const;
const METHODS = [{ id: "kmeans", label: "K-means" }, { id: "ward", label: "Hierarchical" }, { id: "dbscan", label: "DBSCAN" }] as const;
const [BY_GROUP, BY_ODD] = ["\0group", "\0odd"];

export function Patterns({ work }: { work: Work }) {
  const { profile, rows, apply } = work;
  const look = useLook();
  const possible = useMemo(() => fieldsOf(profile, rows), [profile, rows]);
  const names = useMemo(() => possible.map((f) => f.name), [possible]);
  const numeric = useMemo(() => possible.filter((f) => f.kind === "number").map((f) => f.name), [possible]);
  const [wanted, setWanted] = useState<string[] | null>(null);
  // Groups are easiest to read from numbers alone, so categories wait to be switched on
  const on = useMemo(() => {
    const kept = (wanted ?? (numeric.length > 1 ? numeric : names)).filter((n) => names.includes(n));
    return kept.length > 1 ? kept : names;
  }, [wanted, names, numeric]);
  const fields = useMemo(() => possible.filter((f) => on.includes(f.name)), [possible, on]);
  const enough = fields.length > 1 && rows.length >= 6;

  const [map, setMap] = useState<(typeof MAPS)[number]["id"]>("pca");
  const [method, setMethod] = useState<(typeof METHODS)[number]["id"]>("kmeans");
  const [picked, setPicked] = useState<number | null>(null);
  const [radius, setRadius] = useState<number | null>(null);
  const [perplexity, setPerplexity] = useState(30);
  const [paint, setPaint] = useState(BY_GROUP);
  const [cut, setCut] = useState(2);

  const shape = useJob("shape", useMemo(() => (enough ? ([fields, rows.length] as [typeof fields, number]) : null), [enough, fields, rows.length]));
  const counts = useJob("counts", useMemo(() => (enough ? ([fields, rows.length] as [typeof fields, number]) : null), [enough, fields, rows.length]));
  const advised = counts.result?.length ? counts.result.reduce((a, b) => (b.silhouette > a.silhouette ? b : a)).k : 3;
  const k = picked ?? advised;
  const [calmRadius, calmPerplexity] = [useCalm(radius), useCalm(perplexity)];
  const ready = enough && !counts.busy;
  const cluster = useJob("clusters", useMemo(() => (ready ? ([fields, rows.length, method, k, method === "dbscan" ? calmRadius : null] as [typeof fields, number, typeof method, number, number | null]) : null), [ready, fields, rows.length, method, k, calmRadius]));
  const near = useJob("tsne", useMemo(() => (enough && map === "tsne" ? ([fields, rows.length, calmPerplexity] as [typeof fields, number, number]) : null), [enough, map, fields, rows.length, calmPerplexity]));

  const s = shape.result;
  const c = cluster.result;
  const groupOf = useMemo(() => {
    const of = new Int32Array(rows.length).fill(-2); // not looked at
    c?.index.forEach((i, j) => (of[i] = c.group[j]));
    return of;
  }, [c, rows.length]);
  const oddOf = useMemo(() => {
    const of = new Float64Array(rows.length).fill(NaN);
    s?.index.forEach((i, j) => (of[i] = s.odd[j]));
    return of;
  }, [s, rows.length]);
  const line = useMemo(() => (s ? quantile(sorted(s.odd), 1 - cut / 100) : 1), [s, cut]);

  /* ------------------------------ the map ------------------------------ */

  const colors = [{ id: BY_GROUP, label: "Cluster" }, { id: BY_ODD, label: "Anomaly score" }, ...profile.columns.filter((p) => p.type !== "datetime" && !p.isPotentialId).map((p) => p.name)];
  const by = colors.some((o) => (typeof o === "string" ? o : o.id) === paint) ? paint : BY_GROUP;
  const chart = useMemo(() => {
    const tsne = map === "tsne";
    const index = tsne ? near.result?.index : s?.index;
    const at = tsne ? near.result?.at : s?.scores;
    if (!index || !at || (tsne && near.result!.index[near.result!.index.length - 1] >= rows.length)) return null;
    const three = map === "pca3" && at[0].length > 2;
    const step = Math.ceil(index.length / 6000);
    const use = index.map((_, j) => j).filter((j) => j % step === 0);
    const text = (j: number) => `Row ${index[j] + 1}`;
    const trace = (list: number[], name: string, marker: Record<string, unknown>) => ({
      type: three ? "scatter3d" : "scattergl", mode: "markers", name, x: list.map((j) => at[j][0]), y: list.map((j) => at[j][1]), ...(three && { z: list.map((j) => at[j][2]) }), text: list.map(text), hovertemplate: `%{text}${name ? `<br>${name}` : ""}<extra></extra>`,
      marker: { size: three ? 3.2 : use.length > 1500 ? 4.5 : 6.5, opacity: 0.8, ...(!three && use.length < 1500 && { line: { width: 0.6, color: look.ink.paper } }), ...marker },
    });
    const column = profile.columns.find((p) => p.name === by);
    let data: unknown[];
    if (by === BY_ODD || column?.type === "numerical") {
      const v = by === BY_ODD ? oddOf : numbersOf(rows, by);
      const known = sorted(Array.from(v).filter(Number.isFinite));
      data = [{ ...trace(use, "", { color: use.map((j) => (Number.isFinite(v[index[j]]) ? v[index[j]] : null)), colorscale: look.scale, cmin: quantile(known, 0.02), cmax: quantile(known, 0.98), showscale: true, colorbar: { thickness: 8, len: 0.7, outlinewidth: 0, tickfont: { size: 10, color: look.soft } } }), customdata: use.map((j) => v[index[j]]), hovertemplate: `%{text}<br>${by === BY_ODD ? "Anomaly score" : by}: %{customdata:.3g}<extra></extra>` }];
    } else if (by === BY_GROUP) {
      const groups = [...new Set(use.map((j) => groupOf[index[j]]))].sort((a, b) => a - b);
      data = groups.map((g) => trace(use.filter((j) => groupOf[index[j]] === g), g === -2 ? "Not grouped" : g === -1 ? "Noise" : `Cluster ${g + 1}`, { color: g < 0 ? look.quiet : look.of(g) }));
    } else {
      const l = labelsOf(rows, by, 9);
      data = [...l.levels.map((name, g) => trace(use.filter((j) => l.codes[index[j]] === g), name, { color: look.of(g) })), ...(l.codes.some((q) => q < 0) ? [trace(use.filter((j) => l.codes[index[j]] < 0), "empty", { color: look.quiet })] : [])];
    }
    const name = (i: number) => (tsne ? "" : `PC${i + 1} (${share(s!.shares[i] ?? 0)})`);
    const many2 = data.length > 1;
    // The pull of each column on the two components, drawn over the cloud
    const arrows = tsne || three || !s ? [] : s.names.map((n, j) => ({ n, x: s.loads[0][j], y: s.loads[1]?.[j] ?? 0 })).sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y)).slice(0, 7);
    // All by the same factor, so that the longest ends at the edge of the cloud
    const [xs, ys] = [use.map((j) => at[j][0]), use.map((j) => at[j][1] ?? 0)];
    const ends = [lowest(xs), highest(xs), lowest(ys), highest(ys)];
    const room = (v: number, lo: number, hi: number) => (Math.abs(v) < 1e-9 ? Infinity : (v > 0 ? hi : lo) / v);
    const pull = Math.min(...arrows.map((a) => Math.min(room(a.x, ends[0], ends[1]), room(a.y, ends[2], ends[3]))), 1e9) * 0.94;
    // Names stand at the arrow heads, moved apart where two would cover each other
    const line = 0.045 * (ends[3] - ends[2]);
    const heads = arrows.map((a) => ({ n: a.n, x: a.x * pull, y: a.y * pull, to: 0 })).sort((a, b) => a.y - b.y);
    for (const right of [true, false]) heads.filter((a) => a.x >= 0 === right).reduce((last, a) => (a.to = Math.max(a.y, last + line)), -Infinity);
    const axis = (i: number) => ({ title: name(i), ...(tsne && { showticklabels: false }) });
    return {
      data: data as never[],
      layout: three
        ? { showlegend: many2, margin: { l: 0, r: 0, t: 8, b: 0 }, scene: { xaxis: { title: name(0) }, yaxis: { title: name(1) }, zaxis: { title: name(2) }, camera: { eye: { x: 1.5, y: 1.4, z: 0.9 } } } }
        : {
          showlegend: many2, xaxis: axis(0), yaxis: { ...axis(1) },
          annotations: heads.flatMap((a) => [
            { x: a.x, y: a.y, ax: 0, ay: 0, xref: "x", yref: "y", axref: "x", ayref: "y", text: "", showarrow: true, arrowhead: 2, arrowsize: 0.9, arrowwidth: 1.4, arrowcolor: look.ink.strong },
            { x: a.x, y: a.to, xref: "x", yref: "y", text: a.n, showarrow: false, xanchor: a.x >= 0 ? "left" : "right", xshift: a.x >= 0 ? 5 : -5, font: { size: 11, color: look.ink.strong }, bgcolor: fade(look.ink.paper, 0.8), borderpad: 1.5 },
          ]),
        },
    };
  }, [map, near.result, s, by, groupOf, oddOf, rows, profile, look]);

  const scree = useMemo(() => {
    if (!s) return null;
    const shown = s.shares.slice(0, 10);
    let sum = 0;
    const total = shown.map((v) => (sum += v));
    const x = shown.map((_, i) => `PC${i + 1}`);
    return { data: [{ type: "bar", x, y: shown, marker: { color: fade(look.series[0], 0.8), cornerradius: 4 }, hovertemplate: "%{x}: %{y:.1%}<extra></extra>" }, { type: "scatter", mode: "lines+markers", x, y: total, line: { color: look.series[2], width: 2 }, marker: { size: 5 }, hovertemplate: "Up to %{x}: %{y:.1%}<extra></extra>" }], layout: { bargap: 0.3, yaxis: { tickformat: ".0%", range: [0, 1.03] } } };
  }, [s, look]);
  const loads = useMemo(() => s && {
    data: [{ type: "heatmap", x: s.loads.slice(0, 6).map((_, i) => `PC${i + 1}`), y: [...s.names].reverse(), z: [...s.names.keys()].reverse().map((j) => s.loads.slice(0, 6).map((l) => l[j])), zmin: -0.8, zmax: 0.8, colorscale: look.diverging, showscale: false, xgap: 2, ygap: 2, hovertemplate: "%{y} in %{x}: %{z:.3f}<extra></extra>" }, onCells(s.loads.slice(0, 6).map((_, i) => `PC${i + 1}`), [...s.names].reverse(), [...s.names.keys()].reverse().map((j) => s.loads.slice(0, 6).map((l) => l[j])), look.diverging, [-0.8, 0.8], (v) => v.toFixed(2).replace("-", "−"), 10)],
    layout: { margin: { l: 110, r: 8, t: 4, b: 26 }, ...cellAxes(Math.min(s.loads.length, 6), s.names.length) },
  }, [s, look]);

  /* ------------------------------ clusters ------------------------------ */

  const choosing = useMemo(() => {
    if (method === "ward" && c?.merges) return tree(c.merges, c.group, look.of, look.quiet);
    if (method === "dbscan" && c?.curve) return { data: [{ type: "scatter", mode: "lines", x: c.curve.map((_, i) => i + 1), y: c.curve, line: { color: look.series[0], width: 2 }, hovertemplate: "%{y:.2f}<extra></extra>" }], layout: { xaxis: { title: "Rows, from the most crowded" }, yaxis: { title: "Distance to 5th neighbour" }, shapes: [{ type: "line", x0: 0, x1: 1, xref: "paper", y0: c.radius, y1: c.radius, line: { color: look.series[1], width: 1.6, dash: "4px,3px" } }] } };
    if (!counts.result) return null;
    const list = counts.result;
    return {
      data: [
        { type: "scatter", mode: "lines+markers", x: list.map((q) => q.k), y: list.map((q) => q.silhouette), line: { color: look.series[0], width: 2.2 }, marker: { size: list.map((q) => (q.k === k ? 11 : 6)), color: look.series[0] }, hovertemplate: "%{x} clusters: silhouette %{y:.3f}<extra></extra>" },
        { type: "scatter", mode: "lines+markers", x: list.map((q) => q.k), y: list.map((q) => q.inertia), xaxis: "x2", yaxis: "y2", line: { color: look.series[2], width: 2.2 }, marker: { size: list.map((q) => (q.k === k ? 11 : 6)), color: look.series[2] }, hovertemplate: "%{x} clusters: spread %{y:.4s}<extra></extra>" },
      ],
      layout: { xaxis: { title: "Clusters", dtick: 1, domain: [0, 0.44] }, yaxis: { title: "Silhouette" }, xaxis2: { title: "Clusters", dtick: 1, domain: [0.58, 1] }, yaxis2: { title: "Spread within", anchor: "x2" } },
    };
  }, [method, c, counts.result, k, look]);
  const heat = useMemo(() => c && c.groups > 0 && {
    data: [{ type: "heatmap", x: c.profile.map((p, g) => `Cluster ${g + 1}<br>${p.size.toLocaleString("en")}`), y: [...c.names].reverse(), z: [...c.names.keys()].reverse().map((j) => c.profile.map((p) => p.means[j])), zmin: -1.6, zmax: 1.6, colorscale: look.diverging, showscale: false, xgap: 3, ygap: 3, hovertemplate: "%{y}: %{z:+.2f} SD from the average<extra></extra>" }, ...(c.groups <= 8 ? [onCells(c.profile.map((p, g) => `Cluster ${g + 1}<br>${p.size.toLocaleString("en")}`), [...c.names].reverse(), [...c.names.keys()].reverse().map((j) => c.profile.map((p) => p.means[j])), look.diverging, [-1.6, 1.6], (v) => `${v > 0 ? "+" : ""}${v.toFixed(1).replace("-", "−")}`)] : [])],
    layout: { margin: { l: 110, r: 8, t: 4, b: 40 }, ...cellAxes(c.groups, c.names.length) },
  }, [c, look]);
  const knives = useMemo(() => {
    if (!c?.silhouette.length) return null;
    const all = [...c.silhouette].sort((a, b) => b.group - a.group || a.value - b.value);
    return { mean: meanOf(all.map((q) => q.value)), data: [{ type: "bar", orientation: "h", x: all.map((q) => q.value), y: all.map((_, i) => i), marker: { color: all.map((q) => look.of(q.group)), line: { width: 0 } }, hovertemplate: "%{x:.2f}<extra></extra>" }], layout: { bargap: 0, xaxis: { title: "Silhouette" }, yaxis: { showticklabels: false, showgrid: false, title: "Rows by cluster" }, shapes: [{ type: "line", x0: meanOf(all.map((q) => q.value)), x1: meanOf(all.map((q) => q.value)), y0: 0, y1: 1, yref: "paper", line: { color: look.ink.strong, width: 1.3, dash: "4px,3px" } }] } };
  }, [c, look]);

  /* ------------------------------ anomalies ------------------------------ */

  const scores = useMemo(() => {
    if (!s) return null;
    const h = histogram(s.odd, 44);
    const x = h.counts.map((_, i) => h.from + (i + 0.5) * h.step);
    return { data: [{ type: "bar", x, y: h.counts, marker: { color: x.map((v) => (v >= line ? look.series[1] : fade(look.series[0], 0.55))) }, hovertemplate: "%{y} rows<extra></extra>" }], layout: { bargap: 0.05, xaxis: { title: "Anomaly score" }, yaxis: { type: "log", title: "Rows (log)" }, shapes: [{ type: "line", x0: line, x1: line, y0: 0, y1: 1, yref: "paper", line: { color: look.series[1], width: 1.5, dash: "4px,3px" } }] } };
  }, [s, line, look]);
  const odd = useMemo(() => {
    if (!s) return [];
    const usual = fields.flatMap((f) => { if (f.kind !== "number") return []; const known = finite(f.values); return [{ n: f.name, v: f.values, m: meanOf(known), d: sdOf(known) }]; });
    return s.index.map((i, j) => ({ i, score: s.odd[j] })).filter((q) => q.score >= line).sort((a, b) => b.score - a.score).slice(0, 40).map((q) => ({
      ...q, why: usual.map(({ n, v, m, d }) => ({ n, v: v[q.i], z: d > 0 ? (v[q.i] - m) / d : 0 })).filter((w) => Number.isFinite(w.z) && Math.abs(w.z) > 1.2).sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, 3),
    }));
  }, [s, fields, line]);
  const whole = s !== null && s.index.length === rows.length;
  const allGrouped = c !== null && c.index.length === rows.length;
  const features = JSON.stringify(on);

  if (!enough) return <Card title="Patterns" plain><p className={EMPTY}>At least two columns that vary and six rows are needed.</p></Card>;
  return (
    <div className="space-y-3 sm:space-y-4">
      <Card title="What to look at" note="Numbers are put on one scale first. A category becomes one 0/1 column for each value" plain><Chips label="Columns" all={names} on={on} onChange={setWanted} least={2} /></Card>
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
        <Card
          title="Map of the rows" height="h-[420px] lg:h-[540px]"
          note={map === "tsne" ? `Rows that are alike lie close together. Distances between far-off groups mean little${near.result && near.result.index.length < rows.length ? `. ${near.result.index.length} rows at random` : ""}` : s ? `The two directions that vary most hold ${share((s.shares[0] ?? 0) + (s.shares[1] ?? 0))} of all variation. Arrows show where each column pulls` : undefined}
          extra={<div className="flex flex-wrap items-end gap-2">{map === "tsne" && <div className="w-32"><Slide label="Perplexity" value={perplexity} min={5} max={60} step={5} onChange={setPerplexity} /></div>}<Pick label="Colour by" hidden value={by} options={colors} onChange={setPaint} className="w-36" /><Segments label="Map" value={map} options={MAPS} onChange={setMap} /></div>}
        >
          <Waiting job={map === "tsne" ? near : shape} text={map === "tsne" ? "Arranging rows" : "Finding components"}>{chart && <Plot key={map === "pca3" ? "3d" : "2d"} {...chart} label={`${MAPS.find((m) => m.id === map)!.label} map of the rows`} />}</Waiting>
        </Card>
        <div className="grid gap-3 sm:gap-4 md:max-lg:grid-cols-2">
          <Card title="Variation in each component" note="Bars: each one. Line: all up to there" height="h-[200px]"><Waiting job={shape} text="Working">{scree && <Plot {...scree} label="Share of variation by component" />}</Waiting></Card>
          <Card title="What the components are made of" note="Weight of each column" height="h-[218px]"><Waiting job={shape} text="Working">{loads && <Plot {...loads} label="Weight of each column in each component" />}</Waiting></Card>
        </div>
      </div>

      <Card title="Clusters of similar rows" plain extra={(
        <button type="button" className={ACTION} disabled={!c || !allGrouped || c.groups < 1 || cluster.busy} title={allGrouped ? undefined : "Only for tables small enough to group every row"} onClick={() => c && apply({
          type: "add_column", name: "Cluster", values: rows.map((_, i) => (groupOf[i] < 0 ? "Noise" : `Cluster ${groupOf[i] + 1}`)), source: METHODS.find((m) => m.id === method)!.label,
          python: ["from sklearn.preprocessing import StandardScaler", method === "kmeans" ? "from sklearn.cluster import KMeans" : method === "ward" ? "from sklearn.cluster import AgglomerativeClustering" : "from sklearn.cluster import DBSCAN", `X = pd.get_dummies(df[${features}], dtype=float)`, "X = StandardScaler().fit_transform(X.fillna(X.median()))", `group = pd.Series(${method === "kmeans" ? `KMeans(${k}, n_init=10, random_state=0)` : method === "ward" ? `AgglomerativeClustering(${k})` : `DBSCAN(eps=${c.radius.toFixed(3)}, min_samples=5)`}.fit_predict(X), index=df.index)`, "# the largest cluster is number 1, as in the studio. A few rows on the border can fall on the other side", "order = group[group >= 0].value_counts().index", 'df["Cluster"] = group.map({g: f"Cluster {i + 1}" for i, g in enumerate(order)}).fillna("Noise")'],
        })}><Tag className="h-3.5 w-3.5" />Save clusters as a column</button>
      )}>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <Segments label="Method" value={method} options={METHODS} onChange={(m) => { setMethod(m); setRadius(null); }} />
          {method !== "dbscan" ? <div className="w-52"><Slide label="Clusters" value={k} min={2} max={10} onChange={setPicked} format={(v) => (picked === null ? `${v} (advised)` : String(v))} /></div> : <div className="w-52"><Slide label="Radius" value={radius ?? c?.radius ?? 1} min={0.1} max={Math.max((c?.radius ?? 1) * 2.5, 1)} step={0.05} onChange={setRadius} format={(v) => v.toFixed(2)} /></div>}
          {c && <p className="pb-2 text-[12px] tabular-nums text-zinc-600">{many(c.groups, "cluster")}{c.group.some((g) => g < 0) && `, ${many(c.group.filter((g) => g < 0).length, "row")} in none`}{c.index.length < rows.length && `. Found in ${c.index.length.toLocaleString("en")} rows at random`}</p>}
        </div>
      </Card>
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-3">
        <Card
          title={method === "dbscan" ? "Which radius?" : method === "ward" ? "How rows join up" : "How many clusters?"} note={method === "ward" ? "Joins from the bottom up. Colours show the cut" : method === "dbscan" ? "Crowded places become clusters. A good radius is where this curve bends up" : `Higher silhouette is better. ${advised} ${advised === 1 ? "cluster separates" : "clusters separate"} best`} height="h-[260px]"
        >
          <Waiting job={method === "kmeans" ? counts : cluster} text="Grouping rows">{choosing && <Plot data={choosing.data as never[]} layout={choosing.layout} onPick={method === "kmeans" ? (p) => setPicked(counts.result?.[p.index]?.k ?? null) : undefined} label="Help with choosing the clusters" />}</Waiting>
        </Card>
        <Card title="What makes each cluster" note="Distance from the average of all rows, in standard deviations" height="h-[260px]"><Waiting job={cluster} text="Grouping rows">{heat ? <Plot data={heat.data as never[]} layout={heat.layout} label="Average of each column in each cluster" /> : <p className={EMPTY}>No cluster was found. Try a larger radius.</p>}</Waiting></Card>
        <Card title="How clear are they?" note={knives ? `Average silhouette ${knives.mean.toFixed(2)}: ${knives.mean > 0.5 ? "well separated" : knives.mean > 0.25 ? "some overlap" : "weakly separated, so treat these clusters with care"}` : undefined} height="h-[260px]"><Waiting job={cluster} text="Grouping rows">{knives ? <Plot data={knives.data as never[]} layout={knives.layout} label="Silhouette of each row" /> : <p className={EMPTY}>At least two clusters are needed.</p>}</Waiting></Card>
      </div>
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <Card title="Unusual rows" note="Isolation forest: how few random cuts it takes to set a row apart" height="h-[300px]">
          <div className="flex h-full flex-col gap-3"><div className="min-h-0 flex-1"><Waiting job={shape} text="Looking for anomalies">{scores && <Plot {...scores} label="Anomaly scores of all rows" />}</Waiting></div><Slide label="Mark the most unusual" value={cut} min={0.5} max={10} step={0.5} onChange={setCut} format={(v) => `${v}%`} /></div>
        </Card>
        <Card title="Why they stand out" note={s ? `${many(s.odd.filter((v) => v >= line).length, "row")} marked. What is furthest from the average comes first` : undefined} plain height="max-h-[300px] overflow-auto [scrollbar-width:thin]" extra={(
          <button type="button" className={ACTION} disabled={!whole || shape.busy} onClick={() => apply({ type: "add_column", name: "Anomaly", values: rows.map((_, i) => oddOf[i] >= line), source: "an isolation forest", python: ["from sklearn.ensemble import IsolationForest", `X = pd.get_dummies(df[${features}], dtype=float)`, `df["Anomaly"] = IsolationForest(n_estimators=150, contamination=${cut / 100}, random_state=0).fit_predict(X.fillna(X.median())) == -1`] })}><Tag className="h-3.5 w-3.5" />Mark in a new column</button>
        )}>
          <table className="w-full"><thead><tr><th className={TH}>Row</th><th className={TH}>Score</th><th className={TH}>Stands out in</th></tr></thead><tbody>
            {odd.map((q) => <tr key={q.i} className={TR}><td className={cn(TD, "font-semibold text-zinc-900")}>{q.i + 1}</td><td className={TD}>{q.score.toFixed(3)}</td><td className={cn(TD, "!whitespace-normal")}>{q.why.length ? q.why.map((w) => <span key={w.n} className="mr-3 inline-block">{w.n} <b className="font-semibold text-zinc-900">{nice(w.v)}</b> <span className={w.z > 0 ? "text-brand" : "text-rose-600"}>({w.z > 0 ? "+" : "−"}{Math.abs(w.z).toFixed(1)} SD)</span></span>) : "An unusual combination of ordinary values"}</td></tr>)}
          </tbody></table>
        </Card>
      </div>
    </div>
  );
}

/** The joins of hierarchical clustering as brackets. Only the top of a large tree is drawn. */
function tree(merges: Merge[], group: Int32Array, color: (i: number) => string, grey: string) {
  const n = merges.length + 1;
  const LEAVES = 60;
  const top = n + merges.length - 1;
  const from = Math.max(merges.length - LEAVES + 1, 0); // joins below this are shown as one leaf
  const one = (i: number): number | null => {
    if (i < n) return group[i];
    const [a, b] = [one(merges[i - n].a), one(merges[i - n].b)];
    return a === b ? a : null;
  };
  let next = 0;
  const lines = new Map<string, { x: (number | null)[]; y: (number | null)[] }>();
  const walk = (i: number): number => {
    const m = i - n;
    if (m < from) return next++;
    const [a, b] = [walk(merges[m].a), walk(merges[m].b)];
    const low = (c: number) => (c - n < from ? 0 : merges[c - n].height);
    const whole = one(i);
    const key = whole === null ? grey : color(Math.max(whole, 0));
    const line = lines.get(key) ?? { x: [], y: [] };
    line.x.push(a, a, b, b, null);
    line.y.push(low(merges[m].a), merges[m].height, merges[m].height, low(merges[m].b), null);
    lines.set(key, line);
    return (a + b) / 2;
  };
  walk(top);
  return { data: [...lines].map(([c, l]) => ({ type: "scatter", mode: "lines", x: l.x, y: l.y, line: { color: c, width: 1.6 }, hovertemplate: "Joined at %{y:.2f}<extra></extra>" })), layout: { xaxis: { showticklabels: false, showgrid: false, zeroline: false }, yaxis: { title: "Distance" } } };
}
