"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, OctagonAlert, Wand2 } from "lucide-react";
import { useSize } from "@/components/surface/charts";
import { Segments } from "@/components/surface/parts";
import { sharpen } from "@/components/network/paint";
import type { ColumnProfile, ColumnSemanticType, DataInsight } from "@/lib/math/eda-engine";
import { labelsOf, mainNumber, numbersOf, timesOf } from "@/lib/math/eda-frame";
import { gapsOf, type Cause } from "@/lib/math/eda-gaps";
import { qualityOf, suggestSteps } from "@/lib/math/eda-recipe";
import { density, finite, fitDistributions, histogram, normalAt, sampleIndex, shapeStats, shapiro, sorted } from "@/lib/math/eda-stats";
import { cn } from "@/lib/utils";
import { ACTION, dateText, EMPTY, kindName, KindIcon, many, nice, Pick, PRIMARY, pText, type Work } from "./bits";
import { Card, fade, Plot, useLook } from "./plot";
import { Guide, Summary } from "./summary";

/* ------------------------------------------------------------------ */
/* Small pictures of a column                                          */
/* ------------------------------------------------------------------ */

/** The shape of a column in a few bars */
export const Spark = memo(function Spark({ rows, column, width = 92, height = 26 }: { rows: Work["rows"]; column: ColumnProfile; width?: number; height?: number }) {
  const look = useLook();
  const bars = useMemo(() => {
    if (column.type === "categorical" || column.type === "boolean") return labelsOf(rows, column.name, 12).counts;
    return histogram(column.type === "datetime" ? timesOf(rows, column.name) : numbersOf(rows, column.name), 18).counts;
  }, [rows, column]);
  const top = Math.max(...bars, 1);
  const wide = width / Math.max(bars.length, 1);
  return (
    <svg width={width} height={height} aria-hidden className="block shrink-0">
      {bars.map((n, i) => <rect key={i} x={i * wide + 0.5} y={height - Math.max((n / top) * (height - 1), n ? 1.5 : 0)} width={Math.max(wide - 1.2, 1)} height={Math.max((n / top) * (height - 1), n ? 1.5 : 0)} rx="1" fill={fade(look.series[0], column.type === "numerical" || column.type === "datetime" ? 0.75 : 0.4)} />)}
    </svg>
  );
});

/* ------------------------------------------------------------------ */
/* One column up close                                                 */
/* ------------------------------------------------------------------ */

const VIEWS = [{ id: "shape", label: "Distribution" }, { id: "qq", label: "Q–Q" }, { id: "ecdf", label: "Cumulative" }] as const;

function NumberView({ work, column }: { work: Work; column: ColumnProfile }) {
  const look = useLook();
  const [view, setView] = useState<(typeof VIEWS)[number]["id"]>("shape");
  const [whole, setWhole] = useState(false);
  const made = useMemo(() => {
    const v = finite(numbersOf(work.rows, column.name));
    const s = shapeStats(v)!;
    // A few values far off would squeeze all others into one bar
    const reach = 4 * (s.q3 - s.q1);
    const near = v.filter((x) => x >= s.q1 - reach && x <= s.q3 + reach);
    const ends = near.reduce(([a, b], x) => [Math.min(a, x), Math.max(b, x)], [Infinity, -Infinity]);
    const far = reach > 0 && s.max - s.min > 2 * (ends[1] - ends[0]) ? v.length - near.length : 0;
    const seen = far && !whole ? near : v;
    const bins = histogram(seen);
    const curve = density(seen, 160);
    const sample = v.length > 5000 ? sampleIndex(v.length, 5000).map((i) => v[i]) : v;
    return { v, seen, far, ends: far && !whole ? ends : [s.min, s.max], bins, curve, s, fits: column.uniqueCount > 8 ? fitDistributions(sample, curve.x) : [], normal: shapiro(sample) };
  }, [work.rows, column, whole]);
  const { v, seen, far, ends, bins, curve, s, fits, normal } = made;
  const best = fits[0];
  const chart = useMemo(() => {
    const [blue, rose, amber] = look.series;
    if (view === "shape") {
      const scale = v.length * bins.step; // the curves are drawn in rows, like the bars
      return {
        data: [
          { type: "bar", x: bins.counts.map((_, i) => bins.from + (i + 0.5) * bins.step), y: bins.counts, width: bins.step, marker: { color: fade(blue, 0.28), line: { color: fade(blue, 0.5), width: 0.8 } }, customdata: bins.counts.map((_, i) => `${nice(bins.from + i * bins.step)} to ${nice(bins.from + (i + 1) * bins.step)}`), hovertemplate: "%{customdata}<br>%{y} rows<extra></extra>" },
          { type: "scatter", mode: "lines", x: curve.x, y: curve.y.map((y) => y * seen.length * bins.step), line: { color: blue, width: 2.2 }, hoverinfo: "skip" },
          ...(best ? [{ type: "scatter", mode: "lines", x: curve.x, y: best.pdf.map((y) => Math.min(y * scale, Math.max(...bins.counts) * 1.4)), line: { color: rose, width: 1.8, dash: "4px,3px" }, hoverinfo: "skip" }] : []),
          { type: "box", x: seen.length > 4000 ? sampleIndex(seen.length, 4000).map((i) => seen[i]) : seen, yaxis: "y2", boxpoints: "outliers", marker: { color: amber, size: 3.5, opacity: 0.7 }, line: { color: look.soft, width: 1.3 }, fillcolor: fade(look.ink.strong, 0.05), hoverinfo: "x" },
        ],
        layout: {
          bargap: 0, margin: { l: 40, r: 8, t: 4, b: 30 }, xaxis: { range: [ends[0] - ((ends[1] - ends[0]) * 0.03 || 1), ends[1] + ((ends[1] - ends[0]) * 0.03 || 1)] }, yaxis: { domain: [0, 0.86], title: "Rows" }, yaxis2: { domain: [0.89, 1], showticklabels: false, showgrid: false, zeroline: false },
          shapes: [[s.mean, look.ink.strong, "solid"], [s.median, look.soft, "dot"]].map(([x, color, dash]) => ({ type: "line", x0: x, x1: x, y0: 0, y1: 0.86, yref: "paper", line: { color, width: 1.2, dash } })),
        },
      };
    }
    const list = sorted(v);
    const at = list.length > 1500 ? sampleIndex(list.length, 1500) : list.map((_, i) => i);
    if (view === "qq") {
      const x = at.map((i) => normalAt((i + 0.5) / list.length));
      const y = at.map((i) => list[i]);
      return {
        data: [
          { type: "scatter", mode: "lines", x: [x[0], x[x.length - 1]], y: [x[0], x[x.length - 1]].map((z) => s.mean + z * s.sd), line: { color: rose, width: 1.6, dash: "4px,3px" }, hoverinfo: "skip" },
          { type: "scattergl", mode: "markers", x, y, marker: { color: fade(blue, 0.7), size: 5 }, hovertemplate: "Normal score %{x:.2f}<br>Value %{y:.4g}<extra></extra>" },
        ],
        layout: { xaxis: { title: "Normal quantile" }, yaxis: { title: column.name } },
      };
    }
    return {
      data: [{ type: "scatter", mode: "lines", x: at.map((i) => list[i]), y: at.map((i) => (i + 1) / list.length), line: { color: blue, width: 2.2, shape: "hv" }, fill: "tozeroy", fillcolor: fade(blue, 0.07), hovertemplate: "%{y:.1%} of rows are at most %{x:.4g}<extra></extra>" }],
      layout: { xaxis: { title: column.name }, yaxis: { tickformat: ".0%", range: [0, 1.02] } },
    };
  }, [view, v, seen, ends, bins, curve, best, s, look, column.name]);

  const outliers = column.numStats!.iqrOutlierCount;
  const list: [string, string][] = [
    ["Mean", nice(s.mean)], ["95% interval", `${nice(s.ci[0], 3)} to ${nice(s.ci[1], 3)}`], ["Median", nice(s.median)], ["Trimmed mean", nice(s.trimmed)],
    ["Std deviation", nice(s.sd)], ["MAD", nice(s.mad)], ["IQR", nice(s.q3 - s.q1)], ["Range", `${nice(s.min, 3)} to ${nice(s.max, 3)}`],
    ["Skewness", nice(s.skew, 3)], ["Kurtosis", nice(s.kurtosis, 3)], ["Outliers (1.5 IQR)", outliers.toLocaleString("en")], ["Variation", Number.isFinite(s.cv) ? `${(s.cv * 100).toFixed(0)}%` : "–"],
  ];
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Segments label="View" value={view} options={VIEWS} onChange={setView} />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-600">
          {view === "shape" && <><Key color={look.series[0]}>Density</Key>{best && <Key color={look.series[1]} dashed>{best.name} fit</Key>}<Key color={look.ink.strong}>Mean</Key><Key color={look.soft} dashed>Median</Key></>}
          {view === "qq" && <Key color={look.series[1]} dashed>Perfectly normal</Key>}
          {view === "shape" && far > 0 && <span>{whole ? "" : `${many(far, "value")} far off ${far === 1 ? "is" : "are"} left out. `}<button type="button" onClick={() => setWhole((o) => !o)} className="cursor-pointer font-semibold text-brand">{whole ? `Leave out ${many(far, "far-off value")}` : "Show all"}</button></span>}
        </div>
      </div>
      <div className="mt-3 h-[250px] shrink-0 lg:h-auto lg:min-h-[200px] lg:flex-1"><Plot {...chart} label={`${VIEWS.find((o) => o.id === view)!.label} of ${column.name}`} /></div>
      <p className="mt-2 text-[12px] leading-relaxed text-zinc-600">
        {best && <>Closest match: <b className="font-semibold text-zinc-900">{best.name}</b> ({best.params.map(([n, x]) => `${n} = ${nice(x, 3)}`).join(", ")}; largest gap {(best.ks * 100).toFixed(1)}%)</>}
        {best && normal && ". "}
        {normal && <>Shapiro–Wilk W = {normal.w.toFixed(3)}, p {normal.p < 0.001 ? "< 0.001" : `= ${pText(normal.p)}`}: {normal.p < 0.05 ? "not normally distributed" : "no sign against a normal distribution"}.</>}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 border-t border-black/[0.06] pt-2 dark:border-foreground/[0.08] sm:grid-cols-3 xl:grid-cols-4">
        {list.map(([n, x]) => <div key={n} className="flex items-baseline justify-between gap-2 py-1 text-[12px]"><dt className="truncate text-zinc-500">{n}</dt><dd className="whitespace-nowrap font-semibold tabular-nums text-zinc-900">{x}</dd></div>)}
      </dl>
    </div>
  );
}

export function Key({ color, dashed, children }: { color: string; dashed?: boolean; children: React.ReactNode }) {
  return <span className="flex items-center gap-1.5"><svg width="16" height="4" aria-hidden><line x1="0" x2="16" y1="2" y2="2" stroke={color} strokeWidth="2.4" strokeDasharray={dashed ? "4 3" : undefined} /></svg>{children}</span>;
}

function LabelView({ work, column }: { work: Work; column: ColumnProfile }) {
  const look = useLook();
  const { levels, counts, folded } = useMemo(() => {
    const l = labelsOf(work.rows, column.name, 20);
    const order = l.levels.map((_, i) => i).sort((a, b) => l.counts[b] - l.counts[a]);
    return { levels: order.map((i) => l.levels[i]), counts: order.map((i) => l.counts[i]), folded: l.folded };
  }, [work.rows, column]);
  const n = counts.reduce((a, b) => a + b, 0) || 1;
  const entropy = counts.reduce((s, c) => s - (c ? (c / n) * Math.log2(c / n) : 0), 0);
  const chart = useMemo(() => {
    const total = counts.map((_, i) => counts.slice(0, i + 1).reduce((a, b) => a + b, 0) / n);
    return {
      data: [
        { type: "bar", x: levels, y: counts, marker: { color: levels.map((l, i) => (folded && i === levels.length - 1 && /Other|others/.test(l) ? look.quiet : fade(look.series[0], 0.82))), cornerradius: 4 }, customdata: counts.map((c) => c / n), hovertemplate: "%{x}<br>%{y} rows (%{customdata:.1%})<extra></extra>" },
        { type: "scatter", mode: "lines+markers", x: levels, y: total.map((t) => t * counts[0]), line: { color: look.series[2], width: 1.8 }, marker: { size: 4.5 }, customdata: total, hovertemplate: "These and all to the left: %{customdata:.1%}<extra></extra>" },
      ],
      layout: { bargap: 0.28, xaxis: { type: "category", tickangle: levels.length > 8 ? -35 : 0 }, yaxis: { title: "Rows" } },
    };
  }, [levels, counts, folded, n, look]);
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-600"><Key color={look.series[0]}>Rows</Key><Key color={look.series[2]}>Running share</Key></div>
      <div className="mt-3 h-[300px] lg:h-auto lg:min-h-[240px] lg:flex-1"><Plot {...chart} label={`Rows for each value of ${column.name}`} /></div>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 border-t border-black/[0.06] pt-2 dark:border-foreground/[0.08] sm:grid-cols-4">
        {[["Different values", column.uniqueCount.toLocaleString("en")], ["Most common", levels[0] ?? "–"], ["Its share", `${((100 * (counts[0] ?? 0)) / n).toFixed(1)}%`], ["Entropy", `${entropy.toFixed(2)} bits`]].map(([k, x]) => <div key={k} className="py-1 text-[12px]"><dt className="text-zinc-500">{k}</dt><dd className="truncate font-semibold text-zinc-900">{x}</dd></div>)}
      </dl>
    </div>
  );
}

function DateView({ work, column }: { work: Work; column: ColumnProfile }) {
  const look = useLook();
  const times = useMemo(() => finite(timesOf(work.rows, column.name)), [work.rows, column]);
  const chart = useMemo(() => ({ data: [{ type: "histogram", x: times.map((t) => new Date(t).toISOString()), nbinsx: 60, marker: { color: fade(look.series[0], 0.8) }, hovertemplate: "%{x}<br>%{y} rows<extra></extra>" }], layout: { xaxis: { type: "date" }, yaxis: { title: "Rows" } } }), [times, look]);
  const [lo, hi] = [times.reduce((a, b) => Math.min(a, b), Infinity), times.reduce((a, b) => Math.max(a, b), -Infinity)];
  return (
    <div className="flex h-full flex-col">
      <div className="h-[300px] lg:h-auto lg:min-h-[240px] lg:flex-1"><Plot {...chart} label={`Rows over time by ${column.name}`} /></div>
      <p className="mt-2 text-[12px] text-zinc-600">From {dateText(lo)} to {dateText(hi)}, {many(Math.round((hi - lo) / 86_400_000) + 1, "day")}, with {many(column.uniqueCount, "different date")}. The Time page looks for trend and season.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Where the gaps are                                                  */
/* ------------------------------------------------------------------ */

function Gaps({ work }: { work: Work }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = useLook();
  const columns = useMemo(() => work.profile.columns.slice(0, 40), [work.profile]);
  const top = 20;
  useEffect(() => {
    const c = canvas.current && sharpen(canvas.current, w, h);
    if (!c) return;
    const wide = w / columns.length;
    const tall = h - top;
    const n = work.rows.length;
    const lines = Math.min(n, Math.floor(tall));
    columns.forEach((col, j) => {
      c.fillStyle = fade(look.ink.strong, look.ink.dark ? 0.13 : 0.07);
      c.beginPath();
      c.roundRect(j * wide + 1, top, wide - 2, tall, 4);
      c.fill();
      c.fillStyle = look.series[1];
      // Every gap is marked, even where many rows share one line of the picture
      if (col.missingCount) work.rows.forEach((r, i) => (r[col.name] === null || r[col.name] === undefined) && c.fillRect(j * wide + 1, top + (i / n) * tall, wide - 2, Math.max(tall / lines, 1)));
    });
    c.font = `500 10.5px ${getComputedStyle(canvas.current!).fontFamily}`;
    c.fillStyle = look.soft;
    c.textAlign = "center";
    columns.forEach((col, j) => {
      let t = col.name;
      while (t.length > 1 && c.measureText(t).width > wide - 4) t = t.slice(0, -1);
      if (wide > 24) c.fillText(t === col.name ? t : `${t.slice(0, -1)}…`, (j + 0.5) * wide, 11);
    });
  }, [work.rows, columns, w, h, look]);
  return <div ref={ref} className="h-full w-full" role="img" aria-label={`Empty cells by column: ${columns.filter((c) => c.missingCount).map((c) => `${c.name} ${c.missingCount}`).join(", ") || "none"}`}><canvas ref={canvas} className="h-full w-full" /></div>;
}

/* ------------------------------------------------------------------ */
/* The page                                                            */
/* ------------------------------------------------------------------ */

const SIGNS = { critical: [OctagonAlert, "text-rose-600"], warning: [AlertTriangle, "text-amber-600"], positive: [CheckCircle2, "text-emerald-600"], info: [Info, "text-zinc-400"] } as const;
const TYPES: ColumnSemanticType[] = ["numerical", "categorical", "boolean", "datetime"];

export function Overview({ work, insights, column, onColumn }: { work: Work; insights: DataInsight[]; column: string; onColumn: (c: string) => void }) {
  const { profile, rows, apply } = work;
  const look = useLook();
  const quality = useMemo(() => qualityOf(profile, rows), [profile, rows]);
  const steps = useMemo(() => suggestSteps(profile, rows), [profile, rows]);
  const shown = profile.columns.find((c) => c.name === column) ?? profile.columns.find((c) => c.name === mainNumber(profile)) ?? profile.columns[0];
  const gaps = useMemo(() => gapsOf(profile, rows), [profile, rows]);
  // What to act on first, and what kind of table this is last
  const order = ["critical", "warning", "positive", "info"];
  const findings = [...insights].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity) || Number(a.id === "structure_overview") - Number(b.id === "structure_overview"));
  const arc = 2 * Math.PI * 42;
  const score = Math.round(quality.score);
  const tone = score >= 90 ? look.ink.green() : score >= 70 ? look.ink.amber() : look.ink.rose();
  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Card title="Data quality" note="Five checks, weighted by how much harm each fault does" plain>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <div className="relative h-[112px] w-[112px] shrink-0">
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img" aria-label={`Quality ${quality.score.toFixed(0)} out of 100`}>
                <circle cx="50" cy="50" r="42" fill="none" stroke={look.ink.line(0.07)} strokeWidth="8" />
                <circle cx="50" cy="50" r="42" fill="none" stroke={tone} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(arc * quality.score) / 100} ${arc}`} className="transition-[stroke-dasharray] duration-700" />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-[28px] font-bold leading-none tracking-tight tabular-nums text-zinc-900">{score}</span><span className="mt-1 text-[10.5px] text-zinc-500">out of 100</span></div>
            </div>
            <ul className="min-w-[230px] flex-1 space-y-2">
              {quality.parts.map((p) => (
                <li key={p.name} title={`Counts for ${p.weight}% of the score`}>
                  <div className="flex items-baseline justify-between gap-3 text-[12px]"><span className="font-semibold text-zinc-900">{p.name}</span><span className="truncate text-[11px] text-zinc-500">{p.note}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/[0.06] dark:bg-foreground/[0.09]"><div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.max(p.score, 1)}%`, background: p.score >= 90 ? look.ink.green() : p.score >= 70 ? look.ink.amber() : look.ink.rose() }} /></div>
                </li>
              ))}
            </ul>
          </div>
        </Card>
        <Card title="Recommended steps" note={steps.length ? "Each one can be undone, and appears in Prepare" : undefined} plain extra={steps.length > 1 ? <button type="button" className={PRIMARY} onClick={() => apply(...steps.map((s) => s.action))}><Wand2 className="h-3.5 w-3.5" />Apply all {steps.length}</button> : undefined}>
          {steps.length ? (
            <ul className="-mr-2 grid max-h-[260px] grid-cols-1 gap-x-8 overflow-y-auto pr-2 [scrollbar-width:thin] sm:grid-cols-2">
              {steps.map((s) => (
                <li key={s.title} className="flex items-center gap-3 border-b border-black/[0.05] py-2 dark:border-foreground/[0.07]">
                  <div className="min-w-0 flex-1"><p className="truncate text-[12.5px] font-semibold text-zinc-900">{s.title}</p><p className="truncate text-[11.5px] text-zinc-500" title={s.why}>{s.why}</p></div>
                  <button type="button" className={ACTION} onClick={() => apply(s.action)} aria-label={`Apply: ${s.title}`}>Apply</button>
                </li>
              ))}
            </ul>
          ) : <p className={cn(EMPTY, "!min-h-24")}>Nothing needs fixing. This table is ready to analyse.</p>}
        </Card>
      </div>

      <div className="grid gap-3 sm:gap-4 lg:h-[620px] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[minmax(0,1fr)]">
        <Card title="Columns" note={`${profile.numericalColumns.length} numbers, ${profile.categoricalColumns.length + profile.booleanColumns.length} categories, ${many(profile.datetimeColumns.length, "date")}`} plain height="max-h-[420px] lg:max-h-none lg:flex-1 overflow-y-auto -mx-2 [scrollbar-width:thin]">
          <ul role="listbox" aria-label="Columns">
            {profile.columns.map((c) => (
              <li key={c.name} role="option" aria-selected={c === shown}>
                <button type="button" onClick={() => onColumn(c.name)} className={cn("flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors", c === shown ? "bg-brand/10" : "hover:bg-black/[0.03] dark:hover:bg-foreground/[0.05]")}>
                  <KindIcon type={c.type} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-semibold text-zinc-900">{c.name}</span>
                    <span className="block truncate text-[11px] tabular-nums text-zinc-500">{c.numStats ? `mean ${nice(c.numStats.mean, 3)}` : many(c.uniqueCount, c.type === "datetime" ? "date" : "value")}{c.isPotentialId ? ", identifier" : c.isConstant ? ", constant" : ""}{c.missingCount ? <span className="text-rose-600">, {c.missingPct}% empty</span> : ""}</span>
                  </span>
                  <Spark rows={rows} column={c} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card
          key={shown.name} title={shown.name} note={`${shown.count.toLocaleString("en")} values, ${shown.missingCount ? `${shown.missingCount.toLocaleString("en")} empty` : "none empty"}`} height="lg:flex-1"
          extra={<Pick label={`Read ${shown.name} as`} hidden value={shown.type} options={TYPES.map((t) => ({ id: t, label: kindName(t) }))} onChange={(to) => apply({ type: "convert", column: shown.name, to: to as ColumnSemanticType })} className="w-32" />}
        >
          {shown.count === 0 ? <p className={EMPTY}>This column is empty.</p> : shown.numStats ? <NumberView work={work} column={shown} /> : shown.type === "datetime" ? <DateView work={work} column={shown} /> : <LabelView work={work} column={shown} />}
        </Card>
      </div>

      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Card title="Findings" note="Found without being asked" plain height="max-h-[420px] overflow-y-auto -mr-2 pr-2 [scrollbar-width:thin] lg:max-h-none lg:min-h-[320px] lg:grow lg:basis-0">
          <ul>
            {findings.map((f) => {
              const [Icon, color] = SIGNS[f.severity];
              const target = f.columns?.find((c) => profile.columns.some((p) => p.name === c));
              return (
                <li key={f.id} className="flex gap-3 border-t border-black/[0.05] py-2.5 first:border-t-0 first:pt-0 dark:border-foreground/[0.07]">
                  <Icon aria-hidden className={cn("mt-0.5 h-4 w-4 shrink-0", color)} />
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-semibold text-zinc-900">{target ? <button type="button" onClick={() => onColumn(target)} className="cursor-pointer text-left hover:text-brand">{f.title}</button> : f.title}</p>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-zinc-600">{f.explanation}</p>
                    <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">{f.evidence}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card title="Where the gaps are" note={profile.totalMissingCells ? "Every row from top to bottom, and what the gaps depend on" : "No cell is empty"}>
          <div className={gaps.length ? "h-[170px]" : "h-[300px]"}><Gaps work={work} /></div>
          {gaps.length > 0 && (
            <ul className="mt-4 space-y-2.5 pr-1 sm:max-h-[150px] sm:overflow-y-auto [scrollbar-width:thin]">
              {gaps.map((g) => (
                <li key={g.column} className="text-[12px] leading-relaxed text-zinc-600">
                  <button type="button" onClick={() => onColumn(g.column)} className="cursor-pointer font-semibold text-zinc-900 hover:text-brand">{g.column}</button>, {many(g.missing, "gap")}. {g.causes.length ? <>{g.causes.map((c) => because(c, g.column)).join(" ")} <span className="text-amber-700">Not random, so leaving these rows out would tilt the results.</span></> : "No other column explains them, so they look random."}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <Summary work={work} onColumn={onColumn} />
      <Guide />
    </div>
  );
}

/** A cause of gaps in words */
function because(c: Cause, column: string): string {
  if (c.kind === "time") return `Most lie between ${dateText(c.from)} and ${dateText(c.to)}.`;
  if (c.kind === "both") return `In ${many(c.rows, "row")}, ${c.column} is empty too.`;
  if (c.kind === "label") return `They are more common where ${c.column} is ${c.level}: ${(c.share * 100).toFixed(1)}% of rows against ${(c.rest * 100).toFixed(1)}%.`;
  return `${c.column} is ${c.empty > c.filled ? "higher" : "lower"} where ${column} is empty (median ${nice(c.empty, 3)} against ${nice(c.filled, 3)}).`;
}
