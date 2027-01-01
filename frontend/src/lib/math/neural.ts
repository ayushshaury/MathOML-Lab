/**
 * A dense neural network written out in full: data, forward pass, backpropagation, optimisers and measurements.
 * Nothing here touches the page, and every random choice comes from a seed, so the same setup always gives the same run.
 */
import { digitSet, PIXELS } from "./digits";

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

export type Act = "tanh" | "relu" | "leaky" | "sigmoid" | "swish" | "linear";
export type Init = "auto" | "large" | "tiny" | "zero";
export type Optimizer = "sgd" | "momentum" | "rmsprop" | "adam";
/** two classes, several classes, or a curve to follow */
export type Task = "binary" | "multi" | "curve";
export type DataId = "rings" | "xor" | "moons" | "spiral" | "groups" | "pinwheel" | "own" | "wave" | "bumps" | "stairs" | "digits";
export type FeatureId = "x1" | "x2" | "x1x1" | "x2x2" | "x1x2" | "sin1" | "sin2";

export interface OwnPoint { x: number; y: number; c: 0 | 1 }

export interface Setup {
  data: DataId;
  count: number;
  /** 0 to 1 */
  noise: number;
  /** share of the points kept back for the test */
  split: number;
  seed: number;
  features: FeatureId[];
  hidden: number[];
  act: Act;
  init: Init;
  optimizer: Optimizer;
  rate: number;
  batch: number;
  l2: number;
  own: OwnPoint[];
}

/** Points lie between -REACH and REACH both ways */
export const REACH = 3;

export const DATA: Record<DataId, { name: string; task: Task; classes: number; note: string }> = {
  rings: { name: "Rings", task: "binary", classes: 2, note: "One group sits inside the other" },
  xor: { name: "XOR", task: "binary", classes: 2, note: "Opposite corners belong together" },
  moons: { name: "Moons", task: "binary", classes: 2, note: "Two crescents that interlock" },
  spiral: { name: "Spiral", task: "binary", classes: 2, note: "The hard one: two arms wound together" },
  groups: { name: "Groups", task: "multi", classes: 3, note: "Three clouds of points" },
  pinwheel: { name: "Pinwheel", task: "multi", classes: 3, note: "Three arms wound together" },
  own: { name: "Your own", task: "binary", classes: 2, note: "Click the map to place points" },
  wave: { name: "Wave", task: "curve", classes: 1, note: "A sine wave to follow" },
  bumps: { name: "Bumps", task: "curve", classes: 1, note: "A tall peak beside a low one" },
  stairs: { name: "Stairs", task: "curve", classes: 1, note: "Sudden jumps are hard for a smooth network" },
  digits: { name: "Digits", task: "multi", classes: 10, note: "Handwritten 0 to 9, drawn by the computer" },
};

export const FEATURES: Record<FeatureId, { tex: string; text: string; python: string; of: (x: number, y: number) => number }> = {
  x1: { tex: "x_1", text: "x₁", python: "x[:, 0]", of: (x) => x },
  x2: { tex: "x_2", text: "x₂", python: "x[:, 1]", of: (_, y) => y },
  x1x1: { tex: "x_1^2", text: "x₁²", python: "x[:, 0] ** 2", of: (x) => x * x },
  x2x2: { tex: "x_2^2", text: "x₂²", python: "x[:, 1] ** 2", of: (_, y) => y * y },
  x1x2: { tex: "x_1x_2", text: "x₁x₂", python: "x[:, 0] * x[:, 1]", of: (x, y) => x * y },
  sin1: { tex: "\\sin x_1", text: "sin x₁", python: "np.sin(x[:, 0])", of: (x) => Math.sin(x) },
  sin2: { tex: "\\sin x_2", text: "sin x₂", python: "np.sin(x[:, 1])", of: (_, y) => Math.sin(y) },
};
/** The inputs that make sense for the data: a curve has only one number going in */
export const featuresFor = (data: DataId): FeatureId[] =>
  data === "digits" ? [] : DATA[data].task === "curve" ? ["x1", "x1x1", "sin1"] : ["x1", "x2", "x1x1", "x2x2", "x1x2", "sin1", "sin2"];

export const ACTS: Record<Act, { name: string; tex: string; f: (z: number) => number; d: (z: number) => number }> = {
  tanh: { name: "Tanh", tex: "\\tanh", f: Math.tanh, d: (z) => 1 - Math.tanh(z) ** 2 },
  relu: { name: "ReLU", tex: "\\mathrm{ReLU}", f: (z) => (z > 0 ? z : 0), d: (z) => (z > 0 ? 1 : 0) },
  leaky: { name: "Leaky", tex: "\\mathrm{Leaky}", f: (z) => (z > 0 ? z : 0.01 * z), d: (z) => (z > 0 ? 1 : 0.01) },
  sigmoid: { name: "Sigmoid", tex: "\\sigma", f: (z) => sigmoid(z), d: (z) => sigmoid(z) * (1 - sigmoid(z)) },
  swish: { name: "Swish", tex: "\\mathrm{swish}", f: (z) => z * sigmoid(z), d: (z) => sigmoid(z) * (1 + z * (1 - sigmoid(z))) },
  linear: { name: "None", tex: "", f: (z) => z, d: () => 1 },
};

function sigmoid(z: number) {
  return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
}

/* ------------------------------------------------------------------ */
/* Chance                                                              */
/* ------------------------------------------------------------------ */

export type Rng = () => number;

export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (rng: Rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

function shuffle<T>(list: T[] | Int32Array, rng: Rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const keep = list[i];
    list[i] = list[j];
    list[j] = keep;
  }
}

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

export interface Sample {
  /** where it is on the map; for digits, unused */
  x: number;
  y: number;
  /** the right answer: a class number, or the height of the curve */
  t: number;
  /** what goes into the network */
  input: Float64Array;
}

export const CURVES: Partial<Record<DataId, (x: number) => number>> = {
  wave: (x) => Math.sin(2 * x),
  bumps: (x) => 1.1 * Math.exp(-2.5 * (x + 1.2) ** 2) + 0.55 * Math.exp(-3 * (x - 1.3) ** 2) - 0.35,
  stairs: (x) => (x < -1 ? -0.8 : x < 1 ? 0 : 0.8),
};

export const inputOf = (features: FeatureId[], x: number, y: number) => Float64Array.from(features, (id) => FEATURES[id].of(x, y));

function rawPoints(s: Setup, rng: Rng): { x: number; y: number; t: number }[] {
  if (s.data === "own") return s.own.map((p) => ({ x: p.x, y: p.y, t: p.c }));
  const { noise, count } = s;
  const curve = CURVES[s.data];
  const inside = (v: number) => Math.min(Math.max(v, -REACH), REACH);
  return Array.from({ length: count }, (_, i) => {
    if (curve) {
      const x = -REACH + 2 * REACH * rng();
      return { x, y: 0, t: curve(x) + normal(rng) * noise * 0.5 };
    }
    const c = i % DATA[s.data].classes;
    let [x, y] = [0, 0];
    const u = rng();
    const v = rng();
    if (s.data === "rings") {
      const r = c ? 1.9 + 0.8 * u : 1.1 * Math.sqrt(u);
      [x, y] = [r * Math.cos(2 * Math.PI * v), r * Math.sin(2 * Math.PI * v)];
    } else if (s.data === "xor") {
      const gap = (w: number) => 0.2 + 2.5 * w;
      const side = rng() < 0.5 ? 1 : -1;
      [x, y] = [side * gap(u), (c ? -side : side) * gap(v)];
    } else if (s.data === "moons") {
      const a = Math.PI * u;
      [x, y] = c ? [0.85 + 1.7 * Math.cos(a + Math.PI), 0.55 + 1.7 * Math.sin(a + Math.PI)] : [-0.85 + 1.7 * Math.cos(a), -0.55 + 1.7 * Math.sin(a)];
    } else if (s.data === "spiral") {
      const a = u * 1.6 * 2 * Math.PI;
      const r = 0.15 + 2.55 * u;
      [x, y] = [r * Math.cos(a + c * Math.PI), r * Math.sin(a + c * Math.PI)];
    } else if (s.data === "groups") {
      const a = (c * 2 * Math.PI) / 3 + Math.PI / 2;
      [x, y] = [1.6 * Math.cos(a) + normal(rng) * 0.42, 1.6 * Math.sin(a) + normal(rng) * 0.42];
    } else {
      const a = u * 1.1 * Math.PI + (c * 2 * Math.PI) / 3;
      const r = 0.2 + 2.5 * u;
      [x, y] = [r * Math.cos(a), r * Math.sin(a)];
    }
    return { x: inside(x + normal(rng) * noise), y: inside(y + normal(rng) * noise), t: c };
  });
}

export interface Split { train: Sample[]; test: Sample[] }

export function makeData(s: Setup): Split {
  const rng = seeded(s.seed * 7919 + 17);
  const all: Sample[] =
    s.data === "digits"
      ? digitSet(s.count, s.noise, rng).map((d) => ({ x: 0, y: 0, t: d.digit, input: d.ink }))
      : rawPoints(s, rng).map((p) => ({ ...p, input: inputOf(s.features, p.x, p.y) }));
  shuffle(all, rng);
  const kept = all.length < 2 ? 0 : Math.max(1, Math.min(all.length - 1, Math.round(all.length * s.split)));
  return { test: all.slice(0, kept), train: all.slice(kept) };
}

/* ------------------------------------------------------------------ */
/* The network                                                         */
/* ------------------------------------------------------------------ */

export interface Layer {
  from: number;
  to: number;
  /** weight from neuron i to neuron j: w[j * from + i] */
  w: Float64Array;
  b: Float64Array;
}

export interface Net {
  task: Task;
  act: Act;
  /** how many numbers each column holds, inputs first */
  sizes: number[];
  layers: Layer[];
}

export const inputCount = (s: Setup) => (s.data === "digits" ? PIXELS * PIXELS : s.features.length);
export const sizesOf = (s: Setup) => [inputCount(s), ...s.hidden, DATA[s.data].task === "multi" ? DATA[s.data].classes : 1];
export const weightCount = (sizes: number[]) => sizes.slice(1).reduce((sum, n, l) => sum + n * (sizes[l] + 1), 0);

export function makeNet(s: Setup): Net {
  const rng = seeded(s.seed * 104729 + 5);
  const sizes = sizesOf(s);
  const layers = sizes.slice(1).map((to, l): Layer => {
    const from = sizes[l];
    const bends = l < sizes.length - 2 && (s.act === "relu" || s.act === "leaky" || s.act === "swish");
    const spread = { auto: bends ? Math.sqrt(2 / from) : Math.sqrt(2 / (from + to)), large: 2, tiny: 0.01, zero: 0 }[s.init];
    return { from, to, w: Float64Array.from({ length: from * to }, () => normal(rng) * spread), b: new Float64Array(to) };
  });
  return { task: DATA[s.data].task, act: s.act, sizes, layers };
}

export const cloneNet = (n: Net): Net => ({ ...n, layers: n.layers.map((l) => ({ ...l, w: l.w.slice(), b: l.b.slice() })) });

/** Room to work in: z before the activation, a after it, d the error of each neuron. a[0] is the input. */
export interface Work { z: Float64Array[]; a: Float64Array[]; d: Float64Array[] }
export const workFor = (net: Net): Work => {
  const room = () => net.sizes.map((n) => new Float64Array(n));
  return { z: room(), a: room(), d: room() };
};

export function forward(net: Net, input: Float64Array, work: Work): Float64Array {
  work.a[0].set(input);
  const last = net.layers.length;
  const { f } = ACTS[net.act];
  for (let l = 1; l <= last; l++) {
    const { from, to, w, b } = net.layers[l - 1];
    const before = work.a[l - 1];
    const z = work.z[l];
    const a = work.a[l];
    for (let j = 0, k = 0; j < to; j++) {
      let sum = b[j];
      for (let i = 0; i < from; i++, k++) sum += w[k] * before[i];
      z[j] = sum;
      a[j] = l < last ? f(sum) : sum;
    }
  }
  const out = work.a[last];
  if (net.task === "binary") out[0] = sigmoid(out[0]);
  if (net.task === "multi") {
    let top = -Infinity;
    for (let j = 0; j < out.length; j++) top = Math.max(top, out[j]);
    let sum = 0;
    for (let j = 0; j < out.length; j++) sum += out[j] = Math.exp(out[j] - top);
    for (let j = 0; j < out.length; j++) out[j] /= sum;
  }
  return out;
}

/** The loss of one answer, worked out from the last sums so that it never takes the log of zero. */
export function lossOf(net: Net, work: Work, t: number): number {
  const z = work.z[net.layers.length];
  if (net.task === "curve") return 0.5 * (z[0] - t) ** 2;
  if (net.task === "binary") return Math.max(z[0], 0) - z[0] * t + Math.log1p(Math.exp(-Math.abs(z[0])));
  let top = -Infinity;
  for (let j = 0; j < z.length; j++) top = Math.max(top, z[j]);
  let sum = 0;
  for (let j = 0; j < z.length; j++) sum += Math.exp(z[j] - top);
  return Math.log(sum) + top - z[t];
}

/** Sends the error back from the output. All three losses start from the same thing: answer minus truth. */
export function backward(net: Net, work: Work, t: number) {
  const last = net.layers.length;
  const out = work.a[last];
  for (let j = 0; j < out.length; j++) work.d[last][j] = out[j] - (net.task === "multi" ? (j === t ? 1 : 0) : t);
  const { d: slope } = ACTS[net.act];
  for (let l = last - 1; l >= 1; l--) {
    const { from, to, w } = net.layers[l];
    const after = work.d[l + 1];
    const d = work.d[l];
    d.fill(0);
    for (let k = 0, j = 0; j < to; j++) for (let i = 0; i < from; i++, k++) d[i] += w[k] * after[j];
    for (let i = 0; i < from; i++) d[i] *= slope(work.z[l][i]);
  }
}

/** The class it picks, or the number itself for a curve */
export function answerOf(net: Net, out: Float64Array): number {
  if (net.task === "curve") return out[0];
  if (net.task === "binary") return out[0] >= 0.5 ? 1 : 0;
  let best = 0;
  for (let j = 1; j < out.length; j++) if (out[j] > out[best]) best = j;
  return best;
}

/* ------------------------------------------------------------------ */
/* Measuring                                                           */
/* ------------------------------------------------------------------ */

export interface Score {
  loss: number;
  /** share right, or R² for a curve */
  good: number;
  /** typical miss; only for a curve */
  rmse: number;
}

export function score(net: Net, set: Sample[], work = workFor(net)): Score {
  if (!set.length) return { loss: NaN, good: NaN, rmse: NaN };
  let [loss, right, miss, sum, squares] = [0, 0, 0, 0, 0];
  for (const s of set) {
    const out = forward(net, s.input, work);
    loss += lossOf(net, work, s.t);
    if (net.task === "curve") {
      miss += (out[0] - s.t) ** 2;
      sum += s.t;
      squares += s.t * s.t;
    } else if (answerOf(net, out) === s.t) right++;
  }
  const n = set.length;
  const spread = squares - (sum * sum) / n;
  return { loss: loss / n, good: net.task === "curve" ? (spread > 0 ? 1 - miss / spread : NaN) : right / n, rmse: Math.sqrt(miss / n) };
}

/** counts[truth][answer] */
export function confusion(net: Net, set: Sample[], classes: number): number[][] {
  const work = workFor(net);
  const counts = Array.from({ length: classes }, () => new Array<number>(classes).fill(0));
  for (const s of set) counts[s.t][answerOf(net, forward(net, s.input, work))]++;
  return counts;
}

export interface ClassScore { precision: number; recall: number; f1: number; count: number }
export function classScores(counts: number[][]): ClassScore[] {
  return counts.map((row, c) => {
    const hit = row[c];
    const said = counts.reduce((sum, r) => sum + r[c], 0);
    const count = row.reduce((a, b) => a + b, 0);
    const precision = said ? hit / said : NaN;
    const recall = count ? hit / count : NaN;
    return { precision, recall, f1: said + count ? (2 * hit) / (said + count) : NaN, count };
  });
}

export interface Roc { points: [falseAlarms: number, found: number][]; auc: number }
/** The ROC curve for one class, from how sure the network is of it. Null when there is only one kind of sample. */
export function rocOf(sure: ArrayLike<number>, yes: boolean[]): Roc | null {
  const order = yes.map((_, i) => i).sort((a, b) => sure[b] - sure[a]);
  const all = yes.filter(Boolean).length;
  const none = yes.length - all;
  if (!all || !none) return null;
  const points: Roc["points"] = [[0, 0]];
  let [hits, alarms, auc] = [0, 0, 0];
  order.forEach((i, k) => {
    if (yes[i]) hits++;
    else alarms++;
    // Samples with the same score cross the threshold together
    if (k + 1 < order.length && sure[order[k + 1]] === sure[i]) return;
    const [x, y] = [alarms / none, hits / all];
    const [x0, y0] = points[points.length - 1];
    auc += ((x - x0) * (y + y0)) / 2;
    points.push([x, y]);
  });
  return { points, auc };
}

/** The samples as the last hidden layer gives them, seen along the two directions in which they vary most (PCA) */
export function embed(net: Net, samples: Sample[]): { at: [number, number][]; held: number } {
  const from = net.layers.length - 1;
  const d = net.sizes[from];
  const work = workFor(net);
  const rows = samples.map((s) => {
    forward(net, s.input, work);
    return work.a[from].slice();
  });
  const mean = new Float64Array(d);
  for (const r of rows) for (let i = 0; i < d; i++) mean[i] += r[i] / rows.length;
  const spread = new Float64Array(d * d);
  for (const r of rows) {
    for (let i = 0; i < d; i++) r[i] -= mean[i];
    for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) spread[i * d + j] += r[i] * r[j];
  }
  let total = 0;
  for (let i = 0; i < d; i++) total += spread[i * d + i];
  let held = 0;
  const axes = [0, 1].map((k) => {
    let v = Float64Array.from({ length: d }, (_, i) => Math.cos(i * 1.7 + k));
    let size = 0;
    // Two directions that vary almost equally take many turns to tell apart
    for (let turn = 0; turn < (d > 40 ? 200 : 4000); turn++) {
      const next = new Float64Array(d);
      for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) next[i] += spread[i * d + j] * v[j];
      size = Math.hypot(...next);
      if (!(size > 1e-12 * Math.max(total, 1e-300))) return new Float64Array(d);
      let moved = 0;
      for (let i = 0; i < d; i++) {
        next[i] /= size;
        moved = Math.max(moved, Math.abs(next[i] - v[i]));
      }
      v = next;
      if (moved < 1e-9) break;
    }
    for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) spread[i * d + j] -= size * v[i] * v[j];
    held += size;
    // Either sign is right; this one keeps the picture from flipping over while it trains
    const side = rows.reduce((sum, r, i) => sum + (net.task === "multi" ? (samples[i].t === k ? 1 : 0) : samples[i].t) * r.reduce((a, q, j) => a + q * v[j], 0), 0);
    return side < 0 ? v.map((q) => -q) : v;
  });
  return { at: rows.map((r) => axes.map((v) => r.reduce((a, q, j) => a + q * v[j], 0)) as [number, number]), held: total > 0 ? held / total : 0 };
}

/** What every neuron gives over the whole map: field[l][j] holds n × n values, bottom row first. A curve needs one row. */
export function fieldOf(net: Net, features: FeatureId[], n: number): Float32Array[][] {
  const flat = net.task === "curve";
  const rows = flat ? 1 : n;
  const out = net.sizes.map((size) => Array.from({ length: size }, () => new Float32Array(n * rows)));
  const work = workFor(net);
  for (let r = 0, k = 0; r < rows; r++) {
    const y = flat ? 0 : -REACH + (2 * REACH * r) / (n - 1);
    for (let i = 0; i < n; i++, k++) {
      forward(net, inputOf(features, -REACH + (2 * REACH * i) / (n - 1), y), work);
      for (let l = 0; l < out.length; l++) for (let j = 0; j < out[l].length; j++) out[l][j][k] = work.a[l][j];
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Training                                                            */
/* ------------------------------------------------------------------ */

export interface Mark { epoch: number; train: Score; test: Score }

export interface Run {
  net: Net;
  data: Split;
  epoch: number;
  /** updates made so far */
  steps: number;
  marks: Mark[];
  /** the weights along the way, for the loss landscape */
  trail: Float64Array[];
  /** how many epochs apart the trail's entries are */
  every: number;
  /** typical size of the gradient in each layer over the last epoch */
  pull: number[];
  /** the same for every epoch so far */
  flows: number[][];
  broken: boolean;
  rng: Rng;
  work: Work;
  order: Int32Array;
  grad: Layer[];
  first: Layer[];
  second: Layer[];
}

const empty = (net: Net): Layer[] => net.layers.map((l) => ({ ...l, w: new Float64Array(l.w.length), b: new Float64Array(l.b.length) }));

export function flatten(net: Net): Float64Array {
  const out = new Float64Array(weightCount(net.sizes));
  let at = 0;
  for (const l of net.layers) {
    out.set(l.w, at);
    out.set(l.b, at + l.w.length);
    at += l.w.length + l.b.length;
  }
  return out;
}
export function unflatten(net: Net, flat: Float64Array) {
  let at = 0;
  for (const l of net.layers) {
    l.w.set(flat.subarray(at, at + l.w.length));
    l.b.set(flat.subarray(at + l.w.length, at + l.w.length + l.b.length));
    at += l.w.length + l.b.length;
  }
}

/** The gradient of the average loss over some samples, left in run.grad. */
export function gradients(net: Net, samples: Sample[], order: Int32Array, from: number, to: number, grad: Layer[], work: Work) {
  for (const g of grad) {
    g.w.fill(0);
    g.b.fill(0);
  }
  for (let s = from; s < to; s++) {
    const { input, t } = samples[order[s]];
    forward(net, input, work);
    backward(net, work, t);
    for (let l = 0; l < grad.length; l++) {
      const g = grad[l];
      const before = work.a[l];
      const d = work.d[l + 1];
      for (let j = 0, k = 0; j < g.to; j++) {
        const e = d[j];
        g.b[j] += e;
        for (let i = 0; i < g.from; i++, k++) g.w[k] += e * before[i];
      }
    }
  }
  const n = to - from;
  for (const g of grad) {
    for (let k = 0; k < g.w.length; k++) g.w[k] /= n;
    for (let k = 0; k < g.b.length; k++) g.b[k] /= n;
  }
}

/** One step of the chosen optimiser on one list of numbers. Same rules and constants as PyTorch. */
function move(kind: Optimizer, rate: number, l2: number, step: number, w: Float64Array, g: Float64Array, m: Float64Array, v: Float64Array) {
  const fix1 = 1 - Math.pow(0.9, step);
  const fix2 = 1 - Math.pow(0.999, step);
  for (let k = 0; k < w.length; k++) {
    const e = g[k] + l2 * w[k];
    if (kind === "sgd") w[k] -= rate * e;
    else if (kind === "momentum") {
      m[k] = 0.9 * m[k] + e;
      w[k] -= rate * m[k];
    } else if (kind === "rmsprop") {
      v[k] = 0.99 * v[k] + 0.01 * e * e;
      w[k] -= (rate * e) / (Math.sqrt(v[k]) + 1e-8);
    } else {
      m[k] = 0.9 * m[k] + 0.1 * e;
      v[k] = 0.999 * v[k] + 0.001 * e * e;
      w[k] -= (rate * (m[k] / fix1)) / (Math.sqrt(v[k] / fix2) + 1e-8);
    }
  }
}

export function createRun(s: Setup): Run {
  const net = makeNet(s);
  const data = makeData(s);
  const work = workFor(net);
  return {
    net, data, work, epoch: 0, steps: 0, every: 1, broken: false,
    marks: [{ epoch: 0, train: score(net, data.train, work), test: score(net, data.test, work) }],
    trail: [flatten(net)],
    pull: net.layers.map(() => 0),
    flows: [],
    rng: seeded(s.seed * 31 + 3),
    order: Int32Array.from(data.train, (_, i) => i),
    grad: empty(net), first: empty(net), second: empty(net),
  };
}

/** A new optimiser starts with no memory of the old one's steps. */
export function forget(run: Run) {
  run.first = empty(run.net);
  run.second = empty(run.net);
  run.steps = 0;
}

const TRAIL = 96;

/** Goes through all the training points once. */
export function runEpoch(run: Run, s: Pick<Setup, "optimizer" | "rate" | "l2" | "batch">) {
  const { net, data, order, grad, first, second, work } = run;
  const n = data.train.length;
  if (!n || run.broken) return;
  const before = flatten(net);
  shuffle(order, run.rng);
  const pull = net.layers.map(() => 0);
  let batches = 0;
  for (let from = 0; from < n; from += s.batch) {
    gradients(net, data.train, order, from, Math.min(from + s.batch, n), grad, work);
    run.steps++;
    batches++;
    for (let l = 0; l < grad.length; l++) {
      let sum = 0;
      for (const v of grad[l].w) sum += v * v;
      pull[l] += Math.sqrt(sum / grad[l].w.length);
      move(s.optimizer, s.rate, s.l2, run.steps, net.layers[l].w, grad[l].w, first[l].w, second[l].w);
      move(s.optimizer, s.rate, s.l2, run.steps, net.layers[l].b, grad[l].b, first[l].b, second[l].b);
    }
  }
  run.pull = pull.map((v) => v / batches);
  run.epoch++;
  const mark = { epoch: run.epoch, train: score(net, data.train, work), test: score(net, data.test, work) };
  if (!Number.isFinite(mark.train.loss) || mark.train.loss > 1e6) {
    // Keep the last weights that still made sense, so there is something to look at
    unflatten(net, before);
    run.epoch--;
    run.broken = true;
    return;
  }
  run.marks.push(mark);
  run.flows.push(run.pull);
  if (run.epoch % run.every === 0) {
    run.trail.push(flatten(net));
    if (run.trail.length > TRAIL) {
      run.trail = run.trail.filter((_, i) => i % 2 === 0);
      run.every *= 2;
    }
  }
}

/* ------------------------------------------------------------------ */
/* One point, step by step                                             */
/* ------------------------------------------------------------------ */

export interface Trace {
  net: Net;
  sample: Sample;
  work: Work;
  loss: number;
  rate: number;
  /** the network after one plain step downhill on this point alone */
  next: Net;
  nextWork: Work;
  nextLoss: number;
}

export function trace(net: Net, sample: Sample, rate: number): Trace {
  const work = workFor(net);
  forward(net, sample.input, work);
  backward(net, work, sample.t);
  const next = cloneNet(net);
  next.layers.forEach((layer, l) => {
    for (let j = 0, k = 0; j < layer.to; j++) {
      layer.b[j] -= rate * work.d[l + 1][j];
      for (let i = 0; i < layer.from; i++, k++) layer.w[k] -= rate * work.d[l + 1][j] * work.a[l][i];
    }
  });
  const nextWork = workFor(next);
  forward(next, sample.input, nextWork);
  return { net, sample, work, rate, next, nextWork, loss: lossOf(net, work, sample.t), nextLoss: lossOf(next, nextWork, sample.t) };
}

/* ------------------------------------------------------------------ */
/* The loss landscape                                                  */
/* ------------------------------------------------------------------ */

export interface Landscape {
  n: number;
  /** both axes run over this range, in units of weight distance */
  x: [number, number];
  y: [number, number];
  z: Float64Array;
  /** the run so far, seen in this slice */
  path: [number, number][];
  /** share of all the movement that these two directions hold */
  held: number;
}

const dot = (a: Float64Array, b: Float64Array) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

/**
 * The loss on a flat slice through all possible weights. The slice goes through the weights the network has now,
 * along the two directions in which training moved it most (the principal components of the trail).
 */
export function landscape(net: Net, trail: Float64Array[], samples: Sample[], n: number): Landscape {
  const end = flatten(net);
  const moves = [...trail, end].map((t) => t.map((v, i) => v - end[i]));
  const m = moves.length;
  const gram = moves.map((a) => Float64Array.from(moves, (b) => dot(a, b)));
  const total = gram.reduce((sum, row, i) => sum + row[i], 0);
  const axes: Float64Array[] = [];
  let found = 0;
  const rng = seeded(11);
  for (let c = 0; c < 2; c++) {
    const axis = new Float64Array(end.length);
    let v = Float64Array.from({ length: m }, () => rng() - 0.5);
    let size = 0;
    for (let round = 0; round < 80; round++) {
      const next = Float64Array.from(gram, (row) => dot(row, v));
      size = Math.sqrt(dot(next, next));
      if (!(size > 1e-12)) break;
      v = next.map((q) => q / size);
    }
    if (size > total * 1e-7 && total > 1e-12) {
      moves.forEach((move, i) => {
        for (let k = 0; k < axis.length; k++) axis[k] += v[i] * move[k];
      });
      found += size;
      gram.forEach((row, i) => row.forEach((_, j) => (row[j] -= size * v[i] * v[j])));
    } else for (let k = 0; k < axis.length; k++) axis[k] = normal(rng);
    // At right angles to the first, and one unit long
    for (const other of axes) {
      const along = dot(axis, other);
      for (let k = 0; k < axis.length; k++) axis[k] -= along * other[k];
    }
    const long = Math.sqrt(dot(axis, axis)) || 1;
    for (let k = 0; k < axis.length; k++) axis[k] /= long;
    axes.push(axis);
  }
  let path = moves.map((move): [number, number] => [dot(move, axes[0]), dot(move, axes[1])]);
  // Keep the picture the same way round from one moment to the next
  const turn = [0, 1].map((c) => {
    const far = path.reduce((best, p) => (Math.abs(p[c]) > Math.abs(best) ? p[c] : best), 0);
    return (c === 0 ? far > 0 : far < 0) ? -1 : 1;
  });
  path = path.map(([a, b]) => [a * turn[0], b * turn[1]]);
  const span = (c: number): [number, number] => [Math.min(...path.map((p) => p[c])), Math.max(...path.map((p) => p[c]))];
  const [a, b] = [span(0), span(1)];
  const reach = Math.max(a[1] - a[0], b[1] - b[0], 1) * 0.72;
  const box = ([lo, hi]: [number, number]): [number, number] => [(lo + hi) / 2 - reach, (lo + hi) / 2 + reach];
  const [x, y] = [box(a), box(b)];
  const z = new Float64Array((n + 1) * (n + 1));
  const probe = cloneNet(net);
  const work = workFor(net);
  const flat = new Float64Array(end.length);
  for (let j = 0, k = 0; j <= n; j++) {
    const q = (y[0] + ((y[1] - y[0]) * j) / n) * turn[1];
    for (let i = 0; i <= n; i++, k++) {
      const p = (x[0] + ((x[1] - x[0]) * i) / n) * turn[0];
      for (let e = 0; e < end.length; e++) flat[e] = end[e] + p * axes[0][e] + q * axes[1][e];
      unflatten(probe, flat);
      let sum = 0;
      for (const s of samples) {
        forward(probe, s.input, work);
        sum += lossOf(probe, work, s.t);
      }
      z[k] = sum / samples.length;
    }
  }
  return { n, x, y, z, path, held: total > 1e-12 ? Math.min(found / total, 1) : 0 };
}
