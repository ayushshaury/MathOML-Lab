/**
 * Preparing data as a recipe: a list of steps that runs from the original file to the working table. Any step can be taken
 * out again, and the rest run as before.
 */
import { all, create, type EvalFunction } from "mathjs";
import { applyTransformation, type ColumnSemanticType, type DataRow, type DatasetProfile, type PrimitiveCell, type TransformationAction } from "./eda-engine";
import { meanOf, medianOf, normalAt, quantile, ranksOf, sampleIndex, sdOf, sorted } from "./eda-stats";
import { readDates } from "./eda-time";

const math = create(all, {});

/** One rule of a filter: a number (or a date in milliseconds) between two ends, or one of some values. null stands for "empty". */
export type Condition = { column: string; range: [number, number]; date?: boolean } | { column: string; values: (string | null)[] };
export type DatePart = "year" | "quarter" | "month" | "weekday" | "day" | "hour" | "weekend" | "days";
export const DATE_PARTS: { id: DatePart; label: string }[] = [
  { id: "year", label: "Year" }, { id: "quarter", label: "Quarter" }, { id: "month", label: "Month" }, { id: "weekday", label: "Weekday" },
  { id: "day", label: "Day of month" }, { id: "hour", label: "Hour" }, { id: "weekend", label: "Weekend" }, { id: "days", label: "Days since start" },
];
export type Reduce = "mean" | "median" | "sum" | "min" | "max" | "std" | "count";

export type Action =
  | TransformationAction
  | { type: "filter_all"; conditions: Condition[] }
  | { type: "impute"; column: string; method: "knn" | "group" | "forward" | "linear" | "label"; by?: string }
  | { type: "scale"; column: string; method: "robust" | "yeo" | "rank" | "sqrt" }
  | { type: "bin"; column: string; count: number; method: "width" | "quantile" }
  | { type: "one_hot"; column: string }
  | { type: "encode"; column: string; method: "order" | "frequency" }
  | { type: "group_rare"; column: string; share: number }
  | { type: "replace"; column: string; find: string; to: string; whole: boolean }
  | { type: "text"; column: string; method: "trim" | "lower" | "upper" | "title" | "match" }
  | { type: "convert"; column: string; to: ColumnSemanticType }
  | { type: "date_parts"; column: string; parts: DatePart[] }
  | { type: "formula"; name: string; expression: string }
  | { type: "aggregate"; by: string[]; measures: { column: string; how: Reduce }[] }
  | { type: "sample"; count: number }
  | { type: "add_column"; name: string; values: PrimitiveCell[]; source: string; python: string[] };

export interface Table { headers: string[]; rows: DataRow[]; types: Record<string, ColumnSemanticType> }
type Result = Table & { description: string };

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const numberIn = (r: DataRow, c: string): number => (typeof r[c] === "number" ? (r[c] as number) : NaN);
const round = (v: number) => Number(v.toPrecision(10));
const freeName = (headers: string[], want: string) => {
  if (!headers.includes(want)) return want;
  let i = 2;
  while (headers.includes(`${want}_${i}`)) i++;
  return `${want}_${i}`;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ */
/* Yeo and Johnson's transformation                                    */
/* ------------------------------------------------------------------ */

export const yeoJohnson = (x: number, l: number): number =>
  x >= 0 ? (Math.abs(l) < 1e-9 ? Math.log1p(x) : ((x + 1) ** l - 1) / l) : Math.abs(l - 2) < 1e-9 ? -Math.log1p(-x) : -((1 - x) ** (2 - l) - 1) / (2 - l);

/** The power that makes the values most like a normal distribution */
export function yeoPower(v: number[]): number {
  const jump = v.reduce((s, x) => s + Math.sign(x) * Math.log1p(Math.abs(x)), 0);
  const fit = (l: number) => {
    const y = v.map((x) => yeoJohnson(x, l));
    const m = meanOf(y);
    return (-v.length / 2) * Math.log(y.reduce((s, x) => s + (x - m) ** 2, 0) / v.length) + (l - 1) * jump;
  };
  const gold = (Math.sqrt(5) - 1) / 2;
  let [a, b] = [-4, 6];
  while (b - a > 1e-7) {
    const [c, d] = [b - gold * (b - a), a + gold * (b - a)];
    if (fit(c) > fit(d)) b = d;
    else a = c;
  }
  return (a + b) / 2;
}

/* ------------------------------------------------------------------ */
/* Formulas                                                            */
/* ------------------------------------------------------------------ */

/** Puts every column name in a formula in brackets */
export function bracketed(expression: string, headers: string[]): string {
  const parts = expression.split(/(\[[^\]]*\])/);
  const plain = headers.filter((n) => /^[A-Za-z_]\w*$/.test(n));
  return parts.map((p) => (p.startsWith("[") ? p : p.replace(/[A-Za-z_]\w*(?!\w*\s*\()/g, (w, at: number) => (plain.includes(w) && !/[\w.]/.test(p[at - 1] ?? "") ? `[${w}]` : w)))).join("");
}

/** Turns "[Price] * [Orders]" into something that can be worked out for each row. Plain names work too where they are one word. */
export function readFormula(expression: string, headers: string[]): { used: string[]; of: (r: DataRow) => PrimitiveCell } {
  const used: string[] = [];
  const mark = (name: string) => {
    if (!headers.includes(name)) throw new Error(`There is no column called "${name}".`);
    if (!used.includes(name)) used.push(name);
    return `c${used.indexOf(name)}_`;
  };
  const text = bracketed(expression, headers).replace(/\[([^\]]+)\]/g, (_, name: string) => mark(name.trim()));
  if (!text.trim()) throw new Error("Write a formula first.");
  let node: EvalFunction;
  try {
    node = math.compile(text) as unknown as EvalFunction;
  } catch {
    throw new Error("That formula can't be read. Write column names in brackets, such as [Price] * 2.");
  }
  return {
    used,
    of: (r) => {
      const scope: Record<string, unknown> = {};
      for (let i = 0; i < used.length; i++) {
        const v = r[used[i]];
        if (v === null || v === undefined) return null;
        scope[`c${i}_`] = v;
      }
      const out: unknown = node.evaluate(scope);
      if (typeof out === "number") return Number.isFinite(out) ? round(out) : null;
      if (typeof out === "boolean" || typeof out === "string") return out;
      throw new Error("The formula must give one number or one piece of text for each row.");
    },
  };
}

/* ------------------------------------------------------------------ */
/* Filters                                                             */
/* ------------------------------------------------------------------ */

/** For each condition, a test for one row */
export function testsFor(conditions: Condition[], rows: DataRow[]): ((i: number) => boolean)[] {
  return conditions.map((c) => {
    if ("values" in c) {
      const set = new Set(c.values);
      return (i) => set.has(rows[i][c.column] === null || rows[i][c.column] === undefined ? null : String(rows[i][c.column]));
    }
    const [lo, hi] = c.range;
    if (c.date) {
      const times = readDates(rows.map((r) => r[c.column]));
      return (i) => times[i] >= lo && times[i] <= hi;
    }
    return (i) => numberIn(rows[i], c.column) >= lo && numberIn(rows[i], c.column) <= hi;
  });
}

const short = (v: number) => String(Number(v.toPrecision(4)));
export const describeCondition = (c: Condition): string =>
  "values" in c
    ? `${c.column} is ${c.values.slice(0, 3).map((v) => v ?? "empty").join(" or ")}${c.values.length > 3 ? ` or ${c.values.length - 3} more` : ""}`
    : `${c.column} from ${c.date ? new Date(c.range[0]).toISOString().slice(0, 10) : short(c.range[0])} to ${c.date ? new Date(c.range[1]).toISOString().slice(0, 10) : short(c.range[1])}`;

/* ------------------------------------------------------------------ */
/* One step                                                            */
/* ------------------------------------------------------------------ */

export function applyAction(table: Table, action: Action): Result {
  const { headers, types } = table;
  const need = (...names: string[]) => {
    for (const n of names) if (n !== "__ALL__" && !headers.includes(n)) throw new Error(`The column "${n}" is not there any more.`);
  };
  /** The same table with the cells of one column changed */
  const change = (column: string, f: (r: DataRow, i: number) => PrimitiveCell, description: string, more: Partial<Table> = {}): Result =>
    ({ headers, types, rows: table.rows.map((r, i) => ({ ...r, [column]: f(r, i) })), description, ...more });
  const numbers = (column: string) => {
    const v = table.rows.map((r) => numberIn(r, column)).filter(Number.isFinite);
    if (v.length < 2) throw new Error(`"${column}" has no numbers to work with.`);
    return v;
  };

  switch (action.type) {
    case "filter_all": {
      need(...action.conditions.map((c) => c.column));
      const tests = testsFor(action.conditions, table.rows);
      const rows = table.rows.filter((_, i) => tests.every((t) => t(i)));
      if (!rows.length) throw new Error("No rows match, so nothing was changed.");
      return { headers, types, rows, description: `Kept ${plural(rows.length, "row")} where ${action.conditions.map(describeCondition).join(" and ")}` };
    }

    case "impute": {
      const c = action.column;
      need(c, ...(action.by ? [action.by] : []));
      const gaps = table.rows.filter((r) => r[c] === null || r[c] === undefined).length;
      if (!gaps) throw new Error(`"${c}" has no empty cells.`);
      const empty = (r: DataRow) => r[c] === null || r[c] === undefined;
      if (action.method === "label") return change(c, (r) => (empty(r) ? "Missing" : String(r[c])), `Labelled ${plural(gaps, "empty cell")} in "${c}" as Missing`, { types: { ...types, [c]: "categorical" } });
      if (action.method === "forward") {
        let last: PrimitiveCell = null;
        return change(c, (r) => (empty(r) ? last : (last = r[c])), `Filled ${plural(gaps, "gap")} in "${c}" with the value above`);
      }
      const known = numbers(c);
      if (action.method === "linear") {
        const v = table.rows.map((r) => numberIn(r, c));
        const at = v.flatMap((x, i) => (Number.isFinite(x) ? [i] : []));
        let k = 0;
        return change(c, (r, i) => {
          while (k < at.length - 1 && at[k + 1] <= i) k++;
          if (Number.isFinite(v[i])) return r[c];
          const [a, b] = [at[k], at[Math.min(k + 1, at.length - 1)]];
          return i <= at[0] ? v[at[0]] : a === b ? v[a] : round(v[a] + ((v[b] - v[a]) * (i - a)) / (b - a));
        }, `Filled ${plural(gaps, "gap")} in "${c}" along a straight line`);
      }
      if (action.method === "group") {
        const by = action.by ?? "";
        need(by);
        const groups = new Map<string, number[]>();
        for (const r of table.rows) if (Number.isFinite(numberIn(r, c))) groups.set(String(r[by]), [...(groups.get(String(r[by])) ?? []), numberIn(r, c)]);
        const middle = new Map([...groups].map(([g, v]) => [g, medianOf(v)]));
        const rest = medianOf(known);
        return change(c, (r) => (empty(r) ? middle.get(String(r[by])) ?? rest : r[c]), `Filled ${plural(gaps, "gap")} in "${c}" with the median of each ${by}`);
      }
      const near = headers.filter((h) => h !== c && table.rows.filter((r) => Number.isFinite(numberIn(r, h))).length > table.rows.length * 0.5);
      if (!near.length) throw new Error("Nearest neighbours need at least one other number column.");
      const scale = near.map((h) => {
        const v = numbers(h);
        return { h, m: meanOf(v), s: sdOf(v) || 1 };
      });
      const vector = (r: DataRow) => scale.map(({ h, m, s }) => (numberIn(r, h) - m) / s);
      const full = table.rows.filter((r) => Number.isFinite(numberIn(r, c)));
      const pool = sampleIndex(full.length, 3000).map((i) => ({ v: vector(full[i]), y: numberIn(full[i], c) }));
      return change(c, (r) => {
        if (!empty(r)) return r[c];
        const v = vector(r);
        const best: { d: number; y: number }[] = [];
        for (const p of pool) {
          let [d, n] = [0, 0];
          for (let j = 0; j < v.length; j++) {
            const q = v[j] - p.v[j];
            if (q === q) {
              d += q * q;
              n++;
            }
          }
          if (!n) continue;
          d = (d * v.length) / n;
          if (best.length < 5 || d < best[4].d) {
            best.push({ d, y: p.y });
            best.sort((a, b) => a.d - b.d);
            if (best.length > 5) best.pop();
          }
        }
        return round(best.length ? meanOf(best.map((b) => b.y)) : medianOf(known));
      }, `Filled ${plural(gaps, "gap")} in "${c}" from the 5 most similar rows`);
    }

    case "scale": {
      const c = action.column;
      need(c);
      const v = numbers(c);
      const list = sorted(v);
      const set = (f: (x: number) => number, text: string) => change(c, (r) => (Number.isFinite(numberIn(r, c)) ? round(f(numberIn(r, c))) : r[c]), text);
      if (action.method === "robust") {
        const [m, s] = [quantile(list, 0.5), quantile(list, 0.75) - quantile(list, 0.25)];
        if (!s) throw new Error(`The middle half of "${c}" is all one value, so it can't be scaled this way.`);
        return set((x) => (x - m) / s, `Scaled "${c}" by its median and IQR`);
      }
      if (action.method === "sqrt") {
        if (list[0] < 0) throw new Error(`"${c}" has values below zero, which have no square root.`);
        return set(Math.sqrt, `Took the square root of "${c}"`);
      }
      if (list[0] === list[list.length - 1]) throw new Error(`Every value of "${c}" is the same.`);
      if (action.method === "yeo") {
        const l = yeoPower(v);
        const y = v.map((x) => yeoJohnson(x, l));
        const [m, s] = [meanOf(y), Math.sqrt(y.reduce((t, x) => t + (x - meanOf(y)) ** 2, 0) / y.length)];
        return set((x) => (yeoJohnson(x, l) - m) / s, `Yeo–Johnson transform of "${c}" (λ = ${l.toFixed(2)})`);
      }
      const { ranks } = ranksOf(v);
      const of = new Map(v.map((x, i) => [x, normalAt((ranks[i] - 0.5) / v.length)]));
      return set((x) => of.get(x)!, `Turned "${c}" into normal scores by rank`);
    }

    case "bin": {
      const c = action.column;
      need(c);
      const list = sorted(numbers(c));
      const edges = [...new Set(Array.from({ length: action.count + 1 }, (_, i) => (action.method === "width" ? list[0] + ((list[list.length - 1] - list[0]) * i) / action.count : quantile(list, i / action.count))))];
      if (edges.length < 3) throw new Error(`"${c}" has too few different values for ${action.count} groups.`);
      const names = edges.slice(1).map((e, i) => `${short(edges[i])} to ${short(e)}`);
      const name = freeName(headers, `${c}_group`);
      return change(name, (r) => {
        const v = numberIn(r, c);
        if (!Number.isFinite(v)) return null;
        let k = 0;
        while (k < names.length - 1 && v > edges[k + 1]) k++;
        return names[k];
      }, `Cut "${c}" into ${names.length} groups of equal ${action.method === "width" ? "width" : "size"}`, { headers: after(headers, c, [name]), types: { ...types, [name]: "categorical" } });
    }

    case "one_hot": {
      const c = action.column;
      need(c);
      const levels = [...new Set(table.rows.map((r) => r[c]).filter((v) => v !== null && v !== undefined).map(String))].sort();
      if (levels.length < 2 || levels.length > 30) throw new Error(`"${c}" has ${levels.length} different values. Between 2 and 30 can become columns; group the rare ones first.`);
      const made: string[] = [];
      for (const l of levels) made.push(freeName([...headers, ...made], `${c}_${l}`));
      return {
        headers: after(headers, c, made).filter((h) => h !== c), types: without(types, c), description: `Turned "${c}" into ${made.length} columns of 0 and 1`,
        rows: table.rows.map((r) => {
          const next: DataRow = { ...r };
          delete next[c];
          levels.forEach((l, i) => (next[made[i]] = r[c] === null || r[c] === undefined ? 0 : String(r[c]) === l ? 1 : 0));
          return next;
        }),
      };
    }

    case "encode": {
      const c = action.column;
      need(c);
      const counts = new Map<string, number>();
      for (const r of table.rows) if (r[c] !== null && r[c] !== undefined) counts.set(String(r[c]), (counts.get(String(r[c])) ?? 0) + 1);
      const order = new Map([...counts.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((l, i) => [l, i]));
      const n = [...counts.values()].reduce((a, b) => a + b, 0);
      return change(c, (r) => (r[c] === null || r[c] === undefined ? null : action.method === "order" ? order.get(String(r[c]))! : round(counts.get(String(r[c]))! / n)),
        action.method === "order" ? `Numbered the ${counts.size} values of "${c}" in order` : `Replaced each value of "${c}" by its share of the rows`, { types: { ...types, [c]: "numerical" } });
    }

    case "group_rare": {
      const c = action.column;
      need(c);
      const counts = new Map<string, number>();
      for (const r of table.rows) if (r[c] !== null && r[c] !== undefined) counts.set(String(r[c]), (counts.get(String(r[c])) ?? 0) + 1);
      const rare = new Set([...counts].filter(([, n]) => n < action.share * table.rows.length).map(([l]) => l));
      if (rare.size < 2) throw new Error(`"${c}" has ${rare.size ? "only one value" : "no values"} that rare.`);
      return change(c, (r) => (r[c] !== null && r[c] !== undefined && rare.has(String(r[c])) ? "Other" : r[c]), `Put ${rare.size} rare values of "${c}" together as Other`, { types: { ...types, [c]: "categorical" } });
    }

    case "replace": {
      const c = action.column;
      need(c);
      if (!action.find) throw new Error("Write what to look for.");
      let hits = 0;
      const typed = (s: string): PrimitiveCell => (s === "" ? null : types[c] !== "categorical" && /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s);
      const out = change(c, (r) => {
        if (r[c] === null || r[c] === undefined) return null;
        const s = String(r[c]);
        if (action.whole ? s !== action.find : !s.includes(action.find)) return r[c];
        hits++;
        return typed(action.whole ? action.to : s.split(action.find).join(action.to));
      }, "");
      if (!hits) throw new Error(`"${action.find}" is not in "${c}".`);
      return { ...out, description: `Replaced "${action.find}" with ${action.to ? `"${action.to}"` : "an empty cell"} in ${plural(hits, "cell")} of "${c}"` };
    }

    case "text": {
      const c = action.column;
      need(c);
      let hits = 0;
      const tidy = (s: string) => s.trim().replace(/\s+/g, " ");
      const title = (s: string) => s.toLowerCase().replace(/(^|[\s\-/])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
      // "match": spellings that differ only in spaces or capitals all take the most common form
      const best = new Map<string, string>();
      if (action.method === "match") {
        const counts = new Map<string, number>();
        for (const r of table.rows) if (typeof r[c] === "string") counts.set(tidy(r[c] as string), (counts.get(tidy(r[c] as string)) ?? 0) + 1);
        for (const [s] of [...counts].sort((a, b) => b[1] - a[1])) if (!best.has(s.toLowerCase())) best.set(s.toLowerCase(), s);
      }
      const out = change(c, (r) => {
        if (typeof r[c] !== "string") return r[c];
        const s = r[c] as string;
        const t = action.method === "trim" ? tidy(s) : action.method === "lower" ? s.toLowerCase() : action.method === "upper" ? s.toUpperCase() : action.method === "title" ? title(s) : best.get(tidy(s).toLowerCase())!;
        if (t !== s) hits++;
        return t;
      }, "");
      if (!hits) throw new Error(`The text in "${c}" is already like that.`);
      const what = { trim: "Removed extra spaces from", lower: "Made lower case:", upper: "Made upper case:", title: "Capitalised", match: "Merged different spellings in" }[action.method];
      return { ...out, description: `${what} ${plural(hits, "cell")} ${action.method === "match" ? "of" : "in"} "${c}"` };
    }

    case "convert": {
      const c = action.column;
      need(c);
      let lost = 0;
      const out = change(c, (r) => {
        const v = r[c];
        if (v === null || v === undefined) return null;
        if (action.to !== "numerical") return action.to === "categorical" && typeof v === "boolean" ? String(v) : v;
        const n = typeof v === "number" ? v : typeof v === "boolean" ? +v : Number(v.replace(/[^\d.eE+-]/g, "") || NaN);
        if (Number.isFinite(n)) return n;
        lost++;
        return null;
      }, "", { types: { ...types, [c]: action.to } });
      if (action.to === "numerical" && out.rows.every((r) => r[c] === null)) throw new Error(`"${c}" has no numbers in it.`);
      const name = { numerical: "a number", categorical: "a category", boolean: "yes or no", datetime: "a date" }[action.to];
      return { ...out, description: `Read "${c}" as ${name}${lost ? `; ${plural(lost, "cell")} had none and became empty` : ""}` };
    }

    case "date_parts": {
      const c = action.column;
      need(c);
      const times = readDates(table.rows.map((r) => r[c]));
      const known = Array.from(times).filter(Number.isFinite);
      if (!known.length) throw new Error(`"${c}" has no dates in it.`);
      if (!action.parts.length) throw new Error("Choose at least one part of the date.");
      const first = known.reduce((a, b) => Math.min(a, b));
      const names = action.parts.map((p) => freeName(headers, `${c}_${p}`));
      const part = (t: number, p: DatePart): PrimitiveCell => {
        if (!Number.isFinite(t)) return null;
        const d = new Date(t);
        const day = (d.getUTCDay() + 6) % 7;
        return { year: d.getUTCFullYear(), quarter: `Q${Math.floor(d.getUTCMonth() / 3) + 1}`, month: MONTHS[d.getUTCMonth()], weekday: WEEKDAYS[day], day: d.getUTCDate(), hour: d.getUTCHours(), weekend: day > 4, days: Math.round((t - first) / 86_400_000) }[p];
      };
      return {
        headers: after(headers, c, names), types, description: `Added ${action.parts.map((p) => DATE_PARTS.find((d) => d.id === p)!.label.toLowerCase()).join(", ")} from "${c}"`,
        rows: table.rows.map((r, i) => ({ ...r, ...Object.fromEntries(action.parts.map((p, k) => [names[k], part(times[i], p)])) })),
      };
    }

    case "formula": {
      const name = action.name.trim();
      if (!name) throw new Error("Give the new column a name.");
      const { of } = readFormula(action.expression, headers);
      let values: PrimitiveCell[];
      try {
        values = table.rows.map(of);
      } catch (e) {
        throw new Error(/one number/.test((e as Error).message) ? (e as Error).message : `The formula doesn't work on these columns: ${(e as Error).message}`);
      }
      if (values.every((v) => v === null)) throw new Error("The formula gives no value for any row.");
      return change(name, (_, i) => values[i], `Worked out "${name}" = ${action.expression}`, { headers: headers.includes(name) ? headers : [...headers, name], types: without(types, name) });
    }

    case "aggregate": {
      need(...action.by, ...action.measures.filter((m) => m.how !== "count").map((m) => m.column));
      if (!action.by.length) throw new Error("Choose at least one column to group by.");
      const groups = new Map<string, DataRow[]>();
      for (const r of table.rows) {
        const key = JSON.stringify(action.by.map((b) => r[b] ?? null));
        const g = groups.get(key);
        if (g) g.push(r);
        else groups.set(key, [r]);
      }
      const made = action.measures.map((m) => (m.how === "count" ? "Rows" : `${m.column}_${m.how}`));
      const names = [...new Set(made)];
      const reduce = (v: number[], how: Reduce): PrimitiveCell => {
        if (how === "count") return v.length;
        if (!v.length) return null;
        const out = round(how === "mean" ? meanOf(v) : how === "median" ? medianOf(v) : how === "sum" ? v.reduce((a, b) => a + b, 0) : how === "std" ? (v.length > 1 ? sdOf(v) : NaN) : how === "min" ? v.reduce((a, b) => Math.min(a, b)) : v.reduce((a, b) => Math.max(a, b)));
        return Number.isFinite(out) ? out : null;
      };
      const rows = [...groups.values()].map((g) => ({
        ...Object.fromEntries(action.by.map((b) => [b, g[0][b] ?? null])),
        ...Object.fromEntries(action.measures.map((m, i) => [made[i], m.how === "count" ? g.length : reduce(g.map((r) => numberIn(r, m.column)).filter(Number.isFinite), m.how)])),
      }));
      return { headers: [...action.by, ...names], rows, types: Object.fromEntries(action.by.filter((b) => types[b]).map((b) => [b, types[b]])), description: `Summarised ${plural(table.rows.length, "row")} into ${plural(rows.length, "group")} by ${action.by.join(" and ")}` };
    }

    case "sample": {
      if (!(action.count >= 1) || action.count >= table.rows.length) throw new Error(`Choose fewer than ${plural(table.rows.length, "row")}.`);
      return { headers, types, rows: sampleIndex(table.rows.length, action.count, 42).map((i) => table.rows[i]), description: `Took ${plural(action.count, "row")} at random` };
    }

    case "add_column": {
      if (action.values.length !== table.rows.length) throw new Error(`"${action.name}" was made for ${plural(action.values.length, "row")}, and there are now ${table.rows.length.toLocaleString("en")}.`);
      const name = freeName(headers, action.name);
      return change(name, (_, i) => action.values[i], `Added "${name}" from ${action.source}`, { headers: [...headers, name], types });
    }

    default: {
      if ("column" in action) need(action.column);
      if (action.type === "remove_columns") need(...action.columns);
      if (action.type === "rename_column") need(action.oldName);
      const out = applyTransformation(headers, table.rows, action);
      let next = types;
      if (action.type === "rename_column" && types[action.oldName]) next = { ...without(types, action.oldName), [action.newName.trim()]: types[action.oldName] };
      if (action.type === "remove_columns") next = action.columns.reduce(without, types);
      return { ...out, types: next, description: out.description };
    }
  }
}

const after = (headers: string[], column: string, names: string[]) => headers.flatMap((h) => (h === column ? [h, ...names] : [h]));
const without = <T,>(o: Record<string, T>, key: string): Record<string, T> => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

/* ------------------------------------------------------------------ */
/* The whole recipe                                                    */
/* ------------------------------------------------------------------ */

export interface Step { id: number; action: Action }
export interface Done { step: Step; /** the table after this step; the one before it when the step failed */ table: Table; description: string; error?: string; before: { rows: number; columns: number } }

/** Runs the steps in order. Tables that were already worked out for the same first steps are used again. */
export function runRecipe(original: Table, steps: Step[], known: Done[] = []): Done[] {
  const out: Done[] = [];
  let table = original;
  let same = true;
  steps.forEach((step, i) => {
    same = same && known[i]?.step === step;
    if (same) out.push(known[i]);
    else {
      const before = { rows: table.rows.length, columns: table.headers.length };
      try {
        const { description, ...next } = applyAction(table, step.action);
        out.push({ step, table: next, description, before });
      } catch (e) {
        out.push({ step, table, description: known.find((d) => d.step === step)?.description ?? "This step", error: (e as Error).message, before });
      }
    }
    table = out[i].table;
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* How good is the data?                                               */
/* ------------------------------------------------------------------ */

export interface Quality { score: number; parts: { name: string; score: number; weight: number; note: string }[] }

/** Spellings of a text column that differ only in spaces or capitals, as groups */
export function spellings(rows: DataRow[], column: string): string[][] {
  const seen = new Map<string, Set<string>>();
  for (const r of rows) if (typeof r[column] === "string") {
    const s = r[column] as string;
    const key = s.trim().replace(/\s+/g, " ").toLowerCase();
    const set = seen.get(key);
    if (set) set.add(s);
    else seen.set(key, new Set([s]));
  }
  return [...seen.values()].filter((s) => s.size > 1 || [...s][0] !== [...s][0].trim()).map((s) => [...s]);
}

/** Cells of a number column beyond three times its IQR: far enough out to be worth a look */
const extremes = (rows: DataRow[], column: string, q1: number, q3: number) => {
  const reach = 3 * (q3 - q1);
  return reach > 0 ? rows.reduce((n, r) => n + (typeof r[column] === "number" && ((r[column] as number) < q1 - reach || (r[column] as number) > q3 + reach) ? 1 : 0), 0) : 0;
};

export function qualityOf(profile: DatasetProfile, rows: DataRow[]): Quality {
  const text = profile.columns.filter((c) => c.type === "categorical");
  const messy = text.filter((c) => c.uniqueCount < 2000 && spellings(rows, c.name).length);
  const numeric = profile.columns.filter((c) => c.numStats);
  const far = numeric.reduce((s, c) => s + extremes(rows, c.name, c.numStats!.q1, c.numStats!.q3), 0);
  const cells = numeric.reduce((s, c) => s + c.count, 0);
  const idle = profile.columns.filter((c) => c.isConstant || c.missingPct > 60);
  const parts = [
    { name: "Complete", weight: 35, score: 100 - profile.totalMissingPct, note: profile.totalMissingCells ? `${plural(profile.totalMissingCells, "empty cell")} (${profile.totalMissingPct}%)` : "No empty cells" },
    { name: "Unique", weight: 15, score: 100 - profile.duplicateRowPct, note: profile.duplicateRowCount ? plural(profile.duplicateRowCount, "repeated row") : "No repeated rows" },
    { name: "Consistent", weight: 20, score: text.length ? 100 * (1 - messy.length / text.length) : 100, note: messy.length ? `Mixed spelling in ${messy.map((c) => c.name).slice(0, 2).join(", ")}` : "Text is spelled one way" },
    { name: "Plausible", weight: 15, score: cells ? Math.max(100 - (100 * far * 5) / cells, 0) : 100, note: far ? `${plural(far, "extreme value")} beyond 3 × IQR` : "No extreme values" },
    { name: "Informative", weight: 15, score: profile.columnCount ? 100 * (1 - idle.length / profile.columnCount) : 0, note: idle.length ? `${plural(idle.length, "column")} nearly empty or all one value` : "Every column varies" },
  ];
  return { parts, score: parts.reduce((s, p) => s + p.score * p.weight, 0) / 100 };
}

export interface Suggestion { title: string; why: string; action: Action }

/** The steps most analysts would take first with this table */
export function suggestSteps(profile: DatasetProfile, rows: DataRow[]): Suggestion[] {
  const out: Suggestion[] = [];
  const add = (title: string, why: string, action: Action) => out.push({ title, why, action });
  for (const c of profile.columns) if (c.type === "categorical" && c.uniqueCount < 2000) {
    const groups = spellings(rows, c.name);
    if (groups.length) add(`Merge spellings in ${c.name}`, groups[0].length > 1 ? `${groups[0].slice(0, 3).map((s) => `“${s}”`).join(" and ")} look like one value` : "Some values have stray spaces", { type: "text", column: c.name, method: "match" });
  }
  if (profile.duplicateRowCount) add("Remove repeated rows", `${plural(profile.duplicateRowCount, "row is an exact copy", "rows are exact copies")} of another`, { type: "remove_duplicates" });
  const idle = profile.columns.filter((c) => c.isConstant || c.missingPct > 60);
  if (idle.length && idle.length < profile.columnCount) add(`Drop ${idle.map((c) => c.name).slice(0, 3).join(", ")}`, idle[0].isConstant ? "One value throughout says nothing about the rows" : "More than 60% is empty", { type: "remove_columns", columns: idle.map((c) => c.name) });
  const numeric = profile.columns.filter((c) => c.numStats && !c.isPotentialId);
  // Extreme values first: a typing error must not be copied into a gap
  for (const c of numeric) {
    const s = c.numStats!;
    const far = extremes(rows, c.name, s.q1, s.q3);
    if (far && far < c.count * 0.02) add(`Cap ${plural(far, "extreme value")} in ${c.name}`, "Beyond 3 × IQR, where a typing error is likely", { type: "outliers", column: c.name, method: "iqr", threshold: 3, treatment: "winsorize" });
    else if (Math.abs(s.skewness) > 1.5 && c.uniqueCount > 12) add(`Even out ${c.name}`, `Skewness is ${s.skewness.toFixed(1)}. A power transform brings it near zero`, { type: "scale", column: c.name, method: "yeo" });
  }
  for (const c of profile.columns) if (c.missingCount && !idle.includes(c)) {
    if (c.numStats) {
      const friends = numeric.length > 2 && rows.length <= 20_000;
      add(`Fill ${plural(c.missingCount, "gap")} in ${c.name}`, friends ? "From the 5 most similar rows, which keeps links intact" : "With the median, which outliers don't move", friends ? { type: "impute", column: c.name, method: "knn" } : { type: "handle_missing", column: c.name, strategy: "median" });
    } else if (c.type !== "datetime") add(`Label ${plural(c.missingCount, "gap")} in ${c.name}`, "Missing becomes a category of its own, so no row is lost", { type: "impute", column: c.name, method: "label" });
  }
  for (const c of profile.columns) if (c.type === "categorical" && c.uniqueCount > 12 && c.catStats && !c.isPotentialId && c.uniqueCount < rows.length * 0.5) {
    const rare = c.catStats.frequencies.filter((f) => f.pct < 2).length;
    if (rare > 1) add(`Group rare values of ${c.name}`, `${c.uniqueCount} different values, many with few rows`, { type: "group_rare", column: c.name, share: 0.02 });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* The same recipe in pandas                                           */
/* ------------------------------------------------------------------ */

const py = (v: unknown): string => (v === null || v === undefined ? "None" : typeof v === "boolean" ? (v ? "True" : "False") : typeof v === "number" ? String(v) : Array.isArray(v) ? `[${v.map(py).join(", ")}]` : JSON.stringify(v));
const PARTS: Record<DatePart, string> = { year: "dt.year", quarter: "dt.quarter.map('Q{}'.format)", month: "dt.month_name()", weekday: "dt.day_name()", day: "dt.day", hour: "dt.hour", weekend: "dt.dayofweek.ge(5)", days: "" };

export function pandasFor(a: Action, headers: string[] = []): string[] {
  const col = (c: string) => `df[${py(c)}]`;
  switch (a.type) {
    case "remove_columns": return [`df = df.drop(columns=${py(a.columns)})`];
    case "rename_column": return [`df = df.rename(columns={${py(a.oldName)}: ${py(a.newName.trim())}})`];
    case "sort_data": return [`df = df.sort_values(${py(a.column)}, ascending=${py(a.direction === "asc")})`];
    case "remove_duplicates": return ["df = df.drop_duplicates()"];
    case "filter_rows": {
      if (a.operator === "is_null" || a.operator === "not_null") return [`df = df[${col(a.column)}.${a.operator === "is_null" ? "isna" : "notna"}()]`];
      if (a.operator === "contains") return [`df = df[${col(a.column)}.astype(str).str.contains(${py(a.value ?? "")}, case=False, regex=False)]`];
      const n = Number(a.value);
      return [`df = df[${col(a.column)} ${{ eq: "==", neq: "!=", gt: ">", gte: ">=", lt: "<", lte: "<=" }[a.operator]} ${a.value?.trim() && Number.isFinite(n) ? n : py(a.value ?? "")}]`];
    }
    case "filter_all": return [`df = df[${a.conditions.map((c) => {
      if (!("values" in c)) return c.date ? `pd.to_datetime(${col(c.column)}).between(${py(new Date(c.range[0]).toISOString().slice(0, 19))}, ${py(new Date(c.range[1]).toISOString().slice(0, 19))})` : `${col(c.column)}.between(${c.range[0]}, ${c.range[1]})`;
      const some = c.values.filter((v) => v !== null);
      const test = `${col(c.column)}.astype(str).isin(${py(some)})`;
      return c.values.includes(null) ? `(${test} | ${col(c.column)}.isna())` : test;
    }).join(" & ")}]`];
    case "handle_missing": {
      const every = a.column === "__ALL__";
      if (a.strategy === "drop_rows") return [every ? "df = df.dropna()" : `df = df.dropna(subset=[${py(a.column)}])`];
      if (every) return a.strategy === "mode" ? ["df = df.fillna(df.mode().iloc[0])"] : a.strategy === "custom" ? [`df = df.fillna(${py(a.customValue ?? "")})`] : [`df = df.fillna(df.${a.strategy}(numeric_only=True))`];
      const n = Number(a.customValue);
      return [`${col(a.column)} = ${col(a.column)}.fillna(${a.strategy === "custom" ? (a.customValue?.trim() && Number.isFinite(n) ? n : py(a.customValue ?? "")) : a.strategy === "mode" ? `${col(a.column)}.mode()[0]` : `${col(a.column)}.${a.strategy}()`})`];
    }
    case "impute": {
      if (a.method === "label") return [`${col(a.column)} = ${col(a.column)}.astype(object).fillna("Missing").astype(str)`];
      if (a.method === "forward") return [`${col(a.column)} = ${col(a.column)}.ffill()`];
      if (a.method === "linear") return [`${col(a.column)} = ${col(a.column)}.interpolate(limit_direction="both")`];
      if (a.method === "group") return [`${col(a.column)} = ${col(a.column)}.fillna(df.groupby(${py(a.by)})[${py(a.column)}].transform("median"))`];
      return [
        "from sklearn.impute import KNNImputer", "numeric = df.select_dtypes('number')", "scaled = (numeric - numeric.mean()) / numeric.std()",
        "filled = pd.DataFrame(KNNImputer(n_neighbors=5).fit_transform(scaled), columns=numeric.columns, index=df.index)",
        `${col(a.column)} = ${col(a.column)}.fillna(filled[${py(a.column)}] * numeric[${py(a.column)}].std() + numeric[${py(a.column)}].mean())`,
      ];
    }
    case "outliers": {
      const t = a.threshold ?? (a.method === "iqr" ? 1.5 : 3);
      const ends = a.method === "iqr" ? [`q1, q3 = ${col(a.column)}.quantile([0.25, 0.75])`, `low, high = q1 - ${t} * (q3 - q1), q3 + ${t} * (q3 - q1)`] : [`mean, sd = ${col(a.column)}.mean(), ${col(a.column)}.std()`, `low, high = mean - ${t} * sd, mean + ${t} * sd`];
      return [...ends, a.treatment === "winsorize" ? `${col(a.column)} = ${col(a.column)}.clip(low, high)` : `df = df[${col(a.column)}.between(low, high) | ${col(a.column)}.isna()]`];
    }
    case "standardize": return [`${col(a.column)} = (${col(a.column)} - ${col(a.column)}.mean()) / ${col(a.column)}.std()`];
    case "normalize_minmax": return [`${col(a.column)} = (${col(a.column)} - ${col(a.column)}.min()) / (${col(a.column)}.max() - ${col(a.column)}.min())`];
    case "log_transform": return [`${col(a.column)} = np.log1p(${col(a.column)})`];
    case "scale": {
      if (a.method === "robust") return [`q1, q3 = ${col(a.column)}.quantile([0.25, 0.75])`, `${col(a.column)} = (${col(a.column)} - ${col(a.column)}.median()) / (q3 - q1)`];
      if (a.method === "sqrt") return [`${col(a.column)} = np.sqrt(${col(a.column)})`];
      if (a.method === "yeo") return ["from sklearn.preprocessing import PowerTransformer", `${col(a.column)} = PowerTransformer().fit_transform(df[[${py(a.column)}]])[:, 0]`];
      return ["from scipy import stats", `${col(a.column)} = stats.norm.ppf((${col(a.column)}.rank() - 0.5) / ${col(a.column)}.count())`];
    }
    case "bin": return [`df[${py(`${a.column}_group`)}] = pd.${a.method === "width" ? "cut" : "qcut"}(${col(a.column)}, ${a.count}${a.method === "quantile" ? ", duplicates='drop'" : ""}).astype(str)`];
    case "one_hot": return [`df = pd.get_dummies(df, columns=[${py(a.column)}], dtype=int)`];
    case "encode": return [a.method === "order" ? `${col(a.column)} = ${col(a.column)}.astype("category").cat.codes` : `${col(a.column)} = ${col(a.column)}.map(${col(a.column)}.value_counts(normalize=True))`];
    case "group_rare": return [`share = ${col(a.column)}.map(${col(a.column)}.value_counts() / len(df))`, `${col(a.column)} = ${col(a.column)}.mask(share < ${a.share}, "Other")`];
    case "replace": {
      const n = Number(a.to);
      const to = a.to === "" ? "None" : Number.isFinite(n) ? String(n) : py(a.to);
      return [a.whole ? `${col(a.column)} = ${col(a.column)}.mask(${col(a.column)}.astype(str) == ${py(a.find)}, ${to})` : `${col(a.column)} = ${col(a.column)}.astype(str).str.replace(${py(a.find)}, ${py(a.to)}, regex=False)`];
    }
    case "text": {
      if (a.method !== "match") return [`${col(a.column)} = ${col(a.column)}.str.${{ trim: "strip().str.replace(r'\\s+', ' ', regex=True)", lower: "lower()", upper: "upper()", title: "title()" }[a.method]}`];
      return [`tidy = ${col(a.column)}.str.strip().str.replace(r"\\s+", " ", regex=True)`, "usual = tidy.groupby(tidy.str.lower()).agg(lambda s: s.mode()[0])", `${col(a.column)} = tidy.str.lower().map(usual)`];
    }
    case "convert": return [a.to === "numerical" ? `${col(a.column)} = pd.to_numeric(${col(a.column)}.astype(str).str.replace(r"[^\\d.eE+-]", "", regex=True), errors="coerce")` : a.to === "datetime" ? `${col(a.column)} = pd.to_datetime(${col(a.column)}, errors="coerce")` : `${col(a.column)} = ${col(a.column)}.astype("category")`];
    case "date_parts": return [`when = pd.to_datetime(${col(a.column)}, errors="coerce")`, ...a.parts.map((p) => `df[${py(`${a.column}_${p}`)}] = ${p === "days" ? "(when - when.min()).dt.days" : `when.${PARTS[p]}`}`)];
    case "formula": {
      const names = { "^": "**", "log10(": "np.log10(", "log(": "np.log(", "sqrt(": "np.sqrt(", "exp(": "np.exp(", "abs(": "np.abs(", "sin(": "np.sin(", "cos(": "np.cos(" };
      let text = bracketed(a.expression, headers).replace(/\[([^\]]+)\]/g, (_, n: string) => `df[${py(n.trim())}]`);
      for (const [from, to] of Object.entries(names)) text = from === "^" ? text.split(from).join(to) : text.replace(new RegExp(`(?<![\\w.])${from.replace("(", "\\(")}`, "g"), to);
      return [`df[${py(a.name.trim())}] = ${text}`];
    }
    case "aggregate": return [`df = df.groupby(${py(a.by)}, dropna=False, sort=False).agg(${a.measures.map((m) => `**{${py(m.how === "count" ? "Rows" : `${m.column}_${m.how}`)}: (${py(m.how === "count" ? a.by[0] : m.column)}, ${py(m.how === "count" ? "size" : m.how)})}`).join(", ")}).reset_index()`];
    case "sample": return [`df = df.sample(${a.count}, random_state=42).sort_index()`];
    case "add_column": return a.python;
  }
}

