// DuckDB runs in a Web Worker. The claims file is downloaded whole, beside the engine, and handed to it.
// Not HTTP range requests: GitHub Pages gzips .parquet, so it reports the compressed size and serves
// ranges of the compressed bytes, which a Parquet reader cannot use.
import * as duckdb from "@duckdb/duckdb-wasm";
import mvpWasm from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";
import mvpWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import ehWasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import ehWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import { SQL, bind, type Param } from "./sql";

export type Kind = "bank" | "loan" | "share";
/** A part of the data that is loaded on first use: one kind of claim, or one file about listed companies. */
export type Slice = Kind | "metrics" | "months" | "curve" | "crossover" | "lender" | "position"
  | "quarter" | "volume" | "factor" | "manager" | "alike" | "rule" | "terms" | "deal" | "star" | `${"price" | "facts" | "owners" | "metric" | "book" | "trait"}-${string}`;
export type Row = Record<string, unknown>;
export const CLAIMS_URL = new URL("data/claims.parquet", document.baseURI).href;

let db: duckdb.AsyncDuckDB;
let conn: duckdb.AsyncDuckDBConnection;
const loaded = new Map<Slice, Promise<void>>();

// Answers for the opening screen, saved at build time by pipeline/snapshot.py from the same SQL.
type Saved = { names: string[]; cols: unknown[][] };
export type Boot = { day: string; newest: string; weeks: [Kind, string, number][]; claims: number; screens: Record<string, Saved> };
export let boot: Boot = { day: "", newest: "", weeks: [], claims: 0, screens: {} };
export async function loadBoot(): Promise<void> {
  const r = await fetch(new URL("data/boot.json", document.baseURI));
  if (!r.ok) throw new Error(`boot.json: ${r.status}`);
  boot = await r.json();
}
export function saved(name: string, params: Record<string, Param>): Frame | null {
  const key = `${name}|${JSON.stringify(Object.fromEntries(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1))))}`;
  const s = boot.screens[key];
  if (!s) return null;
  const n = s.cols[0]?.length ?? 0;
  return {
    names: s.names, n, get: (r, c) => s.cols[c][r], idx: (x) => s.names.indexOf(x),
    rows: () => Array.from({ length: n }, (_, r) => Object.fromEntries(s.names.map((x, c) => [x, s.cols[c][r]]))),
    floats: (x) => floats(n, (r) => s.cols[s.names.indexOf(x)][r]),
  };
}

let opened: Promise<void> | null = null;
/** The engine starts once, after the first paint or on the first question the snapshot cannot answer. */
export function open(): Promise<void> { return (opened ??= start()); }

async function start(): Promise<void> {
  const file = fetch(CLAIMS_URL).then(async (r) => {
    if (!r.ok) throw new Error(`claims.parquet: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  });
  file.catch(() => {});   // reported where it is awaited, after the engine is up
  const bundle = await duckdb.selectBundle({
    mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
    eh: { mainModule: ehWasm, mainWorker: ehWorker },
  });
  db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(bundle.mainWorker!));
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  await db.registerFileBuffer("claims.parquet", await file);
  conn = await db.connect();
  // An empty table with the file's schema, filled kind by kind.
  await conn.query("CREATE TABLE claims AS SELECT * FROM read_parquet('claims.parquet') LIMIT 0");
  await conn.query(SQL.visible);
}

// The same files fill the same tables in pipeline/db.py.
const TABLE: Record<string, string> = { price: "t_close", facts: "t_fact", owners: "t_owner", metrics: "t_metric", metric: "t_metric", months: "t_month", curve: "t_curve", crossover: "t_cross", lender: "t_lender", position: "t_position",
  book: "t_book", quarter: "t_quarter", volume: "t_volume", factor: "t_factor", trait: "t_trait", manager: "t_manager", alike: "t_alike", rule: "t_rule", terms: "t_loan", deal: "t_deal", star: "t_star" };
const isKind = (s: Slice): s is Kind => s === "bank" || s === "loan" || s === "share";

/** Load a slice on first use. A failed download is forgotten, so the next question tries again. */
export function need(slice: Slice): Promise<void> {
  let p = loaded.get(slice);
  if (!p) {
    p = isKind(slice) ? open().then(() => serial(async () => {
      const stmt = await conn.prepare("INSERT INTO claims SELECT * FROM read_parquet('claims.parquet') WHERE kind = ?");
      await stmt.query(slice);
      await stmt.close();
    })) : listed(slice);
    p.catch(() => loaded.delete(slice));
    loaded.set(slice, p);
  }
  return p;
}
let everyMetric = false;
async function listed(slice: string): Promise<void> {
  const file = `${slice}.parquet`;
  const bytes = fetch(new URL(`data/listed/${file}`, document.baseURI)).then(async (r) => {
    if (!r.ok) throw new Error(`${file}: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  });
  bytes.catch(() => {});
  await open();
  await db.registerFileBuffer(file, await bytes);
  const table = TABLE[slice.split("-")[0]], fill = `INSERT INTO ${table} BY NAME SELECT * FROM read_parquet('${file}')`;
  await serial(async () => {
    // metric-NN holds some of the rows of metrics. Whichever comes second must not repeat them.
    if (slice.startsWith("metric-") && everyMetric) return;
    if (slice !== "metrics") { await conn.query(fill); return; }
    await conn.query("CREATE TABLE whole AS SELECT * FROM t_metric LIMIT 0");
    await conn.query(fill.replace(table, "whole"));
    await conn.query("DROP TABLE t_metric");
    await conn.query("ALTER TABLE whole RENAME TO t_metric");
    everyMetric = true;
  });
  await db.dropFile(file);
}

/** A query result read in place from Arrow columns: grids touch only the cells they draw. */
export type Frame = {
  names: string[];
  n: number;
  get(row: number, col: number): unknown;
  idx(name: string): number;
  rows(): Row[];
  /** A number column as one array, gaps as NaN. */
  floats(name: string): Float32Array;
};
const floats = (n: number, get: (r: number) => unknown) => Float32Array.from({ length: n }, (_, r) => { const v = get(r); return v == null ? NaN : Number(v); });

function frame(t: import("apache-arrow").Table): Frame {
  const names = t.schema.fields.map((f) => f.name);
  const cols = names.map((n) => t.getChild(n)!);
  const kinds = t.schema.fields.map((f) => String(f.type));
  const norm = (v: unknown, k: string): unknown => {
    if (v == null) return null;
    if (k.startsWith("Date")) return new Date(Number(v)).toISOString().slice(0, 10);
    if (typeof v === "bigint") return Number(v);
    if (k.startsWith("List")) return Array.from(v as Iterable<number>);
    return v;
  };
  const get = (r: number, c: number) => norm(cols[c].get(r), kinds[c]);
  return {
    names, n: t.numRows, get,
    idx: (name) => names.indexOf(name),
    rows: () => Array.from({ length: t.numRows }, (_, r) => Object.fromEntries(names.map((n, c) => [n, get(r, c)]))),
    floats: (name) => {
      const c = names.indexOf(name), out = new Float32Array(t.numRows);
      if (!kinds[c].startsWith("Float")) return floats(t.numRows, (r) => cols[c].get(r));
      let at = 0;
      for (const d of cols[c].data) {                            // straight from the column's own memory: gaps are bits in a mask
        out.set((d.values as Float64Array).subarray(0, d.length), at);
        if (d.nullCount) for (let i = 0, k = d.offset; i < d.length; i++, k++) if (!((d.nullBitmap[k >> 3] >> (k & 7)) & 1)) out[at + i] = NaN;
        at += d.length;
      }
      return out;
    },
  };
}

// One connection, one query at a time: panels queue here instead of interleaving in the worker.
let tail: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const next = tail.then(job, job);
  tail = next.catch(() => undefined);
  return next;
}

/** Run a named screen from sql/ with named parameters. */
export function screen(name: string, params: Record<string, Param>): Promise<Frame> {
  const src = SQL[name];
  if (!src) return Promise.reject(new Error(`no screen ${name}`));
  const { text, values } = bind(src, params);
  return serial(async () => {
    const stmt = await conn.prepare(text);
    try { return frame(await stmt.query(...values)); }
    finally { await stmt.close(); }
  });
}
