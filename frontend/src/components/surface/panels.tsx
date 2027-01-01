"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Copy, Eraser, Flag, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { MathText } from "@/components/math/MathText";
import { Slider } from "@/components/ui/slider";
import { allPartials } from "@/lib/math/differentiate";
import { readSurface, type Feature, type FeatureKind, type Fn, type Method, type PointFacts, type Surface, type Totals, type Walk } from "@/lib/math/surface";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Thumb } from "./charts";
import { SURFACES, type SurfacePreset } from "./library";
import { cssGradient, PALETTES, stopsFor, type ColorBy, type PaletteId } from "./palettes";
import { num, PanelTitle, Rule, Segments, Toggle } from "./parts";
import { symbol, type Look, type Style } from "./scene";
import type { Detail } from "./SurfaceStudio";

/* ------------------------------------------------------------------ */
/* Surfaces                                                            */
/* ------------------------------------------------------------------ */

const KINDS: { id: SurfacePreset["category"] | "all"; label: string }[] = [
  { id: "all", label: "All" }, { id: "physics", label: "Physics" }, { id: "optimization", label: "Optimization" }, { id: "geometry", label: "Geometry" }, { id: "waves", label: "Waves" }, { id: "topology", label: "Topology" },
];
const READY: { preset: SurfacePreset; f: Fn }[] = SURFACES.flatMap((preset) => {
  const read = readSurface(preset.expr);
  return "error" in read ? [] : [{ preset, f: read.at(read.letters.map(() => 1)) }];
});

export const LibraryPanel = memo(function LibraryPanel({ current, palette, dark, onPick }: { current: string; palette: PaletteId; dark: boolean; onPick: (expr: string) => void }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]["id"]>("all");
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Kind of surface">
        {KINDS.map((k) => (
          <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)} className={cn("cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-all", kind === k.id ? "apple-clay-primary text-primary-foreground" : "glass-pill text-zinc-700")}>{k.label}</button>
        ))}
      </div>
      <ul className="-mx-2 space-y-0.5">
        {READY.filter((r) => kind === "all" || r.preset.category === kind).map(({ preset: s, f }) => {
          const on = s.expr === current;
          return (
            <li key={s.id}>
              <button type="button" aria-pressed={on} onClick={() => onPick(s.expr)} className={cn("flex w-full cursor-pointer gap-3 rounded-2xl p-2 text-left transition-colors", on ? "apple-clay-surface" : "hover:bg-black/[0.035] dark:hover:bg-white/[0.05]", on ? "items-start" : "items-center")}>
                <Thumb f={f} palette={palette} dark={dark} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-zinc-900">{s.name}</span>
                  <span className="mt-0.5 block truncate font-mono text-[11px] text-zinc-500">{s.expr}</span>
                  {on && <span className="mt-1.5 block text-xs leading-relaxed text-zinc-600">{s.mathInsight}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
});

/* ------------------------------------------------------------------ */
/* Look                                                                */
/* ------------------------------------------------------------------ */

const STYLES: { id: Style; label: string }[] = [{ id: "solid", label: "Solid" }, { id: "glass", label: "Glass" }, { id: "wire", label: "Wire" }, { id: "points", label: "Points" }];
const COLOR_BY: { id: ColorBy; label: string }[] = [{ id: "height", label: "Height" }, { id: "slope", label: "Steepness" }, { id: "curvature", label: "Curvature" }];
const DETAILS: { id: Detail; label: string }[] = [{ id: "fast", label: "Fast" }, { id: "fine", label: "Fine" }, { id: "ultra", label: "Ultra" }];

export function Dial({ label, value, shown, ...range }: { label: string; value: number; shown: string; min: number; max: number; step: number; onChange: (v: number) => void }) {
  const { onChange, ...rest } = range;
  return (
    <div className="py-1.5">
      <div className="mb-2 flex justify-between text-[13px] text-zinc-800"><span>{label}</span><span className="font-mono text-xs tabular-nums text-zinc-500">{shown}</span></div>
      <Slider aria-label={label} value={[value]} onValueChange={([v]) => onChange(v)} {...rest} />
    </div>
  );
}

export const LookPanel = memo(function LookPanel({ look, onLook, palette, onPalette, colorBy, onColorBy, detail, onDetail }: {
  look: Look; onLook: (next: Partial<Look>) => void; palette: PaletteId; onPalette: (p: PaletteId) => void; colorBy: ColorBy; onColorBy: (c: ColorBy) => void; detail: Detail; onDetail: (d: Detail) => void;
}) {
  const { dark } = useInk();
  return (
    <>
      <PanelTitle>Style</PanelTitle>
      <Segments label="Style" value={look.style} options={STYLES} onChange={(style) => onLook({ style })} wide />
      <Rule />
      <PanelTitle>Colour shows</PanelTitle>
      <Segments label="Colour shows" value={colorBy} options={COLOR_BY} onChange={onColorBy} wide />
      {colorBy === "curvature" ? (
        <p className="mt-3 text-xs leading-relaxed text-zinc-500">Blue curves like a bowl or a dome. Red curves like a saddle. Grey is flat in at least one direction.</p>
      ) : (
        <div className="mt-3 grid grid-cols-5 gap-2" role="group" aria-label="Colours">
          {PALETTES.map((p) => (
            <button key={p.id} type="button" aria-pressed={palette === p.id} onClick={() => onPalette(p.id)} className="cursor-pointer text-center">
              <span className={cn("block h-8 rounded-[10px] ring-1 ring-black/10 transition-shadow dark:ring-white/15", palette === p.id && "ring-2 ring-brand ring-offset-2 ring-offset-white dark:ring-brand dark:ring-offset-zinc-100")} style={{ background: cssGradient(stopsFor(p.id, "height", dark)) }} />
              <span className={cn("mt-1.5 block text-[10.5px]", palette === p.id ? "font-semibold text-zinc-900" : "text-zinc-500")}>{p.name}</span>
            </button>
          ))}
        </div>
      )}
      <Rule />
      <PanelTitle>Show</PanelTitle>
      <Toggle label="Grid on the surface" on={look.mesh} onChange={(mesh) => onLook({ mesh })} />
      <Toggle label="Lines of equal height" on={look.contours} onChange={(contours) => onLook({ contours })} />
      <Toggle label="Map on the floor" on={look.floor} onChange={(floor) => onLook({ floor })} />
      <Toggle label="Axes and numbers" on={look.axes} onChange={(axes) => onLook({ axes })} />
      <Rule />
      <Dial label="Height of the relief" value={look.relief} shown={`${look.relief.toFixed(2)}×`} min={0.2} max={2} step={0.05} onChange={(relief) => onLook({ relief })} />
      <Dial label="Number of height lines" value={look.bands} shown={`about ${look.bands}`} min={4} max={30} step={1} onChange={(bands) => onLook({ bands })} />
      <Rule />
      <PanelTitle>Detail</PanelTitle>
      <Segments label="Detail" value={detail} options={DETAILS} onChange={onDetail} wide />
    </>
  );
});

/* ------------------------------------------------------------------ */
/* Analyse                                                             */
/* ------------------------------------------------------------------ */

const KIND_NAME: Record<FeatureKind, [string, string]> = { max: ["Peak", "Peaks"], min: ["Low point", "Low points"], saddle: ["Saddle", "Saddles"], flat: ["Flat spot", "Flat spots"] };

function KindMark({ kind }: { kind: FeatureKind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { dark } = useInk();
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, 36, 36);
    symbol(c, 18, 18, kind, 10, dark);
  }, [kind, dark]);
  return <canvas ref={ref} width={36} height={36} aria-hidden className="h-[18px] w-[18px] shrink-0" />;
}

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-zinc-500">{label}</dt>
      <dd className="brand-wordmark mt-0.5 truncate text-lg font-bold tabular-nums tracking-[-0.025em] text-zinc-900">{value}</dd>
      {note && <dd className="text-[11px] text-zinc-500">{note}</dd>}
    </div>
  );
}

const COMPASS = ["+x", "+x and +y", "+y", "−x and +y", "−x", "−x and −y", "−y", "+x and −y"];

export const AnalysePanel = memo(function AnalysePanel(p: {
  surface: Surface; facts: PointFacts; pinned: boolean; features: Feature[] | null; totals: Totals | null; low: number; high: number;
  markers: boolean; onMarkers: (v: boolean) => void; tangent: boolean; onTangent: (v: boolean) => void; slices: boolean; onSlices: (v: boolean) => void; level: number | null; onLevel: (v: number | null) => void; onGo: (at: [number, number]) => void;
}) {
  const { facts: q, features, totals: t } = p;
  const { dark } = useInk();
  const partials = useMemo(() => {
    try {
      return allPartials(p.surface.expr, ["x", "y"]).filter((d) => d.tex.length < 400);
    } catch {
      return [];
    }
  }, [p.surface]);
  const real = Number.isFinite(q.z);
  const signed = (v: number) => `${v < 0 ? "-" : "+"} ${num(Math.abs(v)).replace("−", "-")}`;
  const plane = `z = ${num(q.z).replace("−", "-")} ${signed(q.fx)}(x ${signed(-q.x)}) ${signed(q.fy)}(y ${signed(-q.y)})`;
  // The two main bends of the surface here; when one is nearly nothing beside the other, it is a rolled sheet
  const spread = Math.sqrt(Math.max(q.mean * q.mean - q.gaussian, 0));
  const [k1, k2] = [q.mean + spread, q.mean - spread];
  const [most, least] = [Math.max(Math.abs(k1), Math.abs(k2)), Math.min(Math.abs(k1), Math.abs(k2))];
  const shape = most < 1e-6 ? "Flat" : least < most * 0.002 ? "Like a rolled sheet" : k1 * k2 < 0 ? "Like a saddle" : q.fxx < 0 ? "Like a dome" : "Like a bowl";
  const counts = (["max", "min", "saddle", "flat"] as const).map((k) => [k, features?.filter((x) => x.kind === k).length ?? 0] as const).filter(([, n]) => n);
  const [more, setMore] = useState(false);
  return (
    <>
      <PanelTitle extra={<span className="text-[11px] text-zinc-500">{p.pinned ? "Pinned" : "Under the pointer"}</span>}>At x = {num(q.x, 3)}, y = {num(q.y, 3)}</PanelTitle>
      {real ? (
        <>
          <dl className="grid grid-cols-3 gap-3">
            <Stat label="Height" value={num(q.z)} />
            <Stat label="Steepness" value={`${q.angle.toFixed(1)}°`} />
            <Stat label="Climbs towards" value={q.slope < 1e-7 ? "level" : `${Math.round(q.heading) % 360}°`} note={q.slope < 1e-7 ? undefined : COMPASS[Math.round(q.heading / 45) % 8]} />
          </dl>
          <dl className="mt-3 space-y-1.5 text-xs text-zinc-600">
            <div className="flex justify-between gap-3"><dt>Slope along x, along y</dt><dd className="font-mono tabular-nums text-zinc-900">{num(q.fx)}, {num(q.fy)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Gaussian curvature</dt><dd className="font-mono tabular-nums text-zinc-900">{num(q.gaussian, 3)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Mean curvature</dt><dd className="font-mono tabular-nums text-zinc-900">{num(q.mean, 3)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Shape here</dt><dd className="text-zinc-900">{shape}</dd></div>
          </dl>
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-zinc-200/40 px-3 py-2">
            <span className="min-w-0 flex-1"><span className="block text-[11px] text-zinc-500">Tangent plane</span><span className="block overflow-x-auto whitespace-nowrap font-mono text-[11px] text-zinc-900 [scrollbar-width:none]">{plane}</span></span>
            <button type="button" aria-label="Copy the tangent plane" title="Copy" onClick={() => navigator.clipboard?.writeText(plane).then(() => toast.success("Tangent plane copied"), () => toast.error("Could not copy"))} className="cursor-pointer text-zinc-500 hover:text-zinc-900"><Copy className="h-3.5 w-3.5" /></button>
          </div>
        </>
      ) : (
        <p className="text-xs leading-relaxed text-zinc-600">The formula has no value here. Pick another point on the surface.</p>
      )}

      <Rule />
      <PanelTitle>Draw on the surface</PanelTitle>
      <Toggle label="Cuts along x and y" on={p.slices} onChange={p.onSlices} />
      <Toggle label="Tangent plane and uphill arrow" on={p.tangent} onChange={p.onTangent} />
      <Toggle label="Peaks, lows and saddles" on={p.markers} onChange={p.onMarkers} />
      <Toggle label="Level plane" note="Shows where the surface has one chosen height" on={p.level !== null} onChange={(on) => p.onLevel(on ? (p.low + p.high) / 2 : null)} swatch={p.level !== null ? (dark ? "#ff7a99" : "#d1174a") : undefined} />
      {p.level !== null && <Dial label="z" value={p.level} shown={num(p.level)} min={p.low} max={p.high} step={(p.high - p.low) / 200} onChange={p.onLevel} />}

      <Rule />
      <PanelTitle>Level points</PanelTitle>
      {!features ? <p className="text-xs text-zinc-500">Working it out…</p> : !features.length ? <p className="text-xs leading-relaxed text-zinc-600">None in this area. The surface keeps climbing one way or another.</p> : (
        <>
          <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">{counts.map(([k, n]) => <span key={k} className="flex items-center gap-1 text-xs text-zinc-600"><KindMark kind={k} />{n} {KIND_NAME[k][n === 1 ? 0 : 1].toLowerCase()}</span>)}</div>
          <ul className="-mx-2">
            {features.slice(0, more ? 60 : 6).map((x, i) => (
              <li key={i}>
                <button type="button" onClick={() => p.onGo([x.x, x.y])} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-black/[0.04] dark:hover:bg-white/[0.06]">
                  <KindMark kind={x.kind} />
                  <span className="text-zinc-800">{KIND_NAME[x.kind][0]}{x.curve && <span className="text-zinc-500">, a whole curve</span>}{x.sharp && <span className="text-zinc-500">, sharp</span>}</span>
                  <span className="ml-auto font-mono tabular-nums text-zinc-500">{x.curve ? "" : `(${num(x.x, 3)}, ${num(x.y, 3)})`}</span>
                  <span className="w-16 text-right font-mono tabular-nums text-zinc-900">{num(x.z)}</span>
                </button>
              </li>
            ))}
          </ul>
          {features.length > 6 && <button type="button" onClick={() => setMore((v) => !v)} className="mt-1 cursor-pointer text-xs font-medium text-brand hover:underline">{more ? "Show fewer" : `Show ${Math.min(features.length, 60)} of ${features.length}`}</button>}
        </>
      )}

      <Rule />
      <PanelTitle>Whole area</PanelTitle>
      {!t ? <p className="text-xs text-zinc-500">Working it out…</p> : t.reliable ? (
        <dl className="grid grid-cols-3 gap-3"><Stat label="Volume below" value={num(t.volume)} note="double integral" /><Stat label="Surface area" value={num(t.area)} /><Stat label="Average height" value={num(t.average)} /></dl>
      ) : <p className="text-xs leading-relaxed text-zinc-600">Not given here: the formula has gaps or shoots off to infinity in this area.</p>}

      {partials.length > 0 && (
        <>
          <Rule />
          <PanelTitle>Slopes as formulas</PanelTitle>
          {partials.map((d) => <div key={d.v} className="overflow-x-auto overflow-y-hidden py-1.5 text-[13px] text-zinc-900 [scrollbar-width:thin]"><MathText tex={`\\frac{\\partial z}{\\partial ${d.v}} = ${d.tex}`} /></div>)}
        </>
      )}
    </>
  );
});

/* ------------------------------------------------------------------ */
/* Descent                                                             */
/* ------------------------------------------------------------------ */

export interface Run { id: string; start: [number, number]; method: Method }
/** Violet, amber and rose were checked for colour-blind separation on both cards; the list below also names each one. */
export const METHODS: Record<Method, { name: string; light: string; dark: string; note: string }> = {
  gradient: { name: "Gradient", light: "#7c3aed", dark: "#9d6bff", note: "Steps straight downhill, longer where it is steeper." },
  momentum: { name: "Momentum", light: "#d97706", dark: "#d98a1f", note: "Builds up speed like a rolling ball, and can overshoot." },
  adam: { name: "Adam", light: "#e11d48", dark: "#f0385c", note: "Adjusts its step in each direction. Used to train most neural networks." },
};
const CHOICES = [{ id: "gradient", label: "Gradient" }, { id: "momentum", label: "Momentum" }, { id: "adam", label: "Adam" }, { id: "race", label: "Race all" }] as const;
const END: Record<Walk["end"], string> = { settled: "settled", left: "ran off the edge", running: "still going" };

export const DescentPanel = memo(function DescentPanel({ walks, method, onMethod, pace, onPace, rate, onDrop, onScatter, onClear }: {
  walks: (Walk & Run)[]; method: Method | "race"; onMethod: (m: Method | "race") => void; pace: number; onPace: (v: number) => void; rate: number; onDrop: () => void; onScatter: () => void; onClear: () => void;
}) {
  const { dark } = useInk();
  const best = walks.length ? Math.min(...walks.map((w) => w.path[w.path.length - 1][2])) : 0;
  return (
    <>
      <p className="mb-4 text-xs leading-relaxed text-zinc-600">This is how machine learning finds an answer: start somewhere, then keep stepping downhill. Click the surface or the map to drop a ball.</p>
      <Segments label="Method" value={method} options={CHOICES} onChange={onMethod} wide />
      <p className="mt-2.5 text-xs leading-relaxed text-zinc-500">{method === "race" ? "Starts all three from the same place." : METHODS[method].note}</p>
      <div className="mt-3"><Dial label="Step size" value={Math.log10(pace)} shown={num(rate, 2)} min={-1.3} max={1} step={0.05} onChange={(v) => onPace(10 ** v)} /></div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onDrop} className="apple-clay-primary inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-primary-foreground"><Flag className="h-3.5 w-3.5" /> Start at the pin</button>
        <button type="button" onClick={onScatter} className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-zinc-700"><Sparkles className="h-3.5 w-3.5" /> Drop 12</button>
        {walks.length > 0 && <button type="button" onClick={onClear} className="glass-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-zinc-700"><Eraser className="h-3.5 w-3.5" /> Clear</button>}
      </div>
      {walks.length > 0 && (
        <>
          <Rule />
          <PanelTitle extra={<span className="text-[11px] text-zinc-500">lowest {num(best)}</span>}>Where they ended</PanelTitle>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-[11px] text-zinc-500"><th className="pb-1.5 font-normal">Method</th><th className="pb-1.5 text-right font-normal">Steps</th><th className="pb-1.5 text-right font-normal">Height</th><th className="pb-1.5 pl-3 font-normal">Result</th></tr></thead>
            <tbody>
              {walks.map((w) => {
                const end = w.path[w.path.length - 1];
                return (
                  <tr key={w.id} className="border-t border-black/[0.05] dark:border-white/[0.07]">
                    <td className="py-1.5 text-zinc-800"><span aria-hidden className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-[-1px]" style={{ background: METHODS[w.method][dark ? "dark" : "light"] }} />{METHODS[w.method].name}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-zinc-700">{w.path.length - 1}</td>
                    <td className={cn("py-1.5 text-right font-mono tabular-nums text-zinc-900", end[2] - best < 1e-4 * (1 + Math.abs(best)) && "font-bold")}>{num(end[2])}</td>
                    <td className="py-1.5 pl-3 text-zinc-600">{END[w.end]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </>
  );
});
