"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Copy } from "lucide-react";
import { copyText, Segments } from "@/components/surface/parts";
import type { ColumnProfile } from "@/lib/math/eda-engine";
import { addsUp, groupable, labelsOf, mainNumber, measures, numbersOf } from "@/lib/math/eda-frame";
import { finite, quantile, shapeStats, sorted, type Shape } from "@/lib/math/eda-stats";
import { cn } from "@/lib/utils";
import { ACTION, EMPTY, many, nice, Pick, TD, TH, TR, useChoice, type Work } from "./bits";
import { Card, fade, tint, useLook, type Look } from "./plot";

const VIEWS = [{ id: "numbers", label: "Numbers" }, { id: "labels", label: "Categories" }, { id: "groups", label: "By group" }] as const;
type View = (typeof VIEWS)[number]["id"];

/** Every column in numbers, or one number split by groups */
export function Summary({ work, onColumn }: { work: Work; onColumn: (c: string) => void }) {
  const { profile } = work;
  const numbers = profile.columns.filter((c) => c.numStats);
  const labels = profile.columns.filter((c) => c.catStats && c.type !== "datetime");
  const groups = groupable(profile, 40);
  const can: Record<View, boolean> = { numbers: numbers.length > 0, labels: labels.length > 0, groups: groups.length > 0 && numbers.length > 0 };
  const [wanted, setView] = useState<View>("numbers");
  const view = can[wanted] ? wanted : can.numbers ? "numbers" : "labels";
  return (
    <Card title="Statistics" note={{ numbers: "Every number column. Click a heading to sort, or a row to look closer", labels: "Every category column", groups: "One number, split by one category or two" }[view]} plain extra={<Segments label="Table" value={view} options={VIEWS.filter((v) => can[v.id])} onChange={setView} />}>
      {view === "numbers" ? <Numbers work={work} columns={numbers} onColumn={onColumn} /> : view === "labels" ? <Labels work={work} columns={labels} onColumn={onColumn} /> : <Groups work={work} groups={groups} />}
    </Card>
  );
}

/** Copies a table so that it can be pasted into a spreadsheet */
const Copier = ({ rows }: { rows: () => (string | number)[][] }) => <button type="button" className={ACTION} onClick={() => void copyText(rows().map((r) => r.join("\t")).join("\n"), "Table copied. Paste it into a spreadsheet")}><Copy className="h-3.5 w-3.5" />Copy table</button>;

const COLUMNS: { name: string; about?: string; of: (s: Shape, c: ColumnProfile, v: number[]) => number; digits?: number }[] = [
  { name: "Rows", of: (s) => s.n, digits: 9 },
  { name: "Empty", of: (_, c) => c.missingCount, digits: 9 },
  { name: "Mean", of: (s) => s.mean },
  { name: "Std dev", of: (s) => s.sd },
  { name: "Min", of: (s) => s.min },
  { name: "5%", about: "5% of the rows are below this", of: (_s, _c, v) => quantile(v, 0.05) },
  { name: "25%", of: (s) => s.q1 },
  { name: "Median", of: (s) => s.median },
  { name: "75%", of: (s) => s.q3 },
  { name: "95%", about: "95% of the rows are below this", of: (_s, _c, v) => quantile(v, 0.95) },
  { name: "Max", of: (s) => s.max },
  { name: "Skewness", about: "Above 0, the long tail points to high values", of: (s) => s.skew, digits: 3 },
  { name: "Kurtosis", about: "Above 0, there are more extreme values than in a normal distribution", of: (s) => s.kurtosis, digits: 3 },
  { name: "Outliers", about: "Beyond 1.5 times the middle half's width", of: (_, c) => c.numStats!.iqrOutlierCount, digits: 9 },
];

function Numbers({ work, columns, onColumn }: { work: Work; columns: ColumnProfile[]; onColumn: (c: string) => void }) {
  const look = useLook();
  const [by, setBy] = useState<{ k: number; up: boolean } | null>(null);
  const made = useMemo(() => columns.map((c) => {
    const v = sorted(finite(numbersOf(work.rows, c.name)));
    const s = shapeStats(v);
    return { c, s, values: COLUMNS.map((k) => (s ? k.of(s, c, v) : NaN)) };
     
  }), [work.rows, work.profile]);
  const list = by ? [...made].sort((a, b) => (a.values[by.k] - b.values[by.k]) * (by.up ? 1 : -1)) : made;
  return (
    <>
      <div className="max-h-[420px] overflow-auto [scrollbar-width:thin]">
        <table className="w-full">
          <thead><tr>
            <th className={cn(TH, "pr-6")}>Column</th><th className={cn(TH, "min-w-36")}>Spread</th>
            {COLUMNS.map((k, i) => <th key={k.name} className={cn(TH, "text-right")} aria-sort={by?.k === i ? (by.up ? "ascending" : "descending") : undefined}><button type="button" title={k.about} onClick={() => setBy((b) => (b?.k === i ? (b.up ? null : { k: i, up: true }) : { k: i, up: false }))} className={cn("inline-flex cursor-pointer items-center gap-1 hover:text-zinc-900", by?.k === i && "font-semibold text-zinc-900")}>{k.name}{by?.k === i && (by.up ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}</button></th>)}
          </tr></thead>
          <tbody>{list.map(({ c, s, values }) => (
            <tr key={c.name} className={cn(TR, "cursor-pointer hover:bg-black/[0.02] dark:hover:bg-foreground/[0.04]")} onClick={() => onColumn(c.name)}>
              <td className={cn(TD, "pr-6")}><button type="button" className="max-w-52 cursor-pointer truncate font-semibold text-zinc-900">{c.name}</button></td>
              <td className={TD}>{s && <Range s={s} lo={s.min} hi={s.max} look={look} />}</td>
              {values.map((v, i) => <td key={i} className={cn(TD, "text-right", COLUMNS[i].name === "Empty" && v > 0 && "text-rose-600", COLUMNS[i].name === "Mean" && "font-semibold text-zinc-900")}>{nice(v, COLUMNS[i].digits)}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="mt-3"><Copier rows={() => [["Column", ...COLUMNS.map((k) => k.name)], ...list.map((l) => [l.c.name, ...l.values])]} /></div>
    </>
  );
}

/** A box plot one line high: the whole range, the middle half and the median */
function Range({ s, lo, hi, look }: { s: Shape; lo: number; hi: number; look: Look }) {
  const at = (v: number) => `${((v - lo) / (hi - lo || 1)) * 100}%`;
  return (
    <span aria-hidden className="relative block h-4 w-full min-w-28">
      <span className="absolute top-1/2 h-px -translate-y-1/2" style={{ left: at(s.min), right: `calc(100% - ${at(s.max)})`, background: look.soft }} />
      <span className="absolute inset-y-[3px] rounded-[3px]" style={{ left: at(s.q1), width: `max(${((s.q3 - s.q1) / (hi - lo || 1)) * 100}%, 2px)`, background: tint(look.series[0], look.ink.paper, 0.4) }} />
      <span className="absolute inset-y-px w-0.5 -translate-x-1/2 rounded-full" style={{ left: at(s.median), background: look.ink.strong }} />
    </span>
  );
}

function Labels({ work, columns, onColumn }: { work: Work; columns: ColumnProfile[]; onColumn: (c: string) => void }) {
  const look = useLook();
  const made = useMemo(() => columns.map((c) => {
    const l = labelsOf(work.rows, c.name, 2000);
    const order = l.levels.map((name, k) => ({ name, n: l.counts[k] })).sort((a, b) => b.n - a.n);
    const entropy = order.reduce((s, o) => s - (o.n ? (o.n / c.count) * Math.log2(o.n / c.count) : 0), 0);
    return { c, order, even: order.length > 1 ? entropy / Math.log2(order.length) : 0, once: order.filter((o) => o.n === 1).length };
     
  }), [work.rows, work.profile]);
  return (
    <>
      <div className="max-h-[420px] overflow-auto [scrollbar-width:thin]">
        <table className="w-full">
          <thead><tr><th className={TH}>Column</th><th className={cn(TH, "text-right")}>Rows</th><th className={cn(TH, "text-right")}>Empty</th><th className={cn(TH, "text-right")}>Values</th><th className={cn(TH, "text-right")}>Only once</th><th className={cn(TH, "text-right")} title="100% when every value is equally common">Evenness</th><th className={cn(TH, "min-w-64 pl-8")}>Shares</th><th className={TH}>Most common</th></tr></thead>
          <tbody>{made.map(({ c, order, even, once }) => (
            <tr key={c.name} className={cn(TR, "cursor-pointer hover:bg-black/[0.02] dark:hover:bg-foreground/[0.04]")} onClick={() => onColumn(c.name)}>
              <td className={TD}><button type="button" className="max-w-52 cursor-pointer truncate font-semibold text-zinc-900">{c.name}</button></td>
              <td className={cn(TD, "text-right")}>{c.count.toLocaleString("en")}</td><td className={cn(TD, "text-right", c.missingCount > 0 && "text-rose-600")}>{c.missingCount.toLocaleString("en")}</td><td className={cn(TD, "text-right")}>{order.length.toLocaleString("en")}</td><td className={cn(TD, "text-right")}>{once.toLocaleString("en")}</td><td className={cn(TD, "text-right")}>{Math.round(even * 100)}%</td>
              <td className={cn(TD, "pl-8")}><span aria-hidden className="flex h-3.5 w-full gap-[2px] overflow-hidden rounded-[4px]">{order.slice(0, 12).map((o, k) => <span key={o.name} title={`${o.name}: ${o.n.toLocaleString("en")}`} style={{ width: `${(o.n / c.count) * 100}%`, background: tint(look.series[0], look.ink.paper, Math.max(0.85 - k * 0.14, 0.14)) }} />)}{order.length > 12 && <span className="flex-1" style={{ background: look.quiet }} />}</span></td>
              <td className={cn(TD, "max-w-80 truncate")}>{order.slice(0, 3).map((o) => `${o.name} ${((100 * o.n) / c.count).toFixed(0)}%`).join(", ")}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="mt-3"><Copier rows={() => [["Column", "Rows", "Empty", "Values", "Only once", "Evenness", "Most common"], ...made.map((m) => [m.c.name, m.c.count, m.c.missingCount, m.order.length, m.once, m.even.toFixed(3), m.order[0]?.name ?? ""])]} /></div>
    </>
  );
}

const SHOW = [{ id: "mean", label: "Mean" }, { id: "median", label: "Median" }, { id: "sum", label: "Sum" }, { id: "sd", label: "Standard deviation" }, { id: "min", label: "Minimum" }, { id: "max", label: "Maximum" }, { id: "n", label: "Number of rows" }] as const;
const valueOf = (s: Shape | null, id: (typeof SHOW)[number]["id"]) => (!s ? NaN : id === "sum" ? s.mean * s.n : s[id]);

function Groups({ work, groups }: { work: Work; groups: string[] }) {
  const { profile, rows } = work;
  const look = useLook();
  const numbers = useMemo(() => measures(profile), [profile]);
  const [value, setValue] = useChoice(numbers, mainNumber(profile));
  const [first, setFirst] = useChoice(groups.filter((g) => g !== value));
  const rest = groups.filter((g) => g !== value && g !== first);
  const [second, setSecond] = useState("");
  const across = rest.includes(second) ? second : "";
  const [show, setShow] = useState<(typeof SHOW)[number]["id"]>("mean");
  const made = useMemo(() => {
    if (!value || !first) return null;
    const v = numbersOf(rows, value);
    const a = labelsOf(rows, first, 40);
    const b = across ? labelsOf(rows, across, 14) : null;
    const gather = (is: (i: number) => boolean) => { const out: number[] = []; for (let i = 0; i < v.length; i++) if (Number.isFinite(v[i]) && is(i)) out.push(v[i]); return shapeStats(out); };
    const all = gather(() => true);
    return {
      a: a.levels, b: b?.levels ?? [], all, rows: a.levels.map((_, k) => gather((i) => a.codes[i] === k)), columns: b?.levels.map((_, k) => gather((i) => b.codes[i] === k)) ?? [],
      cells: b ? a.levels.map((_, r) => b.levels.map((__, c) => gather((i) => a.codes[i] === r && b.codes[i] === c))) : [],
    };
  }, [rows, value, first, across]);
  if (!made?.all) return <p className={EMPTY}>Choose a number and a category.</p>;
  const { all } = made;
  const total = all.mean * all.n;
  const shares = addsUp(value) && made.rows.every((s) => !s || s.mean * s.n >= 0);
  const known = made.cells.flat().map((s) => valueOf(s, show)).filter(Number.isFinite);
  const [lo, hi] = [Math.min(...known), Math.max(...known)];
  return (
    <>
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Pick label="Number" value={value} options={numbers} onChange={setValue} />
        <Pick label="For each" value={first} options={groups.filter((g) => g !== value)} onChange={setFirst} />
        <Pick label="And across" value={across} options={[{ id: "", label: "Nothing" }, ...rest]} onChange={setSecond} />
        {across && <Pick label="Show" value={show} options={SHOW} onChange={(v) => setShow(v as "mean")} />}
      </div>
      <div className="max-h-[420px] overflow-auto [scrollbar-width:thin]">
        {across ? (
          <table className="w-full border-separate border-spacing-[2px]">
            <thead><tr><th className={TH}>{first}</th>{made.b.map((b) => <th key={b} className={cn(TH, "!px-3 text-right")}>{b}</th>)}<th className={cn(TH, "!px-3 text-right")}>All</th></tr></thead>
            <tbody>
              {made.a.map((a, r) => (
                <tr key={a}>
                  <td className={cn(TD, "font-semibold text-zinc-900")}>{a}</td>
                  {made.b.map((b, c) => { const s = made.cells[r][c]; const v = valueOf(s, show); const t = (v - lo) / (hi - lo || 1); return <td key={b} title={s ? many(s.n, "row") : "no rows"} className={cn(TD, "rounded-md !px-3 text-right", Number.isFinite(v) && "font-medium text-zinc-900")} style={Number.isFinite(v) ? { background: fade(look.series[0], 0.05 + 0.4 * t) } : undefined}>{nice(v)}</td>; })}
                  <td className={cn(TD, "!px-3 text-right font-semibold text-zinc-900")}>{nice(valueOf(made.rows[r], show))}</td>
                </tr>
              ))}
              <tr><td className={cn(TD, "text-zinc-500")}>All</td>{made.b.map((b, c) => <td key={b} className={cn(TD, "!px-3 text-right font-semibold text-zinc-900")}>{nice(valueOf(made.columns[c], show))}</td>)}<td className={cn(TD, "!px-3 text-right font-bold text-zinc-900")}>{nice(valueOf(all, show))}</td></tr>
            </tbody>
          </table>
        ) : (
          <table className="w-full">
            <thead><tr><th className={TH}>{first}</th><th className={cn(TH, "min-w-44")}>Spread on one scale</th>{["Rows", "Mean", "95% interval", "Median", "Std dev", "Min", "Max", ...(shares ? ["Sum", "Share"] : [])].map((h) => <th key={h} className={cn(TH, "text-right")}>{h}</th>)}</tr></thead>
            <tbody>{made.a.map((a, r) => { const s = made.rows[r]; return s && (
              <tr key={a} className={TR}>
                <td className={cn(TD, "font-semibold text-zinc-900")}>{a}</td><td className={TD}><Range s={s} lo={all.min} hi={all.max} look={look} /></td><td className={cn(TD, "text-right")}>{s.n.toLocaleString("en")}</td><td className={cn(TD, "text-right font-semibold text-zinc-900")}>{nice(s.mean)}</td><td className={cn(TD, "text-right")}>{s.n > 2 ? `${nice(s.ci[0], 3)} to ${nice(s.ci[1], 3)}` : "–"}</td><td className={cn(TD, "text-right")}>{nice(s.median)}</td><td className={cn(TD, "text-right")}>{s.n > 1 ? nice(s.sd) : "–"}</td><td className={cn(TD, "text-right")}>{nice(s.min)}</td><td className={cn(TD, "text-right")}>{nice(s.max)}</td>
                {shares && <><td className={cn(TD, "text-right")}>{nice(s.mean * s.n)}</td><td className={cn(TD, "text-right")}>{((100 * s.mean * s.n) / total).toFixed(1)}%</td></>}
              </tr>
            ); })}</tbody>
          </table>
        )}
      </div>
      <div className="mt-3"><Copier rows={() => (across ? [[first, ...made.b, "All"], ...made.a.map((a, r) => [a, ...made.b.map((_, c) => valueOf(made.cells[r][c], show)), valueOf(made.rows[r], show)])] : [[first, "Rows", "Mean", "Median", "Std dev", "Min", "Max"], ...made.a.flatMap((a, r) => { const s = made.rows[r]; return s ? [[a, s.n, s.mean, s.median, s.sd, s.min, s.max]] : []; })]).map((r) => r.map((v) => (typeof v === "number" && !Number.isFinite(v) ? "" : v)))} /></div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* What suits each kind of column                                      */
/* ------------------------------------------------------------------ */

const GUIDE = [
  { kind: "Number", charts: "Histogram, density, raincloud, box, Q–Q. Against another number: scatter, hexbin", tests: "Welch's t, ANOVA or Kruskal–Wallis by group. Pearson or Spearman against a number", prepare: "Fill from similar rows or with the median. Cap at 1.5 or 3 × IQR. Power transform for a long tail", avoid: "Pie charts. The mean alone when there are outliers" },
  { kind: "Category", charts: "Bar, Pareto, treemap, mosaic. Several at once: Sankey", tests: "Chi-square and Cramér's V against another category", prepare: "Merge spellings. Group rare values. One-hot columns for models", avoid: "Numbering unordered values 1, 2, 3, which invents an order" },
  { kind: "Yes or no", charts: "Stacked to 100%, grouped box or raincloud", tests: "Two groups: Welch's t or Mann–Whitney", prepare: "Store as 0 and 1. Keep gaps as a value of their own", avoid: "Density curves. Accuracy as the score when one answer is rare" },
  { kind: "Date", charts: "Line, spread over time, cycle, calendar", tests: "Mann–Kendall for trend, autocorrelation for repeats", prepare: "Take out weekday, month or hour as new columns", avoid: "Shuffling rows before you test a forecast" },
];
export function Guide() {
  return (
    <Card title="Guide" note="What suits each kind of column" plain height="overflow-x-auto [scrollbar-width:thin]">
      <table className="w-full min-w-[820px] table-fixed">
        <thead><tr><th className={cn(TH, "w-24")}>Column</th><th className={TH}>Charts</th><th className={TH}>Tests</th><th className={TH}>Prepare</th><th className={TH}>Avoid</th></tr></thead>
        <tbody>{GUIDE.map((g) => <tr key={g.kind} className={cn(TR, "align-top")}><td className={cn(TD, "font-semibold text-zinc-900")}>{g.kind}</td>{[g.charts, g.tests, g.prepare, g.avoid].map((t) => <td key={t} className={cn(TD, "!whitespace-normal leading-relaxed")}>{t}</td>)}</tr>)}</tbody>
      </table>
    </Card>
  );
}
