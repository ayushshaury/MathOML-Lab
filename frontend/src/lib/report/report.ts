/**
 * Makes the PDF report. One worker writes the story, this page draws the user's charts, and a second worker sets the
 * pages. The table never leaves the browser: only the typesetter itself is downloaded.
 */
import type { Data, Layout } from "plotly.js-dist-min";
import { viewKey, type View } from "@/components/eda/builder";
import { chartSpec, fitted, FRESH, missingFor, type PlotlyChartConfig, type Spec } from "@/components/eda/charts";
import { dress, lookOf } from "@/components/eda/plot";
import { generateAutomatedInsights, profileDataset, type DataInsight, type DataRow, type DatasetProfile } from "@/lib/math/eda-engine";
import type { Done, Table } from "@/lib/math/eda-recipe";
import { PRINT_INK } from "@/lib/theme";
import { shortNames } from "./names";
import type { Picture, Story, StoryInput } from "./story";
import type { Order } from "./typeset.worker";

export interface ReportInput {
  profile: DatasetProfile;
  insights: DataInsight[];
  rows: DataRow[];
  /** the chart in the builder, once the user has chosen one */
  chart: PlotlyChartConfig | null;
  pins: PlotlyChartConfig[];
  /** how the user left that chart: zoomed in, or turned */
  view: View | null;
  done: Done[];
  original: Table;
  source: string;
}

type Loose = Record<string, unknown>;
type Plotly = typeof import("plotly.js-dist-min") & { Snapshot?: { toSVG: (el: HTMLElement, format: "svg") => string } };
type Drawing = Picture & { bytes: Uint8Array };

/** A problem that the user can do something about */
export class ReportError extends Error { name = "ReportError"; }

/** Sends a worker some work, and passes on what it says on the way */
function ask<T>(worker: Worker, work: unknown, moved: Transferable[] = [], along: (news: { stage?: string; loaded?: number }) => void = () => {}): Promise<T> {
  return new Promise((done, fail) => {
    worker.onmessage = ({ data }: MessageEvent<{ ok?: T; error?: string; stage?: string; loaded?: number }>) => {
      if ("ok" in data) done(data.ok as T);
      else if ("error" in data) fail(new Error(data.error));
      else along(data);
    };
    worker.onerror = (e) => fail(new Error(e.message || "The worker stopped"));
    worker.postMessage(work, moved);
  });
}

/* ------------------------------------------------------------------ */
/* Charts                                                              */
/* ------------------------------------------------------------------ */

/** At this width, the letters of a chart are as large as the small print around it */
const WIDE = 680;

interface Axis { c2p: (v: number) => number; _offset: number }
type Drawn = HTMLDivElement & { calcdata: { x: number[]; y: number[]; trace: { type: string; xaxis: string; yaxis: string; xgap?: number; ygap?: number } }[][]; _fullLayout: Record<string, Axis> };

/** The dots of a picture inside an SVG, on a canvas of its own */
async function dotsOf(image: Element) {
  const painted = new Image();
  painted.src = (image.getAttribute("href") ?? image.getAttribute("xlink:href"))!;
  await painted.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: painted.naturalWidth, height: painted.naturalHeight });
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(painted, 0, 0);
  return { canvas, pen, dots: pen.getImageData(0, 0, canvas.width, canvas.height) };
}

/** Plotly paints a heat map at the sharpness of a screen. This draws each of its cells as a rectangle instead, and gives labels that lie on lines a white edge. */
async function sharpen(svg: string, el: Drawn): Promise<string> {
  const page = new DOMParser().parseFromString(svg, "image/svg+xml");
  const images = [...page.querySelectorAll(".hm image")];
  const labels = [...page.querySelectorAll(".parcoords .axis text")];
  const maps = el.calcdata.map((c) => c[0]).filter((c) => c.trace.type === "heatmap");
  const scenes = [...page.querySelectorAll(".glimages image")];
  if (!images.length && !labels.length && !scenes.length) return svg;
  // A PDF viewer blends neighbouring dots. Empty ones are black unless they are told to be white, and would give every line a grey edge.
  for (const scene of scenes) {
    const { canvas, pen, dots } = await dotsOf(scene);
    const each = new Uint32Array(dots.data.buffer);
    for (let i = 0; i < each.length; i++) if (each[i] === 0) each[i] = 0x01ffffff;
    pen.putImageData(dots, 0, 0);
    scene.removeAttribute("xlink:href");
    scene.setAttribute("href", canvas.toDataURL("image/png"));
  }
  for (const label of labels) {
    const edge = label.cloneNode(true) as SVGTextElement;
    edge.setAttribute("style", `${label.getAttribute("style") ?? ""}; fill: #fff; stroke: #fff; stroke-width: 3px; stroke-linejoin: round; text-shadow: none`);
    label.before(edge);
  }
  if (images.length !== maps.length) throw new Error("Heat maps don't match");
  for (const [i, image] of images.entries()) {
    const { x, y, trace } = maps[i];
    const [ax, ay] = [trace.xaxis, trace.yaxis].map((a) => el._fullLayout[`${a[0]}axis${a.slice(1)}`]);
    const [px, py] = [x.map((v) => ax.c2p(v)), y.map((v) => ay.c2p(v))];
    const [left, top] = [Math.min(px[0], px[px.length - 1]), Math.min(py[0], py[py.length - 1])];
    const [wide, high] = [Math.abs(px[px.length - 1] - px[0]), Math.abs(py[py.length - 1] - py[0])];
    const { canvas, dots: { data: colors } } = await dotsOf(image);
    const cells = page.createElementNS("http://www.w3.org/2000/svg", "g");
    for (let r = 0; r < py.length - 1; r++) for (let c = 0; c < px.length - 1; c++) {
      const [x0, x1, y0, y1] = [Math.min(px[c], px[c + 1]), Math.max(px[c], px[c + 1]), Math.min(py[r], py[r + 1]), Math.max(py[r], py[r + 1])];
      const at = 4 * (Math.min(Math.floor((((y0 + y1) / 2 - top) / high) * canvas.height), canvas.height - 1) * canvas.width + Math.min(Math.floor((((x0 + x1) / 2 - left) / wide) * canvas.width), canvas.width - 1));
      if (!colors[at + 3]) continue;
      const cell = page.createElementNS("http://www.w3.org/2000/svg", "rect");
      const [gx, gy] = [trace.xgap ?? 0, trace.ygap ?? 0];
      for (const [k, v] of Object.entries({ x: x0 + gx / 2, y: y0 + gy / 2, width: Math.max(x1 - x0 - gx, 0.1), height: Math.max(y1 - y0 - gy, 0.1) })) cell.setAttribute(k, v.toFixed(2));
      cell.setAttribute("fill", `rgb(${colors[at]},${colors[at + 1]},${colors[at + 2]})`);
      if (colors[at + 3] < 255) cell.setAttribute("fill-opacity", (colors[at + 3] / 255).toFixed(3));
      cells.append(cell);
    }
    image.replaceWith(cells);
  }
  return new XMLSerializer().serializeToString(page);
}

/** A 3D scene is printed as a picture, where thin lines and small letters come out paler than the print around them */
function inked(layout: Loose): Loose {
  const scene = layout.scene as Record<string, Loose> | undefined;
  if (!scene) return layout;
  const axis = (a: Loose) => ({ ...a, gridcolor: "#d9dde4", linecolor: "#c3c8d1", zerolinecolor: "#c3c8d1", tickfont: { ...(a.tickfont as object), color: "#3f3f46" }, title: { ...(a.title as object), font: { size: 11, color: "#27272a" } } });
  return { ...layout, scene: { ...scene, ...Object.fromEntries(["xaxis", "yaxis", "zaxis"].map((a) => [a, axis(scene[a])])) } };
}

/** A chart as lines and letters, sharp at any size. Only what WebGL paints, such as a 3D scene, stays a picture, at a little over 300 dots per inch. */
export async function draw(plotly: Plotly, spec: Spec & { title: string }, layout: Loose, file: string, height = 400): Promise<Drawing | null> {
  const size = { width: WIDE, height };
  const box = document.createElement("div");
  Object.assign(box.style, { position: "fixed", left: "-9999px", top: "0", width: `${size.width}px`, height: `${size.height}px` });
  document.body.append(box);
  // A few thousand dots are quick to draw as circles. More would make the file slow to open.
  const dots = spec.data.reduce((n, t) => n + ((t as { x?: ArrayLike<unknown> }).x?.length ?? 0), 0);
  // Parallel lines are always one dot of the screen wide, so a finer picture would make them thinner
  const fine = spec.data.some((t) => t.type === "parcoords") ? 2 : 3;
  const data = spec.data.map((t) => {
    // Nobody can filter on paper, and the layer for filtered lines leaves grey specks
    if (t.type === "parcoords") return { ...t, unselected: { line: { opacity: 0 } } } as Data;
    return t.type === "scattergl" && dots <= 2500 ? ({ ...t, type: "scatter" } as Data) : t;
  });
  try {
    // Static 3D charts would all share one WebGL view that is never renewed, should the browser take it away
    await plotly.newPlot(box, data, { ...inked(layout), ...size, paper_bgcolor: "rgba(0,0,0,0)" } as Partial<Layout>, { staticPlot: !spec.is3D, displayModeBar: false, plotGlPixelRatio: fine });
    const text = { title: spec.title, note: [spec.note, spec.warning].filter(Boolean).map((t) => t!.replace(/([^.])$/, "$1.")).join(" ") };
    try {
      const raw = plotly.Snapshot!.toSVG(box, "svg");
      box.style.display = "none"; // Plotly leaves addresses in it that the browser would try to load
      const svg = await sharpen(raw, box as unknown as Drawn);
      return { ...text, file: `${file}.svg`, bytes: new TextEncoder().encode(svg) };
    } catch {
      const url = await plotly.toImage(box, { format: "png", ...size, scale: 4 });
      return { ...text, file: `${file}.png`, bytes: new Uint8Array(await (await fetch(url)).arrayBuffer()) };
    }
  } catch {
    return null;
  } finally {
    // A page may have 16 WebGL views, and past that the browser takes the oldest away, even from a chart on the screen
    const views = [...box.querySelectorAll("canvas")].map((c) => c.getContext("webgl") ?? c.getContext("webgl2"));
    plotly.purge(box);
    for (const v of views) v?.getExtension("WEBGL_lose_context")?.loseContext();
    box.remove();
  }
}

/** The charts the user has built or pinned, each once */
async function drawOwn(plotly: Plotly, { profile, rows, chart, pins, view }: ReportInput): Promise<Drawing[]> {
  const look = lookOf(PRINT_INK);
  const built = chart && fitted(chart, profile);
  const found: { spec: Spec & { title: string }; layout: Loose }[] = [];
  const printed = new Set<string>();
  for (const c of [...(built ? [built] : []), ...pins.map((p) => fitted(p, profile))]) {
    if (missingFor(c.chartType, profile)) continue;
    const spec = chartSpec(rows, profile, c, look);
    // The open chart is often pinned as well
    const same = JSON.stringify(spec.data);
    if (!spec.data.length || printed.has(same)) continue;
    printed.add(same);
    const layout = dress(spec.layout as Loose, look, spec.data as Loose[]);
    if (c === built && view?.of === viewKey(c)) {
      for (const [axis, range] of Object.entries(view.ranges)) if (range && layout[axis]) layout[axis] = { ...(layout[axis] as object), range, autorange: false };
      if (view.camera && layout.scene) layout.scene = { ...(layout.scene as object), camera: view.camera };
    }
    found.push({ spec, layout });
  }
  // Every page holds two charts. An odd one comes first, and large.
  const odd = found.length % 2;
  const drawings: Drawing[] = [];
  for (const [i, { spec, layout }] of found.entries()) {
    const d = await draw(plotly, spec, layout, `chart-${i + 1}`, odd && !i ? (spec.is3D ? 620 : 560) : !odd && i < 2 ? 340 : 400);
    if (d) drawings.push(d);
  }
  return drawings;
}

/** From pale blue to violet, as on the cover */
const LAND: [number, string][] = [[0, "#d6e6fb"], [0.35, "#6aaef2"], [0.65, "#0071e3"], [1, "#7c3aed"]];

/** The main number as a landscape over two others, or as dots where those have too few different values */
async function drawSpace(plotly: Plotly, { profile, rows }: ReportInput, { x, y, main, rises }: NonNullable<Story["space"]>): Promise<Drawing | null> {
  const look = lookOf(PRINT_INK);
  const config = { ...FRESH, xCol: x, yCol: y, zCol: main, trim: true, trend: "none" as const };
  for (const chartType of ["surface", "scatter3d"] as const) {
    const spec = chartSpec(rows, profile, fitted({ ...config, chartType, colorCol: main }, profile), look);
    if (!spec.data.length) continue;
    const layout = dress(spec.layout as Loose, look, spec.data as Loose[]);
    // The height says what the colour does, so there is no need for a colour bar
    const data = spec.data.map((t) => ({ ...t, showscale: false, ...(t.type === "surface" && { colorscale: LAND, contours: { z: { show: true, color: "rgba(255,255,255,0.6)", width: 2, usecolormap: false, project: { z: false } } } }) })) as Data[];
    // Seen from the lowest corner, the slope faces the reader
    const scene = { ...(layout.scene as object), aspectmode: "manual", aspectratio: { x: 1.3, y: 1.3, z: 0.72 }, camera: { eye: { x: rises[0] ? -1.62 : 1.62, y: rises[1] ? -1.4 : 1.4, z: 0.95 }, center: { x: 0, y: 0, z: -0.1 } } };
    return draw(plotly, { ...spec, data }, { ...layout, scene, margin: { l: 0, r: 0, t: 0, b: 0 } }, "space", 470);
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* The report                                                          */
/* ------------------------------------------------------------------ */

/** The typesetter stays ready for the next report. It is let go after a few minutes without one, and when it breaks. */
interface Press { worker: Worker; ready: Promise<true>; /** hears how far the download is */ told: (percent: number) => void }
let press: Press | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
function closePress() {
  press?.worker.terminate();
  press = null;
}
function openPress(): Press {
  clearTimeout(idle);
  if (press) return press;
  const worker = new Worker(new URL("./typeset.worker.ts", import.meta.url), { type: "module" });
  const opened: Press = {
    worker, told: () => {},
    ready: ask<true>(worker, { home: window.location.origin } satisfies Order, [], ({ loaded }) => loaded && opened.told(loaded))
      .catch((e: Error) => { console.error("Typesetter", e); throw new ReportError("The typesetter could not be downloaded. Check your connection and try again."); }),
  };
  opened.ready.catch(() => {});
  return (press = opened);
}

/** The same table with short column names, if some are too long for a heading */
function shorten(input: ReportInput): ReportInput & { full: Record<string, string> } {
  const { profile, chart, pins, view, done, original } = input;
  const short = shortNames(profile.columns.map((c) => c.name));
  const full = Object.fromEntries([...short].map(([long, name]) => [name, long]));
  if (!short.size) return { ...input, full };
  const say = (name: string) => short.get(name) ?? name;
  const inText = (text: string) => [...short].reduce((t, [long, name]) => t.replaceAll(long, name), text);
  const inChart = (c: PlotlyChartConfig): PlotlyChartConfig => JSON.parse(JSON.stringify(c), (_, v) => (typeof v === "string" ? say(v) : v));
  const rows = input.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [say(k), v])) as DataRow);
  const renamed = profileDataset(profile.name, profile.columns.map((c) => say(c.name)), rows, Object.fromEntries(profile.columns.map((c) => [say(c.name), c.type])));
  return {
    ...input, full, rows, profile: renamed, insights: generateAutomatedInsights(renamed), chart: chart && inChart(chart), pins: pins.map(inChart),
    view: view && { ...view, of: inText(view.of) }, done: done.map((d) => ({ ...d, description: inText(d.description) })), original: { ...original, headers: original.headers.map(say) },
  };
}

/** Writing that none of the report's fonts has */
const UNKNOWN = /[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Devanagari}\p{Script=Common}\p{Script=Inherited}]|\p{Emoji_Presentation}/gu;

export async function makeReport(given: ReportInput, onStage: (text: string) => void): Promise<{ pdf: Blob; /** letters that could not be printed */ missing: string[] }> {
  const input = shorten(given);
  const { profile, insights, rows, done, original, source, full } = input;
  const writer = new Worker(new URL("./story.worker.ts", import.meta.url), { type: "module" });
  const typesetter = openPress();
  try {
    let waiting = false;
    typesetter.told = (loaded) => waiting && onStage(`Fetching the typesetter: ${loaded}%. Your browser keeps it for next time.`);
    const brief: StoryInput = {
      profile, insights, rows, source, full,
      steps: done.map((d) => ({ text: d.description, rows: d.table.rows.length, error: d.error, adds: d.step.action.type === "add_column" || d.step.action.type === "formula" })),
      before: { rows: original.rows.length, headers: original.headers },
    };
    const [story, plotly] = await Promise.all([ask<Story>(writer, brief, [], ({ stage }) => stage && onStage(stage)), import("plotly.js-dist-min")]);
    writer.terminate();

    onStage("Drawing the charts");
    const drawings = await drawOwn(plotly, input);
    if (drawings.length) story.gallery = { name: "Your charts", title: "Your charts", text: "The charts you built and pinned in the studio.", items: drawings.map(({ title, note, file }) => ({ title, note, file })) };
    const land = story.space && (await drawSpace(plotly, input, story.space));
    if (land) {
      story.space!.file = land.file;
      story.space!.note = land.note;
      drawings.push(land);
    }

    onStage("Setting the pages");
    // From the second report on, the typesetter is there at once
    const late = setTimeout(() => (waiting = true), 800);
    await typesetter.ready;
    clearTimeout(late);
    if (waiting) onStage("Setting the pages");
    const text = JSON.stringify(story);
    const pictures = drawings.map(({ file, bytes }) => ({ file, bytes }));
    const pdf = await ask<Uint8Array<ArrayBuffer>>(typesetter.worker, { story: text, pictures } satisfies Order, pictures.map((p) => p.bytes.buffer as ArrayBuffer));
    return { pdf: new Blob([pdf], { type: "application/pdf" }), missing: [...new Set(text.match(UNKNOWN) ?? [])] };
  } catch (e) {
    closePress();
    throw e;
  } finally {
    writer.terminate();
    idle = setTimeout(closePress, 5 * 60_000);
  }
}
