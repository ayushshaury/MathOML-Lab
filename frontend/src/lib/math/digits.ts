/**
 * Handwritten digits without a download: each one is a few pen strokes, bent and shaken at random.
 * A visitor's own drawing goes through the same inkOf(), so the network sees both in the same way.
 */

/** Pixels along one side of the picture the network sees */
export const PIXELS = 12;

export type Stroke = [number, number][];

/** A smooth stroke bends through its points; a straight one joins them with lines. x runs right, y runs down. */
interface Pen { smooth: boolean; at: Stroke }
const bend = (...at: Stroke): Pen => ({ smooth: true, at });
const line = (...at: Stroke): Pen => ({ smooth: false, at });

/** The ways people write each digit */
const SHAPES: Pen[][][] = [
  [[bend([0.5, 0], [0.12, 0.2], [0.04, 0.55], [0.22, 0.93], [0.5, 1], [0.8, 0.9], [0.95, 0.5], [0.82, 0.12], [0.5, 0])], [bend([0.5, 0], [0.2, 0.25], [0.18, 0.7], [0.5, 1], [0.8, 0.72], [0.8, 0.26], [0.5, 0])]],
  [[line([0.5, 0], [0.5, 1])], [line([0.22, 0.24], [0.52, 0], [0.52, 1])], [line([0.22, 0.24], [0.52, 0], [0.52, 1]), line([0.2, 1], [0.84, 1])], [line([0.62, 0], [0.4, 1])]],
  [
    [bend([0.08, 0.25], [0.3, 0.02], [0.7, 0.04], [0.84, 0.3], [0.6, 0.6], [0.08, 1]), line([0.08, 1], [0.94, 1])],
    [bend([0.1, 0.22], [0.45, 0], [0.82, 0.2], [0.7, 0.55], [0.3, 0.86], [0.1, 0.96], [0.25, 0.82], [0.55, 0.96], [0.95, 0.96])],
  ],
  [[bend([0.1, 0.12], [0.5, 0], [0.84, 0.2], [0.68, 0.43], [0.4, 0.49]), bend([0.4, 0.49], [0.8, 0.56], [0.9, 0.8], [0.52, 1], [0.08, 0.88])], [line([0.1, 0.02], [0.85, 0.02], [0.42, 0.42]), bend([0.42, 0.42], [0.86, 0.55], [0.86, 0.85], [0.5, 1], [0.08, 0.9])]],
  [
    [line([0.6, 0], [0.06, 0.66], [0.96, 0.66]), line([0.7, 0.3], [0.7, 1])],
    [line([0.16, 0], [0.12, 0.52], [0.88, 0.52]), line([0.8, 0], [0.76, 1])],
    [line([0.72, 1], [0.72, 0], [0.06, 0.66], [0.98, 0.66])],
  ],
  [[line([0.86, 0.02], [0.24, 0.02], [0.18, 0.44]), bend([0.18, 0.44], [0.55, 0.36], [0.9, 0.62], [0.72, 0.94], [0.36, 1], [0.08, 0.88])], [line([0.2, 0.02], [0.16, 0.46]), bend([0.16, 0.46], [0.6, 0.38], [0.88, 0.68], [0.6, 0.98], [0.08, 0.92]), line([0.2, 0.02], [0.9, 0.02])]],
  [[bend([0.74, 0], [0.34, 0.24], [0.1, 0.64], [0.28, 0.96], [0.64, 0.98], [0.86, 0.74], [0.6, 0.5], [0.16, 0.66])], [bend([0.5, 0], [0.2, 0.4], [0.14, 0.78], [0.44, 1], [0.8, 0.86], [0.74, 0.58], [0.4, 0.54], [0.16, 0.74])]],
  [[line([0.06, 0.03], [0.9, 0.03], [0.4, 1])], [line([0.06, 0.03], [0.9, 0.03], [0.42, 1]), line([0.3, 0.52], [0.84, 0.52])], [bend([0.08, 0.06], [0.5, 0.03], [0.9, 0.04]), bend([0.9, 0.04], [0.6, 0.45], [0.46, 1])]],
  [[bend([0.78, 0.14], [0.45, 0], [0.16, 0.18], [0.36, 0.43], [0.72, 0.58], [0.86, 0.82], [0.5, 1], [0.13, 0.82], [0.3, 0.56], [0.68, 0.4], [0.84, 0.18], [0.72, 0.08])], [bend([0.5, 0], [0.2, 0.2], [0.5, 0.47], [0.8, 0.2], [0.5, 0]), bend([0.5, 0.47], [0.12, 0.74], [0.5, 1], [0.88, 0.74], [0.5, 0.47])]],
  [[bend([0.82, 0.24], [0.5, 0], [0.16, 0.24], [0.4, 0.52], [0.8, 0.28]), bend([0.82, 0.24], [0.8, 0.6], [0.66, 1])], [bend([0.82, 0.2], [0.46, 0.02], [0.14, 0.28], [0.42, 0.5], [0.82, 0.24]), line([0.82, 0.2], [0.8, 1])], [bend([0.82, 0.2], [0.46, 0.02], [0.16, 0.26], [0.44, 0.5], [0.82, 0.26]), bend([0.82, 0.26], [0.8, 0.8], [0.5, 1], [0.16, 0.9])]],
];

/** Fills in a curve through the points (Catmull–Rom) */
function curve(p: Stroke): Stroke {
  const out: Stroke = [];
  const at = (i: number) => p[Math.min(Math.max(i, 0), p.length - 1)];
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 5; k++) {
      const t = k / 5;
      const mix = (n: 0 | 1) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t);
      out.push([mix(0), mix(1)]);
    }
  }
  out.push(p[p.length - 1]);
  return out;
}

/** Strokes of any size become a 12 × 12 picture: centred, scaled to fit, and drawn with a soft pen. */
export function inkOf(strokes: Stroke[], pen = 0.62): Float64Array {
  const ink = new Float64Array(PIXELS * PIXELS);
  const all = strokes.flat();
  if (!all.length) return ink;
  const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = (PIXELS - 3) / Math.max(x1 - x0, y1 - y0, 1e-6);
  const place = ([x, y]: [number, number]): [number, number] => [PIXELS / 2 + (x - (x0 + x1) / 2) * scale, PIXELS / 2 + (y - (y0 + y1) / 2) * scale];
  for (const stroke of strokes) {
    const at = stroke.map(place);
    for (let s = 0; s < Math.max(at.length - 1, 1); s++) {
      const [ax, ay] = at[s];
      const [bx, by] = at[Math.min(s + 1, at.length - 1)];
      const [dx, dy] = [bx - ax, by - ay];
      const long = dx * dx + dy * dy;
      const [left, right] = [Math.max(0, Math.floor(Math.min(ax, bx) - 2)), Math.min(PIXELS - 1, Math.ceil(Math.max(ax, bx) + 2))];
      const [top, bottom] = [Math.max(0, Math.floor(Math.min(ay, by) - 2)), Math.min(PIXELS - 1, Math.ceil(Math.max(ay, by) + 2))];
      for (let j = top; j <= bottom; j++) {
        for (let i = left; i <= right; i++) {
          const [px, py] = [i + 0.5 - ax, j + 0.5 - ay];
          const t = long ? Math.min(Math.max((px * dx + py * dy) / long, 0), 1) : 0;
          const far = Math.hypot(px - t * dx, py - t * dy);
          const v = Math.min(Math.max(pen + 0.5 - far, 0), 1);
          if (v > ink[j * PIXELS + i]) ink[j * PIXELS + i] = v;
        }
      }
    }
  }
  return ink;
}

export interface Digit { digit: number; ink: Float64Array }

/** How untidy the writing is runs from 0 to 1 */
export function digitSet(count: number, mess: number, rng: () => number): Digit[] {
  const swing = (by: number) => (rng() * 2 - 1) * by;
  return Array.from({ length: count }, (_, k) => {
    const digit = k % 10;
    const ways = SHAPES[digit];
    const pens = ways[Math.floor(rng() * ways.length)];
    const shake = 0.02 + 0.07 * mess;
    const turn = swing(0.1 + 0.25 * mess);
    const slant = swing(0.1 + 0.25 * mess);
    const wide = 0.62 + swing(0.12 + 0.12 * mess);
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    // Strokes that meet must still meet after the shaking, so equal points move together
    const moved = new Map<string, [number, number]>();
    const shaken = ([x, y]: [number, number]) => {
      const key = `${x},${y}`;
      let to = moved.get(key);
      if (!to) moved.set(key, (to = [x + swing(shake), y + swing(shake)]));
      return to;
    };
    const strokes = pens.map((p): Stroke => {
      const at = p.at.map(shaken);
      return (p.smooth ? curve(at) : at).map(([x, y]) => {
        const [u, v] = [(x - 0.5) * wide + (0.5 - y) * slant, y - 0.5];
        return [u * cos - v * sin, u * sin + v * cos];
      });
    });
    return { digit, ink: inkOf(strokes, 0.5 + 0.35 * rng()) };
  });
}
