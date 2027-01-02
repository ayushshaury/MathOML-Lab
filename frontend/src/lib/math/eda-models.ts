/**
 * Predicting one column from the others: linear and logistic regression, decision trees, random forests and gradient
 * boosting, compared by cross-validation and explained by permutation importance, partial dependence and Shapley values.
 */
import { fUpper, invert, meanOf, normalUpper, quantile, sampleIndex, sdOf, seeded, sorted, tReach, tTwoSided, type Field } from "./eda-stats";

/* ------------------------------------------------------------------ */
/* Features                                                            */
/* ------------------------------------------------------------------ */

/** One numeric input of a model. Labels give one 0/1 feature for each of their levels. */
export interface Feature { name: string; from: string; level?: string; values: Float64Array }

function featuresOf(fields: Field[], index: number[]): Feature[] {
  return fields.flatMap((f): Feature[] => {
    if (f.kind === "number") {
      const values = Float64Array.from(index, (i) => f.values[i]);
      const fill = quantile(sorted(values.filter(Number.isFinite)), 0.5);
      return sdOf(values.map((v) => (Number.isFinite(v) ? v : fill))) > 0 ? [{ name: f.name, from: f.name, values: values.map((v) => (Number.isFinite(v) ? v : fill)) }] : [];
    }
    const counts = f.levels.map((_, k) => index.reduce((s, i) => s + (f.codes[i] === k ? 1 : 0), 0));
    const used = counts.map((n, k) => ({ n, k })).filter((c) => c.n > 0).sort((a, b) => b.n - a.n);
    if (used.length < 2) return [];
    // The most common level is the one the others are compared with
    return used.slice(1, 13).map(({ k }) => ({ name: `${f.name} = ${f.levels[k]}`, from: f.name, level: f.levels[k], values: Float64Array.from(index, (i) => (f.codes[i] === k ? 1 : 0)) }));
  });
}

/* ------------------------------------------------------------------ */
/* Trees                                                               */
/* ------------------------------------------------------------------ */

const BINS = 48;

interface Binned { bins: Uint8Array[]; /** a value goes left of edge b when it is at most edges[b] */ edges: number[][] }

function binned(features: Feature[]): Binned {
  const edges = features.map((f) => {
    const list = sorted(f.values);
    const own = [...new Set(list)];
    if (own.length <= BINS) return own.slice(0, -1).map((v, i) => (v + own[i + 1]) / 2);
    return [...new Set(Array.from({ length: BINS - 1 }, (_, i) => quantile(list, (i + 1) / BINS)))];
  });
  return { edges, bins: features.map((f, j) => Uint8Array.from(f.values, (v) => binOf(edges[j], v))) };
}

function binOf(edges: number[], v: number): number {
  let [lo, hi] = [0, edges.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (v <= edges[mid]) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

interface Tree { feature: number[]; bin: number[]; /** the same cut as a value of the feature */ at: number[]; left: number[]; right: number[]; value: number[][]; n: number[]; gain: number[] }

interface TreeOptions { depth: number; leaf: number; /** features tried at each split */ tries?: number; random?: () => number; /** holds back leaves with little behind them */ calm?: number }

/**
 * One tree for any number of outputs. With `goal` the values themselves, splits lower the variance; with a 0/1 output for
 * each class that is the Gini rule; with gradients and curvatures it is a step of boosting.
 */
function growTree({ bins, edges }: Binned, goal: Float64Array[], weight: Float64Array, rows: number[], { depth, leaf, tries, random, calm = 0 }: TreeOptions): Tree {
  const tree: Tree = { feature: [], bin: [], at: [], left: [], right: [], value: [], n: [], gain: [] };
  const K = goal.length;
  const P = bins.length;
  const sums = new Float64Array(BINS * K);
  const weights = new Float64Array(BINS);
  const counts = new Int32Array(BINS);
  const grow = (list: number[], level: number): number => {
    const id = tree.feature.length;
    const total = new Float64Array(K);
    let w = 0;
    for (const i of list) {
      w += weight[i];
      for (let k = 0; k < K; k++) total[k] += goal[k][i];
    }
    tree.feature.push(-1);
    tree.bin.push(0);
    tree.at.push(0);
    tree.left.push(-1);
    tree.right.push(-1);
    tree.n.push(list.length);
    tree.gain.push(0);
    tree.value.push(Array.from(total, (t) => t / (w + calm || 1)));
    if (level >= depth || list.length < 2 * leaf) return id;
    let base = 0;
    for (let k = 0; k < K; k++) base += total[k] ** 2 / (w + calm || 1);
    let [best, at, cut] = [1e-9 * Math.max(Math.abs(base), 1e-12), -1, 0];
    const pool = tries && random && tries < P ? pickSome(P, tries, random) : null;
    for (let q = 0; q < (pool ? pool.length : P); q++) {
      const j = pool ? pool[q] : q;
      const last = edges[j].length;
      if (!last) continue;
      sums.fill(0, 0, (last + 1) * K);
      weights.fill(0, 0, last + 1);
      counts.fill(0, 0, last + 1);
      const b = bins[j];
      for (const i of list) {
        const s = b[i];
        weights[s] += weight[i];
        counts[s]++;
        for (let k = 0; k < K; k++) sums[s * K + k] += goal[k][i];
      }
      const left = new Float64Array(K);
      let [lw, ln] = [0, 0];
      for (let s = 0; s < last; s++) {
        lw += weights[s];
        ln += counts[s];
        for (let k = 0; k < K; k++) left[k] += sums[s * K + k];
        if (ln < leaf) continue;
        if (list.length - ln < leaf) break;
        if (!counts[s]) continue;
        let gain = -base;
        for (let k = 0; k < K; k++) gain += left[k] ** 2 / (lw + calm || 1) + (total[k] - left[k]) ** 2 / (w - lw + calm || 1);
        if (gain > best) [best, at, cut] = [gain, j, s];
      }
    }
    if (at < 0) return id;
    const low: number[] = [];
    const high: number[] = [];
    for (const i of list) (bins[at][i] <= cut ? low : high).push(i);
    tree.feature[id] = at;
    tree.bin[id] = cut;
    tree.at[id] = edges[at][cut];
    tree.gain[id] = best;
    tree.left[id] = grow(low, level + 1);
    tree.right[id] = grow(high, level + 1);
    return id;
  };
  grow(rows, 0);
  return tree;
}

function pickSome(n: number, count: number, random: () => number): number[] {
  const all = Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(random() * (n - i));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.slice(0, count);
}

/** One row: the value of every feature */
type Ask = Float64Array;

/** A finished tree in flat arrays, which are several times faster to walk through */
interface Flat { feature: Int32Array; at: Float64Array; left: Int32Array; right: Int32Array; value: number[][] }
const flat = (t: Tree): Flat => ({ feature: Int32Array.from(t.feature), at: Float64Array.from(t.at), left: Int32Array.from(t.left), right: Int32Array.from(t.right), value: t.value });

function leafOf({ feature, at, left, right, value }: Flat, x: Ask): number[] {
  let node = 0;
  for (let j = feature[0]; j >= 0; j = feature[node]) node = x[j] <= at[node] ? left[node] : right[node];
  return value[node];
}

/** The features turned on their side: one list of values for each row */
const rowsOf = (features: Feature[], n: number): Ask[] => Array.from({ length: n }, (_, i) => Float64Array.from(features, (f) => f.values[i]));

/* ------------------------------------------------------------------ */
/* Models                                                              */
/* ------------------------------------------------------------------ */

export const MODELS = {
  linear: { name: "Linear model", classes: "Logistic regression", note: "Straight-line effects that add up" },
  tree: { name: "Decision tree", classes: "Decision tree", note: "A chain of yes/no questions" },
  forest: { name: "Random forest", classes: "Random forest", note: "The average of 100 varied trees" },
  boost: { name: "Gradient boosting", classes: "Gradient boosting", note: "Trees that each correct the last" },
  baseline: { name: "Baseline", classes: "Baseline", note: "Always the average, or the usual share of each class" },
} as const;
export type ModelId = keyof typeof MODELS;

/** One number for a regression, or the chance of each class */
type Predict = (x: Ask) => number[];

interface Task { kind: "number" | "class"; classes: number; /** the target: a number, or the number of a class */ y: Float64Array }

const softmax = (v: number[]): number[] => {
  const top = Math.max(...v);
  const e = v.map((x) => Math.exp(x - top));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
};
const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));

/** Solves a·x = b for a symmetric matrix by Gaussian elimination */
function solveFor(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    [m[c], m[best]] = [m[best], m[c]];
    if (Math.abs(m[c][c]) < 1e-12) continue;
    for (let r = c + 1; r < n; r++) {
      const f = m[r][c] / m[c][c];
      if (f) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let c = n - 1; c >= 0; c--) {
    if (Math.abs(m[c][c]) < 1e-12) continue;
    let s = m[c][n];
    for (let k = c + 1; k < n; k++) s -= m[c][k] * x[k];
    x[c] = s / m[c][c];
  }
  return x;
}

/** The features of some rows on one scale, with a 1 at the end for the constant */
function standard(features: Feature[], rows: number[]) {
  const P = features.length;
  const centre = features.map((f) => rows.reduce((s, i) => s + f.values[i], 0) / rows.length);
  const scale = features.map((f, j) => Math.sqrt(rows.reduce((s, i) => s + (f.values[i] - centre[j]) ** 2, 0) / rows.length) || 1);
  const z = rows.map((i) => Float64Array.from({ length: P + 1 }, (_, j) => (j === P ? 1 : (features[j].values[i] - centre[j]) / scale[j])));
  return { P, centre, scale, z };
}

/** XᵀWX and Xᵀg, with a penalty on every weight but the constant */
function normalEquations(z: Float64Array[], weight: (r: number) => number, goal: (r: number) => number, penalty: number, w?: number[]) {
  const n = z[0].length;
  const a = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const b = new Array<number>(n).fill(0);
  z.forEach((x, r) => {
    const k = weight(r);
    const g = goal(r);
    for (let i = 0; i < n; i++) {
      b[i] += x[i] * g;
      const xi = x[i] * k;
      if (xi) for (let j = i; j < n; j++) a[i][j] += xi * x[j];
    }
  });
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) a[i][j] = a[j][i];
    if (i < n - 1) {
      a[i][i] += penalty;
      if (w) b[i] -= penalty * w[i];
    }
  }
  return { a, b };
}

/** Logistic regression by Newton's method. Gives the weights and the curvature at the end. */
function logistic(z: Float64Array[], hit: (r: number) => boolean, penalty: number): { w: number[]; a: number[][] } {
  const w = new Array<number>(z[0].length).fill(0);
  let a: number[][] = [];
  for (let round = 0; round < 40; round++) {
    const p = z.map((x) => {
      let s = 0;
      for (let j = 0; j < w.length; j++) s += w[j] * x[j];
      return sigmoid(s);
    });
    const e = normalEquations(z, (r) => Math.max(p[r] * (1 - p[r]), 1e-9), (r) => (hit(r) ? 1 : 0) - p[r], penalty, w);
    a = e.a;
    const step = solveFor(e.a, e.b);
    const most = Math.max(...step.map(Math.abs));
    const calm = most > 5 ? 5 / most : 1;
    step.forEach((d, j) => (w[j] += d * calm));
    if (most < 1e-8) break;
  }
  return { w, a };
}

function fitLinear(features: Feature[], task: Task, rows: number[]): Predict {
  const { P, centre, scale, z } = standard(features, rows);
  const line = (w: number[], x: Ask) => {
    let s = w[P];
    for (let j = 0; j < P; j++) if (w[j]) s += (w[j] * (x[j] - centre[j])) / scale[j];
    return s;
  };
  if (task.kind === "number") {
    // A trace of ridge, so that features that repeat each other do no harm
    const { a, b } = normalEquations(z, () => 1, (r) => task.y[rows[r]], 1e-6 * rows.length);
    const w = solveFor(a, b);
    return (x) => [line(w, x)];
  }
  if (task.classes === 2) {
    const { w } = logistic(z, (r) => task.y[rows[r]] === 1, 1);
    return (x) => {
      const p = sigmoid(line(w, x));
      return [1 - p, p];
    };
  }
  // Several classes: each against the rest
  const all = Array.from({ length: task.classes }, (_, c) => logistic(z, (r) => task.y[rows[r]] === c, 1).w);
  return (x) => {
    const p = all.map((w) => sigmoid(line(w, x)));
    const s = p.reduce((u, v) => u + v, 0) || 1;
    return p.map((v) => v / s);
  };
}

const goalsOf = (task: Task): Float64Array[] => (task.kind === "number" ? [task.y] : Array.from({ length: task.classes }, (_, c) => task.y.map((v) => (v === c ? 1 : 0))));

function fitForest(features: Feature[], b: Binned, task: Task, rows: number[], trees = 100): Predict {
  const random = seeded(23);
  const goals = goalsOf(task);
  const P = features.length;
  const tries = task.kind === "number" ? Math.max(Math.ceil(P / 3), 1) : Math.max(Math.round(Math.sqrt(P)), 1);
  const all = Array.from({ length: trees }, () => {
    const weight = new Float64Array(task.y.length);
    for (let i = 0; i < rows.length; i++) weight[rows[Math.floor(random() * rows.length)]]++;
    const list = rows.filter((i) => weight[i] > 0);
    return flat(growTree(b, goals.map((g) => g.map((v, i) => v * weight[i])), weight, list, { depth: 12, leaf: task.kind === "number" ? 3 : 1, tries, random }));
  });
  return (x) => {
    const out = new Array<number>(goals.length).fill(0);
    for (const t of all) {
      const v = leafOf(t, x);
      for (let k = 0; k < out.length; k++) out[k] += v[k] / trees;
    }
    return out;
  };
}

function fitBoost(x: Ask[], b: Binned, task: Task, rows: number[], rounds = task.kind === "class" && task.classes > 3 ? 50 : 90): Predict {
  const random = seeded(29);
  const n = task.y.length;
  const RATE = 0.1;
  const one = task.kind === "number" || task.classes === 2;
  const K = one ? 1 : task.classes;
  const goals = task.kind === "number" ? [task.y] : one ? [task.y.map((v) => (v === 1 ? 1 : 0))] : goalsOf(task);
  const start = goals.map((g) => {
    const m = rows.reduce((s, i) => s + g[i], 0) / rows.length;
    const p = Math.min(Math.max(m, 1e-4), 1 - 1e-4);
    return task.kind === "number" ? m : one ? Math.log(p / (1 - p)) : Math.log(p);
  });
  const now = start.map((s) => new Float64Array(n).fill(s));
  const all: Flat[][] = [];
  for (let round = 0; round < rounds; round++) {
    const some = rows.length > 60 ? rows.filter(() => random() < 0.8) : rows;
    const chance = one ? null : rows.reduce((m, i) => m.set(i, softmax(now.map((v) => v[i]))), new Map<number, number[]>());
    all.push(goals.map((g, k) => {
      const gradient = new Float64Array(n);
      const curve = new Float64Array(n);
      for (const i of rows) {
        const p = task.kind === "number" ? now[0][i] : one ? sigmoid(now[0][i]) : chance!.get(i)![k];
        gradient[i] = g[i] - p;
        curve[i] = task.kind === "number" ? 1 : Math.max(p * (1 - p), 1e-6);
      }
      const t = flat(growTree(b, [gradient], curve, some, { depth: 4, leaf: Math.max(Math.min(5, Math.floor(rows.length / 20)), 1), calm: 1 }));
      for (const i of rows) now[k][i] += RATE * leafOf(t, x[i])[0];
      return t;
    }));
  }
  const sum = (row: Ask, k: number) => {
    let s = start[k];
    for (const r of all) s += RATE * leafOf(r[k], row)[0];
    return s;
  };
  if (task.kind === "number") return (x) => [sum(x, 0)];
  if (one) return (x) => {
    const p = sigmoid(sum(x, 0));
    return [1 - p, p];
  };
  return (x) => softmax(Array.from({ length: K }, (_, k) => sum(x, k)));
}

function train(id: ModelId, features: Feature[], x: Ask[], b: Binned, task: Task, rows: number[]): Predict {
  const goals = goalsOf(task);
  if (id === "linear") return fitLinear(features, task, rows);
  if (id === "forest") return fitForest(features, b, task, rows);
  if (id === "boost") return fitBoost(x, b, task, rows);
  if (id === "tree") {
    const t = flat(growTree(b, goals, new Float64Array(task.y.length).fill(1), rows, { depth: 5, leaf: Math.max(Math.floor(rows.length * 0.02), 3) }));
    return (row) => leafOf(t, row);
  }
  const usual = goals.map((g) => rows.reduce((s, i) => s + g[i], 0) / rows.length);
  return () => usual;
}

/* ------------------------------------------------------------------ */
/* How good is it?                                                     */
/* ------------------------------------------------------------------ */

/** Area under the ROC curve: how often a row of the class gets a higher score than a row outside it */
export function aucOf(score: number[], hit: boolean[]): number {
  const order = score.map((_, i) => i).sort((a, b) => score[a] - score[b]);
  let [sum, yes] = [0, 0];
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && score[order[j + 1]] === score[order[i]]) j++;
    for (let k = i; k <= j; k++) if (hit[order[k]]) {
      sum += (i + j) / 2 + 1;
      yes++;
    }
    i = j + 1;
  }
  const no = score.length - yes;
  return yes && no ? (sum - (yes * (yes + 1)) / 2) / (yes * no) : NaN;
}

export type Metrics = Record<string, number>;

function measure(task: Task, truth: number[], said: number[][]): Metrics {
  const n = truth.length;
  if (task.kind === "number") {
    const mean = meanOf(truth);
    let [e2, e1, all] = [0, 0, 0];
    truth.forEach((t, i) => {
      e2 += (t - said[i][0]) ** 2;
      e1 += Math.abs(t - said[i][0]);
      all += (t - mean) ** 2;
    });
    return { "R²": all > 0 ? 1 - e2 / all : 0, RMSE: Math.sqrt(e2 / n), MAE: e1 / n };
  }
  const pick = said.map((p) => p.indexOf(Math.max(...p)));
  const f1: number[] = [];
  const aucs: number[] = [];
  for (let c = 0; c < task.classes; c++) {
    let [tp, fp, fn] = [0, 0, 0];
    truth.forEach((t, i) => {
      if (pick[i] === c && t === c) tp++;
      else if (pick[i] === c) fp++;
      else if (t === c) fn++;
    });
    if (tp + fn) f1.push((2 * tp) / (2 * tp + fp + fn));
    const a = aucOf(said.map((p) => p[c]), truth.map((t) => t === c));
    if (Number.isFinite(a)) aucs.push(a);
  }
  return {
    Accuracy: truth.reduce((s, t, i) => s + (pick[i] === t ? 1 : 0), 0) / n,
    F1: meanOf(f1), AUC: aucs.length ? meanOf(aucs) : NaN,
    "Log loss": -truth.reduce((s, t, i) => s + Math.log(Math.min(Math.max(said[i][t], 1e-12), 1)), 0) / n,
  };
}
export const MAIN = { number: "R²", class: "AUC" } as const;

/** Shares the rows out over the folds, with each class spread evenly */
function foldsOf(task: Task, count: number): number[][] {
  const random = seeded(41);
  const folds: number[][] = Array.from({ length: count }, () => []);
  const groups = task.kind === "class" ? Array.from({ length: task.classes }, (_, c) => Array.from(task.y.keys()).filter((i) => task.y[i] === c)) : [Array.from(task.y.keys())];
  let at = 0;
  for (const g of groups) {
    for (let i = g.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [g[i], g[j]] = [g[j], g[i]];
    }
    for (const i of g) folds[at++ % count].push(i);
  }
  return folds;
}

/* ------------------------------------------------------------------ */
/* Setting up                                                          */
/* ------------------------------------------------------------------ */

export const MODEL_ROWS = 4000;
export const MOST_CLASSES = 10;

interface Ready { task: Task; features: Feature[]; x: Ask[]; bins: Binned; names: string[]; index: number[]; all: number }

function prepare(fields: Field[], target: string): Ready {
  const goal = fields.find((f) => f.name === target);
  if (!goal) throw new Error("Choose a column to predict.");
  const kind = goal.kind === "label" ? "class" : "number";
  const known: number[] = [];
  const length = goal.kind === "label" ? goal.codes.length : goal.values.length;
  for (let i = 0; i < length; i++) if (goal.kind === "label" ? goal.codes[i] >= 0 : Number.isFinite(goal.values[i])) known.push(i);
  let index = sampleIndex(known.length, MODEL_ROWS).map((i) => known[i]);
  let names: string[] = [];
  let y: Float64Array;
  if (goal.kind === "label") {
    const counts = goal.levels.map((name, k) => ({ name, k, n: index.reduce((s, i) => s + (goal.codes[i] === k ? 1 : 0), 0) })).filter((c) => c.n >= 5);
    if (counts.length < 2) throw new Error(`"${target}" needs at least two classes with five rows each.`);
    if (counts.length > MOST_CLASSES) throw new Error(`"${target}" has ${counts.length} classes. ${MOST_CLASSES} is the most that can be predicted here.`);
    const of = new Map(counts.map((c, i) => [c.k, i]));
    index = index.filter((i) => of.has(goal.codes[i]));
    names = counts.map((c) => c.name);
    y = Float64Array.from(index, (i) => of.get(goal.codes[i])!);
  } else y = Float64Array.from(index, (i) => goal.values[i]);
  if (index.length < 20) throw new Error("At least 20 rows with a known target are needed.");
  if (kind === "number" && !(sdOf(y) > 0)) throw new Error(`Every value of "${target}" is the same.`);
  const features = featuresOf(fields.filter((f) => f.name !== target), index);
  if (!features.length) throw new Error("Choose at least one other column to predict from.");
  return { task: { kind, classes: names.length, y }, features, x: rowsOf(features, index.length), bins: binned(features), names, index, all: known.length };
}

/* ------------------------------------------------------------------ */
/* Comparing models                                                    */
/* ------------------------------------------------------------------ */

export interface Scored { id: ModelId; main: number; sd: number; metrics: Metrics; /** one prediction for each row, made by a model that had not seen it */ said: number[][] }
export interface Comparison { kind: Task["kind"]; names: string[]; truth: number[]; /** row numbers in the data */ rows: number[]; all: number; folds: number; board: Scored[] }

export function compareModels(fields: Field[], target: string): Comparison {
  const { task, features, x, bins, names, index, all } = prepare(fields, target);
  const folds = foldsOf(task, index.length < 50 ? 4 : 5);
  const truth = Array.from(task.y);
  const board = (Object.keys(MODELS) as ModelId[]).map((id): Scored => {
    const said: number[][] = new Array(index.length);
    const each = folds.map((test, f) => {
      const predict = train(id, features, x, bins, task, folds.flatMap((g, k) => (k === f ? [] : g)));
      for (const i of test) said[i] = predict(x[i]);
      return measure(task, test.map((i) => truth[i]), test.map((i) => said[i]))[MAIN[task.kind]];
    }).filter(Number.isFinite);
    return { id, main: meanOf(each), sd: sdOf(each), metrics: measure(task, truth, said), said };
  });
  return { kind: task.kind, names, truth, rows: index, all, folds: folds.length, board: board.sort((a, b) => b.main - a.main) };
}

/* ------------------------------------------------------------------ */
/* Explaining one                                                      */
/* ------------------------------------------------------------------ */

export interface Effect { from: string; /** the values or levels it is worked out at */ at: (number | string)[]; mean: number[]; /** the same for single rows */ each: number[][] }
export interface Coefficient { name: string; value: number; se: number; stat: number; p: number; range: [number, number] }
export interface ShownTree { id: number; test: string | null; n: number; share: number; value: number[]; yes: ShownTree | null; no: ShownTree | null }

export interface Explanation {
  kind: Task["kind"];
  names: string[];
  /** the class that effects and Shapley values are about; null for a regression */
  about: number | null;
  /** how much worse the model gets on rows it has not seen when one column is shuffled */
  importance: { from: string; drop: number; sd: number }[];
  effects: Effect[];
  shap: { from: string[]; base: number; rows: { row: number; said: number; parts: number[]; /** where its value lies in the column, 0 to 1; NaN for labels */ high: number[]; values: string[] }[] };
  tree: ShownTree;
  table: { rows: Coefficient[]; r2: number | null; adjusted: number | null; f: number | null; p: number | null; /** the coefficients are logarithms of odds ratios */ odds: boolean } | null;
}

export function explainModel(fields: Field[], target: string, id: ModelId, about?: number): Explanation {
  const { task, features, x, bins, names, index } = prepare(fields, target);
  const n = index.length;
  const k = task.kind === "class" ? Math.min(about ?? (task.classes === 2 ? 1 : 0), task.classes - 1) : 0;
  const columns = [...new Set(features.map((f) => f.from))];
  const own = columns.map((c) => features.map((f, j) => (f.from === c ? j : -1)).filter((j) => j >= 0));
  const random = seeded(53);

  /* Importance, on a quarter of the rows that is held back */
  const [test, ...rest] = foldsOf(task, 4);
  const held = train(id, features, x, bins, task, rest.flat());
  const truth = test.map((i) => task.y[i]);
  const score = (said: number[][]) => {
    const m = measure(task, truth, said);
    return task.kind === "number" ? m["R²"] : -m["Log loss"];
  };
  const whole = score(test.map((i) => held(x[i])));
  const importance = columns.map((from, c) => {
    const drops = Array.from({ length: 5 }, () => {
      const mixed = test.slice();
      for (let i = mixed.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
      }
      return whole - score(test.map((i, t) => {
        const row = x[i].slice();
        for (const j of own[c]) row[j] = x[mixed[t]][j];
        return held(row);
      }));
    });
    return { from, drop: meanOf(drops), sd: sdOf(drops) };
  }).sort((a, b) => b.drop - a.drop);

  /* Effects and Shapley values, for the model that has learned from every row */
  const all = Array.from({ length: n }, (_, i) => i);
  const predict = train(id, features, x, bins, task, all);
  const say = (row: Ask) => predict(row)[k];
  const some = sampleIndex(n, 120, 5);
  const effects = importance.slice(0, 6).map(({ from }): Effect => {
    const mine = own[columns.indexOf(from)];
    const field = fields.find((f) => f.name === from)!;
    if (field.kind === "number") {
      const list = sorted(features[mine[0]].values);
      const distinct = [...new Set(list)];
      const at = distinct.length <= 24 ? distinct : Array.from({ length: 24 }, (_, i) => quantile(list, 0.02) + ((quantile(list, 0.98) - quantile(list, 0.02)) * i) / 23);
      const each = some.map((i) => at.map((v) => {
        const row = x[i].slice();
        row[mine[0]] = v;
        return say(row);
      }));
      return { from, at, mean: at.map((_, g) => meanOf(each.map((e) => e[g]))), each: each.slice(0, 30) };
    }
    const shown = mine.map((j) => features[j].level!);
    const common = field.levels.find((l, c) => !shown.includes(l) && index.some((i) => field.codes[i] === c));
    const levels = [...(common ? [common] : []), ...shown];
    const each = some.map((i) => levels.map((l) => {
      const row = x[i].slice();
      for (const j of mine) row[j] = features[j].level === l ? 1 : 0;
      return say(row);
    }));
    return { from, at: levels, mean: levels.map((_, g) => meanOf(each.map((e) => e[g]))), each: [] };
  });

  // Shapley values by sampling: columns join in random order, and each gets the change it brings on average
  const shown = sampleIndex(n, 90, 9);
  const back = sampleIndex(n, 100, 13);
  const starts = new Map(back.map((i) => [i, say(x[i])]));
  const base = meanOf([...starts.values()]);
  const sortedOf = columns.map((c) => {
    const f = fields.find((g) => g.name === c)!;
    return f.kind === "number" ? sorted(features[own[columns.indexOf(c)][0]].values) : null;
  });
  const ROUNDS = Math.max(Math.min(Math.floor(260 / columns.length), 40), 12);
  const rowsOut = shown.map((i) => {
    const parts = new Array<number>(columns.length).fill(0);
    const said = say(x[i]);
    for (let r = 0; r < ROUNDS; r++) {
      const other = back[Math.floor(random() * back.length)];
      const order = pickSome(columns.length, columns.length, random);
      // The same order backwards cancels much of the chance in it
      for (const way of [order, order.slice().reverse()]) {
        const row = x[other].slice();
        let before = starts.get(other)!;
        for (const c of way) {
          for (const j of own[c]) row[j] = x[i][j];
          const now = say(row);
          parts[c] += (now - before) / (2 * ROUNDS);
          before = now;
        }
      }
    }
    // What sampling leaves over is shared out, so the parts add up to the prediction exactly
    const over = said - base - parts.reduce((s, v) => s + v, 0);
    const weight = parts.reduce((s, v) => s + Math.abs(v), 0);
    return {
      row: index[i], said,
      parts: parts.map((v) => v + (weight > 0 ? (over * Math.abs(v)) / weight : over / parts.length)),
      high: columns.map((_, c) => {
        const list = sortedOf[c];
        if (!list) return NaN;
        const v = features[own[c][0]].values[i];
        const [lo, hi] = [quantile(list, 0.05), quantile(list, 0.95)];
        return hi > lo ? Math.min(Math.max((v - lo) / (hi - lo), 0), 1) : 0.5;
      }),
      values: columns.map((c) => {
        const f = fields.find((g) => g.name === c)!;
        const v = f.kind === "number" ? f.values[index[i]] : f.codes[index[i]];
        return f.kind === "number" ? (Number.isFinite(v) ? String(+v.toPrecision(4)) : "missing") : v < 0 ? "missing" : f.levels[v];
      }),
    };
  });

  /* A small tree that can be read from top to bottom */
  const small = growTree(bins, goalsOf(task), new Float64Array(n).fill(1), all, { depth: 3, leaf: Math.max(Math.floor(n * 0.03), 3) });
  const readable = (at: number): ShownTree => {
    const j = small.feature[at];
    const f = features[j];
    return {
      id: at, n: small.n[at], share: small.n[at] / n, value: small.value[at],
      test: j < 0 ? null : f.level !== undefined ? `${f.from} is ${f.level}` : `${f.name} > ${+small.at[at].toPrecision(4)}`,
      yes: j < 0 ? null : readable(small.right[at]),
      no: j < 0 ? null : readable(small.left[at]),
    };
  };

  return {
    kind: task.kind, names, about: task.kind === "class" ? k : null, importance, effects,
    shap: { from: columns, base, rows: rowsOut }, tree: readable(0), table: coefficients(features, task, all),
  };
}

/** The classic table of a regression: each coefficient in the units of its column, with how sure it is */
function coefficients(features: Feature[], task: Task, rows: number[]): Explanation["table"] {
  if ((task.kind === "class" && task.classes > 2) || rows.length <= features.length + 2) return null;
  const { P, centre, scale, z } = standard(features, rows);
  const n = rows.length;
  let w: number[];
  let inverse: number[][] | null;
  let spread = 1;
  let fit: { r2: number; adjusted: number; f: number; p: number } | null = null;
  if (task.kind === "number") {
    const { a, b } = normalEquations(z, () => 1, (r) => task.y[rows[r]], 0);
    inverse = invert(a.map((r) => r.map((v) => v / n)))?.map((r) => r.map((v) => v / n)) ?? null;
    if (!inverse) return null;
    w = solveFor(a, b);
    const mean = meanOf(task.y);
    let [e2, all] = [0, 0];
    z.forEach((x, r) => {
      e2 += (task.y[rows[r]] - x.reduce((s, v, j) => s + v * w[j], 0)) ** 2;
      all += (task.y[rows[r]] - mean) ** 2;
    });
    spread = e2 / (n - P - 1);
    const r2 = 1 - e2 / all;
    const f = r2 / P / ((1 - r2) / (n - P - 1));
    fit = { r2, adjusted: 1 - ((1 - r2) * (n - 1)) / (n - P - 1), f, p: fUpper(f, P, n - P - 1) };
  } else {
    const done = logistic(z, (r) => task.y[rows[r]] === 1, 1e-6);
    w = done.w;
    inverse = invert(done.a.map((r) => r.map((v) => v / n)))?.map((r) => r.map((v) => v / n)) ?? null;
    if (!inverse || w.some((v) => Math.abs(v) > 30)) return null; // the classes come apart completely, and the weights have no end
  }
  const t = task.kind === "number" ? tReach(0.95, n - P - 1) : 1.959963984540054;
  const make = (name: string, value: number, se: number): Coefficient => {
    const stat = se > 0 ? value / se : 0;
    return { name, value, se, stat, p: task.kind === "number" ? tTwoSided(stat, n - P - 1) : 2 * normalUpper(Math.abs(stat)), range: [value - t * se, value + t * se] };
  };
  // The constant is moved back from the middle of the data to zero, and its variance with it
  const shift = Array.from({ length: P + 1 }, (_, j) => (j === P ? 1 : -centre[j] / scale[j]));
  const constant = w.reduce((s, v, j) => s + v * shift[j], 0);
  const constantVar = shift.reduce((s, a, i) => s + shift.reduce((u, b, j) => u + a * b * inverse![i][j], 0), 0) * spread;
  return {
    rows: [make("Intercept", constant, Math.sqrt(Math.max(constantVar, 0))), ...features.map((f, j) => make(f.name, w[j] / scale[j], Math.sqrt(Math.max(inverse![j][j] * spread, 0)) / scale[j]))],
    r2: fit?.r2 ?? null, adjusted: fit?.adjusted ?? null, f: fit?.f ?? null, p: fit?.p ?? null, odds: task.kind === "class",
  };
}
