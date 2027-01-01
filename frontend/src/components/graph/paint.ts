/** Drawing lines of every kind onto a flat canvas. Used by the big graph and by the small pictures in the library. */
import { ticks } from "@/lib/math/surface";
import type { Curve, Live } from "@/lib/math/curve";

export interface Frame {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** size of the canvas in CSS pixels */
  w: number;
  h: number;
}

export const LINE_COLORS = {
  light: ["#0071e3", "#d97706", "#059669", "#7c3aed", "#e11d48", "#0891b2", "#a16207", "#c026d3"],
  dark: ["#2997ff", "#d98a1f", "#10a37f", "#9d6bff", "#f0385c", "#0e9fc0", "#b8921a", "#d052e0"],
};

export const toX = (f: Frame, x: number) => ((x - f.x0) / (f.x1 - f.x0)) * f.w;
export const toY = (f: Frame, y: number) => ((f.y1 - y) / (f.y1 - f.y0)) * f.h;

/**
 * Follows y = f(x) across the frame, one sample per pixel. Where the curve breaks, it finds the break itself,
 * so a jump is not joined up and sqrt(x) starts exactly on the axis.
 */
export function followCurve(f: Curve, from: number, to: number, count: number, unitsPerPixel: number): [number, number][][] {
  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  const close = () => {
    if (run.length > 1) runs.push(run);
    run = [];
  };
  const edge = (good: number, bad: number) => {
    for (let i = 0; i < 48; i++) {
      const m = (good + bad) / 2;
      if (Number.isFinite(f(m))) good = m;
      else bad = m;
    }
    return good;
  };
  let [px, py] = [NaN, NaN];
  for (let i = 0; i <= count; i++) {
    const x = from + ((to - from) * i) / count;
    const y = f(x);
    const [was, is] = [Number.isFinite(py), Number.isFinite(y)];
    if (is && was) {
      if (Math.abs(y - py) > unitsPerPixel * 14) {
        // A steep piece shrinks when looked at closely; a jump does not
        let [a, b, ya, yb] = [px, x, py, y];
        let broken = false;
        for (let k = 0; k < 40 && !broken; k++) {
          const m = (a + b) / 2;
          const ym = f(m);
          if (!Number.isFinite(ym)) broken = true;
          else if (Math.abs(ym - ya) > Math.abs(yb - ym)) [b, yb] = [m, ym];
          else [a, ya] = [m, ym];
        }
        if (broken || Math.abs(yb - ya) > Math.abs(y - py) * 0.4) {
          run.push([a, ya]);
          close();
          run.push([b, yb]);
        }
      }
      run.push([x, y]);
    } else if (is) {
      if (i) {
        const e = edge(x, px);
        run.push([e, f(e)]);
      }
      run.push([x, y]);
    } else if (was) {
      const e = edge(px, x);
      run.push([e, f(e)]);
      close();
    }
    [px, py] = [x, y];
  }
  close();
  return runs;
}

function followLoop(x: Curve, y: Curve, from: number, to: number, fr: Frame): [number, number][][] {
  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  const at = (t: number): [number, number] => [toX(fr, x(t)), toY(fr, y(t))];
  const add = (a: number, p: [number, number], b: number, q: [number, number], depth: number) => {
    const far = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (far > 5 && depth < 7) {
      const m = (a + b) / 2;
      const r = at(m);
      if (Number.isFinite(r[0] + r[1])) {
        add(a, p, m, r, depth + 1);
        add(m, r, b, q, depth + 1);
        return;
      }
    }
    if (far > Math.max(fr.w, fr.h) * 0.5) {
      if (run.length > 1) runs.push(run);
      run = [];
    }
    run.push(q);
  };
  let prev: [number, number] = [NaN, NaN];
  const n = 1400;
  for (let i = 0; i <= n; i++) {
    const t = from + ((to - from) * i) / n;
    const p = at(t);
    if (!Number.isFinite(p[0] + p[1])) {
      if (run.length > 1) runs.push(run);
      run = [];
    } else if (Number.isFinite(prev[0]) && run.length) add(from + ((to - from) * (i - 1)) / n, prev, t, p, 0);
    else run.push(p);
    prev = p;
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

/** Where F(x, y) changes sign, as short pieces in pixels. */
function followRelation(F: (x: number, y: number) => number, fr: Frame, cell: number): number[] {
  const nx = Math.ceil(fr.w / cell);
  const ny = Math.ceil(fr.h / cell);
  const X = (i: number) => fr.x0 + ((fr.x1 - fr.x0) * (i * cell)) / fr.w;
  const Y = (j: number) => fr.y1 - ((fr.y1 - fr.y0) * (j * cell)) / fr.h;
  const v = new Float64Array((nx + 1) * (ny + 1));
  // A hair off the grid, so lines along round numbers are crossed rather than touched
  const [ex, ey] = [(fr.x1 - fr.x0) * 1.3e-7, (fr.y1 - fr.y0) * 1.7e-7];
  for (let j = 0, k = 0; j <= ny; j++) for (let i = 0; i <= nx; i++, k++) v[k] = F(X(i) + ex, Y(j) + ey);
  const out: number[] = [];
  const cross = (i: number, j: number, i2: number, j2: number, a: number, b: number): [number, number] | null => {
    let [lo, hi, flo, fhi] = [0, 1, a, b];
    for (let k = 0; k < 5; k++) {
      const t = k < 2 ? (lo + hi) / 2 : lo + ((hi - lo) * flo) / (flo - fhi);
      const f = F(X(i + (i2 - i) * t) + ex, Y(j + (j2 - j) * t) + ey);
      if (f > 0 === flo > 0) [lo, flo] = [t, f];
      else [hi, fhi] = [t, f];
    }
    // At a pole the sign also changes, but the value grows on the way there
    if (!(Math.min(Math.abs(flo), Math.abs(fhi)) <= Math.min(Math.abs(a), Math.abs(b)) + 1e-12)) return null;
    const t = flo === fhi ? lo : lo + ((hi - lo) * flo) / (flo - fhi);
    return [(i + (i2 - i) * t) * cell, (j + (j2 - j) * t) * cell];
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * (nx + 1) + i;
      const [a, b, c, d] = [v[k], v[k + 1], v[k + nx + 2], v[k + nx + 1]];
      if (!Number.isFinite(a + b + c + d)) continue;
      const hits: ([number, number] | null)[] = [];
      if (a > 0 !== b > 0) hits.push(cross(i, j, i + 1, j, a, b));
      if (b > 0 !== c > 0) hits.push(cross(i + 1, j, i + 1, j + 1, b, c));
      if (d > 0 !== c > 0) hits.push(cross(i, j + 1, i + 1, j + 1, d, c));
      if (a > 0 !== d > 0) hits.push(cross(i, j, i, j + 1, a, d));
      if (hits.some((h) => !h)) continue;
      const p = hits as [number, number][];
      if (p.length === 2) out.push(...p[0], ...p[1]);
      else if (p.length === 4) {
        const joined = a + b + c + d > 0 === a > 0;
        out.push(...p[0], ...p[joined ? 1 : 3], ...p[2], ...p[joined ? 3 : 1]);
      }
    }
  }
  return out;
}

export interface Pen {
  color: string;
  width: number;
  dash?: number[];
  /** soft light around the line */
  glow?: number;
  /** strength of a region's shading */
  fill?: number;
  /** range of t for curves drawn by t */
  range?: [number, number];
}

export function paintLine(c: CanvasRenderingContext2D, live: Live, fr: Frame, pen: Pen) {
  c.save();
  c.lineJoin = c.lineCap = "round";
  c.strokeStyle = pen.color;
  c.fillStyle = pen.color;
  c.lineWidth = pen.width;
  if (pen.dash) c.setLineDash(pen.dash);

  if (live.kind === "points") {
    for (const [x, y] of live.points) {
      c.beginPath();
      c.arc(toX(fr, x), toY(fr, y), pen.width * 2.1, 0, 7);
      c.fill();
    }
    c.restore();
    return;
  }

  if (live.kind === "relation" && live.op !== "=") {
    // Shade the region at half size; the edge is drawn sharp on top
    const size = Math.max(1.5, fr.w / 420);
    const [nx, ny] = [Math.ceil(fr.w / size), Math.ceil(fr.h / size)];
    const image = new ImageData(nx, ny);
    const rgb = [1, 3, 5].map((i) => parseInt(pen.color.slice(i, i + 2), 16));
    const below = live.op[0] === "<";
    for (let j = 0, k = 0; j < ny; j++) {
      const y = fr.y1 - ((fr.y1 - fr.y0) * (j + 0.5) * size) / fr.h;
      for (let i = 0; i < nx; i++, k += 4) {
        const v = live.F(fr.x0 + ((fr.x1 - fr.x0) * (i + 0.5) * size) / fr.w, y);
        if (below ? v < 0 : v > 0) image.data.set([rgb[0], rgb[1], rgb[2], 255 * (pen.fill ?? 0.16)], k);
      }
    }
    const sheet = document.createElement("canvas");
    sheet.width = nx;
    sheet.height = ny;
    sheet.getContext("2d")!.putImageData(image, 0, 0);
    c.drawImage(sheet, 0, 0, nx * size, ny * size);
    if (live.op.length === 1) c.setLineDash([7, 6]);
  }

  c.beginPath();
  if (live.kind === "y") {
    const tall = fr.y1 - fr.y0;
    for (const run of followCurve(live.f, fr.x0, fr.x1, Math.ceil(fr.w), tall / fr.h)) {
      run.forEach(([x, y], i) => {
        const [a, b] = [toX(fr, x), toY(fr, Math.min(Math.max(y, fr.y0 - tall), fr.y1 + tall))];
        if (i) c.lineTo(a, b);
        else c.moveTo(a, b);
      });
    }
  } else if (live.kind === "x") {
    const wide = fr.x1 - fr.x0;
    for (const run of followCurve(live.f, fr.y0, fr.y1, Math.ceil(fr.h), wide / fr.w)) {
      run.forEach(([y, x], i) => {
        const [a, b] = [toX(fr, Math.min(Math.max(x, fr.x0 - wide), fr.x1 + wide)), toY(fr, y)];
        if (i) c.lineTo(a, b);
        else c.moveTo(a, b);
      });
    }
  } else if (live.kind === "relation") {
    const p = followRelation(live.F, fr, Math.max(3, fr.w / 380));
    // Join the pieces into long strokes, so dashes run along the line instead of starting again in every cell
    for (const line of joinPieces(p)) {
      c.moveTo(line[0], line[1]);
      for (let i = 2; i < line.length; i += 2) c.lineTo(line[i], line[i + 1]);
    }
  } else {
    const [a, b] = pen.range ?? [0, 2 * Math.PI];
    for (const run of followLoop(live.x, live.y, a, b, fr)) run.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  }
  if (pen.glow) {
    c.globalAlpha = pen.glow;
    c.lineWidth = pen.width * 4.5;
    c.stroke();
    c.globalAlpha = 1;
    c.lineWidth = pen.width;
  }
  c.stroke();
  c.restore();
}

function joinPieces(p: number[]): number[][] {
  const key = (x: number, y: number) => `${Math.round(x * 20)},${Math.round(y * 20)}`;
  const ends = new Map<string, number[]>();
  for (let i = 0; i < p.length; i += 4) {
    for (const k of [key(p[i], p[i + 1]), key(p[i + 2], p[i + 3])]) {
      const list = ends.get(k);
      if (list) list.push(i);
      else ends.set(k, [i]);
    }
  }
  const used = new Uint8Array(p.length / 4);
  const walk = (x: number, y: number) => {
    const out: number[] = [];
    for (;;) {
      const next = ends.get(key(x, y))?.find((i) => !used[i / 4]);
      if (next === undefined) return out;
      used[next / 4] = 1;
      const back = key(p[next], p[next + 1]) === key(x, y);
      [x, y] = back ? [p[next + 2], p[next + 3]] : [p[next], p[next + 1]];
      out.push(x, y);
    }
  };
  const lines: number[][] = [];
  for (let i = 0; i < p.length; i += 4) {
    if (used[i / 4]) continue;
    used[i / 4] = 1;
    const ahead = walk(p[i + 2], p[i + 3]);
    const behind = walk(p[i], p[i + 1]);
    const first: number[] = [];
    for (let k = behind.length - 2; k >= 0; k -= 2) first.push(behind[k], behind[k + 1]);
    lines.push([...first, p[i], p[i + 1], p[i + 2], p[i + 3], ...ahead]);
  }
  return lines;
}

/* ------------------------------ paper ----------------------------- */

export type Paper = "square" | "polar" | "none";

/** Round steps along an axis, in ordinary numbers or in parts of π. */
export function axisTicks(lo: number, hi: number, target: number, inPi: boolean): { at: number; label: string }[] {
  if (!inPi) return ticks(lo, hi, target).map((at) => ({ at, label: Math.abs(at) >= 1e5 || (at && Math.abs(at) < 1e-3) ? at.toExponential(1).replace("e+", "e").replace(/-/g, "−") : String(+at.toPrecision(6)).replace("-", "−") }));
  const span = (hi - lo) / Math.PI;
  const step = [1 / 12, 1 / 6, 1 / 4, 1 / 2, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => span / s <= target * 1.4) ?? 5000;
  const out: { at: number; label: string }[] = [];
  for (let k = Math.ceil(lo / Math.PI / step - 1e-9); k * step * Math.PI <= hi * (1 + 1e-12); k++) {
    let [top, under] = step < 1 ? [k, Math.round(1 / step)] : [k * step, 1];
    for (const p of [2, 2, 3]) if (top % p === 0 && under % p === 0) [top, under] = [top / p, under / p];
    const a = Math.abs(top);
    out.push({ at: k * step * Math.PI, label: k === 0 ? "0" : `${top < 0 ? "−" : ""}${a === 1 ? "" : a}π${under === 1 ? "" : `/${under}`}` });
  }
  return out;
}

export function paintPaper(c: CanvasRenderingContext2D, fr: Frame, kind: Paper, inPi: boolean, dark: boolean, face: string) {
  const line = (alpha: number) => (dark ? `rgba(255,255,255,${alpha})` : `rgba(15,40,90,${alpha})`);
  const xs = axisTicks(fr.x0, fr.x1, Math.max(3, fr.w / 105), inPi);
  const ys = axisTicks(fr.y0, fr.y1, Math.max(3, fr.h / 80), false);
  const [ox, oy] = [toX(fr, 0), toY(fr, 0)];
  c.lineWidth = 1;
  if (kind === "square") {
    for (const [divide, alpha] of [[inPi ? 2 : 5, dark ? 0.035 : 0.04], [1, dark ? 0.085 : 0.1]]) {
      c.strokeStyle = line(alpha);
      c.beginPath();
      const [sx, sy] = [(xs[1]?.at - xs[0]?.at) / divide, (ys[1]?.at - ys[0]?.at) / (divide === 1 ? 1 : 5)];
      if (sx > 0) for (let x = Math.ceil(fr.x0 / sx) * sx; x <= fr.x1; x += sx) {
        const p = Math.round(toX(fr, x)) + 0.5;
        c.moveTo(p, 0);
        c.lineTo(p, fr.h);
      }
      if (sy > 0) for (let y = Math.ceil(fr.y0 / sy) * sy; y <= fr.y1; y += sy) {
        const p = Math.round(toY(fr, y)) + 0.5;
        c.moveTo(0, p);
        c.lineTo(fr.w, p);
      }
      c.stroke();
    }
  } else if (kind === "polar") {
    const reach = Math.hypot(Math.max(Math.abs(fr.x0), Math.abs(fr.x1)), Math.max(Math.abs(fr.y0), Math.abs(fr.y1)));
    const step = xs[1] ? xs[1].at - xs[0].at : 1;
    c.strokeStyle = line(dark ? 0.085 : 0.1);
    c.beginPath();
    for (let r = step; r <= reach; r += step) {
      const [rx, ry] = [(r / (fr.x1 - fr.x0)) * fr.w, (r / (fr.y1 - fr.y0)) * fr.h];
      c.moveTo(ox + rx, oy);
      c.ellipse(ox, oy, rx, ry, 0, 0, 2 * Math.PI);
    }
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 12;
      c.moveTo(toX(fr, -reach * Math.cos(a)), toY(fr, -reach * Math.sin(a)));
      c.lineTo(toX(fr, reach * Math.cos(a)), toY(fr, reach * Math.sin(a)));
    }
    c.stroke();
  }
  c.strokeStyle = line(dark ? 0.42 : 0.46);
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(0, Math.round(oy) + 0.5);
  c.lineTo(fr.w, Math.round(oy) + 0.5);
  c.moveTo(Math.round(ox) + 0.5, 0);
  c.lineTo(Math.round(ox) + 0.5, fr.h);
  c.stroke();

  /* Numbers follow the axes, and stay at the edge when an axis is out of sight */
  c.font = `500 11px ${face}`;
  c.lineJoin = "round";
  const write = (label: string, x: number, y: number) => {
    c.strokeStyle = dark ? "rgba(13,13,15,0.85)" : "rgba(255,255,255,0.9)";
    c.lineWidth = 3.5;
    c.strokeText(label, x, y);
    c.fillStyle = dark ? "rgba(235,235,245,0.62)" : "rgba(40,45,60,0.72)";
    c.fillText(label, x, y);
  };
  const row = Math.min(Math.max(oy + 14, 58), fr.h - 12);
  c.textAlign = "center";
  c.textBaseline = "middle";
  for (const t of xs) {
    const x = toX(fr, t.at);
    if (t.at !== 0 && x > 16 && x < fr.w - 16) write(t.label, x, row);
  }
  const right = ox > fr.w - 40;
  c.textAlign = right || ox > 40 ? "right" : "left";
  const column = right ? fr.w - 9 : ox > 40 ? ox - 8 : 9;
  for (const t of ys) {
    const y = toY(fr, t.at);
    if (t.at !== 0 && y > 54 && y < fr.h - 24 && Math.abs(y - row) > 11) write(t.label, column, y);
  }
  if (ox > 14 && ox < fr.w && oy > 0 && oy < fr.h - 14) {
    c.textAlign = "right";
    write("0", ox - 8, oy + 13);
  }
}
