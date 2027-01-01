"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Braces, Code2, Download, FileSpreadsheet, Flame, ImageDown, Link2, Maximize2, Minimize2, Network, Pause, Play, RotateCcw, StepForward } from "lucide-react";
import { toast } from "sonner";
import { ChartCard, copyText, Frost, num, save, Segments } from "@/components/surface/parts";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { inkOf, type Stroke } from "@/lib/math/digits";
import { ACTS, answerOf, cloneNet, confusion, createRun, DATA, FEATURES, fieldOf, forget, forward, landscape, makeData, rocOf, runEpoch, score, sizesOf, trace, weightCount, workFor, type DataId, type Landscape, type Mark, type Net, type OwnPoint, type Run, type Sample, type Setup, type Split } from "@/lib/math/neural";
import { useMathLab } from "@/lib/store";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { AnswerCurve, AnswerMap, DigitPad, LooksFor, Tip } from "./answer";
import { Confusion, History, LandscapeCard, SetKey, TruthPlot } from "./charts";
import { createDiagram, type Diagram, type Spot, type Walk } from "./diagram";
import { digitsCsv, fromLink, historyCsv, LINK, modelJson, MOST, numpyCode, toLink, torchCode } from "./files";
import { GradientFlow, HeatKey, LatentChart, Residuals, RocChart, WeightRidges } from "./insight";
import { FITTING, IDEAS, setupFor, START, type Idea } from "./library";
import { classColor, className, css, paintFor } from "./paint";
import { BuildPanel, IdeasPanel, percent, ResultsPanel, TrainPanel, type Miss } from "./panels";
import { stepsFor, StepsPanel } from "./steps";

const TABS = [{ id: "ideas", label: "Examples" }, { id: "build", label: "Model" }, { id: "train", label: "Training" }, { id: "steps", label: "Steps" }, { id: "results", label: "Results" }] as const;
type Tab = (typeof TABS)[number]["id"];
type Speed = "slow" | "normal" | "fast";
const SPEEDS: { id: Speed; label: string }[] = [{ id: "slow", label: "Slow" }, { id: "normal", label: "Normal" }, { id: "fast", label: "Fast" }];
/** Epochs a second. Digits have far more to go through, so each epoch counts for more. */
const PACE: Record<Speed, [points: number, digits: number]> = { slow: [3, 1], normal: [24, 4], fast: [400, 40] };
const PENS = [{ id: "1", label: "Class A" }, { id: "0", label: "Class B" }, { id: "erase", label: "Erase" }] as const;
const EXPORTS = [
  { id: "png", icon: ImageDown, name: "Picture", note: "PNG of the network" },
  { id: "csv", icon: FileSpreadsheet, name: "Training history", note: "CSV, one line for each epoch" },
  { id: "json", icon: Braces, name: "Trained weights", note: "JSON, every weight and bias" },
  { id: "numpy", icon: Code2, name: "NumPy code", note: "Trains it from scratch, every step shown" },
  { id: "torch", icon: Flame, name: "PyTorch code", note: "The same network in PyTorch" },
];
const VIEWS = [{ id: "3d", label: "3D" }, { id: "2d", label: "2D" }] as const;
const SCALES = [{ id: "linear", label: "Linear" }, { id: "log", label: "Log" }] as const;
const EMPTY = "flex h-full items-center justify-center text-[13px] text-zinc-500";
const PILL = "glass-pill !bg-white/90 dark:!bg-[#1d1d21]/90";
/** Points across the map: fewer while it trains, when the next picture is a moment away */
const [FINE, QUICK] = [44, 34];
/** While it trains, the network moves ten times a second and the charts below it twice */
const [LIVELY, CALM] = [100, 480];

const Choice = memo(Segments) as typeof Segments;
/** The same function for as long as the page is open, so that a panel is not drawn again for nothing */
function useSteady<A extends unknown[]>(run: (...a: A) => void): (...a: A) => void {
  const now = useRef(run);
  useEffect(() => {
    now.current = run;
  });
  return useCallback((...a: A) => now.current(...a), []);
}

/** The parts of the setup that can change under a running network */
const LIVE: (keyof Setup)[] = ["optimizer", "rate", "batch", "l2"];

/** Everything the page shows, copied from the run at one moment */
interface Shot {
  /** changes when a new network is made */
  id: number;
  net: Net;
  data: Split;
  epoch: number;
  marks: Mark[];
  trail: Float64Array[];
  flows: number[][];
  broken: boolean;
  fields: Float32Array[][];
  /** how many points across the fields are */
  n: number;
  time: number;
}
const shoot = (run: Run, setup: Setup, id: number, n = FINE): Shot => ({
  id, net: cloneNet(run.net), data: run.data, epoch: run.epoch, marks: run.marks.slice(), trail: run.trail, flows: run.flows.slice(), broken: run.broken,
  fields: setup.data === "digits" ? [] : fieldOf(run.net, setup.features, n),
  n, time: performance.now(),
});

const ready = (s: Setup) => s.data !== "own" || (s.own.length >= 4 && s.own.some((p) => p.c) && s.own.some((p) => !p.c));
const accuracy = (m: Mark, set: "train" | "test") => m[set].good;
const lossAt = (m: Mark, set: "train" | "test") => m[set].loss;
/** R² can be far below zero at the start, which says nothing more than "bad" */
const explained = (m: Mark, set: "train" | "test") => Math.max(m[set].good, -0.2);
const asPercent = (v: number) => `${Math.round(v * 100)}%`;

export function NetworkStudio() {
  const { goHome, pendingInput } = useMathLab();
  const ink = useInk();
  const paint = paintFor(ink.dark);
  const [opening] = useState(() => {
    const link = typeof window === "undefined" || pendingInput ? null : fromLink(window.location.hash);
    const idea = pendingInput ? IDEAS.find((i) => i.name === pendingInput) : undefined;
    const setup = link ?? idea?.setup ?? START;
    return { setup, run: createRun(setup), idea: link ? null : idea?.id ?? "spiral", epochs: idea?.epochs ?? FITTING[setup.data].epochs, tab: (link ? "build" : "ideas") as Tab };
  });
  const [setup, setSetup] = useState<Setup>(opening.setup);
  const run = useRef<Run>(opening.run);
  const [shot, setShot] = useState<Shot>(() => shoot(opening.run, opening.setup, 1));
  const [idea, setIdea] = useState<string | null>(opening.idea);
  // An example starts to learn as soon as it opens; a shared network waits
  const [playing, setPlaying] = useState(() => opening.idea !== null && !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [speed, setSpeed] = useState<Speed>("normal");
  const [goal, setGoal] = useState(opening.epochs);
  const [tab, setTab] = useState<Tab>(opening.tab);
  const [space, setSpace] = useState<(typeof VIEWS)[number]["id"]>("3d");
  const [log, setLog] = useState<"linear" | "log">("linear");
  const [full, setFull] = useState(false);
  const [pen, setPen] = useState<(typeof PENS)[number]["id"]>("1");

  /* What is looked at */
  const [chosen, setChosen] = useState(0);
  const [drawn, setDrawn] = useState<{ ink: Float64Array; truth: number | null } | null>(null);
  const [picked, setPicked] = useState<{ l: number; j: number } | null>(null);
  const [at, setAt] = useState(0);
  const [walking, setWalking] = useState(false);
  const [spot, setSpot] = useState<Spot | null>(null);

  const { task, classes } = DATA[setup.data];
  const curve = task === "curve";
  const digits = setup.data === "digits";
  const mark = shot.marks[shot.marks.length - 1];
  /** the moment the charts show, which may be a little behind */
  const [held, setHeld] = useState(shot);
  // A new network must show at once: the charts can't read one network with the settings of another
  const due = held !== shot && (!playing || held.id !== shot.id || shot.time - held.time > CALM);
  if (due) setHeld(shot);
  const board = due ? shot : held;
  const last = shot.net.layers.length;

  useEffect(() => {
    // The link has done its work; left in place it would reopen this network on every reload
    if (window.location.hash.startsWith(LINK)) window.history.replaceState(null, "", window.location.pathname + window.location.search);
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

  /* ------------------------------ training ------------------------------ */

  const begin = (next: Setup, epochs: number, play = false) => {
    run.current = createRun(next);
    setSetup(next);
    setShot((s) => shoot(run.current, next, s.id + 1));
    setGoal(epochs);
    setPlaying(play && ready(next));
    setChosen(0);
    setPicked(null);
    setAt(0);
    setWalking(false);
    setSpot(null);
    setDrawn(null);
  };
  const change = (part: Partial<Setup>) => {
    const next = { ...setup, ...part };
    setIdea(null);
    if (Object.keys(part).every((k) => LIVE.includes(k as keyof Setup))) {
      if (part.optimizer) forget(run.current);
      setSetup(next);
    } else begin(next, goal);
  };
  const choose = (d: DataId) => {
    setIdea(null);
    begin(setupFor(d, d === "own" ? { own: setup.own } : {}), FITTING[d].epochs);
  };
  const tryIdea = (i: Idea) => {
    setIdea(i.id);
    begin(i.setup, i.epochs, true);
  };
  const togglePlay = () => {
    if (!playing && !ready(setup)) return void toast.error("Place at least four points, with some of each class.");
    if (!playing && run.current.broken) return void begin(setup, goal, true);
    if (!playing && run.current.epoch >= goal) setGoal(run.current.epoch + FITTING[setup.data].epochs);
    setPlaying(!playing);
  };
  const stepOnce = () => {
    if (!ready(setup)) return void toast.error("Place at least four points, with some of each class.");
    setPlaying(false);
    runEpoch(run.current, setup);
    setShot((s) => shoot(run.current, setup, s.id));
    setGoal((g) => Math.max(g, run.current.epoch));
  };

  const live = useRef({ setup, goal });
  useEffect(() => {
    live.current = { setup, goal };
  }, [setup, goal]);
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    let before = performance.now();
    let shown = 0;
    let due = 1;
    const tick = (time: number) => {
      const now = live.current;
      const pace = PACE[speed][now.setup.data === "digits" ? 1 : 0];
      due = Math.min(due + (pace * (time - before)) / 1000, pace / 4 + 1);
      before = time;
      const start = performance.now();
      // Never longer than a part of a frame, so the page stays smooth on a slow computer
      while (due >= 1 && performance.now() - start < 11 && run.current.epoch < now.goal && !run.current.broken) {
        runEpoch(run.current, now.setup);
        due--;
      }
      const done = run.current.epoch >= now.goal || run.current.broken;
      if (done || time - shown > LIVELY) {
        shown = time;
        setShot((s) => (s.epoch === run.current.epoch && !done ? s : shoot(run.current, now.setup, s.id, done ? FINE : QUICK)));
      }
      if (done) {
        setPlaying(false);
        if (run.current.broken) toast.error("Training diverged. Lower the learning rate and start again.");
        return;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, speed]);

  /* ----------------------------- one sample ----------------------------- */

  const everyone = useMemo(() => [...shot.data.test, ...shot.data.train], [shot.data]);
  const fromPad = digits && drawn !== null;
  const padInk = drawn?.ink;
  const guess = useMemo(() => {
    if (!padInk || !digits) return 0;
    return answerOf(shot.net, forward(shot.net, padInk, workFor(shot.net)));
  }, [padInk, shot.net, digits]);
  const sample = useMemo((): Sample | null => (fromPad && padInk ? { x: 0, y: 0, t: drawn?.truth ?? guess, input: padInk } : everyone[chosen] ?? null), [fromPad, padInk, drawn?.truth, guess, everyone, chosen]);
  const traced = useMemo(() => (sample && sample.input.length === shot.net.sizes[0] ? trace(shot.net, sample, setup.rate) : null), [shot.net, sample, setup.rate]);

  const steps = useMemo(() => stepsFor(last), [last]);
  const step = steps[Math.min(at, steps.length - 1)];
  const [layer, neuron] = (() => {
    // The output step for several classes starts at the right answer, which has the most to say
    const usual = (l: number) => (l === last && task === "multi" ? Math.max(sample?.t ?? 0, 0) : 0);
    if (step.phase === "update" && picked && picked.l > 0) return [picked.l, picked.j];
    return [step.layer, picked?.l === step.layer && step.layer > 0 ? picked.j : usual(step.layer)];
  })();
  const inSteps = tab === "steps" && traced !== null;
  const walk = useMemo((): Walk | null => (inSteps ? { phase: step.phase, layer, neuron } : null), [inSteps, step.phase, layer, neuron]);

  const go = (i: number) => {
    setAt(Math.min(Math.max(i, 0), steps.length - 1));
    setWalking(false);
  };
  useEffect(() => {
    if (!walking) return;
    const wait = setTimeout(() => (at < steps.length - 1 ? setAt(at + 1) : setWalking(false)), 3200);
    return () => clearTimeout(wait);
  }, [walking, at, steps.length]);
  const openTab = (next: Tab) => {
    setTab(next);
    setWalking(false);
    if (next === "steps") setPlaying(false); // the numbers should hold still while they are read
  };
  const another = () => {
    setDrawn(null);
    setChosen((c) => (everyone.length ? (c + 1) % everyone.length : 0));
  };
  const study = (index: number) => {
    setDrawn(null);
    setChosen(index);
    setAt(0);
    openTab("steps");
  };

  const onPoint = (x: number, y: number) => {
    if (setup.data === "own") {
      const near = (p: OwnPoint) => Math.hypot(p.x - x, p.y - y);
      const own = pen === "erase" ? setup.own.filter((p) => near(p) > 0.25) : [...setup.own, { x, y, c: Number(pen) as 0 | 1 }];
      if (own.length > MOST.own) return void toast.error("300 points is the most.");
      // New points join a network that is already learning; it is not started again
      const next = { ...setup, own };
      const r = run.current;
      r.data = makeData(next);
      r.order = Int32Array.from(r.data.train, (_, i) => i);
      r.marks[r.marks.length - 1] = { epoch: r.epoch, train: score(r.net, r.data.train), test: score(r.net, r.data.test) };
      if (!ready(next)) setPlaying(false);
      setSetup(next);
      setChosen(0);
      setShot((s) => shoot(r, next, s.id));
      return;
    }
    let best = 0;
    everyone.forEach((s, i) => {
      const far = (q: Sample) => Math.hypot(q.x - x, (curve ? q.t : q.y) - y);
      if (far(s) < far(everyone[best])) best = i;
    });
    setChosen(best);
  };
  const onDraw = (strokes: Stroke[]) => setDrawn(strokes.length ? { ink: inkOf(strokes), truth: null } : null);

  /* ------------------------------- diagram ------------------------------ */

  const host = useRef<HTMLDivElement>(null);
  const diagram = useRef<Diagram | null>(null);
  const latest = useRef({ pick: (_l: number, _j: number) => {} });
  useEffect(() => {
    latest.current.pick = (l, j) => {
      setPicked((p) => (l < 0 || (!inSteps && p?.l === l && p.j === j) ? null : { l, j }));
      // In the steps, a click moves to the same kind of step for that neuron's layer
      if (inSteps && l > 0 && (step.phase === "forward" || step.phase === "backward")) {
        const to = steps.findIndex((s) => s.phase === step.phase && s.layer === l);
        if (to >= 0) go(to);
      }
    };
  });
  useEffect(() => {
    if (!host.current) return;
    const made = createDiagram(host.current, { hover: setSpot, pick: (l, j) => latest.current.pick(l, j) }, window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    diagram.current = made;
    return () => {
      made.destroy();
      diagram.current = null;
    };
  }, []);
  const inputs = useMemo(() => (digits ? [] : setup.features.map((f) => FEATURES[f].text)), [digits, setup.features]);
  const outputs = useMemo(() => (task === "multi" ? Array.from({ length: classes }, (_, c) => className(setup.data, c)) : [curve ? "ŷ" : "P(A)"]), [task, classes, curve, setup.data]);
  useEffect(() => {
    diagram.current?.set(
      {
        net: shot.net, fields: shot.fields, n: shot.n, kind: digits ? "digits" : curve ? "curve" : "map", work: traced?.work ?? null, inputs, outputs, walk, playing,
        titles: [
          ["Input", digits ? "12 × 12 px" : `${shot.net.sizes[0]} ${shot.net.sizes[0] === 1 ? "feature" : "features"}`],
          ...shot.net.sizes.slice(1, -1).map((count, i): [string, string] => [`Hidden ${i + 1}`, `${count} · ${ACTS[shot.net.act].name}`]),
          ["Output", `${shot.net.sizes[last]} · ${curve ? "Linear" : task === "multi" ? "Softmax" : "Sigmoid"}`],
        ],
        deep: space === "3d",
        picked: inSteps ? null : picked,
      },
      ink.dark
    );
  }, [shot, traced, inputs, outputs, walk, playing, picked, inSteps, digits, curve, task, last, space, ink.dark]);

  const nameOf = (l: number, j: number) => (l === 0 ? (digits ? "The image" : `Input ${inputs[j]}`) : l === last ? (task === "multi" ? `Output ${outputs[j]}` : "The output") : `Hidden ${l}, neuron ${j + 1}`);
  const pixelNeuron = digits && spot?.kind === "node" && spot.l === 1 && last > 1;
  const spotText = () => {
    if (!spot) return null;
    const layerOf = shot.net.layers[(spot.kind === "node" ? spot.l : spot.l + 1) - 1];
    if (spot.kind === "edge") {
      const w = layerOf?.w[spot.j * layerOf.from + spot.i];
      return w === undefined ? null : <>Weight {num(w, 3)}<br /><span className="font-normal text-zinc-600">{nameOf(spot.l, spot.i)} → {nameOf(spot.l + 1, spot.j)}</span></>;
    }
    const a = traced?.work.a[spot.l]?.[spot.j];
    return <>{nameOf(spot.l, spot.j)}<br /><span className="font-normal text-zinc-600">{spot.l > 0 && layerOf ? `Bias ${num(layerOf.b[spot.j], 3)}. ` : ""}{digits && spot.l === 0 ? "144 pixels" : a !== undefined ? `Activation ${num(a, 3)}` : ""}{pixelNeuron && <><br />First-layer weights, blue positive<LooksFor weights={shot.net.layers[0].w.slice(spot.j * 144, (spot.j + 1) * 144)} /></>}</span></>;
  };

  /* ------------------------------- results ------------------------------ */

  const counts = useMemo(() => (curve || !board.data.test.length ? null : confusion(board.net, board.data.test, classes)), [board.net, board.data, curve, classes]);
  const { misses, pairs, curves } = useMemo(() => {
    const work = workFor(board.net);
    const all = board.data.test.map((s, index) => {
      const out = forward(board.net, s.input, work);
      const said = answerOf(board.net, out);
      return { sample: s, index, said, out: out.slice(), sure: task === "binary" ? Math.max(out[0], 1 - out[0]) : task === "multi" ? out[said] : Math.abs(said - s.t) };
    });
    const wrong: Miss[] = (curve ? all : all.filter((m) => m.said !== m.sample.t)).sort((a, b) => b.sure - a.sure).slice(0, curve ? 5 : 8);
    // For two classes one curve says it all; for more, each class against the rest
    const roc = curve ? [] : Array.from({ length: task === "multi" ? classes : 1 }, (_, c) => (task === "multi" ? c : 1)).flatMap((c) => {
      const made = rocOf(all.map((m) => m.out[task === "multi" ? c : 0]), all.map((m) => m.sample.t === c));
      return made ? [{ c, roc: made }] : [];
    });
    return { misses: wrong, pairs: all.map((m): [number, number] => [m.sample.t, m.said]), curves: roc };
  }, [board.net, board.data, task, curve, classes]);
  const auc = curves.length ? curves.reduce((sum, { roc }) => sum + roc.auc, 0) / curves.length : null;
  const inSpace = useMemo(() => {
    const samples = digits ? board.data.test : everyone;
    const work = workFor(board.net);
    return { samples, said: samples.map((s) => answerOf(board.net, forward(board.net, s.input, work))) };
  }, [board.net, board.data, digits, everyone]);
  const shownUnit = !inSteps && picked && !digits && !curve && picked.l < last ? shot.fields[picked.l]?.[picked.j] ?? null : null;
  const names = useMemo(() => Array.from({ length: classes }, (_, c) => className(setup.data, c)), [classes, setup.data]);
  // Class A comes first, though it is class 1 inside a network with one output
  const table = useMemo(() => (task === "binary" ? { counts: (counts ?? []).map((r) => [...r].reverse()).reverse(), names: [...names].reverse() } : { counts: counts ?? [], names }), [counts, names, task]);
  const layerNames = useMemo(() => board.net.layers.map((_, l) => (l === last - 1 ? "Output" : `Hidden ${l + 1}`)), [board.net, last]);

  /* The landscape is the slowest to work out, so it is redrawn now and then while training, and finely once it stops */
  const [land, setLand] = useState<{ id: number; of: Landscape } | null>(null);
  const drawnAt = useRef({ id: 0, time: 0 });
  useEffect(() => {
    if (!shot.data.train.length || shot.broken) return;
    const now = performance.now();
    if (playing && drawnAt.current.id === shot.id && now - drawnAt.current.time < (digits ? 4000 : 1400)) return;
    const wait = setTimeout(() => {
      drawnAt.current = { id: shot.id, time: performance.now() };
      const some = shot.data.train.slice(0, digits ? 50 : playing ? 60 : 150);
      setLand({ id: shot.id, of: landscape(shot.net, shot.trail, some, digits ? (playing ? 16 : 24) : playing ? 26 : 44) });
    }, playing ? 0 : 260);
    return () => clearTimeout(wait);
  }, [shot, playing, digits]);

  /* ------------------------------- export ------------------------------- */

  const share = () => void copyText(`${window.location.origin}${window.location.pathname}${toLink(setup)}`, "Link copied. It opens this network, ready to train");
  const runExport = (id: string) => {
    if (id === "png") {
      diagram.current?.picture(ink.paper).toBlob((b) => {
        if (!b) return;
        save(b, "neural-network.png", "image/png");
        toast.success("Picture saved");
      });
    }
    if (id === "csv") {
      save(historyCsv(shot.marks, curve), "training-history.csv", "text/csv");
      toast.success("Training history saved");
    }
    if (id === "json") {
      save(modelJson(setup, shot.net, shot.epoch), "neural-network.json", "application/json");
      toast.success("Weights saved");
    }
    if (id === "numpy" || id === "torch") {
      if (!ready(setup)) return void toast.error("Place some points first.");
      const code = (id === "numpy" ? numpyCode : torchCode)(setup, shot.data, goal);
      save(code, id === "numpy" ? "network_numpy.py" : "network_torch.py", "text/x-python");
      if (digits) setTimeout(() => save(digitsCsv(shot.data), "digits.csv", "text/csv"), 400);
      toast.success(digits ? "Code and digits.csv saved. Keep them together" : "Python code saved");
    }
  };

  /* -------------------------------- page -------------------------------- */

  const keys = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    const act: Record<string, () => void> = {
      " ": togglePlay, s: stepOnce, r: () => begin(setup, goal), f: () => setFull((v) => !v),
      ArrowRight: () => (inSteps ? go(at + 1) : diagram.current?.turn(0.12, 0)), ArrowLeft: () => (inSteps ? go(at - 1) : diagram.current?.turn(-0.12, 0)),
      ArrowUp: () => diagram.current?.turn(0, 0.08), ArrowDown: () => diagram.current?.turn(0, -0.08), v: () => setSpace((v) => (v === "3d" ? "2d" : "3d")),
    };
    const todo = act[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!todo) return;
    e.preventDefault();
    todo();
  };
  const [onIdea, onChange, onData, onStudy, onTab] = [useSteady(tryIdea), useSteady(change), useSteady(choose), useSteady(study), useSteady(openTab)];
  const [onPlace, onInk, onNext] = [useSteady(onPoint), useSteady(onDraw), useSteady(another)];
  const sizes = useMemo(() => sizesOf(setup), [setup]);
  const small = `${PILL} flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-zinc-600 hover:text-zinc-900`;
  const good = curve ? num(Math.max(mark.test.good, -9.99), 3) : percent(mark.test.good);
  const shares = traced?.work.a[last] ?? new Float64Array(classes);

  return (
    <div className="-mx-4 -mt-2 sm:-mx-8 sm:-mt-4">
      <div className="home-grid space-y-3 sm:space-y-4">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <span className="apple-clay-blue flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-white"><Network className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h1 className="brand-wordmark text-xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-2xl">
              Neural <span className="font-editorial text-brand">Network</span>
            </h1>
            <p className="mt-0.5 truncate text-xs text-zinc-500">Design a multilayer perceptron, train it live and trace every gradient.</p>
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

        <div className={cn(full ? "fixed inset-0 z-[60] !m-0 grid bg-background p-2 max-lg:overflow-y-auto sm:p-3 lg:grid-cols-[minmax(0,1fr)_390px]" : "grid lg:h-[clamp(480px,calc(100svh-178px),860px)] lg:grid-cols-[minmax(0,1fr)_minmax(350px,27%)]", "gap-3 sm:gap-4")}>
          <section aria-label="Network" className="relative flex min-h-0 min-w-0 flex-col">
            <Frost className="apple-glass-card rounded-[22px]" />
            <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
              <div className="relative h-[360px] min-w-0 md:h-[460px] md:flex-1 lg:h-auto">
                <div
                  ref={host}
                  tabIndex={0}
                  role="application"
                  aria-label={`A network with ${shot.net.sizes.join(", ")} neurons from inputs to output. Space starts and stops training, S trains for one epoch, R starts again, V switches between 3D and 2D, the arrow keys turn it, F fills the screen`}
                  onKeyDown={keys}
                  className="absolute inset-0 select-none overflow-hidden rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
                />
                {spot && <Tip x={spot.x} y={spot.y} w={spot.wide} tall={pixelNeuron}>{spotText()}</Tip>}
                <div className="pointer-events-none absolute left-4 right-[152px] top-3.5">
                  <p className="truncate text-[12.5px] font-semibold tabular-nums text-zinc-900">MLP {shot.net.sizes.join(" – ")}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-zinc-500">
                    <span>{weightCount(shot.net.sizes).toLocaleString("en")} parameters</span>
                    {([["Positive weight", paint.sides[0]], ["Negative", paint.sides[1]], ["Gradient", paint.back]] as const).map(([name, color]) => <span key={name} className="flex items-center gap-1.5 max-xl:hidden"><span aria-hidden className="h-[2.5px] w-3 rounded-full" style={{ background: css(color) }} />{name}</span>)}
                  </p>
                </div>
                <div className="absolute right-3 top-3 flex items-center gap-1.5">
                  <Choice label="View" value={space} options={VIEWS} onChange={setSpace} />
                  <button type="button" className={small} aria-label={full ? "Leave full screen" : "Full screen"} title={full ? "Leave full screen (Esc)" : "Full screen"} onClick={() => setFull((v) => !v)}>{full ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}</button>
                </div>
              </div>

              <div className="relative flex min-h-0 flex-col gap-3 border-black/[0.06] p-4 dark:border-white/[0.08] max-md:border-t md:w-[39%] md:border-l">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="brand-wordmark text-sm font-bold text-zinc-900">{digits ? "Handwriting input" : curve ? "Function fit" : shownUnit && picked ? nameOf(picked.l, picked.j) : "Decision boundary"}</h2>
                  {setup.data === "own" && <Choice label="Pen" value={pen} options={PENS} onChange={setPen} />}
                </div>
                <div className={cn("relative min-h-0", digits ? "h-[430px] lg:h-auto lg:flex-1" : "h-[320px] md:flex-1")}>
                  {digits ? (
                    <DigitPad ink={sample?.input ?? new Float64Array(144)} shares={shares} trained={shot.epoch > 0} drawn={fromPad} truth={sample && !fromPad ? sample.t : null} onDraw={onInk} onNext={onNext} />
                  ) : curve ? (
                    <AnswerCurve data={setup.data} out={shot.fields[last]} n={shot.n} train={shot.data.train} test={shot.data.test} picked={sample} onPoint={onPlace} />
                  ) : (
                    <AnswerMap data={setup.data} out={shot.fields[last]} n={shot.n} train={shot.data.train} test={shot.data.test} picked={setup.data === "own" && !inSteps ? null : sample} unit={shownUnit} onPoint={onPlace} />
                  )}
                  {setup.data === "own" && !setup.own.length && <p className={cn(PILL, "pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium text-zinc-800")}>Click to place points</p>}
                </div>
                {!digits && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-zinc-600">
                    {curve ? (
                      <>
                        <span className="flex items-center gap-1.5"><span aria-hidden className="h-[3px] w-4 rounded-full bg-brand" />Prediction</span>
                        <span className="flex items-center gap-1.5"><span aria-hidden className="h-[2px] w-4 rounded-full bg-zinc-400" />Target function</span>
                      </>
                    ) : names.map((n, c) => ({ n, c })).sort((a, b) => a.n.localeCompare(b.n)).map(({ n, c }) => <span key={n} className="flex items-center gap-1.5"><Swatch kind={task === "binary" ? 1 - c : c} color={css(classColor(paint, task, c))} />{n}</span>)}
                    <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full border-[1.8px] border-zinc-500" />Test sample</span>
                  </div>
                )}
              </div>
            </div>

            <div className="relative border-t border-black/[0.06] dark:border-white/[0.08]">
              <div aria-hidden className="absolute inset-x-0 -top-px h-[2px] overflow-hidden"><div className="h-full bg-brand transition-[width] duration-100" style={{ width: `${Math.min(shot.epoch / goal, 1) * 100}%` }} /></div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3">
                <div className="flex items-center gap-2">
                  <button type="button" onClick={togglePlay} aria-label={playing ? "Pause training" : "Train"} title={playing ? "Pause" : "Train"} className="apple-clay-blue flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-white transition-transform active:scale-95">{playing ? <Pause className="h-[18px] w-[18px] fill-current" /> : <Play className="h-[18px] w-[18px] translate-x-px fill-current" />}</button>
                  <button type="button" onClick={stepOnce} aria-label="Train for one epoch" title="One epoch" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-700"><StepForward className="h-4 w-4" /></button>
                  <button type="button" onClick={() => begin(setup, goal)} aria-label="Start again" title="Start again" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-700"><RotateCcw className="h-4 w-4" /></button>
                </div>
                <Choice label="Speed" value={speed} options={SPEEDS} onChange={setSpeed} />
                <dl className="ml-auto flex gap-5 tabular-nums max-sm:ml-0 max-sm:w-full max-sm:justify-between sm:gap-7">
                  {([["Epoch", `${shot.epoch}`, `/ ${goal}`], ["Train loss", num(mark.train.loss, 3), ""], ["Test loss", num(mark.test.loss, 3), ""], [curve ? "Test R²" : "Test accuracy", good, ""]] as const).map(([name, v, more]) => (
                    <div key={name}>
                      <dt className="text-[11px] text-zinc-500">{name}</dt>
                      <dd className="text-[17px] font-bold leading-tight text-zinc-900">{v}{more && <span className="ml-1 text-[11px] font-normal text-zinc-500">{more}</span>}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </section>

          <section aria-label="Network tools" className="relative flex min-h-0 min-w-0 flex-col">
            <Frost className="apple-glass-card rounded-[22px]" />
            <div className="relative px-3 pt-3 sm:px-4 sm:pt-4"><Choice label="Tools" value={tab} options={TABS} onChange={onTab} wide /></div>
            <div key={tab} className="relative min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-4 [mask-image:linear-gradient(to_bottom,black_calc(100%-24px),transparent)] [scrollbar-width:thin] max-lg:max-h-[620px]" tabIndex={0} role="region" aria-label={TABS.find((t) => t.id === tab)?.label}>
              {tab === "ideas" && <IdeasPanel current={idea} onPick={onIdea} />}
              {tab === "build" && <BuildPanel setup={setup} onChange={onChange} onData={onData} sizes={sizes} />}
              {tab === "train" && <TrainPanel setup={setup} onChange={onChange} trainCount={shot.data.train.length} />}
              {tab === "steps" && (traced && walk ? (
                <StepsPanel
                  setup={setup} trace={traced} steps={steps} at={at} walk={walk} running={walking} drawn={fromPad}
                  onAt={go} onNext={another} onTruth={(truth) => setDrawn((d) => d && { ...d, truth })}
                  onRun={(on) => { if (on && at === steps.length - 1) setAt(0); setWalking(on); }}
                  onNeuron={(l, j) => setPicked({ l, j })}
                />
              ) : <p className="text-[13px] leading-relaxed text-zinc-600">Place some points on the map first, then trace one of them through the network.</p>)}
              {tab === "results" && <ResultsPanel setup={setup} net={board.net} mark={board.marks[board.marks.length - 1]} broken={board.broken} counts={counts} misses={misses} auc={auc} onPick={onStudy} />}
            </div>
          </section>
        </div>

        <div className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
          <ChartCard title="Loss" note={curve ? "Mean squared error, halved" : "Cross-entropy"} extra={<div className="flex items-center gap-3"><SetKey /><Choice label="Scale" value={log} options={SCALES} onChange={setLog} /></div>}>
            <History marks={board.marks} value={lossAt} name="Loss" format={(v) => num(v, 2)} log={log === "log"} />
          </ChartCard>
          <ChartCard title={curve ? "R²" : "Accuracy"} note={curve ? "Share of the variance explained" : "Share of samples classified correctly"} extra={<SetKey />}>
            <History marks={board.marks} value={curve ? explained : accuracy} name={curve ? "R squared" : "Accuracy"} format={curve ? (v) => num(v, 2) : asPercent} most={1} />
          </ChartCard>
          <ChartCard title={curve ? "Predicted vs actual" : "Confusion matrix"} note={`${board.data.test.length} test samples`} className="md:max-xl:col-span-2">
            {curve ? <TruthPlot pairs={pairs} /> : counts ? <Confusion {...table} /> : <p className={EMPTY}>No test samples yet</p>}
          </ChartCard>
        </div>
        <div className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-4">
          <LandscapeCard land={land?.id === shot.id ? land.of : null} run={shot.id} className="md:col-span-2" height="h-[340px]" />
          <ChartCard title={curve ? "Residuals" : "ROC curve"} note={curve ? "Errors on the test set" : classes > 2 ? "Each class against the rest, test set" : "Every threshold, test set"} height="h-[340px]">
            {curve ? <Residuals pairs={pairs} /> : curves.length ? <RocChart curves={curves} names={names} task={task} /> : <p className={EMPTY}>Needs test samples of both classes</p>}
          </ChartCard>
          <ChartCard title="Latent space" note={last > 1 ? "Samples in the last hidden layer (PCA)" : "Samples in the input features (PCA)"} height="h-[340px]">
            {inSpace.samples.length > 2 ? <LatentChart net={board.net} samples={inSpace.samples} said={inSpace.said} names={names} task={task} onPick={onStudy} /> : <p className={EMPTY}>No samples yet</p>}
          </ChartCard>
        </div>
        <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
          <ChartCard title="Gradient flow" note="Average gradient size in each layer, by epoch" extra={board.flows.length ? <HeatKey flows={board.flows} /> : undefined} height="h-[250px]">
            {board.flows.length ? <GradientFlow flows={board.flows} names={layerNames} /> : <p className={EMPTY}>Starts with the first epoch</p>}
          </ChartCard>
          <ChartCard title="Weight distributions" note="Each layer now, and dashed at initialisation" height="h-[250px]">
            <WeightRidges net={board.net} first={board.trail[0]} names={layerNames} />
          </ChartCard>
        </div>
      </div>
    </div>
  );
}

function Swatch({ kind, color }: { kind: number; color: string }) {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden fill={color}>
      {kind === 0 ? <circle cx="5.5" cy="5.5" r="5" /> : kind === 1 ? <rect x="1" y="1" width="9" height="9" /> : <path d="M5.5 0.5L10.8 10H0.2Z" />}
    </svg>
  );
}
