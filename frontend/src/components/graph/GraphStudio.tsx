"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Code2, Download, FileSpreadsheet, ImageDown, LineChart as LineIcon, Link2, Maximize2, Minimize2, Minus, Pause, Play, Plus, RotateCcw, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { LineChart } from "@/components/surface/charts";
import { ChartCard, copyText, Frost, num, save, Segments, Toggle } from "@/components/surface/parts";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { areaFacts, bendAt, crossings, loopFacts, newton, readLine, rootsOf, slopeAt, strips as stripsOf, studyCurve, taylor, type Curve, type Line, type Live, type Rule, type Spot, type Study, type Values } from "@/lib/math/curve";
import { ticks } from "@/lib/math/surface";
import { useMathLab } from "@/lib/store";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { READY, type Ready } from "./library";
import { LINE_COLORS, type Paper } from "./paint";
import { AnalysePanel, AreaPanel, ClosePanel, LinesPanel, MAX_ROWS, Needs, Picker, say, ShapePanel, type Row, type Shows } from "./panels";
import { createPlane, type Drawn, type Marks, type Plane, type Range, type Touch } from "./plane";

const TABS = [
  { id: "lines", label: "Lines" },
  { id: "analyse", label: "Analyse" },
  { id: "area", label: "Area" },
  { id: "close", label: "Methods" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const PAPERS: { id: Paper; label: string }[] = [{ id: "square", label: "Squares" }, { id: "polar", label: "Circles" }, { id: "none", label: "Plain" }];
const EXPORTS = [
  { id: "png", icon: ImageDown, name: "Picture", note: "PNG, at least twice screen size" },
  { id: "csv", icon: FileSpreadsheet, name: "Data", note: "CSV, 401 points of each curve" },
  { id: "python", icon: Code2, name: "Python code", note: "Copied, for NumPy and Matplotlib" },
];
/** Solid enough to read over a curve */
const PILL = "glass-pill !bg-white/90 dark:!bg-[#1d1d21]/90";
/** 0 fits everything in */
const VIEWS = [0, 5, 10, 50];
const box = (x: number, y: number): Range => ({ x: [-x, x], y: [-y, y] });
const roundShape = (kind: Live["kind"]) => kind === "param" || kind === "polar" || kind === "relation";

/** A curve drawn by t runs until it closes; one that never does gets a sensible stretch. */
function naturalRange(live: Live): [number, number] {
  if (live.kind !== "param" && live.kind !== "polar") return [0, 2 * Math.PI];
  const tests = [0.37, 1.91, 3.3, 5.07];
  for (let k = 1; k <= 12; k++) {
    const T = 2 * Math.PI * k;
    if (tests.every((t) => Math.hypot(live.x(t + T) - live.x(t), live.y(t + T) - live.y(t)) < 1e-6 * (1 + Math.hypot(live.x(t), live.y(t))))) return [0, T];
  }
  return live.kind === "polar" ? [0, 12 * Math.PI] : [-10, 10];
}

/** Somewhere on a shape, so its readings never start from an empty place */
function firstPoint(live: Live, id: number, view: Range, [a, b]: [number, number] = [0, 1]): Touch {
  if (live.kind === "points") return { x: live.points[0][0], y: live.points[0][1], id };
  if (live.kind === "x") return { x: live.f(1), y: 1, id };
  if (live.kind === "param" || live.kind === "polar") {
    const t = a + (b - a) / 16;
    return { x: live.x(t), y: live.y(t), id, t };
  }
  if (live.kind === "relation") {
    for (let k = 1; k <= 40; k++) {
      const y = view.y[0] + ((view.y[1] - view.y[0]) * ((k * 17 + 6) % 41)) / 41;
      const edge = rootsOf((x) => live.F(x, y), view.x[0], view.x[1], 300);
      if (edge.length) return { x: edge[edge.length - 1], y, id };
    }
  }
  return { x: NaN, y: NaN, id: null };
}

/** A shared link keeps the whole graph after "#graph?" */
function fromLink(): { rows: Row[]; view: Range; values: Values; equal: boolean; paper: Paper; pi: boolean } | null {
  if (typeof window === "undefined" || !window.location.hash.startsWith("#graph?")) return null;
  const q = new URLSearchParams(window.location.hash.slice(7));
  const texts = q.getAll("l").slice(0, MAX_ROWS).map((t) => t.slice(0, 400));
  if (!texts.length) return null;
  const v = (q.get("v") ?? "").split(",").map(Number);
  const view = v.length === 4 && v.every((n) => Number.isFinite(n) && Math.abs(n) < 1e9) && v[1] > v[0] && v[3] > v[2] ? { x: [v[0], v[1]], y: [v[2], v[3]] } as Range : box(8, 5);
  const values: Values = {};
  for (const [k, n] of q) if (/^[a-zA-Z]$/.test(k) && !/[lvxyrt]/.test(k) && Number.isFinite(Number(n))) values[k] = Number(n);
  const spans = new Map(q.getAll("t").map((t) => t.split(",").map(Number)).filter((t) => t.length === 3 && t.every(Number.isFinite) && t[2] > t[1]).map((t) => [t[0], [t[1], t[2]] as [number, number]]));
  const paper = q.get("paper");
  return { rows: texts.map((text, i) => ({ id: i + 1, text, on: true, t: spans.get(i) ?? null })), view, values, equal: q.get("equal") === "1", paper: paper === "polar" || paper === "none" ? paper : "square", pi: q.get("pi") === "1" };
}

/** A view that shows what matters in all the lines: roots, turns, whole shapes and points. */
function frameAll(lives: { live: Live; t: [number, number] }[]): { view: Range; equal: boolean } {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  const add = (x: number, y: number) => {
    if (!Number.isFinite(x + y)) return;
    [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
  };
  const curves: Curve[] = [];
  for (const { live, t } of lives) {
    if (live.kind === "y") {
      curves.push(live.f);
      const s = studyCurve(live.f, -20, 20).spots.filter((p) => Math.abs(p.x) <= 12);
      for (const p of s.length > 9 ? s.filter((q) => Math.abs(q.x) < 7) : s) add(p.x, p.y);
    } else if (live.kind === "points") live.points.forEach(([x, y]) => add(x, y));
    else if (live.kind === "x") for (let y = -4; y <= 4; y++) add(live.f(y), y);
    else if (live.kind === "relation") {
      const n = 160;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const [x, y] = [-20 + (40 * (i + 0.5)) / n, -20 + (40 * (j + 0.5)) / n];
          if (live.F(x, y) > 0 !== live.F(x + 0.25, y) > 0 || live.F(x, y) > 0 !== live.F(x, y + 0.25) > 0) if (Math.hypot(x, y) < 19) add(x, y);
        }
      }
      if (x1 - x0 > 24 || y1 - y0 > 24) [x0, x1, y0, y1] = [-6, 6, -6, 6];
    } else for (let i = 0; i <= 600; i++) add(live.x(t[0] + ((t[1] - t[0]) * i) / 600), live.y(t[0] + ((t[1] - t[0]) * i) / 600));
  }
  const equal = lives.some((l) => roundShape(l.live.kind));
  if (!(x1 >= x0)) [x0, x1, y0, y1] = [-6, 6, -4, 4];
  if (x1 - x0 < 1e-6 && Math.abs(x0) < 1e-6) [x0, x1] = [-4, 4];
  const wide = Math.max(x1 - x0, 2);
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  [x0, x1] = [mx - wide * 0.72, mx + wide * 0.72];
  if (curves.length && !equal) {
    // Room for the middle nine tenths of each curve, so one steep end does not flatten the rest
    for (const f of curves) {
      const v = Array.from({ length: 200 }, (_, i) => f(x0 + ((x1 - x0) * (i + 0.5)) / 200)).filter(Number.isFinite).sort((a, b) => a - b);
      if (v.length) [y0, y1] = [Math.min(y0, v[Math.floor(v.length * 0.12)]), Math.max(y1, v[Math.floor(v.length * 0.88)])];
    }
  }
  const tall = Math.max(y1 - y0, equal ? 2 : 1e-3 + Math.abs(my) * 1e-3, 0.4);
  const cy = (y0 + y1) / 2;
  return { view: { x: [x0, x1], y: [cy - tall * 0.72, cy + tall * 0.72] }, equal };
}

export function GraphStudio() {
  const { goHome, pendingInput } = useMathLab();
  const ink = useInk();
  const colors = LINE_COLORS[ink.dark ? "dark" : "light"];
  const [opening] = useState(() => {
    if (pendingInput?.trim()) {
      const rows: Row[] = [{ id: 1, text: pendingInput.trim(), on: true, t: null }];
      const read = readLine(rows[0].text);
      const live = "error" in read ? null : read.build({});
      return { rows, values: {} as Values, paper: "square" as Paper, pi: false, ...(live ? frameAll([{ live, t: naturalRange(live) }]) : { view: box(8, 5), equal: false }) };
    }
    const first = READY[0];
    return fromLink() ?? { rows: first.lines.map((text, i): Row => ({ id: i + 1, text, on: true, t: null })), view: first.view, values: {} as Values, equal: false, paper: "square" as Paper, pi: false };
  });

  /* What is drawn */
  const [rows, setRows] = useState<Row[]>(opening.rows);
  const [active, setActive] = useState(1);
  const [values, setValues] = useState<Values>(opening.values);
  const [playing, setPlaying] = useState<string | null>(null);
  const nextId = useRef(100);

  /* How it is drawn */
  const [range, setRange] = useState<Range>(opening.view);
  const [equal, setEqual] = useState(opening.equal);
  const [paper, setPaper] = useState<Paper>(opening.paper);
  const [inPi, setInPi] = useState(opening.pi);
  const [full, setFull] = useState(false);

  /* What is examined */
  const [tab, setTab] = useState<Tab>("lines");
  const [pin, setPin] = useState<Touch>({ x: 1, y: 0, id: null });
  const [hover, setHover] = useState<Touch | null>(null);
  const [shows, setShows] = useState<Shows>({ spots: true, tangent: true, circle: false, slope: false, bend: false, walls: true });
  const [ends, setEnds] = useState<[number, number]>([0, Math.PI]);
  const [against, setAgainst] = useState<number | null>(null);
  const [strips, setStrips] = useState(false);
  const [rule, setRule] = useState<Rule>("middle");
  const [count, setCount] = useState(12);
  const [way, setWay] = useState<"taylor" | "newton">("taylor");
  const [degree, setDegree] = useState(5);

  const texts = rows.map((r) => r.text).join("\n");
  const reads = useMemo(() => rows.map((r) => readLine(r.text)), [texts]);
  const letters = useMemo(() => [...new Set(reads.flatMap((r) => ("error" in r ? [] : r.letters)))].sort(), [reads]);
  const lives = useMemo(() => reads.map((r) => ("error" in r ? null : r.build(values))), [reads, values]);
  const ranges = useMemo(() => {
    const map = new Map<number, [number, number]>();
    rows.forEach((r, i) => {
      const live = lives[i];
      if (live && (live.kind === "param" || live.kind === "polar")) map.set(r.id, r.t ?? naturalRange(live));
    });
    return map;
  }, [rows, lives]);

  /* The line being examined: the chosen one, or else the first that can be drawn */
  const good = (i: number) => i >= 0 && rows[i].on && !!lives[i];
  const chosen = rows.findIndex((r) => r.id === active);
  const at = good(chosen) ? chosen : rows.findIndex((_, i) => good(i));
  const line = at >= 0 ? (reads[at] as Line) : null;
  const live = at >= 0 ? lives[at] : null;
  const f = live?.kind === "y" ? live.f : null;
  const color = colors[Math.max(at, 0)];
  const span = range.x[1] - range.x[0];

  const others = useMemo(() => rows.map((r, i) => ({ id: r.id, n: i + 1, color: colors[i], live: lives[i], on: r.on })).filter((o, i) => i !== at && o.on && o.live?.kind === "y"), [rows, lives, colors, at]);
  const rival = others.find((o) => o.id === against)?.live;
  const g = rival?.kind === "y" ? rival.f : null;

  /* The slower readings wait until the graph has stopped moving */
  const [study, setStudy] = useState<{ of: Curve; study: Study; crosses: Spot[] } | null>(null);
  useEffect(() => {
    if (!f || playing) return;
    const wait = setTimeout(() => {
      const crosses = others.flatMap((o) => (o.live?.kind === "y" ? crossings(f, o.live.f, range.x[0], range.x[1]) : []));
      setStudy({ of: f, study: studyCurve(f, range.x[0], range.x[1]), crosses });
    }, 140);
    return () => clearTimeout(wait);
  }, [f, others, range, playing]);
  const fresh = f && study?.of === f ? study : null;

  /* The point: under the pointer when it is on this line, otherwise where it was pinned */
  const mainId = rows[at]?.id;
  const loopSpan = ranges.get(mainId);
  const start = useMemo(() => (!live || live.kind === "y" || pin.id === mainId ? pin : firstPoint(live, mainId, range, loopSpan)), [live, pin, mainId, range, loopSpan]);
  const touch = hover && (hover.id === mainId || hover.id === null) && (f || hover.id !== null) ? hover : start;
  const x = touch.x;
  const y = f ? f(x) : touch.y;
  const slope = f ? slopeAt(f, x, span) : NaN;
  const bend = f ? bendAt(f, x, span) : NaN;

  const facts = useMemo(() => (tab === "area" && f ? areaFacts(f, g, ends[0], ends[1]) : null), [tab, f, g, ends]);
  const slices = useMemo(() => (tab === "area" && f && strips && !g ? stripsOf(f, ends[0], ends[1], count, rule) : null), [tab, f, g, strips, ends, count, rule]);
  const near = pin.x;
  const copyCurve = useMemo(() => {
    if (tab !== "close" || way !== "taylor" || !line?.node) return null;
    const k = taylor(line.node, values, near, degree);
    return k && ((v: number) => k.reduceRight((s, c) => s * (v - near) + c, 0));
  }, [tab, way, line, values, near, degree]);
  const hunt = useMemo(() => (tab === "close" && way === "newton" && f ? newton(f, near, 10) : null), [tab, way, f, near]);

  /* -------------------------------- graph ------------------------------- */

  const drawn = useMemo((): Drawn[] => {
    const many = rows.filter((r, i) => r.on && lives[i]).length > 1;
    const list: Drawn[] = [];
    rows.forEach((r, i) => {
      const l = lives[i];
      if (!l || !r.on) return;
      const main = i === at;
      list.push({ id: r.id, live: l, tag: many ? String(i + 1) : undefined, active: main && tab !== "lines", pen: { color: colors[i], width: main ? 2.8 : 2.2, glow: main && ink.dark ? 0.16 : main ? 0.09 : undefined, fill: ink.dark ? 0.24 : 0.15, range: ranges.get(r.id) } });
    });
    if (f && tab === "analyse") {
      const step = span;
      if (shows.slope) list.push({ id: -1, helper: true, live: { kind: "y", f: (v) => slopeAt(f, v, step) }, pen: { color, width: 1.8, dash: [9, 6] } });
      if (shows.bend) list.push({ id: -2, helper: true, live: { kind: "y", f: (v) => bendAt(f, v, step) }, pen: { color, width: 1.8, dash: [1.5, 6] } });
    }
    if (copyCurve) list.push({ id: -3, helper: true, live: { kind: "y", f: copyCurve }, pen: { color: ink.dark ? "#ff7a99" : "#e11d48", width: 2.2, dash: [9, 6] } });
    return list;
  }, [rows, lives, at, colors, ink.dark, ranges, f, tab, shows.slope, shows.bend, color, copyCurve, span]);

  const spots = useMemo(() => (fresh && ((tab === "analyse" && shows.spots) || tab === "lines") ? [...fresh.study.spots.filter((s) => tab === "analyse" || s.kind !== "bend"), ...fresh.crosses] : []), [fresh, tab, shows.spots]);
  const asymptotes = useMemo(() => ({ walls: fresh && tab === "analyse" && shows.walls ? fresh.study.walls : [], far: fresh && tab === "analyse" && shows.walls ? fresh.study.far : [] }), [fresh, tab, shows.walls]);
  const area = useMemo((): Marks["area"] => (tab === "area" && f ? { f, g, from: ends[0], to: ends[1], color, bars: slices?.bars ?? null } : null), [tab, f, g, ends, color, slices]);
  const marks = useMemo((): Marks => {
    const k = Math.abs(bend) > 1e-7 ? (1 + slope * slope) / bend : null;
    const probed = Number.isFinite(y) && !(tab === "area" && !hover) && live?.kind !== "points";
    return {
      spots, ...asymptotes, area,
      label: (s) => (s.kind === "root" ? say(s.x, 4) : s.kind === "start" ? say(s.y, 4) : s.kind === "bend" ? "" : s.kind === "hole" ? "missing" : `(${say(s.x, 4)}, ${say(s.y, 4)})`),
      handles: tab === "area" && f ? ends : null,
      tangent: tab === "analyse" && f && shows.tangent ? { x, y, m: slope } : null,
      circle: tab === "analyse" && f && shows.circle && k ? { x: x - slope * k, y: y + k, r: (Math.abs(k) * Math.hypot(1, slope)) } : null,
      zigzag: hunt && f ? hunt.x.flatMap((v, i): [number, number][] => (i < hunt.x.length - 1 ? [[v, 0], [v, f(v)]] : [[v, 0]])) : null,
      probe: probed && at >= 0 && (f || touch.id === rows[at].id) ? { x, y, color } : null,
    };
  }, [spots, asymptotes, area, tab, f, ends, shows.tangent, shows.circle, x, y, slope, bend, hunt, at, touch.id, rows, color, hover, live]);

  const host = useRef<HTMLDivElement>(null);
  const plane = useRef<Plane | null>(null);
  const activeId = rows[at]?.id;
  const pick = (t: Touch) => {
    if (t.id !== null && t.id !== activeId) setActive(t.id);
    // A click on empty paper keeps the point where it was
    if (t.id !== null) {
      setPin(t);
      setHover(null);
    }
  };
  const latest = useRef({ pick });
  useEffect(() => {
    latest.current = { pick };
  });
  useEffect(() => {
    if (!host.current) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const made = createPlane(host.current, {
      onHover: setHover, onPick: (t) => latest.current.pick(t), onRange: setRange,
      onHandle: (which, v) => setEnds((e) => (which ? [e[0], v] : [v, e[1]])),
    }, still);
    plane.current = made;
    made?.show(opening.view, opening.equal, true);
    return () => {
      made?.destroy();
      plane.current = null;
    };
  }, [opening]);
  useEffect(() => plane.current?.setPaper(paper, inPi, ink.dark), [paper, inPi, ink.dark]);
  useEffect(() => plane.current?.setLines(drawn), [drawn]);
  useEffect(() => plane.current?.setMarks(marks), [marks]);
  useEffect(() => {
    // The link has done its work; left in place it would reopen the graph on every reload
    if (window.location.hash.startsWith("#graph?")) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && setFull(false);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", esc);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", esc);
    };
  }, [full]);

  useEffect(() => {
    if (!playing) return;
    let id = 0;
    let last = performance.now();
    let dir = 1;
    const tick = (time: number) => {
      const dt = Math.min((time - last) / 1000, 0.05);
      last = time;
      setValues((all) => {
        let v = (all[playing] ?? 1) + dt * 1.4 * dir;
        if (v > 5) [v, dir] = [5, -1];
        if (v < -5) [v, dir] = [-5, 1];
        return { ...all, [playing]: v };
      });
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing]);

  /* ------------------------------- actions ------------------------------ */

  const show = (view: Range, even = equal) => {
    setEqual(even);
    plane.current?.show(view, even);
  };
  const fit = () => {
    const all = rows.flatMap((r, i) => {
      const l = lives[i];
      return l && r.on ? [{ live: l, t: ranges.get(r.id) ?? ([0, 2 * Math.PI] as [number, number]) }] : [];
    });
    const { view, equal: even } = frameAll(all);
    show(view, even);
  };
  const edit = useCallback((id: number, change: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...change } : r))), []);
  const addRow = (text = "") => {
    // An empty line waiting to be filled is used before a new one is made
    const empty = rows.find((r) => !r.text.trim());
    const id = empty?.id ?? nextId.current++;
    if (empty) edit(id, { text });
    else if (rows.length < MAX_ROWS) setRows([...rows, { id, text, on: true, t: null }]);
    else {
      toast.error("Eight lines is the most. Remove one first.");
      return;
    }
    setActive(id);
    if (!text) requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`input[data-row="${id}"]`)?.focus());
  };
  const removeRow = (id: number) => {
    const i = rows.findIndex((r) => r.id === id);
    const left = rows.filter((r) => r.id !== id);
    setRows(left);
    if (active === id) setActive(left[Math.max(i - 1, 0)].id);
  };
  const useReady = (item: Ready) => {
    const made = item.lines.map((text): Row => ({ id: nextId.current++, text, on: true, t: null }));
    setRows(made);
    setActive(made[0].id);
    setValues(item.values ?? {});
    setPlaying(null);
    setPaper(item.paper ?? "square");
    setInPi(!!item.pi);
    setAgainst(null);
    setPin({ x: 1, y: 0, id: null });
    show(item.view, !!item.equal);
  };
  const visit = (s: Spot) => {
    setPin({ x: s.x, y: s.y, id: activeId ?? null });
    setHover(null);
  };
  const startHunt = () => {
    if (!hunt || !f) return;
    const xs = hunt.x.slice(0, 8).filter((v) => Math.abs(v) < 1e4);
    const ys = [0, ...xs.map(f)].filter(Number.isFinite);
    const [a, b, c, d] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const [px, py] = [Math.max((b - a) * 0.25, 0.3), Math.max((d - c) * 0.25, 0.3)];
    show({ x: [a - px, b + px], y: [c - py, d + py] }, false);
  };

  const keys = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    const p = plane.current;
    const act: Record<string, () => void> = {
      ArrowLeft: () => p?.move(-0.1, 0), ArrowRight: () => p?.move(0.1, 0), ArrowUp: () => p?.move(0, 0.1), ArrowDown: () => p?.move(0, -0.1),
      "+": () => p?.zoom(1.3), "=": () => p?.zoom(1.3), "-": () => p?.zoom(1 / 1.3), r: fit, f: () => setFull((v) => !v),
    };
    const run = act[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!run) return;
    e.preventDefault();
    run();
  };

  /* -------------------------------- export ------------------------------ */

  const share = () => {
    const q = new URLSearchParams();
    rows.filter((r) => r.text.trim()).forEach((r, i) => {
      q.append("l", r.text);
      if (r.t) q.append("t", `${i},${r.t.join()}`);
    });
    q.set("v", [...range.x, ...range.y].map((v) => +v.toPrecision(7)).join());
    letters.forEach((v) => q.set(v, String(+(values[v] ?? 1).toPrecision(6))));
    if (equal) q.set("equal", "1");
    if (paper !== "square") q.set("paper", paper);
    if (inPi) q.set("pi", "1");
    void copyText(`${window.location.origin}${window.location.pathname}#graph?${q}`, "Link copied. It opens this exact graph");
  };
  const runExport = (id: string) => {
    if (id === "png") {
      plane.current?.picture(ink.paper).toBlob((b) => {
        if (!b) return;
        save(b, "graph.png", "image/png");
        toast.success("Picture saved");
      });
    }
    const curves = rows.flatMap((r, i) => {
      const l = lives[i];
      return r.on && l?.kind === "y" ? [{ name: r.text, f: l.f }] : [];
    });
    if (id === "csv") {
      if (!curves.length) return void toast.error("There is no y = f(x) line to list");
      const cell = (v: number) => (Number.isFinite(v) ? String(+v.toPrecision(10)) : "");
      const lines = [["x", ...curves.map((c) => `"${c.name.replace(/"/g, '""')}"`)].join()];
      for (let i = 0; i <= 400; i++) {
        const v = range.x[0] + (span * i) / 400;
        lines.push([cell(v), ...curves.map((c) => cell(c.f(v)))].join());
      }
      save(lines.join("\n") + "\n", "graph.csv", "text/csv");
      toast.success("Data file saved");
    }
    if (id === "python") {
      const body = rows.flatMap((r, i) => {
        const read = reads[i];
        if (!r.on || "error" in read || !read.python) return [];
        const t = ranges.get(r.id);
        return [...(t ? [`t = np.linspace(${t[0]}, ${t[1]}, 2000)`] : []), read.python];
      });
      void copyText(`import numpy as np
import matplotlib.pyplot as plt

${letters.map((v) => `${v} = ${+(values[v] ?? 1).toPrecision(6)}\n`).join("")}x = np.linspace(${+range.x[0].toPrecision(6)}, ${+range.x[1].toPrecision(6)}, 2000)
y = np.linspace(${+range.y[0].toPrecision(6)}, ${+range.y[1].toPrecision(6)}, 2000)
X, Y = np.meshgrid(x[::4], y[::4])

fig, ax = plt.subplots(figsize=(9, 6))
np.seterr(all="ignore")
${body.join("\n")}
ax.set(xlim=(${+range.x[0].toPrecision(6)}, ${+range.x[1].toPrecision(6)}), ylim=(${+range.y[0].toPrecision(6)}, ${+range.y[1].toPrecision(6)}))
ax.axhline(0, color="gray", lw=0.8)
ax.axvline(0, color="gray", lw=0.8)
ax.grid(alpha=0.3)${equal ? '\nax.set_aspect("equal")' : ""}
plt.show()
`, "Python code copied");
    }
  };

  /* ---------------------------- linked graphs --------------------------- */

  const slopeCurve = useCallback((v: number) => (f ? slopeAt(f, v, span) : NaN), [f, span]);
  const bendCurve = useCallback((v: number) => (f ? bendAt(f, v, span) : NaN), [f, span]);
  const [x0, x1] = range.x;
  const total = useMemo(() => {
    if (!f) return null;
    // The area so far, counted from a; a gap or a pole ends the count
    const n = 480;
    const h = (x1 - x0) / n;
    const sums = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + (h / 6) * (f(x0 + i * h) + 4 * f(x0 + (i + 0.5) * h) + f(x0 + (i + 1) * h));
    const read = (v: number) => {
      const k = Math.min(Math.max((v - x0) / h, 0), n);
      const i = Math.min(Math.floor(k), n - 1);
      return sums[i] + (sums[i + 1] - sums[i]) * (k - i);
    };
    const zero = x0 <= 0 && x1 >= 0 ? read(0) : 0;
    return (v: number) => read(v) - zero;
  }, [f, x0, x1]);
  const loop = live && (live.kind === "param" || live.kind === "polar") ? live : null;
  const loopRange = loop ? ranges.get(rows[at].id)! : null;
  const loopT = touch.t ?? (loopRange ? loopRange[0] : 0);
  const whole = useMemo(() => (loop && loopRange && tab === "analyse" ? loopFacts(loop.x, loop.y, loopRange[0], loopRange[1]) : null), [loop, loopRange, tab]);
  const inside = useMemo(() => {
    if (live?.kind !== "relation" || tab !== "analyse") return null;
    const [n, m] = [420, 300];
    const [w, h] = [range.x[1] - range.x[0], range.y[1] - range.y[0]];
    let hits = 0;
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < n; i++) {
        const v = live.F(range.x[0] + (w * (i + 0.5)) / n, range.y[0] + (h * (j + 0.5)) / m);
        if (live.op[0] === ">" ? v > 0 : v < 0) {
          if (!i || !j || i === n - 1 || j === m - 1) return null; // it runs out of view
          hits++;
        }
      }
    }
    return hits ? (hits * w * h) / (n * m) : null;
  }, [live, tab, range]);
  const shapeSlope = useMemo(() => {
    if (!live || live.kind === "points") return null;
    if (live.kind === "relation") {
      const e = span * 1e-6;
      return -(live.F(touch.x + e, touch.y) - live.F(touch.x - e, touch.y)) / (live.F(touch.x, touch.y + e) - live.F(touch.x, touch.y - e));
    }
    if (live.kind === "x") return 1 / slopeAt(live.f, touch.y, span);
    if (live.kind === "y") return null;
    return slopeAt(live.y, loopT, 1) / slopeAt(live.x, loopT, 1);
  }, [live, span, touch, loopT]);
  const onLoop = (t: number | null, keep: boolean) => {
    if (!loop) return;
    const next = t === null ? null : { x: loop.x(t), y: loop.y(t), id: rows[at].id, t };
    if (keep && next) setPin(next);
    else setHover(next);
  };
  const table = useMemo(() => (f ? ticks(x0, x1, 11) : []), [f, x0, x1]);
  const mark = (v: number | null) => setHover(v === null ? null : { x: v, y: 0, id: activeId ?? null });
  const drop = (v: number) => setPin({ x: v, y: 0, id: activeId ?? null });
  const inView = Math.min(Math.max(x, x0), x1);

  const small = `${PILL} flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-zinc-600 hover:text-zinc-900`;
  const picker = <Picker rows={rows} reads={reads} active={activeId ?? 0} onActive={(id) => { setActive(id); if (id !== activeId) setPin((p) => ({ ...p, id: null })); }} />;

  return (
    <div className="-mx-4 -mt-2 sm:-mx-8 sm:-mt-4">
      <div className="home-grid space-y-3 sm:space-y-4">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <span className="apple-clay-emerald flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-white"><LineIcon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h1 className="brand-wordmark text-xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-2xl">
              2D Graphing <span className="font-editorial text-brand">Calculator</span>
            </h1>
            <p className="mt-0.5 truncate text-xs text-zinc-500">Draw anything. See where it turns, crosses and adds up.</p>
          </div>
          <div className="flex items-center gap-2 max-sm:w-full">
            <button type="button" onClick={share} className="glass-pill inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-zinc-700"><Link2 className="h-3.5 w-3.5" /> Share</button>
            <Popover>
              <PopoverTrigger className="apple-clay-primary inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-primary-foreground"><Download className="h-3.5 w-3.5" /> Export</PopoverTrigger>
              <PopoverContent align="end" sideOffset={8} className="w-72 rounded-2xl p-1.5">
                {EXPORTS.map((e) => (
                  <button key={e.id} type="button" onClick={() => runExport(e.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.07]">
                    <span className="apple-clay-surface flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-700"><e.icon className="h-4 w-4" /></span>
                    <span><span className="block text-[13px] font-semibold text-zinc-900">{e.name}</span><span className="block text-[11px] text-zinc-500">{e.note}</span></span>
                  </button>
                ))}
              </PopoverContent>
            </Popover>
            <button type="button" onClick={goHome} className="glass-pill inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-zinc-700 max-sm:ml-auto"><ArrowLeft className="h-3.5 w-3.5" /> Home</button>
          </div>
        </header>

        <div className={cn(full ? "fixed inset-0 z-[60] grid bg-background p-2 sm:p-3 lg:grid-cols-[minmax(0,1fr)_390px]" : "grid lg:h-[clamp(460px,calc(100svh-178px),860px)] lg:grid-cols-[minmax(0,1fr)_minmax(350px,27%)]", "gap-3 sm:gap-4")}>
          <section aria-label="Graph" className={cn("relative flex min-h-0 min-w-0 flex-col", !full && "h-[420px] sm:h-[500px] lg:h-auto")}>
            <Frost className="apple-glass-card rounded-[22px]" />
            <div className="relative min-h-0 flex-1">
              <div
                ref={host}
                data-full={full}
                tabIndex={0}
                role="application"
                aria-label="Graph. Arrow keys move it, plus and minus zoom, R fits everything in, F fills the screen"
                onKeyDown={keys}
                className={cn("absolute inset-0 cursor-crosshair select-none overflow-hidden rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-brand/60 active:cursor-grabbing", full || tab === "area" ? "touch-none" : "touch-pan-y")}
              />
              <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2 *:pointer-events-auto">
                <div className={cn(PILL, "flex rounded-full p-0.5")} role="group" aria-label="View">
                  {VIEWS.map((n) => (
                    <button key={n} type="button" onClick={() => (n ? show(box(n, n)) : fit())} className="cursor-pointer rounded-full px-2.5 py-1.5 text-[11px] font-medium text-zinc-600 transition-colors hover:bg-black/[0.05] hover:text-zinc-900 dark:hover:bg-white/10 sm:px-3">{n ? `±${n}` : "Fit"}</button>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <button type="button" className={cn(small, "max-sm:hidden")} aria-label="Zoom in" title="Zoom in" onClick={() => plane.current?.zoom(1.4)}><Plus className="h-4 w-4" /></button>
                  <button type="button" className={cn(small, "max-sm:hidden")} aria-label="Zoom out" title="Zoom out" onClick={() => plane.current?.zoom(1 / 1.4)}><Minus className="h-4 w-4" /></button>
                  <Popover>
                    <PopoverTrigger className={small} aria-label="Paper" title="Paper"><Settings2 className="h-3.5 w-3.5" /></PopoverTrigger>
                    <PopoverContent align="end" sideOffset={8} className="z-[70] w-64 rounded-2xl p-4">
                      <Segments label="Paper" value={paper} options={PAPERS} onChange={setPaper} wide />
                      <div className="mt-3">
                        <Toggle label="Number x in parts of π" on={inPi} onChange={setInPi} />
                        <Toggle label="Same scale both ways" note="Circles look round" on={equal} onChange={(on) => show(range, on)} />
                      </div>
                    </PopoverContent>
                  </Popover>
                  <button type="button" className={small} aria-label="Fit everything in" title="Fit everything in" onClick={fit}><RotateCcw className="h-3.5 w-3.5" /></button>
                  <button type="button" className={small} aria-label={full ? "Leave full screen" : "Full screen"} title={full ? "Leave full screen (Esc)" : "Full screen"} onClick={() => setFull((v) => !v)}>{full ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}</button>
                </div>
              </div>
              <p className={cn(PILL, "pointer-events-none absolute bottom-3.5 right-4 rounded-full px-3 py-1.5 font-mono text-[11px] tabular-nums text-zinc-700", !hover && "max-sm:hidden")}>
                {hover ? <>x {num(hover.x)}&ensp; y {num(f && hover.id === activeId ? y : hover.y)}</> : <span className="font-sans">{tab === "area" ? "Drag the a and b handles" : "Drag to move, click a line to pin a point"}</span>}
              </p>
            </div>
            {letters.length > 0 && (
              <div className="relative grid gap-x-6 gap-y-2 border-t border-black/[0.06] px-4 py-3 dark:border-white/[0.08] sm:grid-cols-2 xl:grid-cols-3">
                {letters.map((v) => {
                  const now = values[v] ?? 1;
                  return (
                    <div key={v} className="flex items-center gap-3">
                      <button type="button" onClick={() => setPlaying(playing === v ? null : v)} aria-label={playing === v ? `Pause ${v}` : `Play ${v}`} aria-pressed={playing === v} className={cn("flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full", playing === v ? "apple-clay-blue text-white" : "apple-clay-surface text-zinc-700")}>
                        {playing === v ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 translate-x-px" />}
                      </button>
                      <span className="font-serif text-[15px] italic text-zinc-900">{v}</span>
                      <Slider aria-label={`Value of ${v}`} min={-5} max={5} step={0.01} value={[now]} onValueChange={([n]) => { setPlaying(null); setValues((all) => ({ ...all, [v]: n })); }} className="flex-1" />
                      <span className="w-11 text-right font-mono text-xs tabular-nums text-zinc-700">{now.toFixed(2).replace("-", "−")}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section aria-label="Graph tools" className={cn("relative flex min-h-0 min-w-0 flex-col", full && "max-lg:hidden")}>
            <Frost className="apple-glass-card rounded-[22px]" />
            <div className="relative px-3 pt-3 sm:px-4 sm:pt-4"><Segments label="Tools" value={tab} options={TABS} onChange={setTab} wide /></div>
            <div key={tab} className="relative min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-4 [mask-image:linear-gradient(to_bottom,black_calc(100%-24px),transparent)] [scrollbar-width:thin] max-lg:max-h-[620px]" tabIndex={0} role="region" aria-label={TABS.find((t) => t.id === tab)?.label}>
              {tab === "lines" && (
                <LinesPanel
                  rows={rows} reads={reads} active={active} ranges={ranges} current={texts}
                  onActive={setActive} onText={(id, text) => edit(id, { text, t: null })} onToggle={(id) => edit(id, { on: !rows.find((r) => r.id === id)?.on })} onRemove={removeRow} onAdd={addRow} onRange={(id, t) => edit(id, { t })} onReady={useReady}
                />
              )}
              {tab !== "lines" && picker}
              {tab === "analyse" && line && live && (f ? (
                <AnalysePanel line={line} values={values} x={x} y={y} slope={slope} bend={bend} pinned={touch !== hover} study={fresh?.study ?? null} crosses={fresh?.crosses ?? []} shows={shows} onShows={(s) => setShows((all) => ({ ...all, ...s }))} onGo={visit} />
              ) : <ShapePanel kind={live.kind} x={touch.x} y={touch.y} slope={shapeSlope} loop={whole} inside={inside} />)}
              {tab === "area" && (line && f ? (
                <AreaPanel line={line} from={ends[0]} to={ends[1]} onEnds={(a, b) => setEnds([a, b])} against={g ? against : null} others={others} onAgainst={setAgainst} facts={facts} strips={strips} rule={rule} onRule={(r) => { setStrips(r !== null); if (r) setRule(r); }} count={count} onCount={setCount} sum={slices?.sum ?? null} />
              ) : <Needs />)}
              {tab === "close" && (line && f && (hunt || way === "taylor") ? (
                <ClosePanel line={line} values={values} f={f} x={near} way={way} onWay={setWay} degree={degree} onDegree={setDegree} hunt={hunt ?? { x: [near], end: "flat" }} onStart={startHunt} />
              ) : <Needs />)}
            </div>
          </section>
        </div>

        {/* The chosen line in other ways, all joined to the point on the graph */}
        {f && total && (
          <div className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-4">
            <ChartCard title="Slope" note={<>{num(slope)} at x = {say(x, 4)}</>} dot={color}>
              <LineChart f={slopeCurve} range={range.x} here={inView} color={color} name="Slope of the curve" tangent={false} onHover={mark} onPick={drop} />
            </ChartCard>
            <ChartCard title="Bend" note={!Number.isFinite(bend) ? "No value here" : Math.abs(bend) < 1e-6 ? "Straight here" : bend > 0 ? "Above zero: it curves upwards" : "Below zero: it curves downwards"} dot={color}>
              <LineChart f={bendCurve} range={range.x} here={inView} color={color} name="Second derivative of the curve" tangent={false} onHover={mark} onPick={drop} />
            </ChartCard>
            <ChartCard title="Area so far" note={x0 <= 0 && x1 >= 0 ? <>{num(total(inView))} from 0 to {say(inView, 4)}</> : <>{num(total(inView))} from the left edge</>} dot={color}>
              <LineChart f={total} range={range.x} here={inView} color={color} name="Area under the curve so far" tangent={false} onHover={mark} onPick={drop} />
            </ChartCard>
            <ChartCard title="Values" note="Click a row to pin it">
              <div className="h-full overflow-y-auto [scrollbar-width:thin]">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-white/90 dark:bg-[#141417]"><tr className="text-right text-[11px] text-zinc-500"><th className="pb-1.5 font-normal">x</th><th className="pb-1.5 font-normal">y</th><th className="pb-1.5 font-normal">Slope</th></tr></thead>
                  <tbody>
                    {table.map((v) => (
                      <tr key={v} onClick={() => drop(v)} onPointerEnter={() => mark(v)} onPointerLeave={() => mark(null)} className={cn("cursor-pointer border-t border-black/[0.05] text-right font-mono tabular-nums hover:bg-black/[0.035] dark:border-white/[0.07] dark:hover:bg-white/[0.05]", Math.abs(v - x) < span * 1e-6 && "bg-brand/10")}>
                        <td className="py-[5px] text-zinc-600">{num(v)}</td><td className="py-[5px] text-zinc-900">{num(f(v))}</td><td className="py-[5px] text-zinc-600">{num(slopeAt(f, v, span))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>
          </div>
        )}
        {loop && loopRange && (
          <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
            {([["Across", "x", loop.x, touch.x], ["Up", "y", loop.y, touch.y]] as [string, string, Curve, number][]).map(([title, name, fn, value]) => (
              <ChartCard key={name} title={`${title}: ${name}`} note={<>{num(value)} when {live?.kind === "polar" ? "θ" : "t"} = {say(loopT, 4)}</>} dot={color}>
                <LineChart f={fn} range={loopRange} here={loopT} color={color} name={`${name} as t grows`} onHover={(t) => onLoop(t, false)} onPick={(t) => onLoop(t, true)} />
              </ChartCard>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
