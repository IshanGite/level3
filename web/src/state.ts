// App state: one clock, a tiling layout, and a scheduler that keeps every panel consistent
// with the clock. All of it round-trips through the URL hash, so a pasted link reopens the
// exact view and date.
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { screen, need, saved, type Slice, type Frame } from "./db";
import type { Param } from "./sql";
import { decodeLayout, dock, drop, encodeLayout, find, freeId, insert, mapNode, panels, resizeAt, swap, type Drop, type Link, type Node } from "./desk/layout";
import { follow, subjectOf } from "./desk/link";
import { DESKS, TODAY } from "./desk/desks";

export { DESKS, FIRST_DAY, TODAY, type Desk } from "./desk/desks";
export { panels, type Panel, type Node } from "./desk/layout";

/** `full`: the panel that fills the screen, or "". */
type State = { day: string; layout: Node; focus: string; full: string };
type Undo = Pick<State, "day" | "layout" | "focus">;

const subs = new Set<() => void>();
let state: State = { day: TODAY, layout: decodeLayout(DESKS[0].layout), focus: "p1", full: "" };
let past: Undo[] = [], ahead: Undo[] = [], stamp = "", stamped = 0;

export function get(): State { return state; }
/** Change the state. `as` names the change so it can be undone; the same name again within a second is one step (a drag, a slider). */
export function set(patch: Partial<State>, as = ""): void {
  if (as) {
    const now = Date.now(), { day, layout, focus } = state;
    if (as !== stamp || now - stamped > 1000) { past = [...past.slice(-59), { day, layout, focus }]; ahead = []; }
    stamp = as; stamped = now;
  }
  state = { ...state, ...patch };
  const ids = panels(state.layout).map((p) => p.id);
  if (!ids.includes(state.focus)) state.focus = ids[0];
  if (state.full && !ids.includes(state.full)) state.full = "";
  subs.forEach((f) => f());
  writeHash();
}
export function useAppState(): State {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
}
function step(from: Undo[], to: Undo[]): void {
  const s = from.pop();
  if (!s) return;
  to.push({ day: state.day, layout: state.layout, focus: state.focus });
  stamp = "";
  set({ ...s, full: "" });
}
export const undo = () => step(past, ahead);
export const redo = () => step(ahead, past);
export const canUndo = () => past.length > 0;

export function openDesk(d: { day: string; layout: string }): void {
  set({ day: d.day, layout: decodeLayout(d.layout), focus: "p1", full: "" }, `desk ${d.layout}`);
}

// ---------------------------------------------------------------- layout edits

/** Change one panel's command. If the panel is linked, the panels it is linked to turn to the same subject. */
export function setCmd(id: string, cmd: string): void {
  const it = find(state.layout, id);
  if (!it || it.cmd === cmd) return;
  let layout = mapNode(state.layout, (p) => (p.id === id ? { ...p, cmd } : p));
  const was = subjectOf(it.cmd), is = subjectOf(cmd);
  if (it.link && is && !(was?.kind === is.kind && was.name.toUpperCase() === is.name.toUpperCase())) {
    layout = mapNode(follow(layout, it.link, cmd).layout, (p) => (p.id === id ? { ...p, cmd } : p));
  }
  set({ layout }, `cmd ${id} ${cmd.split(" ")[0]}`);
}
/** Offer a click in a linked panel to its group. False when nothing in the group could show it. */
export function tellGroup(id: string, cmd: string): boolean {
  const link = find(state.layout, id)?.link;
  const { layout, moved } = link ? follow(state.layout, link, cmd) : { layout: state.layout, moved: 0 };
  if (moved) set({ layout }, `group ${cmd}`);
  return moved > 0;
}
export function split(id: string, dir: "row" | "col", cmd: string): string {
  const nid = freeId(state.layout), link = find(state.layout, id)?.link;
  set({ layout: insert(state.layout, id, { id: nid, cmd, ...(link ? { link } : {}) }, dir === "row" ? "right" : "bottom"), focus: nid, full: "" }, `split ${nid}`);
  return nid;
}
export function close(id: string): void {
  const layout = drop(state.layout, id);
  if (layout) set({ layout, full: "" }, `close ${id}`);
}
export const resize = (path: string, ratio: number) => set({ layout: resizeAt(state.layout, path, ratio) }, `size ${path}`);
export function move(id: string, to: Drop): void {
  const layout = to.side === "swap" ? swap(state.layout, id, to.at!) : dock(state.layout, id, to.at, to.side);
  if (layout !== state.layout) set({ layout, focus: id }, `move ${id} ${Date.now()}`);
}
export const setLink = (id: string, link: Link | undefined) =>
  set({ layout: mapNode(state.layout, (p) => (p.id === id ? { id: p.id, cmd: p.cmd, ...(link ? { link } : {}) } : p)) }, `link ${id}`);
export const toggleFull = (id: string) => set({ focus: id, full: state.full === id ? "" : id });

// ---------------------------------------------------------------- saved layouts and recent commands, kept in this browser only

export type Saved = { name: string; day: string; layout: string };
const read = <T,>(k: string): T[] => { try { const v = JSON.parse(localStorage.getItem(k) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: it lasts until the tab closes */ } };
let mine: Saved[] = read<Saved>("level3.layouts").filter((x) => { try { decodeLayout(x.layout); return typeof x.name === "string"; } catch { return false; } });
let recent: string[] = read<string>("level3.recent").filter((x) => typeof x === "string");
export const savedLayouts = () => mine;
export const recentCmds = () => recent;
export function saveLayout(name: string): void {
  mine = [...mine.filter((x) => x.name !== name), { name, day: state.day, layout: encodeLayout(state.layout) }];
  write("level3.layouts", mine); state = { ...state }; subs.forEach((f) => f());
}
export function forgetLayout(name: string): void {
  mine = mine.filter((x) => x.name !== name);
  write("level3.layouts", mine); state = { ...state }; subs.forEach((f) => f());
}
export function remember(cmd: string): void {
  recent = [cmd, ...recent.filter((x) => x !== cmd)].slice(0, 12);
  write("level3.recent", recent);
}

// ---------------------------------------------------------------- URL

// #d=2022-11-30&f=p1&l=<layout>  see desk/layout.ts. z=p1 means that panel fills the screen.
let writing = false, later = 0;
// Browsers limit how often a page may change its address, so a moving clock writes it once it rests.
function writeHash(): void {
  clearTimeout(later);
  later = window.setTimeout(showHash, 300);
}
/** Put this view in the address bar now. */
export function showHash(): void {
  const h = `#d=${state.day}&f=${state.focus}${state.full ? `&z=${state.full}` : ""}&l=${encodeLayout(state.layout)}`;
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
  const ids = panels(patch.layout ?? state.layout).map((x) => x.id), f = p.get("f") ?? "", z = p.get("z") ?? "";
  patch.focus = ids.includes(f) ? f : ids[0];
  patch.full = ids.includes(z) ? z : "";
  state = { ...state, ...patch };
}
window.addEventListener("hashchange", () => { if (!writing && !location.hash.startsWith("#guide=")) { readHash(); subs.forEach((f) => f()); } });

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
  // A panel whose command changed starts a new set of answers; one that is still on screen belongs in it.
  useEffect(() => { if (name && res?.frame) answers.set(name, res.frame); }, [answers, name, res]);
  return res;
}

/** How an answer was reached, for the panel header. Saved answers take no time, so they say so. */
export const took = (ms: number) => (ms ? `${Math.max(1, Math.round(ms))} ms` : "prebuilt");
