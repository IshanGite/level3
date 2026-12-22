// DuckDB runs in a Web Worker. The claims file stays on the static host; DuckDB reads it with
// HTTP range requests, so each kind of asset downloads only its own row groups, once, on first use.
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
export function open(): Promise<void> { return (opened ??= start().then(startStats)); }

async function start(): Promise<void> {
  const bundle = await duckdb.selectBundle({
    mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
    eh: { mainModule: ehWasm, mainWorker: ehWorker },
  });
  db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(bundle.mainWorker!));
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  // Range requests only: never fall back to downloading the whole file.
  await db.open({ filesystem: { allowFullHTTPReads: false, forceFullHTTPReads: false, reliableHeadRequests: true } });
  await db.registerFileURL("claims.parquet", CLAIMS_URL, duckdb.DuckDBDataProtocol.HTTP, false);
  conn = await db.connect();
  // An empty table with the file's schema (reads only the footer), filled kind by kind.
  await conn.query("CREATE TABLE claims AS SELECT * FROM read_parquet('claims.parquet') LIMIT 0");
  await conn.query(SQL.visible);
}

/** Download one kind's rows (only its row groups: the file is sorted by kind) into memory. */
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

/** Roughly how much of the file the browser has fetched: blocks DuckDB read from the network times block size. */
export async function fetched(): Promise<{ bytes: number; size: number }> {
  if (!fileSize) return { bytes: 0, size: 0 };
  const s = await db.exportFileStatistics("claims.parquet");
  let blocks = 0;
  // The worker returns a plain object, so decode the packed bytes as FileStatistics.getBlockStats
  // does: per block, byte 0 high nibble = cold reads, byte 1 low nibble = read-aheads.
  const bs = s.blockStats;
  const n = Math.ceil(fileSize / s.blockSize) || bs.length / 3;
  for (let i = 0; i < n && i * 3 + 1 < bs.length; i++) if ((bs[i * 3] >> 4) + (bs[i * 3 + 1] & 15) > 0) blocks++;
  return { bytes: blocks * s.blockSize, size: fileSize };
}

let fileSize = 0;
async function startStats(): Promise<void> {
  await db.collectFileStatistics("claims.parquet", true);
  const r = await fetch(CLAIMS_URL, { method: "HEAD" });
  fileSize = Number(r.headers.get("content-length") ?? 0);
}
