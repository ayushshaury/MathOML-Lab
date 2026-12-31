"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, Box, Camera, Code2, Download, FileSpreadsheet, ImageDown, Link2, Maximize2, Minimize2, Minus, Mountain, Pause, Play, Plus, Printer, RotateCcw, RefreshCw, Sigma, X,
} from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { readEquationPhoto } from "@/components/math/EquationEditor";
import { MathText } from "@/components/math/MathText";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { math, toTex } from "@/lib/math/core";
import {
  findFeatures, pointFacts, readSurface, safeStep, sampleGrid, toCsv, toObj, toPython, toStl, totals, walkDown, type Domain, type Feature, type Method, type Surface, type Totals, type Walk,
} from "@/lib/math/surface";
import { useMathLab } from "@/lib/store";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { ContourMap, num, SliceChart } from "./charts";
import { SURFACES } from "./library";
import { cssGradient, PALETTES, stopsFor, tint, type ColorBy, type PaletteId } from "./palettes";
import { AnalysePanel, DescentPanel, LibraryPanel, LookPanel, METHODS, type Run } from "./panels";
import { createSurfaceView, type Look, type Marks, type Path, type SurfaceView, type ViewName } from "./scene";
import { Frost, SEGMENTS, Segments } from "./parts";

const TABS = [
  { id: "library", label: "Surfaces" },
  { id: "look", label: "Look" },
  { id: "analyse", label: "Analyse" },
  { id: "descent", label: "Descent" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const DETAIL = { fast: 110, fine: 200, ultra: 320 } as const;
export type Detail = keyof typeof DETAIL;

const START = SURFACES[0].expr;
const box = (r: number): Domain => ({ x: [-r, r], y: [-r, r] });
const square = (d: Domain) => (d.x[0] === -d.x[1] && d.y[0] === d.x[0] && d.y[1] === d.x[1] ? d.x[1] : null);

/** A shared link keeps the whole view after "#surface?" */
function fromLink(): { expr: string; domain: Domain; values: Record<string, number> } | null {
  if (typeof window === "undefined" || !window.location.hash.startsWith("#surface?")) return null;
  const q = new URLSearchParams(window.location.hash.slice(9));
  const expr = (q.get("z") ?? "").slice(0, 400);
  const pair = (name: string): [number, number] | null => {
    const [a, b] = (q.get(name) ?? "").split(",").map(Number);
    return Number.isFinite(a) && Number.isFinite(b) && b > a && Math.max(Math.abs(a), Math.abs(b)) <= 1e4 ? [a, b] : null;
  };
  const values: Record<string, number> = {};
  for (const [k, v] of q) if (/^[a-zA-Z]$/.test(k) && !/[xyz]/.test(k) && Number.isFinite(Number(v))) values[k] = Number(v);
  return expr ? { expr, domain: { x: pair("x") ?? [-5, 5], y: pair("y") ?? [-5, 5] }, values } : null;
}

function save(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const copy = (text: string, done: string) =>
  navigator.clipboard?.writeText(text).then(() => toast.success(done), () => toast.error("Your browser did not allow copying"));

const EXPORTS = [
  { id: "png", icon: ImageDown, name: "Picture", note: "PNG, at least twice screen size" },
  { id: "stl", icon: Printer, name: "3D print", note: "STL, a closed solid 100 mm wide" },
  { id: "obj", icon: Box, name: "3D model", note: "OBJ, for Blender and others" },
  { id: "csv", icon: FileSpreadsheet, name: "Data", note: "CSV, 101 × 101 points" },
  { id: "python", icon: Code2, name: "Python code", note: "Copied, for NumPy and Matplotlib" },
];

const KEYS: [string, string, number][] = [
  ["x", "x", 0], ["y", "y", 0], ["x²", "^2", 0], ["xⁿ", "^", 0], ["√", "sqrt()", 1], ["|x|", "abs()", 1], ["π", "pi", 0], ["e", "e", 0], ["sin", "sin()", 1], ["cos", "cos()", 1], ["tan", "tan()", 1], ["eˣ", "exp()", 1],
  ["ln", "log()", 1], ["tanh", "tanh()", 1], ["angle", "atan2(y, x)", 0], ["min", "min(, )", 3], ["max", "max(, )", 3], ["a", "a", 0],
];

export function SurfaceStudio() {
  const { goHome, pendingInput } = useMathLab();
  const ink = useInk();
  const [opening] = useState(() => {
    const link = pendingInput ? null : fromLink();
    const text = pendingInput || link?.expr || START;
    const read = readSurface(text);
    return { text, link, surface: "error" in read ? (readSurface(START) as Surface) : read, error: "error" in read ? read.error : null };
  });

  /* What is drawn */
  const [text, setText] = useState(opening.text);
  const [surface, setSurface] = useState<Surface>(opening.surface);
  const [error, setError] = useState<string | null>(opening.error);
  const [values, setValues] = useState<Record<string, number>>(opening.link?.values ?? {});
  const [domain, setDomain] = useState<Domain>(opening.link?.domain ?? box(5));
  const [playing, setPlaying] = useState<string | null>(null);
  const [hold, setHold] = useState<{ low: number; high: number } | null>(null);

  /* How it is drawn */
  const [look, setLook] = useState<Look>({ style: "solid", mesh: true, contours: false, bands: 12, floor: true, axes: true, relief: 1, spin: false });
  const [palette, setPalette] = useState<PaletteId>("studio");
  const [colorBy, setColorBy] = useState<ColorBy>("height");
  const [detail, setDetail] = useState<Detail>("fine");
  const [full, setFull] = useState(false);

  /* What is examined */
  const [tab, setTab] = useState<Tab>("library");
  const [pin, setPin] = useState<[number, number]>([1.1, -1.7]);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const [slices, setSlices] = useState(true);
  const [tangent, setTangent] = useState(true);
  const [markers, setMarkers] = useState(true);
  const [arrows, setArrows] = useState(false);
  const [level, setLevel] = useState<number | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [method, setMethod] = useState<Method | "race">("gradient");
  const [pace, setPace] = useState(1);

  const params = surface.letters.map((v) => values[v] ?? 1);
  const paramsKey = params.join();
  const f = useMemo(() => surface.at(params), [surface, paramsKey]);
  const grid = useMemo(() => {
    const g = sampleGrid(f, domain, playing ? DETAIL.fast : DETAIL[detail]);
    // While a letter plays, the axis stays still and the surface moves
    return hold ? { ...g, ...hold } : g;
  }, [f, domain, playing, detail, hold]);
  const colors = useMemo(() => tint(grid, colorBy, palette), [grid, colorBy, palette]);
  const stops = useMemo(() => stopsFor(palette, colorBy, ink.dark), [palette, colorBy, ink.dark]);

  /* The slower readings wait until the surface has stopped changing */
  const [study, setStudy] = useState<{ of: typeof f; domain: Domain; features: Feature[]; totals: Totals; step: number } | null>(null);
  useEffect(() => {
    if (playing) return;
    const wait = setTimeout(() => {
      setStudy({ of: f, domain, features: findFeatures(f, domain), totals: totals(f, domain, grid.defined, grid.clipped), step: safeStep(f, domain) });
    }, 220);
    return () => clearTimeout(wait);
  }, [f, domain, playing, grid.defined, grid.clipped]);
  const fresh = study && study.of === f && study.domain === domain ? study : null;

  const size = Math.max(domain.x[1] - domain.x[0], domain.y[1] - domain.y[0]);
  const at = useMemo((): [number, number] => {
    const [x, y] = hover ?? pin;
    return [Math.min(Math.max(x, domain.x[0]), domain.x[1]), Math.min(Math.max(y, domain.y[0]), domain.y[1])];
  }, [hover, pin, domain]);
  const facts = useMemo(() => pointFacts(f, at[0], at[1], size), [f, at, size]);

  const step = study?.step ?? 0.05;
  // Momentum adds up about ten steps, so it needs shorter ones; Adam steps a set distance
  const rates = useMemo((): Record<Method, number> => ({ gradient: step * pace, momentum: step * pace * 0.25, adam: size * 0.012 * pace }), [step, pace, size]);
  const walks = useMemo(() => runs.map((r): Walk & Run => ({ ...r, ...walkDown(f, domain, r.start, r.method, rates[r.method]) })), [runs, f, domain, rates]);
  const paths = useMemo(
    () => walks.map((w): Path => ({ id: `${w.id}:${pace}`, points: w.path, color: METHODS[w.method][ink.dark ? "dark" : "light"], seconds: Math.min(1.2 + w.path.length * 0.012, 3.6) })),
    [walks, pace, ink.dark]
  );
  // Each tab shows only its own marks, so the surface stays clear
  const analysing = tab === "analyse";
  const shownPaths = useMemo(() => (tab === "descent" ? paths : []), [tab, paths]);
  const shownLevel = analysing ? level : null;
  const shownFeatures = useMemo(() => (analysing && markers && fresh ? fresh.features : []), [analysing, markers, fresh]);
  const marks = useMemo(
    (): Marks => ({ points: shownFeatures, paths: shownPaths, probe: { x: at[0], y: at[1], z: facts.z, fx: facts.fx, fy: facts.fy }, tangent: analysing && tangent, slices: analysing && slices, level: shownLevel }),
    [shownFeatures, shownPaths, at, facts, analysing, tangent, slices, shownLevel]
  );

  useEffect(() => {
    // The link has done its work; left in place it would reopen the plotter on every reload
    if (window.location.hash.startsWith("#surface?")) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  /* ------------------------------ actions ------------------------------ */

  const load = useCallback((next: string) => {
    setText(next);
    const read = readSurface(next);
    if ("error" in read) {
      setError(read.error);
      return;
    }
    setError(null);
    setSurface(read);
    setPlaying(null);
    setHold(null);
    setRuns([]);
    setLevel(null);
  }, []);

  const frame = useCallback((next: Domain) => {
    setDomain(next);
    setPlaying(null);
    setHold(null);
    setRuns([]);
    setLevel(null);
  }, []);

  const play = (letter: string) => {
    if (playing === letter) {
      setPlaying(null);
      setHold(null);
      return;
    }
    // Find the tallest and deepest the surface gets on the way, so the axis fits all of it
    let [low, high] = [Infinity, -Infinity];
    const k = surface.letters.indexOf(letter);
    for (let i = 0; i <= 24; i++) {
      const g = sampleGrid(surface.at(params.map((v, j) => (j === k ? -3 + i / 4 : v))), domain, 40);
      low = Math.min(low, g.low);
      high = Math.max(high, g.high);
    }
    setHold({ low, high });
    setPlaying(letter);
  };
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    let last = performance.now();
    let way = 1;
    const tick = (time: number) => {
      const dt = Math.min((time - last) / 1000, 0.05);
      last = time;
      setValues((all) => {
        let v = (all[playing] ?? 1) + dt * 0.9 * way;
        if (v > 3) [v, way] = [3, -1];
        if (v < -3) [v, way] = [-3, 1];
        return { ...all, [playing]: v };
      });
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing]);

  const count = useRef(0);
  const drop = useCallback(
    (start: [number, number]) => {
      const list: Method[] = method === "race" ? ["gradient", "momentum", "adam"] : [method];
      setRuns((all) => [...(method === "race" ? [] : all.slice(-11)), ...list.map((m) => ({ id: `run-${count.current++}`, start, method: m }))]);
    },
    [method]
  );
  const scatter = () => {
    const spots = Array.from({ length: 12 }, (_, i): [number, number] => [
      domain.x[0] + (((i % 4) + 0.5 + (Math.random() - 0.5) * 0.7) / 4) * (domain.x[1] - domain.x[0]),
      domain.y[0] + ((Math.floor(i / 4) + 0.5 + (Math.random() - 0.5) * 0.7) / 3) * (domain.y[1] - domain.y[0]),
    ]);
    setRuns(spots.map((start) => ({ id: `run-${count.current++}`, start, method: method === "race" ? "gradient" : method })));
  };
  const choose = useCallback(
    (p: [number, number]) => {
      setPin(p);
      setHover(null);
      if (tab === "descent") drop(p);
    },
    [tab, drop]
  );

  /* ------------------------------- stage ------------------------------- */

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<SurfaceView | null>(null);
  const [life, setLife] = useState(0);
  const [failed, setFailed] = useState(false);
  const latest = useRef({ choose, setHover });
  useEffect(() => {
    latest.current = { choose, setHover };
  });
  useEffect(() => {
    if (!host.current) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const made = createSurfaceView(
      host.current,
      { onHover: (p) => latest.current.setHover(p), onPick: (p) => latest.current.choose(p), onRestored: () => setLife((n) => n + 1) },
      still
    );
    view.current = made;
    if (!made) queueMicrotask(() => setFailed(true));
    return () => {
      made?.destroy();
      view.current = null;
    };
  }, [life]);
  useEffect(() => view.current?.setStops(stops, ink.dark), [stops, ink.dark, life]);
  useEffect(() => view.current?.setLook(look), [look, life]);
  const drawn = useRef({ surface: "", domain: "" });
  useEffect(() => {
    // A new formula or area flows into place; dragging a letter's slider follows the hand at once
    const now = { surface: surface.expr, domain: `${domain.x},${domain.y}` };
    const glide = drawn.current.surface !== now.surface || drawn.current.domain !== now.domain;
    drawn.current = now;
    view.current?.setSurface(grid, colors, f, glide);
  }, [grid, colors, f, surface, domain, life]);
  useEffect(() => view.current?.setMarks(marks), [marks, life]);

  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", esc);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", esc);
    };
  }, [full]);

  const keys = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    const act: Record<string, () => void> = {
      ArrowLeft: () => view.current?.turn(-0.16, 0), ArrowRight: () => view.current?.turn(0.16, 0), ArrowUp: () => view.current?.turn(0, 0.12), ArrowDown: () => view.current?.turn(0, -0.12),
      "+": () => view.current?.zoom(1.2), "=": () => view.current?.zoom(1.2), "-": () => view.current?.zoom(1 / 1.2), r: () => view.current?.view("home"), f: () => setFull((v) => !v),
    };
    const run = act[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!run) return;
    e.preventDefault();
    run();
  };

  /* ------------------------------- export ------------------------------ */

  const named = SURFACES.find((s) => s.expr === surface.expr);
  const file = (named?.id ?? "surface").replace(/[^a-z0-9-]/gi, "");
  const picture = () => {
    const c = view.current?.picture(ink.paper);
    if (!c) return;
    c.toBlob((b) => {
      if (!b) return;
      save(b, `${file}.png`, "image/png");
      toast.success("Picture saved");
    });
  };
  const share = () => {
    const q = new URLSearchParams({ z: surface.expr, x: domain.x.join(), y: domain.y.join() });
    surface.letters.forEach((v, i) => q.set(v, String(+params[i].toPrecision(6))));
    copy(`${window.location.origin}${window.location.pathname}#surface?${q}`, "Link copied. It opens this exact surface");
  };
  const solid = () => sampleGrid(f, domain, 160);
  const runExport = (id: string) => {
    if (id === "png") picture();
    if (id === "python") void copy(toPython(surface, params, domain), "Python code copied");
    if (id === "stl") save(toStl(solid()), `${file}.stl`, "model/stl");
    if (id === "obj") save(toObj(solid(), surface.expr), `${file}.obj`, "model/obj");
    if (id === "csv") save(toCsv(sampleGrid(f, domain, 100)), `${file}.csv`, "text/csv");
    if (/stl|obj|csv/.test(id)) toast.success(`${EXPORTS.find((x) => x.id === id)?.name} file saved`);
  };

  /* ------------------------------- input ------------------------------- */

  const input = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const type = (add: string, backBy: number) => {
    const el = input.current;
    const [a, b] = [el?.selectionStart ?? text.length, el?.selectionEnd ?? text.length];
    load(text.slice(0, a) + add + text.slice(b));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(a + add.length - backBy, a + add.length - backBy);
    });
  };
  const tex = useMemo(() => toTex(surface.expr).replace(/\\mathrm\{([a-zA-Z])\}/g, "$1"), [surface]);
  const preset = square(domain);
  const legend = useMemo(() => cssGradient(stops, colors.along), [colors, stops]);

  const small = "glass-pill flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-zinc-600 hover:text-zinc-900";
  const panel = (
    <>
      <div className="relative px-3 pt-3 sm:px-4 sm:pt-4">
        <Segments label="Tools" value={tab} options={TABS} onChange={setTab} wide />
      </div>
      <div key={tab} className="relative min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-4 [mask-image:linear-gradient(to_bottom,black_calc(100%-24px),transparent)] [scrollbar-width:thin] max-lg:max-h-[560px] sm:px-5" tabIndex={0} role="region" aria-label={TABS.find((t) => t.id === tab)?.label}>
        {tab === "library" && <LibraryPanel current={surface.expr} palette={palette} dark={ink.dark} onPick={load} />}
        {tab === "look" && (
          <LookPanel look={look} onLook={(next) => setLook((l) => ({ ...l, ...next }))} palette={palette} onPalette={setPalette} colorBy={colorBy} onColorBy={setColorBy} detail={detail} onDetail={setDetail} />
        )}
        {tab === "analyse" && (
          <AnalysePanel
            surface={surface} facts={facts} pinned={!hover} features={fresh?.features ?? null} totals={fresh?.totals ?? null} low={grid.low} high={grid.high}
            markers={markers} onMarkers={setMarkers} tangent={tangent} onTangent={setTangent} slices={slices} onSlices={setSlices} level={level} onLevel={setLevel} onGo={choose}
          />
        )}
        {tab === "descent" && (
          <DescentPanel walks={walks} method={method} onMethod={setMethod} pace={pace} onPace={setPace} rate={rates[method === "race" ? "gradient" : method]} onDrop={() => drop(pin)} onScatter={scatter} onClear={() => setRuns([])} />
        )}
      </div>
    </>
  );

  return (
    <div className="-mx-4 -mt-2 sm:-mx-8 sm:-mt-4">
      <div className="home-grid space-y-3 sm:space-y-4">
        {/* Title */}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <span className="apple-clay-emerald flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-white"><Mountain className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h1 className="brand-wordmark text-xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-2xl">
              3D Surface <span className="font-editorial text-brand">Plotter</span>
            </h1>
            <p className="mt-0.5 truncate text-xs text-zinc-500">Type a formula. Turn it, slice it, measure it.</p>
          </div>
          <div className="flex items-center gap-2 max-sm:w-full">
            <button type="button" onClick={share} className="glass-pill inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-zinc-700"><Link2 className="h-3.5 w-3.5" /> Share</button>
            <Popover>
              <PopoverTrigger className="apple-clay-primary inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-primary-foreground"><Download className="h-3.5 w-3.5" /> Export</PopoverTrigger>
              <PopoverContent align="end" sideOffset={8} className="w-72 rounded-2xl p-1.5">
                {EXPORTS.filter((x) => x.id !== "python" || surface.python).map((x) => (
                  <button key={x.id} type="button" onClick={() => runExport(x.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.07]">
                    <span className="apple-clay-surface flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-700"><x.icon className="h-4 w-4" /></span>
                    <span><span className="block text-[13px] font-semibold text-zinc-900">{x.name}</span><span className="block text-[11px] text-zinc-500">{x.note}</span></span>
                  </button>
                ))}
              </PopoverContent>
            </Popover>
            <button type="button" onClick={goHome} className="glass-pill inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-zinc-700 max-sm:ml-auto"><ArrowLeft className="h-3.5 w-3.5" /> Home</button>
          </div>
        </header>

        {/* Formula */}
        <section aria-label="Formula" className="relative">
          <Frost className="apple-glass-shell rounded-[22px]" />
          <div className="relative p-3 sm:p-4">
            <div className={cn("flex h-12 items-center gap-1 rounded-2xl border bg-zinc-200/40 pl-4 pr-1.5 shadow-inner transition-colors focus-within:border-brand/50", error ? "border-amber-500/60" : "border-white/80 dark:border-white/10")}>
              <label htmlFor="surface-formula" className="shrink-0 font-serif text-[17px] italic text-zinc-500">z&thinsp;=</label>
              <input
                ref={input}
                id="surface-formula"
                value={text}
                onChange={(e) => load(e.target.value)}
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                aria-invalid={!!error}
                aria-describedby={error ? "surface-error" : undefined}
                placeholder="sin(x) * cos(y)"
                className="h-full min-w-0 flex-1 bg-transparent px-2 font-mono text-base text-zinc-900 outline-none placeholder:text-zinc-400"
              />
              {text && <button type="button" onClick={() => { setText(""); setError("Type a formula with x and y, like x^2 - y^2."); input.current?.focus(); }} aria-label="Clear" title="Clear" className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900"><X className="h-4 w-4" /></button>}
              <Popover>
                <PopoverTrigger aria-label="Maths keys" title="Maths keys" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-zinc-700"><Sigma className="h-4 w-4" /></PopoverTrigger>
                <PopoverContent align="end" sideOffset={10} className="w-[272px] rounded-2xl p-3" onOpenAutoFocus={(e) => e.preventDefault()}>
                  <div className="grid grid-cols-6 gap-1.5">
                    {KEYS.map(([label, add, by]) => (
                      <button key={label} type="button" title={add} onClick={() => type(add, by)} className="apple-clay-surface h-9 cursor-pointer rounded-lg text-[12px] font-medium text-zinc-800">{label}</button>
                    ))}
                  </div>
                  <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">Any other letter, such as a or b, becomes a slider you can play.</p>
                </PopoverContent>
              </Popover>
              <input
                ref={photo} type="file" accept="image/*" className="hidden" aria-label="Photo of a formula"
                onChange={async (e) => {
                  const picked = e.target.files?.[0];
                  e.target.value = "";
                  if (!picked) return;
                  setReading(true);
                  try {
                    load(await readEquationPhoto(picked));
                    toast.success("Formula read. Check it before you go on");
                  } catch (err) {
                    toast.error((err as Error).message || "Could not read the image");
                  } finally {
                    setReading(false);
                  }
                }}
              />
              <button type="button" disabled={reading} onClick={() => photo.current?.click()} aria-label="Read a formula from a photo" title="Read a formula from a photo" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-zinc-700"><Camera className={cn("h-4 w-4", reading && "animate-pulse")} /></button>
            </div>

            <div className="mt-2.5 flex flex-col gap-x-6 gap-y-3 xl:flex-row xl:items-center">
              <div className="flex min-h-9 min-w-0 flex-1 items-center gap-3 px-1">
                {error ? (
                  <p id="surface-error" role="status" className="text-[13px] font-medium text-amber-700 dark:text-amber-400">{error}</p>
                ) : (
                  <>
                    <div className="min-w-0 overflow-x-auto overflow-y-hidden py-1 text-[15px] text-zinc-900 [scrollbar-width:thin]"><MathText tex={`z = ${tex}`} /></div>
                    {named && <span className="glass-pill hidden shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-zinc-600 md:inline">{named.name}</span>}
                  </>
                )}
              </div>
              <Area domain={domain} preset={preset} onChange={frame} />
            </div>

            {surface.letters.length > 0 && (
              <div className="mt-3 grid gap-2 border-t border-black/[0.06] pt-3 dark:border-white/[0.08] sm:grid-cols-2 xl:grid-cols-3">
                {surface.letters.map((v, i) => (
                  <div key={v} className="flex items-center gap-3 rounded-full px-1">
                    <button type="button" onClick={() => play(v)} aria-label={playing === v ? `Pause ${v}` : `Play ${v}`} aria-pressed={playing === v} className={cn("flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full", playing === v ? "apple-clay-blue text-white" : "apple-clay-surface text-zinc-700")}>
                      {playing === v ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 translate-x-px" />}
                    </button>
                    <span className="font-serif text-[15px] italic text-zinc-900">{v}</span>
                    <Slider aria-label={`Value of ${v}`} min={-3} max={3} step={0.01} value={[params[i]]} onValueChange={([n]) => { setPlaying(null); setHold(null); setValues((all) => ({ ...all, [v]: n })); }} className="flex-1" />
                    <span className="w-11 text-right font-mono text-xs tabular-nums text-zinc-700">{params[i].toFixed(2).replace("-", "−")}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Stage and tools */}
        <div className={cn(full ? "fixed inset-0 z-[60] grid bg-background p-2 sm:p-3 lg:grid-cols-[minmax(0,1fr)_380px]" : "grid lg:h-[clamp(430px,calc(100svh-314px),780px)] lg:grid-cols-[minmax(0,1fr)_minmax(340px,26%)]", "gap-3 sm:gap-4")}>
          <section aria-label="3D view" className={cn("relative min-h-0 min-w-0", !full && "h-[400px] sm:h-[480px] lg:h-auto")}>
            <Frost className="apple-glass-card rounded-[22px]" />
            <div aria-hidden className="pointer-events-none absolute inset-0 rounded-[22px]" style={{ background: `radial-gradient(60% 60% at 50% 48%, ${ink.blue(ink.dark ? 0.13 : 0.07)}, transparent 72%)` }} />
            <div
              ref={host}
              data-full={full}
              tabIndex={0}
              role="application"
              aria-label="3D surface. Arrow keys turn it, plus and minus zoom, R resets, F fills the screen"
              onKeyDown={keys}
              onDoubleClick={(e) => e.target === e.currentTarget && view.current?.view("home")}
              className={cn("absolute inset-0 cursor-grab select-none overflow-hidden rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-brand/60 active:cursor-grabbing", full ? "touch-none" : "touch-pan-y", tab === "descent" && "cursor-crosshair")}
            />
            {failed && <p className="absolute inset-0 grid place-content-center px-8 text-center text-sm text-zinc-600">Your browser could not start 3D drawing. The map and slices below still work.</p>}

            <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2 *:pointer-events-auto">
              <div className="glass-pill flex rounded-full p-0.5" role="group" aria-label="View from">
                {([["home", "3D"], ["top", "Top"], ["front", "Front"], ["side", "Side"]] as [ViewName, string][]).map(([id, label]) => (
                  <button key={id} type="button" onClick={() => view.current?.view(id)} className="cursor-pointer rounded-full px-2.5 py-1.5 text-[11px] font-medium text-zinc-600 transition-colors hover:bg-black/[0.05] hover:text-zinc-900 dark:hover:bg-white/10 sm:px-3">{label}</button>
                ))}
              </div>
              <div className="flex gap-1.5">
                <button type="button" className={cn(small, "max-sm:hidden")} aria-label="Zoom in" title="Zoom in" onClick={() => view.current?.zoom(1.25)}><Plus className="h-4 w-4" /></button>
                <button type="button" className={cn(small, "max-sm:hidden")} aria-label="Zoom out" title="Zoom out" onClick={() => view.current?.zoom(0.8)}><Minus className="h-4 w-4" /></button>
                <button type="button" className={small} aria-label="Reset the view" title="Reset the view" onClick={() => view.current?.view("home")}><RotateCcw className="h-3.5 w-3.5" /></button>
                <button type="button" className={cn(small, look.spin && "text-brand hover:text-brand")} aria-pressed={look.spin} aria-label="Keep turning" title="Keep turning" onClick={() => setLook((l) => ({ ...l, spin: !l.spin }))}><RefreshCw className="h-3.5 w-3.5" /></button>
                <button type="button" className={small} aria-label={full ? "Leave full screen" : "Full screen"} title={full ? "Leave full screen (Esc)" : "Full screen"} onClick={() => setFull((v) => !v)}>{full ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}</button>
              </div>
            </div>

            <div className="pointer-events-none absolute inset-x-4 bottom-3.5 flex items-end justify-between gap-3 text-[11px] text-zinc-600">
              <div>
                <p className="mb-1.5 font-medium">{colorBy === "height" ? "Height" : colorBy === "slope" ? "Steepness" : "Curvature"}</p>
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  <span>{num(colors.ends[0], 3)}</span>
                  <span className="h-2 w-24 rounded-full ring-1 ring-black/10 dark:ring-white/15 sm:w-36" style={{ background: legend }} />
                  <span>{num(colors.ends[1], 3)}</span>
                </div>
              </div>
              <p className={cn("glass-pill rounded-full px-3 py-1.5 font-mono tabular-nums", !hover && "max-sm:hidden")}>
                {hover ? `x ${num(at[0], 3)}   y ${num(at[1], 3)}   z ${num(facts.z, 4)}` : <span className="font-sans">{tab === "descent" ? "Click the surface to drop a ball" : "Drag to turn, click to pin a point"}</span>}
              </p>
            </div>
          </section>

          <section aria-label="Surface tools" className={cn("relative flex min-h-0 min-w-0 flex-col", full && "max-lg:hidden")}>
            <Frost className="apple-glass-card rounded-[22px]" />
            {panel}
          </section>
        </div>

        {/* The same surface in flat charts, all joined to the point in the 3D view */}
        <div className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
          <ChartCard title="Seen from above" note="Each line joins points of equal height" extra={
            <button type="button" aria-pressed={arrows} onClick={() => setArrows((v) => !v)} className={cn("shrink-0 cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium", arrows ? "apple-clay-primary text-primary-foreground" : "glass-pill text-zinc-700")}>Uphill arrows</button>
          }>
            <ContourMap grid={grid} tint={colors} stops={stops} f={f} bands={look.bands} arrows={arrows} features={shownFeatures} paths={shownPaths} at={at} level={shownLevel} onHover={setHover} onPick={choose} />
          </ChartCard>
          <ChartCard title="Cut along x" note={<>at y = {num(at[1], 3)}, slope {num(facts.fx, 3)}</>} dot={ink.dark ? "#2997ff" : "#0071e3"}>
            <SliceChart f={f} along="x" fixed={at[1]} here={at[0]} domain={domain} low={grid.low} high={grid.high} onHover={(v) => setHover(v === null ? null : [v, pin[1]])} onPick={(v) => setPin([v, pin[1]])} />
          </ChartCard>
          <ChartCard title="Cut along y" note={<>at x = {num(at[0], 3)}, slope {num(facts.fy, 3)}</>} dot={ink.dark ? "#d98a1f" : "#c2620a"} className="md:max-xl:col-span-2">
            <SliceChart f={f} along="y" fixed={at[0]} here={at[1]} domain={domain} low={grid.low} high={grid.high} onHover={(v) => setHover(v === null ? null : [pin[0], v])} onPick={(v) => setPin([pin[0], v])} />
          </ChartCard>
        </div>
      </div>
    </div>
  );
}

function ChartCard({ title, note, dot, extra, className, children }: { title: string; note: React.ReactNode; dot?: string; extra?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={cn("relative min-w-0", className)}>
      <Frost className="apple-glass-card rounded-[22px]" />
      <div className="relative p-4">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="brand-wordmark flex items-center gap-2 text-sm font-bold text-zinc-900">{dot && <span aria-hidden className="h-[3px] w-4 rounded-full" style={{ background: dot }} />}{title}</h2>
            <p className="mt-0.5 truncate text-[11px] tabular-nums text-zinc-500">{note}</p>
          </div>
          {extra}
        </div>
        <div className="mt-3 h-[270px]">{children}</div>
      </div>
    </section>
  );
}

/** Which part of the floor is drawn. */
function Area({ domain, preset, onChange }: { domain: Domain; preset: number | null; onChange: (d: Domain) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className={cn("flex", SEGMENTS)} role="group" aria-label="Area">
        {[3, 5, 10, 20].map((r) => (
          <button key={r} type="button" aria-pressed={preset === r} onClick={() => onChange(box(r))} className={cn("relative cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium tabular-nums transition-colors", preset === r ? "font-semibold text-zinc-900" : "text-zinc-600 hover:text-zinc-900")}>
            {preset === r && <motion.span layoutId="surface-area" transition={{ type: "spring", stiffness: 420, damping: 32 }} className="apple-clay-surface absolute inset-0 rounded-full" />}
            <span className="relative z-10">±{r}</span>
          </button>
        ))}
      </div>
      {(["x", "y"] as const).map((v) => (
        <div key={v} className="flex items-center gap-1.5 text-xs text-zinc-500">
          <span className="font-serif text-[15px] italic text-zinc-900">{v}</span>
          <End label={`${v} from`} value={domain[v][0]} ok={(n) => n < domain[v][1]} onChange={(n) => onChange({ ...domain, [v]: [n, domain[v][1]] })} />
          to
          <End label={`${v} to`} value={domain[v][1]} ok={(n) => n > domain[v][0]} onChange={(n) => onChange({ ...domain, [v]: [domain[v][0], n] })} />
        </div>
      ))}
    </div>
  );
}

/** One end of a range. Takes sums such as 2*pi, and puts the old number back when the new one makes no sense. */
function End({ label, value, ok, onChange }: { label: string; value: number; ok: (n: number) => boolean; onChange: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    let n = NaN;
    try {
      n = Number(math.evaluate(draft.replace(/−/g, "-")));
    } catch { /* not a number yet */ }
    if (Number.isFinite(n) && Math.abs(n) <= 1e4 && ok(n)) {
      if (n !== value) onChange(n);
    } else toast.error("That range doesn't work. The first number must be the smaller one.");
    setDraft(null);
  };
  return (
    <input
      aria-label={label}
      inputMode="text"
      value={draft ?? num(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(null);
      }}
      className="h-8 w-14 rounded-lg border border-white/80 bg-zinc-200/40 text-center font-mono text-xs tabular-nums text-zinc-900 shadow-inner outline-none focus:border-brand/50 dark:border-white/10"
    />
  );
}
