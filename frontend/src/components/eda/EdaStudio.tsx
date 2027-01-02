"use client";

import { Activity, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BarChart3, BookOpen, Braces, ClipboardPaste, Download, FileCode2, FileSpreadsheet, FileText, Loader2, Redo2, Table2, Undo2, Upload } from "lucide-react";
import Papa from "papaparse";
import { toast } from "sonner";
import { Frost, save } from "@/components/surface/parts";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EDA_LIMITS, exportDatasetToCsv, generateAutomatedInsights, parseCsvText, profileDataset, type ParsedDataset } from "@/lib/math/eda-engine";
import { runRecipe, type Action, type Done, type Step, type Table } from "@/lib/math/eda-recipe";
import { openingData, SAMPLES } from "@/lib/math/eda-samples";
import { useMathLab } from "@/lib/store";
import { cn } from "@/lib/utils";
import { ACTION, INPUT, many, PRIMARY, type Work } from "./bits";
import { Builder, firstChart, type View } from "./builder";
import type { PlotlyChartConfig } from "./charts";
import { Crossfilter } from "./crossfilter";
import { asJson, fileName, notebook, pythonScript, rowsFromJson } from "./export";
import { Models } from "./models";
import { Overview } from "./overview";
import { Patterns } from "./patterns";
import { Prepare } from "./prepare";
import { Relations } from "./relations";
import { DataTable } from "./table";
import { Tests } from "./tests";
import { Timeline } from "./timeline";

const TABS = [
  { id: "overview", label: "Overview" }, { id: "data", label: "Data" }, { id: "filter", label: "Crossfilter" }, { id: "charts", label: "Charts" }, { id: "relations", label: "Relationships" },
  { id: "tests", label: "Tests" }, { id: "patterns", label: "Patterns" }, { id: "models", label: "Models" }, { id: "time", label: "Time" }, { id: "prepare", label: "Prepare" },
] as const;
type Tab = (typeof TABS)[number]["id"];

interface Session {
  name: string;
  /** the sample it came from, or null for the user's own file */
  sample: string | null;
  original: Table;
  done: Done[];
  past: Step[][];
  future: Step[][];
}
/** The work survives a visit to another tool, until the page is closed */
let kept: { session: Session; tab: Tab; chart: PlotlyChartConfig | null; pins: PlotlyChartConfig[] } | null = null;
let count = 0;

const opened = (d: ParsedDataset, sample: string | null): Session => ({ name: d.name, sample, original: { headers: d.headers, rows: d.rows, types: {} }, done: [], past: [], future: [] });
const stepsOf = (s: Session) => s.done.map((d) => d.step);

/** The letters of a file. Excel often saves a CSV in an older encoding than UTF-8, or as UTF-16. */
async function lettersOf(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : null;
  if (wide) return new TextDecoder(wide).decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

async function readFile(file: File): Promise<ParsedDataset> {
  if (file.size > EDA_LIMITS.MAX_FILE_BYTES) throw new Error(`This file is ${(file.size / 1_048_576).toFixed(0)} MB. The most the browser can handle here is ${EDA_LIMITS.MAX_FILE_BYTES / 1_048_576} MB.`);
  if (/\.(xlsx?|ods|numbers)$/i.test(file.name)) throw new Error("Spreadsheet files can't be read directly. Save the sheet as CSV first.");
  return readText(await lettersOf(file), file.name);
}
function readText(text: string, name: string): ParsedDataset {
  const json = /\.(json|jsonl|ndjson)$/i.test(name) || /^\s*[[{]/.test(text);
  if (!json) return parseCsvText(text, name);
  const rows = rowsFromJson(text);
  const fields = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return parseCsvText(Papa.unparse({ fields, data: rows.map((r) => fields.map((f) => r[f] ?? "")) }), name.replace(/\.(json|jsonl|ndjson)$/i, ".csv"));
}

const [OverviewPage, TablePage, FilterPage, ChartsPage, RelationsPage, TestsPage, PatternsPage, ModelsPage, TimePage, PreparePage] = [memo(Overview), memo(DataTable), memo(Crossfilter), memo(Builder), memo(Relations), memo(Tests), memo(Patterns), memo(Models), memo(Timeline), memo(Prepare)];

/** A page that keeps its settings while another is open, and its last table, so that hidden pages do no work */
function Page({ on, work, children }: { on: boolean; work: Work; children: (w: Work) => React.ReactNode }) {
  const [held, setHeld] = useState(work);
  if (on && held !== work) setHeld(work);
  return <Activity mode={on ? "visible" : "hidden"}>{children(on ? work : held)}</Activity>;
}

export function EdaStudio() {
  const { goHome, pendingInput } = useMathLab();
  const [session, setSession] = useState<Session>(() => kept?.session ?? opened(openingData(), "shops"));
  const [tab, setTab] = useState<Tab>(kept?.tab ?? "overview");
  const [seen, setSeen] = useState<Tab[]>([kept?.tab ?? "overview"]);
  const [own, setChart] = useState<PlotlyChartConfig | null>(kept?.chart ?? null);
  const [pins, setPins] = useState<PlotlyChartConfig[]>(kept?.pins ?? []);
  const [column, setColumn] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [menu, setMenu] = useState(false);
  const view = useRef<View | null>(null);
  const making = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    kept = { session, tab, chart: own, pins };
  }, [session, tab, own, pins]);
  const now = useRef(session);
  useEffect(() => {
    now.current = session;
  }, [session]);

  const table = session.done.length ? session.done[session.done.length - 1].table : session.original;
  const profile = useMemo(() => profileDataset(session.name, table.headers, table.rows, table.types), [session.name, table]);
  const insights = useMemo(() => generateAutomatedInsights(profile), [profile]);
  // Until something else is chosen, the chart that says most about this table
  const chart = useMemo(() => own ?? firstChart(profile), [own, profile]);

  const open = useCallback((t: Tab) => {
    setTab(t);
    setSeen((s) => (s.includes(t) ? s : [...s, t]));
    bar.current?.querySelector<HTMLElement>(`[data-tab="${t}"]`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, []);
  const inspect = useCallback((c: string) => {
    setColumn(c);
    open("overview");
  }, [open]);

  /* ------------------------------ changing the table ------------------------------ */

  const commit = useCallback((s: Session, done: Done[]) => {
    const next = { ...s, done, past: [...s.past, stepsOf(s)].slice(-60), future: [] };
    now.current = next;
    setSession(next);
  }, []);
  const undo = useCallback(() => {
    const s = now.current;
    if (!s.past.length) return;
    const steps = s.past[s.past.length - 1];
    setSession({ ...s, done: runRecipe(s.original, steps, s.done), past: s.past.slice(0, -1), future: [stepsOf(s), ...s.future] });
  }, []);
  const redo = useCallback(() => {
    const s = now.current;
    if (!s.future.length) return;
    setSession({ ...s, done: runRecipe(s.original, s.future[0], s.done), past: [...s.past, stepsOf(s)], future: s.future.slice(1) });
  }, []);
  const apply = useCallback((...actions: Action[]): boolean => {
    const s = now.current;
    const old = stepsOf(s);
    const added = actions.map((action): Step => ({ id: ++count, action }));
    let done = runRecipe(s.original, [...old, ...added], s.done);
    const failed = done.slice(old.length).filter((d) => d.error);
    if (failed.length === added.length) {
      toast.error(failed[0].error);
      return false;
    }
    if (failed.length) done = runRecipe(s.original, done.filter((d, i) => i < old.length || !d.error).map((d) => d.step), s.done);
    commit(s, done);
    const fresh = done.slice(old.length);
    toast.success(fresh.length === 1 ? fresh[0].description : `${many(fresh.length, "step")} applied${failed.length ? `, ${failed.length} no longer needed` : ""}`, { action: { label: "Undo", onClick: undo } });
    return true;
  }, [commit, undo]);
  const remove = useCallback((id: number) => {
    const s = now.current;
    const steps = stepsOf(s).filter((x) => x.id !== id);
    const done = runRecipe(s.original, steps, s.done);
    commit(s, done);
    const broken = done.filter((d) => d.error).length;
    if (broken) toast.warning(`${many(broken, "later step")} needed that one and ${broken === 1 ? "is" : "are"} skipped`);
  }, [commit]);
  const restore = useCallback(() => {
    commit(now.current, []);
    toast.success("Back to the original table", { action: { label: "Undo", onClick: undo } });
  }, [commit, undo]);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      if (k !== "z" && k !== "y") return;
      e.preventDefault();
      if (k === "y" || e.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [undo, redo]);

  /* ------------------------------ opening a table ------------------------------ */

  const load = useCallback(async (get: () => Promise<ParsedDataset> | ParsedDataset, sample: string | null, what: string) => {
    setBusy(what);
    try {
      const d = await get();
      if (!d.rows.length) throw new Error("This table has no rows.");
      setSession(opened(d, sample));
      setChart(null);
      setPins([]);
      setColumn("");
      setPasting(false);
      setText("");
      view.current = null;
      if (!sample) toast.success(`Read ${many(d.rows.length, "row")} and ${many(d.headers.length, "column")} from ${what}`);
      d.warnings.slice(0, 2).forEach((w) => toast.warning(w));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }, []);
  const take = (f?: File | null) => f && void load(() => readFile(f), null, f.name);
  const sampleNamed = pendingInput ? SAMPLES.find((s) => s.name.toLowerCase().startsWith(pendingInput.trim().toLowerCase())) : undefined;
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!sampleNamed || asked.current === sampleNamed.id) return;
    asked.current = sampleNamed.id;
    void load(sampleNamed.load, sampleNamed.id, sampleNamed.name);
  }, [sampleNamed, load]);

  /* ------------------------------ taking it away ------------------------------ */

  const work = useMemo<Work>(() => ({ name: session.name, rows: table.rows, headers: table.headers, table, profile, apply, inspect }), [session.name, table, profile, apply, inspect]);
  const file = fileName(session.name);
  const sample = SAMPLES.find((s) => s.id === session.sample);
  const report = async () => {
    if (making.current) return;
    making.current = true;
    const id = toast.loading("Reading the table");
    setBusy("the report");
    try {
      const { makeReport } = await import("@/lib/report/report");
      const { pdf, missing } = await makeReport(
        { profile, insights, rows: table.rows, chart: own, pins, view: view.current, done: session.done, original: session.original, source: sample ? `Sample data: ${sample.note}` : "" },
        (stage) => toast.loading(stage, { id }),
      );
      save(pdf, `${file}_report.pdf`, "application/pdf");
      toast.success("Report saved", {
        id, duration: 12_000,
        description: missing.length ? `The report has no letters for ${missing.slice(0, 5).join(" ")}, so they show as boxes.` : undefined,
        action: { label: "Open", onClick: () => window.open(URL.createObjectURL(pdf), "_blank") },
      });
    } catch (e) {
      const known = (e as Error).name === "ReportError";
      if (!known) console.error("Report", e);
      toast.error(known ? (e as Error).message : `The report could not be made. ${pins.length ? "Try again with fewer charts on the board." : "Please try again."}`, { id, duration: 8000 });
    } finally {
      making.current = false;
      setBusy(null);
    }
  };
  const EXPORTS = [
    { icon: FileText, name: "PDF report", note: "What the data says, designed to be read" },
    { icon: FileSpreadsheet, name: "Prepared data", note: `CSV, ${many(table.rows.length, "row")}` },
    { icon: Table2, name: "Original data", note: "CSV, before any step" },
    { icon: BookOpen, name: "Jupyter notebook", note: "Every step and chart as pandas and Plotly" },
    { icon: FileCode2, name: "Python script", note: "The recipe on its own" },
    { icon: Braces, name: "JSON", note: "The prepared rows as records" },
  ];
  const send = (name: string) => {
    switch (name) {
      case "PDF report": return void report();
      case "Prepared data": return save(`\uFEFF${exportDatasetToCsv(table.headers, table.rows)}`, `${file}_prepared.csv`, "text/csv;charset=utf-8");
      case "Original data": return save(`\uFEFF${exportDatasetToCsv(session.original.headers, session.original.rows)}`, `${file}_original.csv`, "text/csv;charset=utf-8");
      case "Jupyter notebook": return save(notebook(session.name, session.original, session.done, [chart, ...pins], work), `${file}.ipynb`, "application/x-ipynb+json");
      case "Python script": return save(pythonScript(session.name, session.original, session.done), `${file}.py`, "text/x-python");
      case "JSON": return save(asJson(table.rows, table.headers), `${file}.json`, "application/json");
    }
  };
  const pill = "glass-pill inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-zinc-700 disabled:pointer-events-none disabled:opacity-40";

  return (
    <div className="-mx-4 -mt-2 sm:-mx-8 sm:-mt-4">
      <div
        className="home-grid relative space-y-3 sm:space-y-4"
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
        onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}
      >
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <span className="apple-clay-blue flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-white"><BarChart3 className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h1 className="brand-wordmark text-xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-2xl">EDA <span className="font-editorial text-brand">Studio</span></h1>
            <p className="mt-0.5 truncate text-xs text-zinc-500">Profile, test, model and prepare a table. Your files stay in this browser.</p>
          </div>
          <div className="flex items-center gap-2 max-sm:w-full">
            <Popover open={menu} onOpenChange={setMenu}>
              <PopoverTrigger className="apple-clay-primary inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-primary-foreground"><Download className="h-3.5 w-3.5" /> Export</PopoverTrigger>
              <PopoverContent align="end" sideOffset={8} className="w-72 rounded-2xl p-1.5">
                {EXPORTS.map((e) => (
                  <button key={e.name} type="button" onClick={() => { setMenu(false); send(e.name); }} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-black/[0.04] dark:hover:bg-foreground/[0.07]">
                    <span className="apple-clay-surface flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-700"><e.icon className="h-4 w-4" /></span>
                    <span><span className="block text-[13px] font-semibold text-zinc-900">{e.name}</span><span className="block text-[11px] text-zinc-500">{e.note}</span></span>
                  </button>
                ))}
              </PopoverContent>
            </Popover>
            <button type="button" onClick={goHome} className={cn(pill, "max-sm:ml-auto")}><ArrowLeft className="h-3.5 w-3.5" /> Home</button>
          </div>
        </header>

        <section aria-label="Table" className="relative">
          <Frost className="apple-glass-card rounded-[22px]" />
          <div className="relative flex flex-wrap items-center gap-x-5 gap-y-3 p-3 pl-4">
            <div className="min-w-0 flex-1 basis-56">
              <p className="flex items-center gap-2 text-[14px] font-bold text-zinc-900"><span className="truncate">{session.name}</span>{busy && <Loader2 aria-label={`Working on ${busy}`} className="h-3.5 w-3.5 shrink-0 animate-spin text-zinc-500" />}</p>
              <p className="truncate text-[11.5px] tabular-nums text-zinc-500">{many(table.rows.length, "row")}, {many(table.headers.length, "column")}{session.done.length > 0 && `, ${many(session.done.length, "step")} applied`}{sample && ` · ${sample.note}`}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={undo} disabled={!session.past.length} aria-label="Undo" title="Undo (Ctrl+Z)" className={cn(pill, "!px-2.5")}><Undo2 className="h-3.5 w-3.5" /></button>
              <button type="button" onClick={redo} disabled={!session.future.length} aria-label="Redo" title="Redo (Ctrl+Y)" className={cn(pill, "!px-2.5")}><Redo2 className="h-3.5 w-3.5" /></button>
              <Samples now={session.sample} onPick={(s) => void load(s.load, s.id, s.name)} className={pill} />
              <button type="button" onClick={() => setPasting((v) => !v)} aria-expanded={pasting} className={pill}><ClipboardPaste className="h-3.5 w-3.5" />Paste</button>
              <button type="button" onClick={() => picker.current?.click()} className={PRIMARY}><Upload className="h-3.5 w-3.5" />Open a file</button>
              <input ref={picker} type="file" accept=".csv,.tsv,.txt,.json,.jsonl,.ndjson" className="sr-only" tabIndex={-1} aria-label="Open a CSV, TSV or JSON file" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
          </div>
          {pasting && (
            <div className="relative space-y-2 px-4 pb-4">
              <textarea autoFocus aria-label="Table to paste" value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder={"Paste cells from a spreadsheet, CSV or JSON. The first row should hold the column names."} className={cn(INPUT, "h-auto resize-y py-2 font-mono leading-relaxed")} />
              <div className="flex gap-2"><button type="button" className={PRIMARY} disabled={!text.trim()} onClick={() => void load(() => readText(text, "Pasted table.csv"), null, "the pasted text")}>Use this table</button><button type="button" className={cn(ACTION, "h-9")} onClick={() => setPasting(false)}>Cancel</button></div>
            </div>
          )}
        </section>

        <div ref={bar} role="tablist" aria-label="Pages of the studio" className="glass-pill flex gap-0.5 overflow-x-auto rounded-full p-1 [scrollbar-width:none]" onKeyDown={(e) => {
          const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          const next = TABS[(TABS.findIndex((t) => t.id === tab) + d + TABS.length) % TABS.length].id;
          open(next);
          bar.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
        }}>
          {TABS.map((t) => <button key={t.id} type="button" role="tab" data-tab={t.id} aria-selected={t.id === tab} tabIndex={t.id === tab ? 0 : -1} onClick={() => open(t.id)} className={cn("shrink-0 flex-1 cursor-pointer whitespace-nowrap rounded-full px-3.5 py-2 text-[12.5px] transition-colors", t.id === tab ? "apple-clay-surface font-semibold text-zinc-900" : "font-medium text-zinc-600 hover:text-zinc-900")}>{t.label}</button>)}
        </div>

        {/* A new table starts every page afresh */}
        <main key={`${session.name}-${session.sample}-${session.original.rows.length}`} role="tabpanel" aria-label={TABS.find((t) => t.id === tab)!.label} className={cn("transition-opacity", busy && busy !== "the report" && "pointer-events-none opacity-50")}>
          {TABS.filter((t) => seen.includes(t.id)).map((t) => (
            <Page key={t.id} on={t.id === tab} work={work}>
              {(w) => t.id === "overview" ? <OverviewPage work={w} insights={insights} column={column} onColumn={setColumn} />
                : t.id === "data" ? <TablePage work={w} />
                : t.id === "filter" ? <FilterPage work={w} />
                : t.id === "charts" ? <ChartsPage work={w} chart={chart} onChart={setChart} pins={pins} onPins={setPins} onView={(v) => { view.current = v; }} />
                : t.id === "relations" ? <RelationsPage work={w} />
                : t.id === "tests" ? <TestsPage work={w} />
                : t.id === "patterns" ? <PatternsPage work={w} />
                : t.id === "models" ? <ModelsPage work={w} />
                : t.id === "time" ? <TimePage work={w} />
                : <PreparePage work={w} original={session.original} done={session.done} onRemove={remove} onRestore={restore} />}
            </Page>
          ))}
        </main>

        {over && <div aria-hidden className="pointer-events-none fixed inset-3 z-[70] flex items-center justify-center rounded-[28px] border-2 border-dashed border-brand bg-background/85 backdrop-blur-sm"><p className="brand-wordmark text-lg font-bold text-zinc-900">Drop a CSV, TSV or JSON file</p></div>}
      </div>
    </div>
  );
}

function Samples({ now, onPick, className }: { now: string | null; onPick: (s: (typeof SAMPLES)[number]) => void; className: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={className}><Table2 className="h-3.5 w-3.5" />Samples</PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="max-h-[70svh] w-[340px] overflow-y-auto rounded-2xl p-1.5">
        {SAMPLES.map((s) => (
          <button key={s.id} type="button" aria-pressed={s.id === now} onClick={() => { setOpen(false); onPick(s); }} className={cn("block w-full cursor-pointer rounded-xl px-3 py-2 text-left", s.id === now ? "bg-brand/10" : "hover:bg-black/[0.04] dark:hover:bg-foreground/[0.07]")}>
            <span className="flex items-baseline justify-between gap-3"><span className="text-[13px] font-semibold text-zinc-900">{s.name}</span><span className="text-[10.5px] text-zinc-500">{s.note}</span></span>
            <span className="block text-[11.5px] leading-snug text-zinc-500">{s.about}</span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
