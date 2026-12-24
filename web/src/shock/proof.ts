// Checks the engine's proof without trusting the engine: this file shares no code with it, not even the arithmetic.
//
// The claim: no set of fewer than `claim` borrowers can push K funds under 150% coverage by its losses alone.
// The proof splits every possibility into cases. A case is a list of decisions ("this fund is one of the K",
// "this borrower fails") and a weight for each fund. For any weights at all, the number of failures is at least
//
//     failures already decided + the cheapest way to reach K funds, each costing weight x room
//       + the sum over undecided borrowers of min(0, 1 - weights x losses)
//
// so each case is settled by adding and multiplying whole numbers. If every case reaches the claim and the cases
// leave nothing out, the claim is true, however the engine came by it.
import type { Book } from "./engine";

const ONE = 2 ** 40;                                             // weights are whole numbers over this
export type Verdict = { ok: boolean; cases: number; why?: string };

type Sums = { room: Float64Array; start: Uint32Array; who: Uint32Array; loss: Float64Array };
/** Whole thousands of dollars: losses rounded down, room rounded up, so rounding can only make breaking a fund harder. */
function sums(b: Book, recovery: number): Sums {
  const room = new Float64Array(b.funds), start = new Uint32Array(b.names + 1), who: number[] = [], loss: number[] = [];
  for (let i = 0; i < b.funds; i++) room[i] = Math.max(-1, Math.floor((b.equity[i] - b.debt[i] / 2) / 1000)) + 1;
  const by: number[][] = Array.from({ length: b.names }, () => []);
  b.name.forEach((j, p) => by[j].push(p));
  by.forEach((ps, j) => {
    for (const p of ps) {
      const w = Math.floor((b.dollars[p] * (1 - recovery)) / 1000);
      if (w > 0) { who.push(b.fund[p]); loss.push(w); }
    }
    start[j + 1] = who.length;
  });
  return { room, start, who: Uint32Array.from(who), loss: Float64Array.from(loss) };
}

const whole = (x: number) => { if (!Number.isSafeInteger(x)) throw new Error("a number is too large to be exact"); return x; };

/** Does this set break at least k funds? */
export function breaks(b: Book, recovery: number, k: number, set: number[]): boolean {
  const s = sums(b, recovery), left = s.room.slice();
  for (const j of new Set(set)) for (let e = s.start[j]; e < s.start[j + 1]; e++) left[s.who[e]] -= s.loss[e];
  return left.reduce((n, x) => n + +(x <= 0), 0) >= k;
}

type Fork = { on: number; no: Fork | null; yes: Fork | null; shut: boolean };
const fork = (): Fork => ({ on: -1, no: null, yes: null, shut: false });
/** Every branch must end in a case, and a branch that forks must have both sides. */
function complete(root: Fork): boolean {
  const todo: (Fork | null)[] = [root];
  while (todo.length) {
    const f = todo.pop();
    if (!f) return false;
    if (!f.shut) { if (f.on < 0) return false; todo.push(f.no, f.yes); }
  }
  return true;
}

export function check(b: Book, recovery: number, k: number, claim: number, proof: Float64Array): Verdict {
  let cases = 0;
  const no = (why: string): Verdict => ({ ok: false, cases, why });
  try {
    const s = sums(b, recovery), n = b.funds, sets = proof[0];
    if (!Number.isInteger(sets) || sets < 0 || 1 + sets * n > proof.length) return no("the proof is cut short");
    for (let i = 1; i <= sets * n; i++) if (!(proof[i] >= 0) || !Number.isSafeInteger(proof[i])) return no("a weight is not a whole number, zero or more");
    const root = fork(), room = new Float64Array(n), reach = new Float64Array(n), fund = new Int8Array(n), live = new Uint8Array(n), name = new Int8Array(b.names);
    let at = 1 + sets * n;
    while (at < proof.length) {
      const set = proof[at], length = proof[at + 1], from = at + 2;
      at = from + length;
      if (!(set >= 0 && set < sets) || !(length >= 0) || !(at <= proof.length)) return no("a case is cut short");
      const u = proof.subarray(1 + set * n, 1 + (set + 1) * n);
      fund.fill(0); name.fill(0); room.set(s.room); reach.fill(0); live.fill(0);
      let taken = 0, here = root;
      for (let e = from; e < at; e++) {
        const code = proof[e], yes = code % 2 === 1, isName = Math.floor(code / 2) % 2 === 1, id = Math.floor(code / 4), side = isName ? name : fund;
        if (!(id < side.length) || side[id]) return no("a case decides something twice, or something that does not exist");
        side[id] = yes ? 1 : -1;
        if (isName && yes) { taken++; for (let p = s.start[id]; p < s.start[id + 1]; p++) room[s.who[p]] -= s.loss[p]; }
        const on = Math.floor(code / 2);
        if (here.on < 0) here.on = on; else if (here.on !== on) return no("two cases split the same place differently");
        here = yes ? (here.yes ??= fork()) : (here.no ??= fork());
      }
      here.shut = true;
      cases++;

      for (let j = 0; j < b.names; j++) if (!name[j]) for (let p = s.start[j]; p < s.start[j + 1]; p++) reach[s.who[p]] += s.loss[p];
      let still = k, total = taken * ONE, dead = false;
      const cost: number[] = [];
      for (let i = 0; i < n; i++) {
        if (fund[i] < 0) continue;                               // ruled out, so breaking it would not count
        if (room[i] <= 0) { still--; continue; }                 // under the floor already
        if (reach[i] < room[i]) { if (fund[i] > 0) dead = true; continue; }   // cannot be broken any more
        live[i] = 1;
        const c = whole(u[i] * room[i]);
        if (fund[i] > 0) { still--; total = whole(total + c); } else cost.push(c);
      }
      if (dead || cost.length < still) continue;                 // nothing in this case breaks K funds
      cost.sort((x, y) => x - y);
      for (let i = 0; i < still; i++) total = whole(total + cost[i]);
      for (let j = 0; j < b.names; j++) {
        if (name[j]) continue;
        let left = ONE;
        for (let p = s.start[j]; p < s.start[j + 1]; p++) { const i = s.who[p]; if (live[i]) left = whole(left - whole(u[i] * Math.min(s.loss[p], room[i]))); }
        if (left < 0) total = whole(total + left);
      }
      if (Math.ceil(total / ONE) < claim) return no(`case ${cases} only shows ${Math.ceil(total / ONE)}`);
    }
    return complete(root) ? { ok: true, cases } : no("the cases leave a possibility out");
  } catch (e) {
    return no(e instanceof Error ? e.message : String(e));
  }
}
