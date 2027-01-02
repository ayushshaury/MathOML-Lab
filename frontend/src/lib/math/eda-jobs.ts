/** The slow analyses of EDA Studio. They run in workers, so that the page never freezes. */
import { compareModels, explainModel } from "./eda-models";
import { cutTree, bySize, dbscan, isolation, kmeans, matrixOf, neighbourCurve, pca, silhouette, tsne, ward } from "./eda-patterns";
import { linksOf, meanOf, sampleIndex, type Field } from "./eda-stats";
import { timeReport } from "./eda-time";

/** The most rows each analysis looks at. Comparing every row with every other grows with the square of their number. */
export const MOST = { shape: 20_000, pairs: 1500, tsne: 600, tree: 500 };

const shown = (rows: Float64Array[]) => pca(rows, 3);

export const JOBS = {
  links: linksOf,
  compare: compareModels,
  explain: explainModel,
  time: timeReport,

  /** Principal components, and how unusual each row is */
  shape(fields: Field[], length: number) {
    const index = sampleIndex(length, MOST.shape);
    const m = matrixOf(fields, index);
    if (m.names.length < 2) throw new Error("At least two columns that vary are needed.");
    const p = shown(m.rows);
    return { index, names: m.names, from: m.from, shares: p.shares, loads: p.loads, scores: p.scores, odd: isolation(m.rows), rows: m.rows };
  },

  /** How tight the groups are for each number of groups, to help choose one */
  counts(fields: Field[], length: number) {
    const index = sampleIndex(length, MOST.pairs);
    const { rows } = matrixOf(fields, index);
    return Array.from({ length: Math.min(9, Math.floor(rows.length / 3) - 1) }, (_, i) => {
      const k = i + 2;
      const { group, inertia } = kmeans(rows, k, 4);
      return { k, inertia, silhouette: meanOf(silhouette(rows, group)) };
    });
  },

  clusters(fields: Field[], length: number, method: "kmeans" | "ward" | "dbscan", k: number, radius: number | null) {
    const index = sampleIndex(length, method === "kmeans" ? MOST.shape : method === "ward" ? MOST.tree : MOST.pairs);
    const m = matrixOf(fields, index);
    const { rows } = m;
    if (rows.length < 6) throw new Error("At least 6 rows are needed.");
    const merges = method === "ward" ? ward(rows) : null;
    const near = method === "dbscan" ? neighbourCurve(rows, 5) : null;
    const reach = radius ?? near?.bend ?? 1;
    const group = method === "kmeans" ? bySize(kmeans(rows, k).group) : merges ? cutTree(merges, rows.length, k) : dbscan(rows, reach, 5);
    const groups = Math.max(...group) + 1;
    const few = sampleIndex(rows.length, MOST.pairs);
    const tight = groups > 1 ? silhouette(few.map((i) => rows[i]), few.map((i) => group[i])) : [];
    return {
      index, group, groups, merges, curve: near?.curve ?? null, radius: reach, names: m.names,
      silhouette: few.map((i, j) => ({ group: group[i], value: tight[j] ?? NaN })).filter((s) => s.group >= 0 && Number.isFinite(s.value)),
      // How far each group's average is from the average of all rows, in standard deviations
      profile: Array.from({ length: groups }, (_, g) => {
        const mine = rows.filter((_, i) => group[i] === g);
        return { size: mine.length, means: m.names.map((_, j) => meanOf(mine.map((r) => r[j]))) };
      }),
      scores: shown(rows).scores,
    };
  },

  tsne(fields: Field[], length: number, perplexity: number) {
    const index = sampleIndex(length, MOST.tsne);
    const { rows } = matrixOf(fields, index);
    return { index, at: tsne(rows, shown(rows).scores, perplexity) };
  },
};

export type Jobs = typeof JOBS;
export type JobName = keyof Jobs;
