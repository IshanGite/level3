// One book under the risk model: from the database's rows to losses, their causes and replays of past crashes.
import { K, SECTORS, STYLES, type Holding, type Market, type Split } from "./engine";

export const SECTOR = ["Banks", "Insurance and brokers", "Property", "Energy", "Chemicals and materials", "Industry and services", "Consumer goods", "Retail and leisure",
  "Software and internet", "Chips and hardware", "Drugs", "Health care", "Telecoms and media", "Utilities", "Other"];
/** What the twelve styles mean when a book has a lot of them. */
export const STYLE = ["Large companies", "Giants and minnows", "Cheap for their profits", "Recent winners", "Debt-heavy", "Fast-growing", "Profitable", "Loss-making", "Chinese companies", "New to the market", "Exaggerates the market", "Jumpy shares"];
/** Loss on a bad day, in daily volatilities: measured on 2020 to 2024, then tested on 2025 and 2026. */
export const BAD = 1.7, WORSE = 2.65, YEAR = Math.sqrt(252);

export type Row = {
  cik: number; w: number; value: number; filed: number; shares: number; was: number; days: number; priced: string; sector: number; cap: number;
  at: number;                                                    // its place among the holdings the model covers, or -1
};
type Cells = { n: number; idx(name: string): number; get(r: number, c: number): unknown };
const n = (v: unknown) => (v == null ? NaN : Number(v));

/** Weights are shares of the covered book for a manager, and shares of the capital for a typed list. */
export function read(f: Cells, market: Market, size: number | null): { rows: Row[]; gone: Row[]; held: Holding[]; total: number; covered: number } {
  const c = (name: string) => { const k = f.idx(name); return (r: number) => f.get(r, k); };
  const cik = c("cik"), typed = c("typed"), value = c("value"), filed = c("filed_value"), shares = c("shares"), was = c("was"), days = c("days"), priced = c("priced"), sector = c("sector"), cap = c("cap"), own = c("own");
  const s = Array.from({ length: STYLES }, (_, j) => c(`s${j}`)), rows: Row[] = [], gone: Row[] = [], held: Holding[] = [], pick: number[] = [];
  let total = 0, covered = 0;
  for (let r = 0; r < f.n; r++) {
    const list = size != null, w = list ? n(typed(r)) : NaN, v = list ? w * size : n(value(r));
    const row: Row = { cik: n(cik(r)), w, value: v, filed: n(filed(r)), shares: n(shares(r)), was: n(was(r)), days: Math.abs(n(days(r))) * (list ? size : 1), priced: String(priced(r) ?? ""), sector: own(r) == null ? -1 : n(sector(r)), cap: n(cap(r)), at: -1 };
    if (!list && Number.isNaN(row.shares)) { gone.push(row); continue; }
    if (v) total += Math.abs(v);
    rows.push(row);
    if (own(r) == null || !v) continue;
    row.at = held.length; pick.push(r); covered += Math.abs(v);
    const x = new Float64Array(K);
    x[0] = 1; x[1 + row.sector] = 1;
    for (let j = 0; j < STYLES; j++) x[1 + SECTORS + j] = n(s[j](r)) / 40;
    held.push({ w, own: n(own(r)) ** 2 * market.loud, x });
  }
  if (size == null) for (const row of rows) if (row.at >= 0) held[row.at].w = row.w = row.value / covered;
  return { rows, gone, held, total, covered };
}

/** Where the risk comes from, as shares of the variance: the market, the sectors together, each style, and the companies themselves. */
export function causes(s: Split): { name: string; share: number; tilt: number }[] {
  const at = (k: number) => s.factor[k] / s.variance;
  let sector = 0, most = 0;
  for (let k = 1; k <= SECTORS; k++) { sector += at(k); if (Math.abs(s.b[k]) > Math.abs(s.b[1 + most])) most = k - 1; }
  return [{ name: "The whole market", share: at(0), tilt: s.b[0] }, { name: `Sectors, mostly ${SECTOR[most].toLowerCase()}`, share: sector, tilt: s.b[1 + most] },
    ...STYLE.map((name, j) => ({ name, share: at(1 + SECTORS + j), tilt: s.b[1 + SECTORS + j] })), { name: "The companies themselves", share: s.own / s.variance, tilt: NaN }];
}

/** How the book moves with the market: its beta, and the volatility left after a perfect hedge of the whole market. */
export function hedge(m: Market, s: Split): { beta: number; left: number } {
  let c = 0, k = 0;
  for (let i = 1; i < K; i++) { k += i - 1; c += s.b[i] * m.corr[k] * m.vol[i] * m.vol[0]; }               // corr[k] is (i, 0)
  const beta = s.b[0] + c / m.vol[0] ** 2;
  return { beta, left: Math.sqrt(Math.max(0, s.variance - (beta * m.vol[0]) ** 2)) };
}
/** What the book does if the market moves by `move`, each company by its own beta. */
export function ifMarket(m: Market, h: Holding[], move: number): number {
  const c = new Float64Array(K); c[0] = 1;
  for (let i = 1, k = 0; i < K; i++) { k += i - 1; c[i] = (m.corr[k] * m.vol[i]) / m.vol[0]; }
  const g = Math.log(1 + move);
  return h.reduce((a, q) => { let b = 0; for (let j = 0; j < K; j++) b += q.x[j] * c[j]; return a + q.w * Math.expm1(b * g); }, 0);
}

export type Path = { day: string[]; f: Float64Array };           // K returns a day, in logs
export const CRASHES = [
  { name: "Covid crash", title: "the Covid crash, 2020", from: "2020-02-19", to: "2020-03-23" },
  { name: "Vaccine day", title: "vaccine day, November 2020", from: "2020-11-06", to: "2020-11-09" },
  { name: "Rate rises", title: "the rate rises of 2022", from: "2022-01-03", to: "2022-10-12" },
  { name: "SVB failure", title: "the week Silicon Valley Bank failed, 2023", from: "2023-03-08", to: "2023-03-15" },
  { name: "Yen scare", title: "the yen scare, August 2024", from: "2024-07-31", to: "2024-08-05" },
  { name: "Tariff shock", title: "the tariff shock, April 2025", from: "2025-04-02", to: "2025-04-08" },
];
/** Today's book bought the evening of `from` and held to `to`: only what companies share, nothing particular to one of them. */
export function replay(p: Path, h: Holding[], from: string, to: string): { day: string[]; book: number[]; market: number[] } | null {
  const a = p.day.findIndex((d) => d > from);
  if (a < 1 || p.day[0] > from || p.day[p.day.length - 1] < to) return null;
  const sum = new Float64Array(K), out = { day: [p.day[a - 1]], book: [0], market: [0] };
  for (let t = a; t < p.day.length && p.day[t] <= to; t++) {
    for (let k = 0; k < K; k++) sum[k] += p.f[t * K + k];
    let v = 0;
    for (const q of h) { let r = 0; for (let k = 0; k < K; k++) r += q.x[k] * sum[k]; v += q.w * Math.expm1(r); }
    out.day.push(p.day[t]); out.book.push(v); out.market.push(Math.expm1(sum[0]));
  }
  return out;
}
/** The worst single day the shared forces have dealt this mix. */
export function worstDay(p: Path, b: ArrayLike<number>): { day: string; move: number } {
  let best = { day: "", move: 0 };
  p.day.forEach((day, t) => { let r = 0; for (let k = 0; k < K; k++) r += b[k] * p.f[t * K + k]; if (r < best.move) best = { day, move: r }; });
  return best;
}
