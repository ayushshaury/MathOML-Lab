"use client";

import { memo, useEffect, useRef } from "react";
import { Minus, Plus, Shuffle, Trash2 } from "lucide-react";
import { MathText } from "@/components/math/MathText";
import { Dial } from "@/components/surface/panels";
import { PanelTitle, Rule, Segments, num } from "@/components/surface/parts";
import { ACTS, CURVES, DATA, FEATURES, REACH, classScores, featuresFor, makeData, weightCount, type Act, type DataId, type Init, type Mark, type Net, type Optimizer, type Sample, type Setup } from "@/lib/math/neural";
import { useInk } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { BATCHES, countRange, MOST, neuronsFor } from "./files";
import { IDEAS, setupFor, type Idea } from "./library";
import { classColor, className, css, inkPicture, paintFor, shape, shapeOf } from "./paint";

const CHIP = "cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-all";
const chip = (on: boolean) => cn(CHIP, on ? "apple-clay-primary text-primary-foreground" : "glass-pill text-zinc-700");
const ROUND = "apple-clay-surface flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-700 disabled:cursor-default disabled:opacity-40";

/** A small picture of a data set */
const Thumb = memo(function Thumb({ data }: { data: DataId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { dark } = useInk();
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (!c) return;
    const p = paintFor(dark);
    const S = 112;
    c.clearRect(0, 0, S, S);
    c.fillStyle = css(p.none);
    c.fillRect(0, 0, S, S);
    const at = (v: number) => S / 2 + (v / REACH) * S * 0.46;
    const { task } = DATA[data];
    if (data === "own") {
      c.strokeStyle = css(p.strong, 0.6);
      c.lineWidth = 6;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(S / 2, S * 0.32);
      c.lineTo(S / 2, S * 0.68);
      c.moveTo(S * 0.32, S / 2);
      c.lineTo(S * 0.68, S / 2);
      c.stroke();
      return;
    }
    if (data === "digits") {
      const set = makeData(setupFor("digits", { count: 40, seed: 3 })).train;
      [3, 5, 8, 2].forEach((d, i) => {
        const s = set.find((q) => q.t === d);
        if (s) c.drawImage(inkPicture(p, s.input), (i % 2) * 54 + 4, Math.floor(i / 2) * 54 + 4, 50, 50);
      });
      return;
    }
    const { train } = makeData(setupFor(data, { count: task === "curve" ? 46 : 110 }));
    if (task === "curve") {
      c.strokeStyle = css(p.sides[0]);
      c.lineWidth = 5;
      c.beginPath();
      for (let x = -REACH; x <= REACH; x += 0.05) c.lineTo(at(x), S / 2 - CURVES[data]!(x) * S * 0.33);
      c.stroke();
    }
    for (const s of train) {
      shape(c, at(s.x), task === "curve" ? S / 2 - s.t * S * 0.33 : at(-s.y), task === "curve" ? 0 : shapeOf(task, s.t), 4);
      c.fillStyle = task === "curve" ? css(p.strong, 0.5) : css(classColor(p, task, s.t));
      c.fill();
    }
  }, [data, dark]);
  return <canvas ref={ref} width={112} height={112} aria-hidden className="h-14 w-14 rounded-[12px] ring-1 ring-black/10 dark:ring-white/15" />;
});

/* ------------------------------------------------------------------ */
/* Ideas                                                               */
/* ------------------------------------------------------------------ */

export const IdeasPanel = memo(function IdeasPanel({ current, onPick }: { current: string | null; onPick: (i: Idea) => void }) {
  return (
    <>
      <p className="mb-3 text-[13px] leading-relaxed text-zinc-600">Ready-made experiments. Choose one and training starts.</p>
      <ul className="-mx-2 space-y-0.5">
        {IDEAS.map((i) => {
          const on = i.id === current;
          return (
            <li key={i.id}>
              <button type="button" aria-pressed={on} onClick={() => onPick(i)} className={cn("flex w-full cursor-pointer gap-3 rounded-2xl p-2 text-left transition-colors", on ? "apple-clay-surface" : "hover:bg-black/[0.035] dark:hover:bg-white/[0.05]")}>
                <Thumb data={i.setup.data} />
                <span className="min-w-0 flex-1 self-center">
                  <span className="flex items-baseline justify-between gap-2"><span className="truncate text-[13px] font-semibold text-zinc-900">{i.name}</span><span className="shrink-0 text-[10.5px] text-zinc-500">{i.tag}</span></span>
                  <span className={cn("mt-0.5 block text-xs leading-relaxed text-zinc-600", !on && "line-clamp-2")}>{i.lesson}</span>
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
/* Build                                                               */
/* ------------------------------------------------------------------ */

const ACT_NOTES: Record<Act, string> = {
  tanh: "Output from −1 to 1, centred on zero. Smooth, and a strong default for small networks.",
  relu: "Zero below zero, linear above. Cheap, and the standard choice in deep networks.",
  leaky: "ReLU with a small slope below zero, so neurons cannot die.",
  sigmoid: "Output from 0 to 1. Saturates easily, which makes gradients vanish in deep networks.",
  swish: "z·σ(z), a smooth relative of ReLU used in many modern networks.",
  linear: "No non-linearity, so any depth collapses to one linear model.",
};
const INITS: { id: Init; label: string }[] = [{ id: "auto", label: "Xavier/He" }, { id: "large", label: "Large" }, { id: "tiny", label: "Tiny" }, { id: "zero", label: "Zero" }];
const INIT_NOTES: Record<Init, string> = {
  auto: "Variance scaled to each layer: He for ReLU types, Xavier for the rest.",
  large: "Too much variance: neurons start out saturated and learn slowly.",
  tiny: "Very small variance: signals and gradients start out faint.",
  zero: "No symmetry breaking, so neurons in a layer stay identical.",
};

interface EditProps { setup: Setup; onChange: (change: Partial<Setup>) => void }

export const BuildPanel = memo(function BuildPanel({ setup, onChange, onData, sizes }: EditProps & { onData: (d: DataId) => void; sizes: number[] }) {
  const { data, hidden } = setup;
  const most = neuronsFor(data);
  const [least, top, step] = countRange(data);
  const resize = (l: number, by: number) => onChange({ hidden: hidden.map((n, i) => (i === l ? Math.min(Math.max(n + by, 1), most) : n)) });
  return (
    <>
      <PanelTitle>Dataset</PanelTitle>
      <div className="grid grid-cols-4 gap-x-2 gap-y-3" role="group" aria-label="Dataset">
        {(Object.keys(DATA) as DataId[]).map((d) => (
          <button key={d} type="button" aria-pressed={data === d} title={DATA[d].note} onClick={() => onData(d)} className="flex cursor-pointer flex-col items-center gap-1.5">
            <span className={cn("rounded-[14px] p-[3px] transition-shadow", data === d && "ring-2 ring-brand")}><Thumb data={d} /></span>
            <span className={cn("text-[11px]", data === d ? "font-semibold text-zinc-900" : "text-zinc-600")}>{DATA[d].name}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-zinc-500">{DATA[data].note}.</p>
      {data !== "own" && (
        <div className="mt-2">
          <Dial label={data === "digits" ? "Handwriting variation" : "Noise"} value={setup.noise} shown={`${Math.round(setup.noise * 100)}%`} min={0} max={1} step={0.05} onChange={(noise) => onChange({ noise })} />
          <Dial label="Samples" value={setup.count} shown={String(setup.count)} min={least} max={top} step={step} onChange={(count) => onChange({ count })} />
        </div>
      )}
      <Dial label="Test split" value={setup.split} shown={`${Math.round(setup.split * 100)}%`} min={0.1} max={0.5} step={0.05} onChange={(split) => onChange({ split })} />
      {data !== "digits" && (
        <>
          <Rule />
          <PanelTitle>Input features</PanelTitle>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Input features">
            {featuresFor(data).map((f) => {
              const on = setup.features.includes(f);
              return (
                <button key={f} type="button" aria-pressed={on} onClick={() => (!on || setup.features.length > 1) && onChange({ features: featuresFor(data).filter((g) => (g === f ? !on : setup.features.includes(g))) })} className={cn(chip(on), "min-w-10 font-semibold")}>{FEATURES[f].text}</button>
              );
            })}
          </div>
        </>
      )}
      <Rule />
      <PanelTitle extra={<button type="button" disabled={hidden.length >= MOST.layers} onClick={() => onChange({ hidden: [...hidden, Math.min(hidden[hidden.length - 1] ?? 4, most)] })} className="glass-pill inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-zinc-700 disabled:cursor-default disabled:opacity-40"><Plus className="h-3 w-3" /> Add a layer</button>}>Hidden layers</PanelTitle>
      {hidden.length ? (
        <ul className="space-y-1.5">
          {hidden.map((n, l) => (
            <li key={l} className="flex items-center gap-2 text-[13px] text-zinc-800">
              <span className="w-14 shrink-0">Layer {l + 1}</span>
              <button type="button" className={ROUND} aria-label={`One neuron fewer in layer ${l + 1}`} disabled={n <= 1} onClick={() => resize(l, -1)}><Minus className="h-3.5 w-3.5" /></button>
              <span className="w-[76px] text-center text-xs tabular-nums">{n} {n === 1 ? "neuron" : "neurons"}</span>
              <button type="button" className={ROUND} aria-label={`One neuron more in layer ${l + 1}`} disabled={n >= most} onClick={() => resize(l, 1)}><Plus className="h-3.5 w-3.5" /></button>
              <button type="button" aria-label={`Remove layer ${l + 1}`} onClick={() => onChange({ hidden: hidden.filter((_, i) => i !== l) })} className="ml-auto flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900"><Trash2 className="h-3.5 w-3.5" /></button>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs leading-relaxed text-zinc-500">None. This is a linear model.</p>}
      <p className="mt-3 text-xs text-zinc-500">{weightCount(sizes).toLocaleString("en")} trainable parameters.</p>
      <Rule />
      <PanelTitle>Activation</PanelTitle>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Activation">
        {(Object.keys(ACTS) as Act[]).map((a) => <button key={a} type="button" aria-pressed={setup.act === a} onClick={() => onChange({ act: a })} className={chip(setup.act === a)}>{ACTS[a].name}</button>)}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <ActCurve act={setup.act} />
        <p className="text-xs leading-relaxed text-zinc-500">{ACT_NOTES[setup.act]}</p>
      </div>
      <Rule />
      <PanelTitle extra={<button type="button" onClick={() => onChange({ seed: (setup.seed % 9999) + 1 })} className="glass-pill inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium text-zinc-700"><Shuffle className="h-3 w-3" /> New seed</button>}>Weight initialisation</PanelTitle>
      <Segments label="Weight initialisation" value={setup.init} options={INITS} onChange={(init) => onChange({ init })} wide />
      <p className="mt-2.5 text-xs leading-relaxed text-zinc-500">{INIT_NOTES[setup.init]}</p>
    </>
  );
});

function ActCurve({ act }: { act: Act }) {
  const { line } = useInk();
  const { f } = ACTS[act];
  const pts = Array.from({ length: 61 }, (_, i) => -3 + i / 10).map((x) => `${(36 + x * 11).toFixed(1)},${(26 - f(x) * 11).toFixed(1)}`);
  return (
    <svg width="72" height="52" aria-hidden className="shrink-0 overflow-hidden rounded-[10px] bg-zinc-200/40">
      <path d="M0 26H72M36 0V52" stroke={line(0.12)} />
      <path d={`M${pts.join("L")}`} fill="none" className="stroke-brand" strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Train                                                               */
/* ------------------------------------------------------------------ */

const OPTIMIZERS: { id: Optimizer; label: string; note: string; tex: string }[] = [
  { id: "sgd", label: "SGD", note: "Stochastic gradient descent: a step against the gradient of each mini-batch.", tex: "w \\leftarrow w - \\eta\\, g" },
  { id: "momentum", label: "Momentum", note: "Adds a running velocity, which damps zig-zags and speeds up long slopes.", tex: "v \\leftarrow 0.9\\,v + g,\\quad w \\leftarrow w - \\eta\\, v" },
  { id: "rmsprop", label: "RMSProp", note: "Scales each weight's step by the recent size of its gradient.", tex: "s \\leftarrow 0.99\\,s + 0.01\\,g^2,\\quad w \\leftarrow w - \\eta\\,\\frac{g}{\\sqrt{s}}" },
  { id: "adam", label: "Adam", note: "Momentum and per-weight scaling together. The usual default.", tex: "w \\leftarrow w - \\eta\\,\\frac{\\hat m}{\\sqrt{\\hat v}}" },
];
const RATES = [0.0001, 0.0003, 0.001, 0.003, 0.005, 0.01, 0.02, 0.03, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 3, 10];
const COSTS = [0, 0.0001, 0.0003, 0.001, 0.003, 0.01, 0.03, 0.1, 0.3];
const nearest = (list: number[], v: number) => list.reduce((best, x, i) => (Math.abs(Math.log(x + 1e-6) - Math.log(v + 1e-6)) < Math.abs(Math.log(list[best] + 1e-6) - Math.log(v + 1e-6)) ? i : best), 0);

export const TrainPanel = memo(function TrainPanel({ setup, onChange, trainCount }: EditProps & { trainCount: number }) {
  const chosen = OPTIMIZERS.find((o) => o.id === setup.optimizer)!;
  const updates = Math.ceil(trainCount / setup.batch);
  return (
    <>
      <PanelTitle>Optimiser</PanelTitle>
      <Segments label="Optimiser" value={setup.optimizer} options={OPTIMIZERS} onChange={(optimizer) => onChange({ optimizer })} wide />
      <p className="mb-2 mt-3 text-xs leading-relaxed text-zinc-600">{chosen.note}</p>
      <div className="overflow-x-auto rounded-2xl border border-white/80 bg-zinc-200/40 px-3 py-2 text-[13.5px] text-zinc-900 shadow-inner dark:border-white/10"><MathText tex={chosen.tex} display /></div>
      <Rule />
      <Dial label="Learning rate η" value={nearest(RATES, setup.rate)} shown={String(setup.rate)} min={0} max={RATES.length - 1} step={1} onChange={(i) => onChange({ rate: RATES[i] })} />
      <p className="text-xs leading-relaxed text-zinc-500">{setup.optimizer === "adam" || setup.optimizer === "rmsprop" ? (setup.rate > 0.1 ? "High for this optimiser. Training may not converge." : setup.rate < 0.001 ? "Low: stable, but slow." : "In the usual range for this optimiser.") : setup.rate >= 1 ? "High. Steps may overshoot the minimum." : setup.rate < 0.01 ? "Low: stable, but slow." : "In the usual range for this optimiser."}</p>
      <div className="mt-3" />
      <Dial label="Batch size" value={BATCHES.indexOf(setup.batch)} shown={String(setup.batch)} min={0} max={BATCHES.length - 1} step={1} onChange={(i) => onChange({ batch: BATCHES[i] })} />
      <p className="text-xs leading-relaxed text-zinc-500">{trainCount ? `${updates} ${updates === 1 ? "update" : "updates"} per epoch. ${setup.batch <= 4 ? "Small batches give noisy gradients." : "Larger batches give smoother gradients."}` : "Add some samples first."}</p>
      <div className="mt-3" />
      <Dial label="L2 regularisation λ" value={nearest(COSTS, setup.l2)} shown={setup.l2 ? String(setup.l2) : "off"} min={0} max={COSTS.length - 1} step={1} onChange={(i) => onChange({ l2: COSTS[i] })} />
      <p className="text-xs leading-relaxed text-zinc-500">{setup.l2 ? "Penalises large weights, which keeps the learned function smooth." : "Useful when test accuracy falls behind training accuracy."}</p>
      <Rule />
      <p className="text-xs leading-relaxed text-zinc-500">These can change while the network trains. Changes under Model start a new network.</p>
    </>
  );
});

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

export const percent = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(v > 0.9995 || v < 0.1 ? 0 : 1)}%` : "none");

/** A plain reading of how the training went */
function verdict(mark: Mark, curve: boolean, broken: boolean, classes: number): { title: string; text: string } {
  const { train, test } = mark;
  if (broken) return { title: "Training diverged", text: "The loss became infinite. Lower the learning rate and start again." };
  if (!mark.epoch) return { title: "Untrained", text: "The weights are still at their starting values. Press play to train." };
  const good = curve ? 0.9 : 0.93;
  const gap = train.good - test.good;
  if (train.good >= good && gap > 0.08) return { title: "Overfitting", text: "Training performance is well above test performance. Try more samples, a smaller network or L2 regularisation." };
  if (train.good >= good) return { title: "Generalises well", text: "Training and test performance are both high, so the network learned the pattern and not just the samples." };
  if (!curve && train.good < 1 / classes + 0.12) return { title: "At chance level", text: "No better than guessing so far. Train for longer, or check the learning rate, the initialisation and the layer sizes." };
  return { title: gap > 0.1 ? "Starting to overfit" : "Underfitting", text: gap > 0.1 ? "The network has part of the pattern, and test performance trails training performance." : "The network has part of the pattern. Train for longer, or add neurons or layers." };
}

export interface Miss { sample: Sample; index: number; said: number; sure: number }

interface ResultsProps {
  setup: Setup;
  net: Net;
  mark: Mark;
  broken: boolean;
  counts: number[][] | null;
  misses: Miss[];
  auc: number | null;
  onPick: (index: number) => void;
}

export const ResultsPanel = memo(function ResultsPanel({ setup, net, mark, broken, counts, misses, auc, onPick }: ResultsProps) {
  const { task, classes } = DATA[setup.data];
  const curve = task === "curve";
  const said = verdict(mark, curve, broken, classes);
  const scores = counts && classScores(counts);
  const { dark } = useInk();
  const p = paintFor(dark);
  return (
    <>
      <h3 className="brand-wordmark text-base font-bold text-zinc-900">{said.title}</h3>
      <p className="mt-1 text-[13px] leading-relaxed text-zinc-700">{said.text}</p>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        {([[curve ? "Test R²" : "Test accuracy", curve ? num(mark.test.good, 3) : percent(mark.test.good)], [curve ? "Training R²" : "Training accuracy", curve ? num(mark.train.good, 3) : percent(mark.train.good)], ["Test loss", num(mark.test.loss, 3)], [curve ? "Test RMSE" : classes > 2 ? "Mean AUC" : "ROC AUC", curve ? num(mark.test.rmse, 3) : auc === null ? "none" : auc.toFixed(3)]] as const).map(([name, v]) => (
          <div key={name} className="apple-clay-surface rounded-2xl px-3.5 py-3">
            <p className="text-[11px] text-zinc-500">{name}</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-zinc-900">{v}</p>
          </div>
        ))}
      </div>
      {scores && (
        <>
          <Rule />
          <PanelTitle>Classification report</PanelTitle>
          <table className="w-full text-xs">
            <thead><tr className="text-right text-[11px] text-zinc-500"><th className="pb-1.5 text-left font-normal">Class</th><th className="pb-1.5 font-normal" title="Of all it called this, how many were">Precision</th><th className="pb-1.5 font-normal" title="Of all there were, how many it found">Recall</th><th className="pb-1.5 font-normal" title="The harmonic mean of precision and recall">F1</th><th className="pb-1.5 font-normal" title="Test samples of this class">Support</th></tr></thead>
            <tbody>
              {scores.map((s, c) => ({ s, c })).sort((a, b) => (task === "binary" ? b.c - a.c : a.c - b.c)).map(({ s, c }) => (
                <tr key={c} className="border-t border-black/[0.05] text-right tabular-nums text-zinc-900 dark:border-white/[0.07]">
                  <td className="py-[5px] text-left"><span className="flex items-center gap-2">{task !== "multi" || classes < 10 ? <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: css(classColor(p, task, c)) }} /> : null}{className(setup.data, c)}</span></td>
                  <td>{percent(s.precision)}</td><td>{percent(s.recall)}</td><td>{percent(s.f1)}</td><td>{s.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">Measured on the test set. Precision: the share of predictions that were right. Recall: the share of the class that was found.</p>
        </>
      )}
      <Rule />
      <PanelTitle>{curve ? "Largest residuals" : "Most confident errors"}</PanelTitle>
      {misses.length ? (
        <ul className="-mx-2 space-y-0.5">
          {misses.map((m) => (
            <li key={m.index}>
              <button type="button" onClick={() => onPick(m.index)} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-left text-xs text-zinc-700 hover:bg-black/[0.035] dark:hover:bg-white/[0.05]">
                {setup.data === "digits" && <InkThumb ink={m.sample.input} />}
                <span className="min-w-0 flex-1">{curve ? <>At x = {num(m.sample.x, 3)}, predicted <strong className="text-zinc-900">{num(m.said, 3)}</strong></> : <>Predicted <strong className="text-zinc-900">{className(setup.data, m.said)}</strong> at {Math.round(m.sure * 100)}%</>}</span>
                <span className="shrink-0 text-zinc-500">actual {curve ? num(m.sample.t, 3) : className(setup.data, m.sample.t)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-zinc-500">{mark.epoch ? "None. Every test sample is classified correctly." : "Train the network first."}</p>}
      {misses.length > 0 && <p className="mt-2 text-[11px] text-zinc-500">Select one to trace it step by step.</p>}
      <Rule />
      <PanelTitle>Parameters</PanelTitle>
      <table className="w-full text-xs">
        <thead><tr className="text-right text-[11px] text-zinc-500"><th className="pb-1.5 text-left font-normal">Layer</th><th className="pb-1.5 font-normal">Weights</th><th className="pb-1.5 font-normal">Biases</th></tr></thead>
        <tbody>
          {net.layers.map((l, i) => <tr key={i} className="border-t border-black/[0.05] text-right tabular-nums text-zinc-900 dark:border-white/[0.07]"><td className="py-[5px] text-left">{i === net.layers.length - 1 ? "Output" : `Hidden ${i + 1}`}</td><td>{l.from} × {l.to} = {(l.from * l.to).toLocaleString("en")}</td><td>{l.to}</td></tr>)}
          <tr className="border-t border-black/[0.05] text-right font-semibold tabular-nums text-zinc-900 dark:border-white/[0.07]"><td className="py-[5px] text-left">Total</td><td colSpan={2}>{weightCount(net.sizes).toLocaleString("en")}</td></tr>
        </tbody>
      </table>
    </>
  );
});

function InkThumb({ ink }: { ink: Float64Array }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { dark } = useInk();
  useEffect(() => {
    if (ref.current) inkPicture(paintFor(dark), ink, ref.current);
  }, [ink, dark]);
  return <canvas ref={ref} aria-hidden className="h-9 w-9 shrink-0 rounded-lg ring-1 ring-black/10 [image-rendering:pixelated] dark:ring-white/15" />;
}
