"use client";

import { useMemo, useState } from "react";
import { Copy, RotateCcw, Trash2 } from "lucide-react";
import { copyText } from "@/components/surface/parts";
import { EDAPipelineSimulator } from "@/components/tools/EDAPipelineSimulator";
import { numbersOf } from "@/lib/math/eda-frame";
import { applyAction, DATE_PARTS, type Action, type DatePart, type Done, type Table } from "@/lib/math/eda-recipe";
import { finite, histogram } from "@/lib/math/eda-stats";
import { cn } from "@/lib/utils";
import { ACTION, Chips, EMPTY, INPUT, many, nice, Pick, PRIMARY, Slide, TD, TH, TR, useCalm, type Choices, type Work } from "./bits";
import { pythonScript } from "./export";
import { Key } from "./overview";
import { Card, fade, Plot, useLook } from "./plot";

type Values = Record<string, string | number | string[]>;
type Need = "any" | "number" | "label" | "date" | "gaps";
type Field =
  | { as: "column"; key: string; label: string; need: Need; all?: boolean }
  | { as: "choice"; key: string; label: string; options: Choices; if?: (v: Values) => boolean }
  | { as: "slide"; key: string; label: string; min: number; max: number; step?: number; start: number; format?: (v: number) => string; if?: (v: Values) => boolean }
  | { as: "text"; key: string; label: string; hint?: string; if?: (v: Values) => boolean }
  | { as: "columns"; key: string; label: string; need: Need; start?: number }
  | { as: "parts"; key: string; label: string };
interface Tool { id: string; label: string; group: string; about: string; fields: Field[]; make: (v: Values) => Action }
const s = (v: Values, k: string) => String(v[k] ?? "");
const n = (v: Values, k: string) => Number(v[k]);
const column = (need: Need, label = "Column", key = "column", all = false): Field => ({ as: "column", key, label, need, all });
const percent = (v: number) => `${v}%`;

const TOOLS: Tool[] = [
  { id: "fill", label: "Fill gaps", group: "Gaps", about: "Put one value in every empty cell, or drop the rows that have them", fields: [column("gaps", "Column", "column", true), { as: "choice", key: "strategy", label: "With", options: [{ id: "median", label: "Median" }, { id: "mean", label: "Mean" }, { id: "mode", label: "Most common value" }, { id: "custom", label: "A value of my own" }, { id: "drop_rows", label: "Drop these rows" }] }, { as: "text", key: "custom", label: "Value", if: (v) => v.strategy === "custom" }], make: (v) => ({ type: "handle_missing", column: s(v, "column"), strategy: s(v, "strategy") as "mean", customValue: s(v, "custom") }) },
  { id: "impute", label: "Estimate gaps", group: "Gaps", about: "Work out what an empty cell most likely was from the rest of the table", fields: [column("gaps"), { as: "choice", key: "method", label: "From", options: [{ id: "knn", label: "The 5 most similar rows" }, { id: "group", label: "The median of its group" }, { id: "linear", label: "A line between neighbours" }, { id: "forward", label: "The row above" }, { id: "label", label: "Label it “Missing”" }] }, { as: "column", key: "by", label: "Group", need: "label" }], make: (v) => ({ type: "impute", column: s(v, "column"), method: s(v, "method") as "knn", ...(v.method === "group" && { by: s(v, "by") }) }) },
  { id: "filter", label: "Keep some rows", group: "Rows", about: "Keep the rows that pass one test. Crossfilter does the same by dragging", fields: [column("any"), { as: "choice", key: "operator", label: "Test", options: [{ id: "gte", label: "at least" }, { id: "gt", label: "more than" }, { id: "lte", label: "at most" }, { id: "lt", label: "less than" }, { id: "eq", label: "is" }, { id: "neq", label: "is not" }, { id: "contains", label: "contains" }, { id: "not_null", label: "is not empty" }, { id: "is_null", label: "is empty" }] }, { as: "text", key: "value", label: "Value", if: (v) => !String(v.operator).includes("null") }], make: (v) => ({ type: "filter_rows", column: s(v, "column"), operator: s(v, "operator") as "eq", value: s(v, "value") }) },
  { id: "repeats", label: "Remove repeats", group: "Rows", about: "Drop rows that are exact copies of an earlier one", fields: [], make: () => ({ type: "remove_duplicates" }) },
  { id: "sort", label: "Sort", group: "Rows", about: "Put the rows in order of one column", fields: [column("any"), { as: "choice", key: "direction", label: "Order", options: [{ id: "asc", label: "Lowest first" }, { id: "desc", label: "Highest first" }] }], make: (v) => ({ type: "sort_data", column: s(v, "column"), direction: s(v, "direction") as "asc" }) },
  { id: "sample", label: "Random sample", group: "Rows", about: "Work with fewer rows, chosen at random", fields: [{ as: "slide", key: "count", label: "Rows", min: 1, max: 99, start: 50, format: percent }], make: (v) => ({ type: "sample", count: n(v, "count") }) },
  { id: "outliers", label: "Treat outliers", group: "Values", about: "Cap values that lie far outside, or drop their rows", fields: [column("number"), { as: "choice", key: "method", label: "Far means beyond", options: [{ id: "iqr", label: "a multiple of the IQR" }, { id: "zscore", label: "standard deviations" }] }, { as: "slide", key: "threshold", label: "How far", min: 1, max: 5, step: 0.25, start: 1.5 }, { as: "choice", key: "treatment", label: "Then", options: [{ id: "winsorize", label: "Cap at the limit" }, { id: "remove_rows", label: "Drop the rows" }] }], make: (v) => ({ type: "outliers", column: s(v, "column"), method: s(v, "method") as "iqr", threshold: n(v, "threshold"), treatment: s(v, "treatment") as "winsorize" }) },
  { id: "scale", label: "Scale or transform", group: "Values", about: "Put a number on a common scale, or even out a long tail", fields: [column("number"), { as: "choice", key: "method", label: "How", options: [{ id: "standardize", label: "Standardise (mean 0, SD 1)" }, { id: "normalize_minmax", label: "Between 0 and 1" }, { id: "robust", label: "By median and IQR" }, { id: "log_transform", label: "Logarithm, ln(1 + x)" }, { id: "sqrt", label: "Square root" }, { id: "yeo", label: "Yeo–Johnson power" }, { id: "rank", label: "Normal scores by rank" }] }], make: (v) => (["robust", "sqrt", "yeo", "rank"].includes(s(v, "method")) ? { type: "scale", column: s(v, "column"), method: s(v, "method") as "yeo" } : { type: s(v, "method") as "standardize", column: s(v, "column") }) },
  { id: "replace", label: "Find and replace", group: "Values", about: "Change one value or piece of text wherever it occurs", fields: [column("any"), { as: "text", key: "find", label: "Find" }, { as: "text", key: "to", label: "Replace with", hint: "Leave empty to clear the cell" }, { as: "choice", key: "whole", label: "Match", options: [{ id: "yes", label: "The whole cell" }, { id: "no", label: "Any part of it" }] }], make: (v) => ({ type: "replace", column: s(v, "column"), find: s(v, "find"), to: s(v, "to"), whole: v.whole === "yes" }) },
  { id: "text", label: "Tidy text", group: "Values", about: "Merge different spellings of one value", fields: [column("label"), { as: "choice", key: "method", label: "How", options: [{ id: "match", label: "Use the most common spelling" }, { id: "trim", label: "Remove extra spaces" }, { id: "lower", label: "lower case" }, { id: "upper", label: "UPPER CASE" }, { id: "title", label: "Capitals First" }] }], make: (v) => ({ type: "text", column: s(v, "column"), method: s(v, "method") as "match" }) },
  { id: "rare", label: "Group rare values", group: "Values", about: "Put values with few rows together as Other", fields: [column("label"), { as: "slide", key: "share", label: "Rare is below", min: 0.5, max: 20, step: 0.5, start: 5, format: percent }], make: (v) => ({ type: "group_rare", column: s(v, "column"), share: n(v, "share") / 100 }) },
  { id: "formula", label: "Formula", group: "New columns", about: "Work out a column from others. Use + − * / ^, log(), sqrt(), round() and comparisons such as [Price] > 10 ? \"high\" : \"low\"", fields: [{ as: "text", key: "name", label: "Name of the column" }, { as: "text", key: "expression", label: "Formula", hint: "[Revenue] / [Orders]" }], make: (v) => ({ type: "formula", name: s(v, "name"), expression: s(v, "expression") }) },
  { id: "dates", label: "Parts of a date", group: "New columns", about: "Year, month, weekday and more as columns of their own", fields: [column("date"), { as: "parts", key: "parts", label: "Parts" }], make: (v) => ({ type: "date_parts", column: s(v, "column"), parts: v.parts as DatePart[] }) },
  { id: "bin", label: "Cut into groups", group: "New columns", about: "Turn a number into ranges", fields: [column("number"), { as: "slide", key: "count", label: "Groups", min: 2, max: 12, start: 4 }, { as: "choice", key: "method", label: "Groups of equal", options: [{ id: "quantile", label: "Number of rows" }, { id: "width", label: "Width" }] }], make: (v) => ({ type: "bin", column: s(v, "column"), count: n(v, "count"), method: s(v, "method") as "width" }) },
  { id: "onehot", label: "One-hot columns", group: "New columns", about: "One 0/1 column for each value, as most models need", fields: [column("label")], make: (v) => ({ type: "one_hot", column: s(v, "column") }) },
  { id: "encode", label: "Category to number", group: "Columns", about: "Replace each value with a number", fields: [column("label"), { as: "choice", key: "method", label: "By", options: [{ id: "order", label: "Its place in the alphabet" }, { id: "frequency", label: "Its share of the rows" }] }], make: (v) => ({ type: "encode", column: s(v, "column"), method: s(v, "method") as "order" }) },
  { id: "convert", label: "Change type", group: "Columns", about: "Read a column as a number, category, date or yes/no", fields: [column("any"), { as: "choice", key: "to", label: "Read as", options: [{ id: "numerical", label: "Number" }, { id: "categorical", label: "Category" }, { id: "datetime", label: "Date" }, { id: "boolean", label: "Yes or no" }] }], make: (v) => ({ type: "convert", column: s(v, "column"), to: s(v, "to") as "numerical" }) },
  { id: "rename", label: "Rename", group: "Columns", about: "Give a column another name", fields: [column("any"), { as: "text", key: "to", label: "New name" }], make: (v) => ({ type: "rename_column", oldName: s(v, "column"), newName: s(v, "to") }) },
  { id: "drop", label: "Drop columns", group: "Columns", about: "Leave columns out of everything that follows", fields: [{ as: "columns", key: "columns", label: "Drop", need: "any", start: 1 }], make: (v) => ({ type: "remove_columns", columns: v.columns as string[] }) },
  { id: "group", label: "Summarise by group", group: "Shape", about: "One row for each group, as in a pivot table", fields: [{ as: "columns", key: "by", label: "One row for each", need: "label", start: 1 }, { as: "columns", key: "of", label: "Summarise", need: "number", start: 2 }, { as: "choice", key: "how", label: "As", options: [{ id: "mean", label: "Mean" }, { id: "median", label: "Median" }, { id: "sum", label: "Sum" }, { id: "min", label: "Minimum" }, { id: "max", label: "Maximum" }, { id: "std", label: "Standard deviation" }] }], make: (v) => ({ type: "aggregate", by: v.by as string[], measures: [...(v.of as string[]).map((c) => ({ column: c, how: s(v, "how") as "mean" })), { column: "", how: "count" as const }] }) },
];
const GROUPS = [...new Set(TOOLS.map((t) => t.group))];

const columnsThat = (work: Work, need: Need) => work.profile.columns.filter((c) => need === "any" || (need === "gaps" ? c.missingCount > 0 : need === "number" ? c.type === "numerical" : need === "date" ? c.type === "datetime" : c.type === "categorical" || c.type === "boolean")).map((c) => c.name);

interface Props { work: Work; original: Table; done: Done[]; onRemove: (id: number) => void; onRestore: () => void }

export function Prepare({ work, original, done, onRemove, onRestore }: Props) {
  const { profile, rows, apply, name } = work;
  const look = useLook();
  const [id, setId] = useState(profile.totalMissingCells ? "fill" : "scale");
  const tool = TOOLS.find((t) => t.id === id)!;
  const [typed, setTyped] = useState<Record<string, Values>>({});
  /** What was chosen, with defaults for the rest and for columns that are gone */
  const values = useMemo(() => {
    const own = typed[id] ?? {};
    const out: Values = {};
    for (const f of tool.fields) {
      const now = own[f.key];
      if (f.as === "column") {
        const can = [...(f.all ? ["__ALL__"] : []), ...columnsThat(work, f.need)];
        out[f.key] = can.includes(String(now)) ? now : can[f.all && can.length > 1 ? 1 : 0] ?? "";
      } else if (f.as === "columns") {
        const can = columnsThat(work, f.need);
        const kept = Array.isArray(now) ? now.filter((c) => can.includes(c)) : [];
        out[f.key] = kept.length ? kept : can.slice(0, f.start ?? 1);
      } else if (f.as === "choice") out[f.key] = now ?? (typeof f.options[0] === "string" ? f.options[0] : f.options[0].id);
      else if (f.as === "slide") out[f.key] = now ?? f.start;
      else if (f.as === "parts") out[f.key] = now ?? ["month", "weekday"];
      else out[f.key] = now ?? "";
    }
    return out;
  }, [typed, id, tool, work]);
  const put = (key: string, v: string | number | string[]) => setTyped((t) => ({ ...t, [id]: { ...t[id], [key]: v } }));
  const lacking = tool.fields.some((f) => (f.as === "column" && f.key !== "by" && !values[f.key]) || (f.as === "columns" && !(values[f.key] as string[]).length));
  const typing = tool.fields.some((f) => f.as === "text" && (!f.if || f.if(values)) && f.key !== "to" && !String(values[f.key]).trim()) || (id === "rename" && !String(values.to).trim());
  const action = useMemo<Action | null>(() => {
    if (lacking || typing) return null;
    const a = tool.make(values);
    return a.type === "sample" ? { ...a, count: Math.max(Math.round((rows.length * a.count) / 100), 1) } : a;
  }, [lacking, typing, tool, values, rows.length]);
  const calm = useCalm(action, 200);
  const preview = useMemo(() => {
    if (!calm) return null;
    try {
      return { table: applyAction(work.table, calm), error: null };
    } catch (e) {
      return { table: null, error: (e as Error).message };
    }
  }, [calm, work.table]);

  /* The column before and after, where both are numbers */
  const subject = calm && "column" in calm && calm.column !== "__ALL__" ? calm.column : null;
  const after = preview?.table ?? null;
  const shape = useMemo(() => {
    if (!after || !subject || !after.headers.includes(subject)) return null;
    const [a, b] = [finite(numbersOf(rows, subject)), finite(after.rows.map((r) => (typeof r[subject] === "number" ? (r[subject] as number) : NaN)))];
    if (a.length < 3 || b.length < 3 || profile.columns.find((c) => c.name === subject)?.type !== "numerical") return null;
    const bars = (v: number[], color: string, axis: string, range?: [number, number]) => {
      const h = histogram(v, 36, range);
      return { type: "bar", x: h.counts.map((_, i) => h.from + (i + 0.5) * h.step), y: h.counts, width: h.step, xaxis: `x${axis}`, yaxis: `y${axis}`, marker: { color }, hovertemplate: "%{x:.4g}: %{y} rows<extra></extra>" };
    };
    return { data: [bars(a, fade(look.soft, 0.5), ""), bars(b, fade(look.series[0], 0.85), "2")], layout: { bargap: 0.03, margin: { l: 44, r: 8, t: 6, b: 30 }, xaxis: { domain: [0, 0.47], anchor: "y" }, xaxis2: { domain: [0.55, 1], anchor: "y2" }, yaxis: {}, yaxis2: { anchor: "x2" } } };
  }, [after, subject, rows, profile, look]);
  /* A few rows that are different afterwards */
  const changed = useMemo(() => {
    if (!after) return null;
    const fresh = after.headers.filter((h) => !work.headers.includes(h));
    const show = [...new Set([...(subject && after.headers.includes(subject) ? [subject] : []), ...fresh])].slice(0, 6);
    const same = after.rows.length === rows.length;
    const columns = show.length ? [...show, ...after.headers.filter((h) => !show.includes(h)).slice(0, Math.max(4 - show.length, 0))] : after.headers.slice(0, 6);
    const at = same && show.length ? after.rows.flatMap((r, i) => (show.some((h) => (rows[i][h] ?? null) !== (r[h] ?? null)) ? [i] : [])).slice(0, 7) : after.rows.slice(0, 7).map((_, i) => i);
    return { columns, rows: at.map((i) => ({ i, was: same ? rows[i] : null, now: after.rows[i] })) };
  }, [after, subject, rows, work.headers]);
  const gaps = useMemo(() => (after ? after.rows.reduce((t, r) => t + after.headers.reduce((u, h) => u + (r[h] === null || r[h] === undefined ? 1 : 0), 0), 0) : 0), [after]);
  const script = useMemo(() => pythonScript(name, original, done), [name, original, done]);
  const cell = (v: unknown) => (v === null || v === undefined ? "empty" : typeof v === "number" ? nice(v, 5) : String(v));
  const walk = profile.numericalColumns;
  const [walked, setWalked] = useState("");
  const along = walk.includes(walked) ? walked : walk.find((c) => profile.columns.find((p) => p.name === c)!.missingCount) ?? walk[0];
  const raw = useMemo(() => (along ? rows.map((r) => (typeof r[along] === "number" ? (r[along] as number) : null)) : []), [rows, along]);

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[200px_minmax(0,1fr)_340px]">
        <Card title="Steps" note={`${TOOLS.length} to choose from`} plain className="lg:max-xl:col-span-2">
          <div className="xl:hidden"><Pick label="Step" hidden value={id} options={TOOLS.map((t) => ({ id: t.id, label: `${t.group}: ${t.label}` }))} onChange={setId} /></div>
          <div className="-mx-2 hidden xl:block">
            {GROUPS.map((g) => (
              <div key={g} className="mb-2.5">
                <h3 className="mb-0.5 px-2 text-[10.5px] font-medium text-zinc-500">{g}</h3>
                {TOOLS.filter((t) => t.group === g).map((t) => <button key={t.id} type="button" aria-pressed={t.id === id} onClick={() => setId(t.id)} className={cn("block w-full cursor-pointer rounded-lg px-2 py-1.5 text-left text-[12.5px] transition-colors", t.id === id ? "bg-brand/10 font-semibold text-brand" : "text-zinc-700 hover:bg-black/[0.03] dark:hover:bg-foreground/[0.05]")}>{t.label}</button>)}
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-3 sm:space-y-4">
          <Card title={tool.label} note={tool.about} plain extra={<button type="button" className={PRIMARY} disabled={!after || calm !== action} onClick={() => action && apply(action)}>Apply</button>}>
            {lacking ? <p className={cn(EMPTY, "!min-h-16")}>{tool.fields.some((f) => f.as === "column" && f.need === "gaps") ? "No cell is empty." : "This table has no column of the right type."}</p> : tool.fields.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
                {tool.fields.map((f) => {
                  if ("if" in f && f.if && !f.if(values)) return null;
                  if (f.as === "column") return (f.key !== "by" || values.method === "group") && <Pick key={f.key} label={f.label} value={String(values[f.key])} options={[...(f.all ? [{ id: "__ALL__", label: "All columns" }] : []), ...columnsThat(work, f.need)]} onChange={(v) => put(f.key, v)} />;
                  if (f.as === "choice") return <Pick key={f.key} label={f.label} value={String(values[f.key])} options={f.options} onChange={(v) => put(f.key, v)} />;
                  if (f.as === "slide") return <Slide key={f.key} label={f.label} value={Number(values[f.key])} min={f.min} max={f.max} step={f.step} format={f.format} onChange={(v) => put(f.key, v)} />;
                  if (f.as === "text") return <label key={f.key} className={cn("block", f.key === "expression" && "sm:col-span-2 2xl:col-span-3")}><span className="mb-1 block text-[11px] font-medium text-zinc-500">{f.label}</span><input value={String(values[f.key])} placeholder={f.hint} onChange={(e) => put(f.key, e.target.value)} className={cn(INPUT, f.key === "expression" && "font-mono")} /></label>;
                  if (f.as === "parts") return <div key={f.key} className="sm:col-span-2 2xl:col-span-3"><Chips label={f.label} all={DATE_PARTS.map((p) => p.label)} on={(values[f.key] as DatePart[]).map((p) => DATE_PARTS.find((d) => d.id === p)!.label)} onChange={(v) => put(f.key, DATE_PARTS.filter((d) => v.includes(d.label)).map((d) => d.id))} /></div>;
                  return <div key={f.key} className="sm:col-span-2 2xl:col-span-4"><Chips label={f.label} all={columnsThat(work, f.need)} on={values[f.key] as string[]} extra={<span />} onChange={(v) => put(f.key, v)} /></div>;
                })}
              </div>
            )}
            {id === "formula" && <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Insert a column">{work.headers.slice(0, 24).map((h) => <button key={h} type="button" onClick={() => put("expression", `${values.expression}[${h}]`)} className="cursor-pointer rounded-full border border-black/[0.07] px-2.5 py-1 text-[11.5px] font-medium text-zinc-600 hover:text-zinc-900 dark:border-foreground/10">{h}</button>)}</div>}
          </Card>
          <Card title="Preview" note={after ? after.description : undefined} plain>
            {after && changed ? (
              <div className="space-y-4">
                <p className="flex flex-wrap gap-x-6 gap-y-1 text-[12px] tabular-nums text-zinc-500">
                  {([["Rows", rows.length, after.rows.length], ["Columns", work.headers.length, after.headers.length], ["Empty cells", profile.totalMissingCells, gaps]] as const).map(([t, a, b]) => <span key={t}>{t} <b className="font-semibold text-zinc-900">{a.toLocaleString("en")}{a !== b && ` → ${b.toLocaleString("en")}`}</b></span>)}
                </p>
                {shape && <div><div className="mb-1 flex gap-4 text-[11px] text-zinc-600"><Key color={look.soft}>Before</Key><Key color={look.series[0]}>After</Key></div><div className="h-[190px]"><Plot {...shape} label={`${subject} before and after`} /></div></div>}
                {changed.rows.length > 0 && (
                  <div className="overflow-x-auto [scrollbar-width:thin]">
                    <table className="w-full">
                      <thead><tr><th className={TH}>Row</th>{changed.columns.map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
                      <tbody>{changed.rows.map((r) => <tr key={r.i} className={TR}><td className={cn(TD, "text-zinc-400")}>{r.i + 1}</td>{changed.columns.map((h) => {
                        const moved = r.was && (r.was[h] ?? null) !== (r.now[h] ?? null);
                        return <td key={h} className={TD}>{moved && work.headers.includes(h) && <span className="mr-1.5 text-zinc-400 line-through">{cell(r.was![h])}</span>}<span className={cn(moved && "font-semibold text-brand")}>{cell(r.now[h])}</span></td>;
                      })}</tr>)}</tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : <p className={cn(EMPTY, "!min-h-24")}>{preview?.error && calm === action ? preview.error : typing ? "Fill in the fields above to see what happens." : "Nothing to show yet."}</p>}
          </Card>
        </div>

        <Card title="Recipe" note={done.length ? `${many(done.length, "step")} from the original table. Take any one out and the rest run again` : "The steps you apply are listed here"} plain height="max-h-[640px] overflow-y-auto -mr-2 pr-2 [scrollbar-width:thin]" extra={done.length ? <button type="button" className={ACTION} onClick={onRestore}><RotateCcw className="h-3.5 w-3.5" />Restore original</button> : undefined}>
          <ol>
            <li className="flex gap-3 pb-3"><Dot first /><div className="text-[12.5px]"><p className="font-semibold text-zinc-900">{name}</p><p className="text-[11px] tabular-nums text-zinc-500">{many(original.rows.length, "row")}, {many(original.headers.length, "column")}</p></div></li>
            {done.map((d) => (
              <li key={d.step.id} className="group flex gap-3 pb-3">
                <Dot bad={Boolean(d.error)} />
                <div className="min-w-0 flex-1 text-[12.5px]">
                  <p className={cn("leading-snug", d.error ? "text-zinc-500 line-through" : "font-medium text-zinc-900")}>{d.description}</p>
                  {d.error ? <p className="mt-0.5 text-[11.5px] text-rose-600">Skipped: {d.error}</p> : (d.before.rows !== d.table.rows.length || d.before.columns !== d.table.headers.length) && <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">{d.before.rows !== d.table.rows.length && `${(d.table.rows.length - d.before.rows).toLocaleString("en", { signDisplay: "always" }).replace("-", "−")} rows `}{d.before.columns !== d.table.headers.length && `${(d.table.headers.length - d.before.columns).toLocaleString("en", { signDisplay: "always" }).replace("-", "−")} columns`}</p>}
                </div>
                <button type="button" onClick={() => onRemove(d.step.id)} aria-label={`Take out: ${d.description}`} className="h-6 shrink-0 cursor-pointer text-zinc-400 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ol>
          <details className="border-t border-black/[0.06] pt-3 dark:border-foreground/[0.08]">
            <summary className="cursor-pointer text-[12.5px] font-semibold text-zinc-900">The same steps in Python</summary>
            <pre className="mt-3 max-h-72 overflow-auto rounded-xl bg-black/[0.04] p-3 text-[11px] leading-relaxed text-zinc-800 [scrollbar-width:thin] dark:bg-foreground/[0.05]">{script}</pre>
            <button type="button" className={cn(ACTION, "mt-2")} onClick={() => void copyText(script, "Python code copied")}><Copy className="h-3.5 w-3.5" />Copy</button>
          </details>
        </Card>
      </div>

      {along && (
        <Card title="Walkthrough" note="Five classic cleaning steps on one column, one at a time. Your table stays as it is" plain extra={<Pick label="Column to walk through" hidden value={along} options={walk} onChange={setWalked} className="w-44" />}>
          <EDAPipelineSimulator columnName={along} datasetName={name} rawNumbers={raw} />
        </Card>
      )}
    </div>
  );
}

function Dot({ first, bad }: { first?: boolean; bad?: boolean }) {
  return <span aria-hidden className="relative flex w-3 shrink-0 justify-center"><span className={cn("mt-1 h-2.5 w-2.5 rounded-full border-2", bad ? "border-rose-500" : first ? "border-zinc-400" : "border-brand bg-brand")} /><span className="absolute bottom-[-12px] top-5 w-px bg-black/10 group-last:hidden dark:bg-foreground/15" /></span>;
}

