/** Time series: reading dates, putting rows on a regular calendar, trend and season, autocorrelation and forecasts. */
import { meanOf, medianOf, normalUpper, quantile, sdOf, sorted } from "./eda-stats";

const DAY = 86_400_000;

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

const NUMBERS = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?=$|[\sT,])(.*)$/;
const YEAR_FIRST = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?(?!\d)(.*)$/;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NAME = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
/** 15 Aug 2024 and 15-Aug-24, Aug 15, 2024, and Aug 2024 or Aug-24 for a month */
const DAY_NAME = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?[-\\s/.]*${NAME}\\.?[-\\s/,.']*(\\d{4}|\\d{2})(?=$|[\\sT,])(.*)$`, "i");
const NAME_DAY = new RegExp(`^${NAME}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?=$|[\\sT,])(.*)$`, "i");
const NAME_YEAR = new RegExp(`^${NAME}\\.?(?:[-\\s/,]+(\\d{4})|[-'](\\d{2}))$`, "i");

/** The time of day in milliseconds, also where it is written as 1:42 PM */
function clockOf(text: string): number {
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:([ap])\.?m)?/i.exec(text);
  if (!m) return 0;
  const hour = m[4] ? (+m[1] % 12) + (m[4].toLowerCase() === "p" ? 12 : 0) : +m[1];
  return hour * 3_600_000 + +m[2] * 60_000 + +(m[3] ?? 0) * 1000;
}

const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
/** The parts of a date in milliseconds, or NaN for a day that does not exist, such as the 31st of February */
function dateOf(year: number, month: number, day: number, clock = ""): number {
  const full = year < 70 ? 2000 + year : year < 100 ? 1900 + year : year;
  if (full < 1000 || month < 1 || month > 12 || day < 1 || day > (day > 28 ? new Date(Date.UTC(full, month, 0)).getUTCDate() : 28)) return NaN;
  return Date.UTC(full, month - 1, day) + (clock ? clockOf(clock) : 0);
}

/** One date in milliseconds, with the time as it is written whatever the time zone, or NaN */
export function readDate(text: string, dayFirst: boolean): number {
  const t = text.trim();
  let m: RegExpExecArray | null;
  if (/^\d/.test(t)) {
    if ((m = YEAR_FIRST.exec(t))) return dateOf(+m[1], +m[2], +(m[3] ?? 1), m[4]);
    // 1.2.24 is more often a version than a date
    if ((m = NUMBERS.exec(t)) && (m[2] !== "." || m[4].length === 4)) return dayFirst ? dateOf(+m[4], +m[3], +m[1], m[5]) : dateOf(+m[4], +m[1], +m[3], m[5]);
  }
  const s = t.replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+(?=\S)/i, "");
  if ((m = DAY_NAME.exec(s))) return dateOf(+m[3], monthOf(m[2]), +m[1], m[4]);
  if ((m = NAME_DAY.exec(s))) return dateOf(+m[3], monthOf(m[1]), +m[2], m[4]);
  if ((m = NAME_YEAR.exec(s))) return dateOf(+(m[2] ?? m[3]), monthOf(m[1]), 1);
  return NaN;
}

/** Whether 03/04/2024 is the 3rd of April in this column. A 13 in one of the two places settles it. */
export function isDayFirst(values: readonly unknown[]): boolean {
  const parts: number[][] = [];
  let [first, second] = [0, 0];
  for (const v of values) {
    const m = typeof v === "string" ? NUMBERS.exec(v.trim()) : null;
    if (!m) continue;
    const [one, two] = [+m[1], +m[3]];
    if (one > 12) first++;
    if (two > 12) second++;
    if (!first && !second) parts.push([one, two, +m[4]]);
  }
  if (first !== second) return first > second;
  if (parts.length < 3) return false;
  // In a file with one row for each month, the day is 1 throughout. Any other number that never changes is the month.
  const [same0, same1] = [0, 1].map((k) => parts.every((p) => p[k] === parts[0][k]));
  if (same0 !== same1) return same0 ? parts[0][0] === 1 : parts[0][1] !== 1;
  // Rows mostly run forward in time
  const back = (day: number) => parts.reduce((n, p, i) => { const order = (q: number[]) => q[2] * 400 + q[1 - day] * 32 + q[day]; return n + Number(i > 0 && order(p) < order(parts[i - 1])); }, 0);
  return back(0) < back(1);
}

/** Reads a whole column of dates at once, because one of them alone can be unclear */
export function readDates(values: readonly unknown[]): Float64Array {
  const dayFirst = isDayFirst(values);
  const read = (v: string): number => {
    const t = readDate(v, dayFirst);
    if (Number.isFinite(t) || !/\d{4}/.test(v)) return t;
    // Anything else that the browser can read, as the clock on the wall shows it
    const d = new Date(v.trim());
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  };
  // A day often comes back in many rows
  const known = new Map<string, number>();
  return Float64Array.from(values, (v) => {
    if (typeof v !== "string") return NaN;
    let t = known.get(v);
    if (t === undefined) known.set(v, (t = read(v)));
    return t;
  });
}

/** What pandas has to be told to read a column of dates as this studio does, or nothing */
export function pandasDates(values: readonly unknown[]): string {
  const texts = values.filter((v): v is string => typeof v === "string" && v.trim() !== "");
  const share = (test: (v: string) => boolean) => texts.filter(test).length / (texts.length || 1);
  if (share((v) => NUMBERS.test(v.trim())) >= 0.85 && isDayFirst(texts)) return "dayfirst=True";
  return share((v) => /^[a-z]{3}-\d{2}$/i.test(v.trim()) && NAME_YEAR.test(v.trim())) >= 0.85 ? 'format="%b-%y"' : "";
}

/* ------------------------------------------------------------------ */
/* A regular calendar                                                  */
/* ------------------------------------------------------------------ */

export const STEPS = { hour: "Hour", day: "Day", week: "Week", month: "Month", quarter: "Quarter", year: "Year" } as const;
export type Step = keyof typeof STEPS;
export const AGGREGATES = { sum: "Sum", mean: "Mean", median: "Median", max: "Maximum", min: "Minimum", count: "Rows" } as const;
export type Aggregate = keyof typeof AGGREGATES;

export function startOf(t: number, step: Step): number {
  const d = new Date(t);
  if (step === "hour") return Math.floor(t / 3_600_000) * 3_600_000;
  if (step === "day") return Math.floor(t / DAY) * DAY;
  if (step === "week") return Math.floor((t / DAY + 3) / 7) * 7 * DAY - 3 * DAY; // weeks begin on Monday
  if (step === "year") return Date.UTC(d.getUTCFullYear(), 0);
  return Date.UTC(d.getUTCFullYear(), step === "month" ? d.getUTCMonth() : Math.floor(d.getUTCMonth() / 3) * 3);
}

export function nextOf(t: number, step: Step): number {
  if (step === "hour") return t + 3_600_000;
  if (step === "day") return t + DAY;
  if (step === "week") return t + 7 * DAY;
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear() + (step === "year" ? 1 : 0), d.getUTCMonth() + (step === "month" ? 1 : step === "quarter" ? 3 : 0));
}

/** The step most rows are apart, so that a monthly file opens by month */
export function usualStep(times: ArrayLike<number>): Step {
  const list = sorted(Array.from(new Set(Array.from(times).filter(Number.isFinite))));
  if (list.length < 3) return "day";
  const gap = medianOf(list.slice(1).map((t, i) => t - list[i])) / DAY;
  return gap < 0.9 ? (list[list.length - 1] - list[0] > 60 * DAY ? "day" : "hour") : gap < 6 ? "day" : gap < 20 ? "week" : gap < 80 ? "month" : gap < 300 ? "quarter" : "year";
}

export interface Series { times: number[]; values: number[]; /** places where there was no row and a value was filled in */ filled: number[]; step: Step }

export function seriesOf(times: Float64Array, values: Float64Array, step: Step, how: Aggregate): Series {
  const groups = new Map<number, number[]>();
  for (let i = 0; i < times.length; i++) if (Number.isFinite(times[i]) && (how === "count" || Number.isFinite(values[i]))) {
    const at = startOf(times[i], step);
    const g = groups.get(at);
    if (g) g.push(values[i]);
    else groups.set(at, [values[i]]);
  }
  if (!groups.size) return { times: [], values: [], filled: [], step };
  const keys = [...groups.keys()].sort((a, b) => a - b);
  const out: Series = { times: [], values: [], filled: [], step };
  for (let t = keys[0]; t <= keys[keys.length - 1] && out.times.length < 20_000; t = nextOf(t, step)) {
    const g = groups.get(t);
    out.times.push(t);
    if (!g) out.filled.push(out.times.length - 1);
    out.values.push(!g ? (how === "count" ? 0 : NaN) : how === "count" ? g.length : how === "sum" ? g.reduce((a, b) => a + b, 0) : how === "mean" ? meanOf(g) : how === "median" ? medianOf(g) : how === "max" ? g.reduce((a, b) => Math.max(a, b)) : g.reduce((a, b) => Math.min(a, b)));
  }
  // A gap is bridged by a straight line, as the methods below need a value at every step
  for (let i = 0; i < out.values.length; i++) if (Number.isNaN(out.values[i])) {
    let j = i;
    while (Number.isNaN(out.values[j])) j++;
    const [a, b] = [out.values[i - 1], out.values[j]];
    for (let k = i; k < j; k++) out.values[k] = a + ((b - a) * (k - i + 1)) / (j - i + 1);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Patterns in time                                                    */
/* ------------------------------------------------------------------ */

/** How much the series is like itself `lag` steps earlier */
export function autocorrelation(v: number[], most: number): number[] {
  const m = meanOf(v);
  const all = v.reduce((s, x) => s + (x - m) ** 2, 0) || 1;
  return Array.from({ length: Math.min(most, v.length - 1) + 1 }, (_, lag) => {
    let s = 0;
    for (let i = lag; i < v.length; i++) s += (v[i] - m) * (v[i - lag] - m);
    return s / all;
  });
}

/** The same with the influence of the steps in between taken out (Durbin and Levinson) */
export function partialAutocorrelation(r: number[]): number[] {
  const out = [1];
  let phi: number[] = [];
  for (let k = 1; k < r.length; k++) {
    const top = r[k] - phi.reduce((s, p, j) => s + p * r[k - 1 - j], 0);
    const under = 1 - phi.reduce((s, p, j) => s + p * r[j + 1], 0);
    const a = Math.abs(under) > 1e-12 ? top / under : 0;
    phi = [...phi.map((p, j) => p - a * phi[k - 2 - j]), a];
    out.push(a);
  }
  return out;
}

const SEASONS: Record<Step, number[]> = { hour: [24, 168], day: [7, 30, 365], week: [52, 26, 13], month: [12, 6, 3], quarter: [4], year: [] };

/** The length of a pattern that repeats, or 1 when none is clear */
export function seasonOf(v: number[], step: Step): number {
  // The slow trend is taken out first, or every lag would look alike
  const flat = v.slice(1).map((x, i) => x - v[i]);
  const r = autocorrelation(flat, Math.floor(v.length / 2));
  const bar = 2 / Math.sqrt(flat.length);
  const found = SEASONS[step].filter((m) => v.length >= 2 * m + 2 && r[m] > Math.max(bar * 1.5, 0.2)).sort((a, b) => r[b] - r[a]);
  return found[0] ?? 1;
}

export interface Parts { trend: number[]; season: number[]; rest: number[]; /** from 0 to 1: how much of what is left each explains */ trendStrength: number; seasonStrength: number }

/** Trend, season and the rest, which add up to the series. Loess smoothing, so the trend reaches both ends. */
export function decompose(v: number[], period: number): Parts {
  const n = v.length;
  let season = new Array<number>(n).fill(0);
  let trend = new Array<number>(n).fill(0);
  const reach = Math.max(period > 1 ? Math.ceil(period * 1.5) : Math.ceil(n / 8), 3);
  for (let round = 0; round < 3; round++) {
    trend = smooth(v.map((x, i) => x - season[i]), reach);
    if (period < 2) break;
    const cycle = Array.from({ length: period }, (_, p) => {
      const list: number[] = [];
      for (let i = p; i < n; i += period) list.push(v[i] - trend[i]);
      return medianOf(list);
    });
    const middle = meanOf(cycle);
    season = v.map((_, i) => cycle[i % period] - middle);
  }
  const rest = v.map((x, i) => x - trend[i] - season[i]);
  const strength = (part: number[]) => Math.max(0, 1 - sdOf(rest) ** 2 / (sdOf(rest.map((r, i) => r + part[i])) ** 2 || 1));
  return { trend, season, rest, trendStrength: strength(trend), seasonStrength: period > 1 ? strength(season) : 0 };
}

/** A local straight line through the values within `reach` steps of each place */
function smooth(v: number[], reach: number): number[] {
  return v.map((_, at) => {
    let [w, x, y, xx, xy] = [0, 0, 0, 0, 0];
    for (let i = Math.max(at - reach, 0); i <= Math.min(at + reach, v.length - 1); i++) {
      const k = (1 - (Math.abs(i - at) / (reach + 1)) ** 3) ** 3;
      const d = i - at;
      w += k;
      x += k * d;
      y += k * v[i];
      xx += k * d * d;
      xy += k * d * v[i];
    }
    const det = w * xx - x * x;
    return det > 1e-9 ? (xx * y - x * xy) / det : y / w;
  });
}

/** Is there a steady rise or fall? Mann and Kendall's test, with Sen's slope for its size. */
export function trendTest(v: number[]): { tau: number; p: number; slope: number } {
  const n = v.length;
  let s = 0;
  const slopes: number[] = [];
  const thin = Math.max(Math.floor(n / 400), 1);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    s += Math.sign(v[j] - v[i]);
    if (i % thin === 0 && j % thin === 0) slopes.push((v[j] - v[i]) / (j - i));
  }
  const counts = new Map<number, number>();
  for (const x of v) counts.set(x, (counts.get(x) ?? 0) + 1);
  const ties = [...counts.values()].reduce((t, c) => t + c * (c - 1) * (2 * c + 5), 0);
  const spread = Math.sqrt((n * (n - 1) * (2 * n + 5) - ties) / 18);
  const z = spread > 0 && s ? (s - Math.sign(s)) / spread : 0;
  return { tau: s / ((n * (n - 1)) / 2), p: Math.min(2 * normalUpper(Math.abs(z)), 1), slope: slopes.length ? medianOf(slopes) : 0 };
}

/** The series with single points far off its usual course moved back onto it. Three typing errors can hide a weekly rhythm completely. */
export function tamed(v: number[], period: number): number[] {
  const n = v.length;
  // First against medians, which the far-off points can't bend, then against the real trend and season
  const reach = Math.max(Math.ceil(period / 2), 5);
  const middleOf = v.map((_, i) => medianOf(v.slice(Math.max(i - reach, 0), i + reach + 1)));
  const phase = Array.from({ length: period }, (_, p) => medianOf(v.flatMap((x, i) => (i % period === p ? [x - middleOf[i]] : []))));
  let out = v;
  for (let round = 0; round < 2; round++) {
    const made = round ? decompose(out, period) : null;
    const usual = v.map((_, i) => (made ? made.trend[i] + made.season[i] : middleOf[i] + phase[i % period]));
    const rest = v.map((x, i) => x - usual[i]);
    const middle = medianOf(rest);
    const scale = medianOf(rest.map((r) => Math.abs(r - middle))) * 1.4826;
    if (!(scale > 0)) return v;
    const odd = rest.map((r) => Math.abs(r - middle) > 4 * scale);
    // When there are many, they belong to the series
    if (round && odd.filter(Boolean).length > n * 0.05) return v;
    out = v.map((x, i) => (odd[i] ? usual[i] + middle : x));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Forecasts                                                           */
/* ------------------------------------------------------------------ */

interface State { level: number; slope: number; season: number[]; errors: number[]; fitted: number[] }

/** Holt and Winters' exponential smoothing with a trend that slowly levels off, and a season that is added on. Without a trend, b is 0. */
function run(v: number[], m: number, [a, b, g, d]: number[]): State {
  const first = v.slice(0, m);
  const second = v.slice(m, 2 * m);
  // Without a season it starts from the first ten values, because one or two alone can lie anywhere
  const start = v.slice(0, 10);
  const middle = (start.length - 1) / 2;
  let level = meanOf(m > 1 ? first : start);
  let slope = b === 0 ? 0 : m > 1 ? (meanOf(second) - level) / m : start.reduce((t, x, i) => t + (i - middle) * (x - level), 0) / (start.reduce((t, _, i) => t + (i - middle) ** 2, 0) || 1);
  if (m === 1) level -= slope * (middle + 1);
  const season = m > 1 ? first.map((x, i) => (x - level + (second[i] - meanOf(second))) / 2) : [0];
  const errors: number[] = [];
  const fitted: number[] = [];
  v.forEach((x, i) => {
    const said = level + d * slope + season[i % m];
    const e = x - said;
    fitted.push(said);
    errors.push(e);
    const before = level;
    level = before + d * slope + a * e;
    slope = d * slope + a * b * e;
    if (m > 1) season[i % m] += g * (1 - a) * e;
  });
  return { level, slope, season, errors, fitted };
}

/** The lowest point of a function of a few numbers between 0 and 1, by Nelder and Mead's method */
function lowest(f: (x: number[]) => number, start: number[], rounds = 220): number[] {
  const inside = (x: number[]) => x.map((v) => Math.min(Math.max(v, 1e-4), 0.9999));
  let points = [start, ...start.map((_, i) => inside(start.map((v, j) => (i === j ? (v > 0.5 ? v - 0.3 : v + 0.3) : v))))].map((x) => ({ x, y: f(x) }));
  for (let r = 0; r < rounds; r++) {
    points.sort((p, q) => p.y - q.y);
    const worst = points[points.length - 1];
    if (worst.y - points[0].y <= 1e-9 * Math.abs(points[0].y)) break;
    const mid = start.map((_, j) => points.slice(0, -1).reduce((s, p) => s + p.x[j], 0) / (points.length - 1));
    const go = (t: number) => {
      const x = inside(mid.map((c, j) => c + t * (worst.x[j] - c)));
      return { x, y: f(x) };
    };
    const over = go(-1);
    if (over.y < points[0].y) {
      const further = go(-2);
      points[points.length - 1] = further.y < over.y ? further : over;
    } else if (over.y < points[points.length - 2].y) points[points.length - 1] = over;
    else {
      const back = go(over.y < worst.y ? -0.5 : 0.5);
      if (back.y < Math.min(over.y, worst.y)) points[points.length - 1] = back;
      else points = points.map((p, i) => (i ? { x: inside(p.x.map((v, j) => (v + points[0].x[j]) / 2)), y: 0 } : p)).map((p, i) => (i ? { x: p.x, y: f(p.x) } : p));
    }
  }
  return points.sort((p, q) => p.y - q.y)[0].x;
}

/** The best weights, with a trend only where the series has one. Noise always has some slope, and a forecast would carry it on. */
function fit(v: number[], m: number): number[] {
  const n = v.length - m;
  const cost = (w: number[]) => run(v, m, w).errors.reduce((s, e, i) => s + (i < m ? 0 : e * e), 0);
  const best = (to: (x: number[]) => number[], starts: number[][]) => {
    const w = to(starts.map((x) => lowest((q) => cost(to(q)), x)).sort((p, q) => cost(to(p)) - cost(to(q)))[0]);
    return { w, cost: cost(w) };
  };
  const seasonal = m > 1;
  const trend = best(([a, b, d, g = 0]) => [a, b, g, 0.8 + 0.2 * d], [[0.3, 0.1, 0.9, 0.1], [0.7, 0.05, 0.6, 0.3], [0.1, 0.02, 0.95, 0.05]].map((x) => (seasonal ? x : x.slice(0, 3))));
  const flat = best(([a, g = 0]) => [a, 0, g, 1], [[0.3, 0.1], [0.7, 0.3], [0.05, 0.05]].map((x) => (seasonal ? x : x.slice(0, 1))));
  const score = (sum: number, k: number) => (n > k + 1 ? n * Math.log(Math.max(sum, 1e-12) / n) + 2 * k + (2 * k * (k + 1)) / (n - k - 1) : Infinity);
  // Akaike's corrected criterion decides. Where the two come close, a very clear trend test does.
  const gap = score(trend.cost, 6) - score(flat.cost, 3);
  if (gap < 0 || gap >= 7) return gap < 0 ? trend.w : flat.w;
  const season = decompose(v, m).season;
  const stride = Math.ceil(v.length / 800);
  return trendTest(v.map((x, i) => x - season[i]).filter((_, i) => i % stride === 0)).p < 0.001 ? trend.w : flat.w;
}

function ahead(s: State, m: number, [a, b, g, d]: number[], from: number, steps: number) {
  const sigma = Math.sqrt(s.errors.slice(m).reduce((t, e) => t + e * e, 0) / Math.max(s.errors.length - m - 1, 1));
  let [grow, spread, damp] = [0, 1, 0];
  return Array.from({ length: steps }, (_, h) => {
    grow += d ** (h + 1);
    if (h) {
      damp += d ** h;
      spread += (a * (1 + b * damp) + (m > 1 && h % m === 0 ? g * (1 - a) : 0)) ** 2;
    }
    return { value: s.level + grow * s.slope + s.season[(from + h) % m], sd: sigma * Math.sqrt(spread) };
  });
}

export interface Forecast {
  times: number[]; values: number[]; low: number[]; high: number[]; low80: number[]; high80: number[];
  weights: { name: string; value: number }[];
  /** the last stretch, forecast as if it were still unknown */
  trial: { times: number[]; said: number[]; truth: number[]; mae: number; mape: number; /** the error of just repeating the last season, for comparison */ naive: number; inside: number } | null;
}

export function forecast(s: Series, m: number, steps: number): Forecast | null {
  const real = s.values;
  if (real.length < Math.max(2 * m + 4, 8)) return null;
  const v = tamed(real, m);
  const w = fit(v, m);
  const out = ahead(run(v, m, w), m, w, v.length, steps);
  const times: number[] = [];
  for (let i = 0, t = s.times[s.times.length - 1]; i < steps; i++) times.push((t = nextOf(t, s.step)));
  let trial: Forecast["trial"] = null;
  const hold = Math.min(steps, Math.floor(v.length / 4));
  if (v.length - hold >= Math.max(2 * m + 4, 8) && hold > 1) {
    // It is scored against the real values, and sees nothing of them beforehand
    const before = real.slice(0, -hold);
    const known = tamed(before, m);
    const truth = real.slice(-hold);
    const k = fit(known, m);
    const said = ahead(run(known, m, k), m, k, known.length, hold);
    const scored = truth.map((t, i) => [Math.abs(t - said[i].value), Math.abs(t)]).filter(([, t]) => t > 0);
    trial = {
      times: s.times.slice(-hold), said: said.map((q) => q.value), truth, mae: meanOf(truth.map((t, i) => Math.abs(t - said[i].value))),
      mape: scored.length === truth.length ? meanOf(scored.map(([e, t]) => e / t)) : NaN,
      naive: meanOf(truth.map((t, i) => Math.abs(t - before[before.length - m + (i % m)]))),
      inside: meanOf(truth.map((t, i) => (Math.abs(t - said[i].value) <= 1.96 * said[i].sd ? 1 : 0))),
    };
  }
  const at = (z: number) => out.map((o) => o.value + z * o.sd);
  return {
    times, values: at(0), low: at(-1.96), high: at(1.96), low80: at(-1.2816), high80: at(1.2816), trial,
    weights: [{ name: "Level α", value: w[0] }, ...(w[1] ? [{ name: "Trend β", value: w[1] }] : []), ...(m > 1 ? [{ name: "Season γ", value: w[2] }] : []), ...(w[1] ? [{ name: "Damping φ", value: w[3] }] : [])],
  };
}

/* ------------------------------------------------------------------ */
/* All of it                                                           */
/* ------------------------------------------------------------------ */

export interface TimeReport { series: Series; season: number; rolling: number[]; window: number; parts: Parts; acf: number[]; pacf: number[]; trend: { tau: number; p: number; slope: number }; odd: number[]; forecast: Forecast | null; cycle: { at: number; low: number; mid: number; high: number }[] }

export function timeReport(times: Float64Array, values: Float64Array, step: Step, how: Aggregate, season: number | null, steps: number): TimeReport {
  const full = seriesOf(times, values, step, how);
  // The newest part of a very long series is enough, and keeps the answer quick
  const from = Math.max(full.values.length - 3000, 0);
  const series: Series = from ? { ...full, times: full.times.slice(from), values: full.values.slice(from), filled: full.filled.filter((i) => i >= from).map((i) => i - from) } : full;
  const v = series.values;
  if (v.length < 8) throw new Error(`Only ${v.length} ${STEPS[step].toLowerCase()} steps have data. At least 8 are needed, so try a shorter step.`);
  const m = season ?? seasonOf(tamed(v, 1), step);
  const usable = m > 1 && v.length >= 2 * m ? m : 1;
  const clean = tamed(v, usable);
  const made = decompose(clean, usable);
  const parts: Parts = { ...made, rest: v.map((x, i) => x - made.trend[i] - made.season[i]) };
  const acf = autocorrelation(clean, Math.min(Math.max(usable * 2 + 2, 30), Math.floor(v.length / 2), 120));
  const window = usable > 1 && usable < 60 ? usable : Math.max(Math.min(Math.round(v.length / 20), 30), 3);
  // Every pair of steps is compared, so a long series is thinned out
  const stride = Math.ceil(v.length / 1500);
  const tested = trendTest(v.filter((_, i) => i % stride === 0));
  const scale = medianOf(parts.rest.map((r) => Math.abs(r - medianOf(parts.rest)))) * 1.4826 || sdOf(parts.rest) || 1;
  return {
    series, season: usable, window, parts, acf, pacf: partialAutocorrelation(acf), trend: { ...tested, slope: tested.slope / stride },
    rolling: v.map((_, i) => (i < window - 1 ? NaN : meanOf(v.slice(i - window + 1, i + 1)))),
    odd: parts.rest.flatMap((r, i) => (Math.abs(r) > 4 * scale ? [i] : [])),
    forecast: forecast(series, usable, steps),
    cycle: usable > 1 ? Array.from({ length: usable }, (_, p) => {
      const list = sorted(v.filter((_, i) => i % usable === p).map((x, i) => x - parts.trend[i * usable + p]));
      return { at: p, low: quantile(list, 0.25), mid: quantile(list, 0.5), high: quantile(list, 0.75) };
    }) : [],
  };
}

