/** Columns of a table as plain arrays. Each is read once and kept for as long as its table. */
import { parseNumericToken, type DataRow, type DatasetProfile } from "./eda-engine";
import type { Field } from "./eda-stats";
import { readDates } from "./eda-time";

const held = new WeakMap<DataRow[], Map<string, unknown>>();
function once<T>(rows: DataRow[], key: string, make: () => T): T {
  let of = held.get(rows);
  if (!of) held.set(rows, (of = new Map()));
  if (!of.has(key)) of.set(key, make());
  return of.get(key) as T;
}

/** NaN where there is no number */
export const numbersOf = (rows: DataRow[], name: string): Float64Array =>
  once(rows, `n ${name}`, () => Float64Array.from(rows, (r) => {
    const v = r[name];
    return typeof v === "number" ? v : typeof v === "boolean" ? +v : parseNumericToken(v) ?? NaN;
  }));

/** Milliseconds, or NaN where there is no date */
export const timesOf = (rows: DataRow[], name: string): Float64Array => once(rows, `t ${name}`, () => readDates(rows.map((r) => r[name])));

export interface Labels { /** −1 where the cell is empty */ codes: Int32Array; levels: string[]; counts: number[]; /** how many of the rarest values are together in "Other" */ folded: number }

/** The values of a column as groups, the largest first, or in order of size where they are numbers. Past `most` groups the rest become "Other". */
export const labelsOf = (rows: DataRow[], name: string, most = 24): Labels =>
  once(rows, `l ${most} ${name}`, () => {
    const counts = new Map<string, number>();
    const text = rows.map((r) => (r[name] === null || r[name] === undefined ? null : String(r[name])));
    for (const t of text) if (t !== null) counts.set(t, (counts.get(t) ?? 0) + 1);
    const order = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], undefined, { numeric: true }));
    const fold = order.length > most;
    const kept = order.slice(0, fold ? most - 1 : most).map(([l]) => l);
    if (kept.every((l) => parseNumericToken(l) !== null)) kept.sort((a, b) => parseNumericToken(a)! - parseNumericToken(b)!);
    const other = fold ? (kept.includes("Other") ? "All others" : "Other") : null;
    const levels = other ? [...kept, other] : kept;
    const at = new Map(kept.map((l, i) => [l, i]));
    const codes = Int32Array.from(text, (t) => (t === null ? -1 : at.get(t) ?? kept.length));
    const sizes = levels.map(() => 0);
    for (const c of codes) if (c >= 0) sizes[c]++;
    return { codes, levels, counts: sizes, folded: fold ? order.length - kept.length : 0 };
  });

/** Columns that split the rows into a few groups: labels, yes/no, and numbers with few different values such as a class or a grade */
export const groupable = (p: DatasetProfile, most = 24): string[] =>
  p.columns.filter((c) => c.uniqueCount >= 2 && (c.type === "categorical" || c.type === "boolean" ? c.uniqueCount <= most : c.type === "numerical" && c.uniqueCount <= 10 && c.count > c.uniqueCount * 3)).map((c) => c.name);

/** Number columns worth analysing: not an identifier, and not one value throughout */
export const measures = (p: DatasetProfile): string[] => p.columns.filter((c) => c.type === "numerical" && !c.isPotentialId && !c.isConstant && c.count > 1).map((c) => c.name);

const MAIN = [/revenue|sales|income|turnover|profit|amount|total$|total[ _]?(price|cost|value|spend|bill|charge|due)/i, /orders|visitors|units|quantity|volume|demand/i, /target|outcome|progression|score|rating|yield|recommend|satisf/i, /price|value|cost|fare|close|salary|wage|spen[dt]/i];
/** Columns that describe a row, and are seldom what a table is about */
const BACKGROUND = /\b(age|year|month|week|day|hour|date|time|no|number|code|zip|pin|postcode|lat|lon|lng|latitude|longitude)\b/i;
/** The number people most likely care about, by its name: what a shop earns before what it charges */
export const mainNumber = (p: DatasetProfile): string => {
  const numbers = measures(p).filter((n) => (p.columns.find((c) => c.name === n)?.uniqueCount ?? 0) > 5);
  for (const words of MAIN) {
    const found = numbers.find((n) => words.test(n));
    if (found) return found;
  }
  return numbers.find((n) => !BACKGROUND.test(n.replace(/_/g, " "))) ?? numbers[0] ?? measures(p)[0] ?? "";
};
/** Whether adding the column up over rows makes sense, as for orders, unlike for prices or temperatures */
export const addsUp = (name: string) => /revenue|sales|income|turnover|profit|amount|total|orders|visitors|units|quantity|volume|demand|count|passengers|cases/i.test(name);

export function fieldOf(p: DatasetProfile, rows: DataRow[], name: string, as?: Field["kind"]): Field {
  const kind = as ?? (p.columns.find((c) => c.name === name)?.type === "numerical" ? "number" : "label");
  if (kind === "number") return { name, kind, values: numbersOf(rows, name) };
  const { codes, levels } = labelsOf(rows, name);
  return { name, kind, codes, levels };
}

/** Everything an analysis of all columns should look at: no identifiers, dates, free text or constants */
export const fieldsOf = (p: DatasetProfile, rows: DataRow[], names?: string[]): Field[] =>
  p.columns
    .filter((c) => (names ? names.includes(c.name) : !c.isConstant && !c.isPotentialId && c.type !== "datetime" && c.count > 1 && (c.type === "numerical" || c.uniqueCount <= Math.max(24, c.count * 0.2))))
    .map((c) => fieldOf(p, rows, c.name));
