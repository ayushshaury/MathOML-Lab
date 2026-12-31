/**
 * Hero scene: one set of points told three ways.
 *   0 data    - a clustered point cloud
 *   1 surface - the same points settle onto z = f(x, y)
 *   2 solve   - gradient descent runs down that surface to its minima
 *
 * The surface and descent paths are computed from f below, not pre-baked.
 * WebGL2 draws the mesh and points; a 2D overlay draws paths and labels.
 */

export type HeroStage = 0 | 1 | 2;

export interface DescentReadout {
  step: number;
  x: number;
  y: number;
  f: number;
  grad: number;
}

export interface HeroScene {
  setStage: (stage: HeroStage) => void;
  setPointer: (nx: number, ny: number) => void;
  /** Start a descent at the surface point under these canvas coordinates. False if none is there. */
  dropAt: (px: number, py: number) => boolean;
  setDark: (dark: boolean) => void;
  destroy: () => void;
}

const R = 3; // domain is [-R, R]^2
const Z = 0.2; // height scale
const GRID = 140;
const PTS = 92;
const TAU = Math.PI * 2;
/** Beyond this radius the drawn surface fades out, so clicks are ignored and descents stop here. */
const EDGE = 2.45;

export const POINT_COUNT = PTS * PTS;

/** The classic "peaks" function. */
export function f(x: number, y: number): number {
  const a = 3 * (1 - x) ** 2 * Math.exp(-x * x - (y + 1) ** 2);
  const b = 10 * (x / 5 - x ** 3 - y ** 5) * Math.exp(-x * x - y * y);
  const c = Math.exp(-((x + 1) ** 2) - y * y) / 3;
  return a - b - c;
}

function gradient(x: number, y: number): [number, number] {
  const h = 1e-4;
  return [(f(x + h, y) - f(x - h, y)) / (2 * h), (f(x, y + h) - f(x, y - h)) / (2 * h)];
}

function descend(x0: number, y0: number): DescentReadout[] {
  const path: DescentReadout[] = [];
  let x = x0;
  let y = y0;
  for (let step = 0; step <= 400; step++) {
    const [gx, gy] = gradient(x, y);
    const grad = Math.hypot(gx, gy);
    path.push({ step, x, y, f: f(x, y), grad });
    if (grad < 1e-3 || Math.hypot(x, y) > EDGE) break;
    x -= 0.01 * gx;
    y -= 0.01 * gy;
  }
  return path;
}

/* ---------------------------- shaders ---------------------------- */

// Light theme: pale ground, deeper colour with height. Dark theme: black ground, brighter with height.
const RAMP = `
uniform float uDark;
vec3 ramp(float h) {
  vec3 base = mix(vec3(0.955, 0.972, 0.995), vec3(0.028, 0.042, 0.078), uDark);
  float u = clamp(h / 7.0, 0.0, 1.0);
  float d = clamp(-h / 6.0, 0.0, 1.0);
  vec3 up = mix(base, mix(vec3(0.22, 0.74, 0.97), vec3(0.0, 0.33, 0.75), uDark), smoothstep(0.0, 0.42, u));
  up = mix(up, mix(vec3(0.0, 0.443, 0.89), vec3(0.27, 0.77, 1.0), uDark), smoothstep(0.35, 1.0, u));
  vec3 dn = mix(base, mix(vec3(0.506, 0.549, 0.973), vec3(0.24, 0.2, 0.7), uDark), smoothstep(0.0, 0.45, d));
  dn = mix(dn, mix(vec3(0.31, 0.275, 0.898), vec3(0.57, 0.5, 1.0), uDark), smoothstep(0.4, 1.0, d));
  return h >= 0.0 ? up : dn;
}`;

const SURFACE_VS = `#version 300 es
in vec4 aData; // x, y, f, unused
in vec2 aGrad;
uniform mat4 uM;
uniform float uReveal;
out vec2 vP; out float vH; out vec3 vN;
void main() {
  float r = length(aData.xy);
  float rise = smoothstep(0.0, 1.0, clamp(uReveal * 2.0 - r / 4.2, 0.0, 1.0));
  vP = aData.xy; vH = aData.z;
  vN = normalize(vec3(-aGrad * ${Z.toFixed(2)} * rise, 1.0));
  gl_Position = uM * vec4(aData.xy, aData.z * ${Z.toFixed(2)} * rise, 1.0);
}`;

const SURFACE_FS = `#version 300 es
precision highp float;
in vec2 vP; in float vH; in vec3 vN;
uniform float uReveal, uContour;
uniform vec2 uFade;
uniform vec3 uEye;
uniform vec2 uHover;
out vec4 o;
${RAMP}
float grid(vec2 p) {
  vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
  return 1.0 - min(min(g.x, g.y), 1.0);
}
void main() {
  float r = length(vP);
  float a = smoothstep(3.0, 1.9, r) * smoothstep(0.0, 0.5, uReveal * 2.0 - r / 4.2);
  a *= smoothstep(uFade.x, uFade.y, gl_FragCoord.x);
  if (a < 0.004) discard;
  vec3 n = normalize(vN);
  vec3 v = normalize(uEye - vec3(vP, vH * ${Z.toFixed(2)}));
  vec3 l = normalize(vec3(-0.5, -0.35, 0.9));
  float diff = max(dot(n, l), 0.0);
  float spec = pow(max(dot(n, normalize(l + v)), 0.0), 60.0);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  // Shadows lean blue rather than grey, and highlights blend to white rather than add, so nothing burns out
  vec3 shade = mix(vec3(0.66, 0.77, 0.96), vec3(0.4, 0.48, 0.7), uDark);
  vec3 c = ramp(vH) * mix(shade, vec3(1.0), smoothstep(0.1, 0.9, diff));
  // White gloss would look like fog on the black ground, so in the dark theme the surface shines in its own colour
  c = mix(c, mix(vec3(1.0), ramp(vH) * 1.6 + 0.12, uDark), min(spec * 0.42 + rim * 0.3, 1.0));
  float strength = clamp(abs(vH) / 4.0, 0.0, 1.0);
  vec3 line = mix(mix(vec3(0.0, 0.443, 0.89), vec3(0.18, 0.48, 0.9), uDark), vec3(1.0), strength);
  c = mix(c, line, grid(vP * 5.0) * mix(0.3, 0.12, uContour));
  float k = vH * 1.25;
  float iso = 1.0 - min(abs(fract(k - 0.5) - 0.5) / max(fwidth(k), 1e-4), 1.0);
  c = mix(c, line, iso * 0.75 * uContour * smoothstep(0.1, 0.5, abs(vH)));
  c += 0.16 * exp(-dot(vP - uHover, vP - uHover) * 5.0);
  o = vec4(clamp(c, 0.0, 1.0) * a, a);
}`;

const POINT_VS = `#version 300 es
in vec4 aData;  // x, y, f, delay
in vec4 aCloud; // x, y, z, cluster
in vec2 aGrad;
uniform mat4 uM;
uniform vec3 uEye;
uniform float uMorph, uTime, uSize, uDark;
out vec3 vC; out float vA;
void main() {
  float t = clamp(uMorph * 1.7 - aData.w * 0.7, 0.0, 1.0);
  t = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
  vec3 cloud = aCloud.xyz;
  cloud += 0.05 * vec3(sin(uTime + aData.w * 40.0), cos(uTime * 0.8 + aData.w * 60.0), sin(uTime * 0.7 + aData.w * 90.0));
  vec3 p = mix(cloud, vec3(aData.xy, aData.z * ${Z.toFixed(2)} + 0.012), t);
  float s = sin(t * 3.14159);
  p.z += s * 0.55;
  float w = s * 0.7;
  p.xy = mat2(cos(w), sin(w), -sin(w), cos(w)) * p.xy;
  vec3 cc = aCloud.w < 0.5 ? vec3(0.0, 0.443, 0.89) : aCloud.w < 1.5 ? vec3(0.31, 0.275, 0.898) : vec3(0.02, 0.588, 0.412);
  vec3 lit = aCloud.w < 0.5 ? vec3(0.16, 0.59, 1.0) : aCloud.w < 1.5 ? vec3(0.53, 0.48, 1.0) : vec3(0.06, 0.76, 0.54);
  cc = mix(cc, lit * 0.8, uDark);
  // On the surface: a deeper tone of the colour below (lighter in the dark theme), fading out where the slope turns edge-on
  vec3 deep = aData.z >= 0.0 ? vec3(0.0, 0.33, 0.76) : vec3(0.25, 0.21, 0.76);
  deep = mix(deep, aData.z >= 0.0 ? vec3(0.3, 0.55, 0.75) : vec3(0.45, 0.42, 0.75), uDark);
  vec3 ground = mix(vec3(0.52, 0.67, 0.93), vec3(0.1, 0.24, 0.48), uDark);
  vC = mix(cc, mix(ground, deep, smoothstep(0.3, 3.0, abs(aData.z))), t);
  float facing = dot(normalize(vec3(-aGrad * ${Z.toFixed(2)}, 1.0)), normalize(uEye - p));
  vA = mix(0.78, smoothstep(3.0, 2.1, length(aData.xy)) * smoothstep(0.12, 0.5, facing), t);
  gl_Position = uM * vec4(p, 1.0);
  gl_PointSize = uSize * mix(1.25, 0.85, t) / gl_Position.w;
}`;

const POINT_FS = `#version 300 es
precision highp float;
in vec3 vC; in float vA;
uniform float uAlpha;
uniform vec2 uFade;
out vec4 o;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.34, d) * vA * uAlpha * smoothstep(uFade.x, uFade.y, gl_FragCoord.x);
  if (a < 0.01) discard;
  o = vec4(vC * a, a);
}`;

/* ----------------------------- maths ----------------------------- */

type Vec3 = [number, number, number];

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Small seeded generator so the cloud looks the same on every visit. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram | null {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("Hero scene shader failed:", gl.getProgramInfoLog(program));
    return null;
  }
  return program;
}

/** Colours of the descent paths and the minimum's label, drawn on the 2D overlay. */
const TONES = {
  light: {
    casing: "rgba(255,255,255,0.9)",
    path: "#1d1d1f",
    ring: "rgba(255,255,255,0.95)",
    ball: ["#ffffff", "#5b5b60", "#161618"],
    stem: "rgba(29,29,31,0.55)",
    label: "#1d1d1f",
    text: "#ffffff",
  },
  dark: {
    casing: "rgba(0,0,0,0.6)",
    path: "#ffffff",
    ring: "rgba(0,0,0,0.6)",
    ball: ["#ffffff", "#ececf1", "#9d9da8"],
    stem: "rgba(255,255,255,0.65)",
    label: "#f5f5f7",
    text: "#0a0a0b",
  },
};

/* ----------------------------- scene ----------------------------- */

interface Run {
  path: DescentReadout[];
  /** Indices into path worth drawing; steps too short to see are skipped. */
  trail: number[];
  startedAt: number;
  duration: number;
  lead: boolean;
}

interface HeroSceneOptions {
  /** Draw single frames instead of animating. */
  still: boolean;
  dark: boolean;
  onReadout: (r: DescentReadout) => void;
  /** The browser dropped the WebGL context and has recovered: build a new scene at this stage. */
  onRestored: (stage: HeroStage) => void;
}

/**
 * Adds its own canvases to host, so destroy() can release the WebGL context at once.
 * Browsers allow only about 16 at a time, shared with every other 3D chart on the site.
 */
export function createHeroScene(host: HTMLElement, anchor: HTMLElement, opts: HeroSceneOptions): HeroScene | null {
  const canvas = document.createElement("canvas");
  const overlay = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
  const ctx = overlay.getContext("2d");
  if (!gl || !ctx) return null;
  const release = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  const surface = link(gl, SURFACE_VS, SURFACE_FS);
  const points = link(gl, POINT_VS, POINT_FS);
  if (!surface || !points) {
    release();
    return null;
  }
  for (const c of [canvas, overlay]) {
    c.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    host.append(c);
  }

  const attribute = (program: WebGLProgram, name: string, data: Float32Array, size: number) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  };

  // Surface mesh
  const side = GRID + 1;
  const verts = new Float32Array(side * side * 4);
  const grads = new Float32Array(side * side * 2);
  const index = new Uint16Array(GRID * GRID * 6);
  for (let j = 0, v = 0; j < side; j++) {
    for (let i = 0; i < side; i++, v++) {
      const x = (i / GRID - 0.5) * 2 * R;
      const y = (j / GRID - 0.5) * 2 * R;
      verts.set([x, y, f(x, y), 0], v * 4);
      grads.set(gradient(x, y), v * 2);
    }
  }
  for (let j = 0, k = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++, k += 6) {
      const a = j * side + i;
      index.set([a, a + 1, a + side, a + 1, a + side + 1, a + side], k);
    }
  }
  const surfaceVao = gl.createVertexArray();
  gl.bindVertexArray(surfaceVao);
  attribute(surface, "aData", verts, 4);
  attribute(surface, "aGrad", grads, 2);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);

  // Points: a grid position on the surface plus a position in the data cloud
  const rand = rng(7);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(TAU * rand());
  const clusters = [
    { c: [-1.35, -0.5, 0.35], s: [0.62, 0.5, 0.34] },
    { c: [1.45, -0.35, 0.75], s: [0.5, 0.6, 0.4] },
    { c: [0.15, 1.35, -0.15], s: [0.85, 0.42, 0.3] },
  ];
  const count = POINT_COUNT;
  const targets = new Float32Array(count * 4);
  const cloud = new Float32Array(count * 4);
  const slopes = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = (((i % PTS) + 0.5) / PTS - 0.5) * 2 * R;
    const y = ((Math.floor(i / PTS) + 0.5) / PTS - 0.5) * 2 * R;
    targets.set([x, y, f(x, y), rand()], i * 4);
    slopes.set(gradient(x, y), i * 2);
    const k = Math.floor(rand() * 3);
    const { c, s } = clusters[k];
    cloud.set([c[0] + gauss() * s[0], c[1] + gauss() * s[1], c[2] + gauss() * s[2], k], i * 4);
  }
  const pointVao = gl.createVertexArray();
  gl.bindVertexArray(pointVao);
  attribute(points, "aData", targets, 4);
  attribute(points, "aCloud", cloud, 4);
  attribute(points, "aGrad", slopes, 2);

  const uniforms = (program: WebGLProgram, names: string[]) =>
    Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(program, n)]));
  const su = uniforms(surface, ["uM", "uReveal", "uContour", "uEye", "uHover", "uFade", "uDark"]);
  const pu = uniforms(points, ["uM", "uEye", "uMorph", "uTime", "uSize", "uAlpha", "uFade", "uDark"]);

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);

  /* state */
  const still = opts.still;
  let dark = opts.dark;
  const starts: [number, number][] = [[0.75, -0.35], [-0.35, 0.95], [-1.0, -1.05], [0.95, 0.35]];
  const minimum = descend(0.2, -1.5).at(-1)!;
  let stage: HeroStage = 0;
  let morph = 0;
  let reveal = 0;
  let contour = 0;
  let runs: Run[] = [];
  let W = 1;
  let H = 1;
  let dpr = 1;
  let matrix = new Float32Array(16);
  let eye: Vec3 = [0, -9, 5];
  let fade: [number, number] = [-2, -1];
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let hover: [number, number] = [99, 99];
  let frame = 0;
  let visible = true;
  let last = 0;
  let clock = 0;

  const camera = () => {
    const box = canvas.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    const scrolled = still ? 0 : Math.min(Math.max(-box.top / H, 0), 1);
    const yaw = -0.42 + (still ? 0 : Math.sin(clock * 0.16) * 0.2) + pointer.x * 0.22;
    const pitch = 0.68 + pointer.y * 0.1 + scrolled * 0.5;
    const dist = 10;
    eye = [dist * Math.cos(pitch) * Math.sin(yaw), -dist * Math.cos(pitch) * Math.cos(yaw), dist * Math.sin(pitch)];
    const back = unit(eye);
    const right = unit(cross([0, 0, 1], back));
    const up = cross(back, right);
    // Fit the surface inside the anchor element rather than the canvas
    const scale = Math.min(a.width * 1.67, a.height * 2.3);
    const sx = (2 * scale) / W;
    const sy = (2 * scale) / H;
    const cx = ((a.left + a.width / 2 - box.left) / W) * 2 - 1;
    const cy = 1 - ((a.top + a.height / 2 - box.top) / H) * 2;
    const near = 4;
    const far = 18;
    const A = (far + near) / (far - near);
    const B = (-2 * far * near) / (far - near);
    // clip = projection * view, with w = distance in front of the eye
    const w = [-back[0], -back[1], -back[2], dot(back, eye)];
    const m = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      const rx = c < 3 ? right[c] : -dot(right, eye);
      const ry = c < 3 ? up[c] : -dot(up, eye);
      m[c * 4] = rx * sx + cx * w[c];
      m[c * 4 + 1] = ry * sy + cy * w[c];
      m[c * 4 + 2] = A * w[c] + (c === 3 ? B : 0);
      m[c * 4 + 3] = w[c];
    }
    matrix = m;
    // Beside the text, stray points fade out before they reach it. Stacked, there is nothing to avoid.
    const left = a.left - box.left;
    fade = left > W * 0.2 ? [left * dpr, (left + a.width * 0.12) * dpr] : [-2, -1];
    return scale;
  };

  const project = (x: number, y: number, z: number): [number, number] => {
    const m = matrix;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    const px = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    const py = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    return [((px + 1) / 2) * W, ((1 - py) / 2) * H];
  };

  /** March towards the eye: is any part of the surface in the way? */
  const hidden = (x: number, y: number, z: number) => {
    const d = unit([eye[0] - x, eye[1] - y, eye[2] - z]);
    for (let i = 1; i <= 14; i++) {
      const t = i * 0.2;
      if (f(x + d[0] * t, y + d[1] * t) * Z > z + d[2] * t + 0.02) return true;
    }
    return false;
  };

  const pick = (px: number, py: number): [number, number] | null => {
    let best = 26 * 26;
    let hit: [number, number] | null = null;
    for (let v = 0; v < verts.length; v += 8) {
      const x = verts[v];
      const y = verts[v + 1];
      if (Math.hypot(x, y) > EDGE) continue;
      const [sx, sy] = project(x, y, verts[v + 2] * Z);
      const d = (sx - px) ** 2 + (sy - py) ** 2;
      if (d < best && !hidden(x, y, verts[v + 2] * Z)) {
        best = d;
        hit = [x, y];
      }
    }
    return hit;
  };

  const launch = (x: number, y: number, delay: number, lead: boolean): Run => {
    const path = descend(x, y);
    const trail = [0];
    path.forEach((p, i) => {
      const prev = path[trail[trail.length - 1]];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) > 0.045) trail.push(i);
    });
    return { path, trail, startedAt: clock + delay, duration: Math.min(1.4 + path.length * 0.012, 3.6), lead };
  };

  const progress = (run: Run) => {
    if (still) return run.path.length - 1;
    const t = Math.min(Math.max((clock - run.startedAt) / run.duration, 0), 1);
    return t * t * (3 - 2 * t) * (run.path.length - 1);
  };

  const drawPaths = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (contour < 0.02) return;
    const tone = dark ? TONES.dark : TONES.light;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (const run of runs) {
      if (!still && clock < run.startedAt) continue;
      const at = progress(run);
      const end = Math.floor(at);
      const pts = [...run.trail.filter((i) => i < end), end].map((i) => {
        const p = run.path[i];
        const z = p.f * Z + 0.03;
        return { s: project(p.x, p.y, z), hide: hidden(p.x, p.y, z) };
      });
      // One stroke per visible or hidden stretch: casing first, then ink
      for (const pass of [0, 1]) {
        ctx.strokeStyle = pass ? tone.path : tone.casing;
        ctx.lineWidth = pass ? (run.lead ? 2.4 : 1.6) : run.lead ? 6 : 4.4;
        for (let i = 1; i < pts.length; ) {
          const { hide } = pts[i];
          ctx.globalAlpha = contour * (hide ? 0.12 : 1);
          ctx.beginPath();
          ctx.moveTo(...pts[i - 1].s);
          for (; i < pts.length && pts[i].hide === hide; i++) ctx.lineTo(...pts[i].s);
          ctx.stroke();
        }
      }
      const head = pts[pts.length - 1];
      ctx.globalAlpha = contour * (head.hide ? 0.25 : 1);
      const [hx, hy] = head.s;
      const size = run.lead ? 7.5 : 5.5;
      const ball = ctx.createRadialGradient(hx - size * 0.35, hy - size * 0.4, 0.5, hx, hy, size);
      ball.addColorStop(0, tone.ball[0]);
      ball.addColorStop(0.35, tone.ball[1]);
      ball.addColorStop(1, tone.ball[2]);
      ctx.beginPath();
      ctx.arc(hx, hy, size + 2, 0, TAU);
      ctx.fillStyle = tone.ring;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(hx, hy, size, 0, TAU);
      ctx.fillStyle = ball;
      ctx.fill();
      if (run.lead) opts.onReadout(run.path[end]);
    }

    // Label the global minimum once a run has actually arrived there
    const arrived = runs.some((run) => {
      const tip = run.path[run.path.length - 1];
      return progress(run) >= run.path.length - 1.01 && Math.hypot(tip.x - minimum.x, tip.y - minimum.y) < 0.05;
    });
    if (arrived) {
      const [mx, my] = project(minimum.x, minimum.y, minimum.f * Z);
      const text = `min f = ${minimum.f.toFixed(3).replace("-", "\u2212")}`;
      ctx.globalAlpha = contour;
      ctx.font = '500 12px "JetBrains Mono", ui-monospace, monospace';
      const tw = ctx.measureText(text).width + 22;
      const ly = my - 46;
      ctx.strokeStyle = tone.stem;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mx, my - 11);
      ctx.lineTo(mx, ly + 13);
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(mx - tw / 2, ly - 13, tw, 26, 13);
      ctx.fillStyle = tone.label;
      ctx.fill();
      ctx.fillStyle = tone.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, mx, ly + 0.5);
    }
    ctx.globalAlpha = 1;
  };

  const draw = () => {
    const scale = camera();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (reveal > 0.001) {
      gl.useProgram(surface);
      gl.bindVertexArray(surfaceVao);
      gl.uniformMatrix4fv(su.uM, false, matrix);
      gl.uniform1f(su.uReveal, reveal);
      gl.uniform1f(su.uContour, contour);
      gl.uniform3f(su.uEye, ...eye);
      gl.uniform2f(su.uHover, ...hover);
      gl.uniform2f(su.uFade, ...fade);
      gl.uniform1f(su.uDark, dark ? 1 : 0);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
    }
    const alpha = 1 - 0.85 * contour;
    gl.useProgram(points);
    gl.bindVertexArray(pointVao);
    gl.uniformMatrix4fv(pu.uM, false, matrix);
    gl.uniform3f(pu.uEye, ...eye);
    gl.uniform1f(pu.uMorph, morph);
    gl.uniform1f(pu.uTime, clock);
    gl.uniform1f(pu.uSize, Math.max(scale * 0.034, 24) * dpr);
    gl.uniform1f(pu.uAlpha, alpha);
    gl.uniform2f(pu.uFade, ...fade);
    gl.uniform1f(pu.uDark, dark ? 1 : 0);
    if (dark) gl.blendFunc(gl.ONE, gl.ONE); // on black the points add up as light
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.depthMask(true);
    drawPaths();
  };

  const toward = (v: number, target: number, step: number) =>
    v < target ? Math.min(v + step, target) : Math.max(v - step, target);

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.12); // capped so a pause never makes the scene jump
    last = now;
    clock += dt;
    morph = toward(morph, stage > 0 ? 1 : 0, dt / 2);
    reveal = toward(reveal, stage > 0 && morph > 0.55 ? 1 : 0, dt / (stage > 0 ? 1.5 : 0.6));
    contour = toward(contour, stage === 2 && reveal > 0.8 ? 1 : 0, dt / 0.6);
    pointer.x += (pointer.tx - pointer.x) * Math.min(dt * 4, 1);
    pointer.y += (pointer.ty - pointer.y) * Math.min(dt * 4, 1);
    draw();
  };

  const play = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (still) draw();
    else if (visible && !document.hidden) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };

  const resize = () => {
    W = canvas.clientWidth || 1;
    H = canvas.clientHeight || 1;
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    for (const c of [canvas, overlay]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    draw();
  };

  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);
  sizes.observe(anchor);
  const sight = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    play();
  });
  sight.observe(canvas);
  document.addEventListener("visibilitychange", play);
  const lost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(frame);
  };
  const restored = () => opts.onRestored(stage);
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);

  return {
    setStage(next) {
      const wait = Math.max(0, (1 - morph) * 2 + (1 - reveal) * 1.3) + 0.3;
      stage = next;
      if (next === 2) runs = starts.map(([x, y], i) => launch(x, y, wait + i * 0.22, i === 0));
      if (still) {
        morph = reveal = next > 0 ? 1 : 0;
        contour = next === 2 ? 1 : 0;
        draw();
      }
    },
    setPointer(nx, ny) {
      if (still) return;
      pointer.tx = nx;
      pointer.ty = ny;
      hover = (reveal === 1 && pick(((nx + 1) / 2) * W, ((ny + 1) / 2) * H)) || [99, 99];
    },
    dropAt(px, py) {
      if (reveal < 1) return false;
      const hit = pick(px, py);
      if (!hit) return false;
      stage = 2;
      runs = [...runs.map((r) => ({ ...r, lead: false })).slice(-7), launch(hit[0], hit[1], 0, true)];
      if (still) {
        contour = 1;
        draw();
      }
      return true;
    },
    setDark(next) {
      dark = next;
      if (still) draw();
    },
    destroy() {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      sight.disconnect();
      document.removeEventListener("visibilitychange", play);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      canvas.remove();
      overlay.remove();
      release();
    },
  };
}
