/** What empty cells depend on. Gaps that follow another column are not random, and dropping their rows tilts every result. */
import type { DataRow, DatasetProfile } from "./eda-engine";
import { fieldsOf, timesOf } from "./eda-frame";
import { holm, linksOf, medianOf, quantile, sampleIndex, sorted, type Field } from "./eda-stats";

export type Cause =
  | { kind: "number"; column: string; p: number; strength: number; /** the median where the cell is empty, and where it is not */ empty: number; filled: number }
  | { kind: "label"; column: string; p: number; strength: number; level: string; /** share of rows with a gap in that level, and in all others */ share: number; rest: number }
  | { kind: "time"; column: string; from: number; to: number; share: number }
  | { kind: "both"; column: string; rows: number };
export interface Gap { column: string; missing: number; causes: Cause[] }

export function gapsOf(profile: DatasetProfile, rows: DataRow[]): Gap[] {
  const index = sampleIndex(rows.length, 20_000);
  const thin = (f: Field): Field => (index.length === rows.length ? f : f.kind === "number" ? { ...f, values: Float64Array.from(index, (i) => f.values[i]) } : { ...f, codes: Int32Array.from(index, (i) => f.codes[i]) });
  const fields = fieldsOf(profile, rows).map(thin);
  const dates = profile.datetimeColumns.map((name) => ({ name, t: index.map((i) => timesOf(rows, name)[i]) }));
  const empty = (name: string) => Int32Array.from(index, (i) => (rows[i][name] === null || rows[i][name] === undefined ? 1 : 0));
  const holes = profile.columns.filter((c) => c.missingCount >= 5 && c.count >= 5).slice(0, 12).map((c) => ({ c, is: empty(c.name) }));
  return holes.map(({ c, is }) => {
    const causes: Cause[] = [];
    const goal: Field = { name: "\0gap", kind: "label", codes: is, levels: ["filled", "empty"] };
    const links = fields.filter((f) => f.name !== c.name).flatMap((f) => { const link = linksOf([goal, f], "auto").cells[0]?.[1]; return link && Number.isFinite(link.p) ? [{ f, link }] : []; });
    const ps = holm(links.map((l) => l.link.p));
    links.forEach(({ f, link }, k) => {
      const strength = Math.abs(link.value);
      if (ps[k] >= 0.05 || strength < 0.06) return;
      if (f.kind === "number") {
        const pick = (want: number) => Array.from(f.values).filter((v, i) => is[i] === want && Number.isFinite(v));
        const [e, g] = [pick(1), pick(0)];
        if (e.length > 2) causes.push({ kind: "number", column: f.name, p: ps[k], strength, empty: medianOf(e), filled: medianOf(g) });
      } else {
        const [gaps, all] = [f.levels.map(() => 0), f.levels.map(() => 0)];
        f.codes.forEach((code, i) => { if (code >= 0) { all[code]++; gaps[code] += is[i]; } });
        const at = gaps.map((n, j) => (all[j] >= 5 ? n / all[j] : 0)).reduce((b, v, j, l) => (v > l[b] ? j : b), 0);
        const [others, total] = [gaps.reduce((s, n, j) => s + (j === at ? 0 : n), 0), all.reduce((s, n, j) => s + (j === at ? 0 : n), 0)];
        causes.push({ kind: "label", column: f.name, p: ps[k], strength, level: f.levels[at], share: gaps[at] / all[at], rest: total ? others / total : 0 });
      }
    });
    causes.sort((a, b) => ("strength" in b ? b.strength : 0) - ("strength" in a ? a.strength : 0));
    for (const d of dates) {
      const [mine, every] = [sorted(d.t.filter((t, i) => is[i] && Number.isFinite(t))), sorted(d.t.filter(Number.isFinite))];
      if (mine.length < 5) continue;
      const [from, to] = [quantile(mine, 0.05), quantile(mine, 0.95)];
      const span = (to - from) / (every[every.length - 1] - every[0] || 1);
      // Random gaps would spread over 90% of the time
      if (span < 0.4) causes.unshift({ kind: "time", column: d.name, from, to, share: span });
    }
    for (const o of holes) if (o.c !== c) {
      let both = 0;
      for (let i = 0; i < is.length; i++) both += is[i] & o.is[i];
      const chance = (c.missingCount * o.c.missingCount) / rows.length;
      if (both >= 5 && both > chance * 3) causes.push({ kind: "both", column: o.c.name, rows: both });
    }
    return { column: c.name, missing: c.missingCount, causes: causes.slice(0, 3) };
  }).sort((a, b) => b.missing - a.missing);
}
