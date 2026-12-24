// The Rust engine in today/, compiled to WebAssembly: what each holder's next filing should say, given everyone else's.
import type { Frame } from "../db";

type Exports = {
  memory: WebAssembly.Memory; input(n: number): number; output(): number;
  load(): number; now(asset: number): number; past(asset: number): number; path(asset: number, line: number): number; shifts(asset: number): number;
};
/** One forecast. `row` is the filing it starts from (for `past`, the filing it was about). `last`, `guess` and `band` are logs:
 *  the range runs from guess - band to guess + band. `news`: 0 nobody else has filed for a later date, 1 only the same fund family, 2 another firm.
 *  `blank`: this is its old value and not an estimate, 1 because its own filings are all older than the 160 newest the model reads,
 *  2 because others have filed in new shares since a split and it has not. */
export type Call = { row: number; last: number; guess: number; band: number; news: number; blank: number };
export type Step = Call & { day: number };

const DAY = 864e5, FIELDS = ["asset_id", "kind", "line_id", "class_id", "firm_id", "as_of", "known_since", "next", "value", "weight"];
/** The answer to sql/today.sql as the engine reads it, ten numbers a row. */
export function pack(f: Frame): Float64Array {
  const out = new Float64Array(f.n * 10), at = FIELDS.map((x) => f.idx(x));
  for (let r = 0; r < f.n; r++) for (let c = 0; c < 10; c++) {
    const v = f.get(r, at[c]);
    out[r * 10 + c] = c === 1 ? +(v === "share") : c >= 5 && c <= 7 ? Date.parse(String(v).slice(0, 10)) / DAY : c >= 8 ? Math.log(Number(v)) : Number(v);
  }
  return out;
}

const call = (v: Float64Array, i: number): Call => ({ row: v[i], last: v[i + 1], guess: v[i + 2], band: v[i + 3], news: v[i + 4], blank: v[i + 5] });

export class Engine {
  assets = 0;
  private constructor(private x: Exports) {}
  static async start(wasm: BufferSource, rows: Float64Array): Promise<Engine> {
    const e = new Engine((await WebAssembly.instantiate(await WebAssembly.compile(wasm), {})).exports as unknown as Exports);
    const at = e.x.input(rows.length);                         // may grow the memory, so the view comes after
    new Float64Array(e.x.memory.buffer, at, rows.length).set(rows);
    e.assets = e.x.load();
    return e;
  }
  private take(n: number): Float64Array { return new Float64Array(this.x.memory.buffer, this.x.output(), n).slice(); }
  private calls(n: number): Call[] {
    const v = this.take(n);
    return Array.from({ length: n / 6 }, (_, i) => call(v, 6 * i));
  }
  now(asset: number): Call[] { return this.calls(this.x.now(asset)); }
  past(asset: number): Call[] { return this.calls(this.x.past(asset)); }
  path(asset: number, line: number): Step[] {
    const v = this.take(this.x.path(asset, line));
    return Array.from({ length: v.length / 7 }, (_, i) => ({ day: v[7 * i] * DAY, ...call(v, 7 * i + 1) }));
  }
  /** What later share splits add to each row's log value, so old prices read in today's shares. */
  shifts(asset: number): Map<number, number> {
    const v = this.take(this.x.shifts(asset));
    return new Map(Array.from({ length: v.length / 2 }, (_, i) => [v[2 * i], v[2 * i + 1]]));
  }
}
