"use client";

import { useEffect, useId, useMemo, useRef, useState, type ComponentType } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Calculator, Copy, Equal, LineChart, Mountain, Search, X } from "lucide-react";
import { toast } from "sonner";
import { MathText } from "@/components/math/MathText";
import { Plot2D } from "@/components/math/Plot2D";
import { heightColor, Plot3D } from "@/components/math/Plot3D";
import { StepsView } from "@/components/math/Steps";
import { compileFn, fmtExact, math, preprocess, toTex, type Solution } from "@/lib/math/core";
import { allPartials, differentiateSteps } from "@/lib/math/differentiate";
import { solveEquation } from "@/lib/math/equations";
import { integrateSteps } from "@/lib/math/integrals";
import { frameCurve, readInput, surfaceExtremes, type Extreme, type Reading } from "@/lib/math/read-input";
import { CATEGORIES, getTool, searchTools } from "@/lib/tools";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Shown = Extract<Reading, { expr: string }>;
type Mode = Shown["kind"];

const MODES: { id: Mode; label: string; icon: ComponentType<{ className?: string }>; tool: string; /** as on the site's other cards: tile colour, name and tag */ tile: string; title: string; tag: string; examples: { name?: string; text: string }[] }[] = [
  {
    id: "surface", label: "Surface", icon: Mountain, tool: "graph-3d", tile: "apple-clay-emerald", title: "3D surface", tag: "z = f(x, y)",
    examples: [
      { name: "Sombrero", text: "(1 - (x^2 + y^2)/4) * exp(-(x^2 + y^2)/4)" },
      { name: "Ripple", text: "sin(sqrt(x^2 + y^2)) / (sqrt(x^2 + y^2) + 0.1)" },
      { name: "Rosenbrock", text: "log(1 + (1 - x)^2 + 10*(y - x^2)^2) / 3" },
      { name: "Saddle", text: "x^3 - 3*x*y^2" },
    ],
  },
  {
    id: "graph", label: "Graph", icon: LineChart, tool: "graph-2d", tile: "apple-clay-emerald", title: "2D graph", tag: "y = f(x)",
    examples: [
      { name: "Harmonic", text: "sin(x) + cos(2*x)/2" },
      { name: "Cubic", text: "x^3 - 3*x" },
      { name: "Damped", text: "exp(-0.2*x)*sin(3*x)" },
      { name: "Gaussian", text: "exp(-x^2/2)" },
    ],
  },
  {
    id: "equation", label: "Solve", icon: Equal, tool: "equation-solver", tile: "apple-clay-rose", title: "Equation", tag: "f(x) = 0",
    examples: [{ text: "x^2 - 5x + 6 = 0" }, { text: "sin(x) = x/2" }, { text: "2^x = 10" }],
  },
  {
    id: "number", label: "Calculate", icon: Calculator, tool: "calculator", tile: "apple-clay-indigo", title: "Calculator", tag: "1 + 1",
    examples: [{ text: "sqrt(256) / 6" }, { text: "sin(pi/4) * sqrt(2)" }, { text: "2^10 - 1000" }, { text: "log(100, 10)" }],
  },
];

const POPULAR = [
  { id: "derivative", label: "Derivatives" },
  { id: "eigen", label: "Eigenvalues" },
  { id: "image-to-equation", label: "Photo OCR" },
  { id: "ode-solver", label: "ODE Solver" },
];

const EASE = [0.22, 1, 0.36, 1] as const;
const FIRST = MODES[0].examples[0].text;

const texOf = (expr: string) => toTex(preprocess(expr));
const short = (v: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(4))) : "No limit");

/* ------------------------------------------------------------------ */
/* What sits beside the drawing                                        */
/* ------------------------------------------------------------------ */

function PanelTitle({ children }: { children: React.ReactNode }) {
  return <h4 className="text-xs font-semibold text-zinc-900">{children}</h4>;
}

/**
 * The site's frosted card, as a layer behind its content. On the card itself, its blur would trap the
 * plots' fullscreen view inside it.
 */
function Frost({ className }: { className: string }) {
  return <div aria-hidden className={cn("pointer-events-none absolute inset-0", className)} />;
}

const SEGMENTS = "rounded-full border border-white/80 bg-zinc-200/60 p-1 shadow-inner";

function Formula({ tex, className }: { tex: string; className?: string }) {
  return (
    <div className={cn("overflow-x-auto overflow-y-hidden py-1 text-zinc-900 [scrollbar-width:thin]", className)}>
      <MathText tex={tex} />
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard?.writeText(text).then(() => toast.success("Answer copied"), () => toast.error("Could not copy"))}
      className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-xs font-medium text-brand hover:underline"
    >
      <Copy className="h-3 w-3" /> Copy
    </button>
  );
}

function Fact({ label, point }: { label: string; point: Extreme }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className="mt-0.5 brand-wordmark truncate text-xl font-bold tracking-[-0.025em] text-zinc-900">{short(point.value)}</dd>
      <dd className="text-[11px] text-zinc-500">{!Number.isFinite(point.value) ? "it keeps growing" : point.at ? `at (${point.at.map((v) => Number(v.toFixed(2)) || 0).join(", ")})` : "in more than one place"}</dd>
    </div>
  );
}

/** The surface seen from above, in bands of height, with the colours of the 3D view. */
function HeightMap({ expr }: { expr: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { dark } = useInk();
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const f = compileFn(expr, ["x", "y", "a"]);
    const N = 120;
    const BANDS = 11;
    const heights = Array.from({ length: N * N }, (_, k) => f(-5 + (10 * (k % N)) / (N - 1), 5 - (10 * Math.floor(k / N)) / (N - 1), 1));
    const real = heights.filter(Number.isFinite);
    const low = real.reduce((a, b) => Math.min(a, b), Infinity);
    const high = real.reduce((a, b) => Math.max(a, b), -Infinity);
    const step = (high - low) / (BANDS - 1) || 1;
    const image = ctx.createImageData(N, N);
    heights.forEach((z, k) => {
      if (Number.isFinite(z)) image.data.set([...heightColor(low + Math.round((z - low) / step) * step, low, high, dark), 255], k * 4);
    });
    ctx.putImageData(image, 0, 0);
  }, [expr, dark]);
  return (
    <figure className="w-[120px] shrink-0">
      <canvas ref={ref} width={120} height={120} role="img" aria-label="The surface seen from above, blue where it is high and violet where it is low" className="aspect-square w-full rounded-xl ring-1 ring-black/10 dark:ring-white/15" />
      <figcaption className="mt-1.5 text-[11px] text-zinc-500">Seen from above</figcaption>
    </figure>
  );
}

function SurfacePanel({ expr }: { expr: string }) {
  const ends = useMemo(() => surfaceExtremes(expr), [expr]);
  const slopes = useMemo(() => {
    try {
      const both = allPartials(expr, ["x", "y"]);
      return both.every((s) => s.tex.length < 90) ? both : []; // a formula longer than the panel helps nobody
    } catch {
      return [];
    }
  }, [expr]);
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <PanelTitle>Your formula</PanelTitle>
        <Formula tex={`z = ${texOf(expr)}`} className="text-base" />
      </div>
      {ends && (
        <div className="flex items-start gap-5 border-t border-black/[0.06] pt-4">
          <HeightMap expr={expr} />
          <dl className="min-w-0 flex-1 space-y-3">
            <Fact label="Highest point" point={ends.high} />
            <Fact label="Lowest point" point={ends.low} />
          </dl>
        </div>
      )}
      {slopes.length > 0 && (
        <div className="space-y-1.5 border-t border-black/[0.06] pt-4">
          <PanelTitle>How steep it is</PanelTitle>
          {slopes.map((s) => (
            <Formula key={s.v} tex={`\\frac{\\partial z}{\\partial ${s.v}} = ${s.tex}`} className="text-[15px]" />
          ))}
        </div>
      )}
    </div>
  );
}

function NumberPanel({ value }: { value: unknown }) {
  const plain = numberText(value);
  const rows: [string, string][] = [];
  if (typeof value === "number" && Number.isFinite(value)) {
    const exact = fmtExact(value);
    if (exact.includes("/")) rows.push(["As a fraction", exact]);
    if (!Number.isInteger(value)) rows.push(["Rounded", value.toFixed(2)]);
    if (Number.isInteger(value) && value > 1 && value < 1e9) rows.push(["Factors", factors(value)]);
    if (Number.isInteger(value) && value >= 0 && value < 2 ** 24) rows.push(["Binary", value.toString(2)]);
    if (value && (Math.abs(value) >= 1000 || Math.abs(value) < 0.01)) {
      const [digits, power] = value.toExponential().split("e");
      rows.push(["Scientific", `${Number(Number(digits).toFixed(4))} × 10${raise(Number(power))}`]);
    }
  }
  return (
    <div className="space-y-5">
      <PanelTitle>Other ways to write it</PanelTitle>
      <dl className="divide-y divide-black/[0.06] border-y border-black/[0.06]">
        {(rows.length ? rows : ([["Result", plain]] as [string, string][])).map(([label, text]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-2.5">
            <dt className="shrink-0 text-xs text-zinc-500">{label}</dt>
            <dd className="min-w-0 break-words text-right font-mono text-[13px] text-zinc-900">{text}</dd>
          </div>
        ))}
      </dl>
      <CopyButton text={plain} />
    </div>
  );
}

function numberText(value: unknown): string {
  if (typeof value === "number" && !Number.isFinite(value)) return Number.isNaN(value) ? "Not a number" : value > 0 ? "∞" : "−∞";
  return math.format(value, { precision: 10 });
}

const raise = (n: number) => String(n).replace(/./g, (d) => (d === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(d)]));

function factors(n: number): string {
  const parts: string[] = [];
  for (let p = 2; p * p <= n; p++) {
    let times = 0;
    while (n % p === 0) {
      n /= p;
      times++;
    }
    if (times) parts.push(times > 1 ? `${p}${raise(times)}` : String(p));
  }
  if (n > 1) parts.push(String(n));
  return parts.join(" × ");
}

/* ------------------------------------------------------------------ */
/* The section                                                         */
/* ------------------------------------------------------------------ */

export function Playground({
  onOpenTool,
  ToolIcon,
}: {
  onOpenTool: (id: string, input?: string) => void;
  ToolIcon: ComponentType<{ name: string; className?: string }>;
}) {
  const ink = useInk();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const justFocused = useRef(false);
  const [text, setText] = useState(FIRST);
  /** the last input that made sense; it stays on stage while the next one is being typed */
  const [shown, setShown] = useState<Shown>({ kind: "surface", expr: FIRST });
  const [paused, setPaused] = useState(false); // typing has stopped, so a hint is welcome
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(0);
  const [operation, setOperation] = useState<"derivative" | "integral">("derivative");

  useEffect(() => () => clearTimeout(timer.current), []);

  const live = useMemo(() => readInput(text), [text]);
  const tools = useMemo(() => (live.kind === "words" ? searchTools(text).slice(0, 6) : []), [live, text]);

  const settle = (value: string) => {
    clearTimeout(timer.current);
    setPaused(true);
    const reading = readInput(value);
    if ("expr" in reading) setShown(reading);
  };
  const type = (value: string) => {
    setText(value);
    setOpen(true);
    setPaused(false);
    setPicked(0);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => settle(value), 260);
  };
  const load = (value: string) => {
    setText(value);
    setOpen(false);
    settle(value);
  };

  const mode = MODES.find((m) => m.id === shown.kind)!;
  const solution = useMemo<Solution | null>(() => {
    try {
      if (shown.kind === "equation") return solveEquation(shown.expr);
      if (shown.kind === "graph") return operation === "derivative" ? differentiateSteps(shown.expr, "x", 1) : integrateSteps(shown.expr, "x", false);
    } catch (e) {
      return { title: "", steps: [], error: (e as Error).message };
    }
    return null;
  }, [shown, operation]);

  const spec = useMemo(() => {
    const blue = ink.blue();
    if (shown.kind === "graph") {
      const second = operation === "derivative" ? solution?.resultText : solution?.plot?.curves?.[1]?.expr;
      return {
        curves: [
          { label: "f(x)", expr: shown.expr, color: blue },
          ...(second ? [{ label: operation === "derivative" ? "f′(x)" : "F(x)", expr: second, color: ink.rose(), dashed: true }] : []),
        ],
        ...frameCurve(shown.expr, undefined, second),
      };
    }
    if (shown.kind === "equation") {
      const answers = [...(solution?.plot?.points ?? []), ...(solution?.plot?.markers ?? [])].map((p) => p.x);
      return {
        curves: [{ label: "difference", expr: shown.gap, color: blue }],
        points: answers.map((x) => ({ x, y: 0, label: String(Number(x.toPrecision(4)) || 0) })),
        ...frameCurve(shown.gap, answers),
      };
    }
    return null;
  }, [shown, solution, operation, ink]);

  // The panel is narrow, so it shows the answer on its own, without repeating the question
  const answerTex = !solution?.resultTex ? null
    : shown.kind === "equation" ? solution.resultTex
    : operation === "derivative" ? `f'(x) = ${solution.resultText ? toTex(solution.resultText) : solution.resultTex}`
    : `F(x) = ${solution.resultTex.replace(/^\\int.*?\\,dx = /, "")}`;

  const hint = live.kind === "unfinished" ? live : live.kind === "words" && !tools.length
    ? { hint: `No tool matches “${text.trim()}”. For maths, put a * between letters, like x*y.`, tool: undefined } : null;
  const dropdown = open && (tools.length > 0 || (paused && hint !== null && text.trim() !== ""));

  const submit = () => {
    if (tools.length) return onOpenTool(tools[Math.min(picked, tools.length - 1)].id);
    settle(text);
    setOpen(!("expr" in live));
  };

  const LeadIcon = live.kind === "words" ? Search : live.kind === "equation" ? Equal : live.kind === "number" ? Calculator : null;
  const lead = /=/.test(text) ? null : live.kind === "surface" ? "z =" : live.kind === "graph" ? "y =" : null;

  return (
    <div>
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div>
          <h2 className="brand-wordmark text-xl font-bold tracking-[-0.025em] text-zinc-900">
            Try it <span className="font-editorial text-[1.12em] font-normal italic text-brand">right here</span>
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Type any maths and it draws, solves or works it out. Type a word to find a tool.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="mr-0.5 hidden font-medium text-zinc-500 sm:block">Popular:</span>
          {POPULAR.map((q) => (
            <button key={q.id} type="button" onClick={() => onOpenTool(q.id)} className="glass-pill cursor-pointer rounded-full px-2.5 py-1 font-medium text-zinc-600 hover:text-zinc-900">
              {q.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative mt-5">
        <Frost className="apple-glass-shell rounded-[28px]" />
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[28px]">
          <div className="absolute -top-24 left-[12%] h-72 w-72 rounded-full opacity-50 blur-3xl" style={{ background: "radial-gradient(circle, rgba(0, 113, 227, 0.16) 0%, transparent 72%)" }} />
          <div className="absolute -bottom-24 right-[18%] h-72 w-72 rounded-full opacity-45 blur-3xl" style={{ background: "radial-gradient(circle, rgba(99, 102, 241, 0.16) 0%, transparent 72%)" }} />
        </div>
        <div className="relative space-y-3 p-3 sm:space-y-4 sm:p-5">
        <div className="relative z-20 flex flex-wrap items-center gap-3 sm:gap-4">
        {/* One line for everything */}
        <div
          className="relative min-w-0 flex-1 basis-full xl:basis-0"
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
        >
          <form
            onSubmit={(e) => { e.preventDefault(); submit(); }}
            onClick={() => inputRef.current?.focus()}
            className="glass-panel flex h-12 cursor-text items-center gap-2 rounded-2xl pl-3.5 pr-2 transition-shadow focus-within:ring-2 focus-within:ring-[#0071e3]/25"
          >
            <span className="grid w-8 shrink-0 place-items-center text-brand" aria-hidden>
              {LeadIcon ? <LeadIcon className="h-4 w-4" /> : <span className="font-editorial whitespace-nowrap text-[21px] italic leading-none">{lead ?? "ƒ"}</span>}
            </span>
            <input
              ref={inputRef}
              value={text}
              onChange={(e) => type(e.target.value)}
              onFocus={() => {
                setOpen(true);
                justFocused.current = true;
              }}
              onClick={(e) => {
                // The first click selects a ready-made example, so typing replaces it. The next click places the cursor
                if (justFocused.current && mode.examples.some((x) => x.text === text)) e.currentTarget.select();
                justFocused.current = false;
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") setOpen(false);
                if (!tools.length || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
                e.preventDefault();
                setPicked((i) => (i + (e.key === "ArrowDown" ? 1 : tools.length - 1)) % tools.length);
              }}
              role="combobox"
              aria-expanded={dropdown}
              aria-controls={listId}
              aria-activedescendant={dropdown && tools.length ? `${listId}-${picked}` : undefined}
              aria-label="Type maths, or the name of a tool"
              placeholder="Type maths, or the name of a tool"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className={cn(
                "h-full min-w-0 flex-1 bg-transparent text-base text-zinc-900 outline-none placeholder:font-sans placeholder:text-zinc-400",
                live.kind !== "words" && "font-mono tracking-[-0.02em]"
              )}
            />
            {text && (
              <button
                type="button"
                title="Clear"
                aria-label="Clear"
                onClick={() => { setText(""); setPaused(false); clearTimeout(timer.current); inputRef.current?.focus(); }}
                className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </form>

          {dropdown && (
            <div id={listId} role="listbox" aria-label="Tools" style={{ background: "var(--popover)" }} className="apple-glass-shell absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-2xl p-1.5">
              {tools.length > 0 ? tools.map((t, i) => (
                <button
                  key={t.id}
                  id={`${listId}-${i}`}
                  type="button"
                  role="option"
                  aria-selected={i === picked}
                  tabIndex={-1}
                  onMouseEnter={() => setPicked(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onOpenTool(t.id)}
                  className={cn("flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left", i === picked && "bg-zinc-100")}
                >
                  <span className="apple-clay-surface flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-700">
                    <ToolIcon name={t.icon} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-zinc-900">{t.name}</span>
                    <span className="block truncate text-[11px] text-zinc-500">{t.description}</span>
                  </span>
                  <span className="glass-pill hidden shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-zinc-500 sm:block">{CATEGORIES.find((c) => c.id === t.category)?.name}</span>
                </button>
              )) : (
                <p role="status" className="px-2.5 py-2 text-xs text-zinc-600">
                  {hint?.hint}
                  {hint?.tool && (
                    <button type="button" onClick={() => onOpenTool(hint.tool!)} className="ml-2 cursor-pointer font-medium text-brand hover:underline">
                      Open {getTool(hint.tool)?.name}
                    </button>
                  )}
                </p>
              )}
            </div>
          )}
        </div>

        {/* The four things it can do. The pill follows what is typed; pressing one loads an example */}
        <div className={cn("grid w-full grid-cols-4 gap-1 sm:w-auto", SEGMENTS)} role="group" aria-label="What to do">
          {MODES.map((m) => {
            const active = m.id === shown.kind;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => !active && load(m.examples[0].text)}
                className={cn(
                  "relative cursor-pointer rounded-full px-2 py-2 text-xs font-medium transition-colors sm:px-4",
                  active ? "font-semibold text-zinc-900" : "text-zinc-600 hover:text-zinc-900"
                )}
              >
                {active && (
                  <motion.span
                    layoutId="playground-mode"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="apple-clay-surface absolute inset-0 rounded-full"
                  />
                )}
                <span className="relative z-10 flex items-center justify-center gap-1.5">
                  <m.icon className="hidden h-3.5 w-3.5 sm:block" />
                  {m.label}
                </span>
              </button>
            );
          })}
        </div>
        </div>

        <div className="grid gap-3 sm:gap-4 lg:h-[492px] lg:grid-cols-[minmax(0,1fr)_minmax(340px,28%)]">
          {/* Stage */}
          <div className="relative flex min-h-0 min-w-0 flex-col">
          <Frost className="apple-glass-card rounded-[22px]" />
          <div className="relative flex flex-wrap items-center gap-1.5 px-3 pt-3 sm:px-4 sm:pt-4" role="group" aria-label="Examples">
            {mode.examples.map((x) => {
              const active = text === x.text;
              return (
                <button
                  key={x.text}
                  type="button"
                  aria-pressed={active}
                  onClick={() => load(x.text)}
                  className={cn(
                    "cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-all",
                    !x.name && "font-mono",
                    active ? "apple-clay-primary text-primary-foreground" : "glass-pill text-zinc-700"
                  )}
                >
                  {x.name ?? x.text}
                </button>
              );
            })}
          </div>
          <div className="relative mt-3 h-[290px] overflow-hidden rounded-b-[21px] sm:h-[380px] lg:h-auto lg:min-h-0 lg:flex-1">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-70"
              style={{ background: `radial-gradient(60% 65% at 50% 52%, ${ink.blue(ink.dark ? 0.16 : 0.09)}, transparent 72%)` }}
            />
            {shown.kind === "surface" && <Plot3D expr={shown.expr} quiet />}
            {spec && <Plot2D spec={spec} quiet />}
            {shown.kind === "number" && (
              <div className="absolute inset-0 grid place-content-center overflow-hidden px-6 text-center">
                <div className="overflow-x-auto text-lg text-zinc-500 sm:text-2xl">
                  <MathText tex={`${texOf(shown.expr)} =`} />
                </div>
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.output
                    key={numberText(shown.value)}
                    initial={{ opacity: 0, y: 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -18 }}
                    transition={{ duration: 0.35, ease: EASE }}
                    className={cn(
                      "brand-wordmark mt-3 block break-words font-bold leading-[1.05] tracking-[-0.045em] text-zinc-900",
                      numberText(shown.value).length > 14 ? "text-3xl sm:text-5xl" : numberText(shown.value).length > 7 ? "text-[44px] sm:text-[88px]" : "text-7xl sm:text-[112px]"
                    )}
                  >
                    {numberText(shown.value)}
                  </motion.output>
                </AnimatePresence>
              </div>
            )}
          </div>
          </div>

          {/* Reading */}
          <div className="relative flex min-h-0 min-w-0 flex-col">
            <Frost className="apple-glass-card rounded-[22px]" />
            <div className="relative flex items-center gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
              <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white", mode.tile)}>
                <mode.icon className="h-4.5 w-4.5" />
              </span>
              <h3 className="brand-wordmark text-base font-bold text-zinc-900">{mode.title}</h3>
              <span className="glass-pill ml-auto rounded-full px-2.5 py-0.5 font-mono text-[11px] text-zinc-500">{mode.tag}</span>
            </div>
            <div className="relative min-h-0 flex-1 px-4 pb-6 pt-4 [mask-image:linear-gradient(to_bottom,black_calc(100%-24px),transparent)] [scrollbar-width:thin] max-lg:max-h-[400px] max-lg:overflow-y-auto sm:px-5 lg:overflow-y-auto" tabIndex={0} role="region" aria-label="Result">
              {shown.kind === "surface" && <SurfacePanel expr={shown.expr} />}
              {shown.kind === "number" && <NumberPanel value={shown.value} />}
              {shown.kind === "graph" && (
                <div className="mb-4 flex items-center justify-between gap-4">
                  <div className={cn("flex", SEGMENTS)} role="group" aria-label="Work out">
                    {(["derivative", "integral"] as const).map((o) => (
                      <button
                        key={o}
                        type="button"
                        aria-pressed={operation === o}
                        onClick={() => setOperation(o)}
                        className={cn(
                          "relative cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium capitalize transition-colors",
                          operation === o ? "font-semibold text-zinc-900" : "text-zinc-600 hover:text-zinc-900"
                        )}
                      >
                        {operation === o && (
                          <motion.span
                            layoutId="playground-operation"
                            transition={{ type: "spring", stiffness: 420, damping: 32 }}
                            className="apple-clay-surface absolute inset-0 rounded-full"
                          />
                        )}
                        <span className="relative z-10">{o}</span>
                      </button>
                    ))}
                  </div>
                  {/* Which line is which */}
                  <div className="flex gap-3 text-xs text-zinc-600">
                    {spec?.curves.map((c) => (
                      <span key={c.label} className="flex items-center gap-1.5 whitespace-nowrap">
                        <svg width="18" height="4" aria-hidden>
                          <line x1="2" y1="2" x2="16" y2="2" stroke={c.color} strokeWidth="2.5" strokeLinecap="round" strokeDasharray={"dashed" in c ? "3 5" : undefined} />
                        </svg>
                        {c.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {solution && (
                <>
                  {answerTex && (
                    <div className="mb-4 border-b border-black/[0.06] pb-3.5">
                      <div className="flex items-center justify-between gap-3">
                        <PanelTitle>{shown.kind === "equation" ? "Answer" : operation === "derivative" ? "Slope at every x" : "Area under the curve"}</PanelTitle>
                        <CopyButton text={solution.resultText ?? answerTex} />
                      </div>
                      <Formula tex={answerTex} className="mt-1 text-base" />
                      {shown.kind === "equation" && (
                        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                          {spec && "points" in spec && spec.points?.length
                            ? "The curve is the left side minus the right side. It crosses zero at each answer."
                            : "The curve is the left side minus the right side."}
                        </p>
                      )}
                    </div>
                  )}
                  <StepsView solution={solution} hideResult />
                </>
              )}
            </div>
            <div className="relative px-4 pb-4 sm:px-5 sm:pb-5">
              <button
                type="button"
                onClick={() => onOpenTool(mode.tool, shown.expr)}
                className="apple-clay-primary group flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl text-[13px] font-semibold text-primary-foreground active:scale-[0.97]"
              >
                Open in {getTool(mode.tool)?.name} <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
