/**
 * Statistics behind EDA Studio: probability functions, hypothesis tests, fitted distributions and measures of association.
 * Nothing here is rounded. Missing numbers are NaN, and every function leaves them out itself.
 */

export type Nums = ArrayLike<number>;

/* ------------------------------------------------------------------ */
/* Random numbers that are the same on every run                       */
/* ------------------------------------------------------------------ */

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `count` different whole numbers below n, in order. All of them when there are not more than that. */
export function sampleIndex(n: number, count: number, seed = 7): number[] {
  if (n <= count) return Array.from({ length: n }, (_, i) => i);
  const random = seeded(seed);
  const all = Int32Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(random() * (n - i));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return Array.from(all.subarray(0, count)).sort((a, b) => a - b);
}

/* ------------------------------------------------------------------ */
/* Probability functions                                               */
/* ------------------------------------------------------------------ */

const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

export function lnGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lnGamma(1 - x);
  const z = x - 1;
  let sum = 0.99999999999980993;
  for (let i = 0; i < 8; i++) sum += LANCZOS[i] / (z + i + 1);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(sum);
}

/** Share of a gamma distribution with shape a that lies above x */
export function gammaUpper(a: number, x: number): number {
  if (!(x > 0)) return 1;
  if (!Number.isFinite(x)) return 0;
  const front = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < 1000; n++) {
      term *= x / (a + n);
      sum += term;
      if (term < sum * 1e-16) break;
    }
    return Math.max(1 - sum * front, 0);
  }
  let b = x + 1 - a;
  let c = 1e300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    h *= d * c;
    if (Math.abs(d * c - 1) < 1e-15) break;
  }
  return front * h;
}

/** Share of a beta distribution that lies below x */
export function betaLower(a: number, b: number, x: number): number {
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  const fraction = (p: number, q: number, v: number) => {
    let c = 1;
    let d = 1 - ((p + q) * v) / (p + 1);
    d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d);
    let h = d;
    for (let m = 1; m < 1000; m++) {
      for (const top of [(m * (q - m) * v) / ((p + 2 * m - 1) * (p + 2 * m)), (-(p + m) * (p + q + m) * v) / ((p + 2 * m) * (p + 2 * m + 1))]) {
        d = 1 + top * d;
        d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d);
        c = 1 + top / c;
        if (Math.abs(c) < 1e-300) c = 1e-300;
        h *= d * c;
      }
      if (Math.abs(d * c - 1) < 1e-15) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2) ? (front * fraction(a, b, x)) / a : 1 - (front * fraction(b, a, 1 - x)) / b;
}

export const normalUpper = (z: number): number => (z >= 0 ? 0.5 * gammaUpper(0.5, (z * z) / 2) : 1 - 0.5 * gammaUpper(0.5, (z * z) / 2));
export const normalBelow = (z: number): number => normalUpper(-z);
export const tTwoSided = (t: number, df: number): number => (Number.isFinite(t) ? betaLower(df / 2, 0.5, df / (df + t * t)) : 0);
export const fUpper = (f: number, d1: number, d2: number): number => (f > 0 ? (Number.isFinite(f) ? betaLower(d2 / 2, d1 / 2, d2 / (d2 + d1 * f)) : 0) : 1);
export const chiUpper = (x: number, df: number): number => gammaUpper(df / 2, x / 2);

/** The point a function that only grows passes `goal`, between two ends */
function solve(f: (x: number) => number, goal: number, lo: number, hi: number): number {
  for (let i = 0; i < 200 && hi - lo > 1e-13 * Math.max(1, Math.abs(lo), Math.abs(hi)); i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < goal) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function normalAt(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  if (p > 0.5) return -normalAt(1 - p);
  // A close first guess, made exact by two steps of Newton's method
  const t = Math.sqrt(-2 * Math.log(p));
  let z = -(t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t));
  for (let i = 0; i < 3; i++) {
    const off = normalBelow(z) - p;
    const slope = Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
    z -= off / slope;
  }
  return z;
}

/** How far out a t distribution goes before `level` of it is covered on both sides */
export const tReach = (level: number, df: number): number => solve((t) => 1 - tTwoSided(t, df), level, 0, 1e4);

/* ------------------------------------------------------------------ */
/* One column                                                          */
/* ------------------------------------------------------------------ */

export function finite(values: Nums): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) if (Number.isFinite(values[i])) out.push(values[i]);
  return out;
}

export const sumOf = (v: Nums): number => {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i];
  return s;
};
export const meanOf = (v: Nums): number => (v.length ? sumOf(v) / v.length : NaN);
export function varOf(v: Nums, mean = meanOf(v)): number {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += (v[i] - mean) ** 2;
  return v.length > 1 ? s / (v.length - 1) : 0;
}
export const sdOf = (v: Nums): number => Math.sqrt(varOf(v));
export const sorted = (v: Nums): number[] => Array.from(v).sort((a, b) => a - b);

/** The value below which a share q of a sorted list lies */
export function quantile(list: Nums, q: number): number {
  if (!list.length) return NaN;
  const at = (list.length - 1) * Math.min(Math.max(q, 0), 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return list[lo] + (list[hi] - list[lo]) * (at - lo);
}
export const medianOf = (v: Nums): number => quantile(sorted(v), 0.5);

export interface Shape { n: number; mean: number; sd: number; median: number; q1: number; q3: number; min: number; max: number; skew: number; kurtosis: number; mad: number; trimmed: number; se: number; ci: [number, number]; cv: number }

export function shapeStats(values: Nums): Shape | null {
  const v = sorted(finite(values));
  const n = v.length;
  if (!n) return null;
  const mean = meanOf(v);
  const sd = Math.sqrt(varOf(v, mean));
  const median = quantile(v, 0.5);
  let [m3, m4] = [0, 0];
  if (sd > 0) for (const x of v) {
    const z = (x - mean) / sd;
    m3 += z ** 3;
    m4 += z ** 4;
  }
  const cut = Math.floor(n * 0.1);
  const se = sd / Math.sqrt(n);
  const reach = n > 1 ? tReach(0.95, n - 1) * se : 0;
  return {
    n, mean, sd, median, q1: quantile(v, 0.25), q3: quantile(v, 0.75), min: v[0], max: v[n - 1],
    skew: n > 2 && sd > 0 ? (n / ((n - 1) * (n - 2))) * m3 : 0,
    kurtosis: n > 3 && sd > 0 ? ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * m4 - (3 * (n - 1) ** 2) / ((n - 2) * (n - 3)) : 0,
    mad: medianOf(v.map((x) => Math.abs(x - median))), trimmed: meanOf(v.slice(cut, n - cut)),
    se, ci: [mean - reach, mean + reach], cv: mean ? sd / Math.abs(mean) : NaN,
  };
}

/** Equal bins over the values. The number of bins follows Freedman and Diaconis unless it is given. */
export function histogram(values: Nums, count?: number, range?: [number, number]): { from: number; step: number; counts: number[] } {
  const v = finite(values);
  if (!v.length) return { from: 0, step: 1, counts: [] };
  const list = sorted(v);
  const [lo, hi] = range ?? [list[0], list[list.length - 1]];
  if (!(hi > lo)) return { from: lo - 0.5, step: 1, counts: [v.length] };
  const wide = (2 * (quantile(list, 0.75) - quantile(list, 0.25))) / Math.cbrt(v.length);
  const bins = count ?? Math.min(Math.max(wide > 0 ? Math.ceil((hi - lo) / wide) : Math.ceil(Math.log2(v.length) + 1), 6), 60);
  const counts = new Array<number>(bins).fill(0);
  const step = (hi - lo) / bins;
  for (const x of v) if (x >= lo && x <= hi) counts[Math.min(Math.floor((x - lo) / step), bins - 1)]++;
  return { from: lo, step, counts };
}

/** The usual smoothing width of a density curve, which outliers hardly change */
export function bandwidth(v: number[]): number {
  const list = sorted(v);
  const iqr = (quantile(list, 0.75) - quantile(list, 0.25)) / 1.349;
  const sd = sdOf(v);
  const s = iqr > 0 ? Math.min(sd, iqr) : sd;
  return 0.9 * (s || Math.abs(list[0]) * 0.1 || 1) * Math.pow(v.length, -0.2);
}

/** A smooth density curve, worked out from fine bins so that 100,000 values take no longer than 1,000 */
export function density(values: Nums, points = 128, widen = 1, range?: [number, number]): { x: number[]; y: number[] } {
  const v = finite(values);
  if (v.length < 2) return { x: [], y: [] };
  const h = bandwidth(v) * widen;
  const list = sorted(v);
  // The bins cover all values, so those just outside the wanted range still count towards its edges
  const [low, high] = [list[0] - 3 * h, list[list.length - 1] + 3 * h];
  const [lo, hi] = range ?? [low, high];
  const FINE = 1024;
  const step = (high - low) / (FINE - 1);
  const fine = new Float64Array(FINE);
  for (const x of v) {
    const at = (x - low) / step;
    const i = Math.min(Math.floor(at), FINE - 2);
    fine[i] += 1 - (at - i);
    fine[i + 1] += at - i;
  }
  const x = Array.from({ length: points }, (_, i) => lo + ((hi - lo) * i) / (points - 1));
  const scale = 1 / (v.length * h * Math.sqrt(2 * Math.PI));
  const y = x.map((at) => {
    const from = Math.max(Math.floor((at - 4 * h - low) / step), 0);
    const to = Math.min(Math.ceil((at + 4 * h - low) / step), FINE - 1);
    let sum = 0;
    for (let i = from; i <= to; i++) if (fine[i]) sum += fine[i] * Math.exp(-0.5 * ((at - low - i * step) / h) ** 2);
    return sum * scale;
  });
  return { x, y };
}

/* ------------------------------------------------------------------ */
/* Ranks and correlation                                               */
/* ------------------------------------------------------------------ */

/** Ranks from 1, with equal values sharing the average; also how much the ties take away in rank tests */
export function ranksOf(v: Nums): { ranks: Float64Array; ties: number } {
  const n = v.length;
  const order = Int32Array.from({ length: n }, (_, i) => i).sort((a, b) => v[a] - v[b]);
  const ranks = new Float64Array(n);
  let ties = 0;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && v[order[j + 1]] === v[order[i]]) j++;
    for (let k = i; k <= j; k++) ranks[order[k]] = (i + j) / 2 + 1;
    const t = j - i + 1;
    ties += t ** 3 - t;
    i = j + 1;
  }
  return { ranks, ties };
}

export function pearson(x: Nums, y: Nums): number {
  const n = x.length;
  const mx = meanOf(x);
  const my = meanOf(y);
  let [xy, xx, yy] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const a = x[i] - mx;
    const b = y[i] - my;
    xy += a * b;
    xx += a * a;
    yy += b * b;
  }
  return xx > 0 && yy > 0 ? Math.min(Math.max(xy / Math.sqrt(xx * yy), -1), 1) : 0;
}

/** Only the places where both have a number */
export function paired(x: Nums, y: Nums): [number[], number[]] {
  const [a, b]: [number[], number[]] = [[], []];
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (Number.isFinite(x[i]) && Number.isFinite(y[i])) {
    a.push(x[i]);
    b.push(y[i]);
  }
  return [a, b];
}

export const correlationP = (r: number, n: number): number => (n < 3 ? 1 : Math.abs(r) >= 1 ? 0 : tTwoSided(r * Math.sqrt((n - 2) / (1 - r * r)), n - 2));

/** 95% interval for a correlation, by Fisher's transformation */
export function correlationRange(r: number, n: number): [number, number] {
  if (n < 4 || Math.abs(r) >= 1) return [r, r];
  const reach = 1.959963984540054 / Math.sqrt(n - 3);
  return [Math.tanh(Math.atanh(r) - reach), Math.tanh(Math.atanh(r) + reach)];
}

/** Zero only when two columns have nothing to do with each other, whatever the form of the link. For up to a few hundred rows. */
export function distanceCorrelation(x: Nums, y: Nums): number {
  const n = x.length;
  const centred = (v: Nums) => {
    const d = new Float64Array(n * n);
    const row = new Float64Array(n);
    let all = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const far = Math.abs(v[i] - v[j]);
      d[i * n + j] = far;
      row[i] += far / n;
      all += far / (n * n);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) d[i * n + j] += all - row[i] - row[j];
    return d;
  };
  const a = centred(x);
  const b = centred(y);
  let [ab, aa, bb] = [0, 0, 0];
  for (let k = 0; k < n * n; k++) {
    ab += a[k] * b[k];
    aa += a[k] * a[k];
    bb += b[k] * b[k];
  }
  return aa > 0 && bb > 0 ? Math.sqrt(Math.max(ab, 0) / Math.sqrt(aa * bb)) : 0;
}

/* ------------------------------------------------------------------ */
/* Solving and inverting                                               */
/* ------------------------------------------------------------------ */

/** The inverse of a square matrix, or null when it has none */
export function invert(m: number[][]): number[][] | null {
  const n = m.length;
  const a = m.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[best][c])) best = r;
    if (Math.abs(a[best][c]) < 1e-11) return null;
    [a[c], a[best]] = [a[best], a[c]];
    const p = a[c][c];
    for (let k = c; k < 2 * n; k++) a[c][k] /= p;
    for (let r = 0; r < n; r++) {
      const f = a[r][c];
      if (r === c || !f) continue;
      for (let k = c; k < 2 * n; k++) a[r][k] -= f * a[c][k];
    }
  }
  return a.map((row) => row.slice(n));
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

export interface TestResult {
  name: string;
  /** e.g. t, U, F, H, χ² */
  symbol: string;
  value: number;
  df?: string;
  p: number;
  effect?: { name: string; value: number; size: "negligible" | "small" | "medium" | "large"; range?: [number, number] };
}

const sizeOf = (v: number, [small, medium, large]: [number, number, number]) => {
  const a = Math.abs(v);
  return a >= large ? "large" : a >= medium ? "medium" : a >= small ? "small" : "negligible";
};

const poly = (c: number[], x: number) => c.reduceRight((s, k) => s * x + k, 0);

/** Shapiro and Wilk's test of a normal distribution, in Royston's form for 3 to 5,000 values */
export function shapiro(values: Nums): { w: number; p: number } | null {
  const x = sorted(finite(values));
  const n = x.length;
  if (n < 3 || n > 5000 || x[0] === x[n - 1]) return null;
  const half = Math.floor(n / 2);
  const a = new Array<number>(half);
  if (n === 3) a[0] = Math.SQRT1_2;
  else {
    const m = Array.from({ length: half }, (_, i) => normalAt((i + 1 - 0.375) / (n + 0.25)));
    const all = 2 * m.reduce((s, v) => s + v * v, 0);
    const root = Math.sqrt(all);
    const u = 1 / Math.sqrt(n);
    a[0] = poly([0, 0.221157, -0.147981, -2.07119, 4.434685, -2.706056], u) - m[0] / root;
    let from = 1;
    let scale: number;
    if (n > 5) {
      a[1] = poly([0, 0.042981, -0.293762, -1.752461, 5.682633, -3.582633], u) - m[1] / root;
      from = 2;
      scale = Math.sqrt((all - 2 * m[0] ** 2 - 2 * m[1] ** 2) / (1 - 2 * a[0] ** 2 - 2 * a[1] ** 2));
    } else scale = Math.sqrt((all - 2 * m[0] ** 2) / (1 - 2 * a[0] ** 2));
    for (let i = from; i < half; i++) a[i] = -m[i] / scale;
  }
  const mean = meanOf(x);
  const spread = x.reduce((s, v) => s + (v - mean) ** 2, 0);
  const w = Math.min(a.reduce((s, k, i) => s + k * (x[n - 1 - i] - x[i]), 0) ** 2 / spread, 1);
  if (n === 3) return { w, p: Math.min(Math.max((6 / Math.PI) * (Math.asin(Math.sqrt(w)) - Math.asin(Math.sqrt(0.75))), 0), 1) };
  let y = Math.log(1 - w);
  const ln = Math.log(n);
  let m: number;
  let s: number;
  if (n <= 11) {
    const g = -2.273 + 0.459 * n;
    if (y >= g) return { w, p: 0 };
    y = -Math.log(g - y);
    m = poly([0.544, -0.39978, 0.025054, -6.714e-4], n);
    s = Math.exp(poly([1.3822, -0.77857, 0.062767, -0.0020322], n));
  } else {
    m = poly([-1.5861, -0.31082, -0.083751, 0.0038915], ln);
    s = Math.exp(poly([-0.4803, -0.082676, 0.0030302], ln));
  }
  return { w, p: normalUpper((y - m) / s) };
}

/** Do two groups have the same mean? Their spreads may differ. */
export function welch(a: number[], b: number[]): TestResult & { diff: number; range: [number, number] } {
  const [na, nb] = [a.length, b.length];
  const [ma, mb] = [meanOf(a), meanOf(b)];
  const [va, vb] = [varOf(a, ma), varOf(b, mb)];
  const [sa, sb] = [va / na, vb / nb];
  const se = Math.sqrt(sa + sb);
  const df = se > 0 ? (sa + sb) ** 2 / (sa ** 2 / (na - 1) + sb ** 2 / (nb - 1)) : na + nb - 2;
  const diff = ma - mb;
  const t = se > 0 ? diff / se : diff ? Infinity : 0;
  const pooled = Math.sqrt(((na - 1) * va + (nb - 1) * vb) / (na + nb - 2));
  const g = pooled > 0 ? (diff / pooled) * (1 - 3 / (4 * (na + nb) - 9)) : 0;
  const reach = tReach(0.95, df) * se;
  const gse = Math.sqrt((na + nb) / (na * nb) + (g * g) / (2 * (na + nb)));
  return {
    name: "Welch's t-test", symbol: "t", value: t, df: df.toFixed(1), p: tTwoSided(t, df), diff, range: [diff - reach, diff + reach],
    effect: { name: "Hedges' g", value: g, size: sizeOf(g, [0.2, 0.5, 0.8]), range: [g - 1.96 * gse, g + 1.96 * gse] },
  };
}

/** Does one group tend to have larger values? Works on ranks, so neither shape nor outliers matter. */
export function mannWhitney(a: number[], b: number[]): TestResult {
  const [na, nb] = [a.length, b.length];
  const n = na + nb;
  const { ranks, ties } = ranksOf([...a, ...b]);
  const u = sumOf(ranks.subarray(0, na)) - (na * (na + 1)) / 2;
  const middle = (na * nb) / 2;
  const sd = Math.sqrt(((na * nb) / 12) * (n + 1 - ties / (n * (n - 1))));
  const z = sd > 0 ? Math.max(Math.abs(u - middle) - 0.5, 0) / sd : 0;
  const r = (2 * u) / (na * nb) - 1;
  return { name: "Mann–Whitney U test", symbol: "U", value: u, p: Math.min(2 * normalUpper(z), 1), effect: { name: "Rank-biserial r", value: r, size: sizeOf(r, [0.1, 0.3, 0.5]) } };
}

export function anova(groups: number[][]): TestResult {
  const n = groups.reduce((s, g) => s + g.length, 0);
  const k = groups.length;
  const all = groups.reduce((s, g) => s + sumOf(g), 0) / n;
  let [between, within] = [0, 0];
  for (const g of groups) {
    const m = meanOf(g);
    between += g.length * (m - all) ** 2;
    for (const v of g) within += (v - m) ** 2;
  }
  const f = within > 0 ? between / (k - 1) / (within / (n - k)) : between > 0 ? Infinity : 0;
  const eta = between + within > 0 ? between / (between + within) : 0;
  return { name: "One-way ANOVA", symbol: "F", value: f, df: `${k - 1}, ${n - k}`, p: fUpper(f, k - 1, n - k), effect: { name: "η²", value: eta, size: sizeOf(eta, [0.01, 0.06, 0.14]) } };
}

/** ANOVA for groups whose spreads differ */
export function welchAnova(groups: number[][]): TestResult {
  const k = groups.length;
  const w = groups.map((g) => g.length / varOf(g));
  const means = groups.map((g) => meanOf(g));
  const total = sumOf(w);
  const centre = means.reduce((s, m, i) => s + m * w[i], 0) / total;
  const lack = groups.reduce((s, g, i) => s + (1 - w[i] / total) ** 2 / (g.length - 1), 0);
  const f = means.reduce((s, m, i) => s + w[i] * (m - centre) ** 2, 0) / (k - 1) / (1 + ((2 * (k - 2)) / (k * k - 1)) * lack);
  const df = (k * k - 1) / (3 * lack);
  return { ...anova(groups), name: "Welch's ANOVA", value: f, df: `${k - 1}, ${df.toFixed(1)}`, p: fUpper(f, k - 1, df) };
}

export function kruskal(groups: number[][]): TestResult {
  const n = groups.reduce((s, g) => s + g.length, 0);
  const { ranks, ties } = ranksOf(groups.flat());
  let at = 0;
  let h = 0;
  for (const g of groups) {
    h += sumOf(ranks.subarray(at, at + g.length)) ** 2 / g.length;
    at += g.length;
  }
  h = ((12 / (n * (n + 1))) * h - 3 * (n + 1)) / (1 - ties / (n ** 3 - n) || 1);
  const k = groups.length;
  const e = Math.max((h - k + 1) / (n - k), 0);
  return { name: "Kruskal–Wallis test", symbol: "H", value: h, df: `${k - 1}`, p: chiUpper(h, k - 1), effect: { name: "ε²", value: e, size: sizeOf(e, [0.01, 0.06, 0.14]) } };
}

/** Do the groups spread out equally? Levene's test around the median. */
export function levene(groups: number[][]): TestResult {
  const r = anova(groups.map((g) => {
    const m = medianOf(g);
    return g.map((v) => Math.abs(v - m));
  }));
  return { ...r, name: "Levene's test", effect: undefined };
}

export interface ChiResult extends TestResult { expected: number[][]; residuals: number[][]; /** cells where fewer than 5 rows are expected */ thin: number }

export function chiSquare(table: number[][]): ChiResult {
  const rows = table.map((r) => sumOf(r));
  const cols = table[0].map((_, j) => table.reduce((s, r) => s + r[j], 0));
  const n = sumOf(rows);
  const expected = table.map((r, i) => r.map((_, j) => (rows[i] * cols[j]) / n));
  const once = rows.length === 2 && cols.length === 2 ? 0.5 : 0; // Yates's correction for a 2 × 2 table
  let [x, plain] = [0, 0];
  table.forEach((r, i) => r.forEach((v, j) => {
    const e = expected[i][j];
    if (!e) return;
    plain += (v - e) ** 2 / e;
    x += (Math.abs(v - e) - Math.min(once, Math.abs(v - e))) ** 2 / e;
  }));
  const df = (rows.length - 1) * (cols.length - 1);
  const least = Math.min(rows.length, cols.length) - 1;
  const v = least > 0 && n ? Math.sqrt(plain / (n * least)) : 0;
  return {
    name: "Chi-square test of independence", symbol: "χ²", value: x, df: `${df}`, p: df ? chiUpper(x, df) : 1, expected,
    // Standardised, so that about 95% lie between −2 and 2 when the columns are independent
    residuals: table.map((r, i) => r.map((o, j) => {
      const sd = Math.sqrt(expected[i][j] * (1 - rows[i] / n) * (1 - cols[j] / n));
      return sd > 0 ? (o - expected[i][j]) / sd : 0;
    })),
    thin: expected.flat().filter((e) => e < 5).length,
    effect: { name: "Cramér's V", value: v, size: sizeOf(v * Math.sqrt(Math.max(least, 1)), [0.1, 0.3, 0.5]) },
  };
}

/** Holm's correction for asking several questions at once */
export function holm(ps: number[]): number[] {
  const order = ps.map((_, i) => i).sort((a, b) => ps[a] - ps[b]);
  const out = new Array<number>(ps.length);
  let most = 0;
  order.forEach((i, k) => {
    most = Math.max(most, Math.min(ps[i] * (ps.length - k), 1));
    out[i] = most;
  });
  return out;
}

/** What a statistic might have been with another sample like this one: `times` samples drawn from the data itself */
export function bootstrap(groups: number[][], stat: (g: number[][]) => number, times = 2000, seed = 11): { values: number[]; range: [number, number] } {
  const random = seeded(seed);
  const values = Array.from({ length: times }, () => stat(groups.map((g) => Array.from({ length: g.length }, () => g[Math.floor(random() * g.length)]))));
  const list = sorted(values);
  return { values, range: [quantile(list, 0.025), quantile(list, 0.975)] };
}

/* ------------------------------------------------------------------ */
/* Which distribution fits?                                            */
/* ------------------------------------------------------------------ */

export interface Fit {
  id: string;
  name: string;
  params: [name: string, value: number][];
  aic: number;
  /** the widest gap between the data and the curve, from 0 to 1 */
  ks: number;
  pdf: number[];
}

const digamma = (x: number): number => {
  let s = 0;
  while (x < 6) s -= 1 / x++;
  const f = 1 / (x * x);
  return s + Math.log(x) - 0.5 / x - f * (1 / 12 - f * (1 / 120 - f * (1 / 252 - f / 240)));
};

/** Fits the common distributions by maximum likelihood; the best comes first. `grid` is where the curves are wanted. */
export function fitDistributions(values: Nums, grid: number[]): Fit[] {
  const x = sorted(finite(values));
  const n = x.length;
  if (n < 8 || x[0] === x[n - 1]) return [];
  const mean = meanOf(x);
  const sd = Math.sqrt(x.reduce((s, v) => s + (v - mean) ** 2, 0) / n);
  const [lo, hi] = [x[0], x[n - 1]];
  const fits: Fit[] = [];
  const add = (id: string, name: string, params: [string, number][], lnPdf: (v: number) => number, cdf: (v: number) => number) => {
    const ll = x.reduce((s, v) => s + lnPdf(v), 0);
    if (!Number.isFinite(ll)) return;
    let ks = 0;
    x.forEach((v, i) => {
      const c = cdf(v);
      ks = Math.max(ks, c - i / n, (i + 1) / n - c);
    });
    fits.push({ id, name, params, aic: 2 * params.length - 2 * ll, ks, pdf: grid.map((v) => Math.exp(lnPdf(v)) || 0) });
  };
  const HALF = 0.5 * Math.log(2 * Math.PI);
  add("normal", "Normal", [["μ", mean], ["σ", sd]], (v) => -0.5 * ((v - mean) / sd) ** 2 - Math.log(sd) - HALF, (v) => normalBelow((v - mean) / sd));
  add("uniform", "Uniform", [["a", lo], ["b", hi]], (v) => (v < lo || v > hi ? -Infinity : -Math.log(hi - lo)), (v) => (v - lo) / (hi - lo));
  {
    const m = quantile(x, 0.5);
    const b = x.reduce((s, v) => s + Math.abs(v - m), 0) / n;
    if (b > 0) add("laplace", "Laplace", [["μ", m], ["b", b]], (v) => -Math.abs(v - m) / b - Math.log(2 * b), (v) => (v < m ? 0.5 * Math.exp((v - m) / b) : 1 - 0.5 * Math.exp(-(v - m) / b)));
  }
  {
    // Logistic: the two equations of maximum likelihood, by Newton's method on each in turn
    let [m, s] = [quantile(x, 0.5), (sd * Math.sqrt(3)) / Math.PI];
    for (let i = 0; i < 200; i++) {
      let [f, slope, g, slopeG] = [0, 0, 0, 0];
      for (const v of x) {
        const z = (v - m) / s;
        const q = 1 / (1 + Math.exp(-z));
        f += q - 0.5;
        slope -= (q * (1 - q)) / s;
        g += z * (2 * q - 1) - 1;
        slopeG -= (z * (2 * q - 1) + 2 * z * z * q * (1 - q)) / s;
      }
      const dm = f / slope;
      const ds = Math.max(Math.min(g / slopeG, s * 0.5), -s * 0.5);
      m -= dm;
      s -= ds;
      if (Math.abs(dm) + Math.abs(ds) < 1e-10 * s) break;
    }
    const z = (v: number) => (v - m) / s;
    add("logistic", "Logistic", [["μ", m], ["s", s]], (v) => -Math.abs(z(v)) - Math.log(s) - 2 * Math.log1p(Math.exp(-Math.abs(z(v)))), (v) => 1 / (1 + Math.exp(-z(v))));
  }
  if (lo >= 0 && mean > 0) add("exponential", "Exponential", [["λ", 1 / mean]], (v) => (v < 0 ? -Infinity : -v / mean - Math.log(mean)), (v) => 1 - Math.exp(-v / mean));
  if (lo > 0) {
    const ln = x.map(Math.log);
    const m = meanOf(ln);
    const s = Math.sqrt(ln.reduce((t, v) => t + (v - m) ** 2, 0) / n);
    add("lognormal", "Log-normal", [["μ", m], ["σ", s]], (v) => (v <= 0 ? -Infinity : -0.5 * ((Math.log(v) - m) / s) ** 2 - Math.log(s * v) - HALF), (v) => normalBelow((Math.log(v) - m) / s));

    const gap = Math.log(mean) - m;
    let k = (3 - gap + Math.sqrt((gap - 3) ** 2 + 24 * gap)) / (12 * gap);
    for (let i = 0; i < 60; i++) {
      const step = (Math.log(k) - digamma(k) - gap) / (1 / k - (digamma(k * 1.0001) - digamma(k)) / (k * 0.0001));
      k = Math.max(k - step, k / 4);
      if (Math.abs(step) < 1e-9 * k) break;
    }
    const theta = mean / k;
    add("gamma", "Gamma", [["k", k], ["θ", theta]], (v) => (v <= 0 ? -Infinity : (k - 1) * Math.log(v) - v / theta - k * Math.log(theta) - lnGamma(k)), (v) => 1 - gammaUpper(k, v / theta));

    let c = 1.2 / (s || 1);
    const top = Math.log(hi);
    for (let i = 0; i < 100; i++) {
      let [a, b, d] = [0, 0, 0];
      for (const l of ln) {
        const e = Math.exp(c * (l - top));
        a += e;
        b += e * l;
        d += e * l * l;
      }
      const f = b / a - 1 / c - m;
      const step = f / (d / a - (b / a) ** 2 + 1 / (c * c));
      c = Math.max(c - step, c / 4);
      if (Math.abs(step) < 1e-10 * c) break;
    }
    const scale = hi * Math.pow(ln.reduce((t, l) => t + Math.exp(c * (l - top)), 0) / n, 1 / c);
    add("weibull", "Weibull", [["k", c], ["λ", scale]], (v) => (v <= 0 ? -Infinity : Math.log(c / scale) + (c - 1) * Math.log(v / scale) - (v / scale) ** c), (v) => 1 - Math.exp(-((v / scale) ** c)));
  }
  return fits.sort((a, b) => a.aic - b.aic);
}

/* ------------------------------------------------------------------ */
/* Every column against every other                                    */
/* ------------------------------------------------------------------ */

/** A column ready for analysis. A label column holds the number of its level, or -1 where it is empty. */
export type Field = { name: string; kind: "number"; values: Float64Array } | { name: string; kind: "label"; codes: Int32Array; levels: string[] };
export type LinkMode = "auto" | "spearman" | "distance" | "partial";
export interface Link { value: number; p: number; n: number; measure: string }
export interface Links { names: string[]; cells: (Link | null)[][]; /** how much of a number column the others already explain */ vif: { name: string; vif: number }[]; sampled: number | null }

/** How much of the spread of a number column lies between the groups, as a correlation from 0 to 1 */
function correlationRatio(values: Float64Array, codes: Int32Array, levels: number): Link {
  const sums = new Float64Array(levels);
  const counts = new Float64Array(levels);
  let [n, total] = [0, 0];
  for (let i = 0; i < values.length; i++) if (codes[i] >= 0 && Number.isFinite(values[i])) {
    sums[codes[i]] += values[i];
    counts[codes[i]]++;
    total += values[i];
    n++;
  }
  const mean = total / n;
  let [between, all, k] = [0, 0, 0];
  for (let g = 0; g < levels; g++) if (counts[g]) {
    between += counts[g] * (sums[g] / counts[g] - mean) ** 2;
    k++;
  }
  for (let i = 0; i < values.length; i++) if (codes[i] >= 0 && Number.isFinite(values[i])) all += (values[i] - mean) ** 2;
  if (!(all > 0) || k < 2 || n <= k) return { value: 0, p: 1, n, measure: "Correlation ratio η" };
  const f = between / (k - 1) / (Math.max(all - between, 0) / (n - k));
  return { value: Math.sqrt(Math.min(between / all, 1)), p: fUpper(f, k - 1, n - k), n, measure: "Correlation ratio η" };
}

/** Cramér's V with the bias of small tables taken out */
function cramer(a: Extract<Field, { kind: "label" }>, b: Extract<Field, { kind: "label" }>): Link {
  const table = Array.from({ length: a.levels.length }, () => new Array<number>(b.levels.length).fill(0));
  let n = 0;
  for (let i = 0; i < a.codes.length; i++) if (a.codes[i] >= 0 && b.codes[i] >= 0) {
    table[a.codes[i]][b.codes[i]]++;
    n++;
  }
  const rows = table.filter((r) => r.some(Boolean));
  const used = b.levels.map((_, j) => j).filter((j) => rows.some((r) => r[j]));
  const [r, c] = [rows.length, used.length];
  if (r < 2 || c < 2) return { value: 0, p: 1, n, measure: "Cramér's V" };
  const rowSums = rows.map((row) => sumOf(row));
  let x = 0;
  for (const j of used) {
    const col = rows.reduce((s, row) => s + row[j], 0);
    rows.forEach((row, i) => (x += (row[j] - (rowSums[i] * col) / n) ** 2 / ((rowSums[i] * col) / n)));
  }
  const phi = Math.max(x / n - ((r - 1) * (c - 1)) / (n - 1), 0);
  const [rr, cc] = [r - (r - 1) ** 2 / (n - 1), c - (c - 1) ** 2 / (n - 1)];
  const least = Math.min(rr, cc) - 1;
  return { value: least > 0 ? Math.min(Math.sqrt(phi / least), 1) : 0, p: chiUpper(x, (r - 1) * (c - 1)), n, measure: "Cramér's V" };
}

export function linksOf(fields: Field[], mode: LinkMode): Links {
  const used = mode === "auto" ? fields : fields.filter((f) => f.kind === "number");
  const names = used.map((f) => f.name);
  const cells: (Link | null)[][] = used.map(() => new Array<Link | null>(used.length).fill(null));
  const numbers = fields.filter((f): f is Extract<Field, { kind: "number" }> => f.kind === "number");

  // The rows that are full in every number column serve for the measures that look at all columns together
  const length = numbers[0]?.values.length ?? 0;
  const whole: number[] = [];
  for (let i = 0; i < length; i++) if (numbers.every((f) => Number.isFinite(f.values[i]))) whole.push(i);
  const varied = numbers.filter((f) => sdOf(whole.map((i) => f.values[i])) > 0);
  const inverse = varied.length > 1 && whole.length > varied.length + 2
    ? invert(varied.map((a) => varied.map((b) => (a === b ? 1 : pearson(whole.map((i) => a.values[i]), whole.map((i) => b.values[i]))))))
    : null;
  const vif = varied.length > 1 ? varied.map((f, i) => ({ name: f.name, vif: inverse ? Math.max(inverse[i][i], 1) : Infinity })) : [];

  const few = mode === "distance" ? sampleIndex(length, 400) : null;
  for (let i = 0; i < used.length; i++) for (let j = i + 1; j < used.length; j++) {
    const [a, b] = [used[i], used[j]];
    let link: Link | null = null;
    if (a.kind === "number" && b.kind === "number") {
      if (mode === "partial") {
        const [p, q] = [varied.indexOf(a), varied.indexOf(b)];
        if (inverse && p >= 0 && q >= 0) {
          const r = -inverse[p][q] / Math.sqrt(inverse[p][p] * inverse[q][q]);
          link = { value: r, p: correlationP(r, whole.length - varied.length + 2), n: whole.length, measure: "Partial correlation" };
        }
      } else if (few) {
        const [x, y] = paired(few.map((k) => a.values[k]), few.map((k) => b.values[k]));
        const r = x.length > 4 ? distanceCorrelation(x, y) : 0;
        // Its p-value needs thousands of shuffles, so none is given
        link = { value: r, p: NaN, n: x.length, measure: "Distance correlation" };
      } else {
        const [x, y] = paired(a.values, b.values);
        const r = x.length < 3 ? 0 : mode === "spearman" ? pearson(ranksOf(x).ranks, ranksOf(y).ranks) : pearson(x, y);
        link = { value: r, p: correlationP(r, x.length), n: x.length, measure: mode === "spearman" ? "Spearman ρ" : "Pearson r" };
      }
    } else if (a.kind === "label" && b.kind === "label") link = cramer(a, b);
    else {
      const num = (a.kind === "number" ? a : b) as Extract<Field, { kind: "number" }>;
      const lab = (a.kind === "label" ? a : b) as Extract<Field, { kind: "label" }>;
      link = correlationRatio(num.values, lab.codes, lab.levels.length);
    }
    cells[i][j] = cells[j][i] = link;
  }
  return { names, cells, vif, sampled: few && length > 400 ? 400 : null };
}

/* ------------------------------------------------------------------ */
/* A curve through a cloud of points                                   */
/* ------------------------------------------------------------------ */

/** Local straight lines (LOWESS): follows a bend that one straight line would miss */
export function lowess(x: number[], y: number[], points = 60, share = 0.4): { x: number[]; y: number[] } {
  const order = x.map((_, i) => i).sort((a, b) => x[a] - x[b]);
  const pick = order.length > 1500 ? sampleIndex(order.length, 1500).map((i) => order[i]) : order;
  const [xs, ys] = [pick.map((i) => x[i]), pick.map((i) => y[i])];
  const n = xs.length;
  if (n < 6 || xs[0] === xs[n - 1]) return { x: [], y: [] };
  const near = Math.max(Math.ceil(share * n), 4);
  const at = Array.from({ length: points }, (_, i) => xs[0] + ((xs[n - 1] - xs[0]) * i) / (points - 1));
  const out = at.map((t) => {
    const reach = sorted(xs.map((v) => Math.abs(v - t)))[near - 1] || 1e-12;
    let [w, wx, wy, wxx, wxy] = [0, 0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const u = Math.abs(xs[i] - t) / reach;
      if (u >= 1) continue;
      const k = (1 - u ** 3) ** 3;
      const d = xs[i] - t;
      w += k;
      wx += k * d;
      wy += k * ys[i];
      wxx += k * d * d;
      wxy += k * d * ys[i];
    }
    const det = w * wxx - wx * wx;
    return Math.abs(det) > 1e-12 * w * wxx ? (wxx * wy - wx * wxy) / det : w ? wy / w : NaN;
  });
  return { x: at, y: out };
}

/** The straight line of least squares, with the 95% band its mean lies in */
export function lineFit(x: number[], y: number[], points = 50) {
  const n = x.length;
  const mx = meanOf(x);
  const my = meanOf(y);
  let [sxx, sxy, syy] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    sxx += (x[i] - mx) ** 2;
    sxy += (x[i] - mx) * (y[i] - my);
    syy += (y[i] - my) ** 2;
  }
  if (n < 3 || !(sxx > 0)) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const s = Math.sqrt(Math.max(syy - slope * sxy, 0) / (n - 2));
  const t = tReach(0.95, n - 2);
  const list = sorted(x);
  const at = Array.from({ length: points }, (_, i) => list[0] + ((list[n - 1] - list[0]) * i) / (points - 1));
  const mid = at.map((v) => intercept + slope * v);
  const reach = at.map((v) => t * s * Math.sqrt(1 / n + (v - mx) ** 2 / sxx));
  return { slope, intercept, r2: syy > 0 ? (sxy * sxy) / (sxx * syy) : 0, x: at, y: mid, low: mid.map((v, i) => v - reach[i]), high: mid.map((v, i) => v + reach[i]) };
}
