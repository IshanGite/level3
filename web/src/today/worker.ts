// The forecasts, off the page. A question with rows loads them; one with a line asks about the rows already loaded.
import { Engine, type Call, type Step } from "./engine";
import url from "./today.wasm?url";

export type Ask = { id: number; rows: Float64Array; one: boolean } | { id: number; line: number };
export type Reply = { id: number; ms: number } & ({ now: Call[]; past: Call[]; shifts: Map<number, number> } | { path: Step[] } | { error: string });

let engine: Promise<Engine> | null = null;
onmessage = async ({ data: q }: MessageEvent<Ask>) => {
  const t0 = performance.now(), say = (r: object) => postMessage({ id: q.id, ms: performance.now() - t0, ...r });
  try {
    if ("rows" in q) {
      engine = fetch(url).then((r) => r.arrayBuffer()).then((b) => Engine.start(b, q.rows));
      const e = await engine, now: Call[] = [];
      for (let a = 0; a < e.assets; a++) for (const c of e.now(a)) now.push(c);
      say({ now, past: q.one && e.assets ? e.past(0) : [], shifts: q.one && e.assets ? e.shifts(0) : new Map() });
    } else say({ path: (await engine!).path(0, q.line) });
  } catch (e) { say({ error: e instanceof Error ? e.message : String(e) }); }
};
