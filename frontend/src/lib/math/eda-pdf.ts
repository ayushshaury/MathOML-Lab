import type { Data, Layout } from "plotly.js-dist-min";
import {
  parseNumericToken,
  sampleRowsForCharts,
  type DataInsight,
  type DataRow,
  type DatasetProfile,
} from "./eda-engine";
import { chartSpec, fitted, FRESH, missingFor, type PlotlyChartConfig } from "@/components/eda/charts";
import { viewKey, type View } from "@/components/eda/builder";
import { dress, lookOf } from "@/components/eda/plot";
import { PRINT_INK } from "@/lib/theme";
import { fieldsOf, mainNumber, measures } from "./eda-frame";
import { qualityOf, type Done, type Table } from "./eda-recipe";
import { linksOf, sampleIndex } from "./eda-stats";

export interface PdfReportParams {
  profile: DatasetProfile;
  insights: DataInsight[];
  rows: DataRow[];
  headers: string[];
  chart: PlotlyChartConfig;
  pins: PlotlyChartConfig[];
  /** the zoom and angle of the chart in the builder */
  view: View | null;
  done: Done[];
  original: Table;
}

/** The report's font knows only Western European letters */
const plain = (t: string) => t.replace(/\u2212/g, "-").replace(/\u2192/g, "->").replace(/\u2265/g, ">=").replace(/\u2264/g, "<=").replace(/\u03bb/g, "lambda").replace(/\u03b7/g, "eta").replace(/\u03c1/g, "rho").replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");

async function renderOffscreenChartPng(
  Plotly: typeof import("plotly.js-dist-min"),
  data: Data[],
  layout: Partial<Layout>,
  width = 860,
  height = 440
): Promise<string | null> {
  const container = document.createElement("div");
  container.style.position = "fixed";
  container.style.left = "-9999px";
  container.style.top = "-9999px";
  container.style.width = `${width}px`;
  container.style.height = `${height}px`;
  container.style.background = "#ffffff";
  document.body.appendChild(container);

  try {
    await Plotly.newPlot(container, data, {
      ...layout,
      width,
      height,
      paper_bgcolor: "#ffffff",
      font: { family: '"Plus Jakarta Sans", Arial, sans-serif', size: 12, color: "#3f3f46" },
    });
    await new Promise((r) => setTimeout(r, 150));
    return await Plotly.toImage(container, { format: "png", width, height });
  } catch {
    return null;
  } finally {
    try {
      Plotly.purge(container);
    } catch {}
    if (container.parentNode) container.parentNode.removeChild(container);
  }
}

export async function generateEdaPdfReport(params: PdfReportParams): Promise<void> {
  const { profile, insights, rows, pins, view, done, original } = params;
  const look = lookOf(PRINT_INK);
  const config = fitted(params.chart, profile);
  const blue = "#0071e3";
  const [{ jsPDF }, { default: autoTable }, Plotly] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    import("plotly.js-dist-min"),
  ]);

  const { sampledRows } = sampleRowsForCharts(rows, 2500);
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  let y = 44;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 45) {
      doc.addPage();
      y = 44;
    }
  };

  const addSectionHeader = (num: number, title: string) => {
    // Never alone at the foot of a page
    ensureSpace(95);
    doc.setFillColor(238, 245, 254);
    doc.roundedRect(margin, y, pageWidth - margin * 2, 24, 4, 4, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(0, 74, 153);
    doc.text(plain(`${num}. ${title}`), margin + 10, y + 16);
    doc.setTextColor(15, 23, 42);
    y += 32;
  };

  const addWrappedText = (text: string, fontSize = 9.5, color: [number, number, number] = [51, 65, 85]) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(plain(text), pageWidth - margin * 2);
    ensureSpace(lines.length * (fontSize + 3) + 8);
    doc.text(lines, margin, y);
    y += lines.length * (fontSize + 3) + 6;
  };

  const getTableFinalY = () => ((doc as any).lastAutoTable?.finalY ?? y) + 14;

  // Title Banner
  doc.setFillColor(24, 24, 27);
  doc.rect(0, 0, pageWidth, 82, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text("MathOML EDA Studio report", margin, 36);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(199, 224, 255);
  doc.text(`Data set: ${plain(profile.name)}   |   Generated: ${new Date().toLocaleString()}`, margin, 58);
  y = 104;

  // 1. Dataset Overview
  addSectionHeader(1, "Dataset Overview");
  addWrappedText(`${profile.inferredDomain}. ${profile.domainExplanation}`);

  // 2. Dataset Dimensions
  addSectionHeader(2, "Dataset Dimensions & Resource Footprint");
  autoTable(doc, {
    startY: y,
    head: [["Rows", "Columns", "Memory Usage", "Missing Cells", "Missing %", "Duplicate Rows", "Duplicate %"]],
    body: [
      [
        profile.rowCount.toLocaleString(),
        profile.columnCount,
        profile.memoryFormatted,
        profile.totalMissingCells.toLocaleString(),
        `${profile.totalMissingPct}%`,
        profile.duplicateRowCount.toLocaleString(),
        `${profile.duplicateRowPct}%`,
      ],
    ],
    theme: "grid",
    headStyles: { fillColor: [0, 113, 227], fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 4 },
    margin: { left: margin, right: margin },
  });
  y = getTableFinalY();

  const quality = qualityOf(profile, rows);
  ensureSpace(110);
  autoTable(doc, {
    startY: y,
    head: [["Data quality", `${quality.score.toFixed(0)} of 100`, "What was found"]],
    body: quality.parts.map((p) => [p.name, p.score.toFixed(0), plain(p.note)]),
    theme: "grid",
    headStyles: { fillColor: [0, 113, 227], fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 4 },
    margin: { left: margin, right: margin },
  });
  y = getTableFinalY();

  // 3. Column Information & 4. Data Types Breakdown
  addSectionHeader(3, "Column Information & Schema");
  autoTable(doc, {
    startY: y,
    head: [["Column", "Semantic Type", "Raw Storage", "Non-Null", "Unique", "Flags"]],
    body: profile.columns.map((c) => {
      const flags = [c.isConstant ? "Constant" : "", c.isPotentialId ? "ID Candidate" : ""].filter(Boolean).join(", ") || "Valid Feature";
      return [c.name, c.type, c.rawTypeInfo, c.count, `${c.uniqueCount} (${c.uniquePct}%)`, flags];
    }),
    theme: "striped",
    headStyles: { fillColor: [39, 39, 42], fontSize: 8 },
    styles: { fontSize: 7.8, cellPadding: 3.5 },
    margin: { left: margin, right: margin },
  });
  y = getTableFinalY();

  addSectionHeader(4, "Data Types Distribution");
  autoTable(doc, {
    startY: y,
    head: [["Numerical", "Categorical", "Boolean", "Datetime", "Constant", "ID Candidates"]],
    body: [
      [
        profile.numericalColumns.length,
        profile.categoricalColumns.length,
        profile.booleanColumns.length,
        profile.datetimeColumns.length,
        profile.constantColumns.length,
        profile.potentialIdColumns.length,
      ],
    ],
    theme: "grid",
    headStyles: { fillColor: [0, 113, 227], fontSize: 8.5 },
    styles: { fontSize: 8.5, halign: "center" },
    margin: { left: margin, right: margin },
  });
  y = getTableFinalY();

  // 5. Missing-Value Analysis & 6. Duplicate Analysis
  addSectionHeader(5, "Missing-Value Analysis");
  const missingCols = profile.columns.filter((c) => c.missingCount > 0);
  if (missingCols.length === 0) {
    addWrappedText("Dataset has 100% completeness (zero missing/null entries detected in any column).");
  } else {
    autoTable(doc, {
      startY: y,
      head: [["Column", "Missing Count", "Missing %", "Recommended Imputation"]],
      body: missingCols.map((c) => [
        c.name,
        c.missingCount,
        `${c.missingPct}%`,
        c.type === "numerical"
          ? c.numStats && Math.abs(c.numStats.skewness) >= 0.8
            ? "Median (Skewed)"
            : "Mean / Median"
          : "Mode / Missing Token",
      ]),
      theme: "grid",
      headStyles: { fillColor: [217, 119, 6], fontSize: 8.5 },
      styles: { fontSize: 8 },
      margin: { left: margin, right: margin },
    });
    y = getTableFinalY();
  }

  addSectionHeader(6, "Duplicate Analysis");
  addWrappedText(
    profile.duplicateRowCount > 0
      ? `Detected ${profile.duplicateRowCount} exact duplicate rows (${profile.duplicateRowPct}% of total rows). They can be removed on the Prepare page.`
      : "No exact duplicate records detected across the working dataset (0% duplication)."
  );

  // 7. Statistical Summaries (Numerical)
  addSectionHeader(7, "Statistical Summaries (Numerical Columns)");
  const numCols = profile.columns.filter((c) => c.type === "numerical" && c.numStats);
  if (numCols.length === 0) {
    addWrappedText("No numerical columns present in this dataset.");
  } else {
    autoTable(doc, {
      startY: y,
      head: [["Feature", "Mean", "Median", "StdDev", "Min", "Q1", "Q3", "Max", "IQR", "Skew", "Kurtosis"]],
      body: numCols.map((c) => {
        const s = c.numStats!;
        return [c.name, s.mean, s.median, s.stdDev, s.min, s.q1, s.q3, s.max, s.iqr, s.skewness, s.kurtosis];
      }),
      theme: "striped",
      headStyles: { fillColor: [0, 113, 227], fontSize: 7.5 },
      styles: { fontSize: 7, cellPadding: 2.5 },
      margin: { left: margin, right: margin },
    });
    y = getTableFinalY();
  }

  // 8. Numerical Distributions (Rendered Plotly Chart)
  addSectionHeader(8, "Numerical Distributions");
  const primaryNum = mainNumber(profile) || profile.numericalColumns[0];
  if (primaryNum) {
    const vals = sampledRows.map((r) => parseNumericToken(r[primaryNum])).filter((v): v is number => v !== null);
    const numImg = await renderOffscreenChartPng(
      Plotly,
      [
        { type: "histogram", x: vals, nbinsx: config.bins || 15, name: primaryNum, marker: { color: blue } },
      ],
      {
        title: { text: `Distribution of ${primaryNum}` },
        xaxis: { title: { text: primaryNum } },
        yaxis: { title: { text: "Rows" } },
        margin: { l: 55, r: 25, t: 45, b: 45 },
      }
    );
    if (numImg) {
      ensureSpace(290);
      doc.addImage(numImg, "PNG", margin, y, pageWidth - margin * 2, ((pageWidth - margin * 2) * 440) / 860);
      y += 274;
    }
  } else {
    addWrappedText("No numerical features available for distribution histogram.");
  }

  // 9. Categorical Distributions
  addSectionHeader(9, "Categorical Distributions");
  const catCols = profile.columns.filter((c) => (c.type === "categorical" || c.type === "boolean") && c.catStats && !c.isPotentialId);
  if (catCols.length === 0) {
    addWrappedText("No non-ID categorical columns present in this dataset.");
  } else {
    autoTable(doc, {
      startY: y,
      head: [["Column", "Unique Classes", "Top Value", "Top Count", "Top %", "Top Breakdown"]],
      body: catCols.map((c) => [
        c.name,
        c.uniqueCount,
        c.catStats!.topValue ?? "-",
        c.catStats!.topCount,
        `${c.catStats!.topPct}%`,
        c.catStats!.frequencies
          .slice(0, 3)
          .map((f) => `${f.value} (${f.pct}%)`)
          .join(", "),
      ]),
      theme: "grid",
      headStyles: { fillColor: [0, 113, 227], fontSize: 8 },
      styles: { fontSize: 7.5 },
      margin: { left: margin, right: margin },
    });
    y = getTableFinalY();

    const firstCat = catCols[0];
    if (firstCat.catStats && firstCat.catStats.frequencies.length > 0) {
      const freqs = firstCat.catStats.frequencies.slice(0, 10);
      const catImg = await renderOffscreenChartPng(
        Plotly,
        [
          {
            type: "bar",
            x: freqs.map((f) => f.value),
            y: freqs.map((f) => f.count),
            marker: { color: blue },
          },
        ],
        {
          title: { text: `Most common values of ${firstCat.name}` },
          xaxis: { title: { text: firstCat.name } },
          yaxis: { title: { text: "Rows" } },
          margin: { l: 55, r: 25, t: 45, b: 60 },
        }
      );
      if (catImg) {
        ensureSpace(290);
        doc.addImage(catImg, "PNG", margin, y, pageWidth - margin * 2, ((pageWidth - margin * 2) * 440) / 860);
        y += 274;
      }
    }
  }

  // 10. Correlation Analysis
  addSectionHeader(10, "Correlation Analysis (Pearson & Spearman)");
  if (profile.correlations.strongestPairs.length === 0) {
    addWrappedText("At least 2 numerical columns are required for bivariate correlation matrices.");
  } else {
    autoTable(doc, {
      startY: y,
      head: [["Feature A", "Feature B", "Pearson r", "Spearman rho", "Valid Pairs (n)"]],
      body: profile.correlations.strongestPairs.slice(0, 10).map((p) => [p.colA, p.colB, p.pearson, p.spearman, p.n]),
      theme: "striped",
      headStyles: { fillColor: [0, 113, 227], fontSize: 8 },
      styles: { fontSize: 7.8 },
      margin: { left: margin, right: margin },
    });
    y = getTableFinalY();

    const mat = config.corrMethod === "spearman" ? profile.correlations.spearmanMatrix : profile.correlations.pearsonMatrix;
    const cols = profile.correlations.columns;
    if (cols.length >= 2) {
      const heatImg = await renderOffscreenChartPng(
        Plotly,
        [
          {
            type: "heatmap",
            z: mat,
            x: cols,
            y: cols,
            zmin: -1,
            zmax: 1,
            colorscale: look.diverging,
          },
        ],
        {
          title: { text: `${config.corrMethod === "spearman" ? "Spearman" : "Pearson"} correlation of every pair` },
          margin: { l: 95, r: 30, t: 45, b: 85 },
          yaxis: { autorange: "reversed" },
        }
      );
      if (heatImg) {
        ensureSpace(290);
        doc.addImage(heatImg, "PNG", margin, y, pageWidth - margin * 2, ((pageWidth - margin * 2) * 440) / 860);
        y += 274;
      }
    }
  }

  const some = rows.length > 5000 ? sampleIndex(rows.length, 5000).map((i) => rows[i]) : rows;
  const links = linksOf(fieldsOf(profile, some).slice(0, 30), "auto");
  const ranked = links.names
    .flatMap((a, i) => links.names.slice(i + 1).flatMap((b, k) => {
      const link = links.cells[i][i + 1 + k];
      return link ? [{ a, b, link }] : [];
    }))
    .sort((p, q) => Math.abs(q.link.value) - Math.abs(p.link.value));
  if (ranked.length) {
    ensureSpace(130);
    addWrappedText("The strongest links between columns of any type, by the measure that suits each pair:");
    autoTable(doc, {
      startY: y,
      head: [["Column A", "Column B", "Measure", "Strength", "p-value"]],
      body: ranked.slice(0, 12).map(({ a, b, link }) => [plain(a), plain(b), plain(link.measure), link.value.toFixed(3), link.p < 0.001 ? "< 0.001" : link.p.toFixed(3)]),
      theme: "striped",
      headStyles: { fillColor: [0, 113, 227], fontSize: 8 },
      styles: { fontSize: 7.8 },
      margin: { left: margin, right: margin },
    });
    y = getTableFinalY();
  }

  // 11. Outlier Analysis
  addSectionHeader(11, "Outlier Analysis (Tukey 1.5×IQR & Z-Score)");
  if (numCols.length === 0) {
    addWrappedText("No numerical columns available for outlier boundary checks.");
  } else {
    autoTable(doc, {
      startY: y,
      head: [["Feature", "Lower Fence", "Upper Fence", "IQR Outliers", "|Z| > 3 Outliers", "Min / Max"]],
      body: numCols.map((c) => {
        const s = c.numStats!;
        return [c.name, s.lowerFence, s.upperFence, s.iqrOutlierCount, s.zScoreOutlierCount, `${s.min} / ${s.max}`];
      }),
      theme: "grid",
      headStyles: { fillColor: [225, 29, 72], fontSize: 8 },
      styles: { fontSize: 7.8 },
      margin: { left: margin, right: margin },
    });
    y = getTableFinalY();
  }

  // 12. Automatically Generated Insights
  addSectionHeader(12, "Automatically Generated Data Insights");
  autoTable(doc, {
    startY: y,
    head: [["Severity", "Insight", "Statistical Evidence & Explanation"]],
    body: insights.map((ins) => [{ critical: "Serious", warning: "Watch", positive: "Good", info: "Note" }[ins.severity], plain(ins.title), plain(`${ins.explanation}\n${ins.evidence}`)]),
    theme: "striped",
    headStyles: { fillColor: [39, 39, 42], fontSize: 8 },
    styles: { fontSize: 7.6, cellPadding: 4 },
    columnStyles: { 0: { cellWidth: 55 }, 1: { cellWidth: 145 } },
    margin: { left: margin, right: margin },
  });
  y = getTableFinalY();

  // 13. The chart in the builder and those on the board
  addSectionHeader(13, "Your Charts");
  const mine = [config, ...pins.map((p) => fitted(p, profile))].filter((c) => !missingFor(c.chartType, profile));
  const printed = new Set<string>();
  let space = false;
  for (const c of mine) {
    const spec = chartSpec(rows, profile, c, look);
    if (!spec.data.length) continue;
    // The open chart is often pinned as well
    const picked = JSON.stringify(spec.data);
    if (printed.has(picked)) continue;
    printed.add(picked);
    space ||= spec.is3D;
    const layout = dress(spec.layout as Record<string, unknown>, look);
    if (c === config && view?.of === viewKey(c)) {
      // As the user left it: zoomed in, or turned
      for (const [axis, range] of Object.entries(view.ranges)) if (range && layout[axis]) layout[axis] = { ...(layout[axis] as object), range, autorange: false };
      if (view.camera && layout.scene) layout.scene = { ...(layout.scene as object), camera: view.camera };
    }
    const picture = await renderOffscreenChartPng(Plotly, spec.data, layout as Partial<Layout>, 900, 500);
    if (!picture) continue;
    ensureSpace(320);
    addWrappedText(spec.title, 10, [24, 24, 27]);
    const height = ((pageWidth - margin * 2) * 500) / 900;
    doc.addImage(picture, "PNG", margin, y, pageWidth - margin * 2, height);
    y += height + 14;
  }

  // 14. Three numbers at once, unless the user's own charts show that already
  addSectionHeader(14, "Relevant 3D Visualizations");
  if (space) {
    addWrappedText("See the 3D charts in section 13.");
  } else if (!profile.chartEligibility.has3DScatter) {
    addWrappedText(
      "3D visualization omitted: dataset has fewer than 3 numerical columns. No synthetic 3D dimensions were fabricated."
    );
  } else {
    const axes = [...new Set([config.xCol, config.yCol, primaryNum, ...measures(profile), ...profile.numericalColumns].filter((c) => profile.numericalColumns.includes(c)))];
    const spec = chartSpec(rows, profile, fitted({ ...FRESH, chartType: "scatter3d", xCol: axes[0], yCol: axes[1], zCol: axes[2], colorCol: axes[2], colorScale: config.colorScale, trim: true }, profile), look);
    const picture = spec.data.length ? await renderOffscreenChartPng(Plotly, spec.data, dress(spec.layout as Record<string, unknown>, look) as Partial<Layout>, 900, 500) : null;
    if (picture) {
      const height = ((pageWidth - margin * 2) * 500) / 900;
      ensureSpace(height + 40);
      addWrappedText(`${spec.title}${spec.note ? `. ${spec.note}` : ""}`, 10, [24, 24, 27]);
      doc.addImage(picture, "PNG", margin, y, pageWidth - margin * 2, height);
      y += height + 14;
    }
  }

  // 15. Applied Transformations
  addSectionHeader(15, "Applied Data Cleaning & Transformation History");
  if (done.length === 0) {
    addWrappedText("No transformations applied; report reflects the original loaded dataset.");
  } else {
    autoTable(doc, {
      startY: y,
      head: [["Step", "What was done", "Rows after"]],
      body: done.map((d, i) => [i + 1, plain(d.error ? `${d.description} (skipped: ${d.error})` : d.description), d.table.rows.length.toLocaleString("en")]),
      theme: "grid",
      headStyles: { fillColor: [0, 113, 227], fontSize: 8 },
      styles: { fontSize: 8 },
      margin: { left: margin, right: margin },
    });
    y = getTableFinalY();
  }

  // 16. Final Analysis Summary
  addSectionHeader(16, "Final Analysis Summary & Recommendations");
  const totalOutliers = numCols.reduce((s, c) => s + (c.numStats?.iqrOutlierCount || 0), 0);
  const summaryLines = [
    `• Final Working Dimensions: ${profile.rowCount.toLocaleString()} rows × ${profile.columnCount} columns (${profile.memoryFormatted}).`,
    `• Overall Completeness: ${(100 - profile.totalMissingPct).toFixed(2)}% (${profile.totalMissingCells} missing values remaining; ${profile.duplicateRowCount} duplicate rows).`,
    `• Total IQR Outliers across numerical features: ${totalOutliers}.`,
    `• Preparation: ${done.length} step(s), from ${original.rows.length.toLocaleString("en")} rows × ${original.headers.length} columns in the original table.`,
  ];
  addWrappedText(summaryLines.join("\n"), 9.5, [15, 23, 42]);

  const safeName = profile.name.replace(/[^a-z0-9_-]/gi, "_") || "eda_report";
  doc.save(`${safeName}_MathOML_EDA_Report.pdf`);
}
