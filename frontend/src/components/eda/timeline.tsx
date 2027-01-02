"use client";

import { useMemo, useState } from "react";
import { Segments } from "@/components/surface/parts";
import { addsUp, groupable, labelsOf, mainNumber, measures, numbersOf, timesOf } from "@/lib/math/eda-frame";
import { AGGREGATES, seriesOf, STEPS, usualStep, type Aggregate, type Step } from "@/lib/math/eda-time";
import { meanOf } from "@/lib/math/eda-stats";
import { dateText, EMPTY, Facts, many, nice, Pick, pText, share, Slide, useCalm, useChoice, useJob, Waiting, type Work } from "./bits";
import { calendarSpec, WEEKDAYS } from "./more-charts";
import { Key } from "./overview";
import { Card, fade, Plot, useLook } from "./plot";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const iso = (t: number) => new Date(t).toISOString();
const AHEAD: Record<Step, [number, number, number]> = { hour: [24, 168, 48], day: [7, 120, 28], week: [4, 52, 12], month: [3, 36, 12], quarter: [2, 16, 4], year: [1, 10, 3] };

export function Timeline({ work }: { work: Work }) {
  const { profile, rows } = work;
  const look = useLook();
  const dates = profile.datetimeColumns;
  const numbers = useMemo(() => measures(profile), [profile]);
  const [when, setWhen] = useChoice(dates);
  const [what, setWhat] = useChoice(numbers, mainNumber(profile));
  const times = useMemo(() => (when ? timesOf(rows, when) : new Float64Array()), [rows, when]);
  const usual = useMemo(() => usualStep(times), [times]);
  const [asked, setAsked] = useState<Step | null>(null);
  const step = asked ?? usual;
  const perStep = useMemo(() => times.filter(Number.isFinite).length / Math.max(seriesOf(times, times, step, "count").values.filter(Boolean).length, 1), [times, step]);
  const [how, setHow] = useState<Aggregate | null>(null);
  const reduce: Aggregate = how ?? (perStep > 1.05 && addsUp(what) ? "sum" : "mean");
  const [season, setSeason] = useState("auto");
  const [far, setFar] = useState<number | null>(null);
  const ahead = far ?? AHEAD[step][2];
  const calm = useCalm(ahead);
  const splits = useMemo(() => groupable(profile, 8).filter((g) => g !== what), [profile, what]);
  const [split, setSplit] = useState("");
  const by = splits.includes(split) ? split : "";
  const job = useJob("time", useMemo(() => (when && what ? ([times, numbersOf(rows, what), step, reduce, season === "auto" ? null : Number(season), calm] as [Float64Array, Float64Array, Step, Aggregate, number | null, number]) : null), [when, what, times, rows, step, reduce, season, calm]));
  const r = job.result;
  const [view, setView] = useState<"all" | "parts">("all");

  const chart = useMemo(() => {
    if (!r) return null;
    const x = r.series.times.map(iso);
    const v = r.series.values;
    if (view === "parts") {
      const rowsOf = [["Series", v, look.series[0]], ["Trend", r.parts.trend, look.series[1]], ...(r.season > 1 ? [["Season", r.parts.season, look.series[2]]] : []), ["Rest", r.parts.rest, look.soft]] as [string, number[], string][];
      const n = rowsOf.length;
      const layout: Record<string, unknown> = { xaxis: { type: "date", anchor: `y${n}` }, margin: { l: 58, r: 12, t: 6, b: 28 } };
      rowsOf.forEach(([name], i) => (layout[`yaxis${i ? i + 1 : ""}`] = { domain: [1 - (i + 0.9) / n, 1 - i / n], title: name, nticks: 4 }));
      return { data: rowsOf.map(([name, y, color], i) => ({ type: name === "Rest" ? "bar" : "scatter", mode: "lines", x, y, yaxis: `y${i ? i + 1 : ""}`, line: { color, width: 1.7 }, marker: { color: fade(color, 0.7) }, hovertemplate: `%{x|%d %b %Y}<br>${name} %{y:.4g}<extra></extra>` })), layout };
    }
    if (by) {
      const l = labelsOf(rows, by, 8);
      const nums = numbersOf(rows, what);
      return {
        data: l.levels.map((name, k) => {
          const s = seriesOf(times.map((t, i) => (l.codes[i] === k ? t : NaN)), nums, step, reduce);
          const full = new Set(s.filled);
          return { type: "scatter", mode: "lines", name, x: s.times.map(iso), y: s.values.map((q, i) => (full.has(i) ? null : q)), line: { color: look.of(k), width: 1.6 }, hovertemplate: `${name}<br>%{x|%d %b %Y}: %{y:.4g}<extra></extra>` };
        }),
        layout: { showlegend: true, xaxis: { type: "date" }, yaxis: { title: what } },
      };
    }
    const f = r.forecast;
    const fx = f?.times.map(iso) ?? [];
    const last = [x[x.length - 1], v[v.length - 1]] as const;
    const band = (lo: number[], hi: number[], a: number) => ({ type: "scatter", mode: "lines", x: [last[0], ...fx, ...[...fx].reverse()], y: [last[1], ...hi, ...[...lo].reverse()], fill: "toself", fillcolor: fade(look.series[1], a), line: { width: 0 }, hoverinfo: "skip" });
    return {
      data: [
        { type: "scatter", mode: "lines", x, y: v, line: { color: fade(look.series[0], r.rolling.length > 60 ? 0.45 : 1), width: 1.5 }, hovertemplate: `%{x|%d %b %Y}<br>${what} %{y:.5g}<extra></extra>` },
        { type: "scatter", mode: "lines", x, y: r.rolling.map((q) => (Number.isFinite(q) ? q : null)), line: { color: look.series[0], width: 2.4 }, hoverinfo: "skip" },
        ...(f ? [band(f.low, f.high, 0.12), band(f.low80, f.high80, 0.16), { type: "scatter", mode: "lines", x: [last[0], ...fx], y: [last[1], ...f.values], line: { color: look.series[1], width: 2.2 }, hovertemplate: "%{x|%d %b %Y}<br>Forecast %{y:.5g}<extra></extra>" }] : []),
        { type: "scatter", mode: "markers", x: r.odd.map((i) => x[i]), y: r.odd.map((i) => v[i]), marker: { color: look.series[2], size: 9, line: { color: look.ink.paper, width: 1.5 } }, hovertemplate: "Unusual: %{x|%d %b %Y}<br>%{y:.5g}<extra></extra>" },
      ],
      layout: { xaxis: { type: "date" }, yaxis: { title: what } },
    };
  }, [r, view, by, rows, times, step, reduce, what, look]);

  const lags = useMemo(() => {
    if (!r) return null;
    const bar = 1.96 / Math.sqrt(r.series.values.length);
    const sticks = (v: number[], axis: string, color: string) => ({ type: "bar", x: v.slice(1).map((_, i) => i + 1), y: v.slice(1), yaxis: axis, width: 0.55, marker: { color: v.slice(1).map((q) => (Math.abs(q) > bar ? color : fade(color, 0.3))) }, hovertemplate: "%{x} steps earlier: %{y:.2f}<extra></extra>" });
    return {
      data: [sticks(r.acf, "y", look.series[0]), sticks(r.pacf, "y2", look.series[2])],
      layout: { xaxis: { title: `${STEPS[step]}s earlier`, anchor: "y2" }, yaxis: { domain: [0.54, 1], title: "ACF", range: [-1, 1] }, yaxis2: { domain: [0, 0.46], title: "PACF", range: [-1, 1] }, shapes: ["y", "y2"].map((a) => ({ type: "rect", x0: 0, x1: 1, xref: "paper", y0: -bar, y1: bar, yref: a, fillcolor: fade(look.soft, 0.12), line: { width: 0 } })) },
    };
  }, [r, step, look]);
  const cycle = useMemo(() => {
    if (!r || r.season < 2) return null;
    const names = r.cycle.map((c) => {
      const d = new Date(r.series.times[c.at]);
      return step === "day" && r.season === 7 ? WEEKDAYS[(d.getUTCDay() + 6) % 7] : step === "month" && r.season === 12 ? MONTHS[d.getUTCMonth()] : step === "quarter" ? `Q${Math.floor(d.getUTCMonth() / 3) + 1}` : step === "hour" && r.season === 24 ? `${d.getUTCHours()}:00` : String(c.at + 1);
    });
    const order = r.cycle.map((_, i) => i);
    const fixed = step === "day" && r.season === 7 ? WEEKDAYS : step === "month" && r.season === 12 ? MONTHS : null;
    if (fixed) order.sort((a, b) => fixed.indexOf(names[a]) - fixed.indexOf(names[b]));
    const c = order.map((i) => r.cycle[i]);
    const x = order.map((i) => names[i]);
    return { data: [{ type: "scatter", mode: "lines", x: [...x, ...[...x].reverse()], y: [...c.map((q) => q.high), ...c.map((q) => q.low).reverse()], fill: "toself", fillcolor: fade(look.series[0], 0.14), line: { width: 0 }, hoverinfo: "skip" }, { type: "scatter", mode: "lines+markers", x, y: c.map((q) => q.mid), line: { color: look.series[0], width: 2.4 }, marker: { size: r.season > 40 ? 0 : 7 }, hovertemplate: "%{x}: %{y:+.4g} from the trend<extra></extra>" }], layout: { xaxis: { type: "category", nticks: 14 }, yaxis: { title: "Above or below the trend" } } };
  }, [r, step, look]);
  const calendar = useMemo(() => {
    if (!when || !what) return null;
    return calendarSpec(times, numbersOf(rows, what), reduce, look.scale);
  }, [times, rows, when, what, reduce, look]);

  if (!dates.length) return <Card title="Time" plain><p className={EMPTY}>This table has no date column. If one was read as text, open it on the Overview page and choose Date.</p></Card>;
  if (!what) return <Card title="Time" plain><p className={EMPTY}>A number column is needed to follow over time.</p></Card>;
  const trial = r?.forecast?.trial;
  const seasons = [{ id: "auto", label: r && season === "auto" ? `Found: ${r.season > 1 ? `every ${r.season}` : "none"}` : "Find it" }, { id: "1", label: "None" }, ...({ hour: [24, 168], day: [7, 30, 365], week: [13, 26, 52], month: [3, 6, 12], quarter: [4], year: [] }[step]).map((m) => ({ id: String(m), label: `Every ${m}` }))];
  const grow = r ? r.trend.slope * r.series.values.length : 0;
  return (
    <div className="space-y-3 sm:space-y-4">
      <Card title="What to follow" plain>
        <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-4 xl:grid-cols-7">
          <Pick label="Date" value={when} options={dates} onChange={(v) => { setWhen(v); setAsked(null); }} />
          <Pick label="Value" value={what} options={numbers} onChange={(v) => { setWhat(v); setHow(null); }} />
          <Pick label="One point for each" value={step} options={Object.entries(STEPS).map(([id, label]) => ({ id, label }))} onChange={(v) => { setAsked(v as Step); setSeason("auto"); setFar(null); }} />
          <Pick label="Combine rows by" value={reduce} options={Object.entries(AGGREGATES).map(([id, label]) => ({ id, label }))} onChange={(v) => setHow(v as Aggregate)} />
          <Pick label="Season" value={seasons.some((s) => s.id === season) ? season : "auto"} options={seasons} onChange={setSeason} />
          <Pick label="Separate lines for" value={by} options={[{ id: "", label: "Nothing" }, ...splits]} onChange={(v) => { setSplit(v); setView("all"); }} />
          <Slide label="Forecast" value={Math.min(ahead, AHEAD[step][1])} min={AHEAD[step][0]} max={AHEAD[step][1]} onChange={setFar} format={(v) => many(v, step)} />
        </div>
      </Card>
      <Card title={`${what} over time`} note={r ? `${many(r.series.values.length, step)} from ${dateText(r.series.times[0], step)}${r.series.filled.length ? `, ${r.series.filled.length} with no data` : ""}` : undefined} height="h-[400px]" extra={(
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {view === "all" && !by && r && <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-600"><Key color={look.series[0]}>{r.window}-{step} average</Key>{r.forecast && <Key color={look.series[1]}>Forecast, 80% and 95%</Key>}{r.odd.length > 0 && <span className="flex items-center gap-1.5"><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: look.series[2] }} />Unusual</span>}</div>}
          <Segments label="View" value={view} options={[{ id: "all", label: "Series" }, { id: "parts", label: "Trend and season" }] as const} onChange={setView} />
        </div>
      )}>
        <Waiting job={job} text="Following the series">{chart && <Plot data={chart.data as never[]} layout={chart.layout} label={`${what} over time`} />}</Waiting>
      </Card>
      {r && (
        <Card title="In short" plain>
          <Facts items={[
            { name: "Trend", value: r.trend.p < 0.05 ? (r.trend.slope > 0 ? "Rising" : "Falling") : "None clear", note: `${nice(grow, 3)} over the whole time, p ${r.trend.p < 0.001 ? "< 0.001" : `= ${pText(r.trend.p)}`}` },
            { name: "Season", value: r.season > 1 ? `Every ${many(r.season, step)}` : "None clear", note: r.season > 1 ? `explains ${share(r.parts.seasonStrength)} of what the trend leaves` : undefined },
            { name: "Unusual points", value: r.odd.length.toLocaleString("en"), note: r.odd.length ? `first on ${dateText(r.series.times[r.odd[0]], step)}` : "beyond 4 robust deviations" },
            ...(r.forecast ? [{ name: `Next ${many(r.forecast.values.length, step)}`, value: nice(meanOf(r.forecast.values), 4), note: `on average, against ${nice(meanOf(r.series.values.slice(-r.forecast.values.length)), 4)} before` }] : []),
            ...(trial ? [{ name: "Forecast tested", value: Number.isFinite(trial.mape) ? `${share(trial.mape)} off` : `${nice(trial.mae, 3)} off`, note: `on the last ${many(trial.truth.length, step)}, ${trial.mae < trial.naive ? `${share(1 - trial.mae / trial.naive)} better than` : "no better than"} repeating the last ${r.season > 1 ? "season" : "value"}` }] : []),
          ]} />
          {r.forecast && <p className="mt-3 text-[11.5px] tabular-nums text-zinc-500">Holt–Winters smoothing with {r.forecast.weights.map((w) => `${w.name} = ${w.value.toFixed(2)}`).join(", ")}{r.odd.length > 0 && r.odd.length <= r.series.values.length * 0.05 ? `. It is fitted without the ${many(r.odd.length, "unusual point")}, but tested against the real values` : ""}</p>}
        </Card>
      )}
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
        <Card title="Does the past repeat?" note="Link with itself some steps earlier. Bars beyond the grey band are more than chance" height="h-[300px]"><Waiting job={job} text="Working">{lags && <Plot data={lags.data as never[]} layout={lags.layout} label="Autocorrelation" />}</Waiting></Card>
        <Card title="One season" note={cycle ? "Median and middle half, with the trend taken out" : undefined} height="h-[300px]">{cycle ? <Plot data={cycle.data as never[]} layout={cycle.layout} label="Typical season" /> : <p className={EMPTY}>{r ? "No pattern repeats clearly. Choose a length under Season to try one." : "Working…"}</p>}</Card>
      </div>
      {calendar && <Card title="Calendar" note={`${AGGREGATES[reduce]} of ${what} on each day${times.length ? ", darker is more" : ""}`.replace("darker", look.ink.dark ? "brighter" : "darker")} height="h-[190px]"><Plot data={calendar.data as never[]} layout={calendar.layout} label={`${what} on each day`} /></Card>}
    </div>
  );
}
