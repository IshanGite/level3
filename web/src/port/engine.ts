// The C++ risk engine in risk/, compiled to WebAssembly with a C++ standard library that expects a system underneath.
// The page has none, so the three file calls it links to are stubs that do nothing.
type Exports = {
  memory: WebAssembly.Memory; _initialize(): void; input(n: number): number; output(): number;
  split(holdings: number): number; trim(holdings: number, target: number, budget: number): number;
};

/** What every company shares: the whole market, 15 sectors and 12 styles. */
export const K = 28, SECTORS = 15, STYLES = 12;
/** `vol` a day; `corr` below the diagonal, row by row; `loud` turns a company's usual own variance into the current one. */
export type Market = { day: string; vol: number[]; corr: number[]; loud: number };
/** Share of capital (negative if short), own variance a day, and how much it has of each shared force. */
export type Holding = { w: number; own: number; x: Float64Array };
export type Split = { variance: number; own: number; b: Float64Array; factor: Float64Array; part: Float64Array };
export type Trim = { found: boolean; proven: boolean; least: number; cases: number; variance: number; trades: [number, number][]; proof: Float64Array };

export class Engine {
  private constructor(private x: Exports) {}

  static async start(wasm: BufferSource | WebAssembly.Module): Promise<Engine> {
    const mod = wasm instanceof WebAssembly.Module ? wasm : await WebAssembly.compile(wasm);
    const none = () => 0;
    const x = (await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none } })).exports as unknown as Exports;
    x._initialize();
    return new Engine(x);
  }

  private put(m: Market, h: Holding[]) {
    const n = (K * (K + 1)) / 2 + h.length * (K + 2), at = this.x.input(n);      // may grow the memory, so the view comes after
    const v = new Float64Array(this.x.memory.buffer, at, n);
    let p = 0, c = 0;
    for (let i = 0; i < K; i++) for (let j = 0; j <= i; j++) v[p++] = i === j ? m.vol[i] : m.corr[c++];
    for (const q of h) { v[p++] = q.w; v[p++] = q.own; v.set(q.x, p); p += K; }
  }
  private take(n: number) { return new Float64Array(this.x.memory.buffer, this.x.output(), n).slice(); }

  split(m: Market, h: Holding[]): Split {
    this.put(m, h);
    const v = this.take(this.x.split(h.length));
    return { variance: v[0], own: v[1], b: v.subarray(2, 2 + K), factor: v.subarray(2 + K, 2 + 2 * K), part: v.subarray(2 + 2 * K) };
  }
  /** The fewest holdings to cut so that the variance is at most `target`, looking at no more than `budget` cases. */
  trim(m: Market, h: Holding[], target: number, budget = 4000): Trim {
    this.put(m, h);
    const v = this.take(this.x.trim(h.length, target, budget)), n = v[5];
    return { found: v[0] === 1, proven: v[1] === 1, least: v[2], cases: v[3], variance: v[4], trades: Array.from({ length: n }, (_, i) => [v[6 + 2 * i], v[7 + 2 * i]] as [number, number]), proof: v.subarray(6 + 2 * n) };
  }
}
