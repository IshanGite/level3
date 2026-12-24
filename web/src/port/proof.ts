// Checks the engine's answer without trusting the engine: this file shares no code with it, only the statement being proved.
//
// The claim: no `k` trades bring the variance down to `target`. A trade shrinks one holding toward zero, as far as it likes.
// With b the book's exposures and F the covariance of the shared forces, variance = b'Fb + the companies' own part. Since F is
// a covariance, (b-u)'F(b-u) >= 0 for any u, so b'Fb >= 2u'Fb - u'Fu. The right side adds up holding by holding, so the most
// k trades could ever save is the k largest savings taken one at a time. If even that misses the target, no k trades reach it.
// Where one u is not enough the proof splits on a holding, traded or left alone, and both halves must be settled.
import { K, type Holding, type Market } from "./engine";

export type Verdict = { ok: boolean; cases: number; why?: string };

function covariance(m: Market): number[][] {
  const f = Array.from({ length: K }, () => new Array<number>(K).fill(0));
  let c = 0;
  for (let i = 0; i < K; i++) { f[i][i] = m.vol[i] ** 2; for (let j = 0; j < i; j++) f[i][j] = f[j][i] = m.corr[c++] * m.vol[i] * m.vol[j]; }
  return f;
}
const mul = (f: number[][], u: ArrayLike<number>) => f.map((row) => { let s = 0; for (let j = 0; j < K; j++) s += row[j] * u[j]; return s; });

export function variance(m: Market, h: Holding[], w: (i: number) => number = (i) => h[i].w): number {
  const b = new Array<number>(K).fill(0);
  let own = 0;
  h.forEach((q, i) => { const z = w(i); for (let j = 0; j < K; j++) b[j] += z * q.x[j]; own += z * z * q.own; });
  const fb = mul(covariance(m), b);
  return own + b.reduce((s, x, j) => s + x * fb[j], 0);
}

/** Do these trades reach the target, each only making its holding smaller? */
export function reaches(m: Market, h: Holding[], trades: [number, number][], target: number): boolean {
  const to = new Map(trades);
  if (to.size !== trades.length) return false;
  for (const [i, z] of trades) if (!h[i] || z * h[i].w < 0 || Math.abs(z) > Math.abs(h[i].w) + 1e-12) return false;
  return variance(m, h, (i) => to.get(i) ?? h[i].w) <= target * (1 + 1e-9);
}

/** No `k` trades reach the target. */
export function check(m: Market, h: Holding[], target: number, k: number, proof: ArrayLike<number>): Verdict {
  if (k <= 0) return { ok: variance(m, h) > target, cases: 0 };
  const f = covariance(m), traded = new Set<number>(), kept = new Set<number>();
  let at = 0, cases = 0;
  const visit = (): string | null => {
    if (at >= proof.length) return "the proof stops early";
    const head = proof[at++];
    if (head >= 0) {
      if (!Number.isInteger(head) || head >= h.length || traded.has(head) || kept.has(head)) return "a split that is not one";
      traded.add(head);
      const a = traded.size <= k ? visit() : null;                              // more trades than allowed: nothing to settle
      traded.delete(head);
      if (a) return a;
      kept.add(head);
      const b = visit();
      kept.delete(head);
      return b;
    }
    if (at + K > proof.length) return "the proof stops early";
    const u = Array.from({ length: K }, (_, j) => proof[at + j]);
    at += K; cases++;
    const fu = mul(f, u), save: number[] = [];
    let low = 0;
    for (let j = 0; j < K; j++) low -= u[j] * fu[j];
    h.forEach((q, i) => {
      let p = 0;
      for (let j = 0; j < K; j++) p += q.x[j] * fu[j];
      const cost = (z: number) => q.own * z * z + 2 * p * z;
      const free = -p / q.own, z = q.w >= 0 ? Math.min(q.w, Math.max(0, free)) : Math.max(q.w, Math.min(0, free));
      low += traded.has(i) ? cost(z) : cost(q.w);
      if (!traded.has(i) && !kept.has(i)) save.push(cost(q.w) - cost(z));
    });
    save.sort((a, b) => b - a);
    for (const s of save.slice(0, k - traded.size)) low -= s;
    return low > target ? null : "a case that does not rule it out";
  };
  const why = visit() ?? (at === proof.length ? null : "the proof says more than it should");
  return why ? { ok: false, cases, why } : { ok: true, cases };
}
