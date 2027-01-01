"use client";

import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Calculator, Copy, CornerDownLeft, Delete, Download, Settings2, Trash2, X } from "lucide-react";
import { MathText } from "@/components/math/MathText";
import { LineChart } from "@/components/surface/charts";
import { copyText, End, Frost, num, PanelTitle, PhotoButton, save, Segments } from "@/components/surface/parts";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { calculate, complexText, CONSTANTS, constantValue, exactTex, formsOf, unitText, warmUp, workingOf, write, writtenText, type Angle, type Answer, type NumberStyle, type Stored } from "@/lib/math/calculator";
import { rootsOf } from "@/lib/math/curve";
import { useMathLab } from "@/lib/store";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { CALCULUS, MAIN, MORE, PADS, TRY, UNITS, type Pad } from "./keys";

const ANGLES = [{ id: "deg", label: "Deg" }, { id: "rad", label: "Rad" }, { id: "grad", label: "Grad" }] as const;
const STYLES = [{ id: "auto", label: "Auto" }, { id: "fix", label: "Fixed" }, { id: "sci", label: "Sci" }, { id: "eng", label: "Eng" }] as const;
const TABS = [{ id: "answer", label: "Answer" }, { id: "steps", label: "Steps" }, { id: "history", label: "History" }, { id: "stored", label: "Stored" }] as const;
type Tab = (typeof TABS)[number]["id"];

interface Past {
  id: number;
  input: string;
  /** as shown */
  shown: string;
  /** as the calculator reads it back */
  text: string;
  angle: Angle;
}
interface Saved {
  angle: Angle;
  style: NumberStyle;
  places: number;
  stored: Stored[];
  past: Past[];
}
const KEY = "mathoml-calculator";
const FRESH: Saved = { angle: "deg", style: "auto", places: 4, stored: [], past: [] };

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
    if (s && Array.isArray(s.stored) && Array.isArray(s.past)) return { ...FRESH, ...s };
  } catch { /* nothing saved, or it cannot be read */ }
  return FRESH;
}

/** A line that begins like this carries on from the last answer. */
const CARRIES_ON = /^\s*([+\-−*×/÷^!%]|mod\b|to\b)/;
const put = (all: Stored[], s: Stored) => [...all.filter((q) => q.name !== s.name), s];
const finePointer = () => window.matchMedia("(pointer: fine)").matches;
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

const SIGN = "apple-clay-surface text-brand text-xl";

function Key({ name, look = "apple-clay-surface text-zinc-900 text-lg", extra, onPress, children }: { name: string; look?: string; extra?: string; onPress: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={name} title={name} onMouseDown={keepFocus} onClick={onPress} className={cn("flex min-h-12 cursor-pointer items-center justify-center rounded-xl font-semibold tabular-nums active:scale-95 lg:min-h-0", look, extra)}>{children}</button>;
}

function shownText(a: Answer, style: NumberStyle, places: number): string {
  if (a.kind === "real") return writtenText(write(a, style, places));
  if (a.complex) return complexText(a.complex);
  if (a.kind === "unit") return unitText(a.text);
  if (a.roots) return a.rows![0].map((v) => `x = ${num(Number(v), 10)}`).join(",  ");
  return a.text;
}

function matrixTex(rows: string[][]) {
  return `\\begin{bmatrix}${rows.map((r) => r.join("&")).join("\\\\")}\\end{bmatrix}`;
}

export function CalculatorStudio() {
  const { goHome, pendingInput } = useMathLab();
  const [first] = useState(load);
  const [angle, setAngle] = useState(first.angle);
  const [style, setStyle] = useState(first.style);
  const [places, setPlaces] = useState(first.places);
  const [stored, setStored] = useState(first.stored);
  const [past, setPast] = useState(first.past);
  const [text, setText] = useState(pendingInput ?? "");
  /** the entered line: its answer stays put although Ans has moved on */
  const [done, setDone] = useState<{ answer: Answer; before: Stored[] } | null>(null);
  const [asked, setAsked] = useState(false); // = was pressed on a line that does not work
  const [asExact, setAsExact] = useState(false);
  const [pad, setPad] = useState<Pad>("main");
  const [tab, setTab] = useState<Tab>("answer");
  const back = useRef(-1); // how far back in the history the up key has gone
  const field = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ angle, style, places, stored, past } satisfies Saved));
    } catch { /* private window or full storage: the calculator still works */ }
  }, [angle, style, places, stored, past]);
  useEffect(() => {
    if (finePointer()) field.current?.focus();
  }, []);
  useEffect(() => {
    const id = setTimeout(() => warmUp(angle), 250);
    return () => clearTimeout(id);
  }, [angle]);
  useLayoutEffect(() => {
    if (caret.current === null) return;
    field.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [text]);

  const late = useDeferredValue(text);
  const live = useMemo(() => (done ? null : calculate(late, angle, stored)), [late, angle, stored, done]);
  const outcome = done?.answer ?? live;
  const answer = outcome?.ok ? outcome : null;
  const before = done?.before ?? stored;
  const exact = answer?.kind === "real" ? exactTex(answer.value!) : null;
  const steps = useMemo(() => (answer && tab === "steps" ? workingOf(answer, angle, before) : []), [answer, angle, before, tab]);
  const forms = useMemo(() => (answer && tab === "answer" ? formsOf(answer, angle) : []), [answer, angle, tab]);
  const memory = stored.find((s) => s.name === "M");

  /* ------------------------------- typing ------------------------------- */

  const change = (next: string, at = next.length) => {
    caret.current = at;
    setText(next);
    setDone(null);
    setAsked(false);
    back.current = -1;
    if (finePointer()) field.current?.focus();
  };
  const type = (add: string, backBy = 0) => {
    if (done) {
      const next = CARRIES_ON.test(add) ? `Ans${add}` : add;
      return change(next, next.length - backBy);
    }
    const from = field.current?.selectionStart ?? text.length;
    const to = field.current?.selectionEnd ?? text.length;
    const picked = text.slice(from, to);
    // A function typed over a selection goes around it
    const whole = picked && backBy === 1 ? add.slice(0, -1) + picked + add.slice(-1) : add;
    change(text.slice(0, from) + whole + text.slice(to), from + whole.length - (picked && backBy === 1 ? 0 : backBy));
  };
  const erase = () => {
    if (done) return change(text);
    const from = field.current?.selectionStart ?? text.length;
    const to = field.current?.selectionEnd ?? text.length;
    if (from !== to) return change(text.slice(0, from) + text.slice(to), from);
    if (!from) return;
    // A function goes in one press: "sin(" and not "sin" with a bracket missing
    const word = text.slice(0, from).match(/(?:[A-Za-z]{2,}\d*|[√∛])\($/)?.[0] ?? "";
    const cut = word.length || 1;
    change(text.slice(0, from - cut) + text.slice(to + (word && text[to] === ")" ? 1 : 0)), from - cut);
  };
  const enter = () => {
    if (done || !text.trim()) return;
    const now = late === text ? live : calculate(text, angle, stored);
    if (!now?.ok) return setAsked(true);
    if (now.kind === "curve") return setTab("answer");
    setDone({ answer: now, before: stored });
    let next = stored;
    if (now.stores) next = put(next, now.stores);
    if (now.kind !== "function" && now.kind !== "truth") next = put(next, { name: "Ans", text: now.text });
    setStored(next);
    setPast((all) => [{ id: Date.now(), input: now.input, shown: now.kind === "function" ? "stored" : shownText(now, style, places), text: now.text, angle }, ...all].slice(0, 100));
  };
  const turn = (next: Angle) => {
    setAngle(next);
    if (!done) return;
    const again = calculate(text, next, done.before);
    setDone(again?.ok ? { ...done, answer: again } : null);
    if (again?.ok && again.kind !== "function" && again.kind !== "truth") setStored((all) => put(again.stores ? put(all, again.stores) : all, { name: "Ans", text: again.text }));
  };
  const keep = (sign: "+" | "-") => {
    if (answer?.kind !== "real") return;
    const sum = calculate(`${memory ? "M" : "0"} ${sign} (${answer.text})`, angle, stored);
    if (sum?.ok) setStored((all) => put(all, { name: "M", text: sum.text }));
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      enter();
    } else if (e.key === "Escape") change("");
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const to = Math.max(-1, Math.min(past.length - 1, back.current + (e.key === "ArrowUp" ? 1 : -1)));
      change(to < 0 ? "" : past[to].input);
      back.current = to;
    } else if (done && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      type(e.key);
    }
  };
  const exportAll = () => save(["Calculation,Answer,Angles", ...[...past].reverse().map((p) => [p.input, p.shown, p.angle].map((c) => `"${(/^[=+@]/.test(c) ? `'${c}` : c).replace(/"/g, '""')}"`).join(","))].join("\n"), "calculations.csv", "text/csv");

  /* -------------------------------- view -------------------------------- */

  const shown = answer ? shownText(answer, style, places) : "";
  const written = answer?.kind === "real" ? write(answer, style, places) : null;
  const size = shown.length > 34 ? "text-xl sm:text-2xl" : shown.length > 20 ? "text-2xl sm:text-3xl" : "text-4xl sm:text-5xl";
  const error = outcome && !outcome.ok ? outcome.error : "";

  const small = "glass-pill text-[12px] text-zinc-600 disabled:cursor-default disabled:opacity-40";

  return (
    <div className="-mx-4 -mt-2 sm:-mx-8 sm:-mt-4">
      <div className="home-grid space-y-3 sm:space-y-4">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <span className="apple-clay-indigo flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-white"><Calculator className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h1 className="brand-wordmark text-xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-2xl">Scientific <span className="font-editorial text-brand">Calculator</span></h1>
            <p className="mt-0.5 truncate text-xs text-zinc-500">Answers as you type, exact where they can be, with the working.</p>
          </div>
          <button type="button" onClick={goHome} className="glass-pill inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-zinc-700"><ArrowLeft className="h-3.5 w-3.5" /> Home</button>
        </header>

        <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:h-[clamp(580px,calc(100svh-178px),860px)] lg:grid-cols-[minmax(0,1fr)_minmax(340px,29%)]">
          <section aria-label="Calculator" className="relative min-h-0 min-w-0">
            <Frost className="apple-glass-card rounded-[22px]" />
            <div className="relative flex h-full flex-col gap-3 p-3 sm:p-4">
              {/* Display */}
              <div className="rounded-2xl border border-white/80 bg-zinc-200/40 p-3 shadow-inner dark:border-white/10 sm:px-5">
                <div className="flex items-center gap-2">
                  <Segments label="Angles" value={angle} options={ANGLES} onChange={turn} />
                  {memory && <button type="button" onMouseDown={keepFocus} onClick={() => type("M")} title="Use the memory" className="glass-pill h-7 max-w-40 cursor-pointer truncate rounded-full px-2.5 text-[11px] font-medium text-zinc-700 max-sm:hidden">M = {num(Number(memory.text), 8)}</button>}
                  <span className="flex-1" />
                  <PhotoButton onRead={(f) => change(f)} />
                  <Popover>
                    <PopoverTrigger aria-label="Number style" title="Number style" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-zinc-700"><Settings2 className="h-4 w-4" /></PopoverTrigger>
                    <PopoverContent align="end" sideOffset={8} className="w-72 rounded-2xl p-4">
                      <PanelTitle>How answers are written</PanelTitle>
                      <Segments label="Number style" value={style} options={STYLES} onChange={setStyle} wide />
                      {style === "auto" ? <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">Up to 12 digits, with powers of ten only when a number needs them.</p> : (
                        <label className="mt-4 block text-[12px] text-zinc-700">
                          <span className="mb-2 flex justify-between"><span>Digits after the point</span><b className="tabular-nums">{places}</b></span>
                          <Slider aria-label="Digits after the point" min={0} max={12} step={1} value={[places]} onValueChange={([v]) => setPlaces(v)} />
                        </label>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
                <input
                  ref={field}
                  value={text}
                  onChange={(e) => {
                    caret.current = null; // the browser places the cursor itself here
                    setText(e.target.value);
                    setDone(null);
                    setAsked(false);
                    back.current = -1;
                  }}
                  onKeyDown={onKey}
                  aria-label="Calculation"
                  placeholder="Type a calculation, or use the keys"
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="off"
                  className="mt-2 w-full bg-transparent font-mono text-base text-zinc-900 outline-none placeholder:font-sans placeholder:text-zinc-500 sm:text-lg"
                />
                <div className="flex h-[92px] items-end justify-between gap-4">
                  <div className="max-h-full min-w-0 max-w-[45%] overflow-hidden pb-1 text-sm text-zinc-500 max-sm:hidden">
                    {outcome && "tex" in outcome && <MathText tex={outcome.tex} />}
                  </div>
                  <div className="ml-auto flex max-h-full min-w-0 items-end gap-2">
                    <output aria-live="polite" className={cn("min-w-0 overflow-x-auto overflow-y-hidden whitespace-nowrap text-right font-semibold leading-tight tracking-tight tabular-nums", size, done ? "text-zinc-900" : "text-zinc-500")}>
                      {asked && error ? <span className="block whitespace-normal text-sm font-medium tracking-normal text-rose-600">{error}</span>
                        : !answer ? (text ? "" : <span className="text-zinc-400">0</span>)
                        : answer.kind === "curve" ? <span className="text-base font-medium tracking-normal">A curve in x</span>
                        : answer.kind === "function" ? <span className="text-base font-medium tracking-normal">{done ? `Stored. Try ${answer.stores!.name}(3)` : "Press = to store this function"}</span>
                        : answer.kind === "matrix" && !answer.roots ? <MathText tex={matrixTex(answer.rows!)} className="text-base" />
                        : exact && asExact ? <MathText tex={exact} className="text-3xl" />
                        : written ? <>{written.digits}{written.power !== undefined && <span className="text-[0.7em]"> × 10<sup>{String(written.power).replace("-", "−")}</sup></span>}</>
                        : shown}
                    </output>
                    {answer && answer.kind !== "curve" && answer.kind !== "function" && (
                      <div className="flex shrink-0 flex-col gap-1.5 pb-1">
                        {exact && <button type="button" onMouseDown={keepFocus} aria-pressed={asExact} onClick={() => setAsExact(!asExact)} title="Switch between exact and decimal" className="glass-pill h-7 cursor-pointer rounded-lg px-2 text-[11px] font-medium text-zinc-700">{asExact ? "0.00" : "Exact"}</button>}
                        <button type="button" onMouseDown={keepFocus} onClick={() => copyText(answer.text, "Answer copied")} aria-label="Copy the answer" title="Copy the answer" className="glass-pill flex h-7 cursor-pointer items-center justify-center rounded-lg px-2 text-zinc-700"><Copy className="h-3.5 w-3.5" /></button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Keys */}
              <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-4">
                <div className="flex min-h-0 min-w-0 flex-col gap-2.5">
                  <div className="overflow-x-auto overflow-y-hidden [scrollbar-width:none]"><Segments label="Keys" value={pad} options={PADS} onChange={setPad} /></div>
                  {pad === "calc" ? (
                    <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 lg:grid-rows-4">
                      {CALCULUS.map((k) => (
                        <button key={k.name} type="button" onMouseDown={keepFocus} onClick={() => type(k.add, k.back)} className="glass-pill flex min-h-14 min-w-0 cursor-pointer items-center gap-3 overflow-hidden rounded-xl px-3 text-left lg:min-h-0">
                          <span className="w-10 shrink-0 text-center text-[13px] text-brand"><MathText tex={k.tex} className={k.name === "Matrix" ? "text-[9px]" : ""} /></span>
                          <span className="min-w-0"><span className="block truncate text-[13px] font-semibold text-zinc-900">{k.name}</span><span className="block truncate text-[11px] text-zinc-500">{k.note}</span></span>
                        </button>
                      ))}
                    </div>
                  ) : pad === "consts" ? (
                    <div className="grid max-h-80 min-h-0 flex-1 auto-rows-min grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:max-h-none">
                      {CONSTANTS.map((c) => (
                        <button key={c.name} type="button" onMouseDown={keepFocus} onClick={() => type(c.name)} className="glass-pill flex min-w-0 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left">
                          <span className="w-8 shrink-0 text-center text-brand"><MathText tex={c.tex} /></span>
                          <span className="min-w-0"><span className="block truncate text-[12.5px] font-semibold text-zinc-900">{c.label}</span><span className="block truncate text-[11px] tabular-nums text-zinc-500">{constantValue(c.name)}</span></span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="grid min-h-0 flex-1 grid-cols-6 gap-1.5 sm:gap-2 lg:grid-rows-5">
                      {(pad === "main" ? MAIN : pad === "more" ? MORE : UNITS).map(([label, add, by]) => (
                        <button key={label} type="button" title={add.trim()} onMouseDown={keepFocus} onClick={() => type(add, by)} className="glass-pill min-h-11 cursor-pointer rounded-xl text-[13px] font-medium text-zinc-700 active:scale-95 lg:min-h-0">{label}</button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="grid min-h-0 grid-cols-5 gap-1.5 sm:gap-2 lg:grid-rows-[36px_repeat(5,minmax(0,1fr))]">
                  <Key name="Clear the memory" look={small} extra="min-h-9" onPress={() => setStored((all) => all.filter((s) => s.name !== "M"))}>MC</Key>
                  <Key name="Use the memory" look={small} extra="min-h-9" onPress={() => memory && type("M")}>MR</Key>
                  <Key name="Add the answer to the memory" look={small} extra="min-h-9" onPress={() => keep("+")}>M+</Key>
                  <Key name="Take the answer from the memory" look={small} extra="min-h-9" onPress={() => keep("-")}>M−</Key>
                  <Key name="Use the last answer" look={small} extra="min-h-9" onPress={() => type("Ans")}>Ans</Key>
                  <Key name="Open bracket" look="glass-pill text-zinc-700 text-base" onPress={() => type("(")}>(</Key>
                  <Key name="Close bracket" look="glass-pill text-zinc-700 text-base" onPress={() => type(")")}>)</Key>
                  <Key name="Percent" look="glass-pill text-zinc-700 text-base" onPress={() => type("%")}>%</Key>
                  <Key name="Delete" look="glass-pill text-rose-600" onPress={erase}><Delete className="h-5 w-5" /></Key>
                  <Key name="Clear everything" look="glass-pill text-rose-600 text-sm" onPress={() => change("")}>AC</Key>
                  {["7", "8", "9"].map((d) => <Key key={d} name={d} onPress={() => type(d)}>{d}</Key>)}<Key name="Divide" look={SIGN} onPress={() => type("÷")}>÷</Key><Key name="Power" look="apple-clay-surface text-brand text-base" onPress={() => type("^")}>xʸ</Key>
                  {["4", "5", "6"].map((d) => <Key key={d} name={d} onPress={() => type(d)}>{d}</Key>)}<Key name="Multiply" look={SIGN} onPress={() => type("×")}>×</Key><Key name="Square root" look="apple-clay-surface text-brand text-base" onPress={() => type("√()", 1)}>√</Key>
                  {["1", "2", "3"].map((d) => <Key key={d} name={d} onPress={() => type(d)}>{d}</Key>)}<Key name="Subtract" look={SIGN} onPress={() => type("−")}>−</Key>
                  <Key name="Equals" look="apple-clay-blue text-white text-2xl" extra="row-span-2" onPress={enter}>=</Key>
                  <Key name="0" onPress={() => type("0")}>0</Key><Key name="." onPress={() => type(".")}>.</Key><Key name="Times a power of ten" look="apple-clay-surface text-zinc-900 text-sm" onPress={() => type("×10^")}>×10ˣ</Key><Key name="Add" look={SIGN} onPress={() => type("+")}>+</Key>
                </div>
              </div>
            </div>
          </section>

          <aside aria-label="Details" className="relative min-h-0 min-w-0">
            <Frost className="apple-glass-card rounded-[22px]" />
            <div className="relative flex h-full flex-col p-3 sm:p-4">
              <Segments label="Details" value={tab} options={TABS} onChange={setTab} wide />
              <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1 max-lg:max-h-[560px]">
                {tab === "answer" && (
                  answer?.kind === "curve" ? <CurveView answer={answer} angle={angle} />
                    : answer?.roots ? <Roots values={answer.rows![0].map(Number)} onUse={(v) => change(String(v))} />
                    : answer && forms.length ? (
                      <ul className="space-y-1.5">
                        {forms.map((f) => (
                          <li key={f.label}>
                            <button type="button" onClick={() => copyText(f.text, `${f.label} copied`)} title="Copy" className="group w-full cursor-pointer rounded-xl px-3 py-2 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.07]">
                              <span className="flex items-center justify-between text-[11px] text-zinc-500">{f.label}<Copy className="h-3 w-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" /></span>
                              <span className="mt-0.5 block break-all text-[15px] font-medium tabular-nums text-zinc-900">{f.tex ? <MathText tex={f.tex} className="py-1" /> : f.text}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : error && text ? <p className="px-1 text-[13px] leading-relaxed text-zinc-600">{error}</p>
                    : answer ? <p className="px-1 text-[13px] leading-relaxed text-zinc-600">There is no other way to write this answer.</p>
                    : (
                      <>
                        <PanelTitle>Try one of these</PanelTitle>
                        <ul className="space-y-2">
                          {TRY.map((t) => (
                            <li key={t.sum}><button type="button" onClick={() => change(t.sum)} className="glass-pill w-full cursor-pointer rounded-xl px-3.5 py-2.5 text-left"><span className="block truncate font-mono text-[13px] text-zinc-900">{t.sum}</span><span className="mt-0.5 block text-[11px] text-zinc-500">{t.note}</span></button></li>
                          ))}
                        </ul>
                      </>
                    )
                )}

                {tab === "steps" && (steps.length ? (
                  <ol className="space-y-1">
                    {answer && <li className="overflow-x-auto overflow-y-hidden rounded-xl px-3 py-2 text-[15px] text-zinc-900"><MathText tex={answer.tex} /></li>}
                    {steps.map((s, i) => (
                      <li key={i} className="flex gap-3 rounded-xl px-3 py-2">
                        <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold", i === steps.length - 1 ? "apple-clay-blue text-white" : "apple-clay-surface text-zinc-700")}>{i + 1}</span>
                        <div className="min-w-0 flex-1"><p className="text-[12px] text-zinc-500">{s.title}</p><div className="overflow-x-auto overflow-y-hidden py-1.5 text-[15px] text-zinc-900"><MathText tex={`= ${s.tex}`} /></div></div>
                      </li>
                    ))}
                  </ol>
                ) : <p className="px-1 text-[13px] leading-relaxed text-zinc-600">{answer ? "Steps are shown for sums that come to a real number in more than one move." : "Type a calculation to see it worked out one operation at a time."}</p>)}

                {tab === "history" && (past.length ? (
                  <>
                    <div className="mb-2 flex justify-end gap-2">
                      <button type="button" onClick={exportAll} className="glass-pill inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11px] font-medium text-zinc-700"><Download className="h-3 w-3" /> CSV</button>
                      <button type="button" onClick={() => setPast([])} className="glass-pill inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11px] font-medium text-zinc-700"><Trash2 className="h-3 w-3" /> Clear</button>
                    </div>
                    <ul>
                      {past.map((p) => (
                        <li key={p.id} className="flex items-center gap-1 rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.07]">
                          <button type="button" onClick={() => { if (p.angle !== angle) setAngle(p.angle); change(p.input); }} title="Open this calculation again" className="min-w-0 flex-1 cursor-pointer px-3 py-2 text-left">
                            <span className="block truncate font-mono text-[12px] text-zinc-500">{p.input}</span>
                            <span className="block truncate text-[15px] font-semibold tabular-nums text-zinc-900">{p.shown}</span>
                          </button>
                          {p.shown !== "stored" && <button type="button" onMouseDown={keepFocus} onClick={() => type(/^-|[ e]/.test(p.text) ? `(${p.text})` : p.text)} aria-label={`Use the answer ${p.shown}`} title="Use this answer" className="mr-1 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-zinc-500 hover:text-brand"><CornerDownLeft className="h-4 w-4" /></button>}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : <p className="px-1 text-[13px] leading-relaxed text-zinc-600">Everything you enter with = is kept here, also after you close the page.</p>)}

                {tab === "stored" && (
                  <>
                    <ul>
                      {stored.map((s) => (
                        <li key={s.name} className="flex items-center gap-1 rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.07]">
                          <button type="button" onMouseDown={keepFocus} onClick={() => type(s.args ? `${s.name}()` : s.name, s.args ? 1 : 0)} title="Use in the calculation" className="min-w-0 flex-1 cursor-pointer truncate px-3 py-2.5 text-left font-mono text-[13px] text-zinc-900"><b className="text-brand">{s.name}{s.args && `(${s.args.join(", ")})`}</b> = {s.text}</button>
                          <button type="button" onClick={() => setStored((all) => all.filter((q) => q.name !== s.name))} aria-label={`Forget ${s.name}`} title="Forget" className="mr-1 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-zinc-500 hover:text-rose-600"><X className="h-4 w-4" /></button>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 px-1 text-[13px] leading-relaxed text-zinc-600">Store a value with <code className="font-mono text-zinc-900">r = 5</code> or a function with <code className="font-mono text-zinc-900">f(x) = x^2 + 1</code>, then use <code className="font-mono text-zinc-900">r</code> and <code className="font-mono text-zinc-900">f(3)</code> in any calculation.</p>
                  </>
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

function Roots({ values, onUse }: { values: number[]; onUse: (v: number) => void }) {
  return (
    <>
      <PanelTitle>{values.length === 1 ? "One solution" : `${values.length} solutions`}</PanelTitle>
      <ul className="space-y-1.5">
        {values.map((v, i) => {
          const exact = exactTex(v);
          return (
            <li key={i}><button type="button" onClick={() => onUse(v)} title="Use this number" className="glass-pill flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-[15px] font-medium tabular-nums text-zinc-900"><span>x = {num(v, 12)}</span>{exact && <MathText tex={exact} className="text-zinc-600" />}</button></li>
          );
        })}
      </ul>
      <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">Real solutions in the range searched, which is −100 to 100 unless you give one: <code className="font-mono">solve(x^2 = 5, x, 0, 500)</code></p>
    </>
  );
}

function CurveView({ answer, angle }: { answer: Answer; angle: Angle }) {
  const { blue } = useInk();
  const turning = /\b(sin|cos|tan|sec|csc|cot)\b/.test(answer.text);
  const wide = turning && angle !== "rad" ? (angle === "deg" ? 360 : 400) : 10;
  const [own, setOwn] = useState<[number, number] | null>(null);
  const [from, to] = own ?? [-wide, wide];
  const [here, setHere] = useState<number | null>(null);
  const f = answer.curve!;
  const x = here !== null && here >= from && here <= to ? here : (from + to) / 2;
  const range = useMemo<[number, number]>(() => [from, to], [from, to]);
  const roots = useMemo(() => rootsOf(f, from, to, 800), [f, from, to]);
  const table = useMemo(() => Array.from({ length: 11 }, (_, i) => {
    const at = from + ((to - from) * i) / 10;
    return [at, f(at)];
  }), [f, from, to]);
  return (
    <>
      <PanelTitle extra={<span className="flex items-center gap-1.5 text-[11px] text-zinc-500"><End label="x from" value={from} ok={(n) => n < to} onChange={(n) => setOwn([n, to])} /> to <End label="x to" value={to} ok={(n) => n > from} onChange={(n) => setOwn([from, n])} /></span>}>Curve</PanelTitle>
      <div className="h-[210px]"><LineChart f={f} range={range} here={x} color={blue()} name={`y = ${answer.text}`} tangent={false} onHover={(v) => v !== null && setHere(v)} onPick={setHere} /></div>
      <p className="mt-2 text-[12px] tabular-nums text-zinc-700">x = {num(x)}, y = {num(f(x), 6)}</p>
      <p className="mt-3 text-[12px] leading-relaxed text-zinc-500">{roots.length ? <>Crosses zero at x = <span className="tabular-nums text-zinc-900">{roots.slice(0, 8).map((r) => num(r, 6)).join(", ")}{roots.length > 8 && ` and ${roots.length - 8} more`}</span></> : "Does not reach zero in this range"}</p>
      <table className="mt-4 w-full text-[13px] tabular-nums">
        <thead><tr className="text-left text-[11px] text-zinc-500"><th className="pb-1.5 font-medium">x</th><th className="pb-1.5 text-right font-medium">y</th></tr></thead>
        <tbody>{table.map(([a, b]) => <tr key={a} className="border-t border-black/[0.06] text-zinc-900 dark:border-white/[0.08]"><td className="py-1.5">{num(a)}</td><td className="py-1.5 text-right">{num(b, 8)}</td></tr>)}</tbody>
      </table>
    </>
  );
}
