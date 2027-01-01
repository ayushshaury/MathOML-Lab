"use client";

import { memo } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, Shuffle } from "lucide-react";
import { MathText } from "@/components/math/MathText";
import { PanelTitle } from "@/components/surface/parts";
import { ACTS, DATA, FEATURES, type Setup, type Trace } from "@/lib/math/neural";
import { cn } from "@/lib/utils";
import type { Phase, Walk } from "./diagram";
import { className } from "./paint";

export interface Step { phase: Phase; layer: number; title: string }

/** The whole lesson, from the inputs to the changed weights, for a network of this many layers */
export function stepsFor(layers: number): Step[] {
  const name = (l: number) => (l === layers ? "output" : `hidden layer ${l}`);
  return [
    { phase: "input", layer: 0, title: "Input" },
    ...Array.from({ length: layers }, (_, i): Step => ({ phase: "forward", layer: i + 1, title: `Forward pass: ${name(i + 1)}` })),
    { phase: "loss", layer: layers, title: "Loss" },
    ...Array.from({ length: layers }, (_, i): Step => ({ phase: "backward", layer: layers - i, title: i === 0 ? "Backward pass: output error" : `Backward pass: ${name(layers - i)}` })),
    { phase: "update", layer: layers, title: "Gradient step" },
    { phase: "again", layer: layers, title: "Forward pass again" },
  ];
}

/** A number for a formula: short, with brackets when it is negative and something stands before it */
function t(v: number, inside = false): string {
  const a = Math.abs(v);
  let s = a === 0 || a >= 0.01 ? (a >= 1000 ? v.toFixed(0) : v.toFixed(a >= 100 ? 1 : 3).replace(/0$/, "")) : "";
  if (!s) {
    const [m, e] = v.toExponential(1).split("e");
    s = a < 1e-12 ? "0" : `${m}\\cdot 10^{${Number(e)}}`;
  }
  return inside && v < 0 ? `(${s})` : s;
}

/** w·a + w·a + … + b, over as many lines as it needs, with the biggest parts first when there are many */
function sumTex(left: string, names: string, parts: [number, number][], extra: number | null, result: number): string {
  const sorted = parts.length > 4 ? [...parts].sort((a, b) => Math.abs(b[0] * b[1]) - Math.abs(a[0] * a[1])).slice(0, 4) : parts;
  const pieces = sorted.map(([w, a]) => `${t(w, true)}\\cdot ${t(a, true)}`);
  const rest = parts.length - sorted.length;
  if (rest) pieces.push(`\\text{${rest} more}`);
  if (extra !== null) pieces.push(t(extra, true));
  const lines = names ? [`&=\\;${names}`] : [];
  const length = (s: string) => s.replace(/\\text\{(.*?)\}/, "$1").replace(/\\cdot/g, "·").replace(/[ {}^]/g, "").length;
  for (let i = 0; i < pieces.length; ) {
    // Two to a line while they fit beside each other in the panel
    const many = i + 1 < pieces.length && length(pieces[i]) + length(pieces[i + 1]) <= 20 ? 2 : 1;
    lines.push(`&${i ? "+\\;" : "=\\;"}${pieces.slice(i, i + many).join(" + ")}`);
    i += many;
  }
  return `\\begin{aligned}${left}${lines.join("\\\\")}\\\\&=\\;\\mathbf{${t(result)}}\\end{aligned}`;
}

const Formula = ({ tex }: { tex: string }) => (
  <div className="overflow-x-auto rounded-2xl border border-white/80 bg-zinc-200/40 px-3 py-2.5 text-[13.5px] text-zinc-900 shadow-inner [scrollbar-width:thin] dark:border-white/10"><MathText tex={tex} display /></div>
);
const Say = ({ children }: { children: React.ReactNode }) => <p className="my-3 text-[13px] leading-relaxed text-zinc-700">{children}</p>;

interface StepsProps {
  setup: Setup;
  trace: Trace;
  steps: Step[];
  at: number;
  walk: Walk;
  running: boolean;
  drawn: boolean;
  onAt: (i: number) => void;
  onRun: (on: boolean) => void;
  onNeuron: (layer: number, neuron: number) => void;
  onNext: () => void;
  onTruth: (digit: number) => void;
}

export const StepsPanel = memo(function StepsPanel({ setup, trace, steps, at, walk, running, drawn, onAt, onRun, onNeuron, onNext, onTruth }: StepsProps) {
  const { net, work, sample } = trace;
  const { task } = DATA[setup.data];
  const digits = setup.data === "digits";
  const last = net.layers.length;
  const step = steps[at];
  const { layer: l, neuron: j } = walk;
  const layer = net.layers[Math.max(l, 1) - 1];
  const f = ACTS[net.act];
  const inName = (i: number) => (l === 1 ? (digits ? `p_{${i + 1}}` : FEATURES[setup.features[i]].tex) : `a_{${i + 1}}`);
  const truth = task === "curve" ? t(sample.t) : className(setup.data, sample.t);
  const out = work.a[last];
  const sure = (v: number) => `${(v * 100).toFixed(v > 0.995 || v < 0.005 ? 2 : 1)}%`;
  const neuronName = l === last ? (net.sizes[last] > 1 ? `Output ${className(setup.data, j)}` : "The output neuron") : `Neuron ${j + 1}`;

  const table = (head: string[], rows: string[][]) => (
    <>
      <p className="mb-1.5 mt-4 text-[11px] text-zinc-500">{rows.length > 1 ? "All neurons in this layer. Select one to see its sum." : "This layer has one neuron."}</p>
      <div className="max-h-[230px] overflow-y-auto [scrollbar-width:thin]">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-white/95 dark:bg-[#141417]"><tr className="text-right text-[11px] text-zinc-500">{head.map((h, i) => <th key={h} className={cn("pb-1.5 font-normal", !i && "text-left")}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} onClick={() => onNeuron(l, i)} className={cn("cursor-pointer border-t border-black/[0.05] text-right font-mono tabular-nums hover:bg-black/[0.035] dark:border-white/[0.07] dark:hover:bg-white/[0.05]", i === j && "bg-brand/10")}>
                {r.map((v, k) => <td key={k} className={cn("py-[5px]", !k ? "pl-1.5 text-left font-sans text-zinc-600" : "pr-1.5 text-zinc-900")}>{v}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
  const plain = (v: number) => (Math.abs(v) < 0.001 && v !== 0 ? v.toExponential(1) : v.toFixed(3)).replace(/-/g, "−");
  const label = (i: number) => (l === last && net.sizes[last] > 1 ? className(setup.data, i) : l === last ? "Output" : `Neuron ${i + 1}`);

  const body = () => {
    if (step.phase === "input") {
      if (digits) return <Say>The image is 12 by 12 pixels. Each pixel is one number, 0 for paper and 1 for ink, so 144 numbers go in. {sample.t >= 0 && <>The label is <strong>{truth}</strong>.</>}</Say>;
      return (
        <>
          <Say>{net.sizes[0] === 1 ? "One number goes" : `${net.sizes[0]} numbers go`} in. The target is <strong>{truth}</strong>, which only the loss gets to see.</Say>
          <Formula tex={`\\begin{aligned}${setup.features.map((id, i) => `${FEATURES[id].tex} &= ${t(work.a[0][i])}`).join("\\\\")}\\end{aligned}`} />
        </>
      );
    }
    if (step.phase === "forward") {
      const parts = Array.from({ length: layer.from }, (_, i): [number, number] => [layer.w[j * layer.from + i], work.a[l - 1][i]]);
      const z = work.z[l][j];
      const a = work.a[l][j];
      const names = layer.from > 2 ? `w_1${inName(0)}+\\dots+w_{${layer.from}}${inName(layer.from - 1)}+b` : `${Array.from({ length: layer.from }, (_, i) => `w_${i + 1}${inName(i)}`).join("+")}+b`;
      const squash =
        l < last ? (net.act === "linear" ? `a = z = \\mathbf{${t(a)}}` : net.act === "relu" ? `a = \\max(0,\\, ${t(z)}) = \\mathbf{${t(a)}}` : net.act === "leaky" ? `a = ${z > 0 ? "z" : `0.01\\cdot ${t(z, true)}`} = \\mathbf{${t(a)}}` : net.act === "swish" ? `a = z\\cdot\\sigma(z) = \\mathbf{${t(a)}}` : `a = ${f.tex}(${t(z)}) = \\mathbf{${t(a)}}`)
        : task === "binary" ? `p = \\sigma(${t(z)}) = \\frac{1}{1+e^{${t(-z)}}} = \\mathbf{${t(a)}}`
        : task === "multi" ? `p_{${j + 1}} = \\frac{e^{${t(z)}}}{\\sum_k e^{z_k}} = \\mathbf{${t(a)}}`
        : `\\hat y = z = \\mathbf{${t(a)}}`;
      return (
        <>
          <Say><strong>{neuronName}</strong> multiplies each {l === 1 ? "input" : "number from the layer before"} by its weight, adds them up and adds its own bias b.</Say>
          <Formula tex={sumTex("z", names, parts, layer.b[j], z)} />
          <Say>{l < last ? (net.act === "linear" ? "There is no activation, so the sum passes on unchanged." : `The activation ${f.name} makes it non-linear. Without that, all the layers together would be one linear model.`) : task === "binary" ? "The sigmoid turns the sum into a probability." : task === "multi" ? "Softmax turns the sums into probabilities that add up to 1." : "In regression the sum itself is the prediction."}</Say>
          <Formula tex={squash} />
          {table(["", "Sum z", l < last ? "Output a" : task === "curve" ? "Prediction" : "Probability"], Array.from(work.z[l], (v, i) => [label(i), plain(v), plain(work.a[l][i])]))}
        </>
      );
    }
    if (step.phase === "loss") {
      const said = task === "curve" ? <>The network predicts <strong>{plain(out[0])}</strong> and the target is <strong>{plain(sample.t)}</strong>.</> : <>It gives the correct class, {truth}, a probability of <strong>{sure(task === "binary" ? (sample.t ? out[0] : 1 - out[0]) : out[sample.t])}</strong>.</>;
      const p = task === "binary" ? (sample.t ? out[0] : 1 - out[0]) : out[sample.t];
      return (
        <>
          <Say>{said} {task === "curve" ? "Squared error" : "Cross-entropy"} turns that into one number. Zero is perfect.</Say>
          <Formula tex={task === "curve" ? `\\begin{aligned}L &= \\tfrac12(\\hat y - y)^2\\\\&= \\tfrac12(${t(out[0])} - ${t(sample.t, true)})^2 = \\mathbf{${t(trace.loss)}}\\end{aligned}` : `L = -\\ln(${t(p)}) = \\mathbf{${t(trace.loss)}}`} />
          <Say>Training minimises the average of this number over the whole training set.</Say>
        </>
      );
    }
    if (step.phase === "backward") {
      if (l === last) {
        const want = task === "multi" ? (j === sample.t ? 1 : 0) : sample.t;
        return (
          <>
            <Say>The error δ is the derivative of the loss with respect to a neuron&apos;s sum z. At the output it is <strong>prediction minus target</strong>.</Say>
            <Formula tex={`\\delta = ${task === "curve" ? "\\hat y - y" : "p - y"} = ${t(out[j])} - ${t(want, true)} = \\mathbf{${t(work.d[l][j])}}`} />
            <Say>{Math.abs(work.d[l][j]) < 0.02 ? "Almost zero, so this sample has very little left to teach." : work.d[l][j] > 0 ? "Positive: the sum should come down." : "Negative: the sum should go up."}</Say>
            {table(["", "Output", "Target", "Error δ"], Array.from(out, (v, i) => [label(i), plain(v), plain(task === "multi" ? (i === sample.t ? 1 : 0) : sample.t), plain(work.d[l][i])]))}
          </>
        );
      }
      const after = net.layers[l];
      const parts = Array.from({ length: after.to }, (_, k): [number, number] => [after.w[k * after.from + j], work.d[l + 1][k]]);
      const slope = f.d(work.z[l][j]);
      const back = parts.reduce((s, [w, d]) => s + w * d, 0);
      return (
        <>
          <Say><strong>{neuronName}</strong> collects the errors of the neurons it feeds, through the same weights. This is the chain rule.</Say>
          <Formula tex={sumTex("s", "", parts, null, back)} />
          <Say>Then it multiplies by the slope of its activation at z = {plain(work.z[l][j])}. Where that curve is flat, no gradient gets through.</Say>
          <Formula tex={`\\begin{aligned}\\delta &= s\\cdot ${net.act === "linear" ? "1" : "f'(z)"}\\\\&= ${t(back, true)}\\cdot ${t(slope, true)} = \\mathbf{${t(work.d[l][j])}}\\end{aligned}`} />
          {table(["", "Slope", "Error δ"], Array.from(work.d[l], (v, i) => [label(i), plain(f.d(work.z[l][i])), plain(v)]))}
        </>
      );
    }
    if (step.phase === "update") {
      const d = work.d[l][j];
      let big = 0;
      for (let i = 0; i < layer.from; i++) if (Math.abs(work.a[l - 1][i]) > Math.abs(work.a[l - 1][big])) big = i;
      const w = layer.w[j * layer.from + big];
      const g = d * work.a[l - 1][big];
      const fresh = trace.next.layers[l - 1];
      const order = Array.from({ length: layer.from }, (_, i) => i).sort((a, b) => (layer.from > 20 ? Math.abs(work.a[l - 1][b]) - Math.abs(work.a[l - 1][a]) : a - b)).slice(0, 20);
      return (
        <>
          <Say>Each weight moves against its gradient, which is the error δ of the neuron times the number that came in. The learning rate η = {setup.rate} keeps the move small. Here is one weight of <strong>{neuronName}</strong>.</Say>
          <Formula tex={`\\begin{aligned}w_{${big + 1}} &\\leftarrow w_{${big + 1}} - \\eta\\cdot\\delta\\cdot ${inName(big)}\\\\&= ${t(w)} - ${setup.rate}\\cdot ${t(d, true)}\\cdot ${t(work.a[l - 1][big], true)}\\\\&= \\mathbf{${t(w - setup.rate * g)}}\\end{aligned}`} />
          <p className="mb-1.5 mt-4 text-[11px] text-zinc-500">{layer.from > 20 ? "The weights of the darkest pixels" : "All weights of this neuron"}. Select another neuron in the network to see its weights.</p>
          <div className="max-h-[230px] overflow-y-auto [scrollbar-width:thin]">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-white/95 dark:bg-[#141417]"><tr className="text-right text-[11px] text-zinc-500"><th className="pb-1.5 text-left font-normal">Weight</th><th className="pb-1.5 font-normal">Now</th><th className="pb-1.5 font-normal">Gradient</th><th className="pb-1.5 font-normal">New</th></tr></thead>
              <tbody className="text-right font-mono tabular-nums text-zinc-900">
                {order.map((i) => {
                  const k = j * layer.from + i;
                  return <tr key={i} className="border-t border-black/[0.05] dark:border-white/[0.07]"><td className="py-[5px] text-left text-zinc-600">w{i + 1}</td><td>{plain(layer.w[k])}</td><td>{plain(d * work.a[l - 1][i])}</td><td>{plain(fresh.w[k])}</td></tr>;
                })}
                <tr className="border-t border-black/[0.05] dark:border-white/[0.07]"><td className="py-[5px] text-left text-zinc-600">b</td><td>{plain(layer.b[j])}</td><td>{plain(d)}</td><td>{plain(fresh.b[j])}</td></tr>
              </tbody>
            </table>
          </div>
          {setup.optimizer !== "sgd" && <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">This shows plain SGD. Your optimiser, set under Training, builds on the same gradient.</p>}
        </>
      );
    }
    const now = trace.nextWork.a[last];
    const k = task === "multi" ? sample.t : 0;
    const fell = trace.nextLoss < trace.loss;
    return (
      <>
        <Say>The same sample goes through again, with every weight moved one step.</Say>
        <div className="grid grid-cols-2 gap-2.5">
          {([["Loss", trace.loss, trace.nextLoss], [task === "curve" ? "Prediction" : `P of ${className(setup.data, task === "binary" ? 1 : k)}`, out[k], now[k]]] as [string, number, number][]).map(([name, a, b]) => (
            <div key={name} className="apple-clay-surface rounded-2xl px-3.5 py-3">
              <p className="text-[11px] text-zinc-500">{name}</p>
              <p className="mt-1 text-xs tabular-nums text-zinc-600">{plain(a)}</p>
              <p className="text-lg font-bold tabular-nums text-zinc-900">{plain(b)}</p>
            </div>
          ))}
        </div>
        <Say>{Math.abs(trace.nextLoss - trace.loss) < 1e-6 ? "Almost no change: this sample was already learned, or no gradient got through." : fell ? "The loss went down. Training repeats this for every batch, and one pass over the training set is an epoch." : "The loss went up: the step overshot. A lower learning rate would help."}</Say>
      </>
    );
  };

  return (
    <>
      <PanelTitle extra={<button type="button" onClick={onNext} className="glass-pill inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium text-zinc-700"><Shuffle className="h-3 w-3" /> Next sample</button>}>Backpropagation trace</PanelTitle>
      {drawn && (
        <div className="mb-3">
          <p className="mb-1.5 text-[11.5px] text-zinc-600">This is your handwriting. Which digit is it?</p>
          <div className="grid grid-cols-10 gap-1">{Array.from({ length: 10 }, (_, d) => <button key={d} type="button" aria-pressed={sample.t === d} onClick={() => onTruth(d)} className={cn("h-8 cursor-pointer rounded-lg text-xs font-semibold", sample.t === d ? "apple-clay-blue text-white" : "apple-clay-surface text-zinc-800")}>{d}</button>)}</div>
        </div>
      )}
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onAt(at - 1)} disabled={!at} aria-label="Step back" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-700 disabled:cursor-default disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" onClick={() => onRun(!running)} className="apple-clay-primary inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full text-xs font-semibold text-primary-foreground">{running ? <><Pause className="h-3.5 w-3.5" /> Pause</> : <><Play className="h-3.5 w-3.5" /> {at === steps.length - 1 ? "Play again" : "Play all steps"}</>}</button>
        <button type="button" onClick={() => onAt(at + 1)} disabled={at === steps.length - 1} aria-label="Next step" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-700 disabled:cursor-default disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
      </div>
      <div className="mt-3 flex gap-1" role="group" aria-label="Steps">
        {steps.map((s, i) => (
          <button key={i} type="button" onClick={() => onAt(i)} aria-label={`Step ${i + 1}: ${s.title}`} aria-current={i === at ? "step" : undefined} title={s.title} className="group flex-1 cursor-pointer py-1.5">
            <span className={cn("block h-1.5 rounded-full transition-colors", i === at ? (s.phase === "backward" ? "bg-violet-500" : "bg-brand") : i < at ? "bg-zinc-400" : "bg-zinc-200 group-hover:bg-zinc-300")} />
          </button>
        ))}
      </div>
      <div className="mt-3">
        <p className="text-[11px] text-zinc-500">Step {at + 1} of {steps.length}</p>
        <h3 className="brand-wordmark mt-0.5 text-base font-bold text-zinc-900">{step.title}</h3>
      </div>
      <div aria-live="polite">{body()}</div>
    </>
  );
});
