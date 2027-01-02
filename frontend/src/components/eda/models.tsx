"use client";

import { useMemo, useState } from "react";
import { useSize } from "@/components/surface/charts";
import type { DataRow } from "@/lib/math/eda-engine";
import { Segments } from "@/components/surface/parts";
import { fieldOf, fieldsOf, groupable, labelsOf, mainNumber, measures, numbersOf } from "@/lib/math/eda-frame";
import { aucOf, MAIN, MODELS, type ModelId, type ShownTree } from "@/lib/math/eda-models";
import { finite, histogram, linksOf, lineFit, meanOf, quantile, sdOf, sorted } from "@/lib/math/eda-stats";
import { cn } from "@/lib/utils";
import { Chips, EMPTY, Facts, many, nice, Pick, pText, share, Slide, TD, TH, TR, useChoice, useJob, Waiting, type Work } from "./bits";
import { brief } from "./chart-kit";
import { Key } from "./overview";
import { along, Card, cellAxes, fade, inkOn, onCells, Plot, useLook, type Look } from "./plot";

export function Models({ work }: { work: Work }) {
  const { profile } = work;
  const look = useLook();
  const targets = useMemo(() => {
    const small = new Set(groupable(profile, 10));
    return profile.columns.filter((c) => small.has(c.name) || measures(profile).includes(c.name)).map((c) => c.name);
  }, [profile]);
  const numbers = useMemo(() => measures(profile), [profile]);
  const [target, setTarget] = useChoice(targets, mainNumber(profile));
  const both = numbers.includes(target) && groupable(profile, 10).includes(target);
  const [as, setAs] = useState<"number" | "class" | null>(null);
  const kind = both ? as ?? "number" : numbers.includes(target) ? "number" : "class";
  /* A few far-off answers can outweigh everything else a model is scored on */
  const near = useMemo(() => {
    if (kind !== "number") return null;
    const v = numbersOf(work.rows, target);
    const list = sorted(finite(v));
    const [a, b] = [quantile(list, 0.25), quantile(list, 0.75)];
    const index = work.rows.map((_, i) => i).filter((i) => !(v[i] < a - 4 * (b - a) || v[i] > b + 4 * (b - a)));
    const far = work.rows.length - index.length;
    return b > a && far > 0 && far < work.rows.length * 0.05 ? { far, index, rows: index.map((i) => work.rows[i]) } : null;
  }, [work.rows, target, kind]);
  const [without, setWithout] = useState(false);
  const less = without ? near : null;
  const rows = less?.rows ?? work.rows;
  const possible = useMemo(() => fieldsOf(profile, rows).map((f) => f.name).filter((n) => n !== target), [profile, rows, target]);
  const [wanted, setWanted] = useState<string[] | null>(null);
  const on = useMemo(() => {
    const kept = (wanted ?? possible).filter((n) => possible.includes(n));
    return kept.length ? kept : possible;
  }, [wanted, possible]);
  const fields = useMemo(() => (target && on.length ? [...on.map((n) => fieldOf(profile, rows, n)), fieldOf(profile, rows, target, kind === "number" ? "number" : "label")] : null), [target, on, profile, rows, kind]);
  const compare = useJob("compare", useMemo(() => (fields ? ([fields, target] as [NonNullable<typeof fields>, string]) : null), [fields, target]));
  const board = compare.result;
  const [asked, setAsked] = useState<ModelId | null>(null);
  const best = board?.board[0].id ?? null;
  const id = asked ?? (best === "baseline" ? "linear" : best);
  const [about, setAbout] = useState<number | null>(null);
  const settled = !compare.busy && board !== null;
  const explain = useJob("explain", useMemo(() => (fields && id && settled ? ([fields, target, id, about ?? undefined] as [NonNullable<typeof fields>, string, ModelId, number | undefined]) : null), [fields, target, id, about, settled]));
  const e = explain.result;
  const scored = board?.board.find((b) => b.id === id) ?? null;
  const nameOf = (m: ModelId) => (board?.kind === "class" ? MODELS[m].classes : MODELS[m].name);

  /* A column that gives the answer away makes every model look perfect */
  const leaks = useMemo(() => {
    if (!fields) return [];
    const goal = fields[fields.length - 1];
    return fields.slice(0, -1).filter((f) => (linksOf([f, goal], "auto").cells[0][1]?.value ?? 0) ** 2 > 0.96).map((f) => f.name);
  }, [fields]);

  if (!targets.length || !possible.length) return <Card title="Models" plain><p className={EMPTY}>A column to predict and at least one other are needed.</p></Card>;
  const main = board ? MAIN[board.kind] : "";
  const base = board?.board.find((b) => b.id === "baseline")?.main ?? 0;
  const floor = board?.kind === "class" ? 0.5 : 0;
  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
        <Card title="What should be predicted?" note={board ? `${many(board.rows.length, "row")}${board.rows.length < board.all ? " at random" : ""}, each one predicted by a model that had not seen it (${board.folds} folds)` : undefined} plain>
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <Pick label="Predict" value={target} options={targets} onChange={(t) => { setTarget(t); setAsked(null); setAbout(null); setAs(null); }} className="min-w-44 flex-1" />
            {both && <div><span className="mb-1 block text-[11px] font-medium text-zinc-500">Treat as</span><Segments label="Treat as" value={kind} options={[{ id: "number", label: "Number" }, { id: "class", label: "Classes" }] as const} onChange={(k) => { setAs(k); setAsked(null); setAbout(null); }} /></div>}
          </div>
          <Chips label="From these columns" all={possible} on={on} onChange={setWanted} />
          <Target rows={rows} target={target} kind={kind} look={look} />
          {near && (
            <p className={cn("mt-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed", without ? "border-black/[0.07] text-zinc-600 dark:border-foreground/10" : "border-amber-200 bg-amber-50 text-amber-800")}>
              {without ? `${many(near.far, "row")} with a far-off ${target} ${near.far === 1 ? "is" : "are"} left out, from training and from the scores.` : `${many(near.far, "row")} ${near.far === 1 ? "has" : "have"} a ${target} far from all others, and can outweigh everything else in these scores.`}{" "}
              <button type="button" onClick={() => { setWithout(!without); setAbout(null); }} className="cursor-pointer font-semibold text-brand hover:underline">{without ? "Use every row" : near.far === 1 ? "Leave it out" : "Leave them out"}</button>
            </p>
          )}
          {leaks.length > 0 && <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-800">{leaks.join(" and ")} almost {leaks.length > 1 ? "give" : "gives"} the answer away. If {leaks.length > 1 ? "they are" : "it is"} only known afterwards, leave {leaks.length > 1 ? "them" : "it"} out.</p>}
        </Card>
        <Card title="Which model does best?" note={board ? `${main}, average and spread over the folds. Click one to explain it` : undefined} plain height="min-h-[240px]">
          <Waiting job={compare} text="Training five models">
            {board && (
              <ul className="space-y-1">
                {board.board.map((b) => {
                  const wide = Math.min(Math.max((b.main - floor) / (1 - floor), 0), 1);
                  return (
                    <li key={b.id}>
                      <button type="button" aria-pressed={b.id === id} disabled={b.id === "baseline"} onClick={() => setAsked(b.id)} className={cn("w-full rounded-xl px-2.5 py-2 text-left transition-colors", b.id === id ? "bg-brand/10" : b.id !== "baseline" && "cursor-pointer hover:bg-black/[0.03] dark:hover:bg-foreground/[0.05]")}>
                        <span className="flex items-baseline justify-between gap-3"><span className="text-[12.5px] font-semibold text-zinc-900">{nameOf(b.id)}{b.id === best && b.main > base && <span className="ml-2 rounded-full bg-brand px-2 py-px text-[10px] font-semibold text-white">Best</span>}</span><span className="text-[12.5px] font-bold tabular-nums text-zinc-900">{nice(b.main, 3)} <span className="font-normal text-zinc-500">± {b.sd.toFixed(2)}</span></span></span>
                        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-black/[0.06] dark:bg-foreground/[0.09]"><span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${wide * 100}%`, background: b.id === "baseline" ? look.quiet : b.id === id ? look.series[0] : fade(look.series[0], 0.45) }} /></span>
                        <span className="mt-1 block text-[11px] tabular-nums text-zinc-500">{MODELS[b.id].note}. {Object.entries(b.metrics).filter(([n]) => n !== main).map(([n, v]) => `${n} ${nice(v, 3)}`).join(", ")}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Waiting>
        </Card>
      </div>

      {board && scored && (board.kind === "number" ? <NumberResult truth={board.truth} said={scored.said.map((s) => s[0])} target={target} look={look} /> : <ClassResult key={`${target}-${id}`} truth={board.truth} said={scored.said} names={board.names} look={look} />)}

      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <Card title="What matters most" note={e ? `How much ${e.kind === "number" ? "R² falls" : "the log loss rises"} when one column is shuffled` : undefined} height="h-[360px]">
          <Waiting job={explain} text="Explaining the model">{e && <Plot data={[{ type: "bar", orientation: "h", y: [...e.importance].slice(0, 14).reverse().map((i) => i.from), x: [...e.importance].slice(0, 14).reverse().map((i) => i.drop), error_x: { type: "data", array: [...e.importance].slice(0, 14).reverse().map((i) => i.sd), color: look.soft, thickness: 1.2, width: 2.5 }, marker: { color: fade(look.series[0], 0.85), cornerradius: 4 }, hovertemplate: "%{y}: %{x:.3f}<extra></extra>" }]} layout={{ margin: { l: 108, r: 12, t: 4, b: 30 }, bargap: 0.34, yaxis: { showgrid: false } }} label="Importance of each column" />}</Waiting>
        </Card>
        <Card title="How each column moves the prediction" height="h-[360px]" note={e ? `Average over 120 rows, other columns as they are${e.about !== null ? `. Chance of ${e.names[e.about]}` : ". Thin lines are single rows"}` : undefined} extra={board?.kind === "class" && e && e.about !== null ? <Pick label="Class to explain" hidden value={String(about ?? e.about)} options={board.names.map((n, i) => ({ id: String(i), label: n }))} onChange={(v) => setAbout(Number(v))} className="w-36" /> : undefined}>
          <Waiting job={explain} text="Explaining the model">{e && <Effects effects={e.effects} chance={e.kind === "class"} look={look} />}</Waiting>
        </Card>
      </div>
      <Waiting job={explain} text="Explaining the model">{e && <Shapley key={`${target}-${id}-${e.about}`} shap={e.shap} index={less?.index ?? null} chance={e.kind === "class" ? e.names[e.about!] : null} target={target} look={look} />}</Waiting>
      {e && (
        <div className="space-y-3 sm:space-y-4">
          <Card title="The data as a few questions" note="A small tree for reading. Each box shows its share of the rows" height="h-[330px]"><Tree root={e.tree} names={e.names} look={look} /></Card>
          {e.table && (
            <Card title={e.table.odds ? "Odds ratios" : "Linear regression"} note={e.table.odds ? `How the odds of ${e.names[1]} change for one unit more. Logistic regression` : `R² ${nice(e.table.r2!, 3)}, adjusted ${nice(e.table.adjusted!, 3)}, F = ${nice(e.table.f!, 4)}, p ${e.table.p! < 0.001 ? "< 0.001" : `= ${pText(e.table.p!)}`}`} plain height="max-h-[380px] overflow-auto [scrollbar-width:thin]">
              <table className="w-full">
                <thead><tr><th className={TH}>Term</th><th className={cn(TH, "text-right")}>{e.table.odds ? "Odds ratio" : "Coefficient"}</th><th className={cn(TH, "text-right")}>95% interval</th><th className={cn(TH, "text-right")}>{e.table.odds ? "z" : "t"}</th><th className={cn(TH, "text-right")}>p</th></tr></thead>
                <tbody>{[...e.table.rows].sort((a, b) => Number(b.name === "Intercept") - Number(a.name === "Intercept") || Math.abs(b.stat) - Math.abs(a.stat)).map((r) => { const f = (v: number) => nice(e.table!.odds ? Math.exp(v) : v, 3); return <tr key={r.name} className={TR}><td className={cn(TD, "font-semibold text-zinc-900")}>{r.name}</td><td className={cn(TD, "text-right")}>{f(r.value)}</td><td className={cn(TD, "text-right")}>{f(r.range[0])} to {f(r.range[1])}</td><td className={cn(TD, "text-right")}>{nice(r.stat, 3)}</td><td className={cn(TD, "text-right", r.p < 0.05 ? "font-semibold text-zinc-900" : "text-zinc-500")}>{pText(r.p)}</td></tr>; })}</tbody>
              </table>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

/** What there is to predict, and what you would get without any model */
function Target({ rows, target, kind, look }: { rows: DataRow[]; target: string; kind: "number" | "class"; look: Look }) {
  const made = useMemo(() => {
    if (kind === "number") {
      const v = finite(numbersOf(rows, target));
      const h = histogram(v, 48);
      const [m, d] = [meanOf(v), sdOf(v)];
      return {
        say: <>Always guessing the average, {nice(m, 3)}, would be off by about <b className="font-semibold text-zinc-900">{nice(d, 3)}</b>.</>,
        data: [{ type: "bar", x: h.counts.map((_, i) => h.from + (i + 0.5) * h.step), y: h.counts, width: h.step, marker: { color: fade(look.series[0], 0.45), line: { color: look.ink.paper, width: 0.6 } }, hovertemplate: "%{x:.4g}: %{y} rows<extra></extra>" }],
        layout: { bargap: 0, margin: { l: 34, r: 8, t: 4, b: 24 }, yaxis: { nticks: 3 }, shapes: [{ type: "line", x0: m, x1: m, y0: 0, y1: 1, yref: "paper", line: { color: look.ink.strong, width: 1.3, dash: "4px,3px" } }] },
      };
    }
    const l = labelsOf(rows, target, 12);
    const all = l.counts.reduce((a, b) => a + b, 0) || 1;
    const top = l.counts.indexOf(Math.max(...l.counts));
    return {
      say: <>Always saying {l.levels[top]} would be right for <b className="font-semibold text-zinc-900">{share(l.counts[top] / all)}</b> of the rows.</>,
      data: [{ type: "bar", x: l.levels, y: l.counts.map((c) => c / all), marker: { color: l.levels.map((_, i) => fade(look.of(l.levels.length === 2 ? 0 : i), i === top || l.levels.length > 2 ? 0.8 : 0.4)), cornerradius: 4 }, customdata: l.counts, hovertemplate: "%{x}: %{customdata} rows (%{y:.1%})<extra></extra>" }],
      layout: { bargap: 0.4, margin: { l: 38, r: 8, t: 4, b: 24 }, xaxis: { type: "category" }, yaxis: { tickformat: ".0%", nticks: 3 } },
    };
  }, [rows, target, kind, look]);
  return (
    <div className="mt-5">
      <p className="text-[12px] text-zinc-600">{made.say}</p>
      <div className="mt-2 h-[150px]"><Plot data={made.data as never[]} layout={made.layout} label={`The values of ${target}`} /></div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

function NumberResult({ truth, said, target, look }: { truth: number[]; said: number[]; target: string; look: Look }) {
  const made = useMemo(() => {
    const rest = truth.map((t, i) => t - said[i]);
    const [lo, hi] = [...truth, ...said].reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
    const size = truth.length > 1500 ? 3.5 : 5.5;
    const s = sdOf(rest);
    const line = lineFit(said, rest.map(Math.abs));
    return {
      uneven: Boolean(line && line.r2 > 0.05 && line.slope > 0), s,
      fit: { data: [{ type: "scattergl", mode: "markers", x: truth, y: said, marker: { color: fade(look.series[0], truth.length > 1500 ? 0.3 : 0.5), size }, hovertemplate: "Actual %{x:.4g}<br>Predicted %{y:.4g}<extra></extra>" }, { type: "scatter", mode: "lines", x: [lo, hi], y: [lo, hi], line: { color: look.series[1], width: 1.6, dash: "4px,3px" }, hoverinfo: "skip" }], layout: { xaxis: { title: `Actual ${target}` }, yaxis: { title: "Predicted" } } },
      rest: { data: [{ type: "scattergl", mode: "markers", x: said, y: rest, marker: { color: fade(look.series[0], truth.length > 1500 ? 0.3 : 0.5), size }, hovertemplate: "Predicted %{x:.4g}<br>Off by %{y:.4g}<extra></extra>" }, { type: "histogram", y: rest, xaxis: "x2", nbinsy: 40, marker: { color: fade(look.series[0], 0.4) }, hoverinfo: "skip" }], layout: { bargap: 0.05, xaxis: { title: "Predicted", domain: [0, 0.82] }, xaxis2: { domain: [0.85, 1], showticklabels: false, showgrid: false }, yaxis: { title: "Actual − predicted" }, shapes: [{ type: "rect", x0: 0, x1: 0.82, xref: "paper", y0: -2 * s, y1: 2 * s, fillcolor: fade(look.series[0], 0.06), line: { width: 0 }, layer: "below" }] } },
    };
  }, [truth, said, target, look]);
  return (
    <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
      <Card title="Predicted against actual" note="On the dashed line, the prediction is exactly right" height="h-[320px]"><Plot {...made.fit} label="Predictions against the true values" /></Card>
      <Card title="What it gets wrong" note={`Errors have a standard deviation of ${nice(made.s, 3)}. ${made.uneven ? "They grow with the prediction, so a log or power transform of the target may help" : "They show no clear pattern in size"}`} height="h-[320px]"><Plot {...made.rest} label="Errors against predictions" /></Card>
    </div>
  );
}

function ClassResult({ truth, said, names, look }: { truth: number[]; said: number[][]; names: string[]; look: Look }) {
  const two = names.length === 2;
  const [bar, setBar] = useState(0.5);
  const [view, setView] = useState<"roc" | "pr" | "sure">("roc");
  const counts = useMemo(() => {
    const t = names.map(() => names.map(() => 0));
    truth.forEach((c, i) => t[c][two ? (said[i][1] >= bar ? 1 : 0) : said[i].indexOf(Math.max(...said[i]))]++);
    return t;
  }, [truth, said, names, two, bar]);
  const chart = useMemo(() => {
    const classes = two ? [1] : names.map((_, c) => c);
    const walk = (c: number) => {
      const order = truth.map((_, i) => i).sort((a, b) => said[b][c] - said[a][c]);
      const all = truth.filter((t) => t === c).length;
      let [tp, fp] = [0, 0];
      const points = [[0, 0, 1, 1]];
      order.forEach((i, k) => {
        if (truth[i] === c) tp++;
        else fp++;
        if (k + 1 < order.length && said[order[k + 1]][c] === said[i][c]) return;
        points.push([fp / Math.max(truth.length - all, 1), tp / all, tp / (tp + fp), said[i][c]]);
      });
      return points;
    };
    const dashed = (x: number[], y: number[]) => ({ type: "scatter", mode: "lines", x, y, line: { color: look.soft, width: 1.2, dash: "4px,3px" }, hoverinfo: "skip", showlegend: false });
    if (view === "sure") {
      // When it says 70%, does it happen 70% of the time?
      const BINS = 10;
      return { data: [dashed([0, 1], [0, 1]), ...classes.map((c) => {
        const b = Array.from({ length: BINS }, () => [0, 0, 0]);
        truth.forEach((t, i) => { const k = Math.min(Math.floor(said[i][c] * BINS), BINS - 1); b[k][0] += said[i][c]; b[k][1] += t === c ? 1 : 0; b[k][2]++; });
        const full = b.filter((q) => q[2] > 4);
        return { type: "scatter", mode: "lines+markers", name: names[c], x: full.map((q) => q[0] / q[2]), y: full.map((q) => q[1] / q[2]), customdata: full.map((q) => q[2]), line: { color: look.of(two ? 0 : c), width: 2 }, marker: { size: 7 }, hovertemplate: "Said %{x:.0%}, happened %{y:.0%}<br>%{customdata} rows<extra></extra>" };
      })], layout: { showlegend: !two, xaxis: { title: "Predicted chance", tickformat: ".0%", range: [-0.02, 1.02] }, yaxis: { title: "How often it happened", tickformat: ".0%", range: [-0.02, 1.02] } } };
    }
    const roc = view === "roc";
    const lines = classes.map((c) => {
      const p = walk(c);
      return { type: "scatter", mode: "lines", name: `${names[c]}${roc ? ` ${aucOf(said.map((s) => s[c]), truth.map((t) => t === c)).toFixed(2)}` : ""}`, x: p.map((q) => q[roc ? 0 : 1]), y: p.map((q) => q[roc ? 1 : 2]), customdata: p.map((q) => q[3]), line: { color: look.of(two ? 0 : c), width: 2.2 }, hovertemplate: `${roc ? "False alarms" : "Found"} %{x:.1%}<br>${roc ? "Found" : "Correct when it says so"} %{y:.1%}<br>Threshold %{customdata:.2f}<extra></extra>` };
    });
    const now = two ? [counts[0][1] / Math.max(counts[0][0] + counts[0][1], 1), counts[1][1] / Math.max(counts[1][0] + counts[1][1], 1), counts[1][1] / Math.max(counts[0][1] + counts[1][1], 1)] : null;
    return {
      data: [...(roc ? [dashed([0, 1], [0, 1])] : []), ...lines, ...(now ? [{ type: "scatter", mode: "markers", x: [now[roc ? 0 : 1]], y: [now[roc ? 1 : 2]], marker: { size: 12, color: look.series[1], line: { width: 2, color: look.ink.paper } }, hovertemplate: "Your threshold<extra></extra>", showlegend: false }] : [])],
      layout: { showlegend: !two, xaxis: { title: roc ? "False positive rate" : "Recall", range: [-0.02, 1.02] }, yaxis: { title: roc ? "True positive rate" : "Precision", range: [-0.02, 1.03] } },
    };
  }, [truth, said, names, two, view, look, counts]);
  const right = counts.reduce((s, r, i) => s + r[i], 0) / truth.length;
  const [found, sure] = [counts[1] ? counts[1][1] / Math.max(counts[1][0] + counts[1][1], 1) : 0, counts[1] ? counts[1][1] / Math.max(counts[0][1] + counts[1][1], 1) : 0];
  return (
    <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
      <Card title="Right and wrong" note={two ? `Says ${names[1]} when its chance is at least ${share(bar)}` : `${share(right)} correct`} height={two ? "h-[400px]" : "h-[340px]"}>
        <div className="flex h-full flex-col gap-3">
          <div className="min-h-0 flex-1">
            <Plot data={[{ type: "heatmap", x: names, y: [...names].reverse(), z: [...counts].reverse().map((r) => r.map((v) => v / Math.max(r.reduce((a, b) => a + b, 0), 1))), text: [...counts].reverse().map((r) => r.map((v) => v.toLocaleString("en"))) as never, colorscale: look.scale, zmin: 0, zmax: 1, showscale: false, xgap: 3, ygap: 3, hovertemplate: "Really %{y}, said %{x}: %{text}<extra></extra>" }, onCells(names, [...names].reverse(), [...counts].reverse().map((r) => r.map((v) => v / Math.max(r.reduce((a, b) => a + b, 0), 1))), look.scale, [0, 1], (v, j, i) => `<b>${counts[counts.length - 1 - j][i].toLocaleString("en")}</b><br>${share(v, 0)}`, names.length > 5 ? 10 : 13)]} layout={{ xaxis: { ...cellAxes(names.length, names.length).xaxis, title: "Predicted" }, yaxis: { ...cellAxes(names.length, names.length).yaxis, title: "Actual" } }} label="Confusion matrix" />
          </div>
          {two && <div className="flex flex-wrap items-end gap-x-8 gap-y-3"><div className="w-44"><Slide label="Threshold" value={bar} min={0.02} max={0.98} step={0.01} onChange={setBar} format={(v) => share(v)} /></div><Facts items={[{ name: "Correct", value: share(right) }, { name: "Found (recall)", value: share(found) }, { name: "Precision", value: share(sure) }]} /></div>}
        </div>
      </Card>
      <Card title={view === "roc" ? "ROC curve" : view === "pr" ? "Precision and recall" : "Are its chances honest?"} note={view === "roc" ? "How many it finds against how many false alarms" : view === "pr" ? "How many it finds against how often it is right" : "On the dashed line, things happen as often as it says"} height={two ? "h-[400px]" : "h-[340px]"} extra={<Segments label="Curve" value={view} options={[{ id: "roc", label: "ROC" }, { id: "pr", label: "PR" }, { id: "sure", label: "Calibration" }] as const} onChange={setView} />}>
        <Plot data={chart.data as never[]} layout={chart.layout} label="How good the predicted chances are" />
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Explanations                                                        */
/* ------------------------------------------------------------------ */

type Explained = NonNullable<ReturnType<typeof useJob<"explain">>["result"]>;

function Effects({ effects, chance, look }: { effects: Explained["effects"]; chance: boolean; look: Look }) {
  const made = useMemo(() => {
    const across = effects.length > 4 ? 3 : Math.min(effects.length, 2);
    const down = Math.ceil(effects.length / across);
    const names = brief(effects.map((e) => e.from), across === 3 ? 18 : 30);
    const layout: Record<string, unknown> = { margin: { l: 44, r: 8, t: 6, b: 36 } };
    const ends = effects.flatMap((e) => e.mean).reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
    const pad = (ends[1] - ends[0]) * 0.25 || 1;
    const data = effects.flatMap((e, i): Record<string, unknown>[] => {
      const [c, r] = [i % across, Math.floor(i / across)];
      const k = i ? String(i + 1) : "";
      const text = e.at.length > 0 && typeof e.at[0] === "string";
      // One scale for all, so that a flat line really means little effect
      layout[`xaxis${k}`] = { domain: [(c + (c ? 0.03 : 0)) / across, (c + 0.97) / across], anchor: `y${k}`, title: names[i], ...(text && { type: "category" }), nticks: 5 };
      const gap = down > 1 ? 0.2 : 0; // for the names under each row of charts
      const tall = (1 - gap * (down - 1)) / down;
      layout[`yaxis${k}`] = { domain: [Math.max(1 - r * (tall + gap) - tall, 0), 1 - r * (tall + gap)], anchor: `x${k}`, range: [ends[0] - pad, ends[1] + pad], showticklabels: c === 0, ...(chance && { tickformat: ".0%" }) };
      const at = { xaxis: `x${k}`, yaxis: `y${k}` };
      const level = e.mean.reduce((s, v) => s + v, 0) / (e.mean.length || 1);
      if (text) return [
        { type: "scatter", mode: "lines", x: e.at.flatMap((x) => [x, x, null]), y: e.mean.flatMap((v) => [level, v, null]), line: { color: fade(look.series[0], 0.4), width: 3 }, hoverinfo: "skip", ...at },
        { type: "scatter", mode: "markers", x: e.at, y: e.mean, marker: { color: look.series[0], size: 10 }, hovertemplate: `%{x}: %{y${chance ? ":.1%" : ":.4g"}}<extra></extra>`, ...at },
      ];
      return [...e.each.slice(0, 22).map((y) => ({ type: "scatter", mode: "lines", x: e.at, y, line: { color: fade(look.soft, 0.2), width: 0.9 }, hoverinfo: "skip", ...at })), { type: "scatter", mode: "lines", x: e.at, y: e.mean, line: { color: look.series[0], width: 2.6 }, hovertemplate: `%{x:.4g}: %{y${chance ? ":.1%" : ":.4g"}}<extra></extra>`, ...at }];
    });
    return { data: data as never[], layout };
  }, [effects, chance, look]);
  return <Plot {...made} label="Effect of each column on the prediction" />;
}

/** One dot for each row and column, and the whole sum for one chosen row */
function Shapley({ shap, index, chance, target, look }: { shap: Explained["shap"]; /** the place of each row in the whole table, when some are left out */ index: number[] | null; chance: string | null; target: string; look: Look }) {
  const [at, setAt] = useState(() => shap.rows.reduce((b, r, i) => (Math.abs(r.said - shap.base) > Math.abs(shap.rows[b].said - shap.base) ? i : b), 0));
  const order = useMemo(() => shap.from.map((from, c) => ({ from, c, size: shap.rows.reduce((s, r) => s + Math.abs(r.parts[c]), 0) })).sort((a, b) => b.size - a.size).slice(0, 10), [shap]);
  const say = (v: number, sign = false) => `${sign && v > 0 ? "+" : ""}${chance ? `${(v * 100).toFixed(1).replace("-", "−")}%` : nice(v, 3)}`;
  const swarm = useMemo(() => {
    const reach = Math.max(...shap.rows.flatMap((r) => r.parts.map(Math.abs)), 1e-12);
    const dots = order.flatMap(({ c }, k) => {
      // Dots that would cover each other are stacked up and down
      const used = new Map<number, number>();
      return shap.rows.map((r, i) => {
        const cell = Math.round((r.parts[c] / reach) * 55);
        const n = used.get(cell) ?? 0;
        used.set(cell, n + 1);
        return { i, c, x: r.parts[c], y: order.length - 1 - k + Math.min(Math.ceil(n / 2) * 0.085, 0.42) * (n % 2 ? 1 : -1), h: r.high[c], v: r.values[c] };
      });
    });
    return {
      dots, data: [{ type: "scattergl", mode: "markers", x: dots.map((d) => d.x), y: dots.map((d) => d.y), text: dots.map((d) => d.v), customdata: dots.map((d) => shap.from[d.c]), marker: { size: dots.map((d) => (d.i === at ? 10 : 6)), color: dots.map((d) => (Number.isNaN(d.h) ? look.quiet : along([look.sides[4], look.ink.dark ? "#7a5cc7" : "#8b7fd6", look.sides[0]], d.h))), line: { width: dots.map((d) => (d.i === at ? 2 : 0)), color: look.ink.strong } }, hovertemplate: `%{customdata}: %{text}<br>moves it by %{x${chance ? ":+.1%" : ":+.4g"}}<extra></extra>` }],
      layout: { margin: { l: 112, r: 10, t: 4, b: 36 }, xaxis: { title: chance ? `Change in the chance of ${chance}` : `Change in ${target}`, ...(chance && { tickformat: "+.0%" }) }, yaxis: { tickvals: order.map((_, k) => order.length - 1 - k), ticktext: brief(order.map((o) => o.from)), range: [-0.6, order.length - 0.4], showgrid: false, zeroline: false } },
    };
  }, [shap, order, at, chance, target, look]);
  const row = shap.rows[at];
  const place = nice((index ? index[row.row] : row.row) + 1, 9);
  const steps = useMemo(() => {
    const parts = brief(shap.from).map((from, c) => ({ name: `${from} = ${row.values[c]}`, v: row.parts[c] })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const shown = parts.slice(0, 8);
    const rest = parts.slice(8).reduce((s, p) => s + p.v, 0);
    return parts.length > 8 ? [...shown, { name: parts.length === 9 ? parts[8].name : `${parts.length - 8} others`, v: rest }] : shown;
  }, [shap, row]);
  const fall = useMemo(() => ({
    data: [{ type: "waterfall", orientation: "h", y: ["Average", ...steps.map((s) => s.name), "Prediction"], x: [shap.base, ...steps.map((s) => s.v), 0], measure: ["absolute", ...steps.map(() => "relative"), "total"], text: [say(shap.base), ...steps.map((s) => say(s.v, true)), say(row.said)], textposition: "auto", textfont: { size: 10.5 }, insidetextfont: { size: 10.5, color: [look.soft, ...steps.map((s) => look.series[s.v > 0 ? 0 : 1]), look.soft].map(inkOn) }, connector: { line: { color: look.ink.line(0.2), width: 1 } }, increasing: { marker: { color: look.series[0] } }, decreasing: { marker: { color: look.series[1] } }, totals: { marker: { color: look.soft } }, hoverinfo: "y+text" }],
    layout: { margin: { l: 150, r: 14, t: 4, b: 30 }, waterfallgap: 0.28, yaxis: { autorange: "reversed", showgrid: false }, xaxis: { ...(chance && { tickformat: ".0%" }), range: (() => { let [s, lo, hi] = [shap.base, shap.base, shap.base]; for (const p of steps) { s += p.v; [lo, hi] = [Math.min(lo, s), Math.max(hi, s)]; } const pad = (hi - lo) * 0.18 || 1; return [lo - pad, hi + pad]; })() } },
     
  }), [shap, steps, row, look, chance]);
  return (
    <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
      <Card title="Every row explained" note="Shapley values: how far each column pushes each prediction. Click a dot to see its row" height="h-[400px]" extra={<div className="flex items-center gap-2 text-[10.5px] text-zinc-500"><span>low value</span><span aria-hidden className="h-2 w-16 rounded-full" style={{ background: `linear-gradient(to right, ${look.sides[4]}, ${look.ink.dark ? "#7a5cc7" : "#8b7fd6"}, ${look.sides[0]})` }} /><span>high</span></div>}>
        <Plot data={swarm.data as never[]} layout={swarm.layout} onPick={(p) => setAt(swarm.dots[p.index]?.i ?? at)} label="Shapley values of each column for 90 rows" />
      </Card>
      <Card title={`Row ${place}, step by step`} note={`From the average of ${say(shap.base)} to a prediction of ${say(row.said)}`} height="h-[400px]" extra={<div className="flex gap-3 text-[11px] text-zinc-600"><Key color={look.series[0]}>Raises it</Key><Key color={look.series[1]}>Lowers it</Key></div>}>
        <Plot data={fall.data as never[]} layout={fall.layout} label={`How the prediction for row ${place} comes about`} />
      </Card>
    </div>
  );
}

function Tree({ root, names, look }: { root: ShownTree; names: string[]; look: Look }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const made = useMemo(() => {
    const boxes: { t: ShownTree; x: number; level: number }[] = [];
    const lines: { from: number; to: number; level: number; yes: boolean; share: number }[] = [];
    let next = 0;
    const walk = (t: ShownTree, level: number): number => {
      let x: number;
      if (t.yes && t.no) {
        const [a, b] = [walk(t.no, level + 1), walk(t.yes, level + 1)];
        x = (a + b) / 2;
        lines.push({ from: x, to: a, level, yes: false, share: t.no.share }, { from: x, to: b, level, yes: true, share: t.yes.share });
      } else x = next++;
      boxes.push({ t, x, level });
      return x;
    };
    walk(root, 0);
    return { boxes, lines, wide: next, deep: Math.max(...boxes.map((b) => b.level)) + 1 };
  }, [root]);
  const values = made.boxes.map((b) => b.t.value[0]);
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const W = Math.max(w, made.wide * 164);
  const size = Math.min(W / made.wide - 12, 200);
  const X = (x: number) => ((x + 0.5) / made.wide) * W;
  const row = h / made.deep;
  const Y = (l: number) => l * row + 24;
  const cut = (s: string) => (s.length * 5.9 > size - 12 ? `${s.slice(0, Math.floor((size - 12) / 5.9) - 1)}…` : s);
  return (
    <div ref={ref} className="h-full w-full overflow-x-auto overflow-y-hidden [scrollbar-width:thin]">
      {w > 0 && (
        <svg width={W} height={h} role="img" aria-label="Decision tree of three levels" className="block text-[10.5px] font-medium">
          {made.lines.map((l, i) => <g key={i}><path d={`M${X(l.from)},${Y(l.level) + 22}C${X(l.from)},${Y(l.level) + row * 0.6} ${X(l.to)},${Y(l.level + 1) - row * 0.45} ${X(l.to)},${Y(l.level + 1) - 22}`} fill="none" stroke={look.ink.line(0.2)} strokeWidth={1.2 + l.share * 7} /><text x={X(l.to) + (l.yes ? 7 : -7)} y={Y(l.level + 1) - 28} textAnchor={l.yes ? "start" : "end"} className="fill-zinc-500">{l.yes ? "yes" : "no"}</text></g>)}
          {made.boxes.map(({ t, x, level }) => {
            const top = t.value.indexOf(Math.max(...t.value));
            const color = names.length ? fade(look.of(top), 0.1 + 0.3 * Math.max((t.value[top] - 1 / names.length) / (1 - 1 / names.length), 0)) : fade(look.series[0], 0.06 + 0.34 * ((t.value[0] - lo) / (hi - lo || 1)));
            return (
              <g key={t.id}>
                <title>{`${t.test ?? "End"}: ${many(t.n, "row")}`}</title>
                <rect x={X(x) - size / 2} y={Y(level) - 22} width={size} height="44" rx="10" fill={look.ink.paper} />
                <rect x={X(x) - size / 2} y={Y(level) - 22} width={size} height="44" rx="10" fill={color} stroke={look.ink.line(0.12)} />
                <text x={X(x)} y={Y(level) - 5} textAnchor="middle" className="fill-zinc-900 font-semibold">{cut(t.test ? `${t.test}?` : names.length ? names[top] : nice(t.value[0], 3))}</text>
                <text x={X(x)} y={Y(level) + 11} textAnchor="middle" className="fill-zinc-600">{cut([names.length ? `${share(t.value[top])}${t.test ? ` ${names[top]}` : ""}` : t.test ? `mean ${nice(t.value[0], 3)}` : "", `${share(t.share)} of rows`].filter(Boolean).join(", "))}</text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
