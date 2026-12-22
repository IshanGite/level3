// Loads the time-travel engine (Rust, no generated glue) and its tape: every loan and share value ever
// filed, packed. Results are read in place from the engine's memory; the picture is never copied by JavaScript.
import url from "./rewind.wasm?url";
import { need, screen } from "../db";
import { ms, iso, DAY } from "../viz/canvas";

type Exports = {
  memory: WebAssembly.Memory; alloc(n: number): number; load(p: number, n: number): number; text(): number; text_len(): number;
  seek(day: number): number; points(): number; points_len(): number; first_share(): number; stats(): number; about(): number; totals(): number;
  describe(slot: number): number; history(from: number, to: number): number; jump_around(n: number, seed: number): void;
};
export type Total = { quotes: number; instruments: number; cents: number; lowCents: number; contested: number; disagreement: number | null };
export type Totals = { hash: string; loan: Total; share: Total };
export type Quote = { instrument: number; holder: string; holderName: string; value: number; cents: number; asOf: number; filed: number; accession: string; cik: number };
export type Stat = { median: number; low: number; high: number; cents: number; quotes: number; holders: number };
type About = { first: number; last: number; events: number; stretches: number; filings: number; holders: number; memory: number; instruments: [string, string, string][] };
export type Check = { day: string; instruments: number; quotes: number; wrong: string[]; sqlMs: number };

export const dayNo = (d: string) => Math.round(ms(d) / DAY);
export const dayOf = (n: number) => iso(n * DAY);

export class Rewind {
  readonly about: About;
  readonly startMs: number;
  private e: Exports;
  constructor(e: Exports, tape: Uint8Array) {
    const t0 = performance.now(), p = e.alloc(tape.length);
    new Uint8Array(e.memory.buffer, p, tape.length).set(tape);
    this.e = e;
    if (!e.load(p, tape.length)) throw new Error(`The tape could not be read: ${this.text()}`);
    this.startMs = performance.now() - t0;
    e.about();
    this.about = JSON.parse(this.text());
  }
  private text(): string { return new TextDecoder().decode(new Uint8Array(this.e.memory.buffer, this.e.text(), this.e.text_len())); }

  /** Move the whole market to one day. Returns how many quotes opened or closed on the way. */
  seek(day: number): number { return this.e.seek(day); }
  /** x, y, size, filed for every slot, straight from engine memory. Valid until the next call. */
  points(): Float32Array { return new Float32Array(this.e.memory.buffer, this.e.points(), this.e.points_len() * 4); }
  get firstShare(): number { return this.e.first_share(); }
  totals(): Totals { this.e.totals(); return JSON.parse(this.text()); }
  describe(slot: number): Quote | null { this.e.describe(slot); return JSON.parse(this.text()); }
  stat(i: number): Stat {
    const v = new DataView(this.e.memory.buffer, this.e.stats() + i * 40, 40), f = (o: number) => v.getFloat64(o, true);
    return { median: f(0), low: f(8), high: f(16), cents: Number(v.getBigInt64(24, true)), quotes: v.getUint32(32, true), holders: v.getUint32(36, true) };
  }
  /** Replays every day once: disagreement among lenders and among funds, in %, day by day. */
  history(from: number, to: number): { days: Float32Array; ms: number } {
    const t0 = performance.now(), p = this.e.history(from, to);
    return { ms: performance.now() - t0, days: new Float32Array(this.e.memory.buffer, p, (to - from + 1) * 2).slice() };
  }
  /** Average cost of one jump to a random day, in milliseconds. Timed as a batch: browser clocks are coarse on purpose. */
  jumpMs(n = 400): number {
    const t0 = performance.now();
    this.e.jump_around(n, (Math.random() * 2 ** 32) >>> 0);
    return (performance.now() - t0) / n;
  }

  /** Rebuild the same day from the filings with plain SQL and compare every instrument, bit for bit. */
  async check(day: string): Promise<Check> {
    await Promise.all([need("loan"), need("share")]);
    const t0 = performance.now(), f = await screen("market", { day }), sqlMs = performance.now() - t0;
    this.seek(dayNo(day));
    const sql = new Map(f.rows().map((r) => [`${r.asset}|${r.class}`, r])), wrong: string[] = [];
    let quotes = 0, instruments = 0;
    this.about.instruments.forEach(([key, name, cls], i) => {
      const s = this.stat(i), r = sql.get(`${key}|${cls}`);
      if (!s.quotes) { if (r) wrong.push(name); return; }
      instruments++; quotes += s.quotes;
      const same = r && s.median === r.median && s.low === r.low && s.high === r.high && s.quotes === r.quotes && s.holders === r.holders && String(s.cents) === r.cents;
      if (!same) wrong.push(name);
    });
    if (instruments !== sql.size) wrong.push(`${sql.size} instruments in SQL, ${instruments} here`);
    return { day, instruments, quotes, wrong, sqlMs };
  }
}

let one: Promise<Rewind> | null = null;
export function rewind(): Promise<Rewind> {
  return (one ??= (async () => {
    const [w, t] = await Promise.all([fetch(url), fetch(new URL("data/tape.l3t.gz", document.baseURI))]);
    if (!w.ok || !t.ok) throw new Error(`The tape could not be downloaded (${w.ok ? t.status : w.status}).`);
    const [code, raw] = await Promise.all([w.arrayBuffer(), t.arrayBuffer()]);
    const { instance } = await WebAssembly.instantiate(code, {});
    let bytes = new Uint8Array(raw);
    // Some hosts unpack .gz files on the way and some do not.
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    return new Rewind(instance.exports as unknown as Exports, bytes);
  })().catch((e) => { one = null; throw e; }));
}
