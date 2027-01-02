/**
 * Makes the PDF report. One worker writes the story, this page draws the user's charts, and a second worker sets the
 * pages. The table never leaves the browser: only the typesetter itself is downloaded.
 */
import type { Data, Layout } from "plotly.js-dist-min";
import { viewKey, type View } from "@/components/eda/builder";
import { chartSpec, fitted, FRESH, missingFor, type PlotlyChartConfig, type Spec } from "@/components/eda/charts";
import { dress, lookOf } from "@/components/eda/plot";
import type { DataInsight, DataRow, DatasetProfile } from "@/lib/math/eda-engine";
import type { Done, Table } from "@/lib/math/eda-recipe";
import { PRINT_INK } from "@/lib/theme";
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
type Plotly = typeof import("plotly.js-dist-min");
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

/** Plotly paints a heat map at the sharpness of a screen. This draws each of its cells as a rectangle instead, and gives labels that lie on lines a white edge. */
async function sharpen(svg: string, el: Drawn): Promise<string> {
  const page = new DOMParser().parseFromString(svg, "image/svg+xml");
  const images = [...page.querySelectorAll(".hm image")];
  const labels = [...page.querySelectorAll(".parcoords .axis text")];
  const maps = el.calcdata.map((c) => c[0]).filter((c) => c.trace.type === "heatmap");
  if (!images.length && !labels.length) return svg;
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
    const painted = new Image();
    painted.src = (image.getAttribute("href") ?? image.getAttribute("xlink:href"))!;
    await painted.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: painted.naturalWidth, height: painted.naturalHeight });
    const pen = canvas.getContext("2d", { willReadFrequently: true })!;
    pen.drawImage(painted, 0, 0);
    const colors = pen.getImageData(0, 0, canvas.width, canvas.height).data;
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

/** A chart as lines and letters, sharp at any size. Only what WebGL paints, such as a 3D scene, stays a picture, at a little over 300 dots per inch. */
export async function draw(plotly: Plotly, spec: Spec & { title: string }, layout: Loose, file: string): Promise<Drawing | null> {
  const size = { width: WIDE, height: spec.is3D ? 470 : 384 };
  const box = document.createElement("div");
  Object.assign(box.style, { position: "fixed", left: "-9999px", top: "0", width: `${size.width}px`, height: `${size.height}px` });
  document.body.append(box);
  // A few thousand dots are quick to draw as circles. More would make the file slow to open.
  const dots = spec.data.reduce((n, t) => n + ((t as { x?: ArrayLike<unknown> }).x?.length ?? 0), 0);
  // Parallel lines are always one dot of the screen wide, so a finer picture would make them thinner
  const fine = spec.data.some((t) => t.type === "parcoords") ? 2 : 3;
  const data = dots <= 2500 ? spec.data.map((t) => (t.type === "scattergl" ? ({ ...t, type: "scatter" } as Data) : t)) : spec.data;
  try {
    await plotly.newPlot(box, data, { ...layout, ...size, paper_bgcolor: "rgba(0,0,0,0)" } as Partial<Layout>, { staticPlot: true, plotGlPixelRatio: fine });
    const text = { title: spec.title, note: [spec.note, spec.warning].filter(Boolean).map((t) => t!.replace(/([^.])$/, "$1.")).join(" ") };
    try {
      const url = await plotly.toImage(box, { format: "svg", ...size });
      const svg = await sharpen(decodeURIComponent(url.slice(url.indexOf(",") + 1)), box as unknown as Drawn);
      return { ...text, file: `${file}.svg`, bytes: new TextEncoder().encode(svg) };
    } catch {
      const url = await plotly.toImage(box, { format: "png", ...size, scale: 4 });
      return { ...text, file: `${file}.png`, bytes: new Uint8Array(await (await fetch(url)).arrayBuffer()) };
    }
  } catch {
    return null;
  } finally {
    plotly.purge(box);
    box.remove();
  }
}

/** The charts the user has built or pinned, each once */
async function drawOwn(plotly: Plotly, { profile, rows, chart, pins, view }: ReportInput): Promise<Drawing[]> {
  const look = lookOf(PRINT_INK);
  const built = chart && fitted(chart, profile);
  const drawings: Drawing[] = [];
  const printed = new Set<string>();
  for (const c of [...(built ? [built] : []), ...pins.map((p) => fitted(p, profile))]) {
    if (missingFor(c.chartType, profile)) continue;
    const spec = chartSpec(rows, profile, c, look);
    // The open chart is often pinned as well
    const same = JSON.stringify(spec.data);
    if (!spec.data.length || printed.has(same)) continue;
    printed.add(same);
    const layout = dress(spec.layout as Loose, look);
    if (c === built && view?.of === viewKey(c)) {
      for (const [axis, range] of Object.entries(view.ranges)) if (range && layout[axis]) layout[axis] = { ...(layout[axis] as object), range, autorange: false };
      if (view.camera && layout.scene) layout.scene = { ...(layout.scene as object), camera: view.camera };
    }
    const d = await draw(plotly, spec, layout, `chart-${drawings.length + 1}`);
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
    const layout = dress(spec.layout as Loose, look);
    // The height says what the colour does, so there is no need for a colour bar
    const data = spec.data.map((t) => ({ ...t, showscale: false, ...(t.type === "surface" && { colorscale: LAND, contours: { z: { show: true, color: "rgba(255,255,255,0.6)", width: 2, usecolormap: false, project: { z: false } } } }) })) as Data[];
    // Seen from the lowest corner, the slope faces the reader
    const scene = { ...(layout.scene as object), aspectmode: "manual", aspectratio: { x: 1.3, y: 1.3, z: 0.72 }, camera: { eye: { x: rises[0] ? -1.62 : 1.62, y: rises[1] ? -1.4 : 1.4, z: 0.95 }, center: { x: 0, y: 0, z: -0.1 } }, ...Object.fromEntries(["xaxis", "yaxis", "zaxis"].map((a) => [a, { ...((layout.scene as Record<string, object>)[a]), gridcolor: "#e6e9ef", linecolor: "#d5d9e2", zerolinecolor: "#d5d9e2" }])) };
    return draw(plotly, { ...spec, data }, { ...layout, scene, margin: { l: 0, r: 0, t: 0, b: 0 } }, "space");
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

/** Writing that none of the report's fonts has */
const UNKNOWN = /[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Devanagari}\p{Script=Common}\p{Script=Inherited}]|\p{Emoji_Presentation}/gu;

export async function makeReport(input: ReportInput, onStage: (text: string) => void): Promise<{ pdf: Blob; /** letters that could not be printed */ missing: string[] }> {
  const { profile, insights, rows, done, original, source } = input;
  const writer = new Worker(new URL("./story.worker.ts", import.meta.url), { type: "module" });
  const typesetter = openPress();
  try {
    let waiting = false;
    typesetter.told = (loaded) => waiting && onStage(`Fetching the typesetter: ${loaded}%. Your browser keeps it for next time.`);
    const brief: StoryInput = {
      profile, insights, rows, source,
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
