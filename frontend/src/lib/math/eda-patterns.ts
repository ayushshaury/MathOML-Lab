/**
 * Finding structure without being told what to look for: principal components, t-SNE, clusters and anomalies.
 * A matrix is a list of rows, each a Float64Array of features on comparable scales.
 */
import { meanOf, quantile, sampleIndex, sdOf, seeded, sorted, type Field } from "./eda-stats";

export type Row = Float64Array;

const far2 = (a: Row, b: Row): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return s;
};

/* ------------------------------------------------------------------ */
/* From columns to numbers on one scale                                */
/* ------------------------------------------------------------------ */

export interface Matrix {
  rows: Row[];
  names: string[];
  /** which original column each feature comes from */
  from: string[];
  /** number columns only: what was taken off and divided by */
  centre: number[];
  scale: number[];
}

/** Standardised numbers, with gaps filled by the median. Each label becomes a 0/1 feature of its own, the rarest of them left out. */
export function matrixOf(fields: Field[], index: number[], labels = 8): Matrix {
  const columns: Float64Array[] = [];
  const out: Omit<Matrix, "rows"> = { names: [], from: [], centre: [], scale: [] };
  for (const f of fields) {
    if (f.kind === "number") {
      const picked = Float64Array.from(index, (i) => f.values[i]);
      const known = picked.filter(Number.isFinite);
      const fill = quantile(sorted(known), 0.5);
      for (let i = 0; i < picked.length; i++) if (!Number.isFinite(picked[i])) picked[i] = fill;
      const [m, s] = [meanOf(picked), sdOf(picked)];
      if (!(s > 0)) continue;
      columns.push(picked.map((v) => (v - m) / s));
      out.names.push(f.name);
      out.from.push(f.name);
      out.centre.push(m);
      out.scale.push(s);
    } else {
      const counts = f.levels.map((_, k) => ({ k, n: index.reduce((s, i) => s + (f.codes[i] === k ? 1 : 0), 0) })).filter((c) => c.n > 0).sort((a, b) => b.n - a.n);
      if (counts.length < 2) continue;
      for (const { k, n } of counts.slice(0, Math.min(labels, counts.length === 2 ? 1 : counts.length))) {
        const share = n / index.length;
        const s = Math.sqrt(share * (1 - share)) || 1;
        columns.push(Float64Array.from(index, (i) => ((f.codes[i] === k ? 1 : 0) - share) / s));
        out.names.push(`${f.name} = ${f.levels[k]}`);
        out.from.push(f.name);
        out.centre.push(share);
        out.scale.push(s);
      }
    }
  }
  return { ...out, rows: index.map((_, i) => Float64Array.from(columns, (c) => c[i])) };
}

/* ------------------------------------------------------------------ */
/* Principal components                                                */
/* ------------------------------------------------------------------ */

/** Eigenvalues and eigenvectors of a symmetric matrix, largest first, by Jacobi's rotations */
export function eigenSymmetric(m: number[][]): { values: number[]; vectors: number[][] } {
  const n = m.length;
  const a = m.map((r) => r.slice());
  const v: number[][] = m.map((_, i) => m.map((_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < n; k++) {
        const [x, y] = [a[k][p], a[k][q]];
        a[k][p] = c * x - s * y;
        a[k][q] = s * x + c * y;
      }
      for (let k = 0; k < n; k++) {
        const [x, y] = [a[p][k], a[q][k]];
        a[p][k] = c * x - s * y;
        a[q][k] = s * x + c * y;
      }
      for (let k = 0; k < n; k++) {
        const [x, y] = [v[k][p], v[k][q]];
        v[k][p] = c * x - s * y;
        v[k][q] = s * x + c * y;
      }
    }
  }
  const order = a.map((_, i) => i).sort((i, j) => a[j][j] - a[i][i]);
  return { values: order.map((i) => Math.max(a[i][i], 0)), vectors: order.map((i) => v.map((r) => r[i])) };
}

export interface Pca { /** share of all variation */ shares: number[]; /** one list of weights for each component */ loads: number[][]; scores: number[][] }

export function pca(rows: Row[], keep = 3): Pca {
  const n = rows.length;
  const p = rows[0]?.length ?? 0;
  const mean = Array.from({ length: p }, (_, j) => rows.reduce((s, r) => s + r[j], 0) / n);
  const cov = mean.map(() => new Array<number>(p).fill(0));
  for (const r of rows) for (let i = 0; i < p; i++) {
    const d = r[i] - mean[i];
    for (let j = i; j < p; j++) cov[i][j] += (d * (r[j] - mean[j])) / (n - 1);
  }
  for (let i = 0; i < p; i++) for (let j = 0; j < i; j++) cov[i][j] = cov[j][i];
  const { values, vectors } = eigenSymmetric(cov);
  // The sign of a component means nothing; the largest weight is made positive so it never flips between runs
  const loads = vectors.map((v) => {
    const top = v.reduce((m, x) => (Math.abs(x) > Math.abs(m) ? x : m), 0);
    return top < 0 ? v.map((x) => -x) : v;
  });
  const total = values.reduce((s, v) => s + v, 0) || 1;
  return { shares: values.map((v) => v / total), loads, scores: rows.map((r) => loads.slice(0, keep).map((l) => l.reduce((s, w, j) => s + w * (r[j] - mean[j]), 0))) };
}

/* ------------------------------------------------------------------ */
/* t-SNE                                                               */
/* ------------------------------------------------------------------ */

/** Places rows that are alike near each other on a flat map. Exact, so for up to about 800 rows. */
export function tsne(rows: Row[], start: number[][], perplexity = 30, rounds = 500): [number, number][] {
  const n = rows.length;
  if (n < 5) return rows.map((_, i) => [start[i]?.[0] ?? 0, start[i]?.[1] ?? 0]);
  const goal = Math.log(Math.min(perplexity, (n - 1) / 3));
  const d = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) d[i * n + j] = d[j * n + i] = far2(rows[i], rows[j]);
  const p = new Float64Array(n * n);
  const row = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let [beta, lo, hi] = [1, 0, Infinity];
    for (let k = 0; k < 60; k++) {
      let [sum, weighted] = [0, 0];
      for (let j = 0; j < n; j++) {
        row[j] = i === j ? 0 : Math.exp(-d[i * n + j] * beta);
        sum += row[j];
        weighted += row[j] * d[i * n + j];
      }
      const entropy = sum > 0 ? Math.log(sum) + (beta * weighted) / sum : 0;
      if (sum > 0) for (let j = 0; j < n; j++) row[j] /= sum;
      if (Math.abs(entropy - goal) < 1e-5) break;
      if (entropy > goal) [lo, beta] = [beta, hi === Infinity ? beta * 2 : (beta + hi) / 2];
      else [hi, beta] = [beta, (beta + lo) / 2];
    }
    for (let j = 0; j < n; j++) p[i * n + j] = row[j];
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) p[i * n + j] = p[j * n + i] = Math.max((p[i * n + j] + p[j * n + i]) / (2 * n), 1e-12);

  // It starts from the principal components, which keeps the broad layout true and the result the same every time
  const spread = sdOf(start.map((s) => s[0])) || 1;
  const random = seeded(3);
  const y = new Float64Array(2 * n);
  for (let i = 0; i < n; i++) {
    y[2 * i] = ((start[i][0] ?? 0) / spread) * 1e-2 + (random() - 0.5) * 1e-4;
    y[2 * i + 1] = ((start[i][1] ?? 0) / spread) * 1e-2 + (random() - 0.5) * 1e-4;
  }
  const speed = new Float64Array(2 * n);
  const gain = new Float64Array(2 * n).fill(1);
  const grad = new Float64Array(2 * n);
  const q = new Float64Array(n * n);
  const rate = Math.max(n / 12 / 4, 50);
  for (let step = 0; step < rounds; step++) {
    const pull = step < 125 ? 12 : 1;
    let sum = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const near = 1 / (1 + (y[2 * i] - y[2 * j]) ** 2 + (y[2 * i + 1] - y[2 * j + 1]) ** 2);
      q[i * n + j] = near;
      sum += 2 * near;
    }
    grad.fill(0);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const near = q[i * n + j];
      const f = 4 * (pull * p[i * n + j] - near / sum) * near;
      const [gx, gy] = [f * (y[2 * i] - y[2 * j]), f * (y[2 * i + 1] - y[2 * j + 1])];
      grad[2 * i] += gx;
      grad[2 * i + 1] += gy;
      grad[2 * j] -= gx;
      grad[2 * j + 1] -= gy;
    }
    const keep = step < 125 ? 0.5 : 0.8;
    for (let k = 0; k < 2 * n; k++) {
      gain[k] = Math.max(Math.sign(grad[k]) === Math.sign(speed[k]) ? gain[k] * 0.8 : gain[k] + 0.2, 0.01);
      speed[k] = keep * speed[k] - rate * gain[k] * grad[k];
      y[k] += speed[k];
    }
  }
  const [mx, my] = [meanOf(y.filter((_, k) => k % 2 === 0)), meanOf(y.filter((_, k) => k % 2 === 1))];
  return rows.map((_, i) => [y[2 * i] - mx, y[2 * i + 1] - my]);
}

/* ------------------------------------------------------------------ */
/* Clusters                                                            */
/* ------------------------------------------------------------------ */

export function kmeans(rows: Row[], k: number, tries = 6): { group: Int32Array; centres: Row[]; inertia: number } {
  let best: { group: Int32Array; centres: Row[]; inertia: number } | null = null;
  for (let t = 0; t < tries; t++) {
    const random = seeded(101 + 31 * t + k);
    const centres: Row[] = [rows[Math.floor(random() * rows.length)].slice()];
    const near = Float64Array.from(rows, (r) => far2(r, centres[0]));
    while (centres.length < k) {
      let at = random() * near.reduce((s, v) => s + v, 0);
      let pick = 0;
      while (pick < rows.length - 1 && (at -= near[pick]) > 0) pick++;
      centres.push(rows[pick].slice());
      rows.forEach((r, i) => (near[i] = Math.min(near[i], far2(r, centres[centres.length - 1]))));
    }
    const group = new Int32Array(rows.length).fill(-1);
    let inertia = Infinity;
    for (let round = 0; round < 100; round++) {
      let [moved, sum] = [0, 0];
      rows.forEach((r, i) => {
        let [to, far] = [0, Infinity];
        for (let c = 0; c < k; c++) {
          const d = far2(r, centres[c]);
          if (d < far) [to, far] = [c, d];
        }
        if (group[i] !== to) moved++;
        group[i] = to;
        sum += far;
      });
      inertia = sum;
      if (!moved) break;
      const counts = new Array<number>(k).fill(0);
      const sums = centres.map((c) => new Float64Array(c.length));
      rows.forEach((r, i) => {
        counts[group[i]]++;
        for (let j = 0; j < r.length; j++) sums[group[i]][j] += r[j];
      });
      sums.forEach((s, c) => counts[c] && (centres[c] = s.map((v) => v / counts[c])));
    }
    if (!best || inertia < best.inertia) best = { group, centres, inertia };
  }
  return best!;
}

/** From −1 (in the wrong group) to 1 (far from every other group), for each row. Rows in no group get NaN. */
export function silhouette(rows: Row[], group: ArrayLike<number>): number[] {
  const k = Math.max(...Array.from(group)) + 1;
  const sizes = new Array<number>(k).fill(0);
  for (let i = 0; i < rows.length; i++) if (group[i] >= 0) sizes[group[i]]++;
  return rows.map((r, i) => {
    if (group[i] < 0) return NaN;
    if (sizes[group[i]] < 2) return 0;
    const sums = new Array<number>(k).fill(0);
    for (let j = 0; j < rows.length; j++) if (j !== i && group[j] >= 0) sums[group[j]] += Math.sqrt(far2(r, rows[j]));
    const a = sums[group[i]] / (sizes[group[i]] - 1);
    const b = Math.min(...sums.map((s, c) => (c === group[i] || !sizes[c] ? Infinity : s / sizes[c])));
    return b === Infinity ? 0 : (b - a) / Math.max(a, b);
  });
}

export interface Merge { a: number; b: number; height: number; size: number }

/** Ward's method: starts with every row alone and keeps joining the two groups that stay tightest together */
export function ward(rows: Row[]): Merge[] {
  const n = rows.length;
  const d = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) d[i * n + j] = d[j * n + i] = far2(rows[i], rows[j]);
  const size = new Array<number>(n).fill(1);
  const alive = new Array<boolean>(n).fill(true);
  const raw: { a: number; b: number; height: number }[] = [];
  const chain: number[] = [];
  while (raw.length < n - 1) {
    if (!chain.length) chain.push(alive.indexOf(true));
    for (;;) {
      const at = chain[chain.length - 1];
      const before = chain[chain.length - 2] ?? -1;
      let [to, far] = [before, before >= 0 ? d[at * n + before] : Infinity];
      for (let j = 0; j < n; j++) if (alive[j] && j !== at && d[at * n + j] < far) [to, far] = [j, d[at * n + j]];
      if (to !== before) {
        chain.push(to);
        continue;
      }
      chain.length -= 2;
      raw.push({ a: at, b: to, height: Math.sqrt(far) });
      const [x, y] = [size[at], size[to]];
      for (let j = 0; j < n; j++) if (alive[j] && j !== at && j !== to) {
        const z = size[j];
        d[to * n + j] = d[j * n + to] = ((x + z) * d[at * n + j] + (y + z) * d[to * n + j] - z * far) / (x + y + z);
      }
      alive[at] = false;
      size[to] = x + y;
      break;
    }
  }
  // Lowest joins first, with each join numbered as a new group, n onwards
  const order = raw.map((m, i) => ({ ...m, i })).sort((p, q) => p.height - q.height || p.i - q.i);
  const root = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  const name = Array.from({ length: n }, (_, i) => i);
  const held = new Array<number>(n).fill(1);
  return order.map(({ a, b, height }, k) => {
    const [p, q] = [find(a), find(b)];
    const merge = { a: Math.min(name[p], name[q]), b: Math.max(name[p], name[q]), height, size: held[p] + held[q] };
    root[p] = q;
    held[q] = merge.size;
    name[q] = n + k;
    return merge;
  });
}

/** The groups left when the last k − 1 joins are undone, numbered from the largest */
export function cutTree(merges: Merge[], n: number, k: number): Int32Array {
  const parent = Array.from({ length: n + merges.length }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  merges.slice(0, Math.max(n - k, 0)).forEach((m, i) => {
    parent[find(m.a)] = n + i;
    parent[find(m.b)] = n + i;
  });
  return bySize(Int32Array.from({ length: n }, (_, i) => find(i)));
}

/** Groups numbered 0, 1, 2… from the largest; −1 stays for "in no group" */
export function bySize(group: Int32Array): Int32Array {
  const counts = new Map<number, number>();
  for (const g of group) if (g >= 0) counts.set(g, (counts.get(g) ?? 0) + 1);
  const order = new Map([...counts].sort((a, b) => b[1] - a[1]).map(([g], i) => [g, i]));
  return group.map((g) => (g < 0 ? -1 : order.get(g)!));
}

/** DBSCAN: crowded places become groups of any shape, and rows with few neighbours belong to none */
export function dbscan(rows: Row[], eps: number, least: number): Int32Array {
  const n = rows.length;
  const reach = eps * eps;
  const near = rows.map((r) => {
    const list: number[] = [];
    for (let j = 0; j < n; j++) if (far2(r, rows[j]) <= reach) list.push(j);
    return list;
  });
  const group = new Int32Array(n).fill(-1);
  let next = 0;
  for (let i = 0; i < n; i++) {
    if (group[i] >= 0 || near[i].length < least) continue;
    const todo = [i];
    group[i] = next;
    while (todo.length) {
      const at = todo.pop()!;
      if (near[at].length < least) continue;
      for (const j of near[at]) if (group[j] < 0) {
        group[j] = next;
        todo.push(j);
      }
    }
    next++;
  }
  return bySize(group);
}

/** Distance from each row to its k-th neighbour, smallest first, and the bend in that curve: a fair first radius for DBSCAN */
export function neighbourCurve(rows: Row[], k: number): { curve: number[]; bend: number } {
  const curve = sorted(rows.map((r) => Math.sqrt(sorted(rows.map((o) => far2(r, o)))[Math.min(k, rows.length - 1)])));
  const n = curve.length;
  const [lo, hi] = [curve[0], curve[n - 1]];
  let [at, most] = [0, -1];
  curve.forEach((v, i) => {
    const gap = i / (n - 1) - (v - lo) / (hi - lo || 1);
    if (gap > most) [at, most] = [i, gap];
  });
  return { curve, bend: curve[at] };
}

/* ------------------------------------------------------------------ */
/* Anomalies                                                           */
/* ------------------------------------------------------------------ */

const EULER = 0.5772156649015329;
const usual = (n: number) => (n > 2 ? 2 * (Math.log(n - 1) + EULER) - (2 * (n - 1)) / n : n === 2 ? 1 : 0);

/** Isolation forest: a row that random cuts separate from the rest in few steps is unusual. Scores run from 0 to 1; most rows stay below 0.5. */
export function isolation(rows: Row[], trees = 150, size = 256): number[] {
  const random = seeded(19);
  const m = Math.min(size, rows.length);
  const deepest = Math.ceil(Math.log2(Math.max(m, 2)));
  const depth = new Float64Array(rows.length);
  type Node = { n: number } | { j: number; at: number; low: Node; high: Node };
  const grow = (list: Row[], level: number): Node => {
    if (level >= deepest || list.length < 2) return { n: list.length };
    const open: [number, number, number][] = [];
    for (let j = 0; j < list[0].length; j++) {
      let [lo, hi] = [Infinity, -Infinity];
      for (const r of list) [lo, hi] = [Math.min(lo, r[j]), Math.max(hi, r[j])];
      if (hi > lo) open.push([j, lo, hi]);
    }
    if (!open.length) return { n: list.length };
    const [j, lo, hi] = open[Math.floor(random() * open.length)];
    const at = lo + random() * (hi - lo);
    return { j, at, low: grow(list.filter((r) => r[j] < at), level + 1), high: grow(list.filter((r) => r[j] >= at), level + 1) };
  };
  for (let t = 0; t < trees; t++) {
    const tree = grow(sampleIndex(rows.length, m, 1000 + t).map((i) => rows[i]), 0);
    rows.forEach((r, i) => {
      let [node, steps] = [tree, 0];
      while ("j" in node) {
        node = r[node.j] < node.at ? node.low : node.high;
        steps++;
      }
      depth[i] += steps + usual(node.n);
    });
  }
  return Array.from(depth, (d) => Math.pow(2, -d / trees / (usual(m) || 1)));
}
