import { PIXELS } from "@/lib/math/digits";
import { DATA, type DataId, type Task } from "@/lib/math/neural";
import type { RGB } from "@/components/surface/palettes";

export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/*
 * The site's blue and rose stand for the two sides everywhere: class A and class B, positive and negative weights, and
 * what a neuron says about a place. A positive weight pushes the answer towards blue. Checked for contrast and
 * colour-blind separation in both themes; classes also have their own shapes. Violet is the error running back.
 */
const INK = {
  light: { sides: [[0, 113, 227], [225, 29, 72], [217, 119, 6]] as RGB[], none: [243, 244, 248] as RGB, paper: [255, 255, 255] as RGB, back: [124, 58, 237] as RGB, strong: [24, 24, 27] as RGB, soft: "#63636b" },
  dark: { sides: [[41, 151, 255], [240, 56, 92], [217, 138, 31]] as RGB[], none: [27, 28, 34] as RGB, paper: [13, 13, 15] as RGB, back: [167, 139, 250] as RGB, strong: [245, 245, 247] as RGB, soft: "#a1a1aa" },
};
export type Paint = (typeof INK)["light"];
export const paintFor = (dark: boolean): Paint => INK[dark ? "dark" : "light"];
export const css = ([r, g, b]: RGB, a = 1) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;

/** Class 1 of two is A, the blue one, so that "more" and "blue" always agree */
const slot = (task: Task, c: number) => (task === "binary" ? 1 - c : c);
export const classColor = (p: Paint, task: Task, c: number): RGB => p.sides[slot(task, c)] ?? p.sides[0];
export const className = (data: DataId, c: number): string => (data === "digits" ? String(c) : ["Class A", "Class B", "Class C"][slot(DATA[data].task, c)]);

/** From rose through grey to blue, for v from -1 to 1. Gentle near zero, so that only strong answers are strong in colour */
export const sideColor = (p: Paint, v: number): RGB => mixRgb(p.none, v > 0 ? p.sides[0] : p.sides[1], Math.pow(Math.min(Math.abs(v), 1), 1.35) * 0.62);

/** One hue from faint to strong, for sizes: t from 0 to 1 */
export const heat = (p: Paint, dark: boolean, t: number): RGB => (t < 0.6 ? mixRgb(p.none, p.sides[0], t / 0.6) : mixRgb(p.sides[0], dark ? [196, 226, 255] : [6, 40, 102], (t - 0.6) / 0.4));

/** Circle, square, triangle: a class can be told without its colour */
export function shape(c: CanvasRenderingContext2D, x: number, y: number, kind: number, r: number) {
  c.beginPath();
  if (kind === 0) c.arc(x, y, r, 0, 7);
  else if (kind === 1) c.rect(x - r * 0.88, y - r * 0.88, r * 1.76, r * 1.76);
  else {
    c.moveTo(x, y - r * 1.15);
    c.lineTo(x + r * 1.1, y + r * 0.8);
    c.lineTo(x - r * 1.1, y + r * 0.8);
  }
  c.closePath();
}
export const shapeOf = (task: Task, c: number) => slot(task, c);

/** A canvas of n × rows pixels. Rows are given bottom first, unless they are a picture, which starts at the top. */
export function picture(n: number, rows: number, color: (k: number) => RGB, fromTop = false, into?: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = into ?? document.createElement("canvas");
  if (canvas.width !== n) canvas.width = n;
  if (canvas.height !== rows) canvas.height = rows;
  const c = canvas.getContext("2d")!;
  const image = c.createImageData(n, rows);
  for (let j = 0, k = 0; j < rows; j++) {
    for (let i = 0; i < n; i++, k++) {
      const at = ((fromTop ? j : rows - 1 - j) * n + i) * 4;
      const [r, g, b] = color(k);
      image.data[at] = r;
      image.data[at + 1] = g;
      image.data[at + 2] = b;
      image.data[at + 3] = 255;
    }
  }
  c.putImageData(image, 0, 0);
  return canvas;
}

/** A digit as the network sees it */
export const inkPicture = (p: Paint, ink: ArrayLike<number>, into?: HTMLCanvasElement) => picture(PIXELS, PIXELS, (k) => mixRgb(p.none, p.strong, ink[k]), true, into);

export function sharpen(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D | null {
  const c = canvas.getContext("2d");
  if (!c || !w || !h) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const [W, H] = [Math.round(w * dpr), Math.round(h * dpr)];
  if (canvas.width !== W || canvas.height !== H) [canvas.width, canvas.height] = [W, H];
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  return c;
}
