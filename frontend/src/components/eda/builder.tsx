"use client";

import { useEffect, useMemo, useState } from "react";
import { Code2, Pause, Pin, Play, RotateCcw, Search, X } from "lucide-react";
import { copyText, PanelTitle, Segments, Toggle } from "@/components/surface/parts";
import { useIsMobile } from "@/hooks/use-mobile";
import type { DatasetProfile } from "@/lib/math/eda-engine";
import { addsUp, groupable, mainNumber, measures } from "@/lib/math/eda-frame";
import { STEPS } from "@/lib/math/eda-time";
import { cn } from "@/lib/utils";
import { ACTION, Chips, EMPTY, INPUT, many, Pick, Slide, type Work } from "./bits";
import { chartSpec, columnsFor, fitted, formOf, FORMS, FRESH, missingFor, nearRows, NONE, playable, SCALE_NAMES, stagesOf, stageText, type Option, type PlotlyChartConfig, type PlotlyChartType } from "./charts";
import { noteOf } from "./chart-kit";
import { chartPython } from "./export";
import { Card, Plot, useLook } from "./plot";

/** What the user turned or zoomed to, so that the PDF report shows the same view */
export interface View { of: string; camera?: unknown; ranges: Record<string, unknown> }
export const viewKey = (c: PlotlyChartConfig) => JSON.stringify([c.chartType, c.xCol, c.yCol, c.zCol, c.sizeCol, c.multiCols, c.logX, c.logY, c.unit, c.playCol, c.trim, c.per]);

const TOTALS = [{ id: "mean", label: "Mean" }, { id: "median", label: "Median" }, { id: "sum", label: "Sum" }, { id: "count", label: "Number of rows" }, { id: "min", label: "Minimum" }, { id: "max", label: "Maximum" }];
const GROUPS = [...new Set(FORMS.map((f) => f.group))];
const TRENDS = [{ id: "line", label: "Straight line" }, { id: "curve", label: "Parabola" }, { id: "local", label: "Local (LOWESS)" }, { id: "none", label: "None" }];

/** Charts worth a look with this table, from what its columns are and how they move together */
export function ideas(profile: DatasetProfile): { title: string; cfg: Partial<PlotlyChartConfig> & { chartType: PlotlyChartType } }[] {
  const numbers = measures(profile);
  const labels = groupable(profile, 12).filter((g) => !numbers.includes(g));
  // Two columns that are nearly the same say little about each other
  const pair = profile.correlations.strongestPairs.find((p) => numbers.includes(p.colA) && numbers.includes(p.colB) && Math.abs(p.pearson) < 0.995);
  const [date, label] = [profile.datetimeColumns[0], labels[0]];
  const main = mainNumber(profile);
  const how = addsUp(main) ? "sum" : "mean";
  const out: ReturnType<typeof ideas> = [];
  if (!missingFor("streamtube", profile) && /flow|field|vector|velocity/i.test(`${profile.name} ${numbers.join(" ")}`)) {
    const axes = numbers.slice(0, 3);
    const flow = numbers.filter((n) => /^(u|v|w)($|[ _\d(])|[ _(](u|v|w)($|[ _)])|velocity/i.test(n)).slice(0, 3);
    const rest = numbers.find((n) => !axes.includes(n) && !flow.includes(n));
    if (flow.length === 3) {
      const at = { xCol: axes[0], yCol: axes[1], zCol: axes[2], uCol: flow[0], vCol: flow[1], wCol: flow[2] };
      out.push({ title: "Paths through the flow", cfg: { chartType: "streamtube", ...at } }, { title: "Direction and speed", cfg: { chartType: "cone", ...at } });
      if (rest) out.push({ title: `${rest} through space`, cfg: { chartType: "volume", ...at, sizeCol: rest } }, { title: `Shells of ${rest}`, cfg: { chartType: "isosurface", ...at, sizeCol: rest } });
    }
  }
  if (pair) out.push({ title: `${pair.colB} against ${pair.colA}`, cfg: { chartType: "scatter", xCol: pair.colA, yCol: pair.colB, colorCol: label ?? NONE } });
  if (date && main) out.push({ title: `${main} over time`, cfg: { chartType: label && addsUp(main) ? "area" : "line", xCol: date, yCol: main, colorCol: label ?? NONE, aggMethod: how } });
  if (date && main) out.push({ title: `${main} through the week`, cfg: { chartType: "rose", xCol: date, yCol: main } });
  if (main && label) out.push({ title: `${main} by ${label}`, cfg: { chartType: "raincloud", xCol: main, colorCol: label } });
  if (labels.length > 1 && main) out.push({ title: `${main} by ${labels[0]} and ${labels[1]}`, cfg: { chartType: "heatmap", xCol: labels[0], yCol: labels[1], zCol: main } });
  if (numbers.length > 2) out.push({ title: "Every pair at once", cfg: { chartType: "pairplot", multiCols: [...new Set([pair?.colA, pair?.colB, main, ...numbers])].filter((n): n is string => Boolean(n)).slice(0, 4), colorCol: label ?? NONE, trim: true } });
  if (pair && profile.rowCount > 400) out.push({ title: "Where rows crowd together", cfg: { chartType: "density3d", xCol: pair.colA, yCol: pair.colB } });
  const third = numbers.find((n) => n !== pair?.colA && n !== pair?.colB);
  if (pair && third) out.push({ title: "Three numbers in space", cfg: { chartType: "scatter3d", xCol: pair.colA, yCol: pair.colB, zCol: third, colorCol: label ?? NONE, shadows: true, trim: true } });
  if (labels.length > 1) out.push({ title: labels.slice(0, 3).join(" to "), cfg: { chartType: "sankey", multiCols: labels.slice(0, 3) } });
  if (label && numbers.length > 2) out.push({ title: `Profile of each ${label}`, cfg: { chartType: "radar", colorCol: label, multiCols: numbers.slice(0, 7) } });
  return out.slice(0, 9);
}
/** What the builder opens on */
export const firstChart = (profile: DatasetProfile): PlotlyChartConfig => fitted({ ...FRESH, ...ideas(profile)[0]?.cfg }, profile);

interface Props { work: Work; chart: PlotlyChartConfig; onChart: (c: PlotlyChartConfig) => void; pins: PlotlyChartConfig[]; onPins: (p: PlotlyChartConfig[]) => void; onView: (v: View) => void }

export function Builder({ work, chart, onChart, pins, onPins, onView }: Props) {
  const { profile, rows } = work;
  const look = useLook();
  const cfg = useMemo(() => fitted(chart, profile), [chart, profile]);
  const form = formOf(cfg.chartType);
  const reason = missingFor(cfg.chartType, profile);

  /* A chart can play through the stages of a column, such as the months of a year */
  const stages = useMemo(() => stagesOf(rows, profile, cfg.playCol), [rows, profile, cfg.playCol]);
  const [stage, setStage] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const last = (stages?.names.length ?? 0) - 1;
  const now = stages && stage !== null ? Math.min(stage, last) : null;
  useEffect(() => {
    if (!playing || last < 1) return;
    const t = setInterval(() => setStage((v) => (v === null || v >= last ? 0 : v + 1)), 800);
    return () => clearInterval(t);
  }, [playing, last]);

  const narrow = useIsMobile();
  const spec = useMemo(() => (reason ? null : chartSpec(rows, profile, cfg, look, { narrow, only: stages && now !== null ? (i) => stages.of[i] === now : null })), [reason, rows, profile, cfg, look, narrow, stages, now]);
  const far = useMemo(() => { const near = reason ? null : nearRows(rows, cfg); return near ? rows.length - near.rows.length : 0; }, [reason, rows, cfg]);
  const [query, setQuery] = useState("");
  const [row, setRow] = useState<number | null>(null);
  const [turn, setTurn] = useState(0); // a new number draws the chart afresh, with its first view
  const change = (next: PlotlyChartConfig) => {
    if (next.playCol !== cfg.playCol || next.chartType !== cfg.chartType) {
      setStage(null);
      setPlaying(false);
    }
    onChart(next);
  };
  const set = (some: Partial<PlotlyChartConfig>) => change({ ...cfg, ...some });
  const layout = useMemo(() => spec && { ...spec.layout, uirevision: viewKey(cfg) }, [spec, cfg]);
  const shown = useMemo(() => ideas(profile), [profile]);
  const words = query.trim().toLowerCase();
  const found = FORMS.filter((f) => !words || `${f.label} ${f.group} ${f.about}`.toLowerCase().includes(words));
  const has = (o: Option) => form.options?.includes(o) ?? false;
  const none = { id: NONE, label: "None" };
  const colors = form.color === "any" ? profile.columns.filter((c) => c.type !== "datetime").map((c) => c.name) : groupable(profile, 200);
  const code = chartPython(cfg, work);
  const record = row !== null ? rows[row] : null;
  const same = (c: PlotlyChartConfig) => JSON.stringify(c) === JSON.stringify(cfg);
  const slot = (key: "xCol" | "yCol" | "zCol" | "sizeCol", s?: readonly [string, string]) => s && <Pick label={s[0]} value={cfg[key]} options={columnsFor(s[1] as "number", profile)} onChange={(v) => set({ [key]: v })} />;
  const counting = (has("agg") || has("total")) && cfg.aggMethod === "count";
  // The place that holds the number being added up, which counting rows does not need
  const value = cfg.chartType === "heatmap" ? "zCol" : "yCol";
  const split = cfg.colorCol !== NONE && profile.columns.find((c) => c.name === cfg.colorCol)?.type !== "numerical";
  const play = playable(profile);

  return (
    <div className="space-y-3 sm:space-y-4">
      {shown.length > 0 && (
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none]" role="group" aria-label="Suggested charts">
          {shown.map((s) => <button key={s.title} type="button" onClick={() => { change({ ...FRESH, colorScale: cfg.colorScale, ...s.cfg }); setRow(null); }} className="glass-pill shrink-0 cursor-pointer rounded-2xl px-3.5 py-2 text-left"><span className="block text-[12px] font-semibold text-zinc-900">{s.title}</span><span className="block text-[10.5px] text-zinc-500">{formOf(s.cfg.chartType).label}</span></button>)}
        </div>
      )}
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_270px] xl:h-[660px] xl:grid-cols-[218px_minmax(0,1fr)_270px] xl:grid-rows-[minmax(0,1fr)]">
        <Card title="Chart" note={`${FORMS.length} types`} plain className="lg:max-xl:col-span-2" height="xl:flex-1 xl:flex xl:flex-col">
          <div className="xl:hidden"><Pick label="Chart type" hidden value={cfg.chartType} options={FORMS.map((f) => ({ id: f.id, label: `${f.group}: ${f.label}`, off: missingFor(f.id, profile) !== null }))} onChange={(id) => set({ chartType: id as PlotlyChartType })} /></div>
          <label className="relative mb-2 hidden xl:block"><span className="sr-only">Search chart types</span><Search aria-hidden className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className={cn(INPUT, "pl-8")} /></label>
          <div className="-mx-2 hidden min-h-0 flex-1 overflow-y-auto px-2 [scrollbar-width:thin] xl:block">
            {GROUPS.map((g) => {
              const list = found.filter((f) => f.group === g);
              return list.length > 0 && (
                <div key={g} className="mb-3">
                  <h3 className="mb-1 px-2 text-[10.5px] font-medium text-zinc-500">{g}</h3>
                  {list.map((f) => {
                    const why = missingFor(f.id, profile);
                    return <button key={f.id} type="button" aria-pressed={f.id === cfg.chartType} disabled={why !== null} title={why ?? f.about} onClick={() => { set({ chartType: f.id }); setRow(null); }} className={cn("block w-full cursor-pointer truncate rounded-lg px-2 py-1.5 text-left text-[12.5px] transition-colors disabled:cursor-default disabled:opacity-40", f.id === cfg.chartType ? "bg-brand/10 font-semibold text-brand" : "text-zinc-700 enabled:hover:bg-black/[0.03] dark:enabled:hover:bg-foreground/[0.05]")}>{f.label}</button>;
                  })}
                </div>
              );
            })}
            {!found.length && <p className="px-2 text-[12px] text-zinc-500">No chart type matches.</p>}
          </div>
        </Card>

        <Card
          title={`${spec?.title ?? form.label}${stages && now !== null ? `, ${stageText(stages, now)}` : ""}`} note={(spec?.data.length && noteOf(spec)) || form.about}
          height="h-[420px] sm:h-[500px] xl:h-auto xl:flex-1"
          extra={(
            <div className="flex flex-wrap items-center gap-2">
              {spec?.data.length ? <button type="button" className={ACTION} onClick={() => void copyText(code.join("\n"), "Python code copied")}><Code2 className="h-3.5 w-3.5" />Python</button> : null}
              <button type="button" className={ACTION} onClick={() => setTurn((v) => v + 1)} aria-label="Back to the first view" title="Back to the first view"><RotateCcw className="h-3.5 w-3.5" /></button>
              <button type="button" className={ACTION} disabled={!spec?.data.length || pins.some(same) || pins.length >= 12} onClick={() => onPins([...pins, cfg])}><Pin className="h-3.5 w-3.5" />{pins.some(same) ? "On the board" : "Pin"}</button>
            </div>
          )}
        >
          {spec && layout && spec.data.length ? (
            <div className="flex h-full flex-col">
              {spec.warning && <p className="mb-2 text-[12px] text-amber-700">{spec.warning}</p>}
              <div className="min-h-0 flex-1"><Plot key={`${cfg.chartType}-${turn}`} data={spec.data} layout={layout} label={`${spec.title}. ${spec.note ?? ""}`} onPick={(p) => { if (typeof p.data === "number") setRow(spec.index ? spec.index[p.data] : p.data); }} onView={(v) => onView({ of: viewKey(cfg), ...v })} /></div>
              {stages && last > 0 && (
                <div className="mt-2 flex items-center gap-3">
                  <button type="button" onClick={() => setPlaying((v) => !v)} aria-label={playing ? "Pause" : `Play through ${cfg.playCol}`} className="apple-clay-blue flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-white">{playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-px" />}</button>
                  <input type="range" min={0} max={last} value={now ?? 0} aria-label={cfg.playCol} aria-valuetext={stageText(stages, now)} onChange={(e) => { setPlaying(false); setStage(Number(e.target.value)); }} className="h-5 min-w-0 flex-1 cursor-pointer accent-[var(--brand)]" />
                  <span className="w-28 truncate text-right text-[12.5px] font-semibold tabular-nums text-zinc-900">{stageText(stages, now)}</span>
                  <button type="button" disabled={now === null} onClick={() => { setPlaying(false); setStage(null); }} className={ACTION}>All rows</button>
                </div>
              )}
            </div>
          ) : <p className={EMPTY}>{reason ?? spec?.warning}</p>}
        </Card>

        <Card title="Settings" plain height="xl:flex-1 overflow-y-auto -mr-2 pr-2 [scrollbar-width:thin]">
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
              {slot("xCol", form.x)}
              {!(counting && value === "yCol") && slot("yCol", form.y)}
              {!(counting && value === "zCol") && slot("zCol", form.z)}
              {slot("sizeCol", form.size)}
              {form.vector && (["uCol", "vCol", "wCol"] as const).map((k, i) => <Pick key={k} label={`Flow along ${"XYZ"[i]}`} value={cfg[k]} options={columnsFor("number", profile)} onChange={(v) => set({ [k]: v })} />)}
              {form.color && <Pick label={form.color === "groups" ? "Groups" : "Colour by"} value={cfg.colorCol} options={form.color === "groups" ? colors : [none, ...colors]} onChange={(v) => set({ colorCol: v })} />}
              {has("agg") && <Pick label="Show" value={cfg.aggMethod} options={TOTALS} onChange={(v) => set({ aggMethod: v as PlotlyChartConfig["aggMethod"] })} />}
              {has("total") && <Pick label="Show" value={cfg.aggMethod === "count" ? "count" : "sum"} options={TOTALS.filter((t) => t.id === "sum" || t.id === "count")} onChange={(v) => set({ aggMethod: v as "sum" })} />}
              {has("corr") && <Pick label="Measure" value={cfg.corrMethod} options={[{ id: "pearson", label: "Pearson (straight line)" }, { id: "spearman", label: "Spearman (ranks)" }]} onChange={(v) => set({ corrMethod: v as "pearson" })} />}
              {has("trend") && <Pick label="Trend" value={cfg.trend} options={TRENDS} onChange={(v) => set({ trend: v as "line" })} />}
              {has("per") && profile.datetimeColumns.includes(cfg.xCol) && <Pick label="Step" value={cfg.per} options={[{ id: "auto", label: "Automatic" }, ...Object.entries(STEPS).map(([id, label]) => ({ id, label }))]} onChange={(v) => set({ per: v as "auto" })} />}
              {has("cycle") && <Pick label="Cycle" value={cfg.cycle} options={[{ id: "weekday", label: "Days of the week" }, { id: "month", label: "Months of the year" }, { id: "hour", label: "Hours of the day" }]} onChange={(v) => set({ cycle: v as "weekday" })} />}
              {has("scale") && (form.color !== "any" || !split) && <Pick label="Colour scale" value={cfg.colorScale} options={SCALE_NAMES} onChange={(v) => set({ colorScale: v })} />}
              {has("play") && play.length > 0 && <Pick label="Play through" value={cfg.playCol} options={[{ id: NONE, label: "Nothing" }, ...play]} onChange={(v) => { set({ playCol: v }); }} />}
            </div>
            {has("unit") && <div><span className="mb-1 block text-[11px] font-medium text-zinc-500">Bars show</span><Segments label="Bars show" wide value={cfg.unit} options={[{ id: "rows", label: "Rows" }, { id: "share", label: "Share" }, { id: "density", label: "Density" }] as const} onChange={(unit) => set({ unit })} /></div>}
            {has("skin") && <div><span className="mb-1 block text-[11px] font-medium text-zinc-500">Skin</span><Segments label="Skin" wide value={cfg.skin} options={[{ id: "hull", label: "Around rows" }, { id: "points", label: "Through rows" }] as const} onChange={(skin) => set({ skin })} /></div>}
            {form.multi && <Chips label="Columns" all={form.multi === "number" ? columnsFor("number", profile) : groupable(profile, 40)} on={cfg.multiCols} least={form.least ?? 2} extra={<span />} onChange={(v) => set({ multiCols: v })} />}
            {has("bins") && <Slide label="Bins" value={cfg.bins} min={5} max={60} onChange={(v) => set({ bins: v })} />}
            {has("smooth") && <Slide label="Smoothing" value={cfg.kdeBandwidth} min={0.3} max={2.5} step={0.1} onChange={(v) => set({ kdeBandwidth: v })} format={(v) => `${v.toFixed(1)}×`} />}
            {has("marker") && <Slide label="Dot size" value={cfg.markerSize} min={3} max={14} onChange={(v) => set({ markerSize: v })} />}
            {has("trend") && split && cfg.trend !== "none" && <Toggle label="One trend for each colour" on={cfg.perGroup} onChange={(perGroup) => set({ perGroup })} />}
            {has("plane") && <Toggle label="Plane of best fit" on={cfg.trend !== "none"} onChange={(on) => set({ trend: on ? "line" : "none" })} />}
            {has("shadows") && <Toggle label="Shadows on the walls" on={cfg.shadows} onChange={(shadows) => set({ shadows })} />}
            {has("trim") && far > 0 && <Toggle label="Leave out far-off values" note={`${many(far, "row")} far from all others`} on={cfg.trim} onChange={(trim) => set({ trim })} />}
            {has("logx") && <Toggle label={has("logy") ? "Log scale across" : "Log scale"} on={cfg.logX} onChange={(logX) => set({ logX })} />}
            {has("logy") && <Toggle label={has("logx") ? "Log scale up" : "Log scale"} on={cfg.logY} onChange={(logY) => set({ logY })} />}
            <details className="group border-t border-black/[0.06] pt-3 dark:border-foreground/[0.08]">
              <summary className="cursor-pointer text-[12px] font-semibold text-zinc-900">Title and axis names</summary>
              <div className="mt-3 space-y-2">
                {([["customTitle", "Title"], ["customXLabel", "Across"], ["customYLabel", "Up"], ...(form.z ? [["customZLabel", "Third axis"]] : [])] as [keyof PlotlyChartConfig, string][]).map(([k, n]) => <input key={k} aria-label={n} placeholder={n} value={cfg[k] as string} onChange={(e) => set({ [k]: e.target.value })} className={INPUT} />)}
              </div>
            </details>
          </div>
        </Card>
      </div>

      {record && (
        <Card title={`Row ${(row! + 1).toLocaleString("en")}`} plain extra={<button type="button" onClick={() => setRow(null)} aria-label="Close the row" className="cursor-pointer text-zinc-500 hover:text-zinc-900"><X className="h-4 w-4" /></button>}>
          <dl className="grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-4 lg:grid-cols-6">{work.headers.map((h) => <div key={h} className="min-w-0"><dt className="truncate text-[11px] text-zinc-500">{h}</dt><dd className="truncate text-[12.5px] font-semibold tabular-nums text-zinc-900">{record[h] === null || record[h] === undefined ? "empty" : String(record[h])}</dd></div>)}</dl>
        </Card>
      )}

      {pins.length > 0 && (
        <section aria-label="Board">
          <PanelTitle extra={<button type="button" onClick={() => onPins([])} className="cursor-pointer text-[12px] font-semibold text-brand">Clear the board</button>}>Board <span className="font-normal text-zinc-500">also printed in the PDF report</span></PanelTitle>
          <div className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">{pins.map((p, i) => <Pinned key={`${i}-${viewKey(p)}`} work={work} cfg={p} onOpen={() => change(p)} onRemove={() => onPins(pins.filter((_, j) => j !== i))} />)}</div>
        </section>
      )}
    </div>
  );
}

function Pinned({ work, cfg, onOpen, onRemove }: { work: Work; cfg: PlotlyChartConfig; onOpen: () => void; onRemove: () => void }) {
  const look = useLook();
  const spec = useMemo(() => {
    const now = fitted(cfg, work.profile);
    return missingFor(now.chartType, work.profile) ? null : chartSpec(work.rows, work.profile, now, look, { plain: true });
  }, [cfg, work, look]);
  return (
    <Card title={spec?.title ?? formOf(cfg.chartType).label} note={spec ? noteOf(spec) : undefined} height="h-[260px]" extra={<div className="flex gap-3 text-[11.5px] font-semibold"><button type="button" onClick={onOpen} className="cursor-pointer text-brand">Edit</button><button type="button" onClick={onRemove} className="cursor-pointer text-zinc-500 hover:text-zinc-900">Remove</button></div>}>
      {spec?.data.length ? <Plot data={spec.data} layout={spec.layout as Record<string, unknown>} label={spec.title} /> : <p className={EMPTY}>{spec?.warning ?? "The table no longer has the columns for this chart."}</p>}
    </Card>
  );
}
