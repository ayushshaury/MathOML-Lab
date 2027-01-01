"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Copy, Eye, EyeOff, Plus, X } from "lucide-react";
import { MathText } from "@/components/math/MathText";
import { Dial, Stat } from "@/components/surface/panels";
import { copyText, End, MathKeys, num, PanelTitle, PhotoButton, Rule, Segments, Toggle, type MathKey } from "@/components/surface/parts";
import { differentiateSteps } from "@/lib/math/differentiate";
import { integrateSteps } from "@/lib/math/integrals";
import { exact, readLine, taylor, type AreaFacts, type Curve, type Line, type Newton, type Rule as StripRule, type Spot, type SpotKind, type Study, type Values } from "@/lib/math/curve";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { READY, type Ready } from "./library";
import { LINE_COLORS, paintLine } from "./paint";
import { spotMark } from "./plane";

/** A number as people write it: 2π/3 rather than 2.0944 */
export const say = (v: number, digits = 5) => exact(v) ?? num(v, digits);

/* ------------------------------------------------------------------ */
/* Lines                                                               */
/* ------------------------------------------------------------------ */

export interface Row {
  id: number;
  text: string;
  on: boolean;
  /** range of t, when the visitor has set one */
  t: [number, number] | null;
}
export const MAX_ROWS = 8;

const KEYS: MathKey[] = [
  ["x²", "^2", 0], ["xⁿ", "^", 0], ["√", "sqrt()", 1], ["|x|", "abs()", 1], ["π", "pi", 0], ["e", "e", 0], ["sin", "sin()", 1], ["cos", "cos()", 1], ["tan", "tan()", 1], ["eˣ", "exp()", 1], ["ln", "log()", 1], ["log₁₀", "log10()", 1],
  ["=", " = ", 0], ["≤", " <= ", 0], ["≥", " >= ", 0], ["r =", "r = ", 0], ["θ", "theta", 0], ["(x, y)", "(, )", 3], ["a", "a", 0], ["min", "min(, )", 3], ["max", "max(, )", 3], ["⌊x⌋", "floor()", 1], ["arctan", "atan()", 1], ["y", "y", 0],
];
const KIND_LABEL: Record<Line["kind"], string> = { y: "Curve", x: "Sideways curve", relation: "Relation", param: "Drawn by t", polar: "Polar", points: "Points" };

const KINDS: { id: Ready["kind"] | "all"; label: string }[] = [{ id: "all", label: "All" }, { id: "curves", label: "Curves" }, { id: "waves", label: "Waves" }, { id: "shapes", label: "Shapes" }, { id: "regions", label: "Regions" }, { id: "sliders", label: "Sliders" }];

const Thumb = memo(function Thumb({ item }: { item: Ready }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { dark, line } = useInk();
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (!c) return;
    const [W, H] = [112, 72];
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, W, H);
    let { x, y } = item.view;
    if (item.equal) {
      const unit = Math.max((x[1] - x[0]) / W, (y[1] - y[0]) / H);
      const mid = (r: [number, number]) => (r[0] + r[1]) / 2;
      [x, y] = [[mid(x) - (unit * W) / 2, mid(x) + (unit * W) / 2], [mid(y) - (unit * H) / 2, mid(y) + (unit * H) / 2]];
    }
    const frame = { x0: x[0], x1: x[1], y0: y[0], y1: y[1], w: W, h: H };
    c.strokeStyle = line(0.12);
    c.lineWidth = 1;
    c.beginPath();
    const [ox, oy] = [(-x[0] / (x[1] - x[0])) * W, (y[1] / (y[1] - y[0])) * H];
    c.moveTo(ox, 0);
    c.lineTo(ox, H);
    c.moveTo(0, oy);
    c.lineTo(W, oy);
    c.stroke();
    item.lines.forEach((text, i) => {
      const read = readLine(text);
      if (!("error" in read)) paintLine(c, read.build(item.values ?? {}), frame, { color: LINE_COLORS[dark ? "dark" : "light"][i], width: 1.7, fill: 0.2, range: [0, item.name === "Butterfly" ? 12 * Math.PI : 2 * Math.PI] });
    });
  }, [item, dark, line]);
  return <canvas ref={ref} width={224} height={144} aria-hidden className="block aspect-[14/9] w-full rounded-[10px] bg-zinc-200/30 ring-1 ring-black/[0.07] dark:ring-white/10" />;
});

export function LinesPanel({ rows, reads, active, ranges, onActive, onText, onToggle, onRemove, onAdd, onRange, onReady, current }: {
  rows: Row[]; reads: (Line | { error: string })[]; active: number; ranges: Map<number, [number, number]>;
  onActive: (id: number) => void; onText: (id: number, text: string) => void; onToggle: (id: number) => void; onRemove: (id: number) => void; onAdd: (text?: string) => void; onRange: (id: number, t: [number, number]) => void; onReady: (item: Ready) => void; current: string;
}) {
  const { dark } = useInk();
  const list = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<(typeof KINDS)[number]["id"]>("all");
  const colors = LINE_COLORS[dark ? "dark" : "light"];
  const type = (add: string, backBy: number) => {
    const row = rows.find((r) => r.id === active) ?? rows[0];
    const el = list.current?.querySelector<HTMLInputElement>(`input[data-row="${row.id}"]`);
    const [a, b] = [el?.selectionStart ?? row.text.length, el?.selectionEnd ?? row.text.length];
    onText(row.id, row.text.slice(0, a) + add + row.text.slice(b));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(a + add.length - backBy, a + add.length - backBy);
    });
  };
  return (
    <>
      <div ref={list} className="space-y-2">
        {rows.map((row, i) => {
          const read = reads[i];
          const bad = "error" in read ? read.error : null;
          const on = row.id === active;
          const range = ranges.get(row.id);
          return (
            <div key={row.id} className={cn("rounded-2xl border transition-colors", on ? "border-brand/40 bg-zinc-200/30" : "border-white/70 bg-zinc-200/30 dark:border-white/[0.07]", bad && "border-amber-500/60")}>
              <div className="flex h-11 items-center gap-1.5 pl-2 pr-1">
                <button type="button" onClick={() => onToggle(row.id)} aria-pressed={row.on} aria-label={row.on ? `Hide line ${i + 1}` : `Show line ${i + 1}`} title={row.on ? "Hide" : "Show"} className="group relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[11px] font-bold text-white transition-opacity" style={{ background: row.on ? colors[i] : "transparent", boxShadow: row.on ? undefined : `inset 0 0 0 2px ${colors[i]}`, color: row.on ? "#fff" : colors[i] }}>
                  <span className="group-hover:hidden">{i + 1}</span>
                  {row.on ? <Eye className="hidden h-3.5 w-3.5 group-hover:block" /> : <EyeOff className="hidden h-3.5 w-3.5 group-hover:block" />}
                </button>
                <input
                  data-row={row.id}
                  value={row.text}
                  onFocus={() => onActive(row.id)}
                  onChange={(e) => onText(row.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onAdd();
                    if (e.key === "Backspace" && !row.text && rows.length > 1) {
                      e.preventDefault();
                      onRemove(row.id);
                    }
                  }}
                  aria-label={`Line ${i + 1}`}
                  aria-invalid={!!bad}
                  placeholder="sin(x)"
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="off"
                  className="h-full min-w-0 flex-1 bg-transparent px-1.5 font-mono text-[14px] text-zinc-900 outline-none placeholder:text-zinc-400"
                />
                {rows.length > 1 && <button type="button" onClick={() => onRemove(row.id)} aria-label={`Remove line ${i + 1}`} title="Remove" className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-400 hover:text-zinc-900"><X className="h-4 w-4" /></button>}
              </div>
              {bad ? <p role="status" className="px-3 pb-2.5 text-xs text-amber-700 dark:text-amber-400">{bad}</p> : on && !("error" in read) && (
                <div className="flex items-center gap-3 px-3 pb-2.5">
                  <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden py-0.5 text-[14px] text-zinc-900 [scrollbar-width:none]"><MathText tex={read.tex} /></div>
                  {range ? (
                    <span className="flex shrink-0 items-center gap-1 text-[11px] text-zinc-500">
                      {read.kind === "polar" ? "θ" : "t"}
                      <End label={`Line ${i + 1} from`} value={range[0]} ok={(n) => n < range[1]} onChange={(n) => onRange(row.id, [n, range[1]])} /> to
                      <End label={`Line ${i + 1} to`} value={range[1]} ok={(n) => n > range[0]} onChange={(n) => onRange(row.id, [range[0], n])} />
                    </span>
                  ) : <span className="shrink-0 text-[11px] text-zinc-500">{KIND_LABEL[read.kind]}</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-2.5 flex items-center gap-2">
        <button type="button" disabled={rows.length >= MAX_ROWS} onClick={() => onAdd()} className="apple-clay-primary inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40"><Plus className="h-3.5 w-3.5" /> Add line</button>
        <span className="flex-1 text-[11px] text-zinc-500">{rows.length >= MAX_ROWS ? "Eight lines is the most" : ""}</span>
        <MathKeys keys={KEYS} note="Any other letter, such as a or b, becomes a slider you can play." onType={type} />
        <PhotoButton onRead={(formula) => onText(active, formula)} />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-zinc-500">
        Also try <Try text="x^2 + y^2 = 9" onUse={onAdd} />, <Try text="y > x^2" onUse={onAdd} />, <Try text="r = 2*sin(3θ)" onUse={onAdd} />, <Try text="(cos(t), sin(2t))" onUse={onAdd} /> or <Try text="(1, 2)" onUse={onAdd} />.
      </p>

      <Rule />
      <PanelTitle>Ready-made graphs</PanelTitle>
      <div className="mb-3 flex flex-wrap gap-1" role="group" aria-label="Kind of graph">
        {KINDS.map((k) => (
          <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)} className={cn("cursor-pointer rounded-full px-2 py-1 text-[11px] font-medium transition-all", kind === k.id ? "apple-clay-primary text-primary-foreground" : "glass-pill text-zinc-700")}>{k.label}</button>
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-x-2.5 gap-y-3 sm:max-lg:grid-cols-4">
        {READY.filter((r) => kind === "all" || r.kind === kind).map((item) => {
          const on = current === item.lines.join("\n");
          return (
            <li key={item.name}>
              <button type="button" aria-pressed={on} onClick={() => onReady(item)} className="group w-full cursor-pointer text-left">
                <span className={cn("block rounded-[11px] transition-shadow", on ? "ring-2 ring-brand" : "group-hover:ring-2 group-hover:ring-black/10 dark:group-hover:ring-white/20")}><Thumb item={item} /></span>
                <span className={cn("mt-1.5 block truncate text-xs", on ? "font-semibold text-zinc-900" : "font-medium text-zinc-700")}>{item.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Try({ text, onUse }: { text: string; onUse: (text: string) => void }) {
  return <button type="button" onClick={() => onUse(text)} className="cursor-pointer rounded-md bg-zinc-200/50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800 hover:bg-zinc-200">{text}</button>;
}

/* ------------------------------------------------------------------ */
/* Which line is being looked at                                       */
/* ------------------------------------------------------------------ */

export function Picker({ rows, reads, active, onActive }: { rows: Row[]; reads: (Line | { error: string })[]; active: number; onActive: (id: number) => void }) {
  const { dark } = useInk();
  const usable = rows.map((r, i) => ({ r, i, read: reads[i] })).filter((x) => !("error" in x.read) && x.r.on);
  const read = usable.find((x) => x.r.id === active)?.read;
  return (
    <div className="mb-4 flex items-center gap-2">
      {usable.length > 1 && (
        <div className="flex gap-1.5" role="group" aria-label="Line to examine">
          {usable.map(({ r, i }) => (
            <button key={r.id} type="button" aria-pressed={r.id === active} aria-label={`Line ${i + 1}`} onClick={() => onActive(r.id)} className={cn("flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[11px] font-bold text-white transition-shadow", r.id === active && "ring-2 ring-zinc-900 ring-offset-2 ring-offset-white dark:ring-offset-zinc-100")} style={{ background: LINE_COLORS[dark ? "dark" : "light"][i] }}>{i + 1}</button>
          ))}
        </div>
      )}
      <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden py-0.5 pl-1 text-[14px] text-zinc-900 [scrollbar-width:none]">{read && !("error" in read) && <MathText tex={read.tex} />}</div>
    </div>
  );
}

const NEEDS = "This part needs a line of the form y = f(x). Pick one above, or type one in Lines.";
export const Needs = () => <p className="text-xs leading-relaxed text-zinc-600">{NEEDS}</p>;

/* ------------------------------------------------------------------ */
/* Analyse                                                             */
/* ------------------------------------------------------------------ */

const SPOT_NAME: Record<SpotKind, [string, string]> = { root: ["Root", "roots"], start: ["Meets the y axis", "y axis"], max: ["Peak", "peaks"], min: ["Low point", "lows"], bend: ["Bend changes", "bend changes"], cross: ["Crossing", "crossings"], hole: ["Missing point", "missing points"] };

function SpotMark({ kind }: { kind: SpotKind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { dark } = useInk();
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, 36, 36);
    spotMark(c, 18, 18, kind, 10, dark);
  }, [kind, dark]);
  return <canvas ref={ref} width={36} height={36} aria-hidden className="h-[18px] w-[18px] shrink-0" />;
}

export interface Shows {
  spots: boolean;
  tangent: boolean;
  circle: boolean;
  slope: boolean;
  bend: boolean;
  walls: boolean;
}

export const AnalysePanel = memo(function AnalysePanel({ line, values, x, y, slope, bend, pinned, study, crosses, shows, onShows, onGo }: {
  line: Line; values: Values; x: number; y: number; slope: number; bend: number; pinned: boolean; study: Study | null; crosses: Spot[]; shows: Shows; onShows: (s: Partial<Shows>) => void; onGo: (s: Spot) => void;
}) {
  const [more, setMore] = useState(false);
  const formulas = useMemo(() => {
    const work = (order: number) => {
      try {
        const tex = differentiateSteps(line.node!.toString(), "x", order).resultTex;
        return tex && tex.length < 420 ? tex.replace(/\\mathrm\{([a-zA-Z])\}/g, "$1").replace(/^.*?=\s*/, "") : null;
      } catch {
        return null;
      }
    };
    return [work(1), work(2)];
  }, [line]);
  const real = Number.isFinite(y);
  const plain = (v: number) => num(v, 5).replace("−", "-");
  const plus = (v: number) => `${v < 0 ? "-" : "+"} ${plain(Math.abs(v))}`;
  const straight = (m: number) => `y = ${plain(m)}x ${plus(y - m * x)}`;
  const radius = Math.abs(bend) < 1e-7 ? Infinity : (1 + slope * slope) ** 1.5 / Math.abs(bend);
  const spots = study ? [...study.spots, ...crosses] : null;
  const counts = (["root", "max", "min", "bend", "cross", "hole"] as const).map((k) => [k, spots?.filter((s) => s.kind === k).length ?? 0] as const).filter(([, n]) => n);
  const far = (f: Study["far"][number]) => `y = ${f.m ? `${f.m === 1 ? "" : f.m === -1 ? "−" : num(f.m)}x${f.b ? ` ${f.b < 0 ? "−" : "+"} ${say(Math.abs(f.b))}` : ""}` : say(f.b)}${f.side === "both" ? "" : f.side === "left" ? " (far left)" : " (far right)"}`;
  const letters = line.letters.length > 0 && line.letters.map((v) => `${v} = ${num(values[v] ?? 1, 3)}`).join(", ");
  return (
    <>
      <PanelTitle extra={<span className="text-[11px] text-zinc-500">{pinned ? "Pinned" : "Under the pointer"}</span>}>At x = {say(x, 4)}</PanelTitle>
      {real ? (
        <>
          <dl className="grid grid-cols-3 gap-3">
            <Stat label="Height" value={say(y)} />
            <Stat label="Slope" value={num(slope)} note={Number.isFinite(slope) ? `${((Math.atan(slope) * 180) / Math.PI).toFixed(1).replace("-", "−")}°` : undefined} />
            <Stat label="Curves" value={!Number.isFinite(bend) ? "none" : Math.abs(bend) < 1e-6 ? "straight" : bend > 0 ? "upwards" : "downwards"} note={Number.isFinite(radius) && radius < 1e5 ? `radius ${num(radius, 3)}` : undefined} />
          </dl>
          {Number.isFinite(slope) && (
            <div className="mt-3 space-y-1 rounded-xl bg-zinc-200/40 px-3 py-2 text-[11px]">
              {([["Tangent", straight(slope)], ...(Math.abs(slope) > 1e-9 ? [["At right angles", straight(-1 / slope)]] : [])] as [string, string][]).map(([name, text]) => (
                <div key={name} className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-zinc-500">{name}</span>
                  <span className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-zinc-900 [scrollbar-width:none]">{text}</span>
                  <button type="button" aria-label={`Copy: ${name}`} title="Copy" onClick={() => copyText(text, "Copied")} className="cursor-pointer text-zinc-500 hover:text-zinc-900"><Copy className="h-3 w-3" /></button>
                </div>
              ))}
            </div>
          )}
        </>
      ) : <p className="text-xs leading-relaxed text-zinc-600">The curve has no value here. Pick another point.</p>}

      <Rule />
      <PanelTitle>Draw on the graph</PanelTitle>
      <Toggle label="Special points" on={shows.spots} onChange={(spots) => onShows({ spots })} />
      <Toggle label="Tangent line" on={shows.tangent} onChange={(tangent) => onShows({ tangent })} />
      <Toggle label="Circle that fits the bend" on={shows.circle} onChange={(circle) => onShows({ circle })} />
      <Toggle label="Slope curve, dashed" on={shows.slope} onChange={(slope) => onShows({ slope })} />
      <Toggle label="Bend curve, dotted" on={shows.bend} onChange={(bend) => onShows({ bend })} />
      <Toggle label="Asymptotes" on={shows.walls} onChange={(walls) => onShows({ walls })} />

      <Rule />
      <PanelTitle extra={<span className="text-[11px] text-zinc-500">in this view</span>}>Special points</PanelTitle>
      {!spots ? <p className="text-xs text-zinc-500">Working it out…</p> : !spots.length ? <p className="text-xs text-zinc-600">None here. Zoom out or move along to look further.</p> : (
        <>
          <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">{counts.map(([k, n]) => <span key={k} className="flex items-center gap-1 text-xs text-zinc-600"><SpotMark kind={k} />{n} {n === 1 ? SPOT_NAME[k][0].toLowerCase() : SPOT_NAME[k][1]}</span>)}</div>
          <ul className="-mx-2">
            {spots.slice(0, more ? 60 : 7).map((s, i) => (
              <li key={i}>
                <button type="button" onClick={() => onGo(s)} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-black/[0.04] dark:hover:bg-white/[0.06]">
                  <SpotMark kind={s.kind} />
                  <span className="text-zinc-800">{SPOT_NAME[s.kind][0]}{s.sharp && <span className="text-zinc-500">, a corner</span>}</span>
                  <span className="ml-auto font-mono tabular-nums text-zinc-900">({say(s.x)}, {say(s.y)})</span>
                </button>
              </li>
            ))}
          </ul>
          {spots.length > 7 && <button type="button" onClick={() => setMore((v) => !v)} className="mt-1 cursor-pointer text-xs font-medium text-brand hover:underline">{more ? "Show fewer" : `Show ${Math.min(spots.length, 60)} of ${spots.length}`}</button>}
        </>
      )}

      {study && (
        <>
          <Rule />
          <PanelTitle>How it behaves</PanelTitle>
          <dl className="space-y-1.5 text-xs">
            {([
              ["Mirror", study.symmetry === "even" ? "Same on both sides of the y axis" : study.symmetry === "odd" ? "Turns onto itself about (0, 0)" : "No symmetry about the y axis or (0, 0)"],
              ["Repeats", study.period ? `every ${say(study.period)}` : "no"],
              ["Heights in view", study.walls.length ? "no limit" : `${say(study.low)} to ${say(study.high)}`],
              ...(study.walls.length ? [["Upright asymptotes", study.walls.slice(0, 5).map((w) => `x = ${say(w)}`).join(", ") + (study.walls.length > 5 ? "…" : "")]] : []),
              ...(study.far.length ? [["Settles towards", study.far.map(far).join(", ")]] : []),
            ] as [string, string][]).map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="shrink-0 text-zinc-600">{k}</dt><dd className="text-right text-zinc-900">{v}</dd></div>)}
          </dl>
          {study.trend.length > 0 && study.trend.length <= 14 && (
            <div className="mt-3 flex h-7 overflow-hidden rounded-lg text-[10px] font-medium" role="img" aria-label={study.trend.map((t) => `${t.up ? "Climbs" : "Falls"} from ${say(t.from, 3)} to ${say(t.to, 3)}`).join(", ")}>
              {study.trend.map((t, i) => <span key={i} title={`${t.up ? "Climbs" : "Falls"} from x = ${say(t.from, 3)} to ${say(t.to, 3)}`} style={{ flexGrow: t.to - t.from, flexBasis: 0 }} className={cn("grid min-w-0 place-content-center border-r-2 border-white last:border-0 dark:border-zinc-50", t.up ? "bg-emerald-500/20 text-emerald-800 dark:text-emerald-300" : "bg-rose-500/15 text-rose-800 dark:text-rose-300")}>{t.up ? "↗" : "↘"}</span>)}
            </div>
          )}
        </>
      )}

      {(formulas[0] || formulas[1]) && (
        <>
          <Rule />
          <PanelTitle extra={letters ? <span className="text-[11px] text-zinc-500">{letters}</span> : undefined}>Slope as a formula</PanelTitle>
          {formulas.map((tex, i) => tex && <div key={i} className="overflow-x-auto overflow-y-hidden py-1.5 text-[13px] text-zinc-900 [scrollbar-width:thin]"><MathText tex={`${i ? "f''(x)" : "f'(x)"} = ${tex}`} /></div>)}
        </>
      )}
    </>
  );
});

/** Readings for lines that are not y = f(x) */
export function ShapePanel({ kind, x, y, slope, loop, inside }: { kind: Line["kind"]; x: number; y: number; slope: number | null; loop: { length: number; area: number; closed: boolean } | null; inside: number | null }) {
  return (
    <>
      <PanelTitle>At this point</PanelTitle>
      <dl className="grid grid-cols-3 gap-3"><Stat label="x" value={say(x)} /><Stat label="y" value={say(y)} />{slope !== null && <Stat label="Slope" value={Number.isFinite(slope) && Math.abs(slope) < 1e6 ? num(slope) : "upright"} />}</dl>
      {loop && (
        <>
          <Rule />
          <PanelTitle>Whole curve</PanelTitle>
          <dl className="grid grid-cols-3 gap-3"><Stat label="Length" value={num(loop.length, 5)} />{loop.closed && <Stat label="Area swept" value={num(loop.area, 5)} />}<Stat label="Closed" value={loop.closed ? "yes" : "no"} /></dl>
          {loop.closed && <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">Parts gone round twice count twice, and loops in opposite directions cancel.</p>}
        </>
      )}
      {inside !== null && (
        <>
          <Rule />
          <PanelTitle>Area inside</PanelTitle>
          <Stat label="Measured from the drawing" value={`about ${num(inside, 3)}`} />
        </>
      )}
      {kind !== "points" && <p className="mt-5 text-xs leading-relaxed text-zinc-500">For peaks, roots and asymptotes, pick a line of the form y = f(x).</p>}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Area                                                                */
/* ------------------------------------------------------------------ */

const RULES: { id: StripRule; label: string }[] = [{ id: "left", label: "Left" }, { id: "middle", label: "Middle" }, { id: "right", label: "Right" }, { id: "trapezoid", label: "Slanted" }];

export const AreaPanel = memo(function AreaPanel({ line, from, to, onEnds, against, others, onAgainst, facts, strips, rule, onRule, count, onCount, sum }: {
  line: Line; from: number; to: number; onEnds: (a: number, b: number) => void; against: number | null; others: { id: number; n: number; color: string }[]; onAgainst: (id: number | null) => void; facts: AreaFacts | null;
  strips: boolean; rule: StripRule; onRule: (r: StripRule | null) => void; count: number; onCount: (n: number) => void; sum: number | null;
}) {
  const formula = useMemo(() => {
    try {
      const s = integrateSteps(line.node!.toString(), "x", false);
      const tex = s.error ? null : s.resultTex;
      return tex && tex.length < 400 ? tex.replace(/\\mathrm\{([a-zA-Z])\}/g, "$1") : null;
    } catch {
      return null;
    }
  }, [line]);
  return (
    <>
      <p className="mb-4 text-xs leading-relaxed text-zinc-600">Drag the a and b handles on the graph, or type exact ends such as pi/2.</p>
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
        <span className="font-serif text-[15px] italic text-zinc-900">a</span><End label="Area from" value={from} ok={() => true} onChange={(n) => onEnds(n, to)} />
        <span className="ml-1 font-serif text-[15px] italic text-zinc-900">b</span><End label="Area to" value={to} ok={() => true} onChange={(n) => onEnds(from, n)} />
      </div>
      {others.length > 0 && (
        <div className="mt-3 flex items-center gap-2 text-xs text-zinc-600" role="group" aria-label="Measure down to">
          Down to
          <button type="button" aria-pressed={against === null} onClick={() => onAgainst(null)} className={cn("cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium", against === null ? "apple-clay-primary text-primary-foreground" : "glass-pill text-zinc-700")}>x axis</button>
          {others.map((o) => <button key={o.id} type="button" aria-pressed={against === o.id} aria-label={`Line ${o.n}`} onClick={() => onAgainst(o.id)} className={cn("h-6 w-6 cursor-pointer rounded-full text-[10.5px] font-bold text-white", against === o.id && "ring-2 ring-zinc-900 ring-offset-2 ring-offset-white dark:ring-offset-zinc-100")} style={{ background: o.color }}>{o.n}</button>)}
        </div>
      )}
      <Rule />
      {!facts ? <p className="text-xs leading-relaxed text-zinc-600">Not given: between these ends the curve has a gap or shoots off to infinity. Move a or b past it.</p> : (
        <>
          <Stat label={against === null ? "Integral from a to b" : "First line minus second, from a to b"} value={say(facts.signed, 7)} note={Math.abs(facts.signed - facts.total) > 1e-9 * (1 + facts.total) ? "parts below count as negative" : undefined} />
          <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4">
            <Stat label="Area, all positive" value={say(facts.total, 6)} />
            <Stat label={against === null ? "Average height" : "Average gap"} value={say(facts.average, 6)} />
            <Stat label="Length along the curve" value={say(facts.length, 6)} />
            <Stat label="Volume, spun round the x axis" value={say(facts.spun, 6)} />
          </dl>
        </>
      )}
      {against === null && (
        <>
          <Rule />
          <Toggle label="Add it up in strips" note="How an integral is built, one slice at a time" on={strips} onChange={(on) => onRule(on ? rule : null)} />
          {strips && (
            <>
              <div className="mt-2"><Segments label="Height of each strip" value={rule} options={RULES} onChange={onRule} wide /></div>
              <div className="mt-2"><Dial label="Strips" value={count} shown={String(count)} min={2} max={120} step={1} onChange={onCount} /></div>
              {sum !== null && facts && Number.isFinite(sum) && <dl className="mt-3 grid grid-cols-2 gap-3"><Stat label="Strips add up to" value={num(sum, 6)} /><Stat label="Off by" value={num(Math.abs(sum - facts.signed), 3)} /></dl>}
            </>
          )}
        </>
      )}
      {formula && (
        <>
          <Rule />
          <PanelTitle>Area as a formula</PanelTitle>
          <div className="overflow-x-auto overflow-y-hidden py-1.5 text-[13px] text-zinc-900 [scrollbar-width:thin]"><MathText tex={formula} /></div>
        </>
      )}
    </>
  );
});

/* ------------------------------------------------------------------ */
/* Get close                                                           */
/* ------------------------------------------------------------------ */

const WAYS = [{ id: "taylor", label: "Taylor polynomial" }, { id: "newton", label: "Newton's method" }] as const;
const NEWTON_END: Record<Newton["end"], string> = { found: "Found it.", flat: "The curve is level here, so the tangent never meets the axis. Start somewhere else.", lost: "It ran away. Start closer to the root.", wandering: "It keeps jumping about without settling. There may be no root nearby." };

export const ClosePanel = memo(function ClosePanel({ line, values, f, x, way, onWay, degree, onDegree, hunt, onStart }: {
  line: Line; values: Values; f: Curve; x: number; way: "taylor" | "newton"; onWay: (w: "taylor" | "newton") => void; degree: number; onDegree: (n: number) => void; hunt: Newton; onStart: () => void;
}) {
  const k = useMemo(() => (way === "taylor" ? taylor(line.node!, values, x, degree) : null), [way, line, values, x, degree]);
  const tex = useMemo(() => {
    if (!k) return "";
    const base = Math.abs(x) < 1e-9 ? "x" : `(x ${x < 0 ? "+" : "-"} ${num(Math.abs(x), 4)})`;
    const terms = k.map((c, i) => ({ c, i })).filter(({ c }) => Math.abs(c) > 1e-9).map(({ c, i }, n) => {
      const a = num(Math.abs(c), 4).replace(/e(.*)/, (_, p: string) => `\\cdot 10^{${p.replace("−", "-")}}`);
      const factor = i === 0 ? "" : `${base}${i > 1 ? `^{${i}}` : ""}`;
      return `${c < 0 ? "-" : n ? "+" : ""} ${a === "1" && i ? "" : a}${factor}`;
    });
    return `y \\approx ${terms.join(" ") || "0"}`;
  }, [k, x]);
  const off = useMemo(() => {
    if (!k) return NaN;
    let worst = 0;
    for (let i = -20; i <= 20; i++) worst = Math.max(worst, Math.abs(f(x + i / 20) - k.reduceRight((s, c) => s * (i / 20) + c, 0)));
    return worst;
  }, [k, f, x]);
  return (
    <>
      <Segments label="What to do" value={way} options={WAYS} onChange={onWay} wide />
      {way === "taylor" ? (
        <>
          <p className="mt-3 text-xs leading-relaxed text-zinc-600">A Taylor polynomial copies the curve near one point using only powers of x. Click the curve to move that point, and raise the degree to stretch the match.</p>
          <div className="mt-3"><Dial label="Degree" value={degree} shown={String(degree)} min={0} max={15} step={1} onChange={onDegree} /></div>
          <Rule />
          {k ? (
            <>
              <PanelTitle extra={<button type="button" onClick={() => copyText(`y = ${k.map((c, i) => `${c}*(x - (${x}))^${i}`).join(" + ")}`, "Polynomial copied")} className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-brand hover:underline"><Copy className="h-3 w-3" /> Copy</button>}>Around x = {say(x, 4)}</PanelTitle>
              <div className="overflow-x-auto overflow-y-hidden py-1.5 text-[13px] text-zinc-900 [scrollbar-width:thin]"><MathText tex={tex} /></div>
              <div className="mt-3"><Stat label="Largest miss within 1 of the point" value={Number.isFinite(off) ? num(off, 3) : "the curve has a gap there"} /></div>
            </>
          ) : <p className="text-xs leading-relaxed text-zinc-600">This curve has no Taylor polynomial at x = {say(x, 4)}. It may have a corner or a gap there. Try another point.</p>}
        </>
      ) : (
        <>
          <p className="mt-3 text-xs leading-relaxed text-zinc-600">Newton&apos;s method slides down the tangent to the x axis, then starts again from there. Click the curve to choose where it starts.</p>
          <button type="button" onClick={onStart} className="apple-clay-primary mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-primary-foreground">Zoom to the steps</button>
          <Rule />
          <PanelTitle>{NEWTON_END[hunt.end]}</PanelTitle>
          {hunt.end === "found" && <div className="mb-3"><Stat label={`Root, after ${hunt.x.length - 1} step${hunt.x.length === 2 ? "" : "s"}`} value={exact(hunt.x[hunt.x.length - 1]) ?? num(hunt.x[hunt.x.length - 1], 10)} /></div>}
          <table className="w-full text-xs">
            <thead><tr className="text-left text-[11px] text-zinc-500"><th className="pb-1.5 font-normal">Step</th><th className="pb-1.5 text-right font-normal">x</th><th className="pb-1.5 text-right font-normal">Height there</th></tr></thead>
            <tbody>
              {hunt.x.slice(0, 12).map((v, i) => <tr key={i} className="border-t border-black/[0.05] dark:border-white/[0.07]"><td className="py-1.5 text-zinc-600">{i || "start"}</td><td className="py-1.5 text-right font-mono tabular-nums text-zinc-900">{num(v, 9)}</td><td className="py-1.5 text-right font-mono tabular-nums text-zinc-600">{num(f(v), 3)}</td></tr>)}
            </tbody>
          </table>
        </>
      )}
    </>
  );
});
