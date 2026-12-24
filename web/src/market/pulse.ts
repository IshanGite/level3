// What the MARKET page works out from the lenders' claims. Kept apart from the drawing so it can be tested.
import { str } from "../format";
import { median } from "../viz/canvas";
import type { Weekly } from "../viz/market";

export type Mark = { id: string; who: string; v: number; face: number; asOf: string; known: string };
export type Shared = { key: string; name: string; marks: Mark[]; mid: number; lo: number; hi: number; face: number; was: number };
export type Lean = { id: string; name: string; by: { key: string; d: number }[]; mid: number };
type Row = Record<string, unknown>;

/** Every loan two or more lenders value now, healthiest first. `was` is its typical value a year ago. */
export function shared(rows: Row[], w: Weekly | null): Shared[] {
  const by = new Map<string, Shared>(), year = new Map(w?.rows.map((r) => [r.key, r.year]));
  for (const r of rows) {
    const key = str(r.asset); let s = by.get(key);
    if (!s) by.set(key, (s = { key, name: str(r.asset_name), marks: [], mid: 0, lo: 0, hi: 0, face: 0, was: year.get(key) ?? NaN }));
    s.marks.push({ id: str(r.holder), who: str(r.holder_name), v: Number(r.value), face: Number(r.weight), asOf: str(r.as_of).slice(0, 10), known: str(r.known_since).slice(0, 10) });
  }
  for (const s of by.values()) { s.marks.sort((a, b) => b.v - a.v); const v = s.marks.map((m) => m.v); s.mid = median(v); s.hi = v[0]; s.lo = v[v.length - 1]; s.face = s.marks.reduce((a, m) => a + m.face, 0); }
  return [...by.values()].sort((a, b) => b.mid - a.mid || a.name.localeCompare(b.name));
}

/** How each lender's values sit against the middle of everyone else's on the same loans. Lenders with fewer than `least` are left out. */
export function leaning(loans: Shared[], least = 8): Lean[] {
  const by = new Map<string, Lean>();
  for (const l of loans) for (const m of l.marks) {
    const d = m.v - median(l.marks.filter((x) => x !== m).map((x) => x.v)); let one = by.get(m.id);
    if (!one) by.set(m.id, (one = { id: m.id, name: m.who, by: [], mid: 0 }));
    one.by.push({ key: l.key, d });
  }
  const out = [...by.values()].filter((x) => x.by.length >= least);
  for (const x of out) x.mid = x.by.reduce((a, b) => a + b.d, 0) / x.by.length;
  return out.sort((a, b) => b.mid - a.mid || a.name.localeCompare(b.name));
}

/** The market's own history, one value a week; NaN while fewer than 20 loans had a value. */
export function pulse(w: Weekly): Record<"alive" | "typical" | "under" | "gap" | "down", number[]> {
  const out = { alive: [] as number[], typical: [] as number[], under: w.share.map((v) => v * 100), gap: [] as number[], down: [] as number[] };
  for (let i = 0; i < w.N; i++) {
    const live = w.rows.filter((r) => !Number.isNaN(r.vals[i])), enough = live.length >= 20, two = live.filter((r) => r.held[i] > 1), both = i >= 52 ? live.filter((r) => !Number.isNaN(r.vals[i - 52])) : [];
    out.alive.push(enough ? live.length : NaN); out.typical.push(enough ? median(live.map((r) => r.vals[i])) : NaN);
    out.gap.push(two.length >= 20 ? median(two.map((r) => r.hi[i] - r.lo[i])) : NaN);
    out.down.push(both.length >= 20 ? (100 * both.filter((r) => r.vals[i] < r.vals[i - 52] - 1).length) / both.length : NaN);
  }
  return out;
}

/** Column places for `n` things across `wide`, the ones near `at` (a fraction, or null) given more room. */
export function lens(n: number, wide: number, at: number | null, full: number): Float64Array {
  const x = new Float64Array(n + 1), even = wide / Math.max(1, n);
  if (at === null || even >= full) { for (let i = 0; i <= n; i++) x[i] = i * even; return x; }
  const f = at * (n - 1), sig = 3.2, wt = Array.from({ length: n }, (_, i) => Math.exp(-(((i - f) / sig) ** 2))), sum = wt.reduce((a, b) => a + b, 0);
  const extra = Math.min(full - even, (wide * 0.5) / sum), small = (wide - extra * sum) / n;
  for (let i = 0; i < n; i++) x[i + 1] = x[i] + small + extra * wt[i];
  return x;
}
