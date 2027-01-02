/** The data sets EDA Studio can open without a file. */
import { getTabularSampleDatasets, parseCsvText, type DataRow, type ParsedDataset } from "./eda-engine";
import { seeded } from "./eda-stats";

/**
 * Three made-up shops over 400 days. It has everything the studio can look at: dates with a weekly rhythm, categories,
 * links between columns, and the gaps, repeats, typing errors and mixed spelling that real files have.
 */
function shops(): ParsedDataset {
  const random = seeded(2024);
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const headers = ["Date", "Store", "Weather", "Temperature", "Promotion", "Price", "Visitors", "Orders", "Revenue", "Waiting time", "Rating"];
  const STORES = [["North", 210, 1], ["Central", 340, 1.08], ["South", 260, 0.95]] as const;
  const WEEK = [0.86, 0.84, 0.9, 0.98, 1.2, 1.42, 1.1]; // from Monday
  const rows: DataRow[] = [];
  for (let d = 0; d < 400; d++) {
    const t = Date.UTC(2025, 0, 1) + d * 86_400_000;
    const season = Math.sin(((d - 105) / 365) * 2 * Math.PI);
    const sky = random();
    const weather = sky < 0.27 - 0.1 * season ? "Rain" : sky < 0.62 ? "Cloudy" : "Sunny";
    const warm = 15 + 9 * season + (weather === "Sunny" ? 2.4 : weather === "Rain" ? -2 : 0) + 2 * normal();
    for (const [store, base, dear] of STORES) {
      const promotion = random() < 0.22;
      const price = (12.4 * dear + 0.55 * normal()) * (promotion ? 0.86 : 1);
      const visitors = Math.round(base * (1 + d / 1600) * WEEK[(new Date(t).getUTCDay() + 6) % 7] * (1 + 0.12 * season) * (promotion ? 1.24 : 1) * (weather === "Rain" ? 0.8 : weather === "Sunny" ? 1.06 : 1) * Math.exp(0.07 * normal()));
      const orders = Math.round(visitors * Math.min(Math.max(0.36 - 0.018 * (price - 12) + (promotion ? 0.05 : 0) + 0.025 * normal(), 0.1), 0.7));
      const waiting = Math.max(1.2 + 0.0000145 * visitors ** 2 * (400 / base) + 0.5 * normal() + (random() < 0.05 ? 4 * random() : 0), 0.4);
      rows.push({
        Date: new Date(t).toISOString().slice(0, 10), Store: store, Weather: weather, Temperature: +warm.toFixed(1), Promotion: promotion, Price: +price.toFixed(2), Visitors: visitors, Orders: orders,
        Revenue: +(orders * price * (1.32 + 0.08 * normal())).toFixed(2), "Waiting time": +waiting.toFixed(1), Rating: +Math.min(Math.max(4.9 - 0.24 * waiting + 0.22 * normal(), 1), 5).toFixed(1),
      });
    }
  }
  // What goes wrong in real files: busy days are rated less often, a sensor fails, and someone types carelessly
  for (const r of rows) {
    if (random() < ((r["Waiting time"] as number) > 4 ? 0.12 : 0.025)) r.Rating = null;
    if (r.Store === "South" && String(r.Date) >= "2025-07-08" && String(r.Date) <= "2025-08-02") r.Temperature = null;
    if (random() < 0.012) r.Store = String(r.Store).toLowerCase();
  }
  for (const i of [187, 640, 911]) rows[i].Revenue = +((rows[i].Revenue as number) * 10).toFixed(2);
  for (const i of [75, 402, 403, 850, 1020]) rows.splice(i, 0, { ...rows[i] });
  return { id: "shops", name: "Shop sales", headers, rows, warnings: [], source: "sample" };
}

export interface Sample { id: string; name: string; /** where it comes from */ note: string; about: string; load: () => Promise<ParsedDataset> | ParsedDataset }

const file = (id: string, name: string): Sample["load"] => async () => {
  const res = await fetch(`/data/${id}.csv`);
  if (!res.ok) throw new Error("This data set could not be loaded. Check your connection.");
  return { ...parseCsvText(await res.text(), `${name}.csv`), id, name, source: "sample" };
};
const old = (id: string) => () => getTabularSampleDatasets().find((d) => d.id === id)!;

export const openingData = shops;
export const SAMPLES: Sample[] = [
  { id: "shops", name: "Shop sales", note: "Simulated", about: "1,205 rows of daily sales in three shops, with gaps, repeats and typing errors to clean", load: shops },
  { id: "diabetes", name: "Diabetes", note: "Efron et al., 2004", about: "442 patients and how far their disease progressed in a year", load: file("diabetes", "Diabetes") },
  { id: "iris", name: "Iris", note: "Fisher, 1936", about: "150 flowers of three species, measured by hand", load: file("iris", "Iris") },
  { id: "wine", name: "Wine", note: "UCI, CC BY 4.0", about: "178 wines from three cultivars, by 13 chemical measures", load: file("wine", "Wine") },
  { id: "titanic", name: "Titanic", note: "Small extract", about: "Passengers with age, fare, class and survival", load: old("titanic") },
  { id: "housing", name: "Housing", note: "Small example", about: "House prices with size, quality and neighbourhood", load: old("housing") },
  { id: "health", name: "Cardiovascular", note: "Small example", about: "Cholesterol, blood pressure and heart rate", load: old("health") },
  { id: "fluid-field-3d", name: "Vector field", note: "Calculated", about: "A 3D grid of flow and potential, for cones, tubes and volumes", load: old("fluid-field-3d") },
];
