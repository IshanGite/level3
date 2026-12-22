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
export type Row = Record<string, unknown>;
export const CLAIMS_URL = new URL("data/claims.parquet", document.baseURI).href;

let db: duckdb.AsyncDuckDB;
let conn: duckdb.AsyncDuckDBConnection;
const loaded = new Map<Kind, Promise<void>>();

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

/** Load one kind's rows on first use (only its row groups: the file is sorted by kind). */
export function need(kind: Kind): Promise<void> {
  let p = loaded.get(kind);
  if (!p) {
    p = open().then(() => serial(async () => {
      const stmt = await conn.prepare("INSERT INTO claims SELECT * FROM read_parquet('claims.parquet') WHERE kind = ?");
      await stmt.query(kind);
      await stmt.close();
    }));
    loaded.set(kind, p);
  }
  return p;
}

/** A query result read in place from Arrow columns: grids touch only the cells they draw. */
export type Frame = {
  names: string[];
  n: number;
  get(row: number, col: number): unknown;
  idx(name: string): number;
  rows(): Row[];
};

function frame(t: import("apache-arrow").Table): Frame {
  const names = t.schema.fields.map((f) => f.name);
  const cols = names.map((n) => t.getChild(n)!);
  const kinds = t.schema.fields.map((f) => String(f.type));
  const norm = (v: unknown, k: string): unknown => {
    if (v == null) return null;
    if (k.startsWith("Date")) return new Date(Number(v)).toISOString().slice(0, 10);
    if (typeof v === "bigint") return Number(v);
    return v;
  };
  const get = (r: number, c: number) => norm(cols[c].get(r), kinds[c]);
  return {
    names, n: t.numRows, get,
    idx: (name) => names.indexOf(name),
    rows: () => Array.from({ length: t.numRows }, (_, r) => Object.fromEntries(names.map((n, c) => [n, get(r, c)]))),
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
