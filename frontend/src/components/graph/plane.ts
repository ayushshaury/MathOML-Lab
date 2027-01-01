/**
 * The big graph. Two canvases: paper and lines underneath, and on top everything that follows the pointer.
 * It draws only when something changes.
 */
import { symbol } from "@/components/surface/scene";
import type { Curve, Live, Spot, SpotKind } from "@/lib/math/curve";
import { paintLine, paintPaper, toX, toY, type Frame, type Paper, type Pen } from "./paint";

export interface Range {
  x: [number, number];
  y: [number, number];
}
export interface Drawn {
  id: number;
  live: Live;
  pen: Pen;
  /** the small tag that names the line */
  tag?: string;
  /** drawn to explain another line, so the pointer passes over it */
  helper?: boolean;
  active?: boolean;
}
export interface Marks {
  spots: Spot[];
  /** what each spot says when there is room for it */
  label: (s: Spot) => string;
  walls: number[];
  far: { m: number; b: number }[];
  /** shaded between two curves */
  area: { f: Curve; g: Curve | null; from: number; to: number; color: string; bars: [number, number, number, number][] | null } | null;
  /** upright handles that can be dragged */
  handles: [number, number] | null;
  tangent: { x: number; y: number; m: number } | null;
  circle: { x: number; y: number; r: number } | null;
  /** straight pieces from guess to guess, for Newton's method */
  zigzag: [number, number][] | null;
  probe: { x: number; y: number; color: string } | null;
}
export interface Touch {
  x: number;
  y: number;
  /** the line under the pointer, and the nearest point on it */
  id: number | null;
  /** for curves drawn by t */
  t?: number;
}
export interface PlaneEvents {
  onHover: (t: Touch | null) => void;
  onPick: (t: Touch) => void;
  onRange: (r: Range) => void;
  onHandle: (which: 0 | 1, x: number) => void;
}
export interface Plane {
  setLines: (lines: Drawn[]) => void;
  setMarks: (marks: Marks) => void;
  setPaper: (paper: Paper, inPi: boolean, dark: boolean) => void;
  /** Ask for a range; with `equal`, one unit is as long across as it is up */
  show: (r: Range, equal: boolean, jump?: boolean) => void;
  zoom: (factor: number) => void;
  move: (dx: number, dy: number) => void;
  picture: (paper: string) => HTMLCanvasElement;
  destroy: () => void;
}

const SPOT: Record<SpotKind, { light: string; dark: string }> = {
  root: { light: "#18181b", dark: "#f5f5f7" }, start: { light: "#71717a", dark: "#a1a1aa" }, max: { light: "#d97706", dark: "#f0a53a" }, min: { light: "#059669", dark: "#34d399" },
  bend: { light: "#71717a", dark: "#a1a1aa" }, cross: { light: "#e11d48", dark: "#ff7a99" }, hole: { light: "#18181b", dark: "#f5f5f7" },
};
/** Peaks point up, lows point down, crossings are diamonds, roots are rings: the shape says it as well as the colour. */
export function spotMark(c: CanvasRenderingContext2D, x: number, y: number, kind: SpotKind, r: number, dark: boolean) {
  if (kind === "max" || kind === "min") return symbol(c, x, y, kind, r, dark);
  if (kind === "cross") return symbol(c, x, y, "saddle", r, dark);
  c.beginPath();
  c.arc(x, y, r * (kind === "bend" || kind === "start" ? 0.72 : 0.92), 0, 7);
  c.lineWidth = r * 1.05;
  c.strokeStyle = dark ? "#000" : "#fff";
  c.stroke();
  const color = SPOT[kind][dark ? "dark" : "light"];
  if (kind === "root" || kind === "hole") {
    c.fillStyle = dark ? "#0d0d0f" : "#fff";
    c.fill();
    c.lineWidth = r * (kind === "hole" ? 0.3 : 0.5);
    c.strokeStyle = color;
    c.stroke();
  } else {
    c.fillStyle = color;
    c.fill();
  }
}

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

export function createPlane(host: HTMLElement, events: PlaneEvents, still: boolean): Plane | null {
  const [under, over] = [0, 1].map(() => document.createElement("canvas"));
  const [cu, co] = [under.getContext("2d"), over.getContext("2d")];
  if (!cu || !co) return null;
  for (const c of [under, over]) {
    c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    host.append(c);
  }

  let lines: Drawn[] = [];
  let marks: Marks = { spots: [], label: () => "", walls: [], far: [], area: null, handles: null, tangent: null, circle: null, zigzag: null, probe: null };
  let [paper, inPi, dark]: [Paper, boolean, boolean] = ["square", false, false];
  let [W, H, dpr] = [1, 1, 1];
  let face = "";
  /* the middle of the view and pixels per unit, now and where it is heading */
  const now = { x: 0, y: 0, sx: 40, sy: 40 };
  const goal = { ...now };
  const speed = { x: 0, y: 0 };
  let asked: { r: Range; equal: boolean } | null = null;
  let frame = 0;
  let last = 0;
  let stale = true;
  let visible = true;
  let told = 0;

  const fr = (v = now): Frame => ({ x0: v.x - W / 2 / v.sx, x1: v.x + W / 2 / v.sx, y0: v.y - H / 2 / v.sy, y1: v.y + H / 2 / v.sy, w: W, h: H });

  /* ----------------------------- drawing ---------------------------- */

  const drawUnder = () => {
    const f = fr();
    cu.setTransform(dpr, 0, 0, dpr, 0, 0);
    cu.clearRect(0, 0, W, H);
    paintPaper(cu, f, paper, inPi, dark, face);

    const a = marks.area;
    if (a) {
      const [lo, hi] = [clamp(Math.min(a.from, a.to), f.x0, f.x1), clamp(Math.max(a.from, a.to), f.x0, f.x1)];
      const Y = (v: number) => toY(f, clamp(v, f.y0 - (f.y1 - f.y0), f.y1 + (f.y1 - f.y0)));
      cu.fillStyle = a.color;
      if (a.bars) {
        cu.strokeStyle = a.color;
        cu.lineWidth = 1;
        for (const [x0, x1, p, q] of a.bars) {
          if (!Number.isFinite(p + q)) continue;
          cu.beginPath();
          cu.moveTo(toX(f, x0), Y(0));
          cu.lineTo(toX(f, x0), Y(p));
          cu.lineTo(toX(f, x1), Y(q));
          cu.lineTo(toX(f, x1), Y(0));
          cu.closePath();
          cu.globalAlpha = 0.2;
          cu.fill();
          cu.globalAlpha = a.bars.length > 90 ? 0.25 : 0.75;
          cu.stroke();
        }
      } else if (hi > lo) {
        // One pixel-wide slice at a time, so gaps in the curve stay empty
        cu.globalAlpha = dark ? 0.24 : 0.17;
        cu.beginPath();
        const n = Math.max(1, Math.ceil(toX(f, hi) - toX(f, lo)));
        let open: [number, number][] = [];
        const close = () => {
          if (open.length > 1) {
            open.forEach(([x, y], i) => (i ? cu.lineTo(x, y) : cu.moveTo(x, y)));
            for (let i = open.length - 1; i >= 0; i--) {
              const x = open[i][0];
              cu.lineTo(x, a.g ? Y(a.g(f.x0 + (x / W) * (f.x1 - f.x0))) : Y(0));
            }
            cu.closePath();
          }
          open = [];
        };
        for (let i = 0; i <= n; i++) {
          const x = lo + ((hi - lo) * i) / n;
          const [p, q] = [a.f(x), a.g ? a.g(x) : 0];
          if (Number.isFinite(p + q)) open.push([toX(f, x), Y(p)]);
          else close();
        }
        close();
        cu.fill();
      }
      cu.globalAlpha = 1;
    }

    cu.save();
    cu.setLineDash([5, 6]);
    cu.lineWidth = 1.4;
    cu.strokeStyle = dark ? "rgba(255,255,255,0.4)" : "rgba(24,24,27,0.42)";
    cu.beginPath();
    for (const x of marks.walls) {
      cu.moveTo(toX(f, x), 0);
      cu.lineTo(toX(f, x), H);
    }
    for (const { m, b } of marks.far) {
      cu.moveTo(0, toY(f, m * f.x0 + b));
      cu.lineTo(W, toY(f, m * f.x1 + b));
    }
    cu.stroke();
    cu.restore();

    for (const l of lines) if (!l.active) paintLine(cu, l.live, f, l.pen);
    for (const l of lines) if (l.active) paintLine(cu, l.live, f, l.pen);
    drawTags(f);
  };

  /** A numbered tag on each line, kept clear of the others, so a line can be told without its colour */
  const drawTags = (f: Frame) => {
    const taken: [number, number][] = [];
    cu.font = `700 10.5px ${face}`;
    cu.textAlign = "center";
    cu.textBaseline = "middle";
    for (const l of lines) {
      if (!l.tag) continue;
      const spots: [number, number][] = [];
      const [a, b] = l.pen.range ?? [0, 2 * Math.PI];
      for (let i = 0; i < 60; i++) {
        const k = ((i * 37 + 52) % 60) / 60;
        if (l.live.kind === "y") {
          const x = f.x0 + (f.x1 - f.x0) * (0.06 + 0.88 * k);
          spots.push([toX(f, x), toY(f, l.live.f(x))]);
        } else if (l.live.kind === "x") {
          const y = f.y0 + (f.y1 - f.y0) * (0.1 + 0.8 * k);
          spots.push([toX(f, l.live.f(y)), toY(f, y)]);
        } else if (l.live.kind === "param" || l.live.kind === "polar") spots.push([toX(f, l.live.x(a + (b - a) * k)), toY(f, l.live.y(a + (b - a) * k))]);
        else if (l.live.kind === "points") spots.push(...l.live.points.map(([x, y]): [number, number] => [toX(f, x) + 15, toY(f, y) - 13]));
        else if (l.live.kind === "relation") {
          // Walk along one row until the relation changes sign
          const y = f.y0 + (f.y1 - f.y0) * (0.1 + 0.8 * k);
          let was = NaN;
          for (let j = 0; j <= 90; j++) {
            const x = f.x1 - ((f.x1 - f.x0) * j) / 90;
            const v = l.live.F(x, y);
            if (v > 0 !== was > 0 && Number.isFinite(v + was)) {
              const t = was / (was - v);
              spots.push([toX(f, x + ((f.x1 - f.x0) / 90) * (1 - t)), toY(f, y)]);
              break;
            }
            was = v;
          }
        }
        if (l.live.kind === "points") break;
      }
      const free = spots.find(([x, y]) => x > 14 && x < W - 14 && y > 62 && y < H - 58 && taken.every(([p, q]) => Math.hypot(x - p, y - q) > 26) && Math.abs(x - toX(f, 0)) > 16 && Math.abs(y - toY(f, 0)) > 16);
      if (!free) continue;
      taken.push(free);
      cu.beginPath();
      cu.arc(free[0], free[1], 8.5, 0, 7);
      cu.fillStyle = l.pen.color;
      cu.strokeStyle = dark ? "#0d0d0f" : "#fff";
      cu.lineWidth = 2.5;
      cu.stroke();
      cu.fill();
      cu.fillStyle = "#fff";
      cu.fillText(l.tag, free[0], free[1] + 0.5);
    }
  };

  const strong = () => (dark ? "#f5f5f7" : "#18181b");
  const halo = () => (dark ? "rgba(0,0,0,0.75)" : "rgba(255,255,255,0.9)");

  const drawOver = () => {
    const f = fr();
    const c = co;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    c.lineCap = c.lineJoin = "round";
    const twice = (path: () => void, color: string, width: number, dash: number[] = []) => {
      for (const [style, w] of [[halo(), width + 2.6], [color, width]] as const) {
        c.setLineDash(dash);
        c.strokeStyle = style;
        c.lineWidth = w;
        c.beginPath();
        path();
        c.stroke();
      }
      c.setLineDash([]);
    };

    if (marks.zigzag) {
      const p = marks.zigzag.map(([x, y]) => [toX(f, clamp(x, f.x0 - 1e4, f.x1 + 1e4)), clamp(toY(f, y), -4000, H + 4000)]);
      twice(() => p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))), dark ? "#ff7a99" : "#e11d48", 1.8);
      p.forEach(([x, y], i) => {
        if (i % 2) return;
        c.beginPath();
        c.arc(x, y, 3.4, 0, 7);
        c.fillStyle = dark ? "#ff7a99" : "#e11d48";
        c.fill();
      });
    }
    if (marks.circle) {
      const { x, y, r } = marks.circle;
      const [rx, ry] = [r * now.sx, r * now.sy];
      if (rx < 2e4) twice(() => c.ellipse(toX(f, x), toY(f, y), rx, ry, 0, 0, 2 * Math.PI), dark ? "rgba(161,161,170,0.9)" : "rgba(82,82,91,0.85)", 1.4);
    }
    if (marks.tangent) {
      const { x, y, m } = marks.tangent;
      if (Number.isFinite(m + y)) {
        const long = 170 / Math.hypot(now.sx, m * now.sy);
        twice(() => {
          c.moveTo(toX(f, x - long), toY(f, y - m * long));
          c.lineTo(toX(f, x + long), toY(f, y + m * long));
        }, strong(), 1.8, [6, 6]);
      }
    }
    if (marks.handles) {
      marks.handles.forEach((x, i) => {
        const p = toX(f, x);
        twice(() => {
          c.moveTo(p, 0);
          c.lineTo(p, H);
        }, strong(), 1.3);
        const y = H - 72;
        c.beginPath();
        c.roundRect(p - 11, y - 13, 22, 26, 11);
        c.fillStyle = strong();
        c.fill();
        c.fillStyle = dark ? "#000" : "#fff";
        c.font = `italic 600 13px Georgia, serif`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(i ? "b" : "a", p, y);
      });
    }

    /* Special points, with as many labels as fit without touching each other */
    const boxes: [number, number, number, number][] = [];
    const shown = marks.spots.filter((s) => s.x >= f.x0 && s.x <= f.x1 && s.y >= f.y0 && s.y <= f.y1);
    const small = shown.length > 60 ? 3.4 : 4.8;
    // Roots last, so a bend at the same place does not hide one
    for (const s of [...shown.filter((q) => q.kind === "bend"), ...shown.filter((q) => q.kind !== "bend")]) spotMark(c, toX(f, s.x), toY(f, s.y), s.kind, small, dark);
    if (shown.length <= 60) {
      c.font = `600 10.5px ${face}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      for (const s of shown) {
        const text = marks.label(s);
        if (!text) continue;
        const w = c.measureText(text).width + 10;
        const [x, y] = [toX(f, s.x), toY(f, s.y)];
        const side = s.kind === "min" ? 1 : -1;
        for (const [dx, dy] of [[0, side * 16], [0, -side * 16], [w / 2 + 6, side * 12], [-w / 2 - 6, side * 12]]) {
          const box: [number, number, number, number] = [x + dx - w / 2, y + dy - 8, x + dx + w / 2, y + dy + 8];
          if (box[0] < 4 || box[2] > W - 4 || box[1] < 50 || box[3] > H - 48) continue;
          if (boxes.some((b) => box[0] < b[2] + 3 && box[2] > b[0] - 3 && box[1] < b[3] + 2 && box[3] > b[1] - 2)) continue;
          if (shown.some((q) => q !== s && toX(f, q.x) > box[0] - 5 && toX(f, q.x) < box[2] + 5 && toY(f, q.y) > box[1] - 4 && toY(f, q.y) < box[3] + 4)) continue;
          boxes.push(box);
          c.beginPath();
          c.roundRect(box[0], box[1], w, 16, 8);
          c.fillStyle = dark ? "rgba(28,28,32,0.86)" : "rgba(255,255,255,0.88)";
          c.fill();
          c.fillStyle = strong();
          c.fillText(text, x + dx, y + dy + 0.5);
          break;
        }
      }
    }

    const p = marks.probe;
    if (p && Number.isFinite(p.x + p.y)) {
      const [x, y] = [toX(f, p.x), toY(f, p.y)];
      c.setLineDash([3, 4]);
      c.lineWidth = 1;
      c.strokeStyle = dark ? "rgba(255,255,255,0.4)" : "rgba(24,24,27,0.4)";
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x, clamp(toY(f, 0), 0, H));
      c.moveTo(x, y);
      c.lineTo(clamp(toX(f, 0), 0, W), y);
      c.stroke();
      c.setLineDash([]);
      c.beginPath();
      c.arc(x, y, 6, 0, 7);
      c.fillStyle = p.color;
      c.strokeStyle = dark ? "#fff" : "#fff";
      c.lineWidth = 2.4;
      c.shadowColor = "rgba(0,0,0,0.3)";
      c.shadowBlur = 5;
      c.fill();
      c.shadowBlur = 0;
      c.stroke();
    }
  };

  const tick = (time: number) => {
    frame = 0;
    const dt = Math.min((time - last) / 1000, 0.05);
    last = time;
    const k = still ? 1 : 1 - Math.exp(-dt * 13);
    if (!held && (Math.abs(speed.x) + Math.abs(speed.y) > 12)) {
      goal.x -= (speed.x * dt) / goal.sx;
      goal.y += (speed.y * dt) / goal.sy;
      speed.x *= Math.exp(-dt * 5);
      speed.y *= Math.exp(-dt * 5);
    } else if (!held) speed.x = speed.y = 0;
    // The scale changes by ratio and the middle by distance, so a zoom feels even from start to end
    now.sx *= (goal.sx / now.sx) ** k;
    now.sy *= (goal.sy / now.sy) ** k;
    now.x += (goal.x - now.x) * k;
    now.y += (goal.y - now.y) * k;
    const settled = Math.abs(goal.sx / now.sx - 1) + Math.abs(goal.sy / now.sy - 1) < 1e-4 && Math.hypot((goal.x - now.x) * now.sx, (goal.y - now.y) * now.sy) < 0.1 && !speed.x && !speed.y;
    const moved = now.x !== goal.x || now.sx !== goal.sx || now.y !== goal.y || now.sy !== goal.sy;
    if (settled) Object.assign(now, goal);
    if (moved || stale) {
      drawUnder();
      stale = false;
    }
    drawOver();
    if (moved && (settled || time - told > 160)) {
      told = time;
      const f = fr();
      events.onRange({ x: [f.x0, f.x1], y: [f.y0, f.y1] });
    }
    if (!settled) wake();
  };
  const wake = () => {
    if (frame || !visible || document.hidden) return;
    const time = performance.now();
    if (time - last > 100) last = time - 16;
    frame = requestAnimationFrame(tick);
  };
  const redraw = () => {
    stale = true;
    wake();
  };

  /* ----------------------------- pointer ---------------------------- */

  let held = 0;
  let moved = 0;
  let pinch = 0;
  let active = false; // the wheel zooms only after a click, so the page can be scrolled past the graph
  let grip: 0 | 1 | null = null;
  let window2: { from: [number, number]; to: [number, number] } | null = null;
  const fingers = new Map<number, [number, number]>();
  const local = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = over.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const unX = (px: number) => now.x + (px - W / 2) / now.sx;
  const unY = (py: number) => now.y - (py - H / 2) / now.sy;

  const nearest = (px: number, py: number): Touch => {
    const f = fr();
    let best = 26;
    const out: Touch = { x: unX(px), y: unY(py), id: null };
    const x = out.x;
    const y = out.y;
    for (const l of lines) {
      if (l.helper) continue;
      const v = l.live;
      const near = (qx: number, qy: number, t?: number) => {
        const d = Math.hypot(toX(f, qx) - px, toY(f, qy) - py) - (l.active ? 3 : 0);
        if (d < best) {
          best = d;
          Object.assign(out, { x: qx, y: qy, id: l.id, t });
        }
      };
      if (v.kind === "y") {
        const steep = Math.hypot(1, (((v.f(x + 1 / now.sx) - v.f(x - 1 / now.sx)) * now.sx) / 2) * (now.sy / now.sx)) || 1;
        const d = Math.abs(toY(f, v.f(x)) - py) / steep - (l.active ? 3 : 0);
        if (d < best) {
          best = d;
          Object.assign(out, { x, y: v.f(x), id: l.id, t: undefined });
        }
      } else if (v.kind === "x") near(v.f(y), y);
      else if (v.kind === "points") for (const [a, b] of v.points) near(a, b);
      else if (v.kind === "relation") {
        // Slide towards F = 0 along its slope
        let [a, b] = [x, y];
        for (let i = 0; i < 8; i++) {
          const [hx, hy] = [0.3 / now.sx, 0.3 / now.sy];
          const F = v.F(a, b);
          const [gx, gy] = [(v.F(a + hx, b) - v.F(a - hx, b)) / (2 * hx), (v.F(a, b + hy) - v.F(a, b - hy)) / (2 * hy)];
          const g = gx * gx + gy * gy;
          if (!(g > 0) || !Number.isFinite(F)) break;
          a -= (F * gx) / g;
          b -= (F * gy) / g;
        }
        if (Math.abs(v.F(a, b)) < 1e-3 * (1 + Math.abs(v.F(x, y)))) near(a, b);
      } else {
        const [from, to] = l.pen.range ?? [0, 2 * Math.PI];
        const n = 900;
        let [bt, bd] = [0, Infinity];
        for (let i = 0; i <= n; i++) {
          const t = from + ((to - from) * i) / n;
          const d = Math.hypot(toX(f, v.x(t)) - px, toY(f, v.y(t)) - py);
          if (d < bd) [bt, bd] = [t, d];
        }
        near(v.x(bt), v.y(bt), bt);
      }
    }
    // Special points pull the pointer in
    for (const s of marks.spots) {
      if (s.kind === "hole") continue;
      if (Math.hypot(toX(f, s.x) - px, toY(f, s.y) - py) < 9) Object.assign(out, { x: s.x, y: s.y, id: lines.find((l) => l.active)?.id ?? out.id, t: undefined });
    }
    return out;
  };

  const down = (e: PointerEvent) => {
    if (e.target !== host) return;
    const p = local(e);
    fingers.set(e.pointerId, p);
    held = fingers.size;
    if (held === 1) moved = 0;
    speed.x = speed.y = 0;
    host.setPointerCapture(e.pointerId);
    if (marks.handles && held === 1) {
      const d = marks.handles.map((x) => Math.abs((x - now.x) * now.sx + W / 2 - p[0]));
      const which = d[0] <= d[1] ? 0 : 1;
      if (d[which] < (e.pointerType === "touch" ? 22 : 11)) grip = which;
    }
    if (e.shiftKey && grip === null) window2 = { from: p, to: p };
    if (grip === null) events.onHover(null);
  };
  const move = (e: PointerEvent) => {
    const p = local(e);
    const was = fingers.get(e.pointerId);
    if (!was) {
      if (e.pointerType === "touch" || e.target !== host) return;
      const onHandle = marks.handles?.some((x) => Math.abs((x - now.x) * now.sx + W / 2 - p[0]) < 11);
      host.style.cursor = onHandle ? "ew-resize" : "";
      events.onHover(nearest(...p));
      return;
    }
    const [dx, dy] = [p[0] - was[0], p[1] - was[1]];
    moved += Math.abs(dx) + Math.abs(dy);
    fingers.set(e.pointerId, p);
    if (grip !== null) {
      events.onHandle(grip, unX(p[0]));
      return;
    }
    if (window2) {
      window2.to = p;
      wake();
      requestAnimationFrame(() => {
        if (!window2) return;
        const [a, b] = [window2.from, window2.to];
        co.fillStyle = dark ? "rgba(41,151,255,0.16)" : "rgba(0,113,227,0.1)";
        co.strokeStyle = dark ? "#2997ff" : "#0071e3";
        co.lineWidth = 1.2;
        co.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
        co.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
      });
      return;
    }
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()];
      const wide = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoomAt(wide / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, true);
      pinch = wide;
      shift(dx / 2, dy / 2);
    } else if (moved > 4) {
      shift(dx, dy);
      speed.x = speed.x * 0.6 + dx * 60 * 0.4;
      speed.y = speed.y * 0.6 + dy * 60 * 0.4;
    }
    wake();
  };
  /** Dragging moves the paper with the hand at once */
  const shift = (dx: number, dy: number) => {
    asked = null;
    goal.x -= dx / goal.sx;
    goal.y += dy / goal.sy;
    now.x -= dx / now.sx;
    now.y += dy / now.sy;
    redraw();
    const time = performance.now();
    if (time - told > 160) {
      told = time;
      const f = fr();
      events.onRange({ x: [f.x0, f.x1], y: [f.y0, f.y1] });
    }
  };
  const lift = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    held = fingers.size;
    pinch = 0;
    if (grip !== null) {
      grip = null;
      return;
    }
    if (window2) {
      const { from: a, to: b } = window2;
      window2 = null;
      if (Math.abs(a[0] - b[0]) > 12 && Math.abs(a[1] - b[1]) > 12) {
        plane.show({ x: [unX(Math.min(a[0], b[0])), unX(Math.max(a[0], b[0]))], y: [unY(Math.max(a[1], b[1])), unY(Math.min(a[1], b[1]))] }, false);
      }
      wake();
      return;
    }
    if (!held && moved <= 4 && e.type === "pointerup" && e.button === 0) {
      active = true;
      events.onPick(nearest(...local(e)));
    } else if (!held) {
      // Tell the page where the drag ended, even when it stopped dead
      const f = fr(goal);
      events.onRange({ x: [f.x0, f.x1], y: [f.y0, f.y1] });
    }
    if (e.type === "pointercancel" || still) speed.x = speed.y = 0;
    wake();
  };
  const leave = () => {
    active = false;
    if (!held) events.onHover(null);
  };
  const zoomAt = (factor: number, px: number, py: number, atOnce = false) => {
    asked = null;
    const f = clamp(factor, 1e-7 / Math.min(goal.sx, goal.sy) * 1e3, 1e9 / Math.max(goal.sx, goal.sy));
    const [x, y] = [goal.x + (px - W / 2) / goal.sx, goal.y - (py - H / 2) / goal.sy];
    goal.sx *= f;
    goal.sy *= f;
    goal.x = x - (px - W / 2) / goal.sx;
    goal.y = y + (py - H / 2) / goal.sy;
    if (atOnce) {
      Object.assign(now, goal);
      stale = true;
    }
    wake();
  };
  const wheel = (e: WheelEvent) => {
    if (!active && !e.ctrlKey && host.dataset.full !== "true") return;
    e.preventDefault();
    zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), ...local(e));
  };
  host.addEventListener("pointerdown", down);
  host.addEventListener("pointermove", move);
  host.addEventListener("pointerup", lift);
  host.addEventListener("pointercancel", lift);
  host.addEventListener("pointerleave", leave);
  host.addEventListener("wheel", wheel, { passive: false });

  const resize = (forced?: number) => {
    const [w, h] = [host.clientWidth || 1, host.clientHeight || 1];
    const changed = w !== W || h !== H;
    [W, H] = [w, h];
    dpr = forced ?? Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [under, over]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    face = getComputedStyle(host).fontFamily;
    if (changed && asked) plane.show(asked.r, asked.equal, true);
    drawUnder();
    drawOver();
  };
  const sizes = new ResizeObserver(() => resize());
  sizes.observe(host);
  const sight = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    wake();
  });
  sight.observe(host);
  document.addEventListener("visibilitychange", wake);

  const plane: Plane = {
    setLines(next) {
      lines = next;
      redraw();
    },
    setMarks(next) {
      const base = (m: Marks) => [m.walls, m.far, m.area];
      if (base(next).some((v, i) => v !== base(marks)[i])) stale = true;
      marks = next;
      wake();
    },
    setPaper(p, pi, isDark) {
      [paper, inPi, dark] = [p, pi, isDark];
      redraw();
    },
    show(r, equal, jump = false) {
      asked = { r, equal };
      goal.x = (r.x[0] + r.x[1]) / 2;
      goal.y = (r.y[0] + r.y[1]) / 2;
      goal.sx = W / (r.x[1] - r.x[0]);
      goal.sy = H / (r.y[1] - r.y[0]);
      if (equal) goal.sx = goal.sy = Math.min(goal.sx, goal.sy);
      speed.x = speed.y = 0;
      if (jump || still) {
        Object.assign(now, goal);
        const f = fr();
        queueMicrotask(() => events.onRange({ x: [f.x0, f.x1], y: [f.y0, f.y1] }));
      }
      redraw();
    },
    zoom: (factor) => zoomAt(factor, W / 2, H / 2),
    move(dx, dy) {
      asked = null;
      goal.x += (dx * W) / goal.sx;
      goal.y += (dy * H) / goal.sy;
      wake();
    },
    picture(color) {
      resize(Math.max(2, dpr));
      const out = document.createElement("canvas");
      out.width = under.width;
      out.height = under.height;
      const c = out.getContext("2d")!;
      c.fillStyle = color;
      c.fillRect(0, 0, out.width, out.height);
      c.drawImage(under, 0, 0);
      c.drawImage(over, 0, 0);
      resize();
      return out;
    },
    destroy() {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      sight.disconnect();
      document.removeEventListener("visibilitychange", wake);
      host.removeEventListener("pointerdown", down);
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", lift);
      host.removeEventListener("pointercancel", lift);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("wheel", wheel);
      host.style.cursor = "";
      under.remove();
      over.remove();
    },
  };
  return plane;
}
