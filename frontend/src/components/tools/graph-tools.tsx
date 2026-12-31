"use client";

import { useMemo, useState } from "react";
import { ToolShell, ExampleChips, SolveButton } from "@/components/math/ToolShell";
import { EquationEditor } from "@/components/math/EquationEditor";
import { Plot2D, analyzeCurve, PLOT_COLORS, signedArea, tangentLine } from "@/components/math/Plot2D";
import { differentiateSteps } from "@/lib/math/differentiate";
import { type PlotSpec } from "@/lib/math/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useMathLab } from "@/lib/store";
import { Plus, Trash2, Eye, EyeOff, Sparkles, Activity } from "lucide-react";
import { toast } from "sonner";

/* ================================================================== */
/* 2D graphing calculator                                              */
/* ================================================================== */

interface FnEntry {
  id: number;
  expr: string;
  visible: boolean;
}

const PRESET_2D_CURVES = [
  { name: "Sine & Parabola", fns: ["sin(x)", "x^2/8 - 2"] },
  { name: "Damped Harmonic", fns: ["exp(-0.2*x)*sin(3*x)"] },
  { name: "Polynomial Cubic", fns: ["x^3 - 3*x"] },
  { name: "Gaussian Bell", fns: ["exp(-x^2/2)"] },
  { name: "Animated Parameter a", fns: ["sin(a*x)"] },
  { name: "Rational Witch", fns: ["8 / (x^2 + 4)"] },
];

export function Graph2DTool() {
  const { pendingInput } = useMathLab();
  // A function sent from another page comes alone, without the sample curves
  const sent = pendingInput?.replace(/^\s*(y|f\s*\(\s*x\s*\))\s*=(?!=)/i, "").trim();
  const [fns, setFns] = useState<FnEntry[]>(sent ? [{ id: 1, expr: sent, visible: true }] : [
    { id: 1, expr: "sin(x)", visible: true },
    { id: 2, expr: "x^2/8 - 2", visible: true },
  ]);
  const [showDeriv, setShowDeriv] = useState(false);
  const [tangentAt, setTangentAt] = useState("");
  const [areaFrom, setAreaFrom] = useState("0");
  const [areaTo, setAreaTo] = useState("3.14159");
  const [areaFn, setAreaFn] = useState(sent ? "" : "sin(x)");
  const [analysis, setAnalysis] = useState<{ expr: string; data: ReturnType<typeof analyzeCurve> } | null>(null);
  const [areaValue, setAreaValue] = useState<number | null>(null);

  const spec = useMemo<PlotSpec>(() => {
    const curves: { label: string; expr: string; color: string; dashed?: boolean }[] = fns
      .filter((f) => f.visible && f.expr.trim())
      .map((f, i) => ({ label: `y${i + 1} = ${f.expr}`, expr: f.expr, color: PLOT_COLORS[i % PLOT_COLORS.length] }));

    // derivative overlay of the first visible function
    if (showDeriv && curves.length) {
      try {
        const d = differentiateSteps(curves[0].expr, "x", 1);
        if (d.resultText) curves.push({ label: `d/dx [${curves[0].expr}]`, expr: d.resultText, color: "#dc2626", dashed: true });
      } catch { /* ignore */ }
    }
    const tangent = tangentAt.trim() && Number.isFinite(Number(tangentAt)) && curves.length
      ? { expr: curves[0].expr, at: Number(tangentAt) }
      : undefined;
    const area = areaFn.trim() && Number.isFinite(Number(areaFrom)) && Number.isFinite(Number(areaTo))
      ? { expr: areaFn, from: Number(areaFrom), to: Number(areaTo) }
      : undefined;
    return { curves, tangent, area };
  }, [fns, showDeriv, tangentAt, areaFn, areaFrom, areaTo]);

  const computeArea = () => {
    try {
      const v = signedArea(areaFn, Number(areaFrom), Number(areaTo));
      setAreaValue(v);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const analyze = () => {
    const first = fns.find((f) => f.visible && f.expr.trim());
    if (!first) return;
    const data = analyzeCurve(first.expr);
    if (!data) {
      toast.error("Could not analyse this function");
      return;
    }
    setAnalysis({ expr: first.expr, data });
  };

  const loadPreset = (presetFns: string[]) => {
    setFns(presetFns.map((expr, i) => ({ id: Date.now() + i, expr, visible: true })));
    toast.success("Loaded preset curves");
  };

  return (
    <ToolShell
      toolId="graph-2d"
      inputPanel={
        <div className="space-y-5">
          {/* Preset Chips */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-500 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-zinc-400" /> Presets:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_2D_CURVES.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => loadPreset(p.fns)}
                  className="rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700 transition-colors"
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          {/* Functions List */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-zinc-900">Functions</p>
            {fns.map((f, i) => (
              <div key={f.id} className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full shrink-0" style={{ background: PLOT_COLORS[i % PLOT_COLORS.length] }} aria-hidden />
                <Input
                  value={f.expr}
                  onChange={(e) => setFns((fs) => fs.map((x) => (x.id === f.id ? { ...x, expr: e.target.value } : x)))}
                  placeholder="e.g. sin(x)"
                  className="font-mono h-9 text-xs border-zinc-200 bg-zinc-50/70 focus:bg-white rounded-xl shadow-none"
                  aria-label={`Function ${i + 1}`}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0 hover:bg-zinc-100"
                  title={f.visible ? "Hide curve" : "Show curve"}
                  onClick={() => setFns((fs) => fs.map((x) => (x.id === f.id ? { ...x, visible: !x.visible } : x)))}
                >
                  {f.visible ? <Eye className="h-4 w-4 text-zinc-700" /> : <EyeOff className="h-4 w-4 opacity-40" />}
                </Button>
                {fns.length > 1 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 shrink-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                    title="Remove function"
                    onClick={() => setFns((fs) => fs.filter((x) => x.id !== f.id))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
            {fns.length < 8 && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 rounded-lg border-dashed"
                onClick={() => setFns((fs) => [...fs, { id: Date.now(), expr: "", visible: true }])}
              >
                <Plus className="h-3.5 w-3.5" /> Add another curve
              </Button>
            )}
          </div>

          {/* Analysis & Derivative Tools */}
          <div className="border-t border-zinc-100 pt-4 space-y-4">
            <div className="flex items-center justify-between rounded-xl bg-zinc-50 border border-zinc-200/70 p-3">
              <div className="space-y-0.5">
                <Label htmlFor="show-deriv" className="cursor-pointer font-medium text-xs text-zinc-900">Derivative Overlay</Label>
                <p className="text-[11px] text-zinc-500">Plot d/dx [f(x)] tangent slope curve</p>
              </div>
              <Switch id="show-deriv" checked={showDeriv} onCheckedChange={setShowDeriv} />
            </div>

            <div className="flex items-end gap-2.5">
              <div className="flex-1">
                <Label htmlFor="tangent-x" className="text-xs font-medium text-zinc-700">Tangent line at x =</Label>
                <Input id="tangent-x" value={tangentAt} onChange={(e) => setTangentAt(e.target.value)} className="mt-1 font-mono h-9 text-xs border-zinc-200 bg-zinc-50/70 rounded-xl" inputMode="decimal" placeholder="1" />
              </div>
              <SolveButton onClick={analyze} label="Analyze Curve" className="h-9 gap-1.5" />
            </div>

            {/* Area Integral Calculator */}
            <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3.5 space-y-3">
              <p className="text-xs font-semibold text-zinc-700 flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-zinc-500" /> Definite Integral (Area Under Curve)
              </p>
              <EquationEditor value={areaFn} onChange={setAreaFn} placeholder="sin(x)" ocr={false} />
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Label htmlFor="area-from" className="text-xs text-zinc-600">From</Label>
                  <Input id="area-from" value={areaFrom} onChange={(e) => setAreaFrom(e.target.value)} className="mt-1 font-mono h-9 text-xs border-zinc-200 bg-white rounded-xl" inputMode="decimal" />
                </div>
                <div className="flex-1">
                  <Label htmlFor="area-to" className="text-xs text-zinc-600">To</Label>
                  <Input id="area-to" value={areaTo} onChange={(e) => setAreaTo(e.target.value)} className="mt-1 font-mono h-9 text-xs border-zinc-200 bg-white rounded-xl" inputMode="decimal" />
                </div>
                <Button onClick={computeArea} className="h-9 font-medium text-xs bg-zinc-900 text-primary-foreground hover:bg-zinc-800 rounded-xl">
                  Compute
                </Button>
              </div>
              {areaValue !== null && (
                <div className="rounded-lg bg-white border border-zinc-200 px-3 py-2 text-xs font-mono text-zinc-900">
                  ∫ from {areaFrom} to {areaTo} = <strong>{areaValue.toFixed(6)}</strong>
                </div>
              )}
            </div>
          </div>
        </div>
      }
      resultPanel={
        <div className="space-y-4">
          <Plot2D spec={spec} height={460} />
          {analysis && analysis.data && (
            <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-4 space-y-1.5 text-xs">
              <p className="font-semibold text-zinc-900 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#0071e3]" />
                Curve Analysis — f(x) = <span className="font-mono text-zinc-700">{analysis.expr}</span>
              </p>
              <p><span className="text-zinc-500">Roots:</span> <span className="font-mono text-zinc-800">{analysis.data.roots.length ? analysis.data.roots.map((r) => r.toFixed(4)).join(", ") : "none"}</span></p>
              <p><span className="text-zinc-500">y-intercept:</span> <span className="font-mono text-zinc-800">{analysis.data.yIntercept !== null ? analysis.data.yIntercept.toFixed(4) : "undefined"}</span></p>
              <p><span className="text-zinc-500">Extrema:</span> <span className="font-mono text-zinc-800">{analysis.data.extrema.length ? analysis.data.extrema.map((e) => `${e.kind}(${e.x.toFixed(3)}, ${e.y.toFixed(3)})`).join(", ") : "none"}</span></p>
              <p><span className="text-zinc-500">Inflection points:</span> <span className="font-mono text-zinc-800">{analysis.data.inflection.length ? analysis.data.inflection.map((x) => x.toFixed(3)).join(", ") : "none"}</span></p>
            </div>
          )}
          {tangentAt.trim() && Number.isFinite(Number(tangentAt)) && (spec.curves?.length ?? 0) > 0 && <TangentInfo expr={spec.curves![0].expr} at={Number(tangentAt)} />}
        </div>
      }
    />
  );
}

function TangentInfo({ expr, at }: { expr: string; at: number }) {
  const tl = tangentLine(expr, at);
  if (!tl) return null;
  return (
    <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm space-y-1">
      <p className="font-semibold">Tangent line at x = {at}</p>
      <p className="font-mono">Point: ({tl.point.x.toFixed(4)}, {tl.point.y.toFixed(4)})</p>
      <p className="font-mono">Equation: y = {tl.tex.replace(/\\,|y = /g, "")}</p>
    </div>
  );
}
