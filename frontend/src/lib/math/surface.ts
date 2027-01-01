/**
 * The maths behind the 3D Surface Plotter: fast evaluation of z = f(x, y), and everything read off the surface.
 * Nothing here touches the screen.
 */
import type { MathNode } from "mathjs";
import { compileFn, math, preprocess } from "./core";
import { namesIn } from "./read-input";

export interface Domain {
  x: [number, number];
  y: [number, number];
}
export type Fn = (x: number, y: number) => number;

export interface Surface {
  /** what the visitor typed, without a leading "z =" */
  expr: string;
  /** letters other than x and y, in the order of their sliders */
  letters: string[];
  at: (values: number[]) => Fn;
  python: string;
}

/* ------------------------------------------------------------------ */
/* Compiling                                                           */
/* ------------------------------------------------------------------ */

type AnyNode = MathNode & {
  type: string; name: string; value: unknown; op: string; fn: string & { name: string };
  args: AnyNode[]; content: AnyNode; condition: AnyNode; trueExpr: AnyNode; falseExpr: AnyNode;
};

const library = math as unknown as Record<string, (...v: number[]) => number>;
const HELPERS: Record<string, (...v: number[]) => number> = {
  sec: (v) => 1 / Math.cos(v), csc: (v) => 1 / Math.sin(v), cot: (v) => 1 / Math.tan(v),
  log: (v, base) => (base === undefined ? Math.log(v) : Math.log(v) / Math.log(base)),
  mod: (a, b) => a - b * Math.floor(a / b),
  square: (v) => v * v, cube: (v) => v * v * v,
  erf: (v) => library.erf(v), gamma: (v) => library.gamma(v), factorial: (v) => (v < 0 ? NaN : library.gamma(v + 1)),
  nthRoot: (v, n = 2) => (v < 0 && n % 2 === 1 ? -Math.pow(-v, 1 / n) : Math.pow(v, 1 / n)),
};
const NATIVE = new Set(["sin", "cos", "tan", "asin", "acos", "atan", "atan2", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "exp", "sqrt", "cbrt", "abs", "sign", "floor", "ceil", "round", "min", "max", "log10", "log2", "log1p", "expm1", "hypot", "pow"]);
const CONSTANTS: Record<string, number> = { pi: Math.PI, PI: Math.PI, e: Math.E, E: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2, Infinity: Infinity };
const NUMPY: Record<string, string> = { asin: "arcsin", acos: "arccos", atan: "arctan", atan2: "arctan2", asinh: "arcsinh", acosh: "arccosh", atanh: "arctanh", pow: "power", min: "minimum", max: "maximum" };

/** Writes the formula out as code. Only the known names below can appear in it, so nothing typed is ever run as is. */
function write(node: AnyNode, name: (letter: string) => string, python: boolean): string {
  const go = (n: AnyNode) => write(n, name, python);
  switch (node.type) {
    case "ParenthesisNode": return `(${go(node.content)})`;
    case "ConstantNode": {
      if (typeof node.value !== "number") break;
      return Number.isFinite(node.value) ? String(node.value) : "Infinity";
    }
    case "SymbolNode": {
      if (/^[a-zA-Z]$/.test(node.name) && !(node.name in CONSTANTS)) return name(node.name);
      if (!(node.name in CONSTANTS)) break;
      return python ? (/^(pi|PI)$/.test(node.name) ? "np.pi" : /^e$/i.test(node.name) ? "np.e" : node.name === "Infinity" ? "np.inf" : String(CONSTANTS[node.name])) : String(CONSTANTS[node.name]);
    }
    case "OperatorNode": {
      const args = node.args.map(go);
      if (node.op === "!") return python ? "" : `H.factorial(${args[0]})`;
      if (args.length === 1) return /^[+-]$/.test(node.op) ? `(${node.op}${args[0]})` : fail(node.op);
      if (node.op === "^") return python ? `(${args[0]})**(${args[1]})` : `Math.pow(${args[0]},${args[1]})`;
      if (/^(\+|-|\*|\/)$/.test(node.op)) return `(${args.join(node.op)})`;
      if (/^(<|>|<=|>=|==|!=)$/.test(node.op)) return python ? `((${args.join(node.op)})*1.0)` : `(${args.join(node.op)}?1:0)`;
      if (node.op === "%" || node.op === "mod") return python ? `np.mod(${args})` : `H.mod(${args})`;
      return fail(node.op);
    }
    case "FunctionNode": {
      const fn = node.fn.name;
      const args = node.args.map(go);
      if (python) {
        if (fn === "log" && args.length === 2) return `(np.log(${args[0]})/np.log(${args[1]}))`;
        if (/^(sec|csc|cot)$/.test(fn)) return `(1/np.${{ sec: "cos", csc: "sin", cot: "tan" }[fn as "sec"]}(${args[0]}))`;
        if (/^(min|max)$/.test(fn)) return args.reduce((a, b) => `np.${NUMPY[fn]}(${a},${b})`);
        if (NATIVE.has(fn) || /^(log|square|mod)$/.test(fn)) return `np.${NUMPY[fn] ?? fn}(${args})`;
        return fail(fn);
      }
      if (fn in HELPERS) return `H.${fn}(${args})`;
      if (NATIVE.has(fn)) return `Math.${fn}(${args})`;
      return fail(fn);
    }
    case "ConditionalNode":
      return python
        ? `np.where(${go(node.condition)},${go(node.trueExpr)},${go(node.falseExpr)})`
        : `(${go(node.condition)}?${go(node.trueExpr)}:${go(node.falseExpr)})`;
  }
  return fail(node.type);
}
function fail(what: string): never {
  throw new Error(`unsupported: ${what}`);
}

/** Turns a parsed formula into a fast function of up to two letters; every other letter comes from the list p. */
export function compileNode(node: MathNode, own: string[], letters: string[]): (p: number[]) => Fn {
  try {
    const body = write(node as AnyNode, (v) => (own.includes(v) ? `v${own.indexOf(v)}` : `p[${letters.indexOf(v)}]`), false);
    const f = new Function("H", "v0", "v1", "p", `"use strict";return +(${body});`) as (h: typeof HELPERS, a: number, b: number, p: number[]) => number;
    f(HELPERS, 0.5, 0.5, letters.map(() => 1));
    return (p) => (a, b) => f(HELPERS, a, b, p);
  } catch {
    // Anything unusual still works, through the slower general evaluator
    const slow = compileFn(node.toString(), [...own, ...letters]);
    return (p) => (a, b) => slow(...[a, b].slice(0, own.length), ...p);
  }
}

/** The formula as NumPy code, or an empty string when it uses something NumPy lacks. */
export function pythonOf(node: MathNode, name: (letter: string) => string = (v) => v): string {
  try {
    return write(node as AnyNode, name, true);
  } catch {
    return "";
  }
}

/** Reads a formula. Returns a message for the visitor when it cannot be drawn. */
export function readSurface(raw: string): Surface | { error: string } {
  const expr = preprocess(raw).replace(/^(z|f\s*\(\s*x\s*,\s*y\s*\))\s*=(?!=)/i, "").trim();
  if (!expr) return { error: "Type a formula with x and y, like x^2 - y^2." };
  if (/(?<![<>=!])=(?!=)/.test(expr)) return { error: "Write only the right side, as in z = x^2 - y^2." };
  let node: AnyNode;
  try {
    node = math.parse(expr) as AnyNode;
  } catch {
    return { error: "That isn't finished yet. Check the brackets and signs." };
  }
  const { letters: all, unknown } = namesIn(node);
  if (unknown.size) return { error: `“${[...unknown][0]}” isn't something I know. To multiply, put a * between the parts.` };
  const letters = [...all].filter((v) => v !== "x" && v !== "y").sort();
  if (letters.length > 5) return { error: "Use at most five letters besides x and y." };

  return { expr, letters, python: pythonOf(node), at: compileNode(node, ["x", "y"], letters) };
}

/* ------------------------------------------------------------------ */
/* Sampling                                                            */
/* ------------------------------------------------------------------ */

export interface Grid {
  n: number;
  domain: Domain;
  /** heights, row by row: index = j * (n + 1) + i */
  z: Float64Array;
  /** true lowest and highest sampled height */
  min: number;
  max: number;
  /** the range that is drawn; smaller than min..max when the surface shoots off to a pole */
  low: number;
  high: number;
  clipped: boolean;
  /** share of the area where the formula has a value */
  defined: number;
}

export function sampleGrid(f: Fn, domain: Domain, n: number): Grid {
  const z = new Float64Array((n + 1) * (n + 1));
  const [x0, x1] = domain.x;
  const [y0, y1] = domain.y;
  let min = Infinity;
  let max = -Infinity;
  const finite: number[] = [];
  for (let j = 0, k = 0; j <= n; j++) {
    const y = y0 + ((y1 - y0) * j) / n;
    for (let i = 0; i <= n; i++, k++) {
      const v = f(x0 + ((x1 - x0) * i) / n, y);
      if (Number.isFinite(v)) {
        z[k] = v;
        if (v < min) min = v;
        if (v > max) max = v;
        if (k % 3 === 0) finite.push(v);
      } else z[k] = NaN;
    }
  }
  let low = min;
  let high = max;
  if (finite.length > 20) {
    finite.sort((a, b) => a - b);
    const q = (t: number) => finite[Math.round(t * (finite.length - 1))];
    const body = q(0.96) - q(0.04);
    if (body > 0) {
      // Only a real spike is cut: one that is many times taller than the rest of the surface
      if (max - q(0.96) > body * 8) high = q(0.96) + body * 0.8;
      if (q(0.04) - min > body * 8) low = q(0.04) - body * 0.8;
    }
  }
  const clipped = low !== min || high !== max;
  if (!(high - low > 1e-9)) {
    const mid = Number.isFinite(low) ? low : 0;
    low = mid - 0.5;
    high = mid + 0.5;
  }
  let count = 0;
  for (let k = 0; k < z.length; k++) if (z[k] === z[k]) count++;
  return { n, domain, z, min, max, low, high, clipped, defined: count / z.length };
}

/** A round step that splits a span into about `target` parts. */
export function niceStep(span: number, target: number): number {
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const r = raw / mag;
  return (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * mag;
}
export function ticks(lo: number, hi: number, target: number): number[] {
  const step = niceStep(hi - lo, target);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
}

/* ------------------------------------------------------------------ */
/* Calculus at a point                                                 */
/* ------------------------------------------------------------------ */

export interface PointFacts {
  x: number; y: number; z: number;
  fx: number; fy: number; fxx: number; fxy: number; fyy: number;
  /** length of the gradient, and the angle of the slope in degrees */
  slope: number; angle: number;
  /** compass direction of steepest climb, degrees anticlockwise from the x axis */
  heading: number;
  gaussian: number; mean: number;
}

export function pointFacts(f: Fn, x: number, y: number, size: number): PointFacts {
  const h = size * 1e-5;
  const H = size * 2e-4;
  const z = f(x, y);
  const fx = (f(x + h, y) - f(x - h, y)) / (2 * h);
  const fy = (f(x, y + h) - f(x, y - h)) / (2 * h);
  const fxx = (f(x + H, y) - 2 * z + f(x - H, y)) / (H * H);
  const fyy = (f(x, y + H) - 2 * z + f(x, y - H)) / (H * H);
  const fxy = (f(x + H, y + H) - f(x + H, y - H) - f(x - H, y + H) + f(x - H, y - H)) / (4 * H * H);
  const slope = Math.hypot(fx, fy);
  const w = 1 + fx * fx + fy * fy;
  return {
    x, y, z, fx, fy, fxx, fxy, fyy, slope,
    angle: (Math.atan(slope) * 180) / Math.PI,
    heading: ((Math.atan2(fy, fx) * 180) / Math.PI + 360) % 360,
    gaussian: (fxx * fyy - fxy * fxy) / (w * w),
    mean: ((1 + fy * fy) * fxx - 2 * fx * fy * fxy + (1 + fx * fx) * fyy) / (2 * Math.pow(w, 1.5)),
  };
}

/* ------------------------------------------------------------------ */
/* Features of the whole surface                                       */
/* ------------------------------------------------------------------ */

export type FeatureKind = "max" | "min" | "saddle" | "flat";
export interface Feature {
  kind: FeatureKind;
  x: number; y: number; z: number;
  /** stands for a whole curve of level points, such as the rim of a crater */
  curve?: boolean;
  /** a corner or cusp, where the slope jumps instead of passing through zero */
  sharp?: boolean;
}

export function findFeatures(f: Fn, domain: Domain, n = 90): Feature[] {
  const [x0, x1] = domain.x;
  const [y0, y1] = domain.y;
  // Offset, so symmetric surfaces do not put their features exactly on grid lines
  const dx = (x1 - x0) / (n + 0.37);
  const dy = (y1 - y0) / (n + 0.37);
  const size = Math.max(x1 - x0, y1 - y0);
  const h = size * 1e-5;
  const gx = (x: number, y: number) => (f(x + h, y) - f(x - h, y)) / (2 * h);
  const gy = (x: number, y: number) => (f(x, y + h) - f(x, y - h)) / (2 * h);
  const W = n + 1;
  const X = new Float64Array(W * W);
  const Y = new Float64Array(W * W);
  let steep = 0;
  for (let j = 0, k = 0; j < W; j++) {
    for (let i = 0; i < W; i++, k++) {
      const x = x0 + (i + 0.17) * dx;
      const y = y0 + (j + 0.17) * dy;
      X[k] = gx(x, y);
      Y[k] = gy(x, y);
      const s = Math.hypot(X[k], Y[k]);
      if (Number.isFinite(s)) steep += s;
    }
  }
  steep = steep / (W * W) || 1;
  const inside = (x: number, y: number) => x >= x0 - 1e-9 && x <= x1 + 1e-9 && y >= y0 - 1e-9 && y <= y1 + 1e-9;
  const mixed = (a: number, b: number, c: number, d: number) => Math.min(a, b, c, d) <= 0 && Math.max(a, b, c, d) >= 0;
  const found: Feature[] = [];
  const known = (x: number, y: number, r: number) => found.some((p) => Math.hypot(p.x - x, p.y - y) < r);

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * W + i;
      if (!mixed(X[k], X[k + 1], X[k + W], X[k + W + 1]) || !mixed(Y[k], Y[k + 1], Y[k + W], Y[k + W + 1])) continue;
      const sx = x0 + (i + 0.67) * dx;
      const sy = y0 + (j + 0.67) * dy;
      let x = sx;
      let y = sy;
      let settled = false;
      for (let step = 0; step < 24; step++) {
        const p = pointFacts(f, x, y, size);
        const det = p.fxx * p.fyy - p.fxy * p.fxy;
        const norm = p.fxx ** 2 + 2 * p.fxy ** 2 + p.fyy ** 2;
        if (!Number.isFinite(det) || !Number.isFinite(p.slope)) break;
        if (p.slope < steep * 1e-6) {
          settled = true;
          break;
        }
        // Damped, so a nearly level direction cannot throw the search across the surface
        const damp = norm * 1e-6;
        const mx = (p.fxx * p.fx + p.fxy * p.fy), my = (p.fxy * p.fx + p.fyy * p.fy);
        const a = p.fxx ** 2 + p.fxy ** 2 + damp, b = p.fxy * (p.fxx + p.fyy), c = p.fxy ** 2 + p.fyy ** 2 + damp;
        const D = a * c - b * b;
        if (!(Math.abs(D) > 0)) break;
        const ux = (c * mx - b * my) / D;
        const uy = (a * my - b * mx) / D;
        x -= ux;
        y -= uy;
        if (Math.hypot(x - sx, y - sy) > 4 * Math.hypot(dx, dy)) break;
        if (Math.hypot(ux, uy) < size * 1e-9) {
          settled = p.slope < steep * 1e-4;
          break;
        }
      }
      if (settled) {
        if (!inside(x, y) || known(x, y, size * 2e-3)) continue;
        const p = pointFacts(f, x, y, size);
        const det = p.fxx * p.fyy - p.fxy * p.fxy;
        const norm = p.fxx ** 2 + 2 * p.fxy ** 2 + p.fyy ** 2;
        const typical = steep / size;
        const level = Math.sqrt(norm) < typical * 1e-3 || Math.abs(det) < norm * 1e-3;
        found.push({ kind: level ? "flat" : det < 0 ? "saddle" : p.fxx < 0 ? "max" : "min", x, y, z: p.z });
        continue;
      }
      // No smooth level point here, but it may be a tip: walk uphill, then downhill, and see whether it stays
      for (const sign of [1, -1] as const) {
        let px = sx;
        let py = sy;
        let best = f(px, py);
        for (let step = Math.max(dx, dy); step > size * 1e-8; ) {
          let moved = false;
          for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
            const v = f(px + ux * step, py + uy * step);
            if (sign * v > sign * best) {
              best = v;
              px += ux * step;
              py += uy * step;
              moved = true;
              break;
            }
          }
          if (Math.hypot(px - sx, py - sy) > 2.5 * Math.hypot(dx, dy)) break;
          if (!moved) step /= 2;
        }
        const around = [0, 1, 2, 3, 4, 5, 6, 7].map((a) => f(px + Math.cos((a * Math.PI) / 4) * size * 1e-4, py + Math.sin((a * Math.PI) / 4) * size * 1e-4));
        const tip = Math.hypot(px - sx, py - sy) <= 2.5 * Math.hypot(dx, dy) && around.every((v) => sign * (best - v) > steep * size * 1e-6);
        if (tip && Number.isFinite(best) && Math.abs(best) < 1e9 && inside(px, py) && !known(px, py, size * 4e-3)) {
          found.push({ kind: sign > 0 ? "max" : "min", x: px, y: py, z: best, sharp: true });
          break;
        }
      }
    }
  }

  // Level points that touch each other in a chain are one curve, not many points
  const flats = found.filter((p) => p.kind === "flat");
  const rest = found.filter((p) => p.kind !== "flat");
  const heights: Feature[][] = [];
  const spread = Math.max(...found.map((p) => p.z), 0) - Math.min(...found.map((p) => p.z), 0) || 1;
  for (const p of flats) {
    const group = heights.find((g) => Math.abs(g[0].z - p.z) < spread * 1e-3);
    if (group) group.push(p);
    else heights.push([p]);
  }
  const curves = heights.map((g): Feature => {
    if (g.length < 6) return classifyFlat(f, g[0], size);
    const p = g[0];
    const r = size * 0.012;
    const near = [0, 1, 2, 3, 4, 5, 6, 7].map((a) => f(p.x + Math.cos((a * Math.PI) / 4) * r, p.y + Math.sin((a * Math.PI) / 4) * r) - p.z);
    const tiny = Math.max(...near.map(Math.abs)) * 0.02;
    const kind: FeatureKind = near.every((v) => v > -tiny) ? "min" : near.every((v) => v < tiny) ? "max" : "flat";
    return { ...p, kind, curve: true };
  });
  const order: Record<FeatureKind, number> = { max: 0, min: 1, saddle: 2, flat: 3 };
  // Searching ends within a hair of the true point; a hair from zero is zero
  const zero = (v: number, scale: number) => (Math.abs(v) < scale * 1e-6 ? 0 : v);
  const tidy = [...rest, ...curves].map((p) => ({ ...p, x: zero(p.x, size), y: zero(p.y, size), z: zero(p.z, steep * size * 1e-3) }));
  return tidy.sort((a, b) => order[a.kind] - order[b.kind] || (a.kind === "min" ? a.z - b.z : b.z - a.z));
}

/** The second derivatives say nothing at this level point, so look at a small ring around it. */
function classifyFlat(f: Fn, p: Feature, size: number): Feature {
  const near = Array.from({ length: 24 }, (_, a) => f(p.x + Math.cos((a * Math.PI) / 12) * size * 0.01, p.y + Math.sin((a * Math.PI) / 12) * size * 0.01) - p.z);
  const top = Math.max(...near);
  const bottom = Math.min(...near);
  const scale = Math.max(Math.abs(top), Math.abs(bottom));
  if (!(scale > 1e-12)) return p;
  if (bottom > scale * 1e-3) return { ...p, kind: "min" };
  if (top < -scale * 1e-3) return { ...p, kind: "max" };
  return top > scale * 1e-3 && bottom < -scale * 1e-3 ? { ...p, kind: "saddle" } : p;
}

export interface Totals {
  /** double integral over the area shown */
  volume: number;
  area: number;
  average: number;
  /** false when a pole or a gap makes the totals meaningless */
  reliable: boolean;
}

export function totals(f: Fn, domain: Domain, defined: number, clipped: boolean, n = 200): Totals {
  const dx = (domain.x[1] - domain.x[0]) / n;
  const dy = (domain.y[1] - domain.y[0]) / n;
  let volume = 0;
  let area = 0;
  let covered = 0;
  // Midpoints of n x n cells, corrected with the cell corners (Simpson in both directions)
  const g = Math.sqrt(3 / 5) / 2;
  const nodes = [[-g, 5 / 18], [0, 8 / 18], [g, 5 / 18]];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = domain.x[0] + (i + 0.5) * dx;
      const y = domain.y[0] + (j + 0.5) * dy;
      let cell = 0;
      for (const [u, a] of nodes) for (const [v, b] of nodes) cell += a * b * f(x + u * dx, y + v * dy);
      const sx = (f(x + dx / 2, y) - f(x - dx / 2, y)) / dx;
      const sy = (f(x, y + dy / 2) - f(x, y - dy / 2)) / dy;
      const patch = Math.sqrt(1 + sx * sx + sy * sy);
      if (!Number.isFinite(cell) || !Number.isFinite(patch)) continue;
      volume += cell * dx * dy;
      area += patch * dx * dy;
      covered += dx * dy;
    }
  }
  return { volume, area, average: covered ? volume / covered : NaN, reliable: defined > 0.999 && !clipped };
}

/* ------------------------------------------------------------------ */
/* Walking downhill                                                    */
/* ------------------------------------------------------------------ */

export type Method = "gradient" | "momentum" | "adam";
export interface Walk {
  method: Method;
  path: [number, number, number][];
  end: "settled" | "left" | "running";
}

/** A step size that suits this surface: safe for most of it, from how quickly its slope changes. */
export function safeStep(f: Fn, domain: Domain): number {
  const size = Math.max(domain.x[1] - domain.x[0], domain.y[1] - domain.y[0]);
  const bends: number[] = [];
  for (let j = 0; j < 24; j++) {
    for (let i = 0; i < 24; i++) {
      const p = pointFacts(f, domain.x[0] + ((i + 0.5) / 24) * (domain.x[1] - domain.x[0]), domain.y[0] + ((j + 0.5) / 24) * (domain.y[1] - domain.y[0]), size);
      const bend = Math.hypot(p.fxx, p.fxy, p.fxy, p.fyy);
      if (Number.isFinite(bend)) bends.push(bend);
    }
  }
  bends.sort((a, b) => a - b);
  return 0.5 / (bends[Math.floor(bends.length * 0.9)] || 1);
}

export function walkDown(f: Fn, domain: Domain, start: [number, number], method: Method, rate: number, steps = 400): Walk {
  const size = Math.max(domain.x[1] - domain.x[0], domain.y[1] - domain.y[0]);
  const h = size * 1e-5;
  let [x, y] = start;
  let vx = 0, vy = 0, sx = 0, sy = 0;
  const path: Walk["path"] = [[x, y, f(x, y)]];
  for (let t = 1; t <= steps; t++) {
    const gx = (f(x + h, y) - f(x - h, y)) / (2 * h);
    const gy = (f(x, y + h) - f(x, y - h)) / (2 * h);
    if (!Number.isFinite(gx) || !Number.isFinite(gy)) return { method, path, end: "left" };
    let ux: number, uy: number;
    if (method === "adam") {
      vx = 0.9 * vx + 0.1 * gx;
      vy = 0.9 * vy + 0.1 * gy;
      sx = 0.999 * sx + 0.001 * gx * gx;
      sy = 0.999 * sy + 0.001 * gy * gy;
      const a = 1 - 0.9 ** t, b = 1 - 0.999 ** t;
      ux = (rate * (vx / a)) / (Math.sqrt(sx / b) + 1e-12);
      uy = (rate * (vy / a)) / (Math.sqrt(sy / b) + 1e-12);
    } else if (method === "momentum") {
      vx = 0.9 * vx + rate * gx;
      vy = 0.9 * vy + rate * gy;
      ux = vx;
      uy = vy;
    } else {
      ux = rate * gx;
      uy = rate * gy;
    }
    x -= ux;
    y -= uy;
    const z = f(x, y);
    if (x < domain.x[0] || x > domain.x[1] || y < domain.y[0] || y > domain.y[1] || !Number.isFinite(z)) {
      // Stop at the edge itself, so the drawn path does too
      const [px, py] = path[path.length - 1];
      let k = 1;
      if (x !== px) k = Math.min(k, ((x > px ? domain.x[1] : domain.x[0]) - px) / (x - px));
      if (y !== py) k = Math.min(k, ((y > py ? domain.y[1] : domain.y[0]) - py) / (y - py));
      k = Math.max(0, k);
      const ex = px + (x - px) * k, ey = py + (y - py) * k, ez = f(ex, ey);
      if (Number.isFinite(ez)) path.push([ex, ey, ez]);
      return { method, path, end: "left" };
    }
    path.push([x, y, z]);
    if (Math.hypot(ux, uy) < size * 2e-5 && Math.hypot(gx, gy) * rate < size * 2e-4) return { method, path, end: "settled" };
  }
  return { method, path, end: "running" };
}

/* ------------------------------------------------------------------ */
/* Contours                                                            */
/* ------------------------------------------------------------------ */

/** Line pieces of one height, in x and y: [x1, y1, x2, y2, ...] */
export function contourLines(g: Grid, level: number, stride = 1): number[] {
  const out: number[] = [];
  const W = g.n + 1;
  const [x0, x1] = g.domain.x;
  const [y0, y1] = g.domain.y;
  const X = (i: number) => x0 + ((x1 - x0) * i) / g.n;
  const Y = (j: number) => y0 + ((y1 - y0) * j) / g.n;
  for (let j = 0; j + stride <= g.n; j += stride) {
    for (let i = 0; i + stride <= g.n; i += stride) {
      const a = g.z[j * W + i] - level, b = g.z[j * W + i + stride] - level;
      const c = g.z[(j + stride) * W + i + stride] - level, d = g.z[(j + stride) * W + i] - level;
      if (!(a + b + c + d === a + b + c + d)) continue;
      const hits: [number, number][] = [];
      if (a > 0 !== b > 0) hits.push([X(i + (stride * a) / (a - b)), Y(j)]);
      if (b > 0 !== c > 0) hits.push([X(i + stride), Y(j + (stride * b) / (b - c))]);
      if (d > 0 !== c > 0) hits.push([X(i + (stride * d) / (d - c)), Y(j + stride)]);
      if (a > 0 !== d > 0) hits.push([X(i), Y(j + (stride * a) / (a - d))]);
      if (hits.length === 2) out.push(...hits[0], ...hits[1]);
      else if (hits.length === 4) {
        const joined = a + b + c + d > 0 === a > 0;
        out.push(...hits[0], ...hits[joined ? 1 : 3], ...hits[2], ...hits[joined ? 3 : 1]);
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

const place = (g: Grid, i: number, j: number): [number, number, number] => {
  const v = g.z[j * (g.n + 1) + i];
  return [
    g.domain.x[0] + ((g.domain.x[1] - g.domain.x[0]) * i) / g.n,
    g.domain.y[0] + ((g.domain.y[1] - g.domain.y[0]) * j) / g.n,
    Math.min(Math.max(Number.isFinite(v) ? v : g.low, g.low), g.high),
  ];
};

/** A closed solid for 3D printing: 100 mm wide, 50 mm of relief, on a 4 mm base. */
export function toStl(g: Grid): ArrayBuffer {
  const n = g.n;
  const wide = 100 / Math.max(g.domain.x[1] - g.domain.x[0], g.domain.y[1] - g.domain.y[0]);
  const tall = 50 / (g.high - g.low);
  const at = (i: number, j: number, floor = false): [number, number, number] => {
    const [x, y, z] = place(g, i, j);
    return [(x - g.domain.x[0]) * wide, (y - g.domain.y[0]) * wide, floor ? 0 : (z - g.low) * tall + 4];
  };
  const count = n * n * 4 + n * 8;
  const buffer = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buffer);
  view.setUint32(80, count, true);
  let o = 84;
  const tri = (a: number[], b: number[], c: number[]) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(m[0], m[1], m[2]) || 1;
    for (const w of [m[0] / l, m[1] / l, m[2] / l, ...a, ...b, ...c]) {
      view.setFloat32(o, w, true);
      o += 4;
    }
    o += 2;
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      tri(at(i, j), at(i + 1, j), at(i + 1, j + 1));
      tri(at(i, j), at(i + 1, j + 1), at(i, j + 1));
      tri(at(i, j, true), at(i + 1, j + 1, true), at(i + 1, j, true));
      tri(at(i, j, true), at(i, j + 1, true), at(i + 1, j + 1, true));
    }
  }
  for (let i = 0; i < n; i++) {
    const wall = (a: [number, number], b: [number, number]) => {
      tri(at(...a, true), at(...b, true), at(...b));
      tri(at(...a, true), at(...b), at(...a));
    };
    wall([i, 0], [i + 1, 0]);
    wall([i + 1, n], [i, n]);
    wall([0, i + 1], [0, i]);
    wall([n, i], [n, i + 1]);
  }
  return buffer;
}

export function toObj(g: Grid, expr: string): string {
  const W = g.n + 1;
  const lines = [`# z = ${expr}`];
  for (let j = 0; j <= g.n; j++) for (let i = 0; i <= g.n; i++) lines.push(`v ${place(g, i, j).map((v) => +v.toPrecision(8)).join(" ")}`);
  for (let j = 0; j < g.n; j++) {
    for (let i = 0; i < g.n; i++) {
      const k = j * W + i + 1;
      if ([k, k + 1, k + W, k + W + 1].every((v) => Number.isFinite(g.z[v - 1]))) lines.push(`f ${k} ${k + 1} ${k + W + 1} ${k + W}`);
    }
  }
  return lines.join("\n") + "\n";
}

export function toCsv(g: Grid): string {
  const lines = ["x,y,z"];
  for (let j = 0; j <= g.n; j++) {
    for (let i = 0; i <= g.n; i++) {
      const [x, y] = place(g, i, j);
      const z = g.z[j * (g.n + 1) + i];
      lines.push(`${+x.toPrecision(8)},${+y.toPrecision(8)},${Number.isFinite(z) ? +z.toPrecision(10) : ""}`);
    }
  }
  return lines.join("\n") + "\n";
}

export function toPython(s: Surface, values: number[], d: Domain): string {
  return `import numpy as np
import matplotlib.pyplot as plt

${s.letters.map((v, i) => `${v} = ${+values[i].toPrecision(6)}\n`).join("")}x = np.linspace(${d.x[0]}, ${d.x[1]}, 200)
y = np.linspace(${d.y[0]}, ${d.y[1]}, 200)
x, y = np.meshgrid(x, y)
z = ${s.python} + 0 * x

fig, ax = plt.subplots(subplot_kw={"projection": "3d"}, figsize=(9, 7))
ax.plot_surface(x, y, z, cmap="cool", linewidth=0, antialiased=True)
ax.contour(x, y, z, zdir="z", offset=np.nanmin(z), cmap="cool")
ax.set(xlabel="x", ylabel="y", zlabel="z")
plt.show()
`;
}
