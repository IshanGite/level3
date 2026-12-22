export const num = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));

export function money(v: unknown): string {
  const x = num(v);
  if (x == null || Number.isNaN(x)) return "–";
  const a = Math.abs(x);
  const [d, s] = a >= 1e12 ? [1e12, "T"] : a >= 1e9 ? [1e9, "B"] : a >= 1e6 ? [1e6, "M"] : a >= 1e3 ? [1e3, "K"] : [1, ""];
  return `${x < 0 ? "−" : ""}$${(a / d).toFixed(a / d >= 100 ? 0 : a / d >= 10 ? 1 : 2)}${s}`;
}
export function pct(v: unknown, digits = 0): string {
  const x = num(v);
  return x == null || Number.isNaN(x) ? "–" : `${(x * 100).toFixed(digits)}%`;
}
export function signedPct(v: unknown, digits = 1): string {
  const x = num(v);
  if (x == null || Number.isNaN(x)) return "–";
  return `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(digits)}%`;
}
export function price(v: unknown, digits = 1): string {
  const x = num(v);
  return x == null || Number.isNaN(x) ? "–" : x.toFixed(digits);
}
export function sharePrice(v: unknown): string {
  const x = num(v);
  if (x == null || Number.isNaN(x)) return "–";
  return x >= 100 ? `$${x.toFixed(0)}` : x >= 1 ? `$${x.toFixed(2)}` : `$${x.toPrecision(2)}`;
}
export function count(v: unknown): string {
  const x = num(v);
  return x == null ? "–" : x.toLocaleString("en-US");
}
export const str = (v: unknown): string => (v == null ? "" : String(v));

export function edgar(cik: unknown, accession: unknown): string | null {
  const c = num(cik), a = str(accession);
  if (!c || !/^\d{10}-\d{2}-\d{6}$/.test(a)) return null;
  return `https://www.sec.gov/Archives/edgar/data/${c}/${a.replace(/-/g, "")}/${a}-index.htm`;
}

export const addDays = (day: string, n: number): string =>
  new Date(Date.parse(day + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export function longDate(day: string): string {
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

// Dark chart palette (validated slots, fixed order) and status colours. Text never wears these.
export const SERIES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
export const OTHER = "#6b6b6b";
export const STATUS = { good: "#0aac23", warning: "#fbb315", serious: "#f18a59", critical: "#dc3c3d" };
