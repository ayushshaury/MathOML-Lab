"use client";

import { useMemo, useState } from "react";
import { useSize } from "@/components/surface/charts";
import { Segments } from "@/components/surface/parts";
import { fieldsOf, labelsOf, numbersOf } from "@/lib/math/eda-frame";
import { chiSquare, correlationRange, finite, lineFit, lowess, paired, sampleIndex, type Link, type LinkMode, type Links } from "@/lib/math/eda-stats";
import { shortNames } from "@/lib/report/names";
import { cn } from "@/lib/utils";
import { EMPTY, many, nice, pText, Slide, useJob, Waiting, type Work } from "./bits";
import { rainSpec } from "./more-charts";
import { Key } from "./overview";
import { along, Card, cellAxes, fade, onCells, Plot, useLook, type Look } from "./plot";

const MODES = [{ id: "auto", label: "All types" }, { id: "spearman", label: "Spearman" }, { id: "partial", label: "Partial" }, { id: "distance", label: "Distance" }] as const;
const ABOUT: Record<LinkMode, string> = {
  auto: "Pearson r between numbers, correlation ratio η with categories, Cramér's V between categories",
  spearman: "Rank correlation: any steady rise or fall counts, straight or not, and outliers matter little",
  partial: "What is left between two numbers once every other number is held constant",
  distance: "Finds bent and circular links that a correlation misses. Always from 0 to 1, on up to 400 rows",
};
const signed = (l: Link) => l.measure.startsWith("Pearson") || l.measure.startsWith("Spearman") || l.measure.startsWith("Partial");
const strength = (v: number) => (Math.abs(v) >= 0.7 ? "strong" : Math.abs(v) >= 0.4 ? "moderate" : Math.abs(v) >= 0.15 ? "weak" : "no clear");

export function Relations({ work }: { work: Work }) {
  const { profile, rows } = work;
  const look = useLook();
  const [mode, setMode] = useState<LinkMode>("auto");
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [bar, setBar] = useState(0.3);
  const fields = useMemo(() => fieldsOf(profile, rows).slice(0, 30), [profile, rows]);
  const args = useMemo((): [typeof fields, LinkMode] | null => (fields.length > 1 ? [fields, mode] : null), [fields, mode]);
  const job = useJob("links", args);
  const links = job.result;
  const ranked = useMemo(() => {
    if (!links) return [];
    return links.names.flatMap((a, i) => links.names.slice(i + 1).flatMap((b, k) => {
      const link = links.cells[i][i + 1 + k];
      return link ? [{ a, b, link }] : [];
    })).sort((p, q) => Math.abs(q.link.value) - Math.abs(p.link.value));
  }, [links]);
  const names = profile.columns.map((c) => c.name);
  const chosen = pair && pair.every((n) => names.includes(n)) ? pair : ranked[0] ? ([ranked[0].a, ranked[0].b] as [string, string]) : null;
  const link = chosen && links ? links.cells[links.names.indexOf(chosen[0])]?.[links.names.indexOf(chosen[1])] ?? null : null;
  if (fields.length < 2) return <Card title="Relationships" plain><p className={EMPTY}>At least two columns that vary are needed.</p></Card>;
  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        <Card title="Every column against every other" note={ABOUT[mode]} height="h-[440px] lg:h-[540px]" extra={<Segments label="Measure" value={mode} options={MODES} onChange={setMode} />}>
          <Waiting job={job} text="Comparing columns">{links && (links.names.length > 1 ? <Matrix links={links} look={look} chosen={chosen} onPick={(a, b) => setPair([a, b])} /> : <p className={EMPTY}>This measure needs at least two number columns.</p>)}</Waiting>
        </Card>
        <Card
          title={chosen ? `${chosen[0]} and ${chosen[1]}` : "Pair"} height="h-[440px] lg:h-auto lg:flex-1"
          note={link ? `${link.measure} = ${nice(link.value, 3)}${signed(link) && link.n > 3 ? ` (95% interval ${correlationRange(link.value, link.n).map((v) => nice(v, 2)).join(" to ")})` : ""}${Number.isFinite(link.p) ? `, p ${link.p < 0.001 ? "< 0.001" : `= ${pText(link.p)}`}` : ""}: ${strength(link.value)} link in ${many(link.n, "row")}` : undefined}
        >
          {chosen ? <Pair key={chosen.join("\0")} work={work} a={chosen[0]} b={chosen[1]} /> : <p className={EMPTY}>Choose a cell.</p>}
        </Card>
      </div>
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-3">
        <Card title="Strongest links" note="Click one to look closer" plain height="h-[340px] overflow-y-auto -mr-2 pr-2 [scrollbar-width:thin]">
          <ol>
            {ranked.slice(0, 20).map(({ a, b, link: l }) => {
              const on = chosen && a === chosen[0] && b === chosen[1];
              return (
                <li key={`${a}\0${b}`}>
                  <button type="button" onClick={() => setPair([a, b])} className={cn("w-full cursor-pointer rounded-lg px-2 py-1.5 text-left", on ? "bg-brand/10" : "hover:bg-black/[0.03] dark:hover:bg-foreground/[0.05]")}>
                    <span className="flex justify-between gap-3 text-[12px]"><span className="truncate font-medium text-zinc-900">{a} · {b}</span><span className="font-semibold tabular-nums text-zinc-900">{signed(l) && l.value > 0 ? "+" : ""}{l.value.toFixed(2).replace("-", "−")}</span></span>
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-black/[0.05] dark:bg-foreground/[0.08]"><span className="block h-full rounded-full" style={{ width: `${Math.abs(l.value) * 100}%`, background: l.value < 0 ? look.series[1] : look.series[0] }} /></span>
                  </button>
                </li>
              );
            })}
          </ol>
        </Card>
        <Card title="Network of links" note="Columns that move together end up together" height="h-[340px]" extra={<div className="w-32"><Slide label="From" value={bar} min={0.1} max={0.9} step={0.05} onChange={setBar} format={(v) => v.toFixed(2)} /></div>}>
          {links && <Web links={links} bar={bar} look={look} chosen={chosen} onPick={(a, b) => setPair([a, b])} />}
        </Card>
        <Card title="Do the columns repeat each other?" note="Variance inflation. Above 5, a linear model can't tell a column's own effect" plain height="h-[340px] overflow-y-auto -mr-2 pr-2 [scrollbar-width:thin]">
          {links?.vif.length ? (
            <ul className="space-y-2.5">
              {[...links.vif].sort((a, b) => b.vif - a.vif).map((v) => (
                <li key={v.name}>
                  <div className="flex justify-between gap-3 text-[12px]"><span className="truncate font-medium text-zinc-900">{v.name}</span><span className={cn("font-semibold tabular-nums", v.vif > 10 ? "text-rose-600" : v.vif > 5 ? "text-amber-600" : "text-zinc-700")}>{v.vif > 1000 || !Number.isFinite(v.vif) ? "over 1,000" : v.vif.toFixed(1)}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/[0.05] dark:bg-foreground/[0.08]"><div className="h-full rounded-full" style={{ width: `${Math.min(Math.log10(Math.max(v.vif, 1)) / 1.5, 1) * 100}%`, minWidth: 3, background: v.vif > 10 ? look.ink.rose() : v.vif > 5 ? look.ink.amber() : look.series[0] }} /></div>
                </li>
              ))}
            </ul>
          ) : <p className={EMPTY}>At least two number columns are needed.</p>}
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The matrix                                                          */
/* ------------------------------------------------------------------ */

function Matrix({ links, look, chosen, onPick }: { links: Links; look: Look; chosen: [string, string] | null; onPick: (a: string, b: string) => void }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [over, setOver] = useState<[number, number] | null>(null);
  const n = links.names.length;
  const L = Math.min(Math.max(...links.names.map((s) => s.length)) * 6 + 14, 118, w * 0.28);
  // Cells fill the card, wider than tall when there is room
  const wide = Math.min((w - L - 4) / n, 150);
  const flat = wide > 74;
  // On a phone the names run straight down, as slanted ones would leave the card
  const turn = flat ? 0 : wide < 30 ? 90 : 38;
  const tall = Math.min((h - (flat ? 24 : 62)) / n, 84);
  const small = Math.min(wide, tall);
  const big = wide > 30 && tall > 15;
  const at = over && links.cells[over[0]]?.[over[1]];
  const brief = shortNames(links.names);
  const cut = (s: string, px: number) => (s.length * 5.9 > px ? `${s.slice(0, Math.max(Math.floor(px / 5.9) - 1, 1))}…` : s);
  return (
    <div ref={ref} className="relative h-full w-full">
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="Strength of the link between each pair of columns" onPointerLeave={() => setOver(null)} className="block text-[11px] font-medium">
          {links.names.map((a, i) => links.names.map((b, j) => {
            const c = links.cells[i][j];
            const v = i === j ? 1 : c?.value ?? 0;
            const is = chosen && ((a === chosen[0] && b === chosen[1]) || (a === chosen[1] && b === chosen[0]));
            return (
              <g key={`${i}-${j}`} onPointerEnter={() => setOver([i, j])} onClick={() => i !== j && onPick(links.names[Math.min(i, j)], links.names[Math.max(i, j)])} className={i === j ? undefined : "cursor-pointer"}>
                <rect x={L + j * wide + 1} y={i * tall + 1} width={Math.max(wide - 2, 1)} height={Math.max(tall - 2, 1)} rx={Math.min(small * 0.16, 7)} fill={i === j ? look.ink.line(0.05) : along(look.sides, 0.5 + v / 2)} stroke={is ? look.ink.strong : "none"} strokeWidth="2" />
                {big && i !== j && <text x={L + (j + 0.5) * wide} y={(i + 0.5) * tall} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(wide * 0.27, tall * 0.5, 12.5)} fill={Math.abs(v) > 0.6 ? "#ffffff" : look.ink.strong} className="pointer-events-none tabular-nums">{v.toFixed(2).replace("-", "−").replace("0.", ".")}</text>}
              </g>
            );
          }))}
          {links.names.map((a, i) => (
            <g key={a} className="pointer-events-none">
              <text x={L - 8} y={(i + 0.5) * tall} textAnchor="end" dominantBaseline="central" className={over && (over[0] === i || over[1] === i) ? "fill-zinc-900" : "fill-zinc-600"}>{cut(brief.get(a) ?? a, L - 10)}</text>
              <text transform={`translate(${L + (i + 0.5) * wide},${n * tall + (flat ? 12 : 9)}) rotate(${turn})`} textAnchor={flat ? "middle" : "start"} dominantBaseline="central" className={over && (over[0] === i || over[1] === i) ? "fill-zinc-900" : "fill-zinc-600"}>{cut(brief.get(a) ?? a, flat ? wide : turn === 90 ? 52 : 72)}</text>
            </g>
          ))}
        </svg>
      )}
      {over && over[0] !== over[1] && at && (
        <div className="glass-pill pointer-events-none absolute z-10 w-max max-w-60 rounded-xl !bg-white/95 px-3 py-2 text-[11.5px] leading-snug dark:!bg-[#1d1d21]/95" style={{ left: Math.min(L + (over[1] + 1) * wide + 4, Math.max(w - 230, 0)), top: Math.min((over[0] + 1) * tall + 4, h - 62) }}>
          <b className="font-semibold text-zinc-900">{links.names[over[0]]} · {links.names[over[1]]}</b><br /><span className="text-zinc-600">{at.measure} {nice(at.value, 3)}{Number.isFinite(at.p) && `, p ${at.p < 0.001 ? "< 0.001" : `= ${pText(at.p)}`}`}</span>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The network                                                         */
/* ------------------------------------------------------------------ */

function Web({ links, bar, look, chosen, onPick }: { links: Links; bar: number; look: Look; chosen: [string, string] | null; onPick: (a: string, b: string) => void }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [over, setOver] = useState<number | null>(null);
  const { at, lines } = useMemo(() => {
    const n = links.names.length;
    const edges: { i: number; j: number; v: number }[] = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const v = links.cells[i][j]?.value ?? 0;
      if (Math.abs(v) >= bar) edges.push({ i, j, v });
    }
    // Columns push each other away and links pull them together, until they come to rest
    const p = links.names.map((_, i) => [Math.cos((i / n) * 2 * Math.PI), Math.sin((i / n) * 2 * Math.PI)]);
    for (let round = 0; round < 300; round++) {
      const heat = 0.06 * (1 - round / 300);
      const f = p.map(([x, y]) => [-x * 0.35, -y * 0.35]);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const [dx, dy] = [p[i][0] - p[j][0], p[i][1] - p[j][1]];
        const d2 = dx * dx + dy * dy + 0.01;
        const k = 0.32 / d2 / Math.sqrt(n);
        f[i][0] += dx * k; f[i][1] += dy * k; f[j][0] -= dx * k; f[j][1] -= dy * k;
      }
      for (const { i, j, v } of edges) {
        const [dx, dy] = [p[i][0] - p[j][0], p[i][1] - p[j][1]];
        const k = Math.abs(v) * 0.9;
        f[i][0] -= dx * k; f[i][1] -= dy * k; f[j][0] += dx * k; f[j][1] += dy * k;
      }
      f.forEach(([x, y], i) => {
        const size = Math.hypot(x, y) || 1;
        p[i][0] += (x / size) * Math.min(size, 1) * heat * 2;
        p[i][1] += (y / size) * Math.min(size, 1) * heat * 2;
      });
    }
    return { at: p, lines: edges };
  }, [links, bar]);
  const [xs, ys] = [at.map((p) => p[0]), at.map((p) => p[1])];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const X = (x: number) => 52 + ((x - x0) / (x1 - x0 || 1)) * (w - 104);
  const Y = (y: number) => 16 + ((y - y0) / (y1 - y0 || 1)) * (h - 50);
  const near = (i: number) => over === null || over === i || lines.some((l) => (l.i === over && l.j === i) || (l.j === over && l.i === i));
  return (
    <div ref={ref} className="h-full w-full">
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={`${lines.length} links of at least ${bar}`} className="block text-[10.5px] font-medium">
          {lines.map(({ i, j, v }) => {
            const on = chosen && ((links.names[i] === chosen[0] && links.names[j] === chosen[1]) || (links.names[j] === chosen[0] && links.names[i] === chosen[1]));
            return <line key={`${i}-${j}`} x1={X(at[i][0])} y1={Y(at[i][1])} x2={X(at[j][0])} y2={Y(at[j][1])} stroke={v < 0 ? look.series[1] : look.series[0]} strokeWidth={0.8 + Math.abs(v) * 4.5} strokeOpacity={on ? 1 : over === null || over === i || over === j ? 0.5 : 0.1} strokeLinecap="round" className="cursor-pointer" onClick={() => onPick(links.names[i], links.names[j])} />;
          })}
          {links.names.map((n, i) => (
            <g key={n} opacity={near(i) ? 1 : 0.3} onPointerEnter={() => setOver(i)} onPointerLeave={() => setOver(null)}>
              <circle cx={X(at[i][0])} cy={Y(at[i][1])} r="14" fill="transparent" />
              <circle cx={X(at[i][0])} cy={Y(at[i][1])} r={4.5 + Math.min(lines.filter((l) => l.i === i || l.j === i).length, 8) * 0.55} fill={look.ink.paper} stroke={look.ink.strong} strokeWidth="1.8" />
              <text x={X(at[i][0])} y={Y(at[i][1]) + 20} textAnchor="middle" className="fill-zinc-700" stroke={look.ink.paper} strokeWidth="3" paintOrder="stroke">{n.length > 16 ? `${n.slice(0, 15)}…` : n}</text>
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Two columns                                                         */
/* ------------------------------------------------------------------ */

/** The chart that suits two columns of any type */
export function Pair({ work, a, b }: { work: Work; a: string; b: string }) {
  const look = useLook();
  const { rows, profile } = work;
  const isNumber = (n: string) => profile.columns.find((c) => c.name === n)?.type === "numerical";
  const made = useMemo(() => {
    const [blue, rose, amber] = look.series;
    if (isNumber(a) && isNumber(b)) {
      const [x, y] = paired(numbersOf(rows, a), numbersOf(rows, b));
      const line = lineFit(x, y);
      const bend = lowess(x, y);
      const some = sampleIndex(x.length, 4000);
      return {
        kind: "numbers" as const, line, n: x.length, data: [
          { type: "scattergl", mode: "markers", x: some.map((i) => x[i]), y: some.map((i) => y[i]), marker: { color: fade(blue, some.length > 1500 ? 0.28 : 0.5), size: some.length > 1500 ? 4 : 5.5 }, hovertemplate: `${a} %{x:.4g}<br>${b} %{y:.4g}<extra></extra>` },
          ...(line ? [
            { type: "scatter", mode: "lines", x: [...line.x, ...[...line.x].reverse()], y: [...line.high, ...[...line.low].reverse()], fill: "toself", fillcolor: fade(rose, 0.13), line: { width: 0 }, hoverinfo: "skip" },
            { type: "scatter", mode: "lines", x: line.x, y: line.y, line: { color: rose, width: 2 }, hoverinfo: "skip" },
          ] : []),
          ...(bend.x.length ? [{ type: "scatter", mode: "lines", x: bend.x, y: bend.y, line: { color: amber, width: 2.2 }, hoverinfo: "skip" }] : []),
          { type: "histogram", x, yaxis: "y2", nbinsx: 40, marker: { color: fade(blue, 0.35) }, hoverinfo: "skip" },
          { type: "histogram", y, xaxis: "x2", nbinsy: 40, marker: { color: fade(blue, 0.35) }, hoverinfo: "skip" },
        ],
        layout: { bargap: 0.05, xaxis: { title: a, domain: [0, 0.87] }, yaxis: { title: b, domain: [0, 0.87] }, xaxis2: { domain: [0.89, 1], showticklabels: false, showgrid: false, zeroline: false }, yaxis2: { domain: [0.89, 1], showticklabels: false, showgrid: false, zeroline: false } },
      };
    }
    if (!isNumber(a) && !isNumber(b)) {
      const [p, q] = [labelsOf(rows, a, 12), labelsOf(rows, b, 12)];
      const table = p.levels.map(() => q.levels.map(() => 0));
      for (let i = 0; i < rows.length; i++) if (p.codes[i] >= 0 && q.codes[i] >= 0) table[p.codes[i]][q.codes[i]]++;
      const chi = chiSquare(table);
      const top = Math.max(...chi.residuals.flat().map(Math.abs), 3);
      const axes = cellAxes(p.levels.length, q.levels.length);
      return {
        kind: "labels" as const, chi, data: [{
          type: "heatmap", x: p.levels, y: q.levels, z: q.levels.map((_, j) => p.levels.map((_, i) => chi.residuals[i][j])), zmin: -top, zmax: top, colorscale: look.diverging, showscale: false, xgap: 3, ygap: 3,
          text: q.levels.map((_, j) => p.levels.map((_, i) => table[i][j].toLocaleString("en"))), customdata: q.levels.map((_, j) => p.levels.map((_, i) => chi.expected[i][j])),
          hovertemplate: `%{x}, %{y}<br>%{text} rows, %{customdata:.1f} expected<extra></extra>`,
        }, ...(p.levels.length * q.levels.length <= 80 ? [onCells(p.levels, q.levels, q.levels.map((_, j) => p.levels.map((_, i) => chi.residuals[i][j])), look.diverging, [-top, top], (_, j, i) => table[i][j].toLocaleString("en"), 11)] : [])],
        layout: { xaxis: { ...axes.xaxis, title: a }, yaxis: { ...axes.yaxis, title: b } },
      };
    }
    const [value, by] = isNumber(a) ? [a, b] : [b, a];
    const l = labelsOf(rows, by, 12);
    const v = numbersOf(rows, value);
    const groups = l.levels.map((name, k) => ({ name, v: finite(v.filter((_, i) => l.codes[i] === k)) })).filter((g) => g.v.length);
    return {
      kind: "groups" as const, groups, data: groups.map((g, k) => ({
        type: "violin", y: g.v.length > 3000 ? sampleIndex(g.v.length, 3000).map((i) => g.v[i]) : g.v, name: g.name, box: { visible: true, width: 0.18 }, meanline: { visible: true }, points: false, line: { color: look.of(groups.length > 8 ? 0 : k), width: 1.6 }, fillcolor: fade(look.of(groups.length > 8 ? 0 : k), 0.16), spanmode: "hard", hoverinfo: "y+name",
      })),
      layout: { violingap: 0.15, xaxis: { type: "category", title: by }, yaxis: { title: value } },
    };
     
  }, [rows, profile, a, b, look]);
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1"><Plot data={made.data} layout={made.layout} label={`${a} against ${b}`} /></div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-600">
        {made.kind === "numbers" && made.line && <><Key color={look.series[1]}>Straight line: {b} = {nice(made.line.intercept, 3)} {made.line.slope < 0 ? "−" : "+"} {nice(Math.abs(made.line.slope), 3)} × {a}, R² {made.line.r2.toFixed(2)}</Key><Key color={look.series[2]}>Local trend (LOWESS)</Key></>}
        {made.kind === "labels" && <span>Blue: more rows than chance would give. Red: fewer.{made.chi.thin > 0 && ` ${many(made.chi.thin, "cell")} expected fewer than 5 rows, so treat the p-value with care.`}</span>}
        {made.kind === "groups" && <span>The box holds the middle half of each group; the dashed line is its mean.</span>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Groups side by side                                                 */
/* ------------------------------------------------------------------ */

/** Each group as a half-violin, its points, and its mean with a 95% interval */
export function Rain({ groups, value }: { groups: { name: string; v: number[] }[]; value: string }) {
  const look = useLook();
  const made = useMemo(() => rainSpec(groups, value, look), [groups, value, look]);
  return <Plot {...made} label={`${value} in each group: shape, rows and mean`} />;
}

