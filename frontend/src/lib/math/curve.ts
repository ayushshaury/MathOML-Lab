/**
 * The maths behind the 2D Graphing Calculator: reading what is typed, and everything read off a curve.
 * Nothing here touches the screen.
 */
import type { MathNode } from "mathjs";
import { math, preprocess, toTex } from "./core";
import { namesIn } from "./read-input";
import { compileNode, pythonOf } from "./surface";

export type Curve = (x: number) => number;
export type Op = "=" | "<" | ">" | "<=" | ">=";
export type Values = Record<string, number>;

/** A line with its sliders' values filled in, ready to draw. */
export type Live =
  | { kind: "y"; f: Curve }
  | { kind: "x"; f: Curve }
  | { kind: "relation"; F: (x: number, y: number) => number; op: Op }
  | { kind: "param" | "polar"; x: Curve; y: Curve }
  | { kind: "points"; points: [number, number][] };

export interface Line {
  kind: Live["kind"];
  tex: string;
  /** letters that become sliders */
  letters: string[];
  /** for y = f(x): the right side, for its symbolic slope and its Taylor polynomial */
  node?: MathNode;
  /** lines of Python that draw it, or empty */
  python: string;
  build: (values: Values) => Live;
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

const HINT = "That isn't finished yet. Check the brackets and signs.";

function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if ("([{".includes(text[i])) depth++;
    else if (")]}".includes(text[i])) depth--;
    else if (text[i] === "," && !depth) {
      parts.push(text.slice(from, i));
      from = i + 1;
    }
  }
  return [...parts, text.slice(from)].map((s) => s.trim());
}

/** "(a, b)" as its two halves, when the whole text is one such pair */
function pair(text: string): [string, string] | null {
  if (!/^\(.*\)$/.test(text)) return null;
  let depth = 0;
  for (let i = 0; i < text.length - 1; i++) {
    if (text[i] === "(") depth++;
    if (text[i] === ")" && !--depth) return null;
  }
  const halves = splitTop(text.slice(1, -1));
  return halves.length === 2 && halves[0] && halves[1] ? [halves[0], halves[1]] : null;
}

class Problem extends Error {}

function parse(text: string): { node: MathNode; letters: Set<string> } {
  let node: MathNode;
  try {
    node = math.parse(text);
  } catch {
    throw new Problem(HINT);
  }
  const { letters, unknown } = namesIn(node);
  if (unknown.size) throw new Problem(`“${[...unknown][0]}” isn't something I know. To multiply, put a * between the parts.`);
  return { node, letters };
}

const tidyTex = (node: MathNode) => toTex(node).replace(/\\mathrm\{([a-zA-Z])\}/g, "$1");
const angleTex = (node: MathNode) => tidyTex(node.transform((n) => ((n as unknown as { name?: string }).name === "t" && n.type === "SymbolNode" ? new math.SymbolNode("theta") : n)));

export function readLine(raw: string): Line | { error: string } {
  const text = preprocess(raw.replace(/θ|\btheta\b/gi, "t").replace(/≤/g, "<=").replace(/≥/g, ">=")).trim();
  if (!text) return { error: "" };
  try {
    return read(text);
  } catch (e) {
    return { error: e instanceof Problem ? e.message : HINT };
  }
}

function read(text: string): Line {
  const make = (own: string[], nodes: MathNode[], sets: Set<string>[]) => {
    const letters = [...new Set(sets.flatMap((s) => [...s]))].filter((v) => !own.includes(v)).sort();
    if (letters.length > 5) throw new Problem("Use at most five letters with sliders in one line.");
    const fs = nodes.map((n) => compileNode(n, own, letters));
    return { letters, with: (values: Values) => fs.map((f) => f(letters.map((v) => values[v] ?? 1))) };
  };

  /* Points, or a curve drawn by t */
  const pieces = splitTop(text);
  const pairs = pieces.map(pair);
  if (pairs.every((p) => p)) {
    const read = pairs.flat().map((p) => parse(p!));
    const sets = read.map((r) => r.letters);
    const nodes = read.map((r) => r.node);
    if (sets.some((s) => s.has("x") || s.has("y"))) throw new Problem("In a pair, use t: (cos(t), sin(t)). Or use numbers for a point.");
    if (sets.some((s) => s.has("t"))) {
      if (pairs.length > 1) throw new Problem("Give each curve its own line.");
      const m = make(["t"], nodes, sets);
      const [px, py] = nodes.map((n) => pythonOf(n));
      return {
        kind: "param", letters: m.letters, tex: `\\left(${tidyTex(nodes[0])},\\; ${tidyTex(nodes[1])}\\right)`,
        python: px && py ? `ax.plot(${px} + 0*t, ${py} + 0*t)` : "",
        build: (v) => {
          const [x, y] = m.with(v);
          return { kind: "param", x: (t) => x(t, 0), y: (t) => y(t, 0) };
        },
      };
    }
    const m = make([], nodes, sets);
    const code = nodes.map((n) => pythonOf(n));
    return {
      kind: "points", letters: m.letters, tex: nodes.length > 12 ? `\\text{${nodes.length / 2} points}` : pairs.map((_, i) => `(${tidyTex(nodes[2 * i])}, ${tidyTex(nodes[2 * i + 1])})`).join(",\\;"),
      python: code.every(Boolean) ? `ax.plot([${code.filter((_, i) => i % 2 === 0)}], [${code.filter((_, i) => i % 2)}], "o")` : "",
      build: (v) => {
        const all = m.with(v).map((f) => f(0, 0));
        return { kind: "points", points: pairs.map((_, i) => [all[2 * i], all[2 * i + 1]]) };
      },
    };
  }

  const cut = text.split(/(<=|>=|(?<![<>=!])=(?!=)|<|>)/);
  if (cut.length > 3) throw new Problem("Use one = or < sign in each line.");
  if (cut.length === 3) {
    const [left, op, right] = [cut[0].trim(), cut[1] as Op, cut[2].trim()];
    if (!left || !right) throw new Problem("Finish both sides of the sign.");
    const R = parse(right);
    if (op === "=" && /^(y|f\s*\(\s*x\s*\))$/i.test(left) && !R.letters.has("y")) return explicit(R.node, R.letters);
    if (op === "=" && /^r$/i.test(left) && !R.letters.has("x") && !R.letters.has("y")) {
      const m = make(["t"], [R.node], [R.letters]);
      const code = pythonOf(R.node);
      return {
        kind: "polar", letters: m.letters, tex: `r = ${angleTex(R.node)}`, python: code ? `r = ${code} + 0*t; ax.plot(r*np.cos(t), r*np.sin(t))` : "",
        build: (v) => {
          const [r] = m.with(v);
          return { kind: "polar", x: (t) => r(t, 0) * Math.cos(t), y: (t) => r(t, 0) * Math.sin(t) };
        },
      };
    }
    if (op === "=" && /^x$/i.test(left) && !R.letters.has("x")) {
      const m = make(["y"], [R.node], [R.letters]);
      const code = pythonOf(R.node);
      return {
        kind: "x", letters: m.letters, tex: `x = ${tidyTex(R.node)}`, python: code ? `ax.plot(${code} + 0*y, y)` : "",
        build: (v) => {
          const [f] = m.with(v);
          return { kind: "x", f: (y) => f(y, 0) };
        },
      };
    }
    const L = parse(left);
    if (!["x", "y"].some((v) => L.letters.has(v) || R.letters.has(v))) throw new Problem("Use x and y, like x^2 + y^2 = 25.");
    const m = make(["x", "y"], [L.node, R.node], [L.letters, R.letters]);
    const big = (v: string) => (v === "x" ? "X" : v === "y" ? "Y" : v);
    const [a, b] = [pythonOf(L.node, big), pythonOf(R.node, big)];
    const gap = `(${a}) - (${b}) + 0*X`;
    return {
      kind: "relation", letters: m.letters, tex: `${tidyTex(L.node)} ${{ "=": "=", "<": "<", ">": ">", "<=": "\\le", ">=": "\\ge" }[op]} ${tidyTex(R.node)}`,
      python: a && b ? (op === "=" ? `ax.contour(X, Y, ${gap}, levels=[0])` : `ax.contourf(X, Y, ${gap}, levels=${op[0] === "<" ? "[-np.inf, 0]" : "[0, np.inf]"}, alpha=0.3)`) : "",
      build: (v) => {
        const [l, r] = m.with(v);
        return { kind: "relation", op, F: (x, y) => l(x, y) - r(x, y) };
      },
    };
  }

  const one = parse(text);
  if (one.letters.has("y")) throw new Problem("Add an = sign, like x^2 + y^2 = 25. For z = f(x, y), open the 3D Surface Plotter.");
  if (one.letters.size === 1 && one.letters.has("t")) {
    const node = one.node.transform((n) => (n.type === "SymbolNode" && (n as unknown as { name: string }).name === "t" ? new math.SymbolNode("x") : n));
    return explicit(node, new Set(["x"]));
  }
  return explicit(one.node, one.letters);

  function explicit(node: MathNode, set: Set<string>): Line {
    const m = make(["x"], [node], [set]);
    const code = pythonOf(node);
    return {
      kind: "y", letters: m.letters, node, tex: `y = ${tidyTex(node)}`, python: code ? `ax.plot(x, ${code} + 0*x)` : "",
      build: (v) => {
        const [f] = m.with(v);
        return { kind: "y", f: (x) => f(x, 0) };
      },
    };
  }
}

/* ------------------------------------------------------------------ */
/* Slopes                                                              */
/* ------------------------------------------------------------------ */

/** The slope at x. `span` is the width being looked at, which sets how close together the samples are. */
export function slopeAt(f: Curve, x: number, span: number): number {
  const h = span * 2e-4;
  const v = (f(x - 2 * h) - 8 * f(x - h) + 8 * f(x + h) - f(x + 2 * h)) / (12 * h);
  return Number.isFinite(v) ? v : (f(x + h) - f(x - h)) / (2 * h);
}
export function bendAt(f: Curve, x: number, span: number): number {
  const h = span * 1e-3;
  return (-f(x - 2 * h) + 16 * f(x - h) - 30 * f(x) + 16 * f(x + h) - f(x + 2 * h)) / (12 * h * h);
}

/* ------------------------------------------------------------------ */
/* Special points                                                      */
/* ------------------------------------------------------------------ */

export type SpotKind = "root" | "max" | "min" | "bend" | "cross" | "start" | "hole";
export interface Spot {
  kind: SpotKind;
  x: number;
  y: number;
  /** a corner or cusp */
  sharp?: boolean;
}
export interface Study {
  spots: Spot[];
  /** upright lines the curve shoots along */
  walls: number[];
  /** what the curve settles towards far to the left and right: y = m x + b */
  far: { side: "left" | "right" | "both"; m: number; b: number }[];
  symmetry: "even" | "odd" | null;
  period: number | null;
  low: number;
  high: number;
  /** stretches of the view on which the curve climbs or falls */
  trend: { from: number; to: number; up: boolean }[];
}

/** Halves an interval until the switch between its two ends is pinned down. */
function pin(at: (x: number) => boolean, a: number, b: number): number {
  const first = at(a);
  for (let i = 0; i < 70; i++) {
    const m = (a + b) / 2;
    if (m === a || m === b) break;
    if (at(m) === first) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

const snap = (v: number, span: number) => {
  if (Math.abs(v) < span * 1e-7) return 0;
  const r = Math.round(v * 1e4) / 1e4;
  return Math.abs(v - r) < span * 1e-8 ? r : v;
};

export function rootsOf(f: Curve, lo: number, hi: number, n = 1500): number[] {
  const span = hi - lo;
  // Just off the round numbers and the middle, so roots and poles there are crossed rather than hit
  const X = (i: number) => lo + (span * (i + 0.137)) / (n + 0.41);
  const y = Array.from({ length: n + 1 }, (_, i) => f(X(i)));
  const typical = y.filter(Number.isFinite).map(Math.abs).sort((a, b) => a - b);
  const scale = typical[Math.floor(typical.length / 2)] || 1;
  const out: number[] = [];
  const add = (x: number) => {
    const v = snap(x, span);
    if (v >= lo && v <= hi && !out.some((q) => Math.abs(q - v) < span * 1e-6)) out.push(v);
  };
  for (let i = 0; i < n; i++) {
    const [a, b] = [y[i], y[i + 1]];
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      // A curve can begin or end on the axis, as sqrt(x) does
      if (Number.isFinite(a) !== Number.isFinite(b)) {
        const e = pin((x) => Number.isFinite(f(x)), X(i), X(i + 1));
        if ([e - span * 1e-13, e + span * 1e-13, snap(e, span)].some((x) => Math.abs(f(x)) < scale * 1e-5)) add(e);
      }
      continue;
    }
    if (a > 0 !== b > 0) {
      const x = pin((q) => f(q) > 0, X(i), X(i + 1));
      if (Math.abs(f(x)) <= Math.min(Math.abs(a), Math.abs(b)) + scale * 1e-9) add(x);
    } else if (i && Math.abs(a) < Math.abs(y[i - 1]) && Math.abs(a) <= Math.abs(b) && a > 0 === y[i - 1] > 0) {
      // It may touch the axis without crossing it
      let [l, r] = [X(i - 1), X(i + 1)];
      for (let k = 0; k < 80; k++) {
        const [p, q] = [l + (r - l) * 0.382, l + (r - l) * 0.618];
        if (Math.abs(f(p)) < Math.abs(f(q))) r = q;
        else l = p;
      }
      if (Math.abs(f((l + r) / 2)) < scale * 1e-10) add(Math.round(((l + r) / 2) * 1e6) / 1e6);
    }
  }
  return out.sort((a, b) => a - b);
}

export function studyCurve(f: Curve, lo: number, hi: number): Study {
  const span = hi - lo;
  const n = 1600;
  const X = (i: number) => lo + (span * (i + 0.137)) / (n + 0.41);
  const y = Array.from({ length: n + 1 }, (_, i) => f(X(i)));
  const real = y.filter(Number.isFinite).sort((a, b) => a - b);
  const spots: Spot[] = [];
  const walls: number[] = [];
  const near = (list: number[], x: number, r = 1e-4) => list.some((q) => Math.abs(q - x) < span * r);
  const body = real.length ? real[Math.floor(real.length * 0.9)] - real[Math.floor(real.length * 0.1)] || Math.abs(real[0]) || 1 : 1;

  /* Upright asymptotes: the closer you look, the bigger it gets */
  const wall = (x: number) => {
    const grows = [1, -1].some((s) => {
      const v = [1e-3, 1e-5, 1e-7].map((d) => Math.abs(f(x + s * d * span)));
      return v.every(Number.isFinite) && v[1] > v[0] + body * 0.02 && v[2] > v[1] + body * 0.02 && v[2] - v[1] > (v[1] - v[0]) * 0.6;
    });
    const at = snap(x, span);
    if (grows && at >= lo && at <= hi && !near(walls, at)) walls.push(at);
  };
  for (let i = 0; i < n; i++) {
    const [a, b] = [y[i], y[i + 1]];
    if (Number.isFinite(a) !== Number.isFinite(b)) wall(pin((x) => Number.isFinite(f(x)), X(i), X(i + 1)));
    else if (Number.isFinite(a) && a > 0 !== b > 0 && Math.abs(a - b) > body * 0.05) wall(pin((x) => f(x) > 0, X(i), X(i + 1)));
    else if (i && Math.abs(a) > Math.abs(y[i - 1]) && Math.abs(a) >= Math.abs(b) && Math.abs(a) > body * 3) {
      let [l, r] = [X(i - 1), X(i + 1)];
      for (let k = 0; k < 60; k++) {
        const [p, q] = [l + (r - l) * 0.382, l + (r - l) * 0.618];
        if (Math.abs(f(p)) > Math.abs(f(q))) r = q;
        else l = p;
      }
      wall((l + r) / 2);
    }
  }

  for (const x of rootsOf(f, lo, hi)) if (!near(walls, x)) spots.push({ kind: "root", x, y: 0 });
  if (lo <= 0 && hi >= 0 && Number.isFinite(f(0)) && f(0) !== 0) spots.push({ kind: "start", x: 0, y: f(0) });

  /* Peaks and lows, from where it turns round; this finds corners too */
  const d = (x: number) => slopeAt(f, x, span);
  let way = 0; // climbing or falling
  let last = 0; // where it last really moved; a flat stretch in between is one long top or bottom
  for (let i = 1; i <= n; i++) {
    if (!Number.isFinite(y[i]) || !Number.isFinite(y[last])) {
      way = 0;
      last = i;
      continue;
    }
    if (Math.abs(y[i] - y[last]) <= Math.max(body * 1e-13, Math.abs(y[i]) * 1e-15)) continue;
    const next = y[i] > y[last] ? 1 : -1;
    const [was, from] = [way, last];
    way = next;
    last = i;
    if (!was || was === next) continue;
    const kind = was > 0 ? "max" : "min";
    const b = y[from];
    const s = was;
    let [l, r] = [X(Math.max(from - 1, 0)), X(i)];
    for (let k = 0; k < 90; k++) {
      const [p, q] = [l + (r - l) * 0.382, l + (r - l) * 0.618];
      if (s * f(p) > s * f(q)) r = q;
      else l = p;
    }
    let x = (l + r) / 2;
    if (near(walls, x, 2e-3)) continue;
    const h = span * 1e-5;
    const [before, after] = [(f(x) - f(x - h)) / h, (f(x + h) - f(x)) / h];
    const sharp = Math.abs(before - after) > (Math.abs(before) + Math.abs(after)) * 0.5 && Math.abs(before - after) > (body / span) * 0.05;
    if (!sharp) {
      // The top of a smooth hill is too flat to compare heights; where the slope is zero is sharper
      const [p, q] = [x - span * 5e-4, x + span * 5e-4];
      if (d(p) > 0 !== d(q) > 0) x = pin((v) => d(v) > 0, p, q);
    }
    if (Math.abs(f(x) - b) > body && Math.abs(f(x)) > body * 1e3) continue;
    // A jump looks like a turn, but its two sides do not meet
    if (Math.abs(f(x - span * 1e-9) - f(x + span * 1e-9)) > body * 1e-3) continue;
    x = snap(x, span);
    spots.push({ kind, x, y: snap(f(x), body), ...(sharp ? { sharp } : {}) });
  }

  /* Where the bend changes sides */
  const m = 700;
  const B = (i: number) => lo + (span * (i + 0.291)) / (m + 0.6);
  const bends = Array.from({ length: m + 1 }, (_, i) => bendAt(f, B(i), span));
  const strong = [...bends].filter(Number.isFinite).map(Math.abs).sort((a, b) => a - b);
  const typical = strong[Math.floor(strong.length * 0.6)] || 0;
  // Second differences of a straight line are rounding noise, not bends
  const size = real.map(Math.abs).sort((a, b) => a - b)[Math.floor(real.length * 0.8)] ?? 0; // one sample beside a pole must not count
  const noise = (size * 2e-15) / (span * 1e-3) ** 2 * 50;
  if (typical > noise) {
    for (let i = 1; i < m - 1; i++) {
      const [z, a, b, c] = [bends[i - 1], bends[i], bends[i + 1], bends[i + 2]];
      if (![z, a, b, c].every(Number.isFinite) || a > 0 === b > 0 || z > 0 !== a > 0 || b > 0 !== c > 0) continue;
      if (Math.max(Math.abs(z), Math.abs(c)) < Math.max(typical * 1e-4, noise)) continue;
      const x = pin((q) => bendAt(f, q, span) > 0, B(i), B(i + 1));
      if (near(walls, x, 4e-3) || spots.some((s) => s.sharp && Math.abs(s.x - x) < span * 4e-3)) continue;
      if (Math.abs(f(x - span * 1e-9) - f(x + span * 1e-9)) > body * 1e-3) continue;
      spots.push({ kind: "bend", x: snap(x, span), y: snap(f(x), body) });
    }
  }

  /* Single missing points, as in sin(x)/x at 0: only looked for at round numbers */
  const unit = span > 60 ? 1 : 0.5;
  for (let x = Math.ceil(lo / unit) * unit; x <= hi; x += unit) {
    if (Number.isFinite(f(x))) continue;
    const [l, r] = [f(x - span * 1e-6), f(x + span * 1e-6)];
    if (Number.isFinite(l) && Number.isFinite(r) && Math.abs(l - r) < body * 1e-3 && !near(walls, x)) spots.push({ kind: "hole", x, y: snap((l + r) / 2, body * 100) });
  }

  /* Far away */
  const far: Study["far"] = [];
  const ends = ([-1, 1] as const).map((s) => {
    const [p, q, r, t] = [1e4, 2.3e4, 7.1e4, 1.9e5].map((x) => f(s * x));
    if (![p, q, r, t].every(Number.isFinite)) return null;
    let slope = (t - r) / (s * (1.9e5 - 7.1e4));
    if (Math.abs(slope - Math.round(slope * 1000) / 1000) < 1e-5) slope = Math.round(slope * 1000) / 1000;
    const c = t - slope * s * 1.9e5;
    const off = Math.abs(p - slope * s * 1e4 - c) + Math.abs(q - slope * s * 2.3e4 - c);
    if (off > 2e-2 * (1 + Math.abs(c))) return null;
    const b = Math.abs(c - Math.round(c * 100) / 100) < 2e-3 ? Math.round(c * 100) / 100 : c;
    return { m: slope, b };
  });
  const straight = typical <= noise; // a straight line is its own asymptote; that says nothing
  if (!straight) {
    const [l, r] = ends;
    if (l && r && Math.abs(l.m - r.m) < 1e-4 && Math.abs(l.b - r.b) < 2e-3) far.push({ side: "both", ...r });
    else {
      if (l) far.push({ side: "left", ...l });
      if (r) far.push({ side: "right", ...r });
    }
  }

  /* Mirror images and repeats, tried at places with nothing special about them */
  const tests = Array.from({ length: 24 }, (_, i) => 0.137 + ((i * 0.61803) % 1) * 9.3);
  const same = (a: number, b: number) => (Number.isFinite(a) || Number.isFinite(b) ? Math.abs(a - b) <= 1e-8 * (1 + Math.abs(a) + Math.abs(b)) : true);
  const known = tests.filter((x) => Number.isFinite(f(x))).length > 8;
  const zero = tests.every((x) => Math.abs(f(x)) < 1e-12);
  const symmetry = !known || zero ? null : tests.every((x) => same(f(x), f(-x))) ? "even" : tests.every((x) => same(f(x), -f(-x))) ? "odd" : null;
  let period: number | null = null;
  const constant = tests.every((x) => same(f(x), f(tests[0])));
  if (known && !constant) {
    const tries = [...Array.from({ length: 144 }, (_, i) => ((i + 1) * Math.PI) / 12), ...Array.from({ length: 160 }, (_, i) => (i + 1) / 8)].sort((a, b) => a - b);
    period = tries.find((T) => tests.every((x) => same(f(x), f(x + T)) && same(f(x), f(x + 2 * T)))) ?? null;
  }

  /* Climbs and falls between the turns */
  const cuts = [lo, ...spots.filter((s) => s.kind === "max" || s.kind === "min").map((s) => s.x), ...walls, hi].sort((a, b) => a - b);
  const trend: Study["trend"] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [a, b] = [cuts[i], cuts[i + 1]];
    if (b - a < span * 1e-3) continue;
    const [p, q] = [f(a + (b - a) * 0.3), f(a + (b - a) * 0.7)];
    if (!Number.isFinite(p) || !Number.isFinite(q) || Math.abs(p - q) <= Math.abs(p) * 1e-14) continue;
    trend.push({ from: a, to: b, up: q > p });
  }
  const order: SpotKind[] = ["root", "start", "max", "min", "bend", "hole", "cross"];
  spots.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.x - b.x);
  return { spots, walls: walls.sort((a, b) => a - b), far, symmetry, period, low: real[0] ?? NaN, high: real[real.length - 1] ?? NaN, trend };
}

export function crossings(f: Curve, g: Curve, lo: number, hi: number): Spot[] {
  const gap = (x: number) => f(x) - g(x);
  // The same curve typed twice meets itself everywhere
  if (Array.from({ length: 9 }, (_, i) => gap(lo + ((hi - lo) * (i + 0.37)) / 9)).every((v) => !Number.isFinite(v) || Math.abs(v) < 1e-12)) return [];
  return rootsOf(gap, lo, hi, 1000).map((x) => ({ kind: "cross", x, y: snap(f(x), 1) }));
}

/* ------------------------------------------------------------------ */
/* Areas                                                               */
/* ------------------------------------------------------------------ */

const NODES = [[0, 128 / 225], [0.538469310105683, 0.478628670499366], [-0.538469310105683, 0.478628670499366], [0.906179845938664, 0.236926885056189], [-0.906179845938664, 0.236926885056189]];
export function integrate(f: Curve, a: number, b: number, cells = 240): number {
  const h = (b - a) / cells;
  let sum = 0;
  for (let i = 0; i < cells; i++) for (const [t, w] of NODES) sum += w * f(a + h * (i + 0.5 + t / 2));
  return (sum * h) / 2;
}

export interface AreaFacts {
  signed: number;
  total: number;
  average: number;
  length: number;
  spun: number;
}
/** Null when the curve has a gap or shoots to infinity between a and b. */
export function areaFacts(f: Curve, g: Curve | null, a: number, b: number): AreaFacts | null {
  if (!(Math.abs(b - a) > 0)) return { signed: 0, total: 0, average: f(a), length: 0, spun: 0 };
  const h: Curve = g ? (x) => f(x) - g(x) : f;
  const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
  const span = hi - lo;
  for (let i = 0; i <= 400; i++) if (!Number.isFinite(h(lo + (span * (i + 0.137)) / 400.3))) return null;
  if (studyCurve(h, lo, hi).walls.length) return null;
  const cuts = [lo, ...rootsOf(h, lo, hi), hi];
  let total = 0;
  for (let i = 0; i + 1 < cuts.length; i++) total += Math.abs(integrate(h, cuts[i], cuts[i + 1]));
  const signed = integrate(h, a, b, 400);
  return {
    signed, total, average: signed / (b - a),
    length: integrate((x) => Math.hypot(1, slopeAt(f, x, span)), lo, hi),
    spun: Math.PI * integrate((x) => (g ? Math.abs(f(x) ** 2 - g(x) ** 2) : f(x) ** 2), lo, hi, 400),
  };
}

export type Rule = "left" | "middle" | "right" | "trapezoid";
/** Strips [x0, x1, height at x0, height at x1] and their sum. */
export function strips(f: Curve, a: number, b: number, n: number, rule: Rule): { bars: [number, number, number, number][]; sum: number } {
  const h = (b - a) / n;
  let sum = 0;
  const bars = Array.from({ length: n }, (_, i): [number, number, number, number] => {
    const x = a + i * h;
    const [p, q] = rule === "trapezoid" ? [f(x), f(x + h)] : Array(2).fill(f(rule === "left" ? x : rule === "right" ? x + h : x + h / 2));
    sum += ((p + q) / 2) * h;
    return [x, x + h, p, q];
  });
  return { bars, sum };
}

/** Length of a curve drawn by t, and the area it goes round. */
export function loopFacts(x: Curve, y: Curve, from: number, to: number): { length: number; area: number; closed: boolean } {
  const n = 6000;
  let length = 0;
  let area = 0;
  let [px, py] = [x(from), y(from)];
  const [sx, sy] = [px, py];
  for (let i = 1; i <= n; i++) {
    const t = from + ((to - from) * i) / n;
    const [qx, qy] = [x(t), y(t)];
    length += Math.hypot(qx - px, qy - py);
    area += (px * qy - qx * py) / 2;
    [px, py] = [qx, qy];
  }
  return { length, area: Math.abs(area), closed: Math.hypot(px - sx, py - sy) < length * 1e-6 };
}

/* ------------------------------------------------------------------ */
/* Getting close to a curve                                            */
/* ------------------------------------------------------------------ */

type AnyNode = MathNode & { name: string; value: unknown; op: string; fn: { name: string }; args: AnyNode[]; content: AnyNode };

/** Taylor coefficients at c up to degree n, worked out exactly by rule. Null for functions without them there. */
export function taylor(node: MathNode, values: Values, c: number, n: number): number[] | null {
  const N = n + 1;
  const flat = (v: number) => Array.from({ length: N }, (_, k) => (k ? 0 : v));
  const mul = (a: number[], b: number[]) => a.map((_, k) => a.slice(0, k + 1).reduce((s, v, j) => s + v * b[k - j], 0));
  const div = (a: number[], b: number[]) => {
    const q: number[] = [];
    for (let k = 0; k < N; k++) q.push((a[k] - q.reduce((s, v, j) => s + v * b[k - j], 0)) / b[0]);
    return q;
  };
  const exp = (a: number[]) => {
    const e = [Math.exp(a[0])];
    for (let k = 1; k < N; k++) e.push(Array.from({ length: k }, (_, j) => (j + 1) * a[j + 1] * e[k - j - 1]).reduce((s, v) => s + v, 0) / k);
    return e;
  };
  /** From a function's value at the start and the series of its slope */
  const grow = (start: number, a: number[], slope: number[]) => {
    const rate = mul(a.map((_, k) => (k + 1 < N ? (k + 1) * a[k + 1] : 0)), slope);
    return a.map((_, k) => (k ? rate[k - 1] / k : start));
  };
  const log = (a: number[]) => grow(Math.log(a[0]), a, div(flat(1), a));
  const turn = (a: number[], hyper: boolean) => {
    const [s, q] = hyper ? [[Math.sinh(a[0])], [Math.cosh(a[0])]] : [[Math.sin(a[0])], [Math.cos(a[0])]];
    for (let k = 1; k < N; k++) {
      let [p, r] = [0, 0];
      for (let j = 1; j <= k; j++) {
        p += j * a[j] * q[k - j];
        r += j * a[j] * s[k - j];
      }
      s.push(p / k);
      q.push((hyper ? r : -r) / k);
    }
    return [s, q];
  };
  const power = (a: number[], r: number): number[] => {
    if (Number.isInteger(r) && r >= 0 && r <= 60) {
      let out = flat(1);
      for (let i = 0; i < r; i++) out = mul(out, a);
      return out;
    }
    if (Number.isInteger(r) && r < 0) return div(flat(1), power(a, -r));
    const p = [Math.pow(a[0], r)];
    for (let k = 1; k < N; k++) p.push(Array.from({ length: k }, (_, i) => (r * (i + 1) - (k - i - 1)) * a[i + 1] * p[k - i - 1]).reduce((s, v) => s + v, 0) / (k * a[0]));
    return p;
  };
  const isFlat = (a: number[]) => a.every((v, k) => !k || v === 0);
  const go = (q: AnyNode): number[] => {
    switch (q.type) {
      case "ParenthesisNode": return go(q.content);
      case "ConstantNode": return flat(Number(q.value));
      case "SymbolNode": {
        if (q.name === "x") return Array.from({ length: N }, (_, k) => (k === 0 ? c : k === 1 ? 1 : 0));
        const known = (math as unknown as Record<string, unknown>)[q.name];
        return flat(typeof known === "number" ? known : values[q.name] ?? 1);
      }
      case "OperatorNode": {
        const a = q.args.map(go);
        if (a.length === 1) return q.op === "-" ? a[0].map((v) => -v) : q.op === "+" ? a[0] : none();
        if (q.op === "+") return a.reduce((s, b) => s.map((v, k) => v + b[k]));
        if (q.op === "-") return a[0].map((v, k) => v - a[1][k]);
        if (q.op === "*") return a.reduce(mul);
        if (q.op === "/") return div(a[0], a[1]);
        if (q.op === "^") return isFlat(a[1]) ? power(a[0], a[1][0]) : exp(mul(a[1], log(a[0])));
        return none();
      }
      case "FunctionNode": {
        const a = q.args.map(go);
        const one = a[0];
        const square = () => mul(one, one);
        const less = (b: number[], s: number) => b.map((v, k) => (k ? s * v : 1 + s * v));
        switch (q.fn.name) {
          case "exp": return exp(one);
          case "log": return a.length === 2 ? div(log(one), log(a[1])) : log(one);
          case "log10": return log(one).map((v) => v / Math.LN10);
          case "log2": return log(one).map((v) => v / Math.LN2);
          case "sqrt": return power(one, 0.5);
          case "cbrt": return one[0] < 0 ? power(one.map((v) => -v), 1 / 3).map((v) => -v) : power(one, 1 / 3);
          case "square": return square();
          case "cube": return mul(one, square());
          case "pow": return isFlat(a[1]) ? power(one, a[1][0]) : exp(mul(a[1], log(one)));
          case "abs": return one[0] === 0 ? none() : one.map((v) => v * Math.sign(one[0]));
          case "sin": return turn(one, false)[0];
          case "cos": return turn(one, false)[1];
          case "tan": return div(...(turn(one, false) as [number[], number[]]));
          case "sec": return div(flat(1), turn(one, false)[1]);
          case "csc": return div(flat(1), turn(one, false)[0]);
          case "cot": return div(turn(one, false)[1], turn(one, false)[0]);
          case "sinh": return turn(one, true)[0];
          case "cosh": return turn(one, true)[1];
          case "tanh": return div(...(turn(one, true) as [number[], number[]]));
          case "atan": return grow(Math.atan(one[0]), one, div(flat(1), less(square(), 1)));
          case "asin": return grow(Math.asin(one[0]), one, power(less(square(), -1), -0.5));
          case "acos": return grow(Math.acos(one[0]), one, power(less(square(), -1), -0.5).map((v) => -v));
        }
      }
    }
    return none();
  };
  const none = (): never => {
    throw new Error("no series");
  };
  try {
    const out = go(node as AnyNode);
    return out.every(Number.isFinite) ? out : null;
  } catch {
    return null;
  }
}

export interface Newton {
  /** each guess, in order */
  x: number[];
  end: "found" | "flat" | "lost" | "wandering";
}
export function newton(f: Curve, start: number, span: number, max = 25): Newton {
  const x = [start];
  for (let i = 0; i < max; i++) {
    const at = x[x.length - 1];
    const y = f(at);
    if (!Number.isFinite(y)) return { x, end: "lost" };
    if (Math.abs(y) < 1e-13) return { x, end: "found" };
    // Close steps need a close look, so the samples draw together as it homes in
    const near = Math.max(Math.min(span, Math.abs(at - (x[x.length - 2] ?? at - span)) * 5), span * 1e-3);
    const m = slopeAt(f, at, near);
    if (!Number.isFinite(m) || Math.abs(m) < 1e-9 * (Math.abs(y) / span + 1e-30) || m === 0) return { x, end: "flat" };
    const next = at - y / m;
    if (Math.abs(next) > 1e7) return { x: [...x, next], end: "lost" };
    x.push(next);
    if (Math.abs(next - at) < 1e-10 * (1 + Math.abs(next))) return { x, end: "found" };
  }
  return { x, end: "wandering" };
}

/* ------------------------------------------------------------------ */
/* Numbers as people write them                                        */
/* ------------------------------------------------------------------ */

/** "2π/3" or "√2" when the number is one of those, otherwise null. */
export function exact(v: number): string | null {
  if (!Number.isFinite(v) || Math.abs(v) < 1e-9) return null;
  const sign = v < 0 ? "−" : "";
  const a = Math.abs(v);
  for (const d of [1, 2, 3, 4, 6]) {
    const k = (a * d) / Math.PI;
    const n = Math.round(k);
    if (n && n < 200 && Math.abs(k - n) < 2e-7 * n) return `${sign}${n === 1 ? "" : n}π${d === 1 ? "" : `/${d}`}`;
  }
  const s = a * a;
  const n = Math.round(s);
  if (n > 1 && n < 200 && Math.abs(s - n) < 1e-7 && !Number.isInteger(Math.sqrt(n))) {
    let out = 1;
    let left = n;
    for (let q = 14; q > 1; q--) if (left % (q * q) === 0) {
      out *= q;
      left /= q * q;
    }
    return `${sign}${out === 1 ? "" : out}√${left}`;
  }
  return null;
}
