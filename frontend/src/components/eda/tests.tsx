"use client";

import { useMemo, useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { fieldOf, groupable, labelsOf, measures, numbersOf } from "@/lib/math/eda-frame";
import type { DatasetProfile } from "@/lib/math/eda-engine";
import { anova, bootstrap, chiSquare, correlationP, correlationRange, histogram, holm, kruskal, levene, linksOf, mannWhitney, meanOf, medianOf, paired, pearson, ranksOf, sampleIndex, sdOf, shapiro, welch, welchAnova, type Field, type TestResult } from "@/lib/math/eda-stats";
import { cn } from "@/lib/utils";
import { EMPTY, Facts, many, nice, Pick, pText, TD, TH, TR, useChoice, type Work } from "./bits";
import { Pair, Rain } from "./relations";
import { Card, fade, Plot, useLook } from "./plot";

interface Checkup { ok: boolean; text: string }
interface Answer {
  sentence: string;
  why: string;
  main: TestResult;
  others: TestResult[];
  checks: Checkup[];
  groups: { name: string; v: number[] }[] | null;
  pairs: { a: string; b: string; diff: number; range: [number, number]; p: number; g: number }[];
}

const pSay = (p: number) => `p ${p < 0.001 ? "< 0.001" : `= ${pText(p)}`}`;
const SIZE = { negligible: "a negligible", small: "a small", medium: "a medium", large: "a large" } as const;

/** Chooses the test that suits the two columns, checks what it takes for granted, and says the result in words */
function answer(work: Work, outcome: string, factor: string, isNumber: (n: string) => boolean): Answer | string {
  const { rows } = work;
  if (isNumber(outcome) && isNumber(factor)) {
    const [x, y] = paired(numbersOf(rows, factor), numbersOf(rows, outcome));
    if (x.length < 4) return "Fewer than four rows have both values.";
    const r = pearson(x, y);
    const rho = pearson(ranksOf(x).ranks, ranksOf(y).ranks);
    const test = (name: string, symbol: string, v: number): TestResult => ({ name, symbol, value: v, df: `${x.length - 2}`, p: correlationP(v, x.length), effect: { name: symbol, value: v, size: Math.abs(v) >= 0.5 ? "large" : Math.abs(v) >= 0.3 ? "medium" : Math.abs(v) >= 0.1 ? "small" : "negligible", range: correlationRange(v, x.length) } });
    const bent = Math.abs(rho) - Math.abs(r) > 0.1;
    const some = (v: number[]) => shapiro(sampleIndex(v.length, 5000).map((i) => v[i]));
    const normal = [some(x), some(y)];
    const main = bent ? test("Spearman's rank correlation", "ρ", rho) : test("Pearson correlation", "r", r);
    return {
      main, others: [bent ? test("Pearson correlation", "r", r) : test("Spearman's rank correlation", "ρ", rho)], groups: null, pairs: [],
      why: bent ? "The rank correlation is clearly stronger than the straight-line one, so the link is bent or has outliers. Spearman handles both." : "Rank and straight-line correlation agree, so a straight line describes the link well.",
      sentence: main.p < 0.05 ? `${outcome} ${main.value > 0 ? "rises" : "falls"} as ${factor} rises. It is ${SIZE[main.effect!.size]} link, and ${(main.value ** 2 * 100).toFixed(0)}% of the variation is shared.` : `There is no clear evidence that ${outcome} changes with ${factor}.`,
      checks: [{ ok: normal.every((n) => !n || n.p > 0.05 || x.length > 100), text: x.length > 100 ? `${many(x.length, "row")}: enough that the shape of each column hardly matters` : "Both columns look roughly normal" }, { ok: !bent, text: bent ? "The link is not a straight line" : "The link is close to a straight line" }],
    };
  }
  if (!isNumber(outcome) && !isNumber(factor)) {
    const [p, q] = [labelsOf(rows, factor, 24), labelsOf(rows, outcome, 24)];
    const table = p.levels.map(() => q.levels.map(() => 0));
    for (let i = 0; i < rows.length; i++) if (p.codes[i] >= 0 && q.codes[i] >= 0) table[p.codes[i]][q.codes[i]]++;
    const full = table.filter((r) => r.some(Boolean));
    const used = q.levels.map((_, j) => j).filter((j) => full.some((r) => r[j]));
    if (full.length < 2 || used.length < 2) return "Each column needs at least two values that occur together.";
    const chi = chiSquare(full.map((r) => used.map((j) => r[j])));
    const cells = full.length * used.length;
    return {
      main: chi, others: [], groups: null, pairs: [], why: "Both columns are categories, so the question is whether some combinations occur more often than chance would give.",
      sentence: chi.p < 0.05 ? `${outcome} and ${factor} are linked: the mix of ${outcome} differs between the values of ${factor}. It is ${SIZE[chi.effect!.size]} link.` : `There is no clear evidence that ${outcome} depends on ${factor}.`,
      checks: [{ ok: chi.thin <= cells * 0.2, text: chi.thin ? `${chi.thin} of ${cells} combinations would have fewer than 5 rows by chance${chi.thin > cells * 0.2 ? ", too many for a reliable p-value" : ""}` : "Every combination has enough rows" }],
    };
  }
  const [value, by] = isNumber(outcome) ? [outcome, factor] : [factor, outcome];
  const l = labelsOf(rows, by, 24);
  const v = numbersOf(rows, value);
  const buckets = l.levels.map((): number[] => []);
  for (let i = 0; i < v.length; i++) if (l.codes[i] >= 0 && Number.isFinite(v[i])) buckets[l.codes[i]].push(v[i]);
  const groups = l.levels.map((name, k) => ({ name, v: buckets[k] })).filter((g) => g.v.length >= 3);
  if (groups.length < 2) return `${by} needs at least two groups with three values of ${value} each.`;
  if (groups.some((g) => !(sdOf(g.v) > 0))) return `${value} doesn't vary inside one of the groups, so they can't be compared this way.`;
  const lists = groups.map((g) => g.v);
  const normal = groups.map((g) => shapiro(sampleIndex(g.v.length, 5000).map((i) => g.v[i])));
  const least = Math.min(...lists.map((g) => g.length));
  const skewed = normal.filter((n) => n && n.p < 0.05).length;
  const spread = levene(lists);
  const ranks = least < 30 && skewed > 0;
  const two = lists.length === 2;
  const mean = two ? welch(lists[0], lists[1]) : spread.p < 0.05 ? welchAnova(lists) : anova(lists);
  const rank = two ? mannWhitney(lists[0], lists[1]) : kruskal(lists);
  const main = ranks ? rank : mean;
  const raw = groups.length <= 12 ? groups.flatMap((a, i) => groups.slice(i + 1).map((b) => ({ a: a.name, b: b.name, t: welch(a.v, b.v) }))) : [];
  const fixed = holm(raw.map((r) => r.t.p));
  const order = [...groups].sort((a, b) => meanOf(b.v) - meanOf(a.v));
  return {
    main, groups, others: [ranks ? mean : rank, ...(two ? [] : [spread.p < 0.05 ? anova(lists) : welchAnova(lists)])],
    pairs: raw.map((r, i) => ({ a: r.a, b: r.b, diff: r.t.diff, range: r.t.range, p: fixed[i], g: r.t.effect!.value })).sort((a, b) => a.p - b.p || Math.abs(b.g) - Math.abs(a.g)),
    why: ranks ? `The smallest group has only ${least} rows and not every group is normal, so the test compares ranks instead of means.` : `${least >= 30 ? "Every group has at least 30 rows, so means can be compared whatever their shape" : "The groups look normal"}${!two && spread.p < 0.05 ? "; their spreads differ, which Welch's version allows for" : ""}.`,
    sentence: main.p < 0.05 ? `${value} differs between the groups of ${by}. It is highest in ${order[0].name} (${ranks ? `median ${nice(medianOf(order[0].v), 3)}` : `mean ${nice(meanOf(order[0].v), 3)}`}) and lowest in ${order[order.length - 1].name} (${nice(ranks ? medianOf(order[order.length - 1].v) : meanOf(order[order.length - 1].v), 3)}): ${SIZE[main.effect!.size]} effect.` : `There is no clear evidence that ${value} differs between the groups of ${by}.`,
    checks: [
      { ok: least >= 30, text: `Smallest group: ${many(least, "row")}` },
      { ok: !skewed || least >= 30, text: skewed ? `${skewed} of ${groups.length} groups are not normally distributed${least >= 30 ? ", which matters little at this size" : ""}` : "Every group looks normally distributed" },
      { ok: spread.p >= 0.05, text: spread.p < 0.05 ? `Spreads differ (Levene ${pSay(spread.p)})${ranks ? "" : ", which Welch's test allows for"}` : `Spreads are alike (Levene ${pSay(spread.p)})` },
    ],
  };
}

const usable = (p: DatasetProfile) => [...new Set([...measures(p), ...groupable(p)])];

export function Tests({ work }: { work: Work }) {
  const { profile, rows } = work;
  const look = useLook();
  const [numbers, groups] = useMemo(() => [measures(profile), groupable(profile)], [profile]);
  const all = useMemo(() => usable(profile), [profile]);
  const [outcome, setOutcome] = useChoice(all, numbers[numbers.length > 3 ? 3 : 0]);
  const others = all.filter((n) => n !== outcome);
  const [factor, setFactor] = useChoice(others, groups.find((g) => g !== outcome && !numbers.includes(g)) ?? others[0]);
  const [stat, setStat] = useState<"mean" | "median">("mean");
  /** a number with few values, such as a class or a grade, is used as groups when it explains something else */
  const isNumber = useMemo(() => (n: string) => numbers.includes(n) && !(n === factor && groups.includes(n)), [numbers, groups, factor]);
  const found = useMemo(() => (outcome && factor ? answer(work, outcome, factor, isNumber) : "Two columns are needed."), [work, outcome, factor, isNumber]);

  /* Every other column against the outcome */
  const screen = useMemo(() => {
    if (!outcome) return [];
    const some = sampleIndex(rows.length, 20_000);
    const thin = (f: Field): Field => (some.length === rows.length ? f : f.kind === "number" ? { ...f, values: Float64Array.from(some, (i) => f.values[i]) } : { ...f, codes: Int32Array.from(some, (i) => f.codes[i]) });
    const goal = thin(fieldOf(profile, rows, outcome));
    const list = others.map((n) => ({ n, link: linksOf([goal, thin(fieldOf(profile, rows, n))], "auto").cells[0][1]! })).filter((x) => x.link);
    const fixed = holm(list.map((x) => x.link.p));
    return list.map((x, i) => ({ ...x, p: fixed[i] })).sort((a, b) => a.p - b.p || Math.abs(b.link.value) - Math.abs(a.link.value));
     
  }, [rows, profile, outcome, all]);

  /* The difference between two groups, drawn again and again from the data */
  const pairGroups = typeof found === "object" && found.groups && found.groups.length >= 2 ? found.groups : null;
  const names = useMemo(() => pairGroups?.map((g) => g.name) ?? [], [pairGroups]);
  const [one, setOne] = useChoice(names);
  const [two, setTwo] = useChoice(names, names[1]);
  const drawn = useMemo(() => {
    const [a, b] = [pairGroups?.find((g) => g.name === one)?.v, pairGroups?.find((g) => g.name === two)?.v];
    if (!a || !b || one === two) return null;
    const some = (v: number[]) => (v.length > 1500 ? sampleIndex(v.length, 1500).map((i) => v[i]) : v);
    const of = stat === "mean" ? meanOf : medianOf;
    const diff = (g: number[][]) => of(g[0]) - of(g[1]);
    const boot = bootstrap([some(a), some(b)], diff, stat === "mean" ? 2000 : 1000);
    return { ...boot, diff: diff([a, b]), bins: histogram(boot.values, 40) };
  }, [pairGroups, one, two, stat]);
  const bootChart = useMemo(() => drawn && {
    data: [{ type: "bar", x: drawn.bins.counts.map((_, i) => drawn.bins.from + (i + 0.5) * drawn.bins.step), y: drawn.bins.counts, marker: { color: drawn.bins.counts.map((_, i) => { const x = drawn.bins.from + (i + 0.5) * drawn.bins.step; return x >= drawn.range[0] && x <= drawn.range[1] ? fade(look.series[0], 0.8) : fade(look.series[0], 0.25); }) }, hoverinfo: "skip" }],
    layout: { bargap: 0.05, xaxis: { title: `Difference in ${stat}: ${one} − ${two}` }, yaxis: { showticklabels: false, showgrid: false }, shapes: [{ type: "line", x0: 0, x1: 0, y0: 0, y1: 1, yref: "paper", line: { color: look.series[1], width: 2, dash: "4px,3px" } }] },
  }, [drawn, look, stat, one, two]);

  if (all.length < 2) return <Card title="Tests" plain><p className={EMPTY}>At least two columns that vary are needed.</p></Card>;
  const done = typeof found === "object" ? found : null;
  const clear = done ? done.main.p < 0.05 : false;
  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Card title="Is the difference real?" note="Choose two columns. The right test is picked for you" plain>
          <div className="grid grid-cols-2 gap-3"><Pick label="Outcome" value={outcome} options={all} onChange={setOutcome} /><Pick label="Depends on" value={factor} options={others} onChange={setFactor} /></div>
          {!done ? <p className={EMPTY}>{found as string}</p> : (
            <div className="mt-4">
              <p className={cn("flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-[13px] font-medium leading-relaxed text-zinc-900", clear ? "bg-brand/10" : "bg-black/[0.04] dark:bg-foreground/[0.06]")}>{done.sentence}</p>
              <Facts className="mt-4" items={[
                { name: done.main.name, value: <>{done.main.symbol} = {nice(done.main.value, 4)}</>, note: done.main.df && `${done.main.df} degrees of freedom` },
                { name: "p-value", value: pText(done.main.p), note: clear ? "unlikely to be chance alone" : "could well be chance" },
                ...(done.main.effect ? [{ name: done.main.effect.name, value: nice(done.main.effect.value, 3), note: done.main.effect.range ? `95% from ${nice(done.main.effect.range[0], 2)} to ${nice(done.main.effect.range[1], 2)}` : done.main.effect.size }] : []),
              ]} />
              <p className="mt-4 text-[12px] leading-relaxed text-zinc-600"><b className="font-semibold text-zinc-900">Why this test.</b> {done.why}</p>
              <ul className="mt-3 space-y-1.5">
                {done.checks.map((c) => <li key={c.text} className="flex items-start gap-2 text-[12px] leading-snug text-zinc-700">{c.ok ? <Check aria-label="Fine" className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600" /> : <TriangleAlert aria-label="Take care" className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600" />}{c.text}</li>)}
              </ul>
              {done.others.length > 0 && (
                <table className="mt-4 w-full"><caption className="pb-1 text-left text-[11px] font-medium text-zinc-500">What other tests say</caption><tbody>
                  {done.others.map((t) => <tr key={t.name} className={TR}><td className={cn(TD, "!whitespace-normal font-medium text-zinc-900")}>{t.name}</td><td className={TD}>{t.symbol} = {nice(t.value, 4)}</td><td className={cn(TD, "text-right")}>{pSay(t.p)}</td></tr>)}
                </tbody></table>
              )}
            </div>
          )}
        </Card>
        <Card title={done?.groups ? `${done.groups.length} groups side by side` : "The two columns"} note={done?.groups ? "Shape, single rows, and the mean with its 95% interval" : undefined} height="h-[420px] lg:h-auto lg:min-h-[460px] lg:flex-1">
          {done?.groups && done.groups.length <= 12 ? <Rain groups={done.groups} value={isNumber(outcome) ? outcome : factor} /> : done ? <Pair key={`${outcome}\0${factor}`} work={work} a={factor} b={outcome} /> : <p className={EMPTY}>Choose two other columns.</p>}
        </Card>
      </div>
      <div className={cn("grid gap-3 sm:gap-4", done?.groups && "lg:grid-cols-2")}>
        <Card title={`What is linked to ${outcome}?`} note="Every other column tested, with p-values corrected for asking many questions (Holm)" plain height="max-h-[360px] overflow-auto [scrollbar-width:thin]">
          <table className="w-full">
            <thead><tr><th className={TH}>Column</th><th className={TH}>Measure</th><th className={cn(TH, "text-right")}>Strength</th><th className={cn(TH, "text-right")}>p</th></tr></thead>
            <tbody>
              {screen.map((s) => (
                <tr key={s.n} className={cn(TR, "cursor-pointer hover:bg-black/[0.02] dark:hover:bg-foreground/[0.04]")} onClick={() => setFactor(s.n)}>
                  <td className={TD}><button type="button" className={cn("cursor-pointer font-semibold", s.n === factor ? "text-brand" : "text-zinc-900")}>{s.n}</button></td>
                  <td className={TD}>{s.link.measure}</td>
                  <td className={cn(TD, "text-right")}><span className="inline-flex items-center gap-2"><span className="h-1.5 w-16 overflow-hidden rounded-full bg-black/[0.06] dark:bg-foreground/[0.09]"><span className="block h-full rounded-full" style={{ width: `${Math.abs(s.link.value) * 100}%`, background: s.link.value < 0 ? look.series[1] : look.series[0] }} /></span><span className="w-10 font-semibold text-zinc-900">{s.link.value.toFixed(2).replace("-", "−")}</span></span></td>
                  <td className={cn(TD, "text-right", s.p < 0.05 ? "font-semibold text-zinc-900" : "text-zinc-500")}>{pText(s.p)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        {done?.groups && (
          <Card title="How big could the difference be?" height="h-[300px] lg:h-auto lg:min-h-[300px] lg:flex-1" note={drawn ? `${nice(drawn.diff, 3)}, and 95% of resamples lie between ${nice(drawn.range[0], 3)} and ${nice(drawn.range[1], 3)}` : "Choose two different groups"} extra={<div className="flex flex-wrap gap-2"><Pick label="First group" hidden value={one} options={names} onChange={setOne} className="w-28" /><Pick label="Second group" hidden value={two} options={names} onChange={setTwo} className="w-28" /><Pick label="Statistic" hidden value={stat} options={[{ id: "mean", label: "Mean" }, { id: "median", label: "Median" }]} onChange={(v) => setStat(v as "mean" | "median")} className="w-24" /></div>}>
            {bootChart ? <Plot {...bootChart} label="Differences found when the rows are drawn again at random" /> : <p className={EMPTY}>Choose two different groups.</p>}
          </Card>
        )}
      </div>
      {done && done.pairs.length > 1 && (
        <Card title="Which groups differ?" note="Every pair of groups by Welch's t-test, with Holm's correction" plain height="max-h-[340px] overflow-auto [scrollbar-width:thin]">
          <table className="w-full">
            <thead><tr><th className={TH}>Groups</th><th className={cn(TH, "text-right")}>Difference</th><th className={cn(TH, "text-right")}>95% interval</th><th className={cn(TH, "text-right")}>Hedges&apos; g</th><th className={cn(TH, "text-right")}>p</th></tr></thead>
            <tbody>{done.pairs.map((p) => <tr key={`${p.a}\0${p.b}`} className={TR}><td className={cn(TD, "font-semibold text-zinc-900")}>{p.a} − {p.b}</td><td className={cn(TD, "text-right")}>{nice(p.diff, 4)}</td><td className={cn(TD, "text-right")}>{nice(p.range[0], 3)} to {nice(p.range[1], 3)}</td><td className={cn(TD, "text-right")}>{p.g.toFixed(2).replace("-", "−")}</td><td className={cn(TD, "text-right", p.p < 0.05 ? "font-semibold text-zinc-900" : "text-zinc-500")}>{pText(p.p)}</td></tr>)}</tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

