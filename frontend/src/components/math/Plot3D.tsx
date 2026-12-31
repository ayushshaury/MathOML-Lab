"use client";

import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import {
  ZoomIn, ZoomOut, RotateCcw, Pause, Play, Camera, Maximize2, Minimize2,
  Layers, Palette, Compass, Sliders, Grid3x3, Gauge
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { compileFn } from "@/lib/math/core";
import { cn } from "@/lib/utils";
import { useInk } from "@/lib/theme";
import { PlotMiniBar } from "./PlotMiniBar";
import { toast } from "sonner";

interface Plot3DProps {
  expr?: string;
  className?: string;
  height?: number;
  /** For use inside another page: fills its parent, keeps only a few controls and leaves scrolling to the page. */
  quiet?: boolean;
}

interface Cam {
  yaw: number;   // rotation around z
  pitch: number; // tilt
  zoom: number;
}

type PaletteName = "ocean" | "viridis" | "coolwarm" | "emerald" | "sunset" | "plasma" | "ice";
type RenderMode = "solid" | "wireframe" | "contours" | "points";

const PALETTES: Record<PaletteName, { name: string; stops: [number, number, number][] }> = {
  ocean: {
    name: "Apple Ocean",
    stops: [
      [30, 58, 138],  // Deep sapphire
      [0, 113, 227],  // Apple blue
      [56, 189, 248], // Sky blue
      [224, 242, 254],// Crisp ice
    ],
  },
  viridis: {
    name: "Viridis",
    stops: [
      [68, 1, 84],
      [49, 104, 142],
      [53, 183, 121],
      [253, 231, 37],
    ],
  },
  coolwarm: {
    name: "Cool-Warm",
    stops: [
      [37, 99, 235],
      [241, 245, 249],
      [239, 68, 68],
      [153, 27, 27],
    ],
  },
  emerald: {
    name: "Emerald",
    stops: [
      [6, 78, 59],
      [5, 150, 105],
      [52, 211, 153],
      [167, 243, 208],
    ],
  },
  sunset: {
    name: "Warm Amber",
    stops: [
      [88, 28, 135],
      [190, 18, 60],
      [245, 158, 11],
      [254, 243, 199],
    ],
  },
  plasma: {
    name: "Spectral",
    stops: [
      [13, 8, 135],
      [156, 23, 158],
      [237, 121, 83],
      [253, 231, 37],
    ],
  },
  ice: {
    name: "Slate Ice",
    stops: [
      [30, 41, 59],
      [14, 165, 233],
      [125, 211, 252],
      [248, 250, 252],
    ],
  },
};

function samplePalette(t: number, paletteKey: PaletteName, lightShade = 1): string {
  const stops = PALETTES[paletteKey].stops;
  const clampedT = Math.min(Math.max(t, 0), 1);
  const x = clampedT * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2);
  const f = x - i;

  const [r1, g1, b1] = stops[i];
  const [r2, g2, b2] = stops[i + 1];

  const r = Math.round(Math.min(255, (r1 + (r2 - r1) * f) * lightShade));
  const g = Math.round(Math.min(255, (g1 + (g2 - g1) * f) * lightShade));
  const b = Math.round(Math.min(255, (b1 + (b2 - b1) * f) * lightShade));

  return `rgba(${r},${g},${b},0.92)`;
}

type RGB = [number, number, number];
const mixed = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const eased = (from: number, to: number, x: number) => {
  const k = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return k * k * (3 - 2 * k);
};

/** The home hero's colours: neutral at zero, blue above it, violet below. `u` runs from -1 to 1. */
function heroColor(u: number, dark: boolean): RGB {
  const base: RGB = dark ? [18, 27, 46] : [240, 246, 254];
  const [near, far]: [RGB, RGB] = u >= 0
    ? (dark ? [[0, 84, 191], [69, 196, 255]] : [[56, 189, 247], [0, 113, 227]])
    : (dark ? [[61, 51, 179], [145, 128, 255]] : [[129, 140, 248], [79, 70, 229]]);
  const d = Math.abs(u);
  return mixed(mixed(base, near, eased(0, 0.45, d)), far, eased(0.38, 1, d));
}

/** Where zero sits between two heights, and how far the colours reach from it. A range without zero starts at its nearer end. */
function colorScale(low: number, high: number) {
  const zero = Math.min(Math.max(0, low), high);
  return { zero, reach: Math.max(high - zero, zero - low) || 1 };
}

/** The hero's colour for a height, given the lowest and highest one. */
export function heightColor(z: number, low: number, high: number, dark: boolean): RGB {
  const { zero, reach } = colorScale(low, high);
  return heroColor((z - zero) / reach, dark);
}

/** A quad's sides as pairs of corners: lower x, upper x, lower y, upper y. */
const GRID_SIDES: [number, number][] = [[0, 3], [1, 2], [0, 1], [3, 2]];

/** Height of a surface in quiet mode, as a share of its width. */
const RELIEF = 0.42;

export function Plot3D({ expr, className, height = 480, quiet = false }: Plot3DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const compact = quiet && !isFullscreen;
  const [size, setSize] = useState({ w: 640, h: height });
  const { dark, paper } = useInk();

  // Camera orientation
  const [cam, setCam] = useState<Cam>({ yaw: -0.75, pitch: 0.52, zoom: 1 });
  const [autoRotate, setAutoRotate] = useState(false);
  const [rotateSpeed, setRotateSpeed] = useState<number>(0.6);
  const [range, setRange] = useState<[number, number]>([-5, 5]);

  // Aesthetic settings
  const [palette, setPalette] = useState<PaletteName | "hero">(quiet ? "hero" : "ocean");
  const [renderMode, setRenderMode] = useState<RenderMode>("solid");
  const [meshRes, setMeshRes] = useState<number>(quiet ? 64 : 48);
  const [showZeroPlane, setShowZeroPlane] = useState<boolean>(false);

  // Check if expression contains parameter `a`
  const hasParamA = useMemo(() => {
    return expr ? /\ba\b/.test(expr) : false;
  }, [expr]);

  // Dynamic parameter `a` support
  const [paramA, setParamA] = useState<number>(1);
  const [forceParamSlider, setForceParamSlider] = useState<boolean>(false);
  const [paramPlaying, setParamPlaying] = useState<boolean>(false);
  const showParamSlider = hasParamA || forceParamSlider;

  // Interaction refs
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
  const autoRef = useRef(false);
  useEffect(() => {
    autoRef.current = autoRotate;
  }, [autoRotate]);

  // Compile expression with x, y, and optional a
  const compiled = useMemo(() => {
    if (!expr) return { f: null, error: null };
    try {
      const fn = compileFn(expr, ["x", "y", "a"]);
      return {
        f: (x: number, y: number) => fn(x, y, paramA),
        error: null,
      };
    } catch (e) {
      return { f: null, error: (e as Error).message };
    }
  }, [expr, paramA]);

  // Responsive resize
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const { width, height: h } = entries[0].contentRect;
      if (width > 0) {
        setSize({
          w: width,
          h: isFullscreen ? Math.max(h, window.innerHeight - 80) : quiet ? h : height,
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [height, isFullscreen, quiet]);

  // Auto-rotation loop
  useEffect(() => {
    if (!autoRotate) return;
    let raf = 0;
    let last = performance.now();
    const tick = (t: number) => {
      const dt = (t - last) / 1000;
      last = t;
      if (autoRef.current) {
        setCam((c) => ({ ...c, yaw: c.yaw + dt * rotateSpeed }));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [autoRotate, rotateSpeed]);

  // Parameter slider animation
  useEffect(() => {
    if (!paramPlaying) return;
    let raf = 0;
    let lastTime = performance.now();
    let dir = 1;

    const loop = (time: number) => {
      const dt = (time - lastTime) / 1000;
      lastTime = time;
      setParamA((prev) => {
        let next = prev + dir * dt * 1.5;
        if (next > 4) {
          next = 4;
          dir = -1;
        } else if (next < -4) {
          next = -4;
          dir = 1;
        }
        return next;
      });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [paramPlaying]);

  // Sample height grid
  const grid = useMemo(() => {
    const zs: number[][] = [];
    let zmin = Infinity, zmax = -Infinity;
    const f = compiled.f;
    const [lo, hi] = range;
    for (let i = 0; f && i <= meshRes; i++) {
      zs.push([]);
      for (let j = 0; j <= meshRes; j++) {
        const x = lo + ((hi - lo) * i) / meshRes;
        const y = lo + ((hi - lo) * j) / meshRes;
        let z: number;
        try {
          z = f(x, y);
        } catch {
          z = NaN;
        }
        if (!Number.isFinite(z)) z = NaN;
        zs[i].push(z);
        if (Number.isFinite(z)) {
          zmin = Math.min(zmin, z);
          zmax = Math.max(zmax, z);
        }
      }
    }
    return { zs, zmin, zmax };
  }, [compiled, range, meshRes]);

  // Quiet mode: blend from the surface on screen to the new one. Runs before the drawing effect below
  const morph = useRef<{
    from: number[][] | null; shown: number[][] | null; at: number;
    fromScale: { zero: number; reach: number } | null; shownScale: { zero: number; reach: number } | null;
  }>({ from: null, shown: null, at: 1, fromScale: null, shownScale: null });
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const m = morph.current;
    if (!quiet || !m.shown || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    m.from = m.shown;
    m.fromScale = m.shownScale;
    m.at = 0;
    let raf = 0;
    const begun = performance.now();
    const tick = (now: number) => {
      m.at = Math.min(1, Math.max(0, (now - begun) / 700));
      setFrame((n) => n + 1);
      if (m.at < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      m.at = 1;
    };
  }, [quiet, expr]);

  // Main 3D Render Loop with Lighting and Normals
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const f = compiled.f;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size.w * dpr;
    canvas.height = size.h * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const bgGrad = ctx.createRadialGradient(size.w / 2, size.h / 2, 10, size.w / 2, size.h / 2, size.w * 0.7);
    bgGrad.addColorStop(0, paper);
    bgGrad.addColorStop(1, dark ? "#09090b" : "#fafafa");
    ctx.fillStyle = bgGrad;
    if (!compact) ctx.fillRect(0, 0, size.w, size.h);

    if (!f) {
      ctx.fillStyle = dark ? "rgba(255,255,255,0.4)" : "rgba(0,0,0,0.4)";
      ctx.font = "14px ui-sans-serif, system-ui";
      ctx.textAlign = "center";
      ctx.fillText(compiled.error ?? "Enter a valid 3D surface: z = f(x, y)", size.w / 2, size.h / 2);
      return;
    }

    const N = meshRes; // Mesh resolution
    const [lo, hi] = range;
    let zs = grid.zs;
    const zmin = grid.zmin;
    let zmax = grid.zmax;

    if (!Number.isFinite(zmin) || !Number.isFinite(zmax)) {
      ctx.fillStyle = dark ? "rgba(255,255,255,0.4)" : "rgba(0,0,0,0.4)";
      ctx.font = "14px ui-sans-serif, system-ui";
      ctx.textAlign = "center";
      ctx.fillText("No finite values generated over this domain", size.w / 2, size.h / 2);
      return;
    }

    if (zmax - zmin < 1e-9) {
      zmax = zmin + 1;
    }
    let zLo = zmin, zSpan = zmax - zmin;

    // Scale normalization
    const span = hi - lo;
    let worldScale = (Math.min(size.w, size.h) / (span * 1.55)) * cam.zoom;
    let zRatio = Math.min(1, (span * 1.1) / Math.max(zSpan, 1e-9));
    let zMid = zLo + zSpan / 2;

    let scale = { zero: 0, reach: 1 };
    if (quiet) {
      // Every surface gets the same relief and fills the stage, and a new one grows out of the one before it
      const m = morph.current;
      const from = m.from?.length === zs.length ? m.from : null;
      const k = 1 - Math.pow(1 - m.at, 3);
      zs = zs.map((row, i) => row.map((z, j) => {
        const level = (z - zMid) / zSpan;
        const old = from ? from[i][j] : NaN;
        return Number.isFinite(old) ? old + (level - old) * k : level;
      }));
      m.shown = zs;
      const goal = colorScale(zLo, zLo + zSpan);
      scale = { zero: (goal.zero - zMid) / zSpan, reach: goal.reach / zSpan };
      if (from && m.fromScale) {
        scale.zero = m.fromScale.zero + (scale.zero - m.fromScale.zero) * k;
        scale.reach = m.fromScale.reach + (scale.reach - m.fromScale.reach) * k;
      }
      m.shownScale = scale;
      zLo = -0.5;
      zSpan = 1;
      zMid = 0;
      zRatio = span * RELIEF;
      const tall = 1.42 * Math.abs(Math.sin(cam.pitch)) + RELIEF * Math.abs(Math.cos(cam.pitch));
      worldScale = Math.min((size.w * 0.92) / (span * 1.42), (size.h * 0.9) / (span * tall)) * cam.zoom;
    }

    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);

    // 3D projection matrix with depth
    const project = (x: number, y: number, z: number): [number, number, number] => {
      const rx = x * cy - y * sy;
      const ry = x * sy + y * cy;
      const sxp = rx;
      const syp = ry * sp + z * cp;
      const depth = ry * cp - z * sp;
      return [size.w / 2 + sxp * worldScale, size.h / 2 - syp * worldScale, depth];
    };

    // Normalized Directional Light Vector
    const lightDir = [0.45, 0.55, 0.7];
    const lightLen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]) || 1;
    const lx = lightDir[0] / lightLen;
    const ly = lightDir[1] / lightLen;
    const lz = lightDir[2] / lightLen;

    // Draw Coordinate Axes
    const axisLen = span * 0.58;
    const axes = [
      { pts: [[-axisLen, 0, 0], [axisLen, 0, 0]] as [[number, number, number], [number, number, number]], label: "x", color: dark ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.3)" },
      { pts: [[0, -axisLen, 0], [0, axisLen, 0]] as [[number, number, number], [number, number, number]], label: "y", color: dark ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.3)" },
      { pts: [[0, 0, -axisLen * 0.5], [0, 0, axisLen * 0.5]] as [[number, number, number], [number, number, number]], label: "z", color: dark ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.3)" },
    ];
    axes.forEach((ax) => {
      const p1 = project(...ax.pts[0]);
      const p2 = project(...ax.pts[1]);
      ctx.strokeStyle = ax.color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
      ctx.fillStyle = ax.color;
      ctx.font = "11px ui-monospace, monospace";
      ctx.fillText(ax.label, p2[0] + 6, p2[1]);
    });

    // Optional z=0 reference water plane
    if (showZeroPlane) {
      const z0Norm = (0 - zMid) * zRatio;
      ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.06)";
      ctx.lineWidth = 1;
      const planeDivs = 8;
      for (let s = 0; s <= planeDivs; s++) {
        const u = lo + (span * s) / planeDivs;
        const pA = project(u, lo, z0Norm);
        const pB = project(u, hi, z0Norm);
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]);
        ctx.lineTo(pB[0], pB[1]);
        ctx.stroke();

        const pC = project(lo, u, z0Norm);
        const pD = project(hi, u, z0Norm);
        ctx.beginPath();
        ctx.moveTo(pC[0], pC[1]);
        ctx.lineTo(pD[0], pD[1]);
        ctx.stroke();
      }
    }

    // Mesh Quads with Painter's Algorithm & Real Directional Shading
    interface Quad {
      depth: number;
      pts: [number, number][];
      color: string;
      wireColor: string;
      isContour: boolean;
      /** sides that carry a line of the hero's grid. Both neighbours draw it, so the later one cannot cover it */
      grid?: [number, number][];
      gridColor?: string;
    }
    const toViewer = [-sy * cp, -cy * cp, sp];
    const half = [toViewer[0] - 0.46, toViewer[1] - 0.32, toViewer[2] + 0.83];
    const halfLen = Math.hypot(half[0], half[1], half[2]) || 1;
    const quads: Quad[] = [];

    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const z00 = zs[i][j], z10 = zs[i + 1][j], z01 = zs[i][j + 1], z11 = zs[i + 1][j + 1];
        if (!Number.isFinite(z00) || !Number.isFinite(z10) || !Number.isFinite(z01) || !Number.isFinite(z11)) continue;

        const x0 = lo + ((hi - lo) * i) / N, x1 = lo + ((hi - lo) * (i + 1)) / N;
        const y0 = lo + ((hi - lo) * j) / N, y1 = lo + ((hi - lo) * (j + 1)) / N;

        const pZ00 = (z00 - zMid) * zRatio;
        const pZ10 = (z10 - zMid) * zRatio;
        const pZ01 = (z01 - zMid) * zRatio;
        const pZ11 = (z11 - zMid) * zRatio;

        const P00 = project(x0, y0, pZ00);
        const P10 = project(x1, y0, pZ10);
        const P01 = project(x0, y1, pZ01);
        const P11 = project(x1, y1, pZ11);

        const depth = (P00[2] + P10[2] + P01[2] + P11[2]) / 4;
        const avgZ = (z00 + z10 + z01 + z11) / 4;
        const t = (avgZ - zLo) / zSpan;

        // Approximate surface normal vector
        const v1x = x1 - x0, v1y = 0, v1z = pZ10 - pZ00;
        const v2x = 0, v2y = y1 - y0, v2z = pZ01 - pZ00;

        // Cross product
        const nx = v1y * v2z - v1z * v2y;
        const ny = v1z * v2x - v1x * v2z;
        const nz = v1x * v2y - v1y * v2x;
        const nLen = Math.hypot(nx, ny, nz) || 1;

        // Dot product with directional light
        const dot = Math.max(0, (nx * lx + ny * ly + nz * lz) / nLen);
        const lightShade = dark || quiet ? 0.62 + dot * 0.5 : 0.42 + dot * 0.58; // Ambient + Diffuse, lifted so the deep end stays visible on black

        // Isoline detection for contour mode
        const isContour = Math.floor(t * 12) !== Math.floor(((z00 - zLo) / zSpan) * 12);

        const pts: [number, number][] = [[P00[0], P00[1]], [P10[0], P10[1]], [P11[0], P11[1]], [P01[0], P01[1]]];

        if (palette === "hero") {
          const u = (avgZ - scale.zero) / scale.reach;
          const lit = eased(0.1, 0.9, (-0.46 * nx - 0.32 * ny + 0.83 * nz) / nLen);
          const shade: RGB = dark ? [0.42, 0.5, 0.72] : [0.66, 0.77, 0.96];
          const gloss = 0.4 * Math.pow(Math.max((nx * half[0] + ny * half[1] + nz * half[2]) / (nLen * halfLen), 0), 36) * eased(0.04, 0.4, Math.abs(u));
          const body = heroColor(u, dark);
          const shine: RGB = dark ? [Math.min(255, body[0] * 1.6 + 30), Math.min(255, body[1] * 1.6 + 30), 255] : [255, 255, 255];
          const c = mixed(body.map((v, n) => v * (shade[n] + (1 - shade[n]) * lit)) as RGB, shine, gloss);
          const line = mixed(dark ? [70, 130, 230] : [0, 113, 227], [255, 255, 255], eased(0.15, 0.6, Math.abs(u)));
          const color = `rgb(${c.map(Math.round)})`;
          quads.push({ depth, pts, color, wireColor: color, isContour, grid: GRID_SIDES.filter((_, n) => [i, i + 1, j, j + 1][n] % 4 === 0), gridColor: `rgba(${line.map(Math.round)}, 0.24)` });
          continue;
        }

        quads.push({
          depth,
          pts,
          color: samplePalette(t, palette, lightShade),
          wireColor: samplePalette(t, palette, 1.2),
          isContour,
        });
      }
    }

    // Sort back-to-front: depth grows away from the viewer
    quads.sort((a, b) => b.depth - a.depth);

    // Render quads according to selected mode
    quads.forEach((q) => {
      ctx.beginPath();
      ctx.moveTo(q.pts[0][0], q.pts[0][1]);
      for (let k = 1; k < 4; k++) ctx.lineTo(q.pts[k][0], q.pts[k][1]);
      ctx.closePath();

      if (renderMode === "solid") {
        ctx.fillStyle = q.color;
        ctx.fill();
        if (q.grid) {
          ctx.strokeStyle = q.color; // closes the hairline between neighbours
          ctx.lineWidth = 0.8;
          ctx.stroke();
          ctx.strokeStyle = q.gridColor!;
          ctx.lineWidth = 1;
          ctx.beginPath();
          q.grid.forEach(([from, to]) => {
            ctx.moveTo(q.pts[from][0], q.pts[from][1]);
            ctx.lineTo(q.pts[to][0], q.pts[to][1]);
          });
          ctx.stroke();
          return;
        }
        // Subtle clean mesh outline
        ctx.strokeStyle = dark ? "rgba(0, 0, 0, 0.15)" : "rgba(255, 255, 255, 0.18)";
        ctx.lineWidth = 0.5;
        ctx.stroke();
      } else if (renderMode === "wireframe") {
        ctx.strokeStyle = q.wireColor;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      } else if (renderMode === "contours") {
        ctx.fillStyle = q.color;
        ctx.fill();
        if (q.isContour) {
          ctx.strokeStyle = "rgba(15, 23, 42, 0.45)";
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      } else if (renderMode === "points") {
        // Point cloud matrix
        ctx.fillStyle = q.wireColor;
        for (let k = 0; k < 4; k++) {
          ctx.beginPath();
          ctx.arc(q.pts[k][0], q.pts[k][1], 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });

    if (compact) return;

    // Clean HUD Info Badge
    ctx.fillStyle = dark ? "rgba(255,255,255,0.7)" : "rgba(0,0,0,0.7)";
    ctx.font = "11px ui-monospace, SFMono-Regular, monospace";
    ctx.textAlign = "left";
    ctx.fillText(`z ∈ [${zmin.toFixed(2)}, ${zmax.toFixed(2)}]  (Δz = ${(zmax - zmin).toFixed(2)})`, 14, size.h - 14);
    ctx.fillText(`Domain: [${lo}, ${hi}]²  •  Mesh: ${N}×${N} (${N * N} nodes)`, 14, size.h - 28);
  }, [size, cam, compiled, grid, frame, range, palette, renderMode, meshRes, showZeroPlane, dark, paper, quiet, compact]);

  /* Pointer interactions for free 3D rotation */
  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch };
    setAutoRotate(false);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    const nextYaw = drag.yaw + dx * 0.008;
    const nextPitch = Math.min(Math.max(drag.pitch + dy * 0.006, -0.2), 1.5);
    setCam((c) => ({
      ...c,
      yaw: nextYaw,
      pitch: nextPitch,
    }));
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const onWheel = (e: React.WheelEvent) => {
    if (compact) return;
    e.preventDefault();
    const k = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setCam((c) => ({ ...c, zoom: Math.min(Math.max(c.zoom * k, 0.2), 8) }));
  };

  // Preset Views
  const setPresetView = (viewType: "iso" | "top" | "front" | "side") => {
    setAutoRotate(false);
    switch (viewType) {
      case "iso":
        setCam({ yaw: -0.75, pitch: 0.52, zoom: 1 });
        break;
      case "top":
        setCam({ yaw: 0, pitch: 1.56, zoom: 1 });
        break;
      case "front":
        setCam({ yaw: 0, pitch: 0.05, zoom: 1 });
        break;
      case "side":
        setCam({ yaw: Math.PI / 2, pitch: 0.05, zoom: 1 });
        break;
    }
  };

  // Export 3D Snapshot
  const downloadSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const link = document.createElement("a");
      link.download = `mathlab-3d-surface-${Date.now()}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
      toast.success("3D surface snapshot saved!");
    } catch {
      toast.error("Could not export snapshot");
    }
  };

  return (
    <div
      ref={wrapRef}
      className={cn(
        "@container relative w-full rounded-2xl overflow-hidden border bg-card/60 backdrop-blur select-none transition-all shadow-md",
        compact && "h-full rounded-none border-0 bg-transparent shadow-none backdrop-blur-none",
        isFullscreen && "fixed inset-0 z-50 rounded-none bg-background",
        className
      )}
    >
      <canvas
        ref={canvasRef}
        style={{ width: "100%", height: size.h, display: "block", cursor: "grab", ...(compact && { position: "absolute", inset: 0, touchAction: "pan-y" }) }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        onWheel={onWheel}
        role="img"
        aria-label="Interactive 3D surface plot"
      />

      {compact ? (
        <>
          <PlotMiniBar
            onZoomIn={() => setCam((c) => ({ ...c, zoom: Math.min(c.zoom * 1.25, 8) }))}
            onZoomOut={() => setCam((c) => ({ ...c, zoom: Math.max(c.zoom / 1.25, 0.2) }))}
            onReset={() => setPresetView("iso")}
            onFullscreen={() => setIsFullscreen(true)}
          />
          {/* What the colours mean */}
          {Number.isFinite(grid.zmin) && (
            <div className="pointer-events-none absolute bottom-4 left-4 flex items-center gap-2 text-xs tabular-nums text-zinc-600">
              <span>{Number(grid.zmin.toPrecision(3))}</span>
              <span
                className="h-1.5 w-24 rounded-full ring-1 ring-black/10 dark:ring-white/15 sm:w-32"
                style={{ background: `linear-gradient(90deg, ${(palette === "hero"
                    ? Array.from({ length: 13 }, (_, n) => heightColor(grid.zmin + ((grid.zmax - grid.zmin) * n) / 12, grid.zmin, grid.zmax, dark))
                    : PALETTES[palette].stops
                  ).map((c) => `rgb(${c.map(Math.round)})`).join(", ")})` }}
              />
              <span>{Number(grid.zmax.toPrecision(3))}</span>
            </div>
          )}
        </>
      ) : (
      <>
      {/* Both bars share one row and wrap when the plot is narrow, so neither covers the other */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-row-reverse flex-wrap items-start gap-2 *:pointer-events-auto">
        {/* Floating Modern Toolbar (Top Right) */}
        <div className="flex flex-wrap items-center justify-end gap-1 rounded-xl border border-zinc-200/80 bg-white/90 backdrop-blur-md p-1 shadow-xs">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 hover:bg-muted"
            title="Zoom in"
            onClick={() => setCam((c) => ({ ...c, zoom: Math.min(c.zoom * 1.25, 8) }))}
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 hover:bg-muted"
            title="Zoom out"
            onClick={() => setCam((c) => ({ ...c, zoom: Math.max(c.zoom / 1.25, 0.2) }))}
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button
            variant={autoRotate ? "secondary" : "ghost"}
            size="icon"
            className={cn("h-8 w-8", autoRotate && "text-brand bg-zinc-100")}
            title={autoRotate ? "Pause rotation" : "Auto rotate surface"}
            onClick={() => setAutoRotate(!autoRotate)}
          >
            {autoRotate ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 hover:bg-muted"
            title="Reset to Isometric view"
            onClick={() => setPresetView("iso")}
          >
            <RotateCcw className="h-4 w-4" />
          </Button>

          <div className="h-4 w-[1px] bg-border my-auto" />

          {/* View Angles Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" title="Camera Perspectives">
                <Compass className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setPresetView("iso")}>Isometric View</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setPresetView("top")}>Top (XY) View</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setPresetView("front")}>Front (XZ) View</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setPresetView("side")}>Side (YZ) View</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Colormap Palette Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" title="Colormap Palette">
                <Palette className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {Object.entries(PALETTES).map(([key, item]) => (
                <DropdownMenuItem key={key} onClick={() => setPalette(key as PaletteName)}>
                  <span className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ background: `rgb(${item.stops[1].join(",")})` }}
                    />
                    {item.name}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Render Mode Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" title="Rendering Mode">
                <Layers className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setRenderMode("solid")}>Solid Surface</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setRenderMode("wireframe")}>Wireframe Mesh</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setRenderMode("contours")}>Contour Lines</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setRenderMode("points")}>Point Cloud</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Mesh Density / Resolution Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" title="Mesh Quality & Density">
                <Gauge className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setMeshRes(32)}>Fast / Draft (32×32)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setMeshRes(48)}>Balanced (48×48)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setMeshRes(64)}>Ultra HD (64×64)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Reference Waterplane Toggle */}
          <Button
            variant={showZeroPlane ? "secondary" : "ghost"}
            size="icon"
            className={cn("h-8 w-8", showZeroPlane && "text-brand font-bold bg-[#0071e3]/10")}
            title={showZeroPlane ? "Hide z=0 reference plane" : "Show z=0 reference grid"}
            onClick={() => setShowZeroPlane(!showZeroPlane)}
          >
            <Grid3x3 className="h-4 w-4" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 hover:bg-muted"
            title="Save image (PNG)"
            onClick={downloadSnapshot}
          >
            <Camera className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 hover:bg-muted"
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
            onClick={() => setIsFullscreen(!isFullscreen)}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>
        </div>

        {/* Domain Controls (Top Left) */}
        <div className="mr-auto flex items-center gap-1.5 rounded-xl border border-zinc-200/80 bg-white/90 backdrop-blur-md px-2 py-1 shadow-xs">
          <span className="text-[11px] font-medium text-zinc-500 mr-1">Domain:</span>
          {([-3, -5, -10, -20] as const).map((bound) => (
            <button
              key={bound}
              type="button"
              onClick={() => setRange([bound, Math.abs(bound)])}
              className={cn(
                "rounded-md px-2 py-0.5 text-xs font-mono transition-all",
                range[0] === bound
                  ? "bg-zinc-900 text-primary-foreground shadow-2xs font-medium"
                  : "hover:bg-zinc-100 text-zinc-600"
              )}
            >
              ±{Math.abs(bound)}
            </button>
          ))}
        </div>
      </div>
      </>
      )}

      {/* Dynamic Parameter `a` Slider Bar */}
      {showParamSlider && (
        <div className="absolute bottom-12 left-3 flex items-center gap-3 rounded-xl border border-zinc-200/80 bg-white/90 backdrop-blur-md px-3 py-1.5 shadow-xs">
          <span className="font-mono text-xs font-semibold text-zinc-800">
            a = {paramA.toFixed(2)}
          </span>
          <Slider
            value={[paramA]}
            min={-4}
            max={4}
            step={0.05}
            onValueChange={([val]) => setParamA(val)}
            className="w-28 sm:w-36"
          />
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            title={paramPlaying ? "Pause animation" : "Animate parameter"}
            onClick={() => setParamPlaying(!paramPlaying)}
          >
            {paramPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </Button>
        </div>
      )}

      {/* Footer Navigation Tip */}
      {compact ? (
        <div className="pointer-events-none absolute bottom-4 right-4 text-xs text-zinc-500">Drag to rotate</div>
      ) : (
        <div className="hidden @xl:block absolute bottom-3 right-3 text-[11px] text-zinc-500 bg-white/85 backdrop-blur rounded-lg px-2.5 py-1 border border-zinc-200/80 shadow-2xs pointer-events-none">
          Drag to rotate · Scroll to zoom
        </div>
      )}
    </div>
  );
}
