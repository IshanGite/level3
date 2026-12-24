// The private loan market week by week, worked out once from every lender's claims. The WALL, the opening page and MARKET all draw it.
import { str } from "../format";
import { DAY, median, ms } from "./canvas";

export const WEEK = 7 * DAY;
/** One loan or bank. `vals` is the typical holder's value each week, `lo` and `hi` the furthest apart, NaN where nobody had a fresh one; `held` counts the holders behind it. */
export type Line = { key: string; name: string; vals: Float32Array; lo: Float32Array; hi: Float32Array; held: Uint8Array; now: number; year: number };
export type Weekly = { rows: Line[]; N: number; t0: number; share: number[] };

/** `worst` ranks a value: higher is more troubled. `line` is where trouble starts. The last week is always `now` itself. */
export function weekly(claims: Iterable<Record<string, unknown>>, now: number, years: number, bad: (v: number) => boolean, worst: (v: number) => number): Weekly {
  const by = new Map<string, Record<string, unknown>[]>();
  let t0 = Infinity;
  for (const r of claims) { const k = str(r.asset), list = by.get(k); if (list) list.push(r); else by.set(k, [r]); t0 = Math.min(t0, ms(r.known_since)); }
  t0 = Math.max(t0, now - years * 365 * DAY);
  const N = Math.max(2, Math.ceil((now - t0) / WEEK) + 1), rows: Line[] = [];
  for (const [key, list] of by) {
    // Each holder's newest public value, week by week, dropped at 200 days old: the BOOK's rule.
    const who = new Map<string, { from: number; asOf: number; v: number }[]>();
    for (const c of list) { const id = str(c.holder), mine = who.get(id), o = { from: ms(c.known_since), asOf: ms(c.as_of), v: Number(c.value) }; if (mine) mine.push(o); else who.set(id, [o]); }
    const [vals, lo, hi] = [0, 1, 2].map(() => new Float32Array(N).fill(NaN)), held = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const t = i === N - 1 ? now : t0 + i * WEEK, got: number[] = [];
      for (const one of who.values()) {
        let best: { asOf: number; v: number } | null = null;
        for (const o of one) if (o.from <= t && t - o.asOf <= 200 * DAY && (!best || o.asOf >= best.asOf)) best = o;
        if (best) got.push(best.v);
      }
      if (got.length) { vals[i] = median(got); lo[i] = Math.min(...got); hi[i] = Math.max(...got); held[i] = got.length; }
    }
    if (vals.some((v) => !Number.isNaN(v))) rows.push({ key, name: str(list[0].asset_name), vals, lo, hi, held, now: vals[N - 1], year: vals[Math.max(0, N - 53)] });
  }
  const rank = (r: Line) => (Number.isNaN(r.now) ? 1e9 : -worst(r.now));
  rows.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const share = Array.from({ length: N }, (_, i) => {
    let n = 0, k = 0;
    for (const r of rows) if (!Number.isNaN(r.vals[i])) { n++; if (bad(r.vals[i])) k++; }
    return n >= 20 ? k / n : NaN;
  });
  return { rows, N, t0, share };
}
export const loans = (claims: Iterable<Record<string, unknown>>, now: number) => weekly(claims, now, 5, (v) => v < 90, (v) => -v);
export const banks = (claims: Iterable<Record<string, unknown>>, now: number) => weekly(claims, now, 7, (v) => v >= 0.25, (v) => v);
