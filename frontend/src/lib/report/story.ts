/** What the PDF report says: every analysis of EDA Studio, turned into chapters, sentences and charts.
 *  The sentences only say what the numbers show. They never name a cause. */
import type { DataInsight, DataRow, DatasetProfile } from "../math/eda-engine";
import type { JobName, Jobs } from "../math/eda-jobs";
import { addsUp, fieldOf, fieldsOf, groupable, labelsOf, mainNumber, measures, numbersOf, timesOf } from "../math/eda-frame";
import { gapsOf } from "../math/eda-gaps";
import { MODELS, type ModelId } from "../math/eda-models";
import { qualityOf, suggestSteps } from "../math/eda-recipe";
import { density, finite, histogram, correlationP, kruskal, lineFit, linksOf, mannWhitney, meanOf, medianOf, pearson, quantile, sampleIndex, sdOf, sorted, type Field } from "../math/eda-stats";
import { seriesOf, usualStep, type Step } from "../math/eda-time";

/* ------------------------------------------------------------------ */
/* Words and numbers                                                   */
/* ------------------------------------------------------------------ */

const DIGITS = new Intl.NumberFormat("en", { maximumFractionDigits: 8 });
/** Three figures are enough to read; thousands are marked */
export function num(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a < 1e-12) return "0";
  if (a >= 1e9 || a < 1e-4) return v.toExponential(2).replace("e+", "e").replace(/-/g, "−");
  const s = a >= 1000 ? Math.round(v) : Number(v.toPrecision(digits));
  return DIGITS.format(s).replace(/-/g, "−");
}
const count = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : more}`;
const pct = (v: number) => (v > 0 && v < 0.01 ? "under 1%" : v < 1 && v > 0.99 ? "over 99%" : `${Math.round(v * 100)}%`);
const pSay = (p: number) => (p < 0.001 ? "p < 0.001" : `p = ${p.toFixed(3)}`);
/** A score, always with two decimals so that a column of them lines up */
const fixed2 = (v: number) => (Number.isFinite(v) ? (Math.abs(v) < 0.005 ? "0.00" : v.toFixed(2).replace("-", "−")) : "–");
/** Whether a column's name takes "rise" instead of "rises", as Orders, Total_Sales and "Units in stock" do, unlike "Number of orders" */
const isMany = (name: string) => {
  const last = name.replace(/\(.*?\)|\[.*?\]/g, " ").trim().replace(/_/g, " ").replace(/\s(for|of|in|on|per|since|from|by|to|with|at|during|over)\s.*$/i, "").split(/\s+/).pop() ?? "";
  return /[^suiaSUIA'’]s$/i.test(last) && !/^(lens|series|species|diabetes|news)$/i.test(last) && !/^[A-Z]{2,4}$/.test(last);
};
const does = (name: string, verb: string) => (isMany(name) ? verb : verb === "say" ? "says" : verb === "are" ? "is" : `${verb}s`);
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const word = (n: number) => WORDS[n] ?? n.toLocaleString("en");
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
/** Long names and cells are cut, so that one of them can’t push everything else aside */
const cut = (t: string, most = 44) => (t.length > most ? `${t.slice(0, most - 1).trimEnd()}…` : t);
/** Cut in the middle, because names such as reading_01 and reading_02 differ at the end */
const squeeze = (t: string, most = 18) => (t.length > most ? `${t.slice(0, Math.ceil(most / 2) - 1)}…${t.slice(-Math.floor(most / 2))}` : t);
const day = (t: number, step: Step | "day" = "day") =>
  new Date(t).toLocaleDateString("en-GB", { timeZone: "UTC", year: "numeric", ...(step === "year" ? {} : { month: "short" }), ...(step === "month" || step === "quarter" || step === "year" ? {} : { day: "numeric" }) }).replace(/ /g, "\u00a0");
/** Bold in the report. Control characters serve as marks, so an asterisk in a column name stays an asterisk. */
const b = (s: string) => `\u0001${s}\u0002`;

/* ------------------------------------------------------------------ */
/* Charts: every place is a share of the plot, from the bottom left    */
/* ------------------------------------------------------------------ */

export type Tone = "blue" | "rose" | "amber" | "green" | "violet" | "teal" | "ink" | "quiet";
export interface Tick { at: number; label: string }
export type Layer =
  | { kind: "line"; at: [number, number][]; tone: Tone; width: number; dashed?: boolean; fade?: number }
  | { kind: "area"; top: [number, number][]; low: [number, number][]; tone: Tone; fade: number }
  | { kind: "dots"; at: [number, number][]; tone: Tone; size: number; fade: number }
  | { kind: "bars"; at: [number, number, number][]; tone: Tone; fade: number }
  | { kind: "note"; at: [number, number]; text: string; tone: Tone; side: "left" | "right" | "center" };
export interface Plot { x: Tick[]; y: Tick[]; xTitle: string; yTitle: string; layers: Layer[]; alt: string }

/** Round numbers that cover a range */
function ticks(lo: number, hi: number, want = 5): number[] {
  if (!(hi > lo)) return [lo];
  const ten = 10 ** Math.floor(Math.log10((hi - lo) / want));
  const lines = (step: number) => Math.floor(hi / step + 1e-9) - Math.ceil(lo / step - 1e-9) + 1;
  const step = [1, 2, 2.5, 5, 10].map((m) => m * ten).reduce((best, q) => (Math.abs(lines(q) - want) < Math.abs(lines(best) - want) ? q : best));
  const from = Math.ceil(lo / step - 1e-9);
  return Array.from({ length: lines(step) }, (_, i) => Number(((from + i) * step).toPrecision(12)));
}
/** Dates at the start of a year, month, day or hour, about six of them */
function dateTicks(lo: number, hi: number): Tick[] {
  const s = scale(lo, hi);
  const [hour, date] = [36e5, 864e5];
  const say = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
  const months = (hi - lo) / date / 30.44;
  const out: Tick[] = [];
  if (months >= 5) {
    const step = [1, 2, 3, 6, 12, 24, 60, 120, 240, 600].find((m) => months / m <= 8) ?? 1200;
    const first = new Date(lo);
    for (let m = Math.ceil((first.getUTCFullYear() * 12 + first.getUTCMonth()) / step) * step; ; m += step) {
      const t = Date.UTC(Math.floor(m / 12), m % 12);
      if (t > hi) return out;
      // A label at the very end would stick out into the margin
      if (t >= lo && s(t) <= 0.965) out.push({ at: s(t), label: step >= 12 ? say(t, { year: "numeric" }) : say(t, { month: "short", year: "numeric" }) });
    }
  }
  const step = [hour, 3 * hour, 6 * hour, 12 * hour, date, 2 * date, 7 * date, 14 * date, 28 * date].find((d) => (hi - lo) / d <= 8) ?? 28 * date;
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) if (s(t) <= 0.965) out.push({ at: s(t), label: step < date ? `${say(t, { day: "numeric", month: "short" })} ${new Date(t).toISOString().slice(11, 16)}` : say(t, { day: "numeric", month: "short" }) });
  return out;
}
const short = (v: number) => (Math.abs(v) >= 1e6 ? `${num(v / 1e6)}M` : Math.abs(v) >= 10_000 ? `${num(v / 1000)}k` : num(v, 4));
const scale = (lo: number, hi: number) => (v: number) => Math.round(((v - lo) / (hi - lo || 1)) * 1e4) / 1e4;
const axis = (lo: number, hi: number, want?: number): Tick[] => ticks(lo, hi, want).map((v) => ({ at: scale(lo, hi)(v), label: short(v) }));
/** A range with a little air, without the few values far outside it */
function rangeOf(v: number[], calm: number | false = 4): [number, number] {
  const s = sorted(v);
  const [q1, q3] = [quantile(s, 0.25), quantile(s, 0.75)];
  const reach = (q3 - q1) * (calm || 0);
  let [i, j] = [0, s.length - 1];
  // It ends at the last value that is not far off, so that no part of a picture stays empty
  if (reach > 0) {
    while (s[i] < q1 - reach) i++;
    while (s[j] > q3 + reach) j--;
  }
  const [lo, hi] = [s[i], s[j]];
  const air = (hi - lo || Math.abs(hi) || 1) * 0.04;
  return [lo - air, hi + air];
}

/* ------------------------------------------------------------------ */
/* The report                                                          */
/* ------------------------------------------------------------------ */

export interface Fact { big: string; small: string }
export interface Picture { title: string; note: string; file: string }
export interface Finding { title: string; text: string; chapter: string }
export interface ColumnCard { name: string; kind: string; line: string; bars: number[]; labels: { name: string; share: number }[]; empty: string }
export interface Story {
  name: string; date: string; source: string;
  size: string;
  ridges: { name: string; y: number[] }[]; ridgeNote: string;
  lead: string; /** what to bear in mind about everything that follows */ caveat: string; facts: Fact[]; findings: Finding[]; start: { title: string; text: string } | null;
  health: { score: number; verdict: string; text: string; parts: { name: string; score: number; note: string }[]; gaps: { column: string; share: number; text: string }[]; notes: { title: string; text: string }[] };
  columns: ColumnCard[]; moreColumns: number;
  links: null | { title: string; text: string; key: Fact; plot: Plot | null; /** a link that turns around inside the groups */ twist: { title: string; text: string; plot: Plot; groups: { name: string; tone: Tone }[] } | null; /** how the values of one category share out over those of another */ cross: { title: string; names: string[]; rows: { name: string; n: string; cells: { text: string; share: number }[] }[] } | null; names: string[]; cells: number[][]; top: { a: string; b: string; value: number }[]; note: string; tested: number };
  groups: null | {
    title: string; text: string; key: Fact; value: string; by: string; note: string; alt: string; x: Tick[];
    rows: { name: string; n: string; low: number; mid: number; high: number; y: number[]; /** each row, in small groups */ dots: number[]; label: string }[];
    /** the medians of the other number columns in the same groups, and how far each is from the median of all rows */
    others: { names: string[]; rows: { name: string; all: string; cells: { text: string; lean: number }[] }[] } | null;
  };
  /** the main number over two others: a landscape, drawn by report.ts, and its values by thirds */
  space: null | { title: string; text: string; x: string; y: string; main: string; /** whether the main number rises with x and with y */ rises: [boolean, boolean]; across: string[]; rows: { name: string; cells: { text: string; n: string; share: number }[] }[]; /** what the landscape shows, and what the table does */ note: string; tableNote: string; file: string };
  time: null | { title: string; text: string; key: Fact; plot: Plot; outlook: string; cycle: Plot | null; cycleTitle: string; facts: Fact[] };
  model: null | { title: string; text: string; key: Fact; measure: string; board: { name: string; score: number; label: string; best: boolean }[]; needs: { name: string; share: number; label: string }[]; needsNote: string; plot: Plot | null; effect: Plot | null; effectTitle: string; effectNote: string; caution: string };
  families: null | { title: string; text: string; key: Fact; plot: Plot; groups: { name: string; size: string; text: string; tone: Tone }[] };
  odd: { row: string; text: string }[];
  /** pictures made by report.ts */ gallery: null | { name: string; title: string; text: string; items: Picture[] };
  recipe: { text: string; rows: string; skipped: boolean }[]; recipeText: string;
  next: { title: string; text: string }[]; questions: string[];
  tables: { schema: string[][]; numbers: string[][]; fences: string[][]; labels: string[][]; links: string[][] };
  methods: { name: string; text: string }[];
  terms: { name: string; text: string }[];
}

export type Run = <N extends JobName>(name: N, args: Parameters<Jobs[N]>) => Promise<ReturnType<Jobs[N]>>;
export interface StoryInput {
  profile: DatasetProfile; rows: DataRow[]; insights: DataInsight[];
  /** the steps that were applied, how many rows each left, and whether it added columns made from others */
  steps: { text: string; rows: number; error?: string; adds: boolean }[];
  /** the table before any step */
  before: { rows: number; headers: string[] };
  /** where the table comes from, if that is known */
  source: string;
  /** the full names of columns that were too long for a heading */
  full?: Record<string, string>;
}

const TONES: Tone[] = ["blue", "rose", "amber", "green", "violet"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const AHEAD: Record<Step, number> = { hour: 48, day: 28, week: 12, month: 12, quarter: 4, year: 3 };
const UNIT: Record<Step, string> = { hour: "hour", day: "day", week: "week", month: "month", quarter: "quarter", year: "year" };
/** Columns whose name says that they are an outcome, the clearest first */
const OUTCOMES = [/surviv|churn|diagnos|default/i, /species|cultivar|variety/i, /^(target|outcome|class|label|result)$/i];

/** An analysis that can't be made leaves its chapter out, not the report */
const attempt = async <T>(work: Promise<T>): Promise<T | null> => { try { return await work; } catch { return null; } };

export async function storyOf({ profile, rows, insights, steps: applied, before, source, full = {} }: StoryInput, run: Run, onStage: (text: string) => void): Promise<Story> {
  const numbers = measures(profile);
  // A column made by a step repeats what the others say, so it proves nothing about them
  const made = new Set(profile.columns.map((c) => c.name).filter((n) => !before.headers.includes(n) && applied.some((d) => !d.error && d.adds)));
  const own = numbers.filter((n) => !made.has(n));
  const main = made.has(mainNumber(profile)) ? own[0] ?? "" : mainNumber(profile);
  const labels = groupable(profile, 12).filter((g) => !numbers.includes(g) && !made.has(g));
  const findings: Finding[] = [];
  const clauses: string[] = [];
  const questions: string[] = [];
  const terms = new Map<string, string>();
  const methods: Story["methods"] = [];

  /** Writes one chapter. If unusual data breaks it, the report goes on without it. */
  const chapter = async (name: string, write: () => Promise<void>, drop: () => void) => {
    const kept: [unknown[], number][] = [findings, clauses, questions, methods].map((l) => [l, l.length]);
    try {
      await write();
    } catch (e) {
      console.error(`The report leaves out its chapter on ${name}`, e);
      for (const [l, n] of kept) l.length = n;
      drop();
    }
  };

  /* ---- Health ---- */
  const quality = qualityOf(profile, rows);
  if (quality.parts.some((q) => /IQR/.test(q.note))) terms.set("IQR, interquartile range", "The width of the middle half of the values. It shows how far apart usual values are.");
  const gaps = profile.totalMissingCells ? gapsOf(profile, rows) : [];
  const score = Math.round(quality.score);
  const worst = [...quality.parts].sort((p, q) => p.score - q.score)[0];
  const health: Story["health"] = {
    score,
    verdict: score >= 95 ? "In excellent shape" : score >= 85 ? "In good shape, with a few loose ends" : score >= 70 ? "Usable, once a few things are fixed" : "Needs care before you rely on it",
    text: worst.score >= 99.5
      ? "Nothing in the five checks stands in your way. You can work with this table as it is."
      : `${score >= 99 ? "The one thing worth a look" : `The table scores ${b(`${score} out of 100`)}. The first thing to look at`}: ${worst.note.charAt(0).toLowerCase()}${worst.note.slice(1)}.`,
    parts: quality.parts.map((p) => ({ name: p.name, score: Math.round(p.score), note: p.note })),
    gaps: gaps.slice(0, 4).map((g) => ({
      column: g.column, share: g.missing / rows.length,
      text: g.causes.length
        ? g.causes.slice(0, 2).map((c) =>
          c.kind === "number" ? `Where it is empty, ${c.column} is ${c.empty > c.filled ? "higher" : "lower"}: a median of ${num(c.empty)} against ${num(c.filled)}.`
          : c.kind === "label" ? `Most common where ${c.column} is ${c.level}: ${pct(c.share)} of rows against ${pct(c.rest)} elsewhere.`
          : c.kind === "time" ? `Most fall between ${day(c.from)} and ${day(c.to)}.`
          : `Often empty together with ${c.column}, in ${count(c.rows, "row")}.`).join(" ") + " These gaps are not random, so dropping the rows would tilt your results."
        : "No pattern found. The gaps look random.",
    })),
    // Gaps, copies and links have a place of their own in the report
    notes: insights.filter((n) => ["distribution", "outliers", "imbalance", "comparison"].includes(n.category) || n.id === "constant_columns" || n.id === "potential_id_cols").slice(0, 5).map((n) => ({ title: n.title, text: `${n.explanation} ${n.evidence}.` })),
  };

  /* ---- Columns ---- */
  // All of them where one page has room, or else a page full
  const cards = profile.columns.length > 18 ? 14 : 18;
  const columns = profile.columns.slice(0, cards).map((c): ColumnCard => {
    const empty = c.missingCount ? `${pct(c.missingCount / rows.length)} empty` : "";
    const card = { name: c.name, empty, bars: [] as number[], labels: [] as ColumnCard["labels"] };
    if (c.type === "datetime") {
      const t = sorted(finite(timesOf(rows, c.name)));
      return { ...card, kind: "Date", line: t.length ? `From ${day(t[0])} to ${day(t[t.length - 1])}.` : "No readable dates.", bars: t.length ? high(histogram(t, 28).counts) : [] };
    }
    if (c.isConstant) return { ...card, kind: "Constant", line: "The same value in every row, so it tells you nothing about them." };
    if (c.isPotentialId) return { ...card, kind: "Identifier", line: "Every value is different. It names the rows, so the analyses leave it out." };
    if (c.type === "numerical" && c.numStats) {
      const v = finite(numbersOf(rows, c.name));
      const s = c.numStats;
      const [lo, hi] = rangeOf(v);
      const shape = s.skewness > 1 ? " A few high values stretch the average." : s.skewness < -1 ? " A few low values pull the average down." : "";
      return { ...card, kind: "Number", line: `Typically ${b(num(s.median))}. Half of all values lie between ${num(s.q1)} and ${num(s.q3)}.${shape}`, bars: high(histogram(v.filter((x) => x >= lo && x <= hi), 28).counts) };
    }
    const l = labelsOf(rows, c.name, 5);
    const full = l.counts.reduce((x, y) => x + y, 0) || 1;
    const top = l.levels.map((name, i) => ({ name, share: l.counts[i] / full })).slice(0, l.folded ? -1 : undefined).sort((x, y) => y.share - x.share);
    if (c.uniqueCount > Math.max(24, c.count * 0.5)) return { ...card, kind: "Text", line: `${count(c.uniqueCount, "different text")}, so mostly free writing.` };
    return { ...card, kind: c.type === "boolean" ? "Yes or no" : "Category", line: `${upper(word(c.uniqueCount))} different values. The most common is ${b(cut(String(c.catStats?.topValue ?? top[0]?.name ?? "–")))}, in ${pct((c.catStats?.topPct ?? 0) / 100)} of rows.`, labels: top.slice(0, 4).map((t) => ({ ...t, name: cut(t.name, 12) })) };
  });

  /* ---- Cover ---- */
  const ridges = (own.length ? own : numbers).slice(0, 14).map((name) => {
    const v = finite(numbersOf(rows, name));
    const d = density(v.length > 4000 ? sampleIndex(v.length, 4000).map((i) => v[i]) : v, 90, 0.7, rangeOf(v));
    return { name, y: high(d.y) };
  });
  const steps = ridges.length ? [] : groupable(profile, 24).slice(0, 10).map((name) => ({ name, y: high([...labelsOf(rows, name).counts].sort((x, y) => y - x).flatMap((n) => [n, n, n])) }));
  const shown = ridges.length ? ridges : steps;
  const ridgeNote = shown.length === 1 ? `The ridge shows how often each value of ${cut(shown[0].name, 30)} occurs, ${ridges.length ? "from low values to high" : "from the most common to the rarest"}.` : shown.length ? `Each ridge is one ${ridges.length ? "number column of your table, from low values to high" : "category column of your table, from its most common value to its rarest"}: ${list(shown.map((r) => cut(r.name, 30)))}.` : "";

  /* ---- Links ---- */
  onStage("Looking for links");
  const some = rows.length > 8000 ? sampleIndex(rows.length, 8000).map((i) => rows[i]) : rows;
  const candidates = fieldsOf(profile, some).filter((f) => !made.has(f.name));
  const fields = [...candidates].sort((x, y) => Number(y.name === main) - Number(x.name === main)).slice(0, 14).sort((x, y) => candidates.indexOf(x) - candidates.indexOf(y));
  let links = null as Story["links"];
  let linkTable: string[][] = [];
  const found = fields.length > 1 ? await attempt(run("links", [fields, "auto"])) : null;
  await chapter("links", async () => {
    if (!found) return;
    const ranked = found.names.flatMap((a, i) => found.names.slice(i + 1).flatMap((c, k) => { const link = found.cells[i][i + 1 + k]; return link && Number.isFinite(link.p) ? [{ a, b: c, link }] : []; }))
      .sort((p, q) => Math.abs(q.link.value) - Math.abs(p.link.value));
    linkTable = ranked.slice(0, 15).map(({ a, b: c, link }) => {
      const { columns: known, spearmanMatrix } = profile.correlations;
      const rho = spearmanMatrix[known.indexOf(a)]?.[known.indexOf(c)];
      return [a, c, link.measure.replace(" η", "").replace(/ r$/, " correlation"), fixed2(link.value), rho === undefined ? "–" : fixed2(rho), pSay(link.p).replace(/^p (= )?/, ""), link.n.toLocaleString("en")];
    });
    methods.push({ name: "Links", text: `Pearson’s correlation between two numbers, the correlation ratio between a number and a category, and Cramér’s V, corrected for bias, between two categories.${some.length < rows.length ? ` Worked out on ${some.length.toLocaleString("en")} rows drawn at random.` : ""} With ${ranked.length} ${ranked.length === 1 ? "pair" : "pairs"} compared, a few small p-values can appear by chance.` });
    const pairs = ranked.filter((r) => own.includes(r.a) && own.includes(r.b) && Math.abs(r.link.value) < 0.999);
    // The number people care about comes first, if it has a link worth telling
    const first = pairs.find((r) => (r.a === main || r.b === main) && Math.abs(r.link.value) >= 0.5) ?? pairs[0];
    // Where two numbers have next to nothing to do with each other, a close link with a category says more
    const faint = first && (first.link.p >= 0.05 || Math.abs(first.link.value) < 0.2) && ranked[0].link.p < 0.05 && Math.abs(ranked[0].link.value) >= 0.3;
    const star = faint ? undefined : first;
    if (star) {
      const [x, y] = star.a === main ? [star.b, star.a] : star.b === main ? [star.a, star.b] : [star.a, star.b];
      const [vx, vy] = [numbersOf(rows, x), numbersOf(rows, y)];
      const both = Array.from(vx.keys()).filter((i) => Number.isFinite(vx[i]) && Number.isFinite(vy[i]));
      const r = pearson(both.map((i) => vx[i]), both.map((i) => vy[i]));
      const p = correlationP(r, both.length);
      const [usualX, usualY] = [rangeOf(both.map((i) => vx[i])), rangeOf(both.map((i) => vy[i]))];
      const near = both.filter((i) => vx[i] >= usualX[0] && vx[i] <= usualX[1] && vy[i] >= usualY[0] && vy[i] <= usualY[1]);
      const [rx, ry] = [rangeOf(near.map((i) => vx[i]), false), rangeOf(near.map((i) => vy[i]), false)];
      const drawn = sampleIndex(near.length, 700).map((i) => near[i]);
      const [sx, sy] = [scale(...rx), scale(...ry)];
      const line = lineFit(both.map((i) => vx[i]), both.map((i) => vy[i]), 2);
      const ends = line && trimLine(line.x[0], line.y[0], line.x[1], line.y[1], rx, ry);
      // Answers from 1 to 5 fall on a few places again and again. There, the size of a dot says how many rows it stands for.
      const places = new Map<string, { at: [number, number]; n: number }>();
      for (const i of near) { const k = `${vx[i]} ${vy[i]}`; const q = places.get(k); if (q) q.n++; else places.set(k, { at: [sx(vx[i]), sy(vy[i])], n: 1 }); }
      const stacked = near.length >= 40 && places.size <= near.length * 0.4;
      let fullest = 1;
      for (const q of places.values()) fullest = Math.max(fullest, q.n);
      const sizes = Array.from({ length: 8 }, (_, k) => Array.from(places.values()).filter((q) => Math.ceil(Math.sqrt(q.n / fullest) * 8) === k + 1).map((q) => q.at));
      const dots: Layer[] = stacked
        ? sizes.flatMap((at, k): Layer[] => (at.length ? [{ kind: "dots", at, tone: "blue", size: 1.4 + k * 1.05, fade: 0.55 }] : []))
        : [{ kind: "dots", at: drawn.map((i) => [sx(vx[i]), sy(vy[i])]), tone: "blue", size: drawn.length > 300 ? 1.5 : 2.1, fade: drawn.length > 300 ? 0.45 : 0.6 }];
      const far = both.length - near.length;
      const calm = far ? pearson(near.map((i) => vx[i]), near.map((i) => vy[i])) : r;
      const pulled = far > 0 && Math.abs(calm - r) > 0.05 ? ` ${far === 1 ? "One far-off row pulls" : `${upper(word(far))} far-off rows pull`} this ${Math.abs(calm) > Math.abs(r) ? "down" : "up"}: without ${far === 1 ? "it" : "them"}, the correlation is ${b(fixed2(calm))}.` : "";
      const strong = Math.abs(r) >= 0.7 ? "closely" : Math.abs(r) >= 0.4 ? "clearly" : "loosely";
      const sure = p < 0.05;
      const title = !sure ? "No link between two numbers is certain" : Math.abs(r) < 0.2 ? "No two numbers move strongly together" : r > 0 ? `${y} ${does(y, "rise")} with ${x}` : `${y} ${does(y, "fall")} as ${x} ${does(x, "rise")}`;
      links = {
        title, key: { big: fixed2(r), small: `correlation of ${x} and ${y}` },
        text: !sure ? `The closest pair, ${x} and ${y}, has a correlation of ${b(fixed2(r))}. With ${count(both.length, "row")}, chance alone could produce that (${pSay(p)}).`
          : Math.abs(r) < 0.2 ? `The closest pair, ${x} and ${y}, has a correlation of ${b(fixed2(r))}. It is no accident, but so weak that one says almost nothing about the other.`
          : `${upper(strong)} linked, with a correlation of ${b(fixed2(r))}. Knowing ${x} accounts for about ${b(pct(r * r))} of the differences in ${y}.${pulled} A link is not a cause: something else may drive both.`,
        plot: {
          x: axis(...rx), y: axis(...ry, 4), xTitle: x, yTitle: y, alt: `Scatter of ${y} against ${x}. Correlation ${fixed2(r)}.`,
          layers: [...dots, ...(ends ? [{ kind: "line", at: ends.map(([p, q]) => [sx(p), sy(q)] as [number, number]), tone: "rose", width: 1.6 } as Layer] : [])],
        },
        twist: null, cross: null, names: found.names.map((n) => squeeze(n)), cells: found.cells.map((row) => row.map((c) => (c ? Math.round(c.value * 1000) / 1000 : 0))), 
        top: ranked.slice(0, 8).filter((q, i) => i < 3 || Math.abs(q.link.value) >= 0.1).map((q) => ({ a: q.a, b: q.b, value: q.link.value })),
        note: `${drawn.length < near.length && !stacked ? `${count(drawn.length, "row")} drawn at random, line fitted to all ${both.length.toLocaleString("en")}` : `${count(both.length, "row")}, with the best straight line`}.${stacked ? " A larger dot stands for more rows with the same values." : ""}${far ? ` ${count(far, "far-off row lies", "far-off rows lie")} outside the picture but still count${far === 1 ? "s" : ""}.` : ""}`,
        tested: ranked.length,
      };
      terms.set("Correlation", "How closely two columns follow a straight line, from −1 (one falls as the other rises) through 0 (no line) to +1.");
      if (ranked.slice(0, 8).some((q) => /ratio/.test(q.link.measure))) terms.set("Correlation ratio", "How far apart the groups of a category are on a number, from 0 (all alike) to 1 (fully apart).");
      if (ranked.slice(0, 8).some((q) => /Cram/.test(q.link.measure))) terms.set("Cramér’s V", "How strongly two categories go together, from 0 to 1.");
      if (sure && Math.abs(r) >= 0.4) {
        findings.push({ title, text: `The correlation is ${fixed2(r)} over ${count(both.length, "row")}${pulled ? `, and ${fixed2(calm)} without ${word(far)} far-off ${far === 1 ? "row" : "rows"}` : ""}.`, chapter: "links" });
        if (y === main) clauses.push(r > 0 ? `${does(y, "rise")} with ${x}` : `${does(y, "fall")} as ${x} ${does(x, "rise")}`);
        questions.push(`What lies behind the link between ${x} and ${y}? Is there a third thing that moves both?`);
      }
      const other = ranked.find((q) => Math.abs(q.link.value) >= 0.4 && q.link.value < 0 && !(q.a === star.a && q.b === star.b) && own.includes(q.a) && own.includes(q.b));
      if (other) questions.push(`${other.b} ${does(other.b, "tend")} to fall as ${other.a} ${does(other.a, "rise")}. Is that what you would expect?`);
    } else if (ranked.length) {
      // No two numbers worth drawing against each other, but other columns can go together as well
      const text = (n: string) => candidates.find((f) => f.name === n)?.kind === "label";
      const close = Math.abs(ranked[0].link.value) >= 0.3 && ranked[0].link.p < 0.05;
      const pair = close && !(text(ranked[0].a) && text(ranked[0].b)) ? undefined : ranked.find((q) => text(q.a) && text(q.b) && q.link.p < 0.05 && Math.abs(q.link.value) >= 0.15);
      const top = pair ?? ranked[0];
      const real = Boolean(pair) || close;
      let cross: NonNullable<Story["links"]>["cross"] = null;
      if (pair) {
        // The one with fewer values goes across
        const [of, by] = labelsOf(rows, pair.a, 8).levels.length < labelsOf(rows, pair.b, 8).levels.length ? [pair.a, pair.b] : [pair.b, pair.a];
        const [across, down] = [labelsOf(rows, of, 6), labelsOf(rows, by, 8)];
        cross = {
          title: `${of} for each ${by}`, names: across.levels.map((l) => cut(l, 18)),
          rows: down.levels.map((name, k) => {
            const mine = across.levels.map((_, c) => down.codes.reduce((n, d, i) => n + (d === k && across.codes[i] === c ? 1 : 0), 0));
            const full = mine.reduce((t, n) => t + n, 0);
            return { name: cut(name, 30), n: count(down.counts[k], "row"), cells: mine.map((n) => ({ text: full ? pct(n / full) : "–", share: full ? n / full : 0 })) };
          }),
        };
      }
      links = {
        title: real ? `${top.a} and ${top.b} go together` : "How the columns are linked", key: { big: fixed2(Math.abs(top.link.value)), small: real ? "strength of the link, from 0 to 1" : `strongest link: ${top.a} and ${top.b}` }, plot: null, twist: null, note: "", cross,
        text: real ? `Of ${count(ranked.length, "pair")} of columns, ${ranked[0] === top ? "this one is linked most closely" : "this is the closest between two categories"}. ${faint ? "No two numbers move together. " : ""}A link is not a cause: something else may drive both.` : `The closest of ${count(ranked.length, "link")} is between ${top.a} and ${top.b}. A link is not a cause: something else may drive both.`,
        names: found.names.map((n) => squeeze(n)), cells: found.cells.map((row) => row.map((q) => (q ? Math.round(q.value * 1000) / 1000 : 0))),
        top: ranked.slice(0, 8).filter((q, i) => i < 3 || Math.abs(q.link.value) >= 0.1).map((q) => ({ a: q.a, b: q.b, value: q.link.value })), tested: ranked.length,
      };
      // A link with the main number has a chapter of its own
      if (real && top.a !== main && top.b !== main) findings.push({ title: links.title, text: `The link has a strength of ${fixed2(Math.abs(top.link.value))}, where 0 is none and 1 is complete.`, chapter: "links" });
    }
    /* A link can turn around inside the groups of a category (Simpson's paradox) */
    const turned = pairs.filter((q) => Math.abs(q.link.value) >= 0.2 && q.link.p < 0.05).slice(0, 12).flatMap((q) => labels.map((by) => {
      const [vx, vy, l] = [numbersOf(some, q.a), numbersOf(some, q.b), labelsOf(some, by, 12)];
      const parts = l.levels.map((_, k) => Array.from(vx.keys()).filter((i) => l.codes[i] === k && Number.isFinite(vx[i]) && Number.isFinite(vy[i]))).filter((g) => g.length >= 15);
      if (parts.length < 2) return null;
      const each = parts.map((g) => pearson(g.map((i) => vx[i]), g.map((i) => vy[i])));
      // All groups together, each around its own average
      const around = (v: Float64Array) => parts.flatMap((g) => { const m = meanOf(g.map((i) => v[i])); return g.map((i) => v[i] - m); });
      const inner = pearson(around(vx), around(vy));
      const n = parts.reduce((t, g) => t + g.length, 0);
      const against = (v: number) => Math.sign(v) === -Math.sign(q.link.value);
      return against(inner) && Math.abs(inner) >= 0.15 && correlationP(inner, n - parts.length + 1) < 0.01 && each.every((v) => against(v) || Math.abs(v) < 0.05) ? { ...q, by, inner } : null;
    })).find((q) => q !== null);
    if (links && turned) {
      const { a, b: c, by, inner, link } = turned;
      const [vx, vy, l] = [numbersOf(rows, a), numbersOf(rows, c), labelsOf(rows, by, 12)];
      const whole = Array.from(vx.keys()).filter((i) => l.codes[i] >= 0 && Number.isFinite(vx[i]) && Number.isFinite(vy[i]));
      const [rx, ry] = [rangeOf(whole.map((i) => vx[i])), rangeOf(whole.map((i) => vy[i]))];
      const [sx, sy] = [scale(...rx), scale(...ry)];
      const line = (at: number[], tone: Tone, width: number, dashed = false): Layer[] => {
        const fit = lineFit(at.map((i) => vx[i]), at.map((i) => vy[i]), 2);
        const ends = fit && trimLine(fit.x[0], fit.y[0], fit.x[1], fit.y[1], rx, ry);
        return ends ? [{ kind: "line", at: ends.map(([p, q]) => [sx(p), sy(q)] as [number, number]), tone, width, dashed }] : [];
      };
      const sizes = l.levels.map((name, k) => ({ name, k, n: l.counts[k] })).sort((p, q) => q.n - p.n).slice(0, 5);
      const few = new Set(sampleIndex(whole.length, 600).map((i) => whole[i]));
      links.twist = {
        title: "One link turns around inside the groups",
        text: `Over all rows, ${c} ${does(c, link.value > 0 ? "rise" : "fall")} as ${a} ${does(a, "rise")} (${b(fixed2(link.value))}, the dashed line). Inside each ${by} it is the other way round (${b(fixed2(inner))}). The overall link only comes from differences between the groups, so compare like with like. This is known as Simpson’s paradox.`,
        groups: sizes.map((g, i) => ({ name: cut(g.name, 24), tone: TONES[i] })),
        plot: {
          x: axis(...rx), y: axis(...ry, 4), xTitle: a, yTitle: c, alt: `${c} against ${a}, coloured by ${by}. The line of each group runs against the line of all rows.`,
          layers: [
            ...sizes.map((g, i): Layer => ({ kind: "dots", at: whole.filter((q) => l.codes[q] === g.k && few.has(q) && vx[q] >= rx[0] && vx[q] <= rx[1] && vy[q] >= ry[0] && vy[q] <= ry[1]).map((q) => [sx(vx[q]), sy(vy[q])]), tone: TONES[i], size: 1.8, fade: 0.45 })),
            ...line(whole, "ink", 1.2, true), ...sizes.flatMap((g, i) => line(whole.filter((q) => l.codes[q] === g.k), TONES[i], 2)),
          ],
        },
      };
      findings.push({ title: `${a} and ${c}: the link turns around inside each ${by}`, text: `It is ${fixed2(link.value)} over all rows, but ${fixed2(inner)} within the groups.`, chapter: "twist" });
    }
  }, () => { links = null; linkTable = []; });

  /* ---- Groups ---- */
  let groups = null as Story["groups"];
  await chapter("groups", async () => {
    if (!main || !found) return;
    const at = found.names.indexOf(main);
    const by = labels.filter((l) => l !== main && found.names.includes(l)).map((l) => ({ l, link: found.cells[at]?.[found.names.indexOf(l)] })).filter((q) => q.link && q.link.p < 0.05).sort((p, q) => q.link!.value - p.link!.value)[0]?.l;
    if (by) {
      const v = numbersOf(rows, main);
      const l = labelsOf(rows, by, 12);
      const all = l.levels.map((name, k) => ({ name, v: Array.from(v).filter((x, i) => l.codes[i] === k && Number.isFinite(x)) }));
      const least = Math.max(5, Math.min(20, rows.length * 0.01));
      const kept = all.filter((g) => g.v.length >= least).sort((p, q) => medianOf(q.v) - medianOf(p.v)).slice(0, 8);
      const small = all.filter((g) => g.v.length && g.v.length < least).length;
      if (kept.length > 1) {
        const test = kept.length === 2 ? mannWhitney(kept[0].v, kept[1].v) : kruskal(kept.map((g) => g.v));
        const usual = rangeOf(kept.flatMap((g) => g.v));
        // Wide enough for the middle half of every group
        const halves = kept.map((g) => { const q = sorted(g.v); return [quantile(q, 0.25), quantile(q, 0.75)]; });
        const pad = (usual[1] - usual[0]) * 0.03;
        const range: [number, number] = [Math.min(usual[0], ...halves.map((h) => h[0] - pad)), Math.max(usual[1], ...halves.map((h) => h[1] + pad))];
        const beyond = kept.reduce((t, g) => t + g.v.filter((x) => x < range[0] || x > range[1]).length, 0);
        const s = scale(...range);
        const [first, last] = [kept[0], kept[kept.length - 1]];
        const [hi, lo] = [medianOf(first.v), medianOf(last.v)];
        const more = lo > 0 && hi > lo ? `, ${hi / lo >= 2 ? `${num(hi / lo, 2)} times` : `${pct(hi / lo - 1)} above`} ${last.name} (${num(lo)})` : `, against ${num(lo)} in ${last.name}`;
        if (test.p < 0.05 && hi > lo) {
          const title = `${main} ${does(main, "are")} highest where ${by} is ${first.name}`;
          const whole = own.filter((n) => n !== main).map((n) => { const all = numbersOf(rows, n); const q = sorted(finite(all)); return { n, all, mid: quantile(q, 0.5), width: quantile(q, 0.75) - quantile(q, 0.25) || sdOf(q) || 1 }; });
          const shown = kept.slice(0, 6);
          const table = whole.map((w) => ({ name: w.n, all: num(w.mid), cells: shown.map((g) => { const at = l.levels.indexOf(g.name); const m = medianOf(Array.from(w.all).filter((x, i) => l.codes[i] === at && Number.isFinite(x))); return { text: num(m), lean: Number.isFinite(m) ? Math.max(Math.min((m - w.mid) / w.width, 1), -1) : 0 }; }) })).filter((t) => t.cells.some((c) => Math.abs(c.lean) >= 0.2));
          const apart = table.filter((t) => Math.abs(t.cells[0].lean) >= 0.35).sort((p, q) => Math.abs(q.cells[0].lean) - Math.abs(p.cells[0].lean)).slice(0, 4);
          const [up, down] = [apart.filter((t) => t.cells[0].lean > 0).map((t) => t.name), apart.filter((t) => t.cells[0].lean < 0).map((t) => t.name)];
          const also = apart.length ? ` ${first.name} also comes with ${[up.length ? `high ${list(up)}` : "", down.length ? `low ${list(down)}` : ""].filter(Boolean).join(", and ")}.` : whole.length && !table.length ? " In the other numbers, the groups are about the same." : "";
          groups = {
            title, value: main, by,
            text: `The median there is ${b(num(hi))}${more}. ${test.effect?.size === "large" ? "The groups differ a lot" : test.effect?.size === "medium" ? "The groups differ clearly, but they overlap" : "The groups overlap so much that the group alone says little about a single row"}.${also}`,
            key: { big: num(hi), small: `median ${main} in ${first.name}` },
            others: table.length ? { names: shown.map((g) => cut(g.name, 18)), rows: table.sort((p, q) => Math.max(...q.cells.map((c) => Math.abs(c.lean))) - Math.max(...p.cells.map((c) => Math.abs(c.lean)))).slice(0, 8) } : null,
            rows: kept.map((g) => {
              const q = sorted(g.v);
              const d = density(g.v.length > 3000 ? sampleIndex(g.v.length, 3000).map((i) => g.v[i]) : g.v, 80, 1, range);
              return { name: cut(g.name, 34), n: count(g.v.length, "row"), low: inside(s(quantile(q, 0.25))), mid: inside(s(quantile(q, 0.5))), high: inside(s(quantile(q, 0.75))), // A curve through a handful of rows would show a shape that is not there
                y: g.v.length < 10 ? [] : high(d.y), dots: g.v.length <= 30 ? g.v.filter((x) => x >= range[0] && x <= range[1]).map((x) => s(x)) : [], label: num(quantile(q, 0.5)) };
            }),
            x: axis(...range),
            note: `The ${kept.some((g) => g.v.length <= 30) ? "black dot" : "dot"} is the median, and the bar holds the middle half of the rows.${kept.some((g) => g.v.length <= 30) ? " In small groups, every row is a dot of its own." : ""} ${test.name}, ${pSay(test.p)}.${small ? ` ${upper(count(small, "value"))} of ${by} with too few rows ${small === 1 ? "is" : "are"} left out.` : ""}${beyond ? ` ${upper(count(beyond, "row"))} ${beyond === 1 ? "lies" : "lie"} outside the picture.` : ""}`,
            alt: `Spread of ${main} for each ${by}. Medians: ${kept.map((g) => `${g.name} ${num(medianOf(g.v))}`).join(", ")}.`,
          };
          findings.push({ title, text: `The median is ${num(hi)}${more}.`, chapter: "groups" });
          clauses.push(`${does(main, "are")} highest where ${by} is ${first.name}`);
          methods.push({ name: "Groups", text: `${test.name} on ranks, so that a few extreme values can’t decide the result. The category shown is the one most closely linked to ${main}.` });
          questions.push(`What is different about ${first.name}? Look at the other columns for ${by} = ${first.name} only.`);
          terms.set("Median", "The value in the middle: half of the rows lie below it and half above. Extreme values hardly move it.");
        }
      }
    }
  }, () => { groups = null; });

  /* ---- Three numbers at once ---- */
  let space = null as Story["space"];
  const ranks = profile.correlations;
  const rank = (a: string, c: string) => ranks.spearmanMatrix[ranks.columns.indexOf(a)]?.[ranks.columns.indexOf(c)] || 0;
  const others = own.filter((n) => n !== main && ranks.columns.includes(n));
  await chapter("three numbers", async () => {
    if (others.length < 2 || !ranks.columns.includes(main) || rows.length < 60) return;
    const x = [...others].sort((p, q) => Math.abs(rank(q, main)) - Math.abs(rank(p, main)))[0];
    // What a second number says that the first does not. Two that agree would only draw a line.
    const adds = (n: string) => (rank(n, main) - rank(x, main) * rank(x, n)) / Math.sqrt((1 - rank(x, main) ** 2) * (1 - rank(x, n) ** 2) || Infinity);
    const y = others.filter((n) => n !== x && Math.abs(rank(x, n)) < 0.8).sort((p, q) => Math.abs(adds(q)) - Math.abs(adds(p)))[0];
    const [vx, vy, vz] = [x, y ?? x, main].map((n) => numbersOf(rows, n));
    const at = Array.from(vz.keys()).filter((i) => Number.isFinite(vx[i]) && Number.isFinite(vy[i]) && Number.isFinite(vz[i]));
    const thirds = (v: Float64Array) => { const q = sorted(at.map((i) => v[i])); return [quantile(q, 1 / 3), quantile(q, 2 / 3)]; };
    const [tx, ty] = [thirds(vx), thirds(vy)];
    const third = (v: number, [a, c]: number[]) => (v < a ? 0 : v <= c ? 1 : 2);
    const spans = ([a, c]: number[]) => [`under ${num(a)}`, `${num(a)} to ${num(c)}`, `over ${num(c)}`];
    const boxes = [0, 1, 2].map((j) => [0, 1, 2].map((i) => at.filter((k) => third(vx[k], tx) === i && third(vy[k], ty) === j).map((k) => vz[k])));
    const known = boxes.flatMap((r, j) => r.flatMap((v, i) => (v.length >= 5 ? [{ i, j, mid: medianOf(v) }] : []))).sort((p, q) => p.mid - q.mid);
    const [low, top] = [known[0], known[known.length - 1]];
    // Only what chance would hardly bring about is worth a page
    const sure = (r: number, of: number) => Math.abs(Math.atanh(Math.max(Math.min(r, 0.9999), -0.9999))) * Math.sqrt(Math.max(at.length - 2 - of, 1));
    const linked = Math.abs(rank(x, main)) >= 0.2 && sure(rank(x, main), 1) > 3.3;
    if (y && linked && known.length >= 6 && tx[0] < tx[1] && ty[0] < ty[1] && top.mid > low.mid) {
      const LEVEL = ["low", "in the middle", "high"];
      const where = (q: { i: number; j: number }) => (q.i === q.j ? `both ${x} and ${y} are ${LEVEL[q.i]}` : `${x} ${does(x, "are")} ${LEVEL[q.i]} and ${y} ${does(y, "are")} ${LEVEL[q.j]}`);
      // How far the main number moves from the lowest to the highest third of one, at the same level of the other
      const moves = (of: (k: number) => number[][]) => { const d = [0, 1, 2].flatMap((k) => { const [p, , q] = of(k); return p.length >= 5 && q.length >= 5 ? [medianOf(q) - medianOf(p)] : []; }); return d.length ? Math.abs(meanOf(d)) : 0; };
      const [byX, byY] = [moves((k) => boxes[k]), moves((k) => boxes.map((r) => r[k]))];
      const rises: [boolean, boolean] = [rank(x, main) > 0, adds(y) > 0];
      const alone = sure(adds(y), 2) < 2.6 || byY < byX * 0.2;
      const ends = [0, 2].map((i) => medianOf(at.filter((k) => third(vx[k], tx) === i).map((k) => vz[k])));
      // From one corner of the table to the opposite one, where those are about its lowest and its highest place
      const corner = (up: boolean) => known.find((q) => q.i === (up === rises[0] ? 2 : 0) && q.j === (up === rises[1] ? 2 : 0));
      const [from, to] = [corner(false), corner(true)];
      const near = (top.mid - low.mid) * 0.15;
      space = {
        x, y, main, rises, file: "", title: alone ? `${x} ${does(x, "say")} more about ${main} than ${y} ${isMany(y) ? "do" : "does"}` : `${x} and ${y} say more together`,
        text: alone
          ? `From low to high ${x}, the median of ${main} goes from ${b(num(ends[0]))} to ${b(num(ends[1]))}. At the same ${x}, ${y} ${does(y, "make")} little difference.`
          : `${from && to && from.mid - low.mid <= near && top.mid - to.mid <= near
            ? `The median of ${main} climbs from ${b(num(from.mid))} where ${where(from)} to ${b(num(to.mid))} ${from.i === from.j ? `where both are ${LEVEL[to.i]}` : "where it is the other way round"}.`
            : `${main} ${does(main, "are")} highest where ${where(top)}, with a median of ${b(num(top.mid))}, and lowest where ${where(low)}, with ${b(num(low.mid))}.`}${byY > 0 ? ` At the same ${x}, ${y} still ${does(y, "make")} a difference of about ${b(num(byY, 2))}.` : ""}`,
        across: spans(tx),
        rows: [2, 1, 0].map((j) => ({ name: `${y} ${spans(ty)[j]}`, cells: boxes[j].map((v) => ({ text: v.length >= 5 ? num(medianOf(v)) : "–", n: count(v.length, "row"), share: v.length >= 5 ? (medianOf(v) - low.mid) / (top.mid - low.mid) : 0 })) })),
        note: "", tableNote: `The median of ${main}, with ${x} and ${y} each split into three parts of about equal size.`,
      };
    }
  }, () => { space = null; });

  /* ---- Time ---- */
  let time = null as Story["time"];
  const when = profile.datetimeColumns[0];
  await chapter("time", async () => {
    if (!when || !main) return;
    onStage("Following it through time");
    const times = timesOf(rows, when);
    const step = usualStep(times);
    const per = finite(times).length / Math.max(seriesOf(times, times, step, "count").values.filter(Boolean).length, 1);
    const how = per > 1.05 && addsUp(main) ? "sum" : "mean";
    // The last day or month is often cut short. Its sum would look like a sudden fall.
    const filled = seriesOf(times, times, step, "count");
    const rowsPer = medianOf(filled.values);
    const short1 = how === "sum" && rowsPer >= 5 && filled.values.length > 12 && filled.values[filled.values.length - 1] < rowsPer * 0.6 ? filled.times[filled.times.length - 1] : null;
    const r = await attempt(run("time", [short1 === null ? times : times.map((t) => (t >= short1 ? NaN : t)), numbersOf(rows, main), step, how, null, AHEAD[step]]));
    if (r && r.series.values.length >= 12) {
      const { series, forecast } = r;
      const unit = UNIT[step];
      const title0 = `${per <= 1.05 ? "" : how === "sum" ? "Total " : "Average "}${main} per ${unit}`;
      const n = series.values.length;
      const last = [...series.times, ...(forecast?.times ?? [])];
      const [t0, t1] = [last[0], last[last.length - 1]];
      const every = [...series.values, ...(forecast?.low ?? []), ...(forecast?.high ?? [])];
      const [lo, hi] = rangeOf(every);
      const [sx, sy0] = [scale(t0, t1), scale(lo, hi)];
      const sy = (v: number) => inside(sy0(v));
      const cut = series.values.filter((v) => v > hi || v < lo).length;
      const thin = Math.max(Math.floor(n / 900), 1);
      const pairs = (t: number[], v: number[], every1 = 1): [number, number][] => t.flatMap((x, i) => (Number.isFinite(v[i]) && i % every1 === 0 ? [[sx(x), sy(v[i])] as [number, number]] : []));
      const size = (r.trend.slope * (n - 1));
      const level = medianOf(r.parts.trend) || 1;
      const moves = r.trend.p < 0.05 && Math.abs(size / level) > 0.03;
      const names = r.cycle.map((c) => { const d = new Date(series.times[c.at]); return step === "day" && r.season === 7 ? WEEKDAYS[d.getUTCDay()] : step === "month" && r.season === 12 ? MONTHS[d.getUTCMonth()] : step === "quarter" && r.season === 4 ? `Q${Math.floor(d.getUTCMonth() / 3) + 1}` : step === "hour" && r.season === 24 ? `${d.getUTCHours()}:00` : `${upper(unit)} ${c.at + 1}`; });
      const order = r.cycle.map((_, i) => i);
      const fixed = step === "day" && r.season === 7 ? [...WEEKDAYS.slice(1), WEEKDAYS[0]] : step === "month" && r.season === 12 ? MONTHS : null;
      if (fixed) order.sort((p, q) => fixed.indexOf(names[p]) - fixed.indexOf(names[q]));
      const top = r.cycle.reduce((best, c, i) => (c.mid > r.cycle[best].mid ? i : best), 0);
      const low = r.cycle.reduce((best, c, i) => (c.mid < r.cycle[best].mid ? i : best), 0);
      const named = Boolean(fixed) || (step === "quarter" && r.season === 4) || (step === "hour" && r.season === 24);
      const plural = (s: string) => (fixed === MONTHS || step === "quarter" || step === "hour" ? s : `${s}s`);
      const title = r.season > 1 ? (named ? `${main} ${does(main, "peak")} ${step === "hour" ? "at" : step === "day" ? "on" : "in"} ${plural(names[top])}` : `${main} ${does(main, "repeat")} every ${r.season} ${unit}s`) : moves ? `${main} ${isMany(main) ? "have" : "has"} been ${size > 0 ? "rising" : "falling"}` : `${main} ${does(main, "hold")} steady over time`;
      const swing = r.season > 1 ? r.cycle[top].mid - r.cycle[low].mid : 0;
      const cycleRange = r.cycle.length ? rangeOf(r.cycle.flatMap((c) => [c.low, c.high]), false) : [0, 1] as [number, number];
      const [cx, cy] = [(i: number) => (i + 0.5) / order.length, scale(...cycleRange)];
      const trial = forecast?.trial;
      const better = trial ? trial.mae < trial.naive * 0.95 : false;
            time = {
        title,
        text: `${title0}, from ${day(series.times[0], step)} to ${day(series.times[n - 1], step)}. ${r.season > 1 ? `The same pattern returns every ${b(`${r.season} ${unit}s`)}${named ? `, and ${names[top]} is typically ${b(num(swing))} above ${names[low]}` : ""}. ` : ""}${moves ? `The long-term line ${size > 0 ? "climbs" : "drops"} by about ${b(num(Math.abs(size)))} from start to end.` : "There is no lasting rise or fall."}`,
        key: r.season > 1 ? { big: `${r.season} ${unit}s`, small: "from one peak to the next" } : moves ? { big: `${size > 0 ? "+" : "−"}${num(Math.abs(size))}`, small: "from start to end" } : { big: "Steady", small: "no lasting rise or fall" },
        plot: {
          x: dateTicks(t0, t1),
          y: axis(lo, hi, 4), xTitle: "", yTitle: main, alt: `${title0} over time${forecast ? ", with a forecast" : ""}.`,
          layers: [
            ...(forecast ? [{ kind: "area", top: pairs(forecast.times, forecast.high), low: pairs(forecast.times, forecast.low), tone: "ink", fade: 0.1 } as Layer] : []),
            { kind: "line", at: pairs(series.times, series.values, thin), tone: "amber", width: n > 24 ? 0.7 : 1.6, fade: n > 24 ? 0.5 : 1 },
            ...(n > 24 ? [{ kind: "line", at: pairs(series.times, r.parts.trend, thin), tone: "amber", width: 2 } as Layer] : []),
            ...(forecast ? [{ kind: "line", at: pairs(forecast.times, forecast.values), tone: "ink", width: 1.3 } as Layer] : []),
            { kind: "dots", at: r.odd.slice(0, 40).map((i) => [sx(series.times[i]), sy(series.values[i])]), tone: "rose", size: 2.6, fade: 1 },
            ...(forecast ? [{ kind: "note", at: [1, 1], text: "Forecast", tone: "ink", side: "right" } as Layer] : []),
          ],
        },
        cycleTitle: r.season > 1 ? `One round of ${r.season} ${unit}s, with the trend taken out` : "",
        cycle: r.season > 1 && r.season <= 24 ? {
          x: order.map((i, k) => ({ at: cx(k), label: named ? names[i].slice(0, 3) : String(k + 1) })).filter((_, k) => order.length <= 12 || k % 3 === 0), y: axis(...cycleRange, 4), xTitle: "", yTitle: "Above or below the trend", alt: `The repeating pattern: highest at ${names[top]}, lowest at ${names[low]}.`,
          layers: [
            { kind: "area", top: order.map((i, k) => [cx(k), cy(r.cycle[i].high)]), low: order.map((i, k) => [cx(k), cy(r.cycle[i].low)]), tone: "amber", fade: 0.14 },
            { kind: "line", at: order.map((i, k) => [cx(k), cy(r.cycle[i].mid)]), tone: "amber", width: 1.7 },
            { kind: "dots", at: order.map((i, k) => [cx(k), cy(r.cycle[i].mid)]), tone: "amber", size: 2.3, fade: 1 },
          ],
        } : null,
        facts: [
          { big: moves ? (size > 0 ? "Rising" : "Falling") : "Steady", small: `the long-term direction, ${pSay(r.trend.p)}` },
          ...(r.season > 1 ? [{ big: `${r.season} ${unit}s`, small: `the rhythm, which explains ${pct(r.parts.seasonStrength)} of what the trend leaves` }] : [{ big: "No rhythm", small: "no repeating pattern was found" }]),
          { big: String(r.odd.length), small: `unusual ${r.odd.length === 1 ? unit : `${unit}s`}${r.odd.length ? `, the first on ${day(series.times[r.odd[0]], step)}` : ""}` },
        ],
        outlook: forecast ? `${n > 24 ? "The thick line is the long-term course. " : ""}The black line is a forecast for the next ${count(forecast.values.length, unit)}: ${b(num(meanOf(forecast.values)))} per ${unit} on average, with a band that should hold 95% of them.${trial ? ` Tested on the last ${count(trial.truth.length, unit)} as if they were unknown, it was off by ${Number.isFinite(trial.mape) ? b(pct(trial.mape)) : num(trial.mae)} on average, ${better ? "better than simply repeating the last round" : "no better than simply repeating the last round, so treat it as a rough guide"}.` : ""}${cut ? ` ${upper(count(cut, "point lies", "points lie"))} outside the picture and ${cut === 1 ? "is" : "are"} drawn at its edge.` : ""}${short1 === null ? "" : ` The last ${unit}, ${day(short1, step)}, has too few rows to be complete and is left out.`}` : "",
      };
      if (r.season > 1 || moves) findings.push({ title, text: r.season > 1 ? `The pattern repeats every ${r.season} ${unit}s${moves ? `, on top of a long-term ${size > 0 ? "rise" : "fall"}` : ""}.` : `The change is about ${num(Math.abs(size))} over the whole period.`, chapter: "time" });
      methods.push({ name: "Time", text: `One value for each ${unit}, the ${how === "sum" ? "sum" : "mean"} of its rows. The trend is tested by Mann and Kendall’s test with Sen’s slope, the rhythm is found from the autocorrelation, and the forecast comes from Holt–Winters smoothing, with a trend only where the series has one.${r.odd.length ? " The long-term course is drawn without unusual points." : ""}${r.odd.length && forecast ? " The forecast is fitted without unusual points, but tested on the real values." : ""}` });
      if (r.season > 1) clauses.push(named ? `${does(main, "peak")} ${step === "day" ? "on" : step === "hour" ? "at" : "in"} ${plural(names[top])}` : `${does(main, "repeat")} every ${r.season} ${unit}s`);
      if (r.odd.length) questions.push(`What happened on ${list(r.odd.slice(0, 3).map((i) => day(series.times[i], step)))}? ${r.odd.length === 1 ? "That value is" : "Those values are"} far from the usual course.`);
      terms.set("Forecast band", "The range that should hold the true value 95 times out of 100, if the past is a fair guide.");
    }
  }, () => { time = null; });

  /* ---- Model ---- */
  let model = null as Story["model"];
  const outcome = OUTCOMES.flatMap((w) => groupable(profile, 10).filter((g) => w.test(g) && !made.has(g)))[0];
  const target = outcome ?? main;
  await chapter("prediction", async () => {
    if (!target || rows.length < 40) return;
    onStage("Comparing four models");
    const kind: Field["kind"] = outcome ? "label" : "number";
    const inputs = fieldsOf(profile, rows).filter((f) => f.name !== target && !made.has(f.name));
    const goal = fieldOf(profile, rows, target, kind);
    const all = [...inputs, goal];
    const compared = inputs.length ? await attempt(run("compare", [all, target])) : null;
    const best = compared?.board.find((m) => m.id !== "baseline");
    if (compared && best) {
      const number = compared.kind === "number";
      onStage("Explaining the best one");
      const why = await attempt(run("explain", [all, target, best.id as ModelId]));
      const nameOf = (id: ModelId) => (number ? MODELS[id].name : MODELS[id].classes);
      const called = (id: ModelId) => (!number && id === "linear") || id === "boost" ? nameOf(id).toLowerCase() : `a ${nameOf(id).toLowerCase()}`;
      const drops = why?.importance.filter((i) => i.drop > 0) ?? [];
      const sum = drops.reduce((t, d) => t + d.drop, 0) || 1;
      const needs = drops.filter((d) => d.drop / sum >= 0.01).slice(0, 6);
      const idle = inputs.length - needs.length;
      const useful = number ? best.main >= 0.2 : best.main >= 0.65;
      // What such a model leans on would only be noise
      const none = number ? best.main < 0.05 : best.main < 0.55;
      const title = !useful ? `${target} can’t be predicted well from this table` : drops.length ? `${drops[0].from} ${does(drops[0].from, "say")} the most about ${target}` : `${target} can be predicted`;
      // A few far-off targets can decide the whole score, so the reader gets to see it without them
      let caution = "";
      let calmer = "";
      if (number) {
        const v = numbersOf(rows, target);
        const s = sorted(finite(v));
        const [q1, q3] = [quantile(s, 0.25), quantile(s, 0.75)];
        const reach = (q3 - q1) * 4;
        const near = Array.from(v.keys()).filter((i) => Number.isFinite(v[i]) && v[i] >= q1 - reach && v[i] <= q3 + reach);
        const far = s.length - near.length;
        if (far && far < s.length * 0.05) {
          const less = near.map((i) => rows[i]);
          const again = await attempt(run("compare", [[...fieldsOf(profile, less, inputs.map((f) => f.name)), fieldOf(profile, less, target, kind)], target]));
          const then = again?.board.find((m) => m.id !== "baseline");
          if (then && then.main - best.main > 0.02) calmer = `, and ${pct(then.main)} without ${word(far)} far-off ${far === 1 ? "row" : "rows"}`;
          if (then && Math.abs(then.main - best.main) >= 0.02) caution = `In ${count(far, "row")}, ${target} ${does(target, "are")} far from all others. ${far === 1 ? "It counts" : "They count"} in the scores above. Without ${far === 1 ? "it" : "them"}, the best score is ${b(fixed2(then.main))} instead of ${fixed2(best.main)}. Check whether ${far === 1 ? "it is" : "they are"} real before you choose.`;
        }
      }
      const leaks = number ? inputs.filter((f) => (linksOf([f, goal], "auto").cells[0][1]?.value ?? 0) ** 2 > 0.96).map((f) => f.name) : [];
      if (leaks.length) caution = `${list(leaks)} nearly ${leaks.length === 1 ? "equals" : "equal"} ${target}. If you would not know ${leaks.length === 1 ? "it" : "them"} beforehand, leave ${leaks.length === 1 ? "it" : "them"} out on the Models page. ${caution}`.trim();
      let plot: Plot | null = null;
      if (number) {
        const said = best.said.map((q) => q[0]);
        const range = rangeOf(compared.truth);
        const at = compared.truth.map((_, i) => i).filter((i) => compared.truth[i] >= range[0] && compared.truth[i] <= range[1] && said[i] >= range[0] && said[i] <= range[1]);
        const s = scale(...range);
        const drawn = sampleIndex(at.length, 500).map((i) => at[i]);
        plot = { x: axis(...range, 4), y: axis(...range, 4), xTitle: `Actual ${target}`, yTitle: "Predicted", alt: `Predicted against actual ${target}. On the dashed line the prediction is exactly right.`, layers: [{ kind: "line", at: [[0, 0], [1, 1]], tone: "ink", width: 0.8, dashed: true, fade: 0.5 }, { kind: "dots", at: drawn.map((i) => [s(compared.truth[i]), s(said[i])]), tone: "violet", size: 1.6, fade: 0.5 }] };
      }
      // How the prediction changes with the column it leans on most
      let effect: Plot | null = null;
      const lead1 = why?.effects.find((e) => e.from === needs[0]?.from);
      const answer = why && why.about !== null ? why.names[why.about] : "";
      if (lead1 && lead1.at.length > 1) {
        const numeric = lead1.at.every((v) => typeof v === "number");
        const at = lead1.at as number[];
        const ry = rangeOf(lead1.mean, false);
        const sy = scale(...ry);
        const sx = numeric ? scale(at[0], at[at.length - 1]) : (i: number) => (i + 0.5) / lead1.at.length;
        const points = lead1.mean.map((m, i): [number, number] => [sx(numeric ? at[i] : i), sy(m)]);
        effect = {
          x: numeric ? axis(at[0], at[at.length - 1], 4) : lead1.at.slice(0, 8).map((v, i) => ({ at: sx(i), label: String(v) })),
          y: number ? axis(...ry, 4) : ticks(...ry, 4).map((v) => ({ at: sy(v), label: `${Math.round(v * 100)}%` })),
          xTitle: lead1.from, yTitle: number ? `Predicted ${target}` : `Chance of ${answer}`, alt: `How the prediction changes with ${lead1.from}.`,
          layers: [...(numeric ? [{ kind: "line", at: points, tone: "violet", width: 1.8 } as Layer] : []), { kind: "dots", at: numeric ? [] : points, tone: "violet", size: 3.4, fade: 1 }],
        };
      }
      methods.push({ name: "Prediction", text: `${number ? "A linear model" : "Logistic regression"}, a decision tree, a random forest and gradient boosting, scored by ${compared.folds}-\u2060fold cross-validation on ${count(compared.rows.length, "row")}${compared.rows.length < compared.all ? ` drawn from ${compared.all.toLocaleString("en")}` : ""}. What a model leans on is measured by shuffling one column at a time in rows held back from training.` });
      model = {
        title, key: none ? { big: "None", small: "of the models beats a guess" } : { big: fixed2(best.main), small: number ? "R² of the best model, out of 1" : "AUC of the best model, out of 1" }, measure: number ? "R², where 1 is perfect and 0 is no better than the average" : "AUC, where 1 is perfect and 0.5 is a coin toss",
        text: none ? `Four models tried to predict ${target} for rows they had not seen. None did better than always naming the ${number ? "average" : "most common answer"}, so the other columns say next to nothing about it.`
          : number ? `Four models tried to predict ${target} for rows they had not seen. The best, ${called(best.id)}, explains ${b(pct(Math.max(best.main, 0)))} of its variation and is off by ${b(num(best.metrics.MAE))} on average.`
          : `Four models tried to predict ${target} for rows they had not seen. The best, ${called(best.id)}, is right for ${b(pct(best.metrics.Accuracy))} of them. Always naming the most common answer would be right for ${pct(compared.board.find((m) => m.id === "baseline")?.metrics.Accuracy ?? NaN)}.`,
        board: compared.board.map((m) => ({ name: nameOf(m.id), score: Math.min(Math.max(m.main, 0), 1), label: fixed2(m.main), best: m.id === best.id })),
        needs: (none ? [] : needs).map((d) => ({ name: d.from, share: d.drop / sum, label: pct(d.drop / sum) })),
        needsNote: `Each column’s share of the accuracy that is lost when it is shuffled.${idle > 0 && needs.length ? ` The other ${idle === 1 ? "column adds" : `${word(idle)} columns add`} next to nothing.` : ""}`,
        plot: none ? null : plot, caution, effect: none ? null : effect, effectTitle: lead1 ? `What the model learned about ${lead1.from}` : "", effectNote: lead1 ? `All other columns stay as they are. This is what the model expects, not proof of what would happen if you changed ${lead1.from}.` : "",
      };
      if (useful) findings.push({ title, text: number ? `A model explains ${pct(best.main)} of the variation in rows it had not seen${calmer}.` : `A model names the right ${target} for ${pct(best.metrics.Accuracy)} of rows it had not seen.`, chapter: "model" });
      terms.set(number ? "R²" : "AUC", number ? "The share of the differences in a number that a model explains. It is measured on rows the model had not seen." : "How often a model gives the higher chance to the right one of two rows from different classes.");
    }
  }, () => { model = null; });

  /* ---- Families of rows ---- */
  let families = null as Story["families"];
  let odd: Story["odd"] = [];
  const shapeFields = own.filter((n) => n !== outcome).slice(0, 20).map((n) => fieldOf(profile, rows, n, "number"));
  await chapter("similar rows", async () => {
    if (shapeFields.length < 3 || rows.length < 40) return;
    onStage("Grouping similar rows");
    const [tries, shape] = await Promise.all([attempt(run("counts", [shapeFields, rows.length])), attempt(run("shape", [shapeFields, rows.length]))]);
    const best = tries?.reduce((m, t) => (t.silhouette > m.silhouette ? t : m));
    const split = best && best.silhouette >= 0.2 ? await attempt(run("clusters", [shapeFields, rows.length, "kmeans", best.k, null])) : null;
    if (best && split) {
      const scores = split.scores;
      const [rx, ry] = [rangeOf(scores.map((s) => s[0]), 2.5), rangeOf(scores.map((s) => s[1]), 2.5)];
      const [sx, sy] = [scale(...rx), scale(...ry)];
      const at = sampleIndex(scores.length, 800).filter((i) => scores[i][0] >= rx[0] && scores[i][0] <= rx[1] && scores[i][1] >= ry[0] && scores[i][1] <= ry[1]);
      const total = split.profile.reduce((s, g) => s + g.size, 0);
      families = {
        title: `The rows fall into ${word(split.groups)} groups`, key: { big: String(split.groups), small: "groups of similar rows" },
        text: `The groups were found from the numbers alone, by putting similar rows together. ${best.silhouette >= 0.5 ? "They are clearly apart" : best.silhouette >= 0.3 ? "They are distinct, but touch at the edges" : "They overlap, so see them as tendencies, not as types"}. On this map, similar rows lie close together.`,
        plot: {
          x: [], y: [], xTitle: "Main direction of difference", yTitle: "Second direction", alt: `Map of the rows in ${split.groups} groups.`,
          layers: split.profile.slice(0, 5).map((_, g) => ({ kind: "dots", at: at.filter((i) => split.group[i] === g).map((i) => [sx(scores[i][0]), sy(scores[i][1])] as [number, number]), tone: TONES[g], size: 1.7, fade: 0.55 })),
        },
        groups: split.profile.slice(0, 5).map((g, i) => {
          const traits = g.means.map((m, j) => ({ name: split.names[j], m })).filter((t) => Math.abs(t.m) >= 0.35).sort((p, q) => Math.abs(q.m) - Math.abs(p.m)).slice(0, 4);
          const [up, down] = [traits.filter((t) => t.m > 0).map((t) => t.name), traits.filter((t) => t.m < 0).map((t) => t.name)];
          const known = [...new Set([...(outcome ? [outcome] : []), ...labels])].flatMap((name) => {
            const l = labelsOf(rows, name, 12);
            const mine = split.index.filter((_, q) => split.group[q] === i);
            return l.levels.map((level, k) => ({ name, level, share: mine.filter((q) => l.codes[q] === k).length / mine.length, base: l.counts[k] / rows.length }));
          }).filter((q) => q.share >= 0.75 && q.share >= q.base * 1.5).sort((p, q) => q.share / q.base - p.share / p.base)[0];
          return { name: `Group ${i + 1}`, size: `${count(g.size, "row")}, ${pct(g.size / total)}`, tone: TONES[i], text: (traits.length ? upper([up.length ? `high ${list(up)}` : "", down.length ? `low ${list(down)}` : ""].filter(Boolean).join("; ")) + "." : "Close to the average in everything.") + (known ? ` ${known.share > 0.995 ? "All" : pct(known.share)} have ${known.name} = ${cut(known.level, 30)}.` : "") };
        }),
      };
      methods.push({ name: "Similar rows", text: `K-means on the number columns, each brought to the same scale, with empty cells set to the median. Of 2 to ${Math.max(...tries!.map((t) => t.k))} groups, ${split.groups} separate best (silhouette ${fixed2(best.silhouette)}). The map shows the first two principal components.` });
      terms.set("Group", "Rows placed together because their numbers are alike (K-means). The method always finds groups, so check that they mean something to you.");
    }
    if (shape) {
      const order = shape.odd.map((s, i) => ({ s, i })).sort((p, q) => q.s - p.s).slice(0, 5);
      odd = order.map(({ i }) => {
        const row = shape.index[i];
        const traits = shape.names.map((name, j) => ({ name, z: shape.rows[i][j] })).sort((p, q) => Math.abs(q.z) - Math.abs(p.z)).slice(0, 2);
        return { row: `Row ${(row + 1).toLocaleString("en")}`, text: traits.map((t) => `${t.name} ${num(numbersOf(rows, t.name)[row])} (${Math.abs(t.z).toFixed(1)} SD ${t.z > 0 ? "above" : "below"} average)`).join(", ") };
      });
      methods.push({ name: "Unusual rows", text: "An isolation forest of 150 trees. Rows that random cuts separate quickly from all others come first." });
      terms.set("SD, standard deviation", "The usual distance from the average. In many tables, a value more than three of them away is rare.");
    }
  }, () => { families = null; odd = []; });

  /* ---- What to do next ---- */
  const advice = suggestSteps(profile, rows).slice(0, 5).map((s) => ({ title: s.title, text: `${s.why}.` }));
  const start = advice[0] ?? null;
  const main4: Fact[] = [
    { big: rows.length.toLocaleString("en"), small: `rows with ${count(profile.columnCount, "column")} each` },
    { big: `${score}`, small: "out of 100 for data quality" },
    ...(links && links.top[0] && own.length > 1 ? [{ big: fixed2(Math.abs(links.top[0].value)), small: `strongest link: ${links.top[0].a} and ${links.top[0].b}` }] : []),
    ...(model && model.key.big !== "None" ? [{ big: model.key.big, small: `${model.measure.slice(0, 3).replace(",", "")} of the best model for ${target}` }] : [{ big: pct(rows.filter((r) => profile.columns.every((c) => r[c.name] !== null && r[c.name] !== "")).length / (rows.length || 1)), small: "of rows have no empty cell" }]),
  ];
  const usual = profile.columns.find((c) => c.name === main)?.numStats;
  if (main4.length < 4 && usual) main4.splice(2, 0, { big: num(usual.median), small: `typical ${main}: half of the rows lie below it` });
  const spoken = clauses.filter(Boolean).slice(0, 3);
  const lead = main && spoken.length ? `${main} ${list(spoken)}.` : findings[0] ? `${findings[0].title}.` : usual && rows.length >= 20 ? `${main} ${does(main, "are")} typically ${num(usual.median)}.` : `${upper(count(rows.length, "row"))} and ${count(profile.columnCount, "column")}, with no strong pattern yet.`;

  const withStats = profile.columns.filter((c) => c.type === "numerical" && c.numStats);
  const good = applied.filter((d) => !d.error).length;
  return {
    name: profile.name.replace(/\.(csv|tsv|txt|json|xlsx?)$/i, "").replace(/_+/g, " ").trim() || "Your data", date: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), source,
    size: `${count(rows.length, "row")}, ${count(profile.columnCount, "column")}`,
    ridges: shown, ridgeNote, lead, caveat: rows.length < 50 ? `With only ${count(rows.length, "row")}, take every finding as a hint, not as a fact.` : "", facts: main4, findings: findings.slice(0, 5), start, health, columns, moreColumns: Math.max(profile.columns.length - cards, 0),
    links, groups, space, time, model, families, odd, gallery: null,
    recipe: applied.map((d) => ({ text: d.text, rows: d.error ? `Skipped: ${d.error}` : count(d.rows, "row"), skipped: Boolean(d.error) })),
    recipeText: good ? `${upper(count(good, "step"))} took the table from ${count(before.rows, "row")} and ${count(before.headers.length, "column")} to ${count(rows.length, "row")} and ${count(profile.columnCount, "column")}. The original is untouched.` : "Nothing was changed. This report describes the table exactly as it was opened.",
    next: advice, questions: questions.slice(0, 5),
    tables: {
      schema: profile.columns.map((c) => [full[c.name] ?? c.name, c.isConstant ? "Constant" : c.isPotentialId ? "Identifier" : { numerical: "Number", categorical: "Category", boolean: "Yes or no", datetime: "Date" }[c.type as string] ?? c.type, c.rawTypeInfo, c.count.toLocaleString("en"), c.missingCount ? `${c.missingCount.toLocaleString("en")} (${c.missingPct}%)` : "0", c.uniqueCount.toLocaleString("en")]),
      numbers: withStats.map((c) => { const q = c.numStats!; return [c.name, num(q.mean), num(q.stdDev), num(q.min), num(q.q1), num(q.median), num(q.q3), num(q.max), fixed2(q.skewness), fixed2(q.kurtosis)]; }),
      fences: withStats.map((c) => { const q = c.numStats!; return [c.name, num(q.lowerFence), num(q.upperFence), q.iqrOutlierCount.toLocaleString("en"), q.zScoreOutlierCount.toLocaleString("en")]; }),
      labels: profile.columns.filter((c) => (c.type === "categorical" || c.type === "boolean") && c.catStats && !c.isPotentialId).map((c) => [c.name, c.uniqueCount.toLocaleString("en"), c.catStats!.frequencies.slice(0, 5).map((f) => `${cut(String(f.value), 36)} (${pct(f.pct / 100)})`).join(", ")]),
      links: linkTable,
    },
    methods,
    terms: [...terms].map(([name, text]) => ({ name, text })),
  };
}

const inside = (v: number) => Math.min(Math.max(v, 0), 1);

/** As shares of the highest */
function high(v: number[]): number[] {
  const top = Math.max(...v, 1e-300);
  return v.map((x) => Math.round((x / top) * 1000) / 1000);
}

/** The part of a straight line that lies inside the picture */
function trimLine(x0: number, y0: number, x1: number, y1: number, rx: [number, number], ry: [number, number]): [number, number][] | null {
  const slope = (y1 - y0) / (x1 - x0 || 1);
  const y = (x: number) => y0 + slope * (x - x0);
  let [a, c] = [Math.max(Math.min(x0, x1), rx[0]), Math.min(Math.max(x0, x1), rx[1])];
  if (Math.abs(slope) > 0) {
    const [p, q] = [(ry[0] - y0) / slope + x0, (ry[1] - y0) / slope + x0].sort((m, n) => m - n);
    [a, c] = [Math.max(a, p), Math.min(c, q)];
  }
  return c > a ? [[a, y(a)], [c, y(c)]] : null;
}
