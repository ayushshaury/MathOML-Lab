import type { RGB } from "@/components/surface/palettes";
import type { Net, Work } from "@/lib/math/neural";
import { classColor, css, inkPicture, mixRgb, paintFor, picture, sharpen, sideColor, type Paint } from "./paint";

/** Which part of the sum is being shown, step by step */
export type Phase = "input" | "forward" | "loss" | "backward" | "update" | "again";
export interface Walk { phase: Phase; layer: number; neuron: number }

export interface Scene {
  net: Net;
  /** what each neuron gives over the map, n values across; empty for digits */
  fields: Float32Array[][];
  n: number;
  kind: "map" | "curve" | "digits";
  /** the sample being looked at, already sent through */
  work: Work | null;
  inputs: string[];
  outputs: string[];
  titles: string[];
  walk: Walk | null;
  playing: boolean;
  picked: { l: number; j: number } | null;
}

/** wide: how wide the whole drawing is, so that a label can stay inside it */
export type Spot = { x: number; y: number; wide: number } & ({ kind: "node"; l: number; j: number } | { kind: "edge"; l: number; i: number; j: number });

export interface Diagram {
  set: (scene: Scene, dark: boolean) => void;
  picture: (paper: string) => HTMLCanvasElement;
  destroy: () => void;
}

interface Box { x: number; y: number; s: number }
const CYCLE = 1700;
const short = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)).replace("-", "−");

/** Draws the network and keeps it moving. It draws only while something changes, so an idle page costs nothing. */
export function createDiagram(host: HTMLElement, on: { hover: (s: Spot | null) => void; pick: (l: number, j: number) => void }, still: boolean): Diagram {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  host.append(canvas);
  let scene: Scene | null = null;
  let dark = false;
  let [W, H] = [0, 0];
  let boxes: Box[][] = [];
  /** weights as shown: they slide towards the real ones, so training looks smooth */
  let shown: Float64Array[] = [];
  let shapeKey = "";
  let born = 0;
  let tiles: HTMLCanvasElement[][] = [];
  let frame = 0;
  let font = "sans-serif";
  let over: Spot | null = null;

  const layout = () => {
    if (!scene) return;
    const { sizes } = scene.net;
    const digits = scene.kind === "digits";
    const small = W < 460;
    const top = 50;
    const bottom = 26;
    const photo = digits ? Math.min(W * 0.2, H * 0.34, 130) : 0;
    const left = digits ? 18 + photo / 2 : small ? 46 : 66;
    const words = Math.max(...scene.outputs.map((o) => o.length));
    const right = Math.max(small ? 46 : 70, words * 7.5 + 44);
    const gap = (W - left - right) / (sizes.length - 1);
    boxes = sizes.map((count, l) => {
      const x = left + gap * l;
      if (digits && l === 0) return [{ x, y: (top + H - bottom) / 2, s: photo }];
      const pitch = Math.min((H - top - bottom) / count, 82);
      const s = Math.max(Math.min(pitch * 0.66, gap * 0.42, 46), 9);
      return Array.from({ length: count }, (_, j) => ({ x, y: (top + H - bottom) / 2 + (j - (count - 1) / 2) * pitch, s }));
    });
  };

  const paintTiles = () => {
    if (!scene) return;
    const { net, fields, n, kind, work } = scene;
    const p = paintFor(dark);
    const last = net.sizes.length - 1;
    tiles = boxes.map((column, l) =>
      column.map((_, j) => {
        const old = tiles[l]?.[j];
        if (kind === "digits") {
          if (l === 0) return inkPicture(p, work ? work.a[0] : new Float64Array(net.sizes[0]), old);
          if (l === 1 && last > 1) {
            // What this neuron looks for: ink on blue pixels speaks for it, ink on orange ones against it
            const { w, from } = net.layers[0];
            let top = 1e-9;
            for (let i = 0; i < from; i++) top = Math.max(top, Math.abs(w[j * from + i]));
            const side = Math.sqrt(from);
            return picture(side, side, (k) => sideColor(p, w[j * from + k] / top), true, old);
          }
          const a = work ? work.a[l][j] : 0;
          const top = work ? work.a[l].reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9) : 1;
          return picture(1, 1, () => (l === last ? mixRgb(p.none, p.sides[0], a) : sideColor(p, a / top)), true, old);
        }
        const f = fields[l]?.[j];
        if (!f) return document.createElement("canvas");
        if (kind === "curve") return curveTile(p, f, n, old);
        if (l === last) return picture(n, n, net.task === "multi" ? (k) => mixRgb(p.none, classColor(p, net.task, j), f[k] * 0.9) : (k) => sideColor(p, 2 * f[k] - 1), false, old);
        let top = 1e-9;
        for (let k = 0; k < f.length; k++) top = Math.max(top, Math.abs(f[k]));
        // A sigmoid never goes below zero, so its middle counts as neutral
        return net.act === "sigmoid" && l > 0 ? picture(n, n, (k) => sideColor(p, 2 * f[k] - 1), false, old) : picture(n, n, (k) => sideColor(p, f[k] / top), false, old);
      })
    );
  };

  const curveTile = (p: Paint, f: Float32Array, n: number, old?: HTMLCanvasElement) => {
    const made = old ?? document.createElement("canvas");
    made.width = made.height = 92;
    const c = made.getContext("2d")!;
    c.fillStyle = css(p.none);
    c.fillRect(0, 0, 92, 92);
    let [lo, hi] = [Infinity, -Infinity];
    for (const v of f) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
    const mid = (lo + hi) / 2;
    const reach = Math.max((hi - lo) / 2, 0.05);
    c.strokeStyle = css(p.sides[0]);
    c.lineWidth = 6;
    c.lineJoin = "round";
    c.beginPath();
    for (let i = 0; i < n; i++) c.lineTo((i / (n - 1)) * 92, 46 - ((f[i] - mid) / reach) * 34);
    c.stroke();
    return made;
  };

  const ends = (l: number, i: number, j: number) => {
    const a = boxes[l][scene!.kind === "digits" && l === 0 ? 0 : i];
    const b = boxes[l + 1][j];
    const [x0, x1] = [a.x + a.s / 2, b.x - b.s / 2];
    return { x0, y0: a.y, x1, y1: b.y, bend: (x1 - x0) * 0.45 };
  };
  const along = (e: ReturnType<typeof ends>, t: number): [number, number] => {
    const u = 1 - t;
    const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [k[0] * e.x0 + k[1] * (e.x0 + e.bend) + k[2] * (e.x1 - e.bend) + k[3] * e.x1, (k[0] + k[1]) * e.y0 + (k[2] + k[3]) * e.y1];
  };
  /** The edges that are drawn. All of a digit's pixels share one line to each neuron. */
  const eachEdge = (l: number, run: (i: number, j: number, w: number) => void) => {
    const { from, to } = scene!.net.layers[l];
    const w = shown[l];
    if (scene!.kind === "digits" && l === 0) {
      for (let j = 0; j < to; j++) {
        let sum = 0;
        for (let i = 0; i < from; i++) sum += w[j * from + i] ** 2;
        run(-1, j, Math.sqrt(sum / from));
      }
    } else for (let j = 0; j < to; j++) for (let i = 0; i < from; i++) run(i, j, w[j * from + i]);
  };

  const draw = (time: number, c: CanvasRenderingContext2D, paper?: string) => {
    if (!scene || !boxes.length) return false;
    const { net, walk, work, playing, picked, kind } = scene;
    const p = paintFor(dark);
    const last = net.sizes.length - 1;
    if (paper) {
      c.fillStyle = paper;
      c.fillRect(0, 0, W, H);
    }
    let moving = false;
    const age = still || paper ? 1e9 : time - born;
    net.layers.forEach((layer, l) => {
      const s = shown[l];
      for (let k = 0; k < s.length; k++) {
        const gap = layer.w[k] - s[k];
        if (Math.abs(gap) < 1e-3 || still || paper) s[k] = layer.w[k];
        else {
          s[k] += gap * 0.22;
          moving = true;
        }
      }
    });
    const lit = (l: number, i: number, j: number) => {
      if (!walk) return !picked || (picked.l === l + 1 && picked.j === j) || (picked.l === l && picked.j === i) || (kind === "digits" && l === 0 && picked.l === 0);
      if (walk.phase === "forward" || walk.phase === "update") return walk.layer === l + 1 && walk.neuron === j;
      if (walk.phase === "backward") return walk.layer === l && walk.neuron === i;
      return walk.phase === "again";
    };

    /* the weights */
    c.lineCap = "round";
    for (let l = 0; l < last; l++) {
      const appear = Math.min(Math.max((age - l * 110) / 420, 0), 1);
      if (appear < 1) moving = true;
      if (!appear) continue;
      let top = 0.4;
      eachEdge(l, (_, __, w) => (top = Math.max(top, Math.abs(w))));
      eachEdge(l, (i, j, w) => {
        const size = Math.abs(w) / top;
        const e = ends(l, i, j);
        const bright = lit(l, i, j);
        const grey = kind === "digits" && l === 0;
        c.strokeStyle = css(grey ? mixRgb(p.none, p.strong, 0.35) : w >= 0 ? p.sides[0] : p.sides[1], (bright ? 0.22 + 0.68 * size : 0.05 + 0.07 * size) * appear);
        c.lineWidth = 0.5 + (bright ? 4 : 2) * Math.pow(size, 0.8);
        c.beginPath();
        c.moveTo(e.x0, e.y0);
        if (appear === 1) c.bezierCurveTo(e.x0 + e.bend, e.y0, e.x1 - e.bend, e.y1, e.x1, e.y1);
        else for (let t = 0.05; t <= appear; t += 0.05) c.lineTo(...along(e, t));
        c.stroke();
      });
    }

    /* signals: forwards in the colour of the weight, backwards in red */
    const glow = net.sizes.map(() => 0);
    let back = false;
    if (!still && !paper && age > 500 && (playing || (walk && ["forward", "backward", "again"].includes(walk.phase)))) {
      moving = true;
      const pulse = (l: number, q: number, reverse: boolean) => {
        const list: [number, number, number][] = [];
        eachEdge(l, (i, j, w) => lit(l, i, j) && list.push([i, j, w]));
        list.sort((a, b) => Math.abs(b[2]) - Math.abs(a[2]));
        const top = Math.abs(list[0]?.[2] ?? 1) || 1;
        for (const [i, j, w] of list.slice(0, 40)) {
          const e = ends(l, i, j);
          const size = 1.5 + 2.2 * Math.sqrt(Math.abs(w) / top);
          const color = reverse ? p.back : kind === "digits" && l === 0 ? p.strong : w >= 0 ? p.sides[0] : p.sides[1];
          for (let tail = 0; tail < 4; tail++) {
            const t = q - tail * 0.035;
            if (t < 0 || t > 1) continue;
            const [x, y] = along(e, reverse ? 1 - t : t);
            c.fillStyle = css(color, 0.95 - tail * 0.25);
            c.beginPath();
            c.arc(x, y, size * (1 - tail * 0.16), 0, 7);
            c.fill();
          }
        }
      };
      if (walk && walk.phase !== "again") {
        const q = (time % 1300) / 1000;
        back = walk.phase === "backward";
        // The error starts at the output, so nothing has travelled back yet at that step
        if (q <= 1.1 && !(back && walk.layer === last)) pulse(back ? walk.layer : walk.layer - 1, q, back);
      } else {
        const u = (time % CYCLE) / CYCLE;
        back = u >= 0.5 && !walk;
        const way = ((walk ? u * 2 : u * 2) % 1) * (last + 0.25);
        for (let l = 0; l < last; l++) {
          const q = way - (back ? last - 1 - l : l);
          if (q >= 0 && q <= 1.1) pulse(l, q, back);
        }
        for (let l = 0; l <= last; l++) glow[l] = Math.max(0, 1 - Math.abs(way - (back ? last - l : l)) * 2.6);
      }
    }

    /* the neurons */
    c.textAlign = "center";
    c.textBaseline = "middle";
    boxes.forEach((column, l) => {
      column.forEach((b, j) => {
        const r = Math.min(b.s * 0.28, 12);
        const [x, y] = [b.x - b.s / 2, b.y - b.s / 2];
        const chosen = walk ? (walk.phase === "input" && l === 0) || (walk.phase === "loss" && l === last) || (["forward", "backward", "update"].includes(walk.phase) && walk.layer === l && walk.neuron === j) : picked?.l === l && picked.j === j;
        const hot = over?.kind === "node" && over.l === l && over.j === j;
        if (glow[l] > 0) {
          c.fillStyle = css(back ? p.back : p.sides[0], glow[l] * 0.28);
          c.beginPath();
          c.roundRect(x - 5, y - 5, b.s + 10, b.s + 10, r + 5);
          c.fill();
        }
        c.save();
        c.beginPath();
        c.roundRect(x, y, b.s, b.s, r);
        c.fillStyle = css(p.none);
        c.fill();
        c.clip();
        const tile = tiles[l]?.[j];
        c.imageSmoothingEnabled = kind !== "digits";
        c.imageSmoothingQuality = "high";
        if (tile?.width) c.drawImage(tile, x, y, b.s, b.s);
        c.restore();
        c.beginPath();
        c.roundRect(x, y, b.s, b.s, r);
        c.strokeStyle = chosen || hot ? css(walk?.phase === "backward" ? p.back : p.strong) : css(p.strong, 0.18);
        c.lineWidth = chosen ? 2.5 : hot ? 1.5 : 1;
        c.stroke();
        c.font = `600 12px ${font}`;
        c.fillStyle = css(p.strong);
        if (l === 0 && kind !== "digits") {
          c.textAlign = "right";
          c.fillText(scene!.inputs[j], x - 9, b.y);
          c.textAlign = "center";
        }
        if (l === last && scene!.outputs[j]) {
          c.textAlign = "left";
          c.fillText(scene!.outputs[j], x + b.s + 8, b.y);
          c.textAlign = "center";
        }
        /* numbers, in the walk through one point */
        if (walk && work && !(kind === "digits" && l === 0)) {
          const reached = walk.phase === "input" ? l === 0 : walk.phase === "forward" ? l <= walk.layer : walk.phase === "backward" ? l >= walk.layer : walk.phase === "update" ? false : true;
          if (reached && (b.s > 20 || chosen)) {
            const text = walk.phase === "backward" ? `δ ${short(work.d[l][j])}` : short(work.a[l][j]);
            c.font = `500 10.5px ${font}`;
            const wide = c.measureText(text).width + 9;
            const ty = b.y + b.s / 2 + 1;
            c.fillStyle = css(p.paper, 0.94);
            c.beginPath();
            c.roundRect(b.x - wide / 2, ty - 7, wide, 15, 7.5);
            c.fill();
            c.strokeStyle = css(p.strong, 0.14);
            c.lineWidth = 1;
            c.stroke();
            c.fillStyle = css(p.strong);
            c.fillText(text, b.x, ty + 0.5);
          }
        }
      });
      const gap = boxes.length > 1 ? boxes[1][0].x - boxes[0][0].x : W;
      c.font = `600 ${gap < 84 ? 10 : 11.5}px ${font}`;
      c.fillStyle = p.soft;
      const title = scene!.titles[l];
      const half = c.measureText(title).width / 2;
      c.fillText(title, Math.min(Math.max(column[0].x, half + 8), W - half - 8), 25);
    });
    return moving;
  };

  const tick = (time: number) => {
    frame = 0;
    const c = sharpen(canvas, W, H);
    if (c && draw(time, c)) wake();
  };
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  const watch = new ResizeObserver(([e]) => {
    [W, H] = [Math.round(e.contentRect.width), Math.round(e.contentRect.height)];
    font = getComputedStyle(host).fontFamily;
    layout();
    wake();
  });
  watch.observe(host);

  const find = (e: PointerEvent | MouseEvent): Spot | null => {
    if (!scene) return null;
    const r = host.getBoundingClientRect();
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    for (let l = 0; l < boxes.length; l++) {
      for (let j = 0; j < boxes[l].length; j++) {
        const b = boxes[l][j];
        if (Math.abs(x - b.x) <= b.s / 2 + 3 && Math.abs(y - b.y) <= b.s / 2 + 3) return { kind: "node", l, j, x: b.x, y: b.y - b.s / 2, wide: W };
      }
    }
    let best: Spot | null = null;
    let near = 7;
    for (let l = scene.kind === "digits" ? 1 : 0; l < boxes.length - 1; l++) {
      if (x < boxes[l][0].x || x > boxes[l + 1][0].x) continue;
      eachEdge(l, (i, j) => {
        const e = ends(l, i, j);
        for (let t = 0.05; t < 1; t += 0.05) {
          const [px, py] = along(e, t);
          const far = Math.hypot(px - x, py - y);
          if (far < near) {
            near = far;
            best = { kind: "edge", l, i, j, x, y, wide: W };
          }
        }
      });
    }
    return best;
  };
  const key = (s: Spot | null) => (s ? `${s.kind}${s.l}.${s.j}.${"i" in s ? s.i : ""}` : "");
  const moveOver = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    const s = find(e);
    if (key(s) === key(over)) return;
    over = s;
    host.style.cursor = s?.kind === "node" ? "pointer" : "default";
    on.hover(s);
    wake();
  };
  const leave = () => {
    over = null;
    on.hover(null);
    wake();
  };
  const click = (e: MouseEvent) => {
    const s = find(e);
    on.pick(s?.kind === "node" ? s.l : -1, s?.kind === "node" ? s.j : -1);
  };
  host.addEventListener("pointermove", moveOver);
  host.addEventListener("pointerleave", leave);
  host.addEventListener("click", click);

  return {
    set: (next, nextDark) => {
      scene = next;
      dark = nextDark;
      const now = `${next.kind}:${next.net.sizes.join()}`;
      if (now !== shapeKey) {
        shapeKey = now;
        born = performance.now();
        shown = next.net.layers.map((l) => l.w.slice());
        tiles = [];
        over = null;
      }
      layout();
      paintTiles();
      wake();
    },
    picture: (paper) => {
      const made = document.createElement("canvas");
      [made.width, made.height] = [W * 2, H * 2];
      const c = made.getContext("2d")!;
      c.scale(2, 2);
      draw(0, c, paper);
      return made;
    },
    destroy: () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      host.removeEventListener("pointermove", moveOver);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("click", click);
      canvas.remove();
    },
  };
}
