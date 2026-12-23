// App state: one clock, a tiling layout, and a scheduler that keeps every panel consistent
// with the clock. All of it round-trips through the URL hash, so a pasted link reopens the
// exact view and date.
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { screen, need, saved, type Slice, type Frame } from "./db";
import type { Param } from "./sql";

export const FIRST_DAY = "2019-01-01";
export const TODAY = "2026-12-21";

export type Panel = { id: string; cmd: string };            // cmd is a terminal command, e.g. "MARK medallia"
export type Split = { dir: "row" | "col"; ratio: number; a: Node; b: Node };
export type Node = Panel | Split;
export const isSplit = (n: Node): n is Split => (n as Split).dir !== undefined;

type State = { day: string; layout: Node; focus: string };
// Desks: whole layouts on one key. Each opens on a day that shows what it is for.
export type Desk = { key: string; name: string; what: string; day: string; layout: string };
export const DESKS: Desk[] = [
  { key: "1", name: "MARKET", what: "Private credit and private shares, now", day: TODAY,
    layout: "R40(p1:WALL%20LOAN,C54(p2:BOOK%20databricks,p3:CROSS))" },
  { key: "2", name: "CREDIT", what: "One troubled loan and everyone who holds it", day: TODAY,
    layout: "R36(p1:WALL%20LOAN,C52(p2:BOOK%20medallia,R50(p3:MARK%20medallia,p4:GAP%20LOAN)))" },
  { key: "3", name: "VENTURE", what: "Four private companies as order books", day: TODAY,
    layout: "R50(C50(p1:BOOK%20anthropic,p2:BOOK%20databricks),C50(p3:BOOK%20stripe,p4:BOOK%20canva))" },
  { key: "4", name: "SVB 2022", what: "Banks, 100 days before Silicon Valley Bank failed", day: "2022-11-30",
    layout: "R42(p1:WALL%20BANK,C50(p2:BANK,p3:MARK%20bank%3A719739))" },
  { key: "5", name: "CONTRACT", what: "A startup's payout, worked out from its charter", day: "2024-11-20",
    layout: "R58(p1:DEAL%20servicetitan%20AT%207B,C55(p2:BOOK%20servicetitan,p3:MARK%20servicetitan))" },
  { key: "6", name: "REWIND", what: "Press play: four years of private-market opinions arriving", day: TODAY,
    layout: "R66(p1:REWIND,C50(p2:BOOK%20databricks,p3:BOOK%20medallia))" },
  { key: "7", name: "WORTH", what: "You own shares in a private company: what are they worth?", day: TODAY,
    layout: "R50(p1:WORTH%20databricks,p2:FIRST)" },
  { key: "8", name: "COMPANY", what: "One listed company: price, accounts, value and owners", day: TODAY,
    layout: "R52(C56(p1:STOCK%20NVDA,p2:FA%20NVDA),C56(p3:VALUE%20NVDA,p4:OWN%20NVDA))" },
  { key: "9", name: "SCREEN", what: "Type a rule and replay it over every listed company since 2019", day: TODAY,
    layout: "p1:SCREEN%20cap%20%3E%201B%20and%20roe%20%3E%2015%25%20and%20rank%28fcf_yield%29%20%3E%200.8" },
  { key: "0", name: "RATES", what: "The bonds that sank Silicon Valley Bank, priced any day", day: "2023-03-09",
    layout: "R50(p1:CURVE,C50(p2:BOND%201.5%25%2010%20BOUGHT%202021-06-30,p3:MARK%20bank%3A719739))" },
];

const subs = new Set<() => void>();
let state: State = { day: TODAY, layout: decodeLayout(DESKS[0].layout), focus: "p1" };

export function openDesk(d: Desk): void {
  set({ day: d.day, layout: decodeLayout(d.layout), focus: "p1" });
}

export function get(): State { return state; }
export function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
  writeHash();
}
export function useAppState(): State {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
}

// ---------------------------------------------------------------- layout edits

let nextId = 1;
export function newId(): string {
  const used = new Set(panels(state.layout).map((p) => p.id));
  while (used.has(`p${nextId}`)) nextId++;
  return `p${nextId}`;
}
export function panels(n: Node): Panel[] { return isSplit(n) ? [...panels(n.a), ...panels(n.b)] : [n]; }

function mapNode(n: Node, f: (p: Panel) => Node): Node {
  return isSplit(n) ? { ...n, a: mapNode(n.a, f), b: mapNode(n.b, f) } : f(n);
}
export function setCmd(id: string, cmd: string): void {
  set({ layout: mapNode(state.layout, (p) => (p.id === id ? { ...p, cmd } : p)) });
}
export function split(id: string, dir: "row" | "col", cmd: string): string {
  const nid = newId();
  set({ layout: mapNode(state.layout, (p) => (p.id === id ? { dir, ratio: 0.5, a: p, b: { id: nid, cmd } } : p)), focus: nid });
  return nid;
}
export function close(id: string): void {
  const drop = (n: Node): Node | null => {
    if (!isSplit(n)) return n.id === id ? null : n;
    const a = drop(n.a), b = drop(n.b);
    if (!a) return b; if (!b) return a;
    return { ...n, a, b };
  };
  const layout = drop(state.layout);
  if (layout) set({ layout, focus: panels(layout)[0].id });
}
export function resize(path: string, ratio: number): void {
  const walk = (n: Node, p: string): Node => {
    if (!isSplit(n)) return n;
    if (p === "") return { ...n, ratio: Math.min(0.85, Math.max(0.15, ratio)) };
    return p[0] === "a" ? { ...n, a: walk(n.a, p.slice(1)) } : { ...n, b: walk(n.b, p.slice(1)) };
  };
  set({ layout: walk(state.layout, path) });
}

// ---------------------------------------------------------------- URL

// #d=2022-11-30&f=p1&l=<layout>  where layout is compact: R55(p1:BANK,C50(...,...))
export function encodeLayout(n: Node): string {
  // A SCREEN rule has brackets of its own, and encodeURIComponent leaves those alone.
  if (!isSplit(n)) return `${n.id}:${encodeURIComponent(n.cmd).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"))}`;
  return `${n.dir === "row" ? "R" : "C"}${Math.round(n.ratio * 100)}(${encodeLayout(n.a)},${encodeLayout(n.b)})`;
}
export function decodeLayout(s: string): Node {
  let i = 0;
  const node = (): Node => {
    if (s[i] === "R" || s[i] === "C") {
      const dir = s[i] === "R" ? "row" : "col";
      const open = s.indexOf("(", i);
      const ratio = Number(s.slice(i + 1, open)) / 100;
      i = open + 1;
      const a = node(); if (s[i++] !== ",") throw new Error("bad layout");
      const b = node(); if (s[i++] !== ")") throw new Error("bad layout");
      return { dir, ratio, a, b };
    }
    const m = /^(p\d+):([^,()]*)/.exec(s.slice(i));
    if (!m) throw new Error("bad layout");
    i += m[0].length;
    return { id: m[1], cmd: decodeURIComponent(m[2]) };
  };
  const n = node();
  if (i !== s.length) throw new Error("bad layout");
  return n;
}
let writing = false, later = 0;
// Browsers limit how often a page may change its address, so a moving clock writes it once it rests.
function writeHash(): void {
  clearTimeout(later);
  later = window.setTimeout(writeNow, 300);
}
function writeNow(): void {
  const h = `#d=${state.day}&f=${state.focus}&l=${encodeLayout(state.layout)}`;
  if (location.hash !== h) { writing = true; history.replaceState(null, "", h); writing = false; }
}
export function readHash(): void {
  // Parsed by hand: URLSearchParams would decode the layout's escaped commands a second time.
  const parts = new Map(location.hash.slice(1).split("&").map((kv) => [kv.slice(0, kv.indexOf("=")), kv.slice(kv.indexOf("=") + 1)] as [string, string]));
  const p = { get: (k: string) => parts.get(k) ?? null };
  const patch: Partial<State> = {};
  const d = p.get("d");
  if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) patch.day = d;
  try { const l = p.get("l"); if (l) patch.layout = decodeLayout(l); } catch { /* keep the default */ }
  const f = p.get("f"); if (f) patch.focus = f;
  state = { ...state, ...patch };
}
window.addEventListener("hashchange", () => { if (!writing) { readHash(); subs.forEach((f) => f()); } });

// ---------------------------------------------------------------- queries

export type Result = { frame: Frame | null; day: string; ms: number; error?: string };

/**
 * Run a screen whenever its inputs change. Latest wins: while one query runs, newer requests
 * replace each other in a one-slot queue, and an answer for an old input is never shown over
 * a newer one. Dragging the clock therefore never paints a stale panel.
 */
type Job = { key: string; name: string; kinds: Slice[]; params: Record<string, Param> };

/** The answers behind a panel, by SQL file name, so the panel can offer them as CSV. */
export const Answers = createContext<Map<string, Frame>>(new Map());
export function useScreen(name: string | null, kinds: Slice[], params: Record<string, Param>): Result | null {
  const [res, setRes] = useState<Result | null>(null);
  const key = name ? `${name}|${kinds.join()}|${JSON.stringify(params)}` : "";
  const answers = useContext(Answers);
  const run = useRef({ busy: false, pending: null as Job | null, latest: "" });
  useEffect(() => {
    if (!name) return;
    const r = run.current;
    r.latest = key;
    const go = async (job: Job) => {
      r.busy = true;
      const t0 = performance.now();
      const day = String(job.params.day ?? "");
      try {
        let frame = saved(job.name, job.params);
        if (!frame) {
          await Promise.all(job.kinds.map(need));
          frame = await screen(job.name, job.params);
        }
        if (job.key === r.latest) answers.set(job.name, frame), setRes({ frame, day, ms: performance.now() - t0 });
      } catch (e) {
        if (job.key === r.latest) setRes({ frame: null, day, ms: 0, error: String(e) });
      }
      r.busy = false;
      const next = r.pending;
      r.pending = null;
      if (next && next.key !== job.key) go(next);
    };
    const job = { key, name, kinds, params };
    if (r.busy) r.pending = job; else go(job);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return res;
}

/** How an answer was reached, for the panel header. Saved answers take no time, so they say so. */
export const took = (ms: number) => (ms ? `${Math.max(1, Math.round(ms))} ms` : "prebuilt");
