/** The 3D charts of the builder. */
import { buildDrawableSurfaceGrid } from "@/lib/math/eda-engine";
import { numbersOf } from "@/lib/math/eda-frame";
import { finite, invert, sampleIndex } from "@/lib/math/eda-stats";
import { nice } from "./bits";
import { colorbar, complete, drawn, figure, highest, isGrouped, lowest, nothing, painted, reach, rowText, scaleOf, shells, smoothSurface, type Ask, type Loose, type Spec } from "./chart-kit";
import { fade } from "./plot";

export const CAMERA = { eye: { x: 1.5, y: 1.5, z: 0.95 }, center: { x: 0, y: 0, z: -0.1 }, up: { x: 0, y: 0, z: 1 } };
const LIGHT = { ambient: 0.72, diffuse: 0.55, specular: 0.12, roughness: 0.7, fresnel: 0.1 };

/** The figure, or null when the type belongs to another file */
export function buildSpace(ask: Ask): Spec | null {
  const { rows, cfg, look, xLabel, yLabel, zLabel, base } = ask;
  const rose = look.series[1];
  const title = (text: string) => cfg.customTitle || text;
  const columns = [cfg.xCol, cfg.yCol, cfg.zCol];
  const [x, y, z] = columns.map((c) => numbersOf(rows, c));
  const scale = scaleOf(ask);
  const fixed = (v: Float64Array): Loose => (ask.only ? { range: reach(v) } : {});
  const scene = (more: Loose = {}): Loose => ({ ...base, showlegend: false, scene: { xaxis: { title: xLabel, ...fixed(x) }, yaxis: { title: yLabel, ...fixed(y) }, zaxis: { title: zLabel, ...fixed(z) }, camera: CAMERA, aspectmode: "cube", ...more } });
  const space = (data: Loose[], layout: Loose, text: string, more: Partial<Spec> = {}) => figure(data, layout, title(text), { is3D: true, ...more });

  switch (cfg.chartType) {
    case "scatter3d":
    case "bubble3d":
    case "line3d": {
      const bubble = cfg.chartType === "bubble3d";
      const line = cfg.chartType === "line3d";
      const { at, all } = complete(ask, bubble ? [...columns, cfg.sizeCol] : columns, ask.plain ? 1200 : 4000);
      if (!all) return nothing(ask, "No row has a number in every one of these columns.");
      const size = bubble ? numbersOf(rows, cfg.sizeCol) : null;
      const [s0, s1] = size ? [lowest(finite(size)), highest(finite(size))] : [0, 1];
      const parts = painted(ask, line ? [...at].sort((a, b) => x[a] - x[b]) : at);
      const dots = parts.map((p): Loose => ({
        type: "scatter3d", mode: line ? "lines+markers" : "markers", name: p.name, showlegend: Boolean(p.name), x: p.at.map((i) => x[i]), y: p.at.map((i) => y[i]), z: p.at.map((i) => z[i]), customdata: p.at, text: rowText(ask, p.at, [...columns, ...(bubble ? [cfg.sizeCol] : []), cfg.colorCol]), hovertemplate: "%{text}<extra></extra>",
        marker: { ...p.marker, size: size ? p.at.map((i) => 4 + 22 * Math.sqrt((size[i] - s0) / (s1 - s0 || 1))) : line ? Math.max(cfg.markerSize - 3, 2) : cfg.markerSize * (at.length > 1500 ? 0.55 : 0.75), opacity: bubble ? 0.7 : 0.85, line: { width: 0 } },
        ...(line && { line: { width: 3, color: p.marker.color, ...(Array.isArray(p.marker.color) && { colorscale: p.marker.colorscale, cmin: p.marker.cmin, cmax: p.marker.cmax }) } }),
        // Each dot again on the walls, which shows its place along every pair of axes
        ...(cfg.shadows && !line && { projection: Object.fromEntries(["x", "y", "z"].map((a) => [a, { show: true, opacity: 0.12, scale: 0.55 }])) }),
      }));
      const plane = cfg.chartType === "scatter3d" && cfg.trend !== "none" ? planeOf(ask) : null;
      return space([...dots, ...(plane ? [{ type: "surface", x: plane.x, y: plane.y, z: plane.z, opacity: 0.22, showscale: false, colorscale: [[0, rose], [1, rose]], lighting: LIGHT, contours: { x: { highlight: false }, y: { highlight: false }, z: { highlight: false } }, hoverinfo: "skip" }] : [])], { ...scene(), showlegend: isGrouped(ask) }, line ? `${zLabel} along ${xLabel} and ${yLabel}` : `${xLabel}, ${yLabel} and ${zLabel}`, {
        note: [plane && `Plane: ${zLabel} = ${nice(plane.b[0], 3)} ${plane.b[1] < 0 ? "−" : "+"} ${nice(Math.abs(plane.b[1]), 3)} × ${xLabel} ${plane.b[2] < 0 ? "−" : "+"} ${nice(Math.abs(plane.b[2]), 3)} × ${yLabel}, R² ${plane.r2.toFixed(2)}`, bubble && `Volume shows ${cfg.sizeCol}, ${nice(s0, 3)} to ${nice(s1, 3)}`, ask.only ? `${at.length.toLocaleString("en")} rows` : drawn(at, all)].filter(Boolean).join(". "),
      });
    }

    case "surface": {
      const { at, all } = complete(ask, columns, 6000);
      if (at.length < 9) return nothing(ask, "At least nine rows with all three numbers are needed.");
      const [px, py, pz] = [at.map((i) => x[i]), at.map((i) => y[i]), at.map((i) => z[i])];
      const [wide, tall] = [new Set(px).size, new Set(py).size];
      if (wide < 3 || tall < 3) return nothing(ask, `${wide < 3 ? xLabel : yLabel} has too few different values to form a surface. Choose another column, or a 3D scatter.`);
      // Rows on a grid are drawn as they are; anywhere else each place gets the average of the rows around it
      const grid = wide <= 80 && tall <= 80 && wide * tall <= at.length * 1.4 ? buildDrawableSurfaceGrid(at.map((i) => rows[i]), cfg.xCol, cfg.yCol, cfg.zCol) : null;
      const s = grid?.drawable ? { x: grid.xCenters, y: grid.yCenters, z: grid.zMatrix, open: 1 - grid.coveragePct / 100 } : smoothSurface(px, py, pz, cfg.kdeBandwidth);
      return space([{ type: "surface", x: s.x, y: s.y, z: s.z, colorscale: scale, connectgaps: false, colorbar: colorbar(look, zLabel), lighting: LIGHT, contours: { z: { show: true, usecolormap: true, width: 1.5, project: { z: true } } }, hovertemplate: `${xLabel} %{x:.4g}<br>${yLabel} %{y:.4g}<br>mean ${zLabel} %{z:.4g}<extra></extra>` }], scene(), `Mean ${zLabel} over ${xLabel} and ${yLabel}`, { note: `${grid?.drawable ? `${s.x.length} × ${s.y.length} places, as in the table` : `The average of the rows around each place, from ${drawn(at, all).replace(" drawn", "")}`}${s.open > 0.01 ? ". Places with hardly any rows stay open" : ""}` });
    }

    case "mesh3d": {
      const { at, all } = complete(ask, columns, 1500);
      if (at.length < 4) return nothing(ask, "At least four rows with all three numbers are needed.");
      const [px, py, pz] = [at.map((i) => x[i]), at.map((i) => y[i]), at.map((i) => z[i])];
      const hull = cfg.skin === "hull";
      return space([
        { type: "mesh3d", x: px, y: py, z: pz, intensity: pz, colorscale: scale, colorbar: colorbar(look, zLabel), opacity: hull ? 0.35 : 0.9, alphahull: hull ? 0 : -1, flatshading: true, lighting: LIGHT, hoverinfo: "skip" },
        { type: "scatter3d", mode: "markers", x: px, y: py, z: pz, customdata: at, text: rowText(ask, at, columns), hovertemplate: "%{text}<extra></extra>", marker: { size: Math.max(cfg.markerSize - 3, 2), color: fade(look.ink.strong, 0.65) } },
      ], scene(), hull ? `The space that ${xLabel}, ${yLabel} and ${zLabel} fill` : `${zLabel} over ${xLabel} and ${yLabel}`, { note: `${hull ? "The tightest skin around all rows" : "Triangles join each row to its neighbours"}. ${drawn(at, all)}` });
    }

    case "volume":
    case "isosurface": {
      const v = numbersOf(rows, cfg.sizeCol);
      const { at } = complete(ask, [...columns, cfg.sizeCol], Infinity);
      if (at.length < 27) return nothing(ask, "At least 27 rows with all four numbers are needed.");
      const own = [x, y, z].map((c) => [...new Set(at.map((i) => c[i]))].sort((a, b) => a - b));
      const cells = own[0].length * own[1].length * own[2].length;
      // A regular grid is drawn as it is. Around scattered rows, each place shows their average, near ones counting more.
      const lattice = own.every((u) => u.length >= 3) && cells <= 12_000 && at.length >= cells * 0.7;
      const SIDE = 16;
      const some = lattice ? at : sampleIndex(at.length, 8000).map((k) => at[k]);
      const axes = lattice ? own : own.map((u) => Array.from({ length: SIDE }, (_, k) => u[0] + (k / (SIDE - 1)) * (u[u.length - 1] - u[0])));
      const [n0, n1, n2] = axes.map((a) => a.length);
      const [sum, count] = [new Float64Array(n0 * n1 * n2), new Float64Array(n0 * n1 * n2)];
      if (lattice) {
        const spot = own.map((a) => new Map(a.map((q, k) => [q, k])));
        for (const i of some) { const k = (spot[0].get(x[i])! * n1 + spot[1].get(y[i])!) * n2 + spot[2].get(z[i])!; sum[k] += v[i]; count[k]++; }
      } else {
        const near = axes.map((a, d) => { const c = some.map((i) => [x, y, z][d][i]); const m = c.reduce((s, q) => s + q, 0) / c.length; const h = 0.4 * Math.sqrt(c.reduce((s, q) => s + (q - m) ** 2, 0) / (c.length - 1)) || 1; return a.map((q) => Float64Array.from(c, (p) => Math.exp(-0.5 * ((q - p) / h) ** 2))); });
        const pair = new Float64Array(some.length);
        for (let a = 0, k = 0; a < n0; a++) for (let b = 0; b < n1; b++) {
          for (let i = 0; i < pair.length; i++) pair[i] = near[0][a][i] * near[1][b][i];
          for (let c = 0; c < n2; c++, k++) for (let i = 0; i < pair.length; i++) { const w = pair[i] * near[2][c][i]; count[k] += w; sum[k] += w * v[some[i]]; }
        }
      }
      const value = Array.from(sum, (s, k) => (count[k] >= (lattice ? 1 : 1.2) ? s / count[k] : NaN));
      const known = finite(value);
      const [lo, hi] = [lowest(known), highest(known)];
      const full = known.length / value.length;
      const place = (d: number) => value.map((_, k) => axes[d][d === 0 ? Math.floor(k / (n1 * n2)) : d === 1 ? Math.floor(k / n2) % n1 : k % n2]);
      const solid = cfg.chartType === "volume";
      // The palest colours turn grey when they are laid over each other
      const strong = cfg.colorScale === "Blue" ? look.more.slice(2).map((c, i, all) => [i / (all.length - 1), c]) : scale;
      const [isomin, isomax] = [lo + (hi - lo) * 0.12, hi - (hi - lo) * 0.04];
      const many = solid ? 11 : 5;
      const look3D = { colorscale: strong, colorbar: colorbar(look, cfg.sizeCol), lighting: LIGHT };
      const body = full === 1
        ? { type: cfg.chartType, x: place(0), y: place(1), z: place(2), value, isomin, isomax, opacity: solid ? 0.16 : 0.5, surface: { count: solid ? 17 : 5 }, ...look3D, caps: { x: { show: false }, y: { show: false }, z: { show: false } }, hovertemplate: `${cfg.sizeCol} %{value:.4g}<extra></extra>` }
        : { type: "mesh3d", ...shells(axes, value, Array.from({ length: many }, (_, k) => isomin + (k / (many - 1)) * (isomax - isomin))), cmin: isomin, cmax: isomax, opacity: solid ? 0.2 : 0.45, ...look3D, hovertemplate: `${cfg.sizeCol} %{intensity:.4g}<extra></extra>` };
      if ("i" in body && !body.i.length) return nothing(ask, "The rows lie too far apart to fill a space. Try 3D bubble.");
      return space([body], scene(), solid ? `${cfg.sizeCol} through space` : `Shells of equal ${cfg.sizeCol}`, {
        note: `From ${nice(lo, 3)} to ${nice(hi, 3)} on ${n0} × ${n1} × ${n2} places`, warning: lattice ? undefined : `The rows do not form a grid, so each place shows the average of the rows around it. ${Math.round((1 - full) * 100)}% of the places have too few rows and stay open.`,
      });
    }

    case "cone":
    case "streamtube": {
      const flow = [cfg.uCol, cfg.vCol, cfg.wCol];
      const [u, v, w] = flow.map((c) => numbersOf(rows, c));
      const tube = cfg.chartType === "streamtube";
      let { at } = complete(ask, [...columns, ...flow], tube ? Infinity : 1200);
      if (at.length < 8) return nothing(ask, "At least 8 rows with a place and a direction are needed.");
      const own = [x, y, z].map((c) => [...new Set(at.map((i) => c[i]))]);
      const speed = at.map((i) => Math.hypot(u[i], v[i], w[i]));
      if (tube) {
        if (own.some((q) => q.length < 2) || own[0].length * own[1].length * own[2].length !== at.length) return nothing(ask, "Tubes need one row for every place on a grid. For scattered places, use 3D cones.");
        at = [...at].sort((a, b) => x[a] - x[b] || y[a] - y[b] || z[a] - z[b]);
      }
      const arrows = { x: at.map((i) => x[i]), y: at.map((i) => y[i]), z: at.map((i) => z[i]), u: at.map((i) => u[i]), v: at.map((i) => v[i]), w: at.map((i) => w[i]), colorscale: scale, colorbar: colorbar(look, "Speed"), lighting: LIGHT };
      // True proportions, unless one side is so long that the others would vanish
      const sides = own.map((c) => highest(c) - lowest(c)).filter((q) => q > 0);
      const alike = highest(sides) <= 4 * lowest(sides);
      // Tubes start from places spread through the whole grid
      const starts = tube ? sampleIndex(at.length, 64, 3).map((k) => at[k]) : [];
      return space([tube
        ? { type: "streamtube", ...arrows, starts: { x: starts.map((i) => x[i]), y: starts.map((i) => y[i]), z: starts.map((i) => z[i]) }, sizeref: 0.6, maxdisplayed: 3000, hovertemplate: "speed %{norm:.3g}<extra></extra>" }
        : { type: "cone", ...arrows, sizemode: "scaled", sizeref: 1.1, anchor: "tail", hovertemplate: "speed %{norm:.3g}<br>%{u:.3g}, %{v:.3g}, %{w:.3g}<extra></extra>" }], scene({ aspectmode: alike ? "data" : "cube" }), tube ? "Paths through the flow" : "Direction and speed", { note: `Speed from ${nice(lowest(speed), 2)} to ${nice(highest(speed), 2)} at ${at.length.toLocaleString("en")} places` });
    }

    default: return null;
  }

  /** The flat plane of least squares through all rows */
  function planeOf(a: Ask): { x: number[]; y: number[]; z: number[][]; b: number[]; r2: number } | null {
    const at = complete({ ...a, only: null }, columns, 50_000).at;
    const X = at.map((i) => [1, x[i], y[i]]);
    const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => X.reduce((s, r) => s + r[i] * r[j], 0)));
    // Columns of very different size are brought to one scale before the matrix is turned round
    const d = m.map((r, i) => Math.sqrt(r[i]) || 1);
    const back = invert(m.map((r, i) => r.map((q, j) => q / (d[i] * d[j]))));
    if (!back || at.length < 4) return null;
    const t = [0, 1, 2].map((i) => X.reduce((s, r, k) => s + r[i] * z[at[k]], 0) / d[i]);
    const b = back.map((r, i) => r.reduce((s, q, j) => s + q * t[j], 0) / d[i]);
    const mean = at.reduce((s, i) => s + z[i], 0) / at.length;
    const [left, total] = at.reduce(([l, q], i, k) => [l + (z[i] - b[0] - b[1] * X[k][1] - b[2] * X[k][2]) ** 2, q + (z[i] - mean) ** 2], [0, 0]);
    const [gx, gy] = [x, y].map((c) => [lowest(at.map((i) => c[i])), highest(at.map((i) => c[i]))]);
    return { x: gx, y: gy, z: gy.map((q) => gx.map((p) => b[0] + b[1] * p + b[2] * q)), b, r2: total > 0 ? 1 - left / total : 0 };
  }
}
