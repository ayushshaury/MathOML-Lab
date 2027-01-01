/**
 * The 3D view of the Surface Plotter. Three canvases on top of each other:
 *   back   - the box behind the surface, with its grid (2D)
 *   middle - the surface, its map on the floor, and any planes (WebGL2)
 *   front  - axis numbers, paths, markers and the probe (2D)
 * It draws only while something moves.
 */
import { contourLines, niceStep, ticks, type Domain, type FeatureKind, type Fn, type Grid } from "@/lib/math/surface";
import type { RGB, Tint } from "./palettes";

export type Style = "solid" | "glass" | "wire" | "points";
export type ViewName = "home" | "top" | "front" | "side";

export interface Look {
  style: Style;
  /** grid lines painted on the surface */
  mesh: boolean;
  contours: boolean;
  /** how many heights the contour lines aim for */
  bands: number;
  floor: boolean;
  axes: boolean;
  /** 1 = the standard relief */
  relief: number;
  spin: boolean;
}

export interface Path {
  points: [number, number, number][];
  color: string;
  /** seconds to run it; it starts when it is first shown */
  seconds: number;
  id: string;
}

export interface Marks {
  points: { x: number; y: number; z: number; kind: FeatureKind }[];
  paths: Path[];
  probe: { x: number; y: number; z: number; fx: number; fy: number } | null;
  tangent: boolean;
  slices: boolean;
  /** height of the level plane */
  level: number | null;
}

export interface SurfaceView {
  setSurface: (grid: Grid, tint: Tint, f: Fn, glide: boolean) => void;
  setStops: (stops: RGB[], dark: boolean) => void;
  setLook: (look: Look) => void;
  setMarks: (marks: Marks) => void;
  view: (name: ViewName) => void;
  zoom: (factor: number) => void;
  turn: (yaw: number, pitch: number) => void;
  /** The point of the surface under these canvas coordinates */
  pick: (px: number, py: number) => [number, number] | null;
  picture: (paper: string) => HTMLCanvasElement;
  destroy: () => void;
}

export interface ViewEvents {
  onHover: (at: [number, number] | null) => void;
  onPick: (at: [number, number]) => void;
  /** The browser dropped the WebGL context and has recovered: build a new view */
  onRestored: () => void;
}

type Vec3 = [number, number, number];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const ease = (t: number) => t * t * (3 - 2 * t);

/* ---------------------------- shaders ---------------------------- */

const SURFACE_VS = `#version 300 es
in vec2 aP;      // across the floor
in vec4 aNow;    // height 0..1, its two slopes, colour 0..1
in vec4 aBefore;
in float aReal;  // 0 where the formula has no value
uniform mat4 uM;
uniform float uMix, uTall, uFloor, uFlat, uSize;
out vec3 vW; out vec3 vN; out float vH; out float vC; out float vReal;
void main() {
  vec4 d = mix(aBefore, aNow, uMix);
  vH = d.x; vC = d.w; vReal = aReal;
  vW = vec3(aP, mix((d.x - 0.5) * uTall, uFloor, uFlat));
  vN = vec3(-d.yz * uTall, 1.0);
  gl_Position = uM * vec4(vW, 1.0);
  gl_PointSize = uSize / gl_Position.w;
}`;

const SURFACE_FS = `#version 300 es
precision highp float;
in vec3 vW; in vec3 vN; in float vH; in float vC; in float vReal;
uniform vec3 uStops[9];
uniform vec3 uEye;
uniform vec4 uGrid;    // spacing and offset of the grid lines, x then y
uniform vec2 uBand;    // contour lines: height units per 0..1, and the offset, in steps
uniform float uDark, uFlat, uMesh, uIso, uAlpha, uWire, uPoint;
out vec4 o;
vec3 scale(float t) {
  float k = clamp(t, 0.0, 1.0) * 8.0;
  int i = min(int(k), 7);
  return mix(uStops[i], uStops[i + 1], k - float(i));
}
float hair(float k, float wide) { return 1.0 - clamp(abs(fract(k - 0.5) - 0.5) / max(fwidth(k), 1e-5) - wide, 0.0, 1.0); }
void main() {
  if (vReal < 0.5 || vH < -0.003 || vH > 1.003) discard;
  vec3 base = scale(vC);
  float lum = dot(base, vec3(0.3, 0.59, 0.11));
  float rows = max(hair((vW.x - uGrid.y) / uGrid.x, 0.0), hair((vW.y - uGrid.w) / uGrid.z, 0.0));
  float iso = hair(vH * uBand.x + uBand.y, 0.25);
  if (uFlat > 0.5) {
    vec3 c = mix(base, mix(vec3(1.0), vec3(0.03), uDark), 0.18);
    c = mix(c, lum > 0.5 ? vec3(0.05, 0.1, 0.25) : vec3(1.0), iso * 0.5);
    o = vec4(c, 1.0) * uAlpha;
    return;
  }
  if (uPoint > 0.5) {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.36, d);
    if (a < 0.02) discard;
    vec3 c = mix(base, uDark > 0.5 ? vec3(1.0) : vec3(0.0, 0.12, 0.35), uDark > 0.5 ? 0.16 : 0.22);
    o = vec4(c * a, a);
    return;
  }
  vec3 v = normalize(uEye - vW);
  vec3 n = normalize(vN);
  if (dot(n, v) < 0.0) n = -n;
  vec3 l = normalize(vec3(-0.5, -0.4, 0.9));
  float diff = abs(dot(normalize(vN), l));
  float spec = pow(max(dot(n, normalize(l + v)), 0.0), 56.0);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  // Shadows lean blue rather than grey, and highlights blend to white rather than add, so nothing burns out
  vec3 shade = mix(vec3(0.6, 0.68, 0.84), vec3(0.4, 0.47, 0.66), uDark);
  vec3 c = base * mix(shade, vec3(1.0), smoothstep(0.1, 0.95, diff));
  c = mix(c, mix(vec3(1.0), base * 1.5 + 0.14, uDark), min(spec * 0.42 + rim * 0.2, 1.0));
  vec3 ink = lum > 0.62 ? vec3(0.0, 0.25, 0.6) : vec3(1.0);
  if (uWire > 0.5) {
    float a = max(rows, iso * uIso);
    if (a < 0.03) discard;
    vec3 w = mix(base, uDark > 0.5 ? vec3(1.0) : vec3(0.0, 0.12, 0.35), uDark > 0.5 ? 0.18 : 0.25);
    o = vec4(w * a, a);
    return;
  }
  c = mix(c, ink, rows * uMesh * 0.26);
  c = mix(c, ink, iso * uIso * 0.62);
  float a = clamp(uAlpha + (1.0 - uAlpha) * (rim * 0.75 + max(rows * uMesh * 0.5, iso * uIso * 0.6)), 0.0, 1.0);
  o = vec4(clamp(c, 0.0, 1.0) * a, a);
}`;

const FLAT_VS = `#version 300 es
in vec3 aP;
uniform mat4 uM;
void main() { gl_Position = uM * vec4(aP, 1.0); }`;
const FLAT_FS = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 o;
void main() { o = vec4(uColor.rgb * uColor.a, uColor.a); }`;

function link(gl: WebGL2RenderingContext, vs: string, fs: string, names: string[]) {
  const program = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  names.forEach((name, i) => gl.bindAttribLocation(program, i, name));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("Surface view shader failed:", gl.getProgramInfoLog(program));
    return null;
  }
  return { program, at: (name: string) => gl.getUniformLocation(program, name) };
}

/* ------------------------------ view ----------------------------- */

const VIEWS: Record<ViewName, [number, number]> = { home: [-0.62, 0.52], top: [0, Math.PI / 2 - 0.0005], front: [0, 0.05], side: [Math.PI / 2, 0.05] };
const FAR = 5.4;

export function createSurfaceView(host: HTMLElement, events: ViewEvents, still: boolean): SurfaceView | null {
  const [back, canvas, front] = [0, 1, 2].map(() => document.createElement("canvas"));
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
  const under = back.getContext("2d");
  const over = front.getContext("2d");
  if (!gl || !under || !over) return null;
  const release = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  const surface = link(gl, SURFACE_VS, SURFACE_FS, ["aP", "aNow", "aBefore", "aReal"]);
  const flat = link(gl, FLAT_VS, FLAT_FS, ["aP"]);
  if (!surface || !flat) {
    release();
    return null;
  }
  for (const c of [back, canvas, front]) {
    c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    host.append(c);
  }
  const su = Object.fromEntries(["uM", "uMix", "uTall", "uFloor", "uFlat", "uSize", "uStops", "uEye", "uGrid", "uBand", "uDark", "uMesh", "uIso", "uAlpha", "uWire", "uPoint"].map((n) => [n, surface.at(n)]));
  const fu = { uM: flat.at("uM"), uColor: flat.at("uColor") };

  const vao = gl.createVertexArray();
  const buffers = [2, 4, 4, 1].map((size, i) => {
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, 0, 0);
    return buffer;
  });
  const index = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
  const flatVao = gl.createVertexArray();
  const flatBuffer = gl.createBuffer();
  gl.bindVertexArray(flatVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, flatBuffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  /* state */
  let grid: Grid | null = null;
  let f: Fn = () => 0;
  let now: Float32Array<ArrayBuffer> = new Float32Array(0);
  let before: Float32Array<ArrayBuffer> = new Float32Array(0);
  let mix = 1;
  let triangles = 0;
  let dots = 0;
  let stops = new Float32Array(27);
  let dark = false;
  let look: Look = { style: "solid", mesh: true, contours: false, bands: 12, floor: false, axes: true, relief: 1, spin: false };
  let marks: Marks = { points: [], paths: [], probe: null, tangent: false, slices: false, level: null };
  const started = new Map<string, number>();
  let levelLines: number[] = [];
  let [W, H, dpr] = [1, 1, 1];
  let [yaw, pitch] = VIEWS.home;
  let dist = FAR;
  const goal = { yaw, pitch, dist };
  let target: Vec3 = [0, 0, 0];
  let targetGoal: Vec3 = [0, 0, 0];
  let spinSpeed = 0;
  let tall = 0.95;
  let floorGap = 0.06;
  let matrix = new Float32Array(16);
  let eye: Vec3 = [0, -FAR, 2];
  let [right, up, toEye]: Vec3[] = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];
  let focal = 500;
  let frame = 0;
  let last = 0;
  let visible = true;

  /* between the formula's numbers and the scene */
  const half = () => (grid ? Math.max(grid.domain.x[1] - grid.domain.x[0], grid.domain.y[1] - grid.domain.y[0]) / 2 : 1);
  const mid = (r: [number, number]) => (r[0] + r[1]) / 2;
  const U = (x: number) => (x - mid(grid!.domain.x)) / half();
  const V = (y: number) => (y - mid(grid!.domain.y)) / half();
  const Z = (z: number) => ((z - grid!.low) / (grid!.high - grid!.low) - 0.5) * tall;
  const spanU = () => (grid!.domain.x[1] - grid!.domain.x[0]) / 2 / half();
  const spanV = () => (grid!.domain.y[1] - grid!.domain.y[0]) / 2 / half();
  const floorZ = () => -0.5 * tall - floorGap;

  const camera = () => {
    toEye = [Math.cos(pitch) * Math.sin(yaw), -Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch)];
    right = [Math.cos(yaw), Math.sin(yaw), 0];
    up = cross(toEye, right);
    // Aim at the middle of everything drawn: the box and the map lying under it
    const middle = target[2] - floorGap / 2;
    eye = [target[0] + toEye[0] * dist, target[1] + toEye[1] * dist, middle + toEye[2] * dist];
    focal = FAR * Math.min(W / 3.5, H / (2.7 + floorGap));
    const sx = (2 * focal) / W;
    const sy = (2 * focal) / H;
    const near = 0.2;
    const far = 40;
    const A = (far + near) / (far - near);
    const B = (-2 * far * near) / (far - near);
    const w = [-toEye[0], -toEye[1], -toEye[2], dot(toEye, eye)];
    const m = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      m[c * 4] = (c < 3 ? right[c] : -dot(right, eye)) * sx;
      m[c * 4 + 1] = (c < 3 ? up[c] : -dot(up, eye)) * sy;
      m[c * 4 + 2] = A * w[c] + (c === 3 ? B : 0);
      m[c * 4 + 3] = w[c];
    }
    matrix = m;
  };
  const project = (u: number, v: number, w: number): [number, number] => {
    const m = matrix;
    const q = m[3] * u + m[7] * v + m[11] * w + m[15];
    return [(((m[0] * u + m[4] * v + m[8] * w + m[12]) / q + 1) / 2) * W, ((1 - (m[1] * u + m[5] * v + m[9] * w + m[13]) / q) / 2) * H];
  };

  /** Height of the drawn surface over a floor position, in scene units */
  const heightAt = (u: number, v: number): number => {
    if (!grid) return NaN;
    const n = grid.n;
    const i = ((u / spanU() + 1) / 2) * n;
    const j = ((v / spanV() + 1) / 2) * n;
    if (i < 0 || j < 0 || i > n || j > n) return NaN;
    const a = Math.min(Math.floor(i), n - 1);
    const b = Math.min(Math.floor(j), n - 1);
    const k = b * (n + 1) + a;
    const z = grid.z;
    const s = i - a;
    const t = j - b;
    return Z((z[k] * (1 - s) + z[k + 1] * s) * (1 - t) + (z[k + n + 1] * (1 - s) + z[k + n + 2] * s) * t);
  };
  const shown = (w: number) => w === w && w > -0.505 * tall && w < 0.505 * tall;

  const pick = (px: number, py: number): [number, number] | null => {
    if (!grid) return null;
    const a = (px - W / 2) / focal;
    const b = (H / 2 - py) / focal;
    const d = unit([-toEye[0] + right[0] * a + up[0] * b, -toEye[1] + right[1] * a + up[1] * b, -toEye[2] + right[2] * a + up[2] * b]);
    const over = (t: number) => eye[2] + d[2] * t - heightAt(eye[0] + d[0] * t, eye[1] + d[1] * t);
    const from = Math.max(0, dist - 3);
    const step = 0.012;
    let prev = NaN;
    for (let t = from; t < dist + 3; t += step) {
      const g = over(t);
      if (g === g && prev === prev && g > 0 !== prev > 0) {
        let lo = t - step;
        let hi = t;
        for (let i = 0; i < 18; i++) {
          const m = (lo + hi) / 2;
          if (over(m) > 0 === prev > 0) lo = m;
          else hi = m;
        }
        if (shown(eye[2] + d[2] * lo)) {
          const u = eye[0] + d[0] * lo;
          const v = eye[1] + d[1] * lo;
          return [u * half() + mid(grid.domain.x), v * half() + mid(grid.domain.y)];
        }
      }
      prev = g;
    }
    return null;
  };

  /** Is any part of the surface between this point and the eye? */
  const hidden = (u: number, v: number, w: number) => {
    if (look.style === "wire" || look.style === "points") return false;
    const d = unit([eye[0] - u, eye[1] - v, eye[2] - w]);
    const side = dot([0, 0, 1], d) >= 0 ? 1 : -1;
    for (let t = 0.05; t < 2.8; t += 0.035) {
      const h = heightAt(u + d[0] * t, v + d[1] * t);
      if (h !== h) {
        if (Math.abs(u + d[0] * t) > spanU() || Math.abs(v + d[1] * t) > spanV()) return false;
        continue;
      }
      if (shown(h) && (h - (w + d[2] * t)) * side > 0.012) return true;
    }
    return false;
  };

  /* ---------------------------- drawing ---------------------------- */

  const font = () => `500 11px ${getComputedStyle(host).fontFamily}`;
  let face = "";

  const text = (n: number) => {
    const a = Math.abs(n);
    return a !== 0 && (a >= 1e5 || a < 1e-3) ? n.toExponential(1).replace("e+", "e") : String(+n.toPrecision(5));
  };

  const drawBox = () => {
    const c = under;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!grid || !look.axes) return;
    const [u, v, bottom, top] = [spanU(), spanV(), floorZ(), 0.5 * tall];
    const farU = eye[0] > 0 ? -u : u;
    const farV = eye[1] > 0 ? -v : v;
    const line = (a: Vec3, b: Vec3) => {
      c.moveTo(...project(...a));
      c.lineTo(...project(...b));
    };
    const quad = (q: Vec3[], alpha: number) => {
      c.beginPath();
      q.forEach((p, i) => (i ? c.lineTo(...project(...p)) : c.moveTo(...project(...p))));
      c.closePath();
      c.fillStyle = dark ? `rgba(255,255,255,${alpha})` : `rgba(15,40,90,${alpha})`;
      c.fill();
    };
    const xs = ticks(...grid.domain.x, 6).map(U);
    const ys = ticks(...grid.domain.y, 6).map(V);
    const zs = ticks(grid.low, grid.high, 5).map(Z);
    if (!look.floor) quad([[-u, -v, bottom], [u, -v, bottom], [u, v, bottom], [-u, v, bottom]], dark ? 0.022 : 0.022);
    const sides = pitch < 1.35;
    if (sides) {
      quad([[farU, -v, bottom], [farU, v, bottom], [farU, v, top], [farU, -v, top]], dark ? 0.035 : 0.03);
      quad([[-u, farV, bottom], [u, farV, bottom], [u, farV, top], [-u, farV, top]], dark ? 0.03 : 0.018);
    }
    c.lineWidth = 1;
    c.strokeStyle = dark ? "rgba(255,255,255,0.085)" : "rgba(15,40,90,0.09)";
    c.beginPath();
    if (!look.floor) {
      for (const x of xs) line([x, -v, bottom], [x, v, bottom]);
      for (const y of ys) line([-u, y, bottom], [u, y, bottom]);
    }
    if (sides) {
      for (const x of xs) line([x, farV, bottom], [x, farV, top]);
      for (const y of ys) line([farU, y, bottom], [farU, y, top]);
      for (const z of zs) {
        line([-u, farV, z], [u, farV, z]);
        line([farU, -v, z], [farU, v, z]);
      }
    }
    c.stroke();
    c.strokeStyle = dark ? "rgba(255,255,255,0.22)" : "rgba(15,40,90,0.22)";
    c.beginPath();
    line([-u, -v, bottom], [u, -v, bottom]);
    line([u, -v, bottom], [u, v, bottom]);
    line([u, v, bottom], [-u, v, bottom]);
    line([-u, v, bottom], [-u, -v, bottom]);
    if (sides) line([farU, farV, bottom], [farU, farV, top]);
    c.stroke();
  };

  const drawNumbers = (c: CanvasRenderingContext2D) => {
    if (!grid || !look.axes) return;
    const [u, v, bottom] = [spanU(), spanV(), floorZ()];
    const nearU = eye[0] > 0 ? u : -u;
    const nearV = eye[1] > 0 ? v : -v;
    c.font = face;
    c.textBaseline = "middle";
    const ink = dark ? "rgba(235,235,245,0.62)" : "rgba(40,45,60,0.66)";
    const strong = dark ? "#f5f5f7" : "#18181b";
    /** Numbers sit just outside an edge, pushed away from the middle of the box on screen */
    const edge = (at: (t: number) => Vec3, out: Vec3, values: number[], place: (v: number) => number, name: string) => {
      const [ox, oy] = project(...at(0));
      const [px, py] = project(at(0)[0] + out[0], at(0)[1] + out[1], at(0)[2] + out[2]);
      const l = Math.hypot(px - ox, py - oy);
      if (l < 1) return;
      const dx = (px - ox) / l;
      const dy = (py - oy) / l;
      c.textAlign = dx < -0.4 ? "right" : dx > 0.4 ? "left" : "center";
      const a = project(...at(-1));
      const b = project(...at(1));
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (long < 46) return; // seen end on
      const every = Math.max(1, Math.ceil((values.length * 26) / long));
      let widest = 0;
      c.fillStyle = ink;
      values.forEach((value, i) => {
        if (i % every) return;
        const label = text(value).replace("-", "−");
        const [x, y] = project(...at(place(value)));
        widest = Math.max(widest, c.measureText(label).width);
        c.fillText(label, x + dx * 9, y + dy * 11);
      });
      const [mx, my] = project(...at(0));
      c.fillStyle = strong;
      c.font = `italic 600 14px Georgia, "Times New Roman", serif`;
      const away = 24 + widest * Math.abs(dx);
      c.fillText(name, mx + dx * away, my + dy * (away + 4));
      c.font = face;
    };
    edge((t) => [t * u, nearV, bottom], [0, Math.sign(nearV) * 0.1, 0], ticks(...grid.domain.x, 6), (x) => U(x) / u, "x");
    edge((t) => [nearU, t * v, bottom], [Math.sign(nearU) * 0.1, 0, 0], ticks(...grid.domain.y, 6), (y) => V(y) / v, "y");
    if (pitch < 1.2) {
      // The upright edge that stands furthest left on screen
      const corners: [number, number][] = [[-nearU, nearV], [nearU, -nearV]];
      const [a, b] = corners.map(([p, q]) => project(p, q, 0)[0]);
      const [cu, cv] = corners[a < b ? 0 : 1];
      edge((t) => [cu, cv, (t * tall) / 2], [-right[0] * 0.1, -right[1] * 0.1, 0], ticks(grid.low, grid.high, 5), (z) => (Z(z) * 2) / tall, "z");
    }
  };

  /** A line over the surface: solid where it can be seen, faint where the surface is in front */
  const trace = (c: CanvasRenderingContext2D, pts: Vec3[], color: string, width: number) => {
    const seen = pts.map((p, i) => (i % 2 && i < pts.length - 1 ? null : !hidden(p[0], p[1], p[2] + 0.012)));
    seen.forEach((s, i) => (seen[i] = s ?? seen[i - 1]));
    for (const visibleOnes of [false, true]) {
      c.beginPath();
      let open = false;
      for (let i = 1; i < pts.length; i++) {
        const ok = pts[i][2] === pts[i][2] && pts[i - 1][2] === pts[i - 1][2] && seen[i] === visibleOnes;
        if (!ok) {
          open = false;
          continue;
        }
        if (!open) c.moveTo(...project(...pts[i - 1]));
        c.lineTo(...project(...pts[i]));
        open = true;
      }
      c.lineJoin = c.lineCap = "round";
      if (visibleOnes) {
        c.strokeStyle = dark ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.85)";
        c.lineWidth = width + 2.4;
        c.stroke();
      }
      c.globalAlpha = visibleOnes ? 1 : 0.28;
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
      c.globalAlpha = 1;
    }
  };

  const BLUE = () => (dark ? "#2997ff" : "#0071e3");
  const AMBER = () => (dark ? "#d98a1f" : "#c2620a");

  const slicePoints = (along: "x" | "y"): Vec3[] => {
    const p = marks.probe!;
    const range = grid!.domain[along];
    return Array.from({ length: 161 }, (_, i) => {
      const t = range[0] + ((range[1] - range[0]) * i) / 160;
      const [x, y] = along === "x" ? [t, p.y] : [p.x, t];
      const w = Z(f(x, y));
      return [U(x), V(y), shown(w) ? w + 0.004 : NaN];
    });
  };

  const drawFront = (c: CanvasRenderingContext2D, time: number): boolean => {
    let moving = false;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!grid) return false;
    drawNumbers(c);
    if (marks.level !== null) {
      for (let i = 0; i < levelLines.length; i += 4) {
        const w = Z(marks.level);
        const a: Vec3 = [U(levelLines[i]), V(levelLines[i + 1]), w];
        const b: Vec3 = [U(levelLines[i + 2]), V(levelLines[i + 3]), w];
        c.globalAlpha = hidden(...a) ? 0.25 : 1;
        c.strokeStyle = dark ? "#ff7a99" : "#d1174a";
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(...project(...a));
        c.lineTo(...project(...b));
        c.stroke();
      }
      c.globalAlpha = 1;
    }
    const p = marks.probe;
    if (p && marks.slices) {
      trace(c, slicePoints("x"), BLUE(), 2.2);
      trace(c, slicePoints("y"), AMBER(), 2.2);
    }
    for (const m of marks.points) {
      const w = Z(m.z);
      if (!shown(w)) continue;
      const at: Vec3 = [U(m.x), V(m.y), w];
      const [x, y] = project(...at);
      c.globalAlpha = hidden(at[0], at[1], at[2] + 0.012) ? 0.22 : 1;
      symbol(c, x, y, m.kind, marks.points.length > 60 ? 3.6 : 5.2, dark);
      c.globalAlpha = 1;
    }
    for (const path of marks.paths) {
      let start = started.get(path.id);
      if (start === undefined) started.set(path.id, (start = time));
      const done = still ? 1 : clamp((time - start) / 1000 / path.seconds, 0, 1);
      if (done < 1) moving = true;
      const reach = (1 - (1 - done) ** 1.8) * (path.points.length - 1);
      const whole = Math.floor(reach);
      const pts = path.points.slice(0, whole + 1).map(([x, y, z]): Vec3 => [U(x), V(y), Z(z) + 0.012]);
      const next = path.points[whole + 1];
      if (next) {
        const [q, k] = [path.points[whole], reach - whole];
        const [x, y] = [q[0] + (next[0] - q[0]) * k, q[1] + (next[1] - q[1]) * k];
        pts.push([U(x), V(y), Z(f(x, y)) + 0.012]);
      }
      // Long steps follow the surface instead of cutting through it
      const smooth = pts.length < 70 ? pts.flatMap((b, i): Vec3[] => {
        if (!i) return [b];
        const a = pts[i - 1];
        return [0.25, 0.5, 0.75, 1].map((t) => {
          const [u, v] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          return [u, v, t === 1 ? b[2] : heightAt(u, v) + 0.012];
        });
      }) : pts;
      trace(c, smooth, path.color, 2.4);
      const end = pts[pts.length - 1];
      if (end[2] === end[2]) {
        const [x, y] = project(end[0], end[1], end[2] + 0.012);
        c.globalAlpha = hidden(end[0], end[1], end[2] + 0.02) ? 0.35 : 1;
        c.beginPath();
        c.arc(x, y, 5.5, 0, 7);
        c.fillStyle = path.color;
        c.strokeStyle = dark ? "#000" : "#fff";
        c.lineWidth = 2;
        c.fill();
        c.stroke();
        c.globalAlpha = 1;
      }
    }
    if (p && p.z === p.z) {
      const at: Vec3 = [U(p.x), V(p.y), Z(p.z)];
      if (shown(at[2])) {
        const [x, y] = project(...at);
        const g = Math.hypot(p.fx, p.fy);
        // An arrow along the surface, pointing the steepest way up
        if (g > 1e-9 && marks.tangent) {
          const [du, dv] = [(p.fx / g) * 0.32, (p.fy / g) * 0.32];
          const rise = ((g * 0.32 * half()) / (grid.high - grid.low)) * tall;
          const l = Math.hypot(0.32, rise) / 0.32;
          const [ax, ay] = project(at[0] + du / l, at[1] + dv / l, at[2] + rise / l);
          arrow(c, x, y, ax, ay, dark ? "#fff" : "#18181b", dark ? "#000" : "#fff");
        }
        c.beginPath();
        c.arc(x, y, 5, 0, 7);
        c.fillStyle = dark ? "#fff" : "#18181b";
        c.strokeStyle = dark ? "#000" : "#fff";
        c.lineWidth = 2;
        c.fill();
        c.stroke();
      }
    }
    return moving;
  };

  const sheet = (corners: Vec3[], color: [number, number, number, number]) => {
    gl.useProgram(flat.program);
    gl.uniformMatrix4fv(fu.uM, false, matrix);
    gl.uniform4f(fu.uColor, ...color);
    gl.bindVertexArray(flatVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, flatBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners.flat()), gl.DYNAMIC_DRAW);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLE_FAN, 0, corners.length);
    gl.depthMask(true);
  };

  const drawSurface = () => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!grid || !triangles) return;
    const range = grid.high - grid.low;
    const step = niceStep(range, look.bands);
    const sx = niceStep(grid.domain.x[1] - grid.domain.x[0], 32);
    const sy = niceStep(grid.domain.y[1] - grid.domain.y[0], 32);
    gl.useProgram(surface.program);
    gl.bindVertexArray(vao);
    gl.uniformMatrix4fv(su.uM, false, matrix);
    gl.uniform1f(su.uMix, ease(mix));
    gl.uniform1f(su.uTall, tall);
    gl.uniform1f(su.uFloor, floorZ());
    gl.uniform3fv(su.uStops, stops);
    gl.uniform3f(su.uEye, ...eye);
    gl.uniform4f(su.uGrid, sx / half(), U(0) % (sx / half()), sy / half(), V(0) % (sy / half()));
    gl.uniform2f(su.uBand, range / step, (grid.low / step) % 1);
    gl.uniform1f(su.uDark, dark ? 1 : 0);
    gl.uniform1f(su.uMesh, look.mesh ? 1 : 0);
    gl.uniform1f(su.uIso, look.contours ? 1 : 0);
    gl.uniform1f(su.uWire, look.style === "wire" ? 1 : 0);
    gl.uniform1f(su.uPoint, 0);
    if (look.floor) {
      gl.uniform1f(su.uFlat, 1);
      gl.uniform1f(su.uAlpha, 0.92);
      gl.drawElements(gl.TRIANGLES, triangles, gl.UNSIGNED_INT, 0);
      gl.uniform1f(su.uFlat, 0);
    } else gl.uniform1f(su.uFlat, 0);
    gl.uniform1f(su.uAlpha, look.style === "glass" ? 0.4 : 1);
    if (look.style === "points") {
      gl.uniform1f(su.uPoint, 1);
      gl.uniform1f(su.uSize, focal * dpr * 0.0125);
      gl.drawElements(gl.POINTS, dots, gl.UNSIGNED_INT, triangles * 4);
    } else if (look.style === "glass") {
      // Lay down depth first, then colour only the nearest layer over a faint far layer
      gl.depthMask(false);
      gl.uniform1f(su.uAlpha, 0.16);
      gl.drawElements(gl.TRIANGLES, triangles, gl.UNSIGNED_INT, 0);
      gl.depthMask(true);
      gl.colorMask(false, false, false, false);
      gl.drawElements(gl.TRIANGLES, triangles, gl.UNSIGNED_INT, 0);
      gl.colorMask(true, true, true, true);
      gl.uniform1f(su.uAlpha, 0.4);
      gl.drawElements(gl.TRIANGLES, triangles, gl.UNSIGNED_INT, 0);
    } else gl.drawElements(gl.TRIANGLES, triangles, gl.UNSIGNED_INT, 0);

    const [u, v] = [spanU(), spanV()];
    if (marks.level !== null) {
      const w = Z(marks.level);
      sheet([[-u, -v, w], [u, -v, w], [u, v, w], [-u, v, w]], dark ? [1, 0.36, 0.5, 0.2] : [0.88, 0.11, 0.28, 0.14]);
    }
    const p = marks.probe;
    if (p && marks.tangent && Number.isFinite(p.fx) && Number.isFinite(p.fy) && shown(Z(p.z))) {
      const k = (half() / range) * tall;
      const [a, b, w] = [U(p.x), V(p.y), Z(p.z)];
      const r = 0.42;
      const slope: Vec3 = unit([-p.fx * k, -p.fy * k, 1]);
      const e1 = unit(cross([0, 1, 0], slope));
      const e2 = cross(slope, e1);
      const at = (s: number, t: number): Vec3 => [a + (e1[0] * s + e2[0] * t) * r, b + (e1[1] * s + e2[1] * t) * r, w + (e1[2] * s + e2[2] * t) * r + 0.003];
      sheet([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], dark ? [1, 1, 1, 0.3] : [0.1, 0.12, 0.2, 0.26]);
    }
  };

  const draw = (time: number) => {
    camera();
    drawBox();
    drawSurface();
    return drawFront(over, time);
  };

  const tick = (time: number) => {
    frame = 0;
    // A frame can carry an earlier time than the moment it was asked for; time must not run backwards
    const dt = Math.min(Math.max((time - last) / 1000, 0), 0.05);
    last = time;
    const k = 1 - Math.exp(-dt * 11);
    if (look.spin && !held) goal.yaw += dt * 0.3;
    if (Math.abs(spinSpeed) > 0.02 && !held) {
      goal.yaw += spinSpeed * dt;
      spinSpeed *= Math.exp(-dt * 3.2);
    } else if (!held) spinSpeed = 0;
    yaw += (goal.yaw - yaw) * k;
    pitch += (goal.pitch - pitch) * k;
    dist += (goal.dist - dist) * k;
    target = target.map((v, i) => v + (targetGoal[i] - v) * k) as Vec3;
    const tallGoal = 0.95 * look.relief;
    const gapGoal = look.floor ? 0.3 : 0.06;
    tall += (tallGoal - tall) * k;
    floorGap += (gapGoal - floorGap) * k;
    mix = Math.min(1, mix + dt / 0.65);
    const settled = Math.abs(goal.yaw - yaw) + Math.abs(goal.pitch - pitch) + Math.abs(goal.dist - dist) + Math.abs(tallGoal - tall) + Math.abs(gapGoal - floorGap) + Math.hypot(...target.map((v, i) => v - targetGoal[i])) < 0.0015;
    if (settled) [yaw, pitch, dist, tall, floorGap, target] = [goal.yaw, goal.pitch, goal.dist, tallGoal, gapGoal, [...targetGoal]];
    const running = draw(time);
    if (!settled || mix < 1 || look.spin || running || spinSpeed) wake();
  };
  const wake = () => {
    if (still) [yaw, pitch, dist, mix, target, tall, floorGap] = [goal.yaw, goal.pitch, goal.dist, 1, [...targetGoal], 0.95 * look.relief, look.floor ? 0.3 : 0.06];
    if (frame || !visible || document.hidden) return;
    const time = performance.now();
    if (time - last > 100) last = time;
    frame = requestAnimationFrame(tick);
  };

  /* ---------------------------- pointer ---------------------------- */

  let held = 0;
  const fingers = new Map<number, [number, number]>();
  let moved = 0;
  let pinch = 0;
  let active = false; // the wheel zooms only after a click, so the page can be scrolled past the view
  const local = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const down = (e: PointerEvent) => {
    if (e.target !== host) return;
    fingers.set(e.pointerId, local(e));
    held = fingers.size;
    if (held === 1) moved = 0;
    spinSpeed = 0;
    host.setPointerCapture(e.pointerId);
    events.onHover(null);
  };
  const move = (e: PointerEvent) => {
    const [x, y] = local(e);
    const was = fingers.get(e.pointerId);
    if (!was) {
      if (e.pointerType !== "touch" && e.target === host) events.onHover(pick(x, y));
      return;
    }
    const [dx, dy] = [x - was[0], y - was[1]];
    moved += Math.abs(dx) + Math.abs(dy);
    fingers.set(e.pointerId, [x, y]);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()];
      const wide = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) goal.dist = clamp((goal.dist * pinch) / wide, 1.7, 13);
      pinch = wide;
      pan(dx / 2, dy / 2);
    } else if (moved > 4) {
      if (e.shiftKey || e.buttons & 2) pan(dx, dy);
      else {
        goal.yaw -= dx * 0.0075;
        goal.pitch = clamp(goal.pitch + dy * 0.0065, 0.03, VIEWS.top[1]);
        spinSpeed = clamp(spinSpeed * 0.7 - dx * 0.12, -3.5, 3.5);
      }
    }
    wake();
  };
  const pan = (dx: number, dy: number) => {
    const s = goal.dist / focal;
    targetGoal = targetGoal.map((v, i) => clamp(v - right[i] * dx * s + up[i] * dy * s, -1.2, 1.2)) as Vec3;
  };
  const lift = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    held = fingers.size;
    pinch = 0;
    if (!held && moved <= 4 && e.type === "pointerup" && e.button === 0) {
      active = true;
      const at = pick(...local(e));
      if (at) events.onPick(at);
    }
    if (e.type === "pointercancel" || still) spinSpeed = 0;
    wake();
  };
  const leave = () => {
    active = false;
    if (!held) events.onHover(null);
  };
  const wheel = (e: WheelEvent) => {
    if (!active && !e.ctrlKey && host.dataset.full !== "true") return;
    e.preventDefault();
    goal.dist = clamp(goal.dist * Math.exp(e.deltaY * (e.ctrlKey ? 0.008 : 0.0011)), 1.7, 13);
    wake();
  };
  const menu = (e: Event) => e.target === host && e.preventDefault();
  host.addEventListener("pointerdown", down);
  host.addEventListener("pointermove", move);
  host.addEventListener("pointerup", lift);
  host.addEventListener("pointercancel", lift);
  host.addEventListener("pointerleave", leave);
  host.addEventListener("wheel", wheel, { passive: false });
  host.addEventListener("contextmenu", menu);

  /* ------------------------------ size ----------------------------- */

  const resize = (forced?: number) => {
    W = host.clientWidth || 1;
    H = host.clientHeight || 1;
    dpr = forced ?? Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [back, canvas, front]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    face = font();
    draw(performance.now());
  };
  const sizes = new ResizeObserver(() => resize());
  sizes.observe(host);
  const sight = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  });
  sight.observe(host);
  document.addEventListener("visibilitychange", wake);
  const lost = (e: Event) => e.preventDefault();
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", events.onRestored);

  const upload = (i: number, data: Float32Array<ArrayBuffer>) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i]);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  };

  return {
    setSurface(next, tint, fn, glide) {
      const old = grid;
      const n = next.n;
      const S = n + 1;
      const count = S * S;
      // What is on screen this moment becomes the start of the change
      let from: Float32Array<ArrayBuffer> | null = null;
      if (glide && old && !still) {
        const k = ease(mix);
        const O = old.n + 1;
        from = new Float32Array(count * 4);
        for (let j = 0, v = 0; j < S; j++) {
          for (let i = 0; i < S; i++, v += 4) {
            const q = (Math.round((j * old.n) / n) * O + Math.round((i * old.n) / n)) * 4;
            for (let c = 0; c < 4; c++) from[v + c] = clamp(before[q + c] + (now[q + c] - before[q + c]) * k, -30, 30);
          }
        }
      }
      const same = old && old.n === n && old.domain.x.join() === next.domain.x.join() && old.domain.y.join() === next.domain.y.join();
      grid = next;
      f = fn;
      const range = next.high - next.low;
      const real = new Float32Array(count);
      const h = new Float32Array(count);
      let whole = true;
      for (let k = 0; k < count; k++) {
        const v = next.z[k];
        real[k] = v === v ? 1 : 0;
        if (v === v) h[k] = clamp((v - next.low) / range, -1.5, 2.5);
        else {
          whole = false;
          h[k] = NaN;
        }
      }
      if (!whole) {
        // Give the points just past an edge their neighbours' height, so the rim is drawn smoothly
        const filled = h.slice();
        for (let j = 0, k = 0; j < S; j++) {
          for (let i = 0; i < S; i++, k++) {
            if (real[k]) continue;
            let sum = 0;
            let m = 0;
            for (let b = Math.max(j - 1, 0); b <= Math.min(j + 1, n); b++) {
              for (let a = Math.max(i - 1, 0); a <= Math.min(i + 1, n); a++) {
                const q = b * S + a;
                if (real[q]) {
                  sum += h[q];
                  m++;
                }
              }
            }
            filled[k] = m ? sum / m : 0.5;
          }
        }
        h.set(filled);
      }
      now = new Float32Array(count * 4);
      const [du, dv] = [(2 * spanU()) / n, (2 * spanV()) / n];
      for (let j = 0, k = 0; j < S; j++) {
        for (let i = 0; i < S; i++, k++) {
          const [l, r] = [i ? 1 : 0, i < n ? 1 : 0];
          const [d, u] = [j ? S : 0, j < n ? S : 0];
          now[k * 4] = h[k];
          now[k * 4 + 1] = (h[k + r] - h[k - l]) / ((l + r) * du);
          now[k * 4 + 2] = (h[k + u] - h[k - d]) / (((d + u) / S) * dv);
          now[k * 4 + 3] = tint.t[k] === tint.t[k] ? clamp(tint.t[k], -0.5, 1.5) : 0.5;
        }
      }
      before = from ?? now;
      mix = from ? 0 : 1;
      gl.bindVertexArray(vao);
      upload(1, now);
      upload(2, before);
      upload(3, real);
      if (!same) {
        const p = new Float32Array(count * 2);
        for (let j = 0, k = 0; j < S; j++) for (let i = 0; i < S; i++, k += 2) p.set([-spanU() + i * du, -spanV() + j * dv], k);
        upload(0, p);
      }
      if (!same || !whole || next.clipped || old?.clipped || old?.defined !== 1) {
        const list = new Uint32Array(n * n * 6 + Math.ceil(S / 2) ** 2);
        let k = 0;
        for (let j = 0; j < n; j++) {
          for (let i = 0; i < n; i++) {
            const a = j * S + i;
            const c = [h[a], h[a + 1], h[a + S], h[a + S + 1]];
            // No wall between the two sides of a pole
            if (next.clipped && Math.max(...c) > 1 && Math.min(...c) < 0) continue;
            if (!whole && !(real[a] + real[a + 1] + real[a + S] + real[a + S + 1])) continue;
            list.set([a, a + 1, a + S, a + 1, a + S + 1, a + S], k);
            k += 6;
          }
        }
        triangles = k;
        for (let j = 0; j < S; j += 2) for (let i = 0; i < S; i += 2) list[k++] = j * S + i;
        dots = k - triangles;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, list.subarray(0, k), gl.DYNAMIC_DRAW);
      }
      gl.bindVertexArray(null);
      if (marks.level !== null) levelLines = contourLines(next, marks.level, n > 150 ? 2 : 1);
      wake();
    },
    setStops(next, isDark) {
      stops = new Float32Array(next.flat().map((v) => v / 255));
      dark = isDark;
      wake();
    },
    setLook(next) {
      look = next;
      wake();
    },
    setMarks(next) {
      if (grid && next.level !== null && next.level !== marks.level) levelLines = contourLines(grid, next.level, grid.n > 150 ? 2 : 1);
      marks = next;
      for (const id of started.keys()) if (!next.paths.some((p) => p.id === id)) started.delete(id);
      wake();
    },
    view(name) {
      const [y, p] = VIEWS[name];
      // Take the short way round
      goal.yaw = y + Math.round((goal.yaw - y) / (2 * Math.PI)) * 2 * Math.PI;
      goal.pitch = p;
      goal.dist = FAR;
      targetGoal = [0, 0, 0];
      spinSpeed = 0;
      wake();
    },
    zoom(factor) {
      goal.dist = clamp(goal.dist / factor, 1.7, 13);
      wake();
    },
    turn(y, p) {
      goal.yaw += y;
      goal.pitch = clamp(goal.pitch + p, 0.03, VIEWS.top[1]);
      wake();
    },
    pick,
    picture(paper) {
      resize(Math.max(2, dpr));
      const out = document.createElement("canvas");
      out.width = canvas.width;
      out.height = canvas.height;
      const c = out.getContext("2d")!;
      c.fillStyle = paper;
      c.fillRect(0, 0, out.width, out.height);
      for (const layer of [back, canvas, front]) c.drawImage(layer, 0, 0);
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
      host.removeEventListener("contextmenu", menu);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", events.onRestored);
      for (const c of [back, canvas, front]) c.remove();
      release();
    },
  };
}

/* ------------------------------ marks ----------------------------- */

export const KIND_COLOR: Record<FeatureKind, { light: string; dark: string }> = {
  max: { light: "#d97706", dark: "#f0a53a" },
  min: { light: "#059669", dark: "#34d399" },
  saddle: { light: "#e11d48", dark: "#ff7a99" },
  flat: { light: "#71717a", dark: "#a1a1aa" },
};

/** Peaks point up, lows point down, saddles are diamonds: the shape says it as well as the colour. */
export function symbol(c: CanvasRenderingContext2D, x: number, y: number, kind: FeatureKind, r: number, dark: boolean) {
  c.beginPath();
  if (kind === "max") [[0, -1.15], [1.05, 0.75], [-1.05, 0.75]].forEach(([a, b], i) => (i ? c.lineTo(x + a * r, y + b * r) : c.moveTo(x + a * r, y + b * r)));
  else if (kind === "min") [[0, 1.15], [1.05, -0.75], [-1.05, -0.75]].forEach(([a, b], i) => (i ? c.lineTo(x + a * r, y + b * r) : c.moveTo(x + a * r, y + b * r)));
  else if (kind === "saddle") [[0, -1.1], [1.1, 0], [0, 1.1], [-1.1, 0]].forEach(([a, b], i) => (i ? c.lineTo(x + a * r, y + b * r) : c.moveTo(x + a * r, y + b * r)));
  else c.arc(x, y, r * 0.85, 0, 7);
  c.closePath();
  c.lineJoin = "round";
  c.strokeStyle = dark ? "#000" : "#fff";
  c.lineWidth = r * 0.72;
  c.stroke();
  c.fillStyle = KIND_COLOR[kind][dark ? "dark" : "light"];
  c.fill();
}

export function arrow(c: CanvasRenderingContext2D, x: number, y: number, ax: number, ay: number, color: string, halo: string) {
  const a = Math.atan2(ay - y, ax - x);
  if (Math.hypot(ax - x, ay - y) < 6) return;
  c.lineCap = c.lineJoin = "round";
  for (const [style, width] of [[halo, 5], [color, 2.2]] as const) {
    c.strokeStyle = style;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(ax, ay);
    c.moveTo(ax - Math.cos(a - 0.5) * 8, ay - Math.sin(a - 0.5) * 8);
    c.lineTo(ax, ay);
    c.lineTo(ax - Math.cos(a + 0.5) * 8, ay - Math.sin(a + 0.5) * 8);
    c.stroke();
  }
}

export type { Domain };
