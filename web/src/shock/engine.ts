// The Rust engine in shock/, compiled to WebAssembly. One copy runs on the page (what a failure does next);
// another runs in worker.ts (the search), so a long search never blocks the page.
type Exports = {
  memory: WebAssembly.Memory; input(n: number): number; output(): number;
  load(): number; spread(impact: number): number; ask(recovery: number, k: number): number; step(count: number): number; proof(): number;
};

/** Balance sheets and positions. Position p is `dollars[p]` of name `name[p]` held by fund `fund[p]`. */
export type Book = { funds: number; names: number; equity: Float64Array; debt: Float64Array; assets: Float64Array; fund: Uint32Array; name: Uint32Array; dollars: Float64Array };
export type Round = { breached: number; selling: number; lost: number; sold: number };
export type Spread = { settled: boolean; rounds: Round[]; price: Float64Array; share: Float64Array; equity: Float64Array; when: Float64Array };
export type Found = { done: boolean; impossible: boolean; lower: number; cases: number; inProof: number; set: number[] };

export class Engine {
  private constructor(private x: Exports, private book: Book) {}

  static async start(wasm: BufferSource | WebAssembly.Module, book: Book): Promise<Engine> {
    const mod = wasm instanceof WebAssembly.Module ? wasm : await WebAssembly.compile(wasm);
    const e = new Engine((await WebAssembly.instantiate(mod, {})).exports as unknown as Exports, book);
    const v = [book.funds, book.names];
    for (let i = 0; i < book.funds; i++) v.push(book.assets[i], book.equity[i], book.debt[i]);
    for (let p = 0; p < book.dollars.length; p++) v.push(book.fund[p], book.name[p], book.dollars[p]);
    e.put(v);
    if (!e.x.load()) throw new Error("the engine refused these balance sheets");
    return e;
  }
  private put(v: ArrayLike<number>) {
    const at = this.x.input(v.length);                         // may grow the memory, so the view comes after
    new Float64Array(this.x.memory.buffer, at, v.length).set(v);
  }
  private take(n: number): Float64Array {
    if (!n) throw new Error("the engine gave no answer");
    return new Float64Array(this.x.memory.buffer, this.x.output(), n).slice();
  }

  /** `keep` is what is left of each name, 0 to 1. */
  spread(keep: Float64Array, impact: number): Spread {
    this.put(keep);
    const v = this.take(this.x.spread(impact)), n = v[1], { funds, names } = this.book;
    let at = 2 + 4 * n;
    const next = (k: number) => v.subarray(at, (at += k));
    return {
      settled: v[0] === 1, rounds: Array.from({ length: n }, (_, r) => ({ breached: v[2 + 4 * r], selling: v[3 + 4 * r], lost: v[4 + 4 * r], sold: v[5 + 4 * r] })),
      price: next(names), share: next(funds), equity: next(funds), when: next(funds),
    };
  }
  private found(v: Float64Array): Found {
    return { done: v[0] === 1, impossible: v[1] === 1, lower: v[2], cases: v[3], inProof: v[4], set: Array.from(v.subarray(5)) };
  }
  ask(recovery: number, k: number): Found { return this.found(this.take(this.x.ask(recovery, k))); }
  step(count: number): Found { return this.found(this.take(this.x.step(count))); }
  proof(): Float64Array { return this.take(this.x.proof()); }
}
