import type { Grid } from "@/lib/math/surface";

export type RGB = [number, number, number];
export type PaletteId = "studio" | "viridis" | "magma" | "cividis" | "graphite";
export type ColorBy = "height" | "slope" | "curvature";

const hex = (s: string): RGB[] => s.split(" ").map((c) => [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)) as RGB);

/** Nine stops each, low to high. The dark set of the first and last is its own, not a flip of the light one. */
const STOPS: Record<PaletteId, { light: RGB[]; dark: RGB[] }> = {
  studio: {
    light: hex("4f46e5 6d6cf0 9aa2f8 c9d3fb eef5fd a9dcfb 4fbdf6 1f8ff0 0068d6"),
    dark: hex("9d8cff 6f5cf0 4637b8 1f1c5c 0c1226 0a3270 0060c4 1f97f5 6fd0ff"),
  },
  viridis: { light: hex("440154 472d7b 3b528b 2c728e 21918c 28ae80 5ec962 addc30 fde725"), dark: hex("440154 472d7b 3b528b 2c728e 21918c 28ae80 5ec962 addc30 fde725") },
  magma: { light: hex("0b0924 231151 5f187f 982d80 d3436e f8765c feb078 fddc9e fcfdbf"), dark: hex("120d32 2c1160 641a80 982d80 d3436e f8765c feb078 fddc9e fcfdbf") },
  cividis: { light: hex("00224e 123570 3b496c 575d6d 707173 8a8678 a59c74 c3b369 fee838"), dark: hex("00224e 123570 3b496c 575d6d 707173 8a8678 a59c74 c3b369 fee838") },
  graphite: {
    light: hex("52525b 71717a 8d8d96 a5a5ad bcbcc3 d0d0d6 e0e0e4 ededf0 fafafa"),
    dark: hex("1c1c20 2b2b30 3d3d43 52525a 6a6a73 86868f a5a5ad c8c8ce f0f0f3"),
  },
};
/** Bends like a saddle, flat, bends like a bowl or dome */
const CURVATURE = {
  light: hex("e11d48 ec5a78 f394a6 f5c9d0 ececef c3daf3 84b7ec 3f92e6 0071e3"),
  dark: hex("ff5c80 d83a60 93284a 4f2233 2a2a2f 1c3a5c 14589c 1d7fdc 4fb0ff"),
};

export const PALETTES: { id: PaletteId; name: string }[] = [
  { id: "studio", name: "MathOML" },
  { id: "viridis", name: "Viridis" },
  { id: "magma", name: "Magma" },
  { id: "cividis", name: "Cividis" },
  { id: "graphite", name: "Graphite" },
];

export function stopsFor(palette: PaletteId, by: ColorBy, dark: boolean): RGB[] {
  return (by === "curvature" ? CURVATURE : STOPS[palette])[dark ? "dark" : "light"];
}

export function colorAt(stops: RGB[], t: number): RGB {
  const k = Math.min(Math.max(t, 0), 1) * (stops.length - 1);
  const i = Math.min(Math.floor(k), stops.length - 2);
  const a = stops[i];
  const b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * (k - i), a[1] + (b[1] - a[1]) * (k - i), a[2] + (b[2] - a[2]) * (k - i)];
}

export const cssGradient = (stops: RGB[], at: (t: number) => number = (t) => t) =>
  `linear-gradient(90deg, ${Array.from({ length: 17 }, (_, i) => `rgb(${colorAt(stops, at(i / 16)).map(Math.round).join(",")})`).join(",")})`;

export interface Tint {
  /** 0..1 along the colour scale, one per grid point */
  t: Float32Array;
  /** the same for any height; only meaningful when colouring by height */
  ofHeight: (z: number) => number;
  /** from a share of the way between the two ends to the colour scale, for the key */
  along: (share: number) => number;
  /** what the two ends of the scale stand for */
  ends: [number, number];
}

/** Where each grid point sits on the colour scale. */
export function tint(g: Grid, by: ColorBy, palette: PaletteId): Tint {
  const { low, high, n, z } = g;
  const range = high - low;
  // The site's own colours meet at zero, as in the home page's surface, when the surface really has two sides
  const centred = palette === "studio" && low < 0 && high > 0 && Math.min(-low, high) > range * 0.08;
  const reach = Math.max(-low, high);
  const below = Math.max(-low, reach * 0.4);
  const above = Math.max(high, reach * 0.4);
  const ofHeight = (v: number) => (centred ? (v < 0 ? 0.5 + (0.5 * v) / below : 0.5 + (0.5 * v) / above) : (v - low) / range);
  const t = new Float32Array(z.length);
  if (by === "height") {
    for (let k = 0; k < z.length; k++) t[k] = ofHeight(z[k]);
    return { t, ofHeight, along: (s) => ofHeight(low + range * s), ends: [low, high] };
  }
  const W = n + 1;
  const dx = (g.domain.x[1] - g.domain.x[0]) / n;
  const dy = (g.domain.y[1] - g.domain.y[0]) / n;
  const some: number[] = [];
  for (let j = 0, k = 0; j < W; j++) {
    for (let i = 0; i < W; i++, k++) {
      // One step in from the edge, so the outermost points reuse their neighbours' value
      const c = Math.min(Math.max(j, 1), n - 1) * W + Math.min(Math.max(i, 1), n - 1);
      const fx = (z[c + 1] - z[c - 1]) / (2 * dx);
      const fy = (z[c + W] - z[c - W]) / (2 * dy);
      if (by === "slope") t[k] = Math.hypot(fx, fy);
      else {
        const fxx = (z[c + 1] - 2 * z[c] + z[c - 1]) / (dx * dx);
        const fyy = (z[c + W] - 2 * z[c] + z[c - W]) / (dy * dy);
        const fxy = (z[c + W + 1] - z[c + W - 1] - z[c - W + 1] + z[c - W - 1]) / (4 * dx * dy);
        t[k] = (fxx * fyy - fxy * fxy) / (1 + fx * fx + fy * fy) ** 2;
      }
      if (k % 5 === 0 && t[k] === t[k]) some.push(Math.abs(t[k]));
    }
  }
  some.sort((a, b) => a - b);
  // Flat all over: anything smaller than rounding noise counts as zero
  const top = Math.max(some[Math.floor(some.length * 0.97)] ?? 0, 1e-7);
  // Level ground takes the neutral middle of the site's own colours
  const along = by === "slope" && palette === "studio" ? (s: number) => 0.5 + 0.5 * s : (s: number) => s;
  for (let k = 0; k < t.length; k++) t[k] = by === "slope" ? along(t[k] / top) : 0.5 + (0.5 * t[k]) / top;
  return { t, ofHeight, along, ends: by === "slope" ? [0, top] : [-top, top] };
}
