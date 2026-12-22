// Loads the Rust engine (81 KB compressed). Text goes in, JSON comes out; there is no generated glue.
import url from "./waterfall.wasm?url";

type Exports = { memory: WebAssembly.Memory; alloc(n: number): number; run(p: number, n: number): number; release(p: number, n: number): void };
export type DealClass = {
  name: string; kind: "Debt" | "Preferred" | "Common" | "Options" | "Awards"; source: string; line: number; count: number; rank: number;
  owed: number; converts: number | null; sale: number; ipo: number; now: number;
};
export type Deal = {
  company: string; position: string; known: string; accession: string; newShares: number; salePrice: number; ipoPrice: number; solvent: boolean;
  classes: DealClass[]; xs: number[]; saleCurve: number[][]; ipoCurve: number[][]; turns: [number, number][];
};
export type ClausePrice = { class: number; clause: string; gain: number[] };
export type Move = { class: number; term: string; at: number; per1pct: number };
export type Verdict = { gap: number; cost: number; worst: number; endings: number; proof: number[]; nearest: number[]; implied: (number | null)[] };
export type Bid = { price: number; debt: number; equity: number; exitEquity: number; years: { revenue: number; ebitda: number; interest: number; tax: number; cash: number; debt: number }[] };

let module: Promise<WebAssembly.Module> | null = null;
let live: Exports | null = null;

async function start(): Promise<Exports> {
  module ??= fetch(url).then((r) => r.arrayBuffer()).then((b) => WebAssembly.compile(b));
  return (await WebAssembly.instantiate(await module, {})).exports as unknown as Exports;
}

export async function ask<T>(op: string, params: Record<string, string | number>, contract = ""): Promise<T> {
  const e = (live ??= await start());
  const head = [`op ${op}`, ...Object.entries(params).map(([k, v]) => `${k} ${v}`)].join("\n");
  const bytes = new TextEncoder().encode(`${head}\n\n${contract}`);
  try {
    const p = e.alloc(bytes.length);
    new Uint8Array(e.memory.buffer, p, bytes.length).set(bytes);
    const out = e.run(p, bytes.length);
    const n = new DataView(e.memory.buffer).getUint32(out, true);
    const text = new TextDecoder().decode(new Uint8Array(e.memory.buffer, out + 4, n));
    e.release(out, n + 4);
    const j = JSON.parse(text);
    if (j.error) throw new Error(j.error);
    return j as T;
  } catch (err) {
    if (err instanceof WebAssembly.RuntimeError) live = null;   // a crashed instance is not reused
    throw err;
  }
}
