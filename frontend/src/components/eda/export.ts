/** Everything that leaves the studio as code or data */
import type { DataRow, DatasetProfile } from "@/lib/math/eda-engine";
import { pandasFor, type Done, type Table } from "@/lib/math/eda-recipe";
import { pandasDates } from "@/lib/math/eda-time";
import { stepOf } from "./chart-kit";
import { formOf, nearBy, nearRows, NONE, type PlotlyChartConfig } from "./charts";
import { lineStep } from "./more-charts";

const q = (s: string) => JSON.stringify(s);
export const fileName = (name: string) => name.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "") || "data";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HIST = { mean: "avg", sum: "sum", count: "count", min: "min", max: "max" } as const;

/** The same chart in Python. `df` is the prepared table, and `near` the same without far-off rows, if the chart leaves them out. */
export function chartPython(c: PlotlyChartConfig, now: { rows: DataRow[]; profile: DatasetProfile }): string[] {
  const code = figurePython(c, now);
  if (!c.trim || !nearRows(now.rows, c)) return code;
  const columns = `df[[${[...new Set(nearBy(c))].map(q).join(", ")}]]`;
  const first = code.findLastIndex((l) => /^(import|from) /.test(l)) + 1;
  return [
    ...code.slice(0, first), "# without the rows that lie far from all others", `numbers = ${columns}`, "low, high = numbers.quantile(0.25), numbers.quantile(0.75)", 'reach = 4 * (high - low).replace(0, float("inf"))',
    "near = df[~((numbers < low - reach) | (numbers > high + reach)).any(axis=1)]",
    ...code.slice(first).map((l) => (l.startsWith("#") ? l : l.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\bdf\b/g, (m) => (m === "df" ? "near" : m)))),
  ];
}

/** Plotly for most, matplotlib where Plotly has no such type */
function figurePython(c: PlotlyChartConfig, { rows, profile }: { rows: DataRow[]; profile: DatasetProfile }): string[] {
  const [x, y, z, size, color] = [c.xCol, c.yCol, c.zCol, c.sizeCol, c.colorCol].map(q);
  const has = c.colorCol !== NONE;
  const paint = has ? `, color=${color}` : "";
  const many = `[${c.multiCols.map(q).join(", ")}]`;
  const count = c.aggMethod === "count";
  const value = count ? '"rows"' : y;
  const split = has && c.colorCol !== c.xCol;
  const by = split ? [x, color] : [x];
  const grouped = (keys: string[]) => `table = df.groupby([${keys.join(", ")}], as_index=False)${count ? '.size().rename(columns={"size": "rows"})' : `[${y}].${c.aggMethod}()`}`;
  const totals = `totals = ${count ? `df[${x}].value_counts()` : `df.groupby(${x})[${y}].sum().sort_values(ascending=False)`}`;
  const logs = `${c.logX ? ", log_x=True" : ""}${c.logY ? ", log_y=True" : ""}`;
  const px = (call: string, before: string[] = [], after: string[] = []) => ["import plotly.express as px", ...before, `fig = px.${call}`, ...after, "fig.show()"];
  const go = (...lines: string[]) => ["import plotly.graph_objects as go", ...lines, "fig.show()"];
  const plt = (...lines: string[]) => ["import matplotlib.pyplot as plt", ...lines, "plt.show()"];
  const xyz = `x=df[${x}], y=df[${y}], z=df[${z}]`;
  const flow = `u=df[${q(c.uCol)}], v=df[${q(c.vCol)}], w=df[${q(c.wCol)}]`;
  // A chart that plays needs its rows in order, and dates gathered by month
  const play = c.playCol !== NONE ? { before: [`when = df[${q(c.playCol)}]`, 'if not pd.api.types.is_numeric_dtype(when) and pd.to_datetime(when, errors="coerce").notna().mean() > 0.9:', '    when = pd.to_datetime(when).dt.to_period("M").astype(str)', 'frames = df.assign(frame=when).dropna(subset=["frame"]).sort_values("frame")'], df: "frames", arg: ', animation_frame="frame"' } : { before: [], df: "df", arg: "" };
  const trend = c.trend === "none" || c.trend === "curve" ? "" : `, trendline="${c.trend === "local" ? "lowess" : "ols"}"${has && !c.perGroup ? ', trendline_scope="overall"' : ""}${c.trend === "line" && (c.logX || c.logY) ? `, trendline_options=dict(log_x=${c.logX ? "True" : "False"}, log_y=${c.logY ? "True" : "False"})` : ""}`;
  const parabola = c.trend === "curve" ? [`d = df[[${x}, ${y}]].dropna()`, `line = np.linspace(d[${x}].min(), d[${x}].max(), 100)`, `fig.add_scatter(x=line, y=np.polyval(np.polyfit(d[${x}], d[${y}], 2), line), mode="lines", name="Parabola")`] : [];
  const numpy = parabola.length ? ["import numpy as np"] : [];
  const note = trend ? ["# the trend line needs the statsmodels package"] : [];

  switch (c.chartType) {
    case "histogram": return px(`histogram(df, x=${x}${paint}, nbins=${c.bins}${has ? ', barmode="overlay"' : ""}${c.unit === "share" ? ', histnorm="probability"' : c.unit === "density" ? ', histnorm="probability density"' : ""}, marginal="box")`);
    case "kde": return px(`line(curves, labels={"index": ${x}, "value": "Density"})`, ["import numpy as np", "from scipy.stats import gaussian_kde", `at = np.linspace(df[${x}].min(), df[${x}].max(), 200)`, `curves = pd.DataFrame({${has ? `str(name): gaussian_kde(g)(at) for name, g in df.dropna(subset=[${x}]).groupby(${color})[${x}] if g.nunique() > 2` : `${x}: gaussian_kde(df[${x}].dropna())(at)`}}, index=at)`]);
    case "ecdf": return px(`ecdf(df, x=${x}${paint})`);
    case "box": case "violin": case "strip": return px(`${c.chartType}(df, y=${x}${has ? `, x=${color}` : ""}${paint}${c.logX ? ", log_y=True" : ""})`);
    case "raincloud": return px(`violin(df, x=${x}, y=${color}${paint}, orientation="h", box=True, points="all")`, [], ['fig.update_traces(side="positive", width=1.2, pointpos=-0.3, jitter=0.25, marker_size=3)']);
    case "ridgeline": return px(`violin(df, x=${x}, y=${color}${paint}, orientation="h")`, [], ['fig.update_traces(side="positive", width=2.5, points=False)']);
    case "qq": return px(`scatter(x=at, y=values, labels={"x": "Normal quantile", "y": ${x}})`, ["from scipy import stats", `(at, values), (slope, start, r) = stats.probplot(df[${x}].dropna())`], ['fig.add_scatter(x=at, y=slope * at + start, mode="lines", name="Normal")']);
    case "scatter": return px(`scatter(${play.df}, x=${x}, y=${y}${paint}${trend}${logs}${play.arg})`, [...note, ...numpy, ...play.before], parabola);
    case "bubble": return px(`scatter(${play.df}.dropna(subset=[${size}]), x=${x}, y=${y}, size=${size}${paint}${trend}${logs}${play.arg})`, [...note, ...numpy, ...play.before], parabola);
    case "joint": return px(`scatter(df, x=${x}, y=${y}, marginal_x="histogram", marginal_y="histogram")`, [], [`fig.add_histogram2dcontour(x=df[${x}], y=df[${y}], contours_coloring="none", showscale=False)`]);
    case "hexbin": return plt(`df.plot.hexbin(x=${x}, y=${y}, gridsize=${c.bins}, mincnt=1, cmap="viridis")`);
    case "density_contour": return px(`density_contour(df, x=${x}, y=${y})`, [], ['fig.update_traces(contours_coloring="fill")']);
    case "facets": return px(`scatter(df, x=${x}, y=${y}, facet_col=${color}, facet_col_wrap=3, trendline="ols")`, ["# the trend line needs the statsmodels package"]);
    case "heatmap": return c.aggMethod === "median" ? px('imshow(table, text_auto=".3s")', [`table = df.pivot_table(index=${y}, columns=${x}, values=${z}, aggfunc="median")`]) : px(`density_heatmap(df, x=${x}, y=${y}${count ? "" : `, z=${z}`}, histfunc="${HIST[c.aggMethod]}", text_auto=".3s")`);
    case "bar": return px(`bar(table, x=${x}, y=${value}${split ? `${paint}, barmode="group"` : ""})`, [grouped(by)]);
    case "dumbbell": return px(`scatter(table, x=${value}, y=${x}${paint})`, [grouped([x, color])], [`for name, g in table.groupby(${x}):`, `    fig.add_scatter(x=[g[${value}].min(), g[${value}].max()], y=[name, name], mode="lines", line_color="lightgrey", showlegend=False)`]);
    case "pareto": return px(`bar(x=share.index.astype(str), y=share, labels={"x": ${x}, "y": "Share"})`, [totals, "share = totals / totals.sum()"], ['fig.add_scatter(x=share.index.astype(str), y=share.cumsum(), mode="lines+markers", name="Running share")']);
    case "stacked": return px(`histogram(df, x=${x}${paint}, barnorm="percent")`);
    case "mosaic": return plt("from statsmodels.graphics.mosaicplot import mosaic", `mosaic(df.dropna(subset=[${x}, ${color}]), [${x}, ${color}])`);
    case "radar": return px(`line_polar(table.reset_index().melt(id_vars=${color}), r="value", theta="variable"${paint}, line_close=True)`, [`numbers = ${many}`, "low, high = df[numbers].quantile(0.05), df[numbers].quantile(0.95)", `table = (df.groupby(${color})[numbers].mean() - low) / (high - low)`]);
    case "treemap": case "sunburst": return px(`${c.chartType}(table, path=${many}, values=${value})`, [grouped(c.multiCols.map(q))]);
    case "sankey": return go(`stages = ${many}`, "nodes = [(s, v) for s in stages for v in df[s].dropna().unique()]", 'flows = pd.concat([df.groupby([a, b]).size().rename("rows").reset_index().set_axis(["a", "b", "rows"], axis=1).assign(A=a, B=b) for a, b in zip(stages, stages[1:])])', "fig = go.Figure(go.Sankey(", "    node=dict(label=[str(v) for _, v in nodes]),", '    link=dict(source=[nodes.index(k) for k in zip(flows["A"], flows["a"])], target=[nodes.index(k) for k in zip(flows["B"], flows["b"])], value=flows["rows"]),', "))");
    case "parcats": return px(`parallel_categories(df, dimensions=${many})`);
    case "waterfall": return go(`totals = df.groupby(${x})[${y}].sum().sort_values(ascending=False)`, 'fig = go.Figure(go.Waterfall(x=[*totals.index.astype(str), "Total"], y=[*totals, 0], measure=["relative"] * len(totals) + ["total"]))');
    case "donut": case "pie": return px(`pie(df, names=${x}${count ? "" : `, values=${y}`}${c.chartType === "donut" ? ", hole=0.5" : ""})`);
    case "line": case "area": {
      const per = lineStep(rows, profile, c);
      const wide = per ? 0 : stepOf(profile, c.xCol);
      const [key, place] = per ? [`pd.Grouper(key="when", freq="${{ hour: "h", day: "D", week: "W-MON", month: "MS", quarter: "QS", year: "YS" }[per]}"${per === "week" ? ', label="left", closed="left"' : ""})`, `when=pd.to_datetime(df[${x}])`] : [q(c.xCol), wide ? `**{${x}: (df[${x}] // ${wide} + 0.5) * ${wide}}` : ""];
      const gather = place ? `table = df.assign(${place}).groupby([${key}${split ? `, ${color}` : ""}])${count ? '.size().rename("rows")' : `[${y}].${c.aggMethod}()`}.reset_index()` : grouped(by);
      return px(`${c.chartType}(table, x=${per ? '"when"' : x}, y=${value}${split ? paint : ""}${c.logY && c.chartType === "line" ? ", log_y=True" : ""})`, [gather]);
    }
    case "range": return go(`parts = df.assign(when=pd.to_datetime(df[${x}])).groupby(pd.Grouper(key="when", freq="W"))[${y}].quantile([0.05, 0.25, 0.5, 0.75, 0.95]).unstack()`, "fig = go.Figure()", "for low, high in [(0.05, 0.95), (0.25, 0.75)]:", "    fig.add_scatter(x=parts.index, y=parts[high], line_width=0, showlegend=False)", '    fig.add_scatter(x=parts.index, y=parts[low], line_width=0, fill="tonexty", name=f"{low:.0%} to {high:.0%}")', 'fig.add_scatter(x=parts.index, y=parts[0.5], name="Median")');
    case "rose": {
      const [of, names] = c.cycle === "weekday" ? ["when.dt.day_name()", `[${DAYS.map(q).join(", ")}]`] : c.cycle === "month" ? ["when.dt.month", "range(1, 13)"] : ["when.dt.hour", "range(24)"];
      return px("bar_polar(r=table, theta=table.index.astype(str))", [`when = pd.to_datetime(df[${x}])`, `table = df.groupby(${of})${count ? ".size()" : `[${y}].${c.aggMethod}()`}.reindex(${names})`]);
    }
    case "calendar": return px('imshow(table, labels=dict(x="Week", y="Weekday"))', [`day = df.groupby(pd.to_datetime(df[${x}]).dt.normalize())${count ? ".size()" : `[${y}].${c.aggMethod}()`}.asfreq("D").tail(371)`, 'table = pd.DataFrame({"week": day.index.to_period("W").start_time, "weekday": day.index.dayofweek, "value": day.values}).pivot(index="weekday", columns="week", values="value")', `table.index = ${JSON.stringify(DAYS.map((d) => d.slice(0, 3))).replace(/,/g, ", ")}`]);
    case "correlation_heatmap": return px(`imshow(df.corr(numeric_only=True, method=${q(c.corrMethod)}), zmin=-1, zmax=1, color_continuous_scale="RdBu", text_auto=".2f")`);
    case "pairplot": return px(`scatter_matrix(df, dimensions=${many}${paint})`);
    case "parcoords": return px(`parallel_coordinates(df.dropna(subset=${many}), dimensions=${many})`);
    case "missing": return px('bar(empty, orientation="h", labels={"value": "Empty cells, %", "index": ""})', ["empty = (df.isna().mean() * 100).sort_values()"]);
    case "scatter3d": return px(`scatter_3d(${play.df}, x=${x}, y=${y}, z=${z}${paint}${play.arg})`, [...(c.trend !== "none" ? ["import numpy as np"] : []), ...play.before], c.trend === "none" ? [] : [`d = df[[${x}, ${y}, ${z}]].dropna()`, `b = np.linalg.lstsq(np.c_[np.ones(len(d)), d[${x}], d[${y}]], d[${z}], rcond=None)[0]`, `gx, gy = np.meshgrid(np.linspace(d[${x}].min(), d[${x}].max(), 2), np.linspace(d[${y}].min(), d[${y}].max(), 2))`, "fig.add_surface(x=gx[0], y=gy[:, 0], z=b[0] + b[1] * gx + b[2] * gy, opacity=0.4, showscale=False)"]);
    case "bubble3d": return px(`scatter_3d(${play.df}.dropna(subset=[${size}]), x=${x}, y=${y}, z=${z}, size=${size}${paint}${play.arg})`, play.before);
    case "line3d": return px(`line_3d(df.sort_values(${x}), x=${x}, y=${y}, z=${z}${paint})`);
    case "density3d": return go("import numpy as np", "from scipy.stats import gaussian_kde", `d = df[[${x}, ${y}]].dropna()`, `gx, gy = np.linspace(d[${x}].min(), d[${x}].max(), 60), np.linspace(d[${y}].min(), d[${y}].max(), 60)`, "crowd = gaussian_kde(d.T)(np.vstack([m.ravel() for m in np.meshgrid(gx, gy)])).reshape(60, 60)", "fig = go.Figure(go.Surface(x=gx, y=gy, z=crowd))");
    case "surface": return go("import numpy as np", `d = df[[${x}, ${y}, ${z}]].dropna()`, `gx, gy = np.linspace(d[${x}].min(), d[${x}].max(), 50), np.linspace(d[${y}].min(), d[${y}].max(), 50)`, "# the average of the rows around each place, near ones counting more", `near_x = np.exp(-0.5 * ((gx[:, None] - d[${x}].values) / (0.3 * d[${x}].std())) ** 2)`, `near_y = np.exp(-0.5 * ((gy[:, None] - d[${y}].values) / (0.3 * d[${y}].std())) ** 2)`, "crowd = near_y @ near_x.T", `height = np.where(crowd > 1.2, (near_y * d[${z}].values) @ near_x.T / crowd, np.nan)`, "fig = go.Figure(go.Surface(x=gx, y=gy, z=height))");
    case "mesh3d": return go(`fig = go.Figure(go.Mesh3d(${xyz}, alphahull=${c.skin === "hull" ? 0 : -1}, opacity=0.5))`);
    case "volume":
    case "isosurface": return go("import numpy as np", `columns = [${x}, ${y}, ${z}]`, `d = df[list(dict.fromkeys([*columns, ${size}]))].dropna()`, "places = d[columns].nunique()",
      "if places.min() >= 3 and places.prod() == len(d):  # one row for every place on a grid", `    fig = go.Figure(go.${c.chartType === "volume" ? "Volume" : "Isosurface"}(x=d[${x}], y=d[${y}], z=d[${z}], value=d[${size}], opacity=${c.chartType === "volume" ? "0.16, surface_count=17" : "0.5, surface_count=5"}, caps=dict(x_show=False, y_show=False, z_show=False)))`,
      "else:  # the average around each place, near rows counting more. Needs: pip install scikit-image", "    from skimage.measure import marching_cubes", "    grid = [np.linspace(d[c].min(), d[c].max(), 16) for c in columns]",
      "    close = [np.exp(-0.5 * ((g[:, None] - d[c].values) / (0.4 * d[c].std())) ** 2) for g, c in zip(grid, columns)]", "    pairs = close[0][:, None] * close[1]", `    crowd, total = pairs @ close[2].T, (pairs * d[${size}].values) @ close[2].T`,
      "    enough = crowd >= 1.2", "    whole = np.zeros_like(enough)  # boxes with enough rows at all eight corners", "    whole[1:, 1:, 1:] = np.lib.stride_tricks.sliding_window_view(enough, (2, 2, 2)).all(axis=(3, 4, 5))", "    value = total / np.maximum(crowd, 1e-9)", "    low, high = value[enough].min(), value[enough].max()", "    fig = go.Figure()", `    for level in np.linspace(low + 0.12 * (high - low), high - 0.04 * (high - low), ${c.chartType === "volume" ? 11 : 5}):`,
      "        try:", "            points, faces, *_ = marching_cubes(value, level, mask=whole)", "        except (ValueError, RuntimeError):  # no place has this value", "            continue", "        px, py, pz = [g[0] + p * (g[1] - g[0]) for g, p in zip(grid, points.T)]",
      `        fig.add_mesh3d(x=px, y=py, z=pz, i=faces[:, 0], j=faces[:, 1], k=faces[:, 2], intensity=np.full(len(px), level), cmin=low, cmax=high, colorscale="Blues", showscale=not fig.data, opacity=${c.chartType === "volume" ? 0.2 : 0.45})`);
    case "cone": return go(`fig = go.Figure(go.Cone(${xyz}, ${flow}))`);
    case "streamtube": return go(`fig = go.Figure(go.Streamtube(${xyz}, ${flow}))`);
  }
}

/** Code for each step that worked, with its description */
function cells(original: Table, done: Done[]): { text: string; code: string[] }[] {
  return done.flatMap((d, i) => (d.error ? [] : [{ text: d.description, code: pandasFor(d.step.action, i ? done[i - 1].table.headers : original.headers) }]));
}

/** Dates such as 03/04/2024, which pandas would read in the American order */
const dateLines = (original: Table): string[] => original.headers.flatMap((h) => { const how = pandasDates(original.rows.map((r) => r[h])); return how ? [`df[${q(h)}] = pd.to_datetime(df[${q(h)}], ${how}, errors="coerce")`] : []; });

export function pythonScript(name: string, original: Table, done: Done[]): string {
  const steps = cells(original, done);
  // Imports go to the top, each once
  const imports = new Set(["import numpy as np", "import pandas as pd", ...steps.flatMap((s) => s.code.filter((l) => /^(import|from) /.test(l)))]);
  return [
    `"""Prepares ${name.replace(/"/g, "'")}. Made with MathOML EDA Studio."""`, ...imports, "", `df = pd.read_csv(${q(`${fileName(name)}_original.csv`)})`, ...dateLines(original), "",
    ...steps.flatMap((s, i) => [`# ${i + 1}. ${s.text}`, ...s.code.filter((l) => !/^(import|from) /.test(l)), ""]),
    "print(df.describe(include='all').T)", `df.to_csv(${q(`${fileName(name)}_prepared.csv`)}, index=False)`, "",
  ].join("\n");
}

export function notebook(name: string, original: Table, done: Done[], charts: PlotlyChartConfig[], now: { rows: DataRow[]; profile: DatasetProfile }): string {
  const lines = (t: string[]) => t.map((l, i) => (i < t.length - 1 ? `${l}\n` : l));
  const md = (...t: string[]) => ({ cell_type: "markdown", metadata: {}, source: lines(t) });
  const code = (...t: string[]) => ({ cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: lines(t) });
  const all = [
    md(`# ${name}`, "", "Made with MathOML EDA Studio. Every step taken there is repeated below.", "", `Put \`${fileName(name)}_original.csv\` next to this notebook. It is in the Export menu of the studio under **Original data**.`),
    code("import numpy as np", "import pandas as pd", "", `df = pd.read_csv("${fileName(name)}_original.csv")`, ...dateLines(original), "df.head()"),
    md("## First look"), code("df.info()"), code("df.describe(include='all').T"), code("df.isna().mean().sort_values(ascending=False).head(15)"),
    ...(done.length ? [md("## Preparation")] : []),
    ...cells(original, done).flatMap((s, i) => [md(`**${i + 1}.** ${s.text}`), code(...s.code)]),
    ...(done.length ? [code("df.head()")] : []),
    md("## Relationships"), code("df.corr(numeric_only=True).style.background_gradient(cmap='RdBu', vmin=-1, vmax=1).format('{:.2f}')"),
    md("## Charts"),
    ...charts.flatMap((c) => [md(`### ${formOf(c.chartType).label}`), code(...chartPython(c, now))]),
  ];
  return JSON.stringify({ cells: all, metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" }, language_info: { name: "python" } }, nbformat: 4, nbformat_minor: 4 }, null, 1);
}

/** An array of records, or an object of columns, as rows */
export function rowsFromJson(text: string): Record<string, unknown>[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    // One record on each line is common too
    try {
      data = text.trim().split(/\r?\n/).map((l) => JSON.parse(l) as unknown);
    } catch {
      throw new Error("This file is not valid JSON.");
    }
  }
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const parts = Object.entries(data as Record<string, unknown>);
    const columns = parts.length > 0 && parts.every(([, v]) => Array.isArray(v) && !(v as unknown[]).some((x) => x && typeof x === "object"));
    if (columns) data = (parts[0][1] as unknown[]).map((_, i) => Object.fromEntries(parts.map(([k, v]) => [k, (v as unknown[])[i]])));
    else data = parts.find(([, v]) => Array.isArray(v))?.[1];
  }
  if (!Array.isArray(data) || !data.length || data.some((r) => !r || typeof r !== "object" || Array.isArray(r))) throw new Error("The JSON must be a list of records, such as [{\"a\": 1}, {\"a\": 2}].");
  // Nested records become columns such as address.city
  const flat = (r: object, into: Record<string, unknown> = {}, path = ""): Record<string, unknown> => {
    for (const [k, v] of Object.entries(r)) {
      if (v && typeof v === "object" && !Array.isArray(v)) flat(v as object, into, `${path}${k}.`);
      else into[path + k] = Array.isArray(v) ? JSON.stringify(v) : v;
    }
    return into;
  };
  return data.map((r) => flat(r as object));
}

export const asJson = (rows: DataRow[], headers: string[]) => JSON.stringify(rows.map((r) => Object.fromEntries(headers.map((h) => [h, r[h] ?? null]))), null, 1);
