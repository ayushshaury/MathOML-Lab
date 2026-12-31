import type { MathNode } from "mathjs";
import { compileFn, math, preprocess } from "./core";

/** What a line typed into the home page playground turned out to be. */
export type Reading =
  | { kind: "surface"; expr: string }
  | { kind: "graph"; expr: string }
  | { kind: "equation"; expr: string; /** left side minus right side, in x */ gap: string }
  | { kind: "number"; expr: string; value: unknown }
  | { kind: "words" }
  | { kind: "unfinished"; hint: string; tool?: string };

type Node = MathNode & { name?: string; isSymbolNode?: boolean; isFunctionNode?: boolean };

const library = math as unknown as Record<string, unknown>;

/** The letters an expression depends on, and any longer names that maths does not know. */
export function namesIn(node: MathNode) {
  const letters = new Set<string>();
  const unknown = new Set<string>();
  node.traverse((n: Node, path: string, parent: MathNode) => {
    if (!n.isSymbolNode || !n.name) return;
    if ((parent as Node | null)?.isFunctionNode && path === "fn") {
      if (typeof library[n.name] !== "function") unknown.add(n.name);
    } else if (n.name === "i" || typeof library[n.name] === "number") {
      return; // a constant such as pi or e
    } else if (n.name.length === 1) {
      letters.add(n.name);
    } else {
      unknown.add(n.name);
    }
  });
  return { letters, unknown };
}

function rename(node: MathNode, from: string): string {
  if (from === "x") return node.toString();
  return node
    .transform((n: Node) => (n.isSymbolNode && n.name === from ? new math.SymbolNode("x") : n))
    .toString();
}

const unfinished = (hint: string, tool?: string): Reading => ({ kind: "unfinished", hint, tool });
const unknownHint = (name: string) => `“${name}” isn't something I know. To multiply, put a * between the parts, like x*sin(x).`;

export function readInput(raw: string): Reading {
  const text = preprocess(raw);
  if (!text) return unfinished("Type some maths, or the name of a tool.");
  const wordy = /^[a-z][a-z0-9 '&-]*$/i.test(text) && /[a-z]{2}/i.test(text);
  if (/^[23]d\b/i.test(text)) return { kind: "words" };

  const sides = text.split(/(?<![<>=!])=(?!=)/);
  if (sides.length > 2) return unfinished("Use one = sign at a time.");
  if (sides.length === 2) {
    const [left, right] = sides.map((s) => s.trim());
    if (!left || !right) return unfinished("Finish both sides of the = sign.");
    try {
      const rightNode = math.parse(right);
      const r = namesIn(rightNode);
      const names = /^(y|f\s*\(\s*x\s*\))$/i.test(left) ? ["x", "a"] : /^(z|f\s*\(\s*x\s*,\s*y\s*\))$/i.test(left) ? ["x", "y", "a"] : null;
      if (names && !r.unknown.size && [...r.letters].every((v) => names.includes(v))) {
        return { kind: names.length === 2 ? "graph" : "surface", expr: right };
      }
      const leftNode = math.parse(left);
      const l = namesIn(leftNode);
      const [stranger] = [...l.unknown, ...r.unknown];
      if (stranger) return unfinished(unknownHint(stranger));
      const letters = [...new Set([...l.letters, ...r.letters])];
      if (!letters.length) return unfinished("There's no unknown to solve for. Add a letter, like x.");
      if (letters.length > 1) return unfinished("This has more than one unknown, so it needs more than one equation.", "system-solver");
      return { kind: "equation", expr: `${left} = ${right}`, gap: `(${rename(leftNode, letters[0])}) - (${rename(rightNode, letters[0])})` };
    } catch {
      return unfinished("That equation isn't finished yet.");
    }
  }

  let node: MathNode;
  try {
    node = math.parse(text);
  } catch {
    return wordy ? { kind: "words" } : unfinished("That isn't finished yet. Check the brackets and signs.");
  }
  const { letters, unknown } = namesIn(node);
  if (unknown.size || !letters.size) {
    if (wordy && unknown.size) return { kind: "words" };
    try {
      const value: unknown = node.evaluate();
      if (value !== undefined && typeof value !== "function") return { kind: "number", expr: text, value };
    } catch {
      /* explained below */
    }
    return unfinished(unknown.size ? unknownHint([...unknown][0]) : "That can't be worked out. Check the values.");
  }
  const only = [...letters];
  if (only.length === 1) return { kind: "graph", expr: only[0] === "x" ? text : rename(node, only[0]) };
  if (only.every((v) => v === "x" || v === "a")) return { kind: "graph", expr: text };
  if (only.every((v) => v === "x" || v === "y" || v === "a")) return { kind: "surface", expr: text };
  return unfinished("Use x for a curve, or x and y for a surface.");
}

/**
 * A window that shows the interesting part of a curve: its roots and turning points, or the given answers.
 * A companion curve gets room too, as long as that does not flatten the first one.
 */
export function frameCurve(expr: string, answers?: number[], companion?: string): { xRange: [number, number]; yRange: [number, number] } {
  const f = compileFn(expr, ["x", "a"]);
  const at = (x: number) => f(x, 1);
  const spots: number[] = [];
  const turning: number[] = [];
  if (answers?.length) {
    spots.push(...answers.slice(0, 12), 0);
  } else {
    const N = 800;
    let before = at(-10);
    let rise = NaN;
    for (let k = 1; k <= N; k++) {
      const x = -10 + (20 * k) / N;
      const y = at(x);
      const climb = y - before;
      if (before * y < 0 || y === 0) spots.push(x);
      if (climb * rise < 0) {
        spots.push(x - 20 / N);
        turning.push(at(x - 20 / N));
      }
      before = y;
      rise = climb;
    }
  }
  const lo = spots.length ? Math.min(...spots) : -1.5;
  const hi = spots.length ? Math.max(...spots) : 1.5;
  const pad = Math.max(2.5, (hi - lo) * 0.3);
  const mid = Math.abs(lo + hi) < 0.6 ? 0 : (lo + hi) / 2;
  const half = answers?.length ? (hi - lo) / 2 + pad : Math.min((hi - lo) / 2 + pad, 10);

  const heights: number[] = [];
  for (let k = 0; k <= 400; k++) {
    const y = at(mid - half + (2 * half * k) / 400);
    if (Number.isFinite(y)) heights.push(y);
  }
  if (!heights.length) return { xRange: [mid - half, mid + half], yRange: [-4, 4] };
  if (answers?.length) {
    for (let k = 1; k + 1 < heights.length; k++) if ((heights[k] - heights[k - 1]) * (heights[k + 1] - heights[k]) < 0) turning.push(heights[k]);
  }
  heights.sort((a, b) => a - b);
  const cut = (q: number) => heights[Math.round(q * (heights.length - 1))];
  // Poles reach any height, so the ends count only when they are close to the rest of the curve
  const reach = (cut(0.97) - cut(0.03)) * 0.5;
  const near = (y: number) => y >= cut(0.03) - reach && y <= cut(0.97) + reach;
  let bottom = Math.min(near(cut(0)) ? cut(0) : cut(0.03), 0);
  let top = Math.max(near(cut(1)) ? cut(1) : cut(0.97), 0);
  // A curve that shoots off at the sides would flatten its own turning points, so they set the scale
  const turns = turning.filter((y) => Number.isFinite(y) && near(y));
  const span = turns.length ? Math.max(...turns, 0) - Math.min(...turns, 0) : 0;
  if (span > 1e-6) {
    const extra = span * (answers?.length ? 5 : 1);
    bottom = Math.max(bottom, Math.min(...turns, 0) - extra);
    top = Math.min(top, Math.max(...turns, 0) + extra);
  }
  if (companion && top > bottom) {
    const g = compileFn(companion, ["x", "a"]);
    const others: number[] = [];
    for (let k = 0; k <= 200; k++) {
      const y = g(mid - half + (2 * half * k) / 200, 1);
      if (Number.isFinite(y)) others.push(y);
    }
    const tall = top - bottom;
    bottom = Math.min(bottom, Math.max(Math.min(...others, bottom), bottom - tall * 0.6));
    top = Math.max(top, Math.min(Math.max(...others, top), top + tall * 0.6));
  }
  const room = (top - bottom || 2) * 0.12;
  return { xRange: [mid - half, mid + half], yRange: [bottom - room, top + room] };
}

export interface Extreme {
  value: number;
  /** left out when the same height is reached in several places */
  at?: [number, number];
}

/** Highest and lowest point of a surface over the square from -size to size. */
export function surfaceExtremes(expr: string, size = 5): { high: Extreme; low: Extreme } | null {
  const f = compileFn(expr, ["x", "y", "a"]);
  const N = 80;
  const points: [number, number, number][] = [];
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const x = -size + (2 * size * i) / N;
      const y = -size + (2 * size * j) / N;
      const z = f(x, y, 1);
      if (Number.isFinite(z)) points.push([x, y, z]);
    }
  }
  if (!points.length) return null;
  const find = (sign: 1 | -1): Extreme => {
    let [x, y, z] = points.reduce((best, p) => (sign * p[2] > sign * best[2] ? p : best));
    const start: [number, number] = [x, y];
    const first = z;
    for (let step = size / N; step > 1e-7; step /= 2) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = Math.min(size, Math.max(-size, x + dx * step));
        const ny = Math.min(size, Math.max(-size, y + dy * step));
        const nz = f(nx, ny, 1);
        if (Number.isFinite(nz) && sign * nz > sign * z) [x, y, z] = [nx, ny, nz];
      }
    }
    if (Math.abs(z) > 1000 * Math.max(Math.abs(first), 1)) return { value: sign * Infinity };
    const spread = Math.abs(points.reduce((m, p) => Math.max(m, Math.abs(p[2] - z)), 0));
    const repeated = points.some((p) => Math.abs(p[2] - z) <= spread * 0.004 && Math.hypot(p[0] - start[0], p[1] - start[1]) > size * 0.15);
    return { value: z, at: repeated ? undefined : [x, y] };
  };
  return { high: find(1), low: find(-1) };
}
