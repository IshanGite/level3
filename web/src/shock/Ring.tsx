// The contagion ring. Every lending fund stands on one circle, thinnest cover first, clockwise from the top. Its coverage is the ray
// pointing outwards; the white circle is the 150% test. Threads across the middle join funds that lend to the same borrowers,
// which is the road a loss travels. The borrowers that fail stand in the centre.
import { useEffect, useMemo, useRef, useState } from "react";
import { clip, FONT, INK, useBox, useDraw } from "../viz/canvas";
import { plate, ray, rgba } from "../viz/light";
import { count, longDate, money, pct } from "../format";
import { cover, coverText, type Pick, type World } from "./Shock";
import type { Spread } from "./engine";

const LOST = "#e76624", MODEL = "#a35a2e", CALM = "#2784c4", LO = 1, HI = 3, GAP = 0.11;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches, ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : 1 - (1 - t) ** 3), clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
type Props = { world: World; set: number[]; out: Spread | null; left: number; picked: Pick | null; onPick: (p: Pick | null) => void };
type Thread = { a: number; b: number; usd: number };

/** Dollars two funds have at work in the same borrowers: the smaller holding of each pair, added up. */
export function shared(book: World["book"]): Thread[] {
  const n = book.funds, by: Map<number, number>[] = Array.from({ length: book.names }, () => new Map()), sum = new Float64Array(n * n), out: Thread[] = [];
  for (let p = 0; p < book.dollars.length; p++) { const m = by[book.name[p]]; m.set(book.fund[p], (m.get(book.fund[p]) ?? 0) + book.dollars[p]); }
  for (const m of by) { const e = [...m]; for (let i = 0; i < e.length; i++) for (let j = i + 1; j < e.length; j++) { const [a, b] = e[i][0] < e[j][0] ? [e[i], e[j]] : [e[j], e[i]]; sum[a[0] * n + b[0]] += Math.min(a[1], b[1]); } }
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (sum[a * n + b] > 0) out.push({ a, b, usd: sum[a * n + b] });
  return out.sort((x, y) => y.usd - x.usd);
}

export function Ring({ world, set, out, left, picked, onPick }: Props) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), base = useRef<HTMLCanvasElement>(null), cv = useRef<HTMLCanvasElement>(null), [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const { funds, order, label, total, held, book } = world, n = funds.length;
  // The rounds worth showing: the last ones creep towards the answer without changing it.
  const stages = useMemo(() => { const all = out?.rounds ?? [], end = all[all.length - 1]?.lost ?? 0; return Math.max(1, Math.min(12, all.findIndex((r) => r.lost >= end * 0.999) + 1)); }, [out]);
  const last = stages, [at, setAt] = useState(1e9), now = Math.min(at, last), run = useRef(0), key = set.join();
  const play = () => {
    cancelAnimationFrame(run.current);
    if (calm()) { setAt(1e9); return; }
    let t0 = 0;
    const go = (t: number) => { t0 ||= t; const s = (t - t0) / 1000; setAt(s < 1.4 ? s / 1.4 : 1 + (s - 1.4) / 0.85); run.current = 1 + (s - 1.4) / 0.85 < 14 ? requestAnimationFrame(go) : 0; };
    setAt(0); run.current = requestAnimationFrame(go);
  };
  const stop = (s: number) => { cancelAnimationFrame(run.current); setAt(s); };
  // A new set of failures plays itself once it has stopped changing.
  useEffect(() => { if (!key || !out) return; const id = setTimeout(play, 350); return () => { clearTimeout(id); cancelAnimationFrame(run.current); }; }, [key, !out]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (at > last && run.current) { cancelAnimationFrame(run.current); run.current = 0; setAt(1e9); } }, [at, last]);

  const threads = useMemo(() => shared(book), [book]);
  const { hits, lost, whole } = useMemo(() => {
    const inSet = new Set(set), lost = new Float64Array(n), whole = new Map<number, number>(), hits: { fund: number; name: number; usd: number }[] = [];
    for (let p = 0; p < book.dollars.length; p++) if (inSet.has(book.name[p])) { const usd = book.dollars[p] * (1 - left); lost[book.fund[p]] += usd; whole.set(book.name[p], (whole.get(book.name[p]) ?? 0) + usd); hits.push({ fund: book.fund[p], name: book.name[p], usd }); }
    return { hits, lost, whole };
  }, [set, left, book]);

  const names = w > 430 && h > 300, R = Math.max(40, Math.min(w, h - 30) / 2 - (names ? 88 : 12)), deep = clamp(R * 0.3, 14, 62), r0 = R - deep, inner = r0 - 9, cx = w / 2, cy = (h - 26) / 2 + 2;
  const step = (2 * Math.PI - GAP * 2) / Math.max(1, n), place = useMemo(() => { const a = new Float64Array(n); order.forEach((i, k) => { a[i] = -Math.PI / 2 + GAP + (k + 0.5) * step; }); return a; }, [order, n, step]);
  const rr = (c: number) => r0 + ((clamp(c, LO, HI) - LO) / (HI - LO)) * deep, dot = (a: number, r: number): [number, number] => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  // Each failed borrower leans towards the funds it hurts, then gives its neighbours room.
  const core = useMemo(() => {
    const at = [...set].map((j) => { let x = 0, y = 0; for (const q of hits) if (q.name === j) { x += q.usd * Math.cos(place[q.fund]); y += q.usd * Math.sin(place[q.fund]); } return { j, a: Math.atan2(y, x) }; }).sort((p, q) => p.a - q.a);
    const room = (2 * Math.PI) / Math.max(1, at.length), lean = at.reduce((s, p, i) => s + Math.atan2(Math.sin(p.a - i * room), Math.cos(p.a - i * room)), 0) / Math.max(1, at.length);
    return new Map(at.map((p, i) => [p.j, lean + i * room]));
  }, [set, hits, place]);
  const mid = Math.max(16, inner * (set.length > 1 ? Math.min(0.5, 0.2 + set.length * 0.03) : 0)), seat = (j: number) => dot(core.get(j) ?? 0, mid);

  const over: Pick | null = useMemo(() => {
    if (!mouse) return null;
    let best = 13, hit: number | null = null;
    for (const j of set) { const [x, y] = seat(j), d = Math.hypot(mouse.x - x, mouse.y - y); if (d < best) { best = d; hit = j; } }
    if (hit !== null) return { name: hit };
    const dx = mouse.x - cx, dy = mouse.y - cy, r = Math.hypot(dx, dy);
    if (r < inner - 6 || r > R + (names ? 92 : 14)) return null;
    let a = Math.atan2(dy, dx) + Math.PI / 2; if (a < 0) a += 2 * Math.PI;
    const k = Math.floor((a - GAP) / step);
    return k >= 0 && k < n ? { fund: order[k] } : null;
  }, [mouse, set, cx, cy, inner, R, n]);                          // eslint-disable-line react-hooks/exhaustive-deps
  const on = over ?? picked, onFund = on && "fund" in on ? on.fund : -1, onName = on && "name" in on ? on.name : -1;
  const curve = (g: CanvasRenderingContext2D, a: number, b: number) => { const [x0, y0] = dot(place[a], inner), [x1, y1] = dot(place[b], inner); let d = Math.abs(place[a] - place[b]); if (d > Math.PI) d = 2 * Math.PI - d; const k = 1 - Math.sin(d / 2) * 0.96; g.moveTo(x0, y0); g.quadraticCurveTo(cx + (x0 + x1 - 2 * cx) * 0.5 * k * 1.1, cy + (y0 + y1 - 2 * cy) * 0.5 * k * 1.1, x1, y1); };

  // The standing web: who shares loans with whom.
  useDraw(base, w, h, (g) => {
    if (R < 50) return;
    const most = threads[0]?.usd ?? 1, few = threads.slice(0, 900);
    for (let k = 0; k < 5; k++) {
      g.strokeStyle = rgba(CALM, (onFund >= 0 || onName >= 0 ? 0.4 : 1) * (0.1 + k * 0.13)); g.lineWidth = k > 3 ? 1.1 : 0.7; g.beginPath();
      for (const t of few) if (Math.min(4, Math.floor(Math.sqrt(t.usd / most) * 5)) === k) curve(g, t.a, t.b);
      g.stroke();
    }
    if (onFund >= 0) { g.lineWidth = 1; for (const t of threads) if (t.a === onFund || t.b === onFund) { g.strokeStyle = rgba("#8acbf1", 0.25 + 0.75 * Math.sqrt(t.usd / most)); g.beginPath(); curve(g, t.a, t.b); g.stroke(); } }
  }, [threads, place, R, cx, cy, onFund, onName]);

  useDraw(cv, w, h, (g) => {
    if (R < 50) { g.font = `11px ${FONT}`; g.fillStyle = INK.low; g.textAlign = "center"; g.fillText("Make this panel larger", w / 2, h / 2); return; }
    const reach = ease(clamp(now / 0.55)), fell = ease(clamp((now - 0.5) / 0.5)), first = out?.rounds[0]?.lost ?? 0, end = out?.rounds[out.rounds.length - 1]?.lost ?? first;
    // Between rounds each fund moves along its own path in step with the total: the engine reports the total after every round and each fund at the end.
    const roundLost = (r: number) => { const q = out?.rounds, i = Math.min(Math.floor(r), stages - 1); if (!q) return 0; if (r >= stages) return end; const a = q[i].lost, b = i + 1 >= stages ? end : q[i + 1].lost; return a + (b - a) * ease(r - Math.floor(r)); };
    const sold = now <= 1 || end <= first ? 0 : clamp((roundLost(now - 1) - first) / (end - first)), wave = Math.floor(now - 1), part = now - 1 - wave;
    // The scale.
    for (const c of [1, 1.5, 2, 3]) {
      const r = rr(c), test = c === 1.5; g.strokeStyle = test ? "#fff" : INK.line; g.lineWidth = test ? 1.2 : 1; g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2 + GAP * 0.8, 1.5 * Math.PI - GAP * 0.8); g.stroke();
      if (deep > 34 || test) { g.font = `${test ? 11 : 9}px ${FONT}`; g.textAlign = "center"; g.fillStyle = test ? "#fff" : INK.low; g.fillText(c === 3 ? "300%+" : pct(c), cx, cy - r + 1); }
    }
    // Losses run from the failures out to the lenders.
    const widest = Math.max(1, ...hits.map((q) => q.usd)), dim = onFund >= 0 || onName >= 0;
    for (const q of hits) {
      const [x0, y0] = seat(q.name), a = place[q.fund], [x1, y1] = dot(a, inner), [mx, my] = dot(a, inner * 0.55), mine = onFund === q.fund || onName === q.name, big = Math.sqrt(q.usd / widest);
      const len = Math.hypot(x1 - x0, y1 - y0) * 1.25;
      g.strokeStyle = mine ? "#ffd2ad" : rgba(LOST, dim ? 0.14 : 0.35 + 0.65 * big); g.lineWidth = mine ? 1.6 : 0.6 + 1.5 * big;
      g.setLineDash(reach < 1 ? [len * reach, len * 2] : []); g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my, x1, y1); g.stroke();
      // While they fall, a bright grain rides each thread.
      if (reach < 1 && reach > 0.02) { const t = reach, X = (1 - t) ** 2 * x0 + 2 * t * (1 - t) * mx + t * t * x1, Y = (1 - t) ** 2 * y0 + 2 * t * (1 - t) * my + t * t * y1; g.fillStyle = "#fff"; g.fillRect(X - 1, Y - 1, 2, 2); }
    }
    g.setLineDash([]);
    // Then the selling runs along the threads the funds share.
    if (out && wave >= 0 && now < last && end > first) {
      const most = threads[0]?.usd ?? 1; let drawn = 0;
      for (const t of threads) {
        const sa = out.when[t.a] >= 0 && out.when[t.a] <= wave, sb = out.when[t.b] >= 0 && out.when[t.b] <= wave;
        if (!sa && !sb) continue;
        if (++drawn > 170) break;
        g.strokeStyle = rgba(LOST, (0.12 + 0.6 * Math.sqrt(t.usd / most)) * (1 - part * 0.6)); g.lineWidth = 0.9; g.beginPath(); curve(g, t.a, t.b); g.stroke();
        const [from, to] = sa ? [t.a, t.b] : [t.b, t.a], [x0, y0] = dot(place[from], inner), [x1, y1] = dot(place[to], inner);
        let d = Math.abs(place[from] - place[to]); if (d > Math.PI) d = 2 * Math.PI - d; const k = (1 - Math.sin(d / 2) * 0.96) * 0.55, mx = cx + (x0 + x1 - 2 * cx) * k, my = cy + (y0 + y1 - 2 * cy) * k;
        g.fillStyle = "#ffe3cc"; for (const s of [0, 0.06]) { const u = clamp(part - s); g.fillRect((1 - u) ** 2 * x0 + 2 * u * (1 - u) * mx + u * u * x1 - 0.9, (1 - u) ** 2 * y0 + 2 * u * (1 - u) * my + u * u * y1 - 0.9, 1.8, 1.8); }
      }
    }
    // The funds.
    const arc = step * 0.36, fs = clamp(step * (R + 8) * 0.92, 7, 11);
    order.forEach((i) => {
      const f = funds[i], a = place[i], mine = onFund === i || (onName >= 0 && hits.some((q) => q.fund === i && q.name === onName)), when = out ? out.when[i] : -1, down = when === 0 ? now >= 1 : when > 0 && now >= 1 + when;
      const c0 = cover(f.equity, f.debt), c1 = cover(f.equity - lost[i] * fell, f.debt), c2 = out ? cover(f.equity - lost[i] * fell + (out.equity[i] - (f.equity - lost[i])) * sold, f.debt) : c1;
      g.globalAlpha = dim && !mine ? 0.35 : 1;
      ray(g, cx, cy, r0, rr(c2), a - arc, a + arc, down ? LOST : CALM);
      ray(g, cx, cy, rr(c2), rr(c1), a - arc * 0.55, a + arc * 0.55, MODEL, false);
      ray(g, cx, cy, rr(c1), rr(c0), a - arc * 0.55, a + arc * 0.55, LOST, false);
      if (c0 > c2 + 0.01 && rr(c0) - rr(c2) > 1.5) { g.strokeStyle = rgba("#8acbf1", 0.75); g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, rr(c0), a - arc, a + arc); g.stroke(); }
      // Its seat on the circle: hollow while it stands, lit when it is under the test.
      g.beginPath(); g.arc(cx, cy, inner + 4, a - arc, a + arc); g.lineWidth = down ? 4 : 1; g.strokeStyle = down ? (when === 0 ? "#ff8a4a" : "#b3612f") : mine ? "#fff" : INK.axis; g.stroke();
      if (names && (step * R > 7.4 || down || mine)) {
        const [x, y] = dot(a, R + 7), flip = Math.cos(a) < 0; g.save(); g.translate(x, y); g.rotate(flip ? a + Math.PI : a); g.font = `${mine ? 600 : 400} ${fs}px ${FONT}`; g.textAlign = flip ? "right" : "left";
        g.fillStyle = mine ? "#fff" : down ? "#ffb98a" : lost[i] > 0 ? INK.ink : INK.mid; g.fillText(clip(g, f.name, 80), 0, 0.5); g.restore();
      }
      g.globalAlpha = 1;
    });
    // The failures: hollow diamonds as large as the money in them.
    const top = Math.max(1, ...set.map((j) => total[j]));
    for (const j of set) {
      const [x, y] = seat(j), s = (4 + 7 * Math.sqrt(total[j] / top)) * Math.min(1, 0.3 + reach), mine = onName === j;
      for (const [k, c] of [[s + 3, "#000"], [s, mine ? "#fff" : "#ff8a4a"], [s * 0.45, mine ? "#fff" : "#ffd2ad"]] as const) { g.beginPath(); g.moveTo(x, y - k); g.lineTo(x + k, y); g.lineTo(x, y + k); g.lineTo(x - k, y); g.closePath(); if (c === "#000") { g.fillStyle = c; g.fill(); } else { g.strokeStyle = c; g.lineWidth = 1.2; g.stroke(); } }
      if ((set.length <= 12 && inner > 95) || mine) { const a = core.get(j) ?? 0, side = Math.cos(a) >= 0 ? 1 : -1, t = clip(g, label[j], 120); g.font = `${mine ? 600 : 500} 11px ${FONT}`; const tw = g.measureText(t).width; g.fillStyle = "#000c"; g.fillRect(side > 0 ? x + s + 3 : x - s - 7 - tw, y - 7, tw + 4, 14); g.textAlign = side > 0 ? "left" : "right"; g.fillStyle = mine ? "#fff" : "#ffd2ad"; g.fillText(t, x + side * (s + 5), y + 0.5); }
    }
    // The reading at the top left, while there is room beside the circle.
    if (cx - R - 88 > 70 || h > 520) {
      const r = out?.rounds[Math.min(Math.max(0, Math.floor(now - 1)), (out?.rounds.length ?? 1) - 1)], settled = now >= last, final = out?.rounds[out.rounds.length - 1], q = now < 1 ? null : settled ? final : r, usd = now < 1 ? first * fell : settled ? end : roundLost(now - 1);
      g.textAlign = "left"; g.font = `11px ${FONT}`; g.fillStyle = INK.mid; g.fillText(now < 1 ? "The borrowers fail" : settled ? (end > first ? "After all the selling" : "No fund has to sell") : wave ? `Round ${wave} of selling` : "The losses land", 10, 14);
      g.font = `600 30px ${FONT}`; g.fillStyle = "#fff"; g.fillText(q ? count(q.breached) : "0", 10, 38); g.font = `11px ${FONT}`; g.fillStyle = INK.mid; g.fillText("funds under 150%", 10, 58);
      g.font = `600 17px ${FONT}`; g.fillStyle = "#ffb274"; g.fillText(money(usd), 10, 78); g.font = `11px ${FONT}`; g.fillStyle = INK.mid; g.fillText("lost by the funds", 10, 94);
    }
    if (!mouse || !over) return;
    const text = "fund" in over ? (() => {
      const i = over.fund, f = funds[i], b = cover(f.equity - lost[i], f.debt), c = out ? cover(out.equity[i], f.debt) : b, near = threads.find((t) => t.a === i || t.b === i);
      return [f.name, `${money(f.assets)} assets, ${money(f.debt)} debt at ${longDate(f.asOf)}`, `coverage ${coverText(cover(f.equity, f.debt))} as filed`, lost[i] > 0 ? `${coverText(b)} after losing ${money(lost[i])}` : "holds none of the failed borrowers",
        ...(out && c < b - 5e-4 ? [`${coverText(c)} once others sell${out.share[i] > 0 ? "" : ", without selling itself"}`] : []), ...(out && out.share[i] > 0 ? [`sells ${pct(out.share[i])} of its loans to get back to 150%`] : []),
        ...(near ? [`most in common with ${funds[near.a === i ? near.b : near.a].name}: ${money(near.usd)}`] : [])];
    })() : [label[over.name], `${money(total[over.name])} held by ${held[over.name]} fund${held[over.name] > 1 ? "s" : ""}`, `${money(whole.get(over.name) ?? 0)} lost if it fails`, "click for each of them"];
    g.font = `12px ${FONT}`; const tw = Math.max(...text.map((t) => g.measureText(t).width)) + 18, th = text.length * 15 + 9, tx = clamp(mouse.x + 16, 2, w - tw - 4), ty = clamp(mouse.y + 16, 2, h - th - 4);
    plate(g, tx, ty, tw, th);
    g.textAlign = "left"; text.forEach((t, i) => { g.fillStyle = i ? INK.mid : INK.hi; g.fillText(t, tx + 9, ty + 12 + i * 15); });
  }, [world, hits, lost, out, now, stages, onFund, onName, mouse, R, cx, cy, names]);

  const tell = `${count(out?.rounds[0]?.breached ?? 0)} of ${n} funds fall under 150% when ${set.length} borrowers fail, ${count(out?.rounds[out.rounds.length - 1]?.breached ?? 0)} after selling`;
  return (
    <div className="ringed">
      <div className="viz pick" ref={box} role="img" aria-label={tell} onMouseMove={(e) => { const r = box.current!.getBoundingClientRect(); setMouse({ x: e.clientX - r.left, y: e.clientY - r.top }); }} onMouseLeave={() => setMouse(null)} onClick={() => onPick(over)}><canvas ref={base} /><canvas ref={cv} /></div>
      <div className="deck"><button className="go" onClick={play}>Play again</button><button aria-pressed={now === 1} onClick={() => stop(1)}>Losses land</button>
        {Array.from({ length: Math.max(0, last - 2) }, (_, k) => <button key={k} title={`After round ${k + 1} of selling`} aria-pressed={now === k + 2 && now < last} onClick={() => stop(k + 2)}>{k + 1}</button>)}{last > 1 && <button aria-pressed={now >= last} onClick={() => stop(1e9)}>Settled</button>}</div>
    </div>
  );
}
