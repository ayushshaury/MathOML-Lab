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
  /** each layer's name, and what it is made of */
  titles: [name: string, detail: string][];
  walk: Walk | null;
  playing: boolean;
  picked: { l: number; j: number } | null;
  /** layers standing in space, or laid out flat */
  deep: boolean;
}

/** wide: how wide the whole drawing is, so that a label can stay inside it */
export type Spot = { x: number; y: number; wide: number } & ({ kind: "node"; l: number; j: number } | { kind: "edge"; l: number; i: number; j: number });

export interface Diagram {
  set: (scene: Scene, dark: boolean) => void;
  turn: (yaw: number, pitch: number) => void;
  picture: (paper: string) => HTMLCanvasElement;
  destroy: () => void;
}

type Vec = [number, number, number];
/** A tile on screen: its middle, and the steps from there to its right edge and to its bottom edge */
interface Tile { x: number; y: number; ux: number; uy: number; vx: number; vy: number; s: number }
/** Where a layer stands in space */
interface Plate { x: number; w: number; h: number; tile: number; at: [z: number, y: number][] }

const CYCLE = 2100;
const HOME = { yaw: -0.66, pitch: 0.27 };
const FAR = 9;
const GAP = 1.75;
const short = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v && Math.abs(v) < 0.005 ? v.toExponential(0) : v.toFixed(2)).replace(/-/g, "−");
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** A steady "random" number for each edge, so its signals keep their own rhythm */
const beat = (l: number, i: number, j: number) => (Math.abs(Math.sin(l * 12.99 + i * 78.23 + j * 37.72)) * 43758.5) % 1;

/** Draws the network and keeps it moving. It draws only while something changes, so an idle page costs nothing. */
export function createDiagram(host: HTMLElement, on: { hover: (s: Spot | null) => void; pick: (l: number, j: number) => void }, still: boolean): Diagram {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  host.append(canvas);
  let scene: Scene | null = null;
  let dark = false;
  let [W, H] = [0, 0];
  let flat: Tile[][] = [];
  let plates: Plate[] = [];
  /** tiles as they are drawn now, somewhere between flat and deep */
  let tiles: Tile[][] = [];
  /** weights as shown: they slide towards the real ones, so training looks smooth */
  let shown: Float64Array[] = [];
  let shapeKey = "";
  let born = 0;
  let pictures: HTMLCanvasElement[][] = [];
  let frame = 0;
  let last = 0;
  let font = "sans-serif";
  let over: Spot | null = null;
  let depth = 1;
  let { yaw, pitch } = HOME;
  const goal = { ...HOME };
  let drift = 0;
  let zoom = 100;
  let shift: [number, number] = [0, 0];

  /* ------------------------------ geometry ------------------------------ */

  const layout = () => {
    if (!scene) return;
    const { sizes } = scene.net;
    const digits = scene.kind === "digits";
    const small = W < 460;
    const top = 58;
    const bottom = 52;
    const photo = digits ? Math.min(W * 0.2, H * 0.34, 140) : 0;
    const left = digits ? 24 + photo / 2 : small ? 46 : 66;
    const words = Math.max(...scene.outputs.map((o) => o.length));
    const right = Math.max(small ? 46 : 70, words * 7.5 + 44);
    const gap = (W - left - right) / (sizes.length - 1);
    const square = (x: number, y: number, s: number): Tile => ({ x, y, ux: s / 2, uy: 0, vx: 0, vy: s / 2, s });
    flat = sizes.map((count, l) => {
      const x = left + gap * l;
      if (digits && l === 0) return [square(x, (top + H - bottom) / 2, photo)];
      const pitchY = Math.min((H - top - bottom) / count, 74);
      const s = clamp(Math.min(pitchY * 0.68, gap * 0.4, 42), 9, 42);
      return Array.from({ length: count }, (_, j) => square(x, (top + H - bottom) / 2 + (j - (count - 1) / 2) * pitchY, s));
    });
    plates = sizes.map((count, l) => {
      const x = (l - (sizes.length - 1) / 2) * GAP;
      if (digits && l === 0) return { x, w: 1.9, h: 1.9, tile: 1.72, at: [[0, 0]] };
      const end = l === 0 || l === sizes.length - 1;
      const columns = end ? (count > 7 ? 2 : 1) : count <= 3 ? 1 : count <= 10 ? 2 : count <= 15 ? 3 : 4;
      const rows = Math.ceil(count / columns);
      const tile = Math.min(0.5, 2.5 / (rows * 1.24));
      const step = tile * 1.24;
      const at = Array.from({ length: count }, (_, j): [number, number] => {
        const row = Math.floor(j / columns);
        const inRow = row === rows - 1 ? count - row * columns : columns;
        return [-((j % columns) - (inRow - 1) / 2) * step, ((rows - 1) / 2 - row) * step];
      });
      return { x, w: columns * step + 0.16, h: rows * step + 0.16, tile, at };
    });
    fit();
  };

  const look = ([x, y, z]: Vec, a = yaw + Math.sin(drift) * 0.05, b = pitch): [number, number, number] => {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const across = x * c + z * s;
    const near = z * c - x * s;
    const up = y * Math.cos(b) - near * Math.sin(b);
    const close = y * Math.sin(b) + near * Math.cos(b);
    const k = FAR / (FAR - close);
    return [across * k, -up * k, k];
  };
  /** The size at which the whole network fits, seen from the usual side */
  const fit = () => {
    const all = plates.flatMap((p) => [-1, 1].flatMap((a) => [-1, 1].map((b) => look([p.x, (b * p.h) / 2, (a * p.w) / 2], HOME.yaw, HOME.pitch))));
    const [x0, x1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
    const [y0, y1] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
    const words = Math.max(...(scene?.outputs.map((o) => o.length) ?? [0]));
    const side = scene?.kind === "digits" ? 26 : 44;
    const end = scene?.kind === "digits" ? 30 : Math.max(words * 7.5 + 20, 44);
    zoom = Math.min((W - side - end) / (x1 - x0), (H - 130) / (y1 - y0), 230);
    shift = [side + (W - side - end) / 2 - ((x0 + x1) / 2) * zoom, 68 + (H - 130) / 2 - ((y0 + y1) / 2) * zoom];
  };
  const screen = (p: Vec): [number, number] => {
    const [x, y] = look(p);
    return [x * zoom + shift[0], y * zoom + shift[1]];
  };
  const place = () => {
    const m = ease(depth);
    tiles = plates.map((p, l) =>
      p.at.map(([z, y], j): Tile => {
        const a = flat[l][j];
        if (m === 0) return a;
        const r = p.tile / 2;
        const [cx, cy] = screen([p.x, y, z]);
        const [rx, ry] = screen([p.x, y, z - r]); // seen from this side, right is towards smaller z
        const [bx, by] = screen([p.x, y - r, z]);
        const t = { x: mix(a.x, cx, m), y: mix(a.y, cy, m), ux: mix(a.ux, rx - cx, m), uy: mix(a.uy, ry - cy, m), vx: mix(a.vx, bx - cx, m), vy: mix(a.vy, by - cy, m) };
        return { ...t, s: 2 * Math.min(Math.hypot(t.ux, t.uy), Math.hypot(t.vx, t.vy)) };
      })
    );
  };

  const ends = (l: number, i: number, j: number) => {
    const a = tiles[l][scene!.kind === "digits" && l === 0 ? 0 : i];
    const b = tiles[l + 1][j];
    const [x0, x1] = [a.x + a.ux, b.x - b.ux];
    return { x0, y0: a.y + a.uy, x1, y1: b.y - b.uy, bend: (x1 - x0) * 0.45 };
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

  /* ------------------------------ pictures ------------------------------ */

  const paintTiles = () => {
    if (!scene) return;
    const { net, fields, n, kind, work } = scene;
    const p = paintFor(dark);
    const end = net.sizes.length - 1;
    pictures = flat.map((column, l) =>
      column.map((_, j) => {
        const old = pictures[l]?.[j];
        if (kind === "digits") {
          if (l === 0) return inkPicture(p, work ? work.a[0] : new Float64Array(net.sizes[0]), old);
          if (l === 1 && end > 1) {
            // What this neuron looks for: ink on blue pixels speaks for it, ink on rose ones against it
            const { w, from } = net.layers[0];
            let top = 1e-9;
            for (let i = 0; i < from; i++) top = Math.max(top, Math.abs(w[j * from + i]));
            const side = Math.sqrt(from);
            return picture(side, side, (k) => sideColor(p, w[j * from + k] / top), true, old);
          }
          const a = work ? work.a[l][j] : 0;
          const top = work ? work.a[l].reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9) : 1;
          return picture(1, 1, () => (l === end ? mixRgb(p.none, p.sides[0], a) : sideColor(p, a / top)), true, old);
        }
        const f = fields[l]?.[j];
        if (!f) return document.createElement("canvas");
        if (kind === "curve") return curveTile(p, f, n, old);
        if (l === end) return picture(n, n, net.task === "multi" ? (k) => mixRgb(p.none, classColor(p, net.task, j), f[k] * 0.7) : (k) => sideColor(p, 2 * f[k] - 1), false, old);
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
    const trace = () => {
      c.beginPath();
      for (let i = 0; i < n; i++) c.lineTo((i / (n - 1)) * 92, 46 - ((f[i] - mid) / reach) * 32);
    };
    trace();
    c.lineTo(92, 92);
    c.lineTo(0, 92);
    c.fillStyle = css(p.sides[0], 0.14);
    c.fill();
    trace();
    c.strokeStyle = css(p.sides[0]);
    c.lineWidth = 4.5;
    c.lineJoin = "round";
    c.stroke();
    return made;
  };

  /* ------------------------------- drawing ------------------------------ */

  const drawFloor = (c: CanvasRenderingContext2D, p: Paint, m: number) => {
    const low = -Math.max(...plates.map((q) => q.h)) / 2 - 0.22;
    const reachX = plates[plates.length - 1].x + 1.5;
    const reachZ = 2.2;
    c.lineWidth = 1;
    const fade = (x: number, z: number) => Math.max(0, 1 - Math.hypot(x / (reachX + 0.3), z / (reachZ + 0.3)) ** 2);
    const line = (a: Vec, b: Vec) => {
      for (let k = 0; k < 8; k++) {
        const at = (t: number): Vec => [mix(a[0], b[0], t), low, mix(a[2], b[2], t)];
        const mid = at((k + 0.5) / 8);
        c.strokeStyle = css(p.strong, fade(mid[0], mid[2]) * 0.11 * m);
        c.beginPath();
        c.moveTo(...screen(at(k / 8)));
        c.lineTo(...screen(at((k + 1) / 8)));
        c.stroke();
      }
    };
    const step = GAP / 3;
    for (let x = 0; x <= reachX; x += step) for (const s of x ? [-1, 1] : [1]) line([x * s, low, -reachZ], [x * s, low, reachZ]);
    for (let z = 0; z <= reachZ; z += step) for (const s of z ? [-1, 1] : [1]) line([-reachX, low, z * s], [reachX, low, z * s]);
  };

  const outline = (c: CanvasRenderingContext2D, t: Tile, grow: number, round: number) => {
    // Drawn in the tile's own slanted space; the stroke afterwards keeps an even width
    c.save();
    const k = 1 + (2 * grow) / Math.max(t.s, 1);
    c.transform(t.ux * k, t.uy * k, t.vx * k, t.vy * k, t.x, t.y);
    c.beginPath();
    c.roundRect(-1, -1, 2, 2, round);
    c.restore();
  };

  const draw = (time: number, c: CanvasRenderingContext2D, paper?: string) => {
    if (!scene || !flat.length) return false;
    const { net, walk, work, playing, picked, kind, titles } = scene;
    const p = paintFor(dark);
    const end = net.sizes.length - 1;
    const m = ease(depth);
    place();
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
    if (m > 0) drawFloor(c, p, m);
    const focus = walk !== null || picked !== null;
    const lit = (l: number, i: number, j: number) => {
      if (!walk) return !picked || (picked.l === l + 1 && picked.j === j) || (picked.l === l && picked.j === i) || (kind === "digits" && l === 0 && picked.l === 0);
      if (walk.phase === "forward" || walk.phase === "update") return walk.layer === l + 1 && walk.neuron === j;
      if (walk.phase === "backward") return walk.layer === l && walk.neuron === i;
      return walk.phase === "again";
    };

    /* the weights, fine lines whose strength is the weight's */
    c.lineCap = "round";
    for (let l = 0; l < end; l++) {
      const appear = clamp((age - l * 130) / 520, 0, 1);
      if (appear < 1) moving = true;
      if (!appear) continue;
      let top = 0.4;
      let count = 0;
      eachEdge(l, (_, __, w) => {
        top = Math.max(top, Math.abs(w));
        count++;
      });
      const thin = clamp(1.25 - count / 260, 0.55, 1.1);
      eachEdge(l, (i, j, w) => {
        const size = Math.abs(w) / top;
        const e = ends(l, i, j);
        const bright = lit(l, i, j);
        const grey = kind === "digits" && l === 0;
        const alpha = bright ? (focus ? 0.3 + 0.65 * size : (0.07 + 0.6 * Math.pow(size, 1.4)) * thin) : 0.035 + 0.03 * size;
        c.strokeStyle = css(grey ? mixRgb(p.none, p.strong, 0.5) : w >= 0 ? p.sides[0] : p.sides[1], alpha);
        c.lineWidth = 0.6 + (bright ? (focus ? 2.4 : 1.7) : 0.3) * size;
        c.beginPath();
        c.moveTo(e.x0, e.y0);
        if (appear === 1) c.bezierCurveTo(e.x0 + e.bend, e.y0, e.x1 - e.bend, e.y1, e.x1, e.y1);
        else for (let t = 0.04; t <= ease(appear); t += 0.04) c.lineTo(...along(e, t));
        c.stroke();
      });
    }

    /* signals: streaks of light, forwards in the colour of the weight, backwards in violet */
    const glow = net.sizes.map(() => 0);
    let back = false;
    if (!still && !paper && age > 700 && (playing || (walk && ["forward", "backward", "again"].includes(walk.phase)))) {
      moving = true;
      c.globalCompositeOperation = dark ? "lighter" : "source-over";
      const pulse = (l: number, way: number, reverse: boolean, spread: number) => {
        const list: [number, number, number][] = [];
        eachEdge(l, (i, j, w) => lit(l, i, j) && list.push([i, j, w]));
        list.sort((a, b) => Math.abs(b[2]) - Math.abs(a[2]));
        const top = Math.abs(list[0]?.[2] ?? 1) || 1;
        for (const [i, j, w] of list.slice(0, 44)) {
          const q = way - (beat(l, i, j) - 0.5) * spread;
          if (q <= 0 || q >= 1.2) continue;
          const e = ends(l, i, j);
          const size = 0.45 + 0.55 * Math.sqrt(Math.abs(w) / top);
          const color = reverse ? p.back : kind === "digits" && l === 0 ? p.sides[0] : w >= 0 ? p.sides[0] : p.sides[1];
          const at = (t: number) => along(e, reverse ? 1 - t : t);
          for (let k = 0; k < 6; k++) {
            const [a, b] = [clamp(q - (k + 1) * 0.034, 0, 1), clamp(q - k * 0.034, 0, 1)];
            if (b <= a) continue;
            c.strokeStyle = css(color, (0.95 - k * 0.15) * size);
            c.lineWidth = (2.5 - k * 0.28) * size;
            c.beginPath();
            c.moveTo(...at(a));
            c.lineTo(...at(b));
            c.stroke();
          }
          if (q > 1) continue;
          const [x, y] = at(q);
          c.fillStyle = css(color, 0.2 * size);
          c.beginPath();
          c.arc(x, y, 5.5 * size, 0, 7);
          c.fill();
          c.fillStyle = css(dark ? mixRgb(color, [255, 255, 255], 0.55) : color);
          c.beginPath();
          c.arc(x, y, 1.7 * size, 0, 7);
          c.fill();
        }
      };
      if (walk && walk.phase !== "again") {
        back = walk.phase === "backward";
        // The error starts at the output, so nothing has travelled back yet at that step
        if (!(back && walk.layer === end)) pulse(back ? walk.layer : walk.layer - 1, (time % 1400) / 1100, back, 0.12);
      } else {
        const u = (time % CYCLE) / CYCLE;
        back = u >= 0.5 && !walk;
        const way = ((u * 2) % 1) * (end + 0.4);
        for (let l = 0; l < end; l++) pulse(l, way - (back ? end - 1 - l : l), back, 0.3);
        for (let l = 0; l <= end; l++) glow[l] = Math.max(0, 1 - Math.abs(way - (back ? end - l : l)) * 2.2);
      }
      c.globalCompositeOperation = "source-over";
    }

    /* the layers */
    c.textBaseline = "middle";
    tiles.forEach((column, l) => {
      const plate = plates[l];
      if (m > 0) {
        const corner = ([a, b]: [number, number]) => screen([plate.x, (b * plate.h) / 2, (-a * plate.w) / 2]);
        const [ax, ay] = corner([-1, 1]);
        const [bx, by] = corner([1, 1]);
        const [dx, dy] = corner([-1, -1]);
        const t: Tile = { x: (bx + dx) / 2, y: (by + dy) / 2, ux: (bx - ax) / 2, uy: (by - ay) / 2, vx: (dx - ax) / 2, vy: (dy - ay) / 2, s: 1 };
        outline(c, t, 0, 0.1);
        const glass = c.createLinearGradient(ax, ay, bx, dy);
        glass.addColorStop(0, css(dark ? [70, 74, 92] : [255, 255, 255], (dark ? 0.34 : 0.78) * m));
        glass.addColorStop(1, css(dark ? [28, 30, 40] : [226, 232, 246], (dark ? 0.26 : 0.5) * m));
        c.fillStyle = glass;
        c.fill();
        if (glow[l]) {
          c.fillStyle = css(back ? p.back : p.sides[0], glow[l] * 0.13 * m);
          c.fill();
        }
        c.strokeStyle = glow[l] ? css(mixRgb(p.strong, back ? p.back : p.sides[0], glow[l]), (0.16 + glow[l] * 0.5) * m) : css(p.strong, 0.16 * m);
        c.lineWidth = 1;
        c.stroke();
      }
      column.forEach((b, j) => {
        const chosen = walk ? (walk.phase === "input" && l === 0) || (walk.phase === "loss" && l === end) || (["forward", "backward", "update"].includes(walk.phase) && walk.layer === l && walk.neuron === j) : picked?.l === l && picked.j === j;
        const hot = over?.kind === "node" && over.l === l && over.j === j;
        const round = kind === "digits" && l === 0 ? 0.08 : 0.36;
        if (glow[l] > 0 && m < 1) {
          outline(c, b, 4, round);
          c.fillStyle = css(back ? p.back : p.sides[0], glow[l] * 0.2 * (1 - m));
          c.fill();
        }
        outline(c, b, 0, round);
        c.save();
        c.fillStyle = css(p.none);
        c.fill();
        c.clip();
        const image = pictures[l]?.[j];
        c.imageSmoothingEnabled = kind !== "digits";
        c.imageSmoothingQuality = "high";
        c.transform(b.ux, b.uy, b.vx, b.vy, b.x, b.y);
        if (image?.width) c.drawImage(image, -1, -1, 2, 2);
        c.restore();
        outline(c, b, 0, round);
        c.strokeStyle = chosen || hot ? css(walk?.phase === "backward" ? p.back : p.strong) : css(p.strong, 0.22);
        c.lineWidth = chosen ? 2 : hot ? 1.5 : 0.8;
        c.stroke();
        const inside = kind === "digits" && l === end;
        if (inside) {
          const sure = work?.a[l][j] ?? 0;
          c.font = `600 ${clamp(b.s * 0.46, 9, 15)}px ${font}`;
          c.textAlign = "center";
          c.fillStyle = sure > 0.5 ? "#fff" : css(p.strong, 0.72);
          c.fillText(scene!.outputs[j], b.x, b.y + 0.5);
        }
        c.font = `600 12px ${font}`;
        c.fillStyle = css(p.strong, 0.85);
        if (l === 0 && kind !== "digits") {
          c.textAlign = "right";
          c.fillText(scene!.inputs[j], b.x - Math.abs(b.ux) - 10 - m * 5, b.y);
        }
        if (l === end && !inside && scene!.outputs[j]) {
          c.textAlign = "left";
          c.fillText(scene!.outputs[j], b.x + Math.abs(b.ux) + 10 + m * 5, b.y);
        }
        /* numbers, in the walk through one point */
        if (walk && work && !(kind === "digits" && l === 0)) {
          const reached = walk.phase === "input" ? l === 0 : walk.phase === "forward" ? l <= walk.layer : walk.phase === "backward" ? l >= walk.layer : walk.phase !== "update";
          if (reached && (b.s > 19 || chosen)) {
            const text = walk.phase === "backward" ? `δ ${short(work.d[l][j])}` : short(work.a[l][j]);
            c.textAlign = "center";
            c.font = `500 10.5px ${font}`;
            const wide = c.measureText(text).width + 9;
            const ty = b.y + Math.abs(b.vy) + 1;
            c.fillStyle = css(p.paper, 0.95);
            c.beginPath();
            c.roundRect(b.x - wide / 2, ty - 7, wide, 15, 7.5);
            c.fill();
            c.strokeStyle = css(p.strong, 0.16);
            c.lineWidth = 1;
            c.stroke();
            c.fillStyle = css(p.strong);
            c.fillText(text, b.x, ty + 0.5);
          }
        }
      });
    });

    /* names, in one line under the layers */
    const middle = (l: number) => mix(flat[l][0].x, screen([plates[l].x, 0, 0])[0], m);
    const gap = (middle(end) - middle(0)) / end;
    c.textAlign = "center";
    titles.forEach(([name, detail], l) => {
      const [fx, fy] = screen([plates[l].x, -plates[l].h / 2, 0]);
      const x = mix(flat[l][0].x, fx, m);
      const y = mix(H - 34, clamp(fy + 20, 0, H - 30), m);
      c.font = `600 ${gap < 84 ? 10 : 11.5}px ${font}`;
      const half = c.measureText(name).width / 2;
      const at = clamp(x, half + 8, W - half - 8);
      c.fillStyle = css(p.strong, 0.88);
      c.fillText(name, at, y);
      if (gap < 62) return;
      c.font = `500 10.5px ${font}`;
      c.fillStyle = p.soft;
      c.fillText(detail, at, y + 15);
    });
    return moving;
  };

  const tick = (time: number) => {
    frame = 0;
    const dt = clamp((time - last) / 1000, 0, 0.05);
    last = time;
    let moving = false;
    const to = scene?.deep ? 1 : 0;
    if (depth !== to) {
      depth = still ? to : clamp(depth + Math.sign(to - depth) * dt * 1.7, Math.min(depth, to), Math.max(depth, to));
      moving = true;
    }
    const k = still ? 1 : 1 - Math.exp(-dt * 12);
    yaw += (goal.yaw - yaw) * k;
    pitch += (goal.pitch - pitch) * k;
    if (Math.abs(goal.yaw - yaw) + Math.abs(goal.pitch - pitch) > 1e-3) moving = true;
    if (scene?.playing && !still) drift += dt * 0.5;
    const c = sharpen(canvas, W, H);
    if (c && (draw(time, c) || moving)) wake();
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

  /* ------------------------------- pointer ------------------------------ */

  const find = (e: PointerEvent | MouseEvent): Spot | null => {
    if (!scene || !tiles.length) return null;
    const r = host.getBoundingClientRect();
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    for (let l = tiles.length - 1; l >= 0; l--) {
      for (let j = 0; j < tiles[l].length; j++) {
        const b = tiles[l][j];
        // Back into the tile's own square
        const area = b.ux * b.vy - b.uy * b.vx || 1;
        const [u, v] = [((x - b.x) * b.vy - (y - b.y) * b.vx) / area, ((y - b.y) * b.ux - (x - b.x) * b.uy) / area];
        if (Math.abs(u) <= 1.1 && Math.abs(v) <= 1.1) return { kind: "node", l, j, x: b.x, y: b.y - Math.abs(b.vy), wide: W };
      }
    }
    let best: Spot | null = null;
    let near = 6;
    for (let l = scene.kind === "digits" ? 1 : 0; l < tiles.length - 1; l++) {
      eachEdge(l, (i, j) => {
        const e = ends(l, i, j);
        if (x < Math.min(e.x0, e.x1) || x > Math.max(e.x0, e.x1)) return;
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
  let held: { x: number; y: number; yaw: number; pitch: number; touch: boolean } | null = null;
  let turned = false;
  const turn = (a: number, b: number) => {
    // The fronts of the layers must stay in view
    goal.yaw = clamp(a, -1, -0.25);
    goal.pitch = clamp(b, -0.15, 0.85);
    wake();
  };
  const down = (e: PointerEvent) => {
    if (e.button) return;
    turned = false;
    if (scene?.deep) held = { x: e.clientX, y: e.clientY, yaw: goal.yaw, pitch: goal.pitch, touch: e.pointerType === "touch" };
  };
  const moveOver = (e: PointerEvent) => {
    if (held) {
      const [dx, dy] = [e.clientX - held.x, e.clientY - held.y];
      if (!turned && Math.hypot(dx, dy) > 4) {
        turned = true;
        host.setPointerCapture(e.pointerId);
        host.style.cursor = "grabbing";
        over = null;
        on.hover(null);
      }
      // A finger moving up or down scrolls the page
      if (turned) turn(held.yaw + dx * 0.006, held.touch ? held.pitch : held.pitch + dy * 0.005);
      return;
    }
    if (e.pointerType === "touch") return;
    const s = find(e);
    if (key(s) === key(over)) return;
    over = s;
    host.style.cursor = s?.kind === "node" ? "pointer" : scene?.deep ? "grab" : "default";
    on.hover(s);
    wake();
  };
  const up = () => {
    held = null;
    host.style.cursor = scene?.deep ? "grab" : "default";
  };
  const leave = () => {
    if (held) return;
    over = null;
    on.hover(null);
    wake();
  };
  const click = (e: MouseEvent) => {
    if (turned) return;
    const s = find(e);
    on.pick(s?.kind === "node" ? s.l : -1, s?.kind === "node" ? s.j : -1);
  };
  const back = () => scene?.deep && turn(HOME.yaw, HOME.pitch);
  const listen = [["pointerdown", down], ["pointermove", moveOver], ["pointerup", up], ["pointercancel", up], ["pointerleave", leave], ["click", click], ["dblclick", back]] as [string, EventListener][];
  for (const [name, run] of listen) host.addEventListener(name, run);

  return {
    set: (next, nextDark) => {
      const first = !scene;
      scene = next;
      dark = nextDark;
      if (first) depth = next.deep ? 1 : 0;
      const now = `${next.kind}:${next.net.sizes.join()}`;
      if (now !== shapeKey) {
        shapeKey = now;
        born = performance.now();
        shown = next.net.layers.map((l) => l.w.slice());
        pictures = [];
        over = null;
      }
      layout();
      paintTiles();
      wake();
    },
    turn: (a, b) => turn(goal.yaw + a, goal.pitch + b),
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
      for (const [name, run] of listen) host.removeEventListener(name, run);
      canvas.remove();
    },
  };
}
