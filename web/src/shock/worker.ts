// The search, off the page. It works in short bursts, so a new question replaces the old one at once.
import { Engine, type Book, type Found } from "./engine";
import { breaks, check, type Verdict } from "./proof";
import url from "./shock.wasm?url";

export type Ask = { id: number; book: Book; recovery: number; k: number; seconds: number };
export type Reply = { id: number; ms: number; found: Found; resting: boolean } | { id: number; verdict: Verdict; claim: number; ms: number; resting: boolean } | { id: number; error: string };

let now = 0;
const say = (r: Reply) => postMessage(r);
const breathe = () => new Promise<void>((go) => setTimeout(go));

onmessage = async (m: MessageEvent<Ask>) => {
  const { id, book, recovery, k, seconds } = m.data;
  now = id;
  try {
    // A new engine for each question: WebAssembly memory never shrinks, so this is how the last search is let go.
    const engine = await Engine.start(await (await fetch(url)).arrayBuffer(), book);
    if (now !== id) return;
    const t0 = performance.now();
    let found = engine.ask(recovery, k), burst = 1;
    for (;;) {
      const ms = performance.now() - t0, resting = !found.done && ms > seconds * 1000;
      say({ id, ms, found, resting });
      if (found.done || resting) {
        if (found.impossible) return;
        await breathe();
        if (now !== id) return;
        const t1 = performance.now();
        const verdict = breaks(book, recovery, k, found.set) ? check(book, recovery, k, found.lower, engine.proof()) : { ok: false, cases: 0, why: "the set found does not break enough funds" };
        say({ id, verdict, claim: found.lower, ms: performance.now() - t1, resting });
        return;
      }
      await breathe();
      if (now !== id) return;
      const t1 = performance.now();
      found = engine.step(burst);
      const took = performance.now() - t1;
      burst = Math.max(1, Math.min(4000, Math.round(burst * Math.min(4, 90 / Math.max(1, took)))));
    }
  } catch (e) {
    say({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
