// MARKET: the state of private credit and private shares on one page. Everything on it is linked: point at a loan, a lender or a value
// and the other pictures show the same one.
import { useEffect, useMemo, useRef, useState } from "react";
import { took, useScreen } from "../state";
import type { Open } from "../screens/Screens";
import { count, longDate, money, price, sharePrice, signedPct, str } from "../format";
import { clip, FONT, INK, iso, ms, timeTicks, useBox, useDraw } from "../viz/canvas";
import { lattice, lit, orb, plate, rgba, veil } from "../viz/light";
import { useCursor, useGrow } from "../viz/cursor";
import { Roll } from "../Roll";
import { loans, WEEK, type Weekly } from "../viz/market";
import { leaning, lens, pulse, shared, type Lean, type Shared } from "./pulse";

const ICE = "#5cb6f0", EMBER = "#ff8a4a", PALE = "#c9d6de";
const tone = (v: number) => (v >= 97 ? ICE : v >= 88 ? PALE : EMBER);
const plain = (s: string) => s.replace(/\s*\(.*\)$/, "");
const pts = (d: number, n = 1) => `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(n)}`;
/** A filer's shouted name, made readable: SAMBANOVA SYSTEMS INC becomes Sambanova Systems. */
const short = (s: string) => plain(s).replace(/,?\s+(INC|LLC|LTD|CORP|CO|PBC|LP|PLC|HOLDINGS|GROUP)\b\.?/gi, "").trim().replace(/\b[A-Z]{4,}\b/g, (x) => x[0] + x.slice(1).toLowerCase());
type Point = { x: number; y: number } | null;

export function MarketScreen({ day, open, setMeta }: { day: string; open: Open; setMeta: (m: string) => void }) {
  const wall = useScreen("wall", ["loan"], { day }), cross = useScreen("cross", ["loan"], { day }), tick = useScreen("ticker", ["loan", "share"], { day, limit: 60 });
  const week = useMemo(() => (wall?.frame?.n ? loans(wall.frame.rows(), ms(wall.day)) : null), [wall]);
  const list = useMemo(() => shared(cross?.frame?.rows() ?? [], week), [cross, week]), lean = useMemo(() => leaning(list), [list]), beats = useMemo(() => (week ? pulse(week) : null), [week]);
  const moves = useMemo(() => (tick?.frame?.rows() ?? []).filter((r) => r.kind === "share" && Math.abs(Number(r.change)) > 0.0005).sort((a, b) => Number(b.change) - Number(a.change)), [tick]);
  const [over, setOver] = useState<string | null>(null), [pinned, setPinned] = useState<string | null>(null), [who, setWho] = useState<string | null>(null);
  // Until one is chosen: the most troubled loan that at least four lenders still value.
  const first = useMemo(() => [...list].reverse().find((l) => l.marks.length >= 4) ?? list[list.length - 1], [list]);
  const it = list.find((l) => l.key === (over ?? pinned)) ?? first;
  useEffect(() => setMeta(cross?.frame ? `${count(list.length)} shared loans · ${lean.length} lenders · ${took(Math.max(cross.ms, wall?.ms ?? 0))}` : ""), [cross, wall, list, lean, setMeta]);
  const err = wall?.error ?? cross?.error ?? tick?.error;
  if (err) return <div className="empty">{err}</div>;
  if (cross?.frame && wall?.frame && !list.length && !moves.length) return <div className="empty"><b>No private values were public yet on {longDate(day)}.</b><br />Lenders’ filings start in October 2022. Move the clock forward.</div>;
  const under = list.filter((l) => l.mid < 90).length, say = { it, over, pinned, who, setOver, setWho, setPinned };
  return (
    <div className="mkt">
      <div className="beats">
        <Beat k="Loans with a value now" v={beats ? count(last(beats.alive)) : "–"} data={beats?.alive} week={week} hint="Private loans that at least one lender has valued in the last 200 days. A loan is here only if two lenders have reported it at some point." />
        <Beat k="Typical loan, per 100 owed" v={beats ? price(last(beats.typical), 2) : "–"} data={beats?.typical} week={week} hint="The middle loan's value. 100 means its lenders expect to be paid back in full." />
        <Beat k="Valued under 90" v={beats && last(beats.under) >= 0 ? `${price(last(beats.under))}%` : "–"} data={beats?.under} week={week} bad hint="The share of loans whose lenders say they will lose more than a tenth." />
        <Beat k="Worth less than a year ago" v={beats && last(beats.down) >= 0 ? `${price(last(beats.down), 0)}%` : "–"} data={beats?.down} week={week} bad hint="The share of loans whose value has fallen by more than one point in 52 weeks." />
        <Beat k="Typical gap between lenders" v={beats && last(beats.gap) >= 0 ? `${price(last(beats.gap), 2)} pts` : "–"} data={beats?.gap} week={week} bad hint="The same loan, valued by different lenders: how far the highest is above the lowest. A place to dig, not a signal." />
      </div>
      <Cliff list={list} {...say} open={open} head={list.length ? <><b>{count(under)} of {count(list.length)} shared loans are valued under 90.</b><span>Each loan stands at what its lenders say $100 of it is worth, best on the left. Every dot is one lender; the trail behind it is where it stood a year ago.</span></> : null} />
      {it ? <Card it={it} week={week} rows={wall?.frame?.rows()} day={wall?.day || day} who={who} setWho={setWho} open={open} held={!!pinned && it.key === pinned} /> : <div className="loan-card" />}
      <Movers rows={moves} open={open} />
      <Leaning rows={lean} it={it} live={!!(over ?? pinned)} who={who} setWho={setWho} setOver={setOver} open={open} />
    </div>
  );
}
const last = (a: number[]) => a[a.length - 1];

/** One figure and its own history: hairlines under a lit edge. */
function Beat({ k, v, data, week, bad, hint }: { k: string; v: string; data?: number[]; week: Weekly | null; bad?: boolean; hint: string }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), color = bad ? EMBER : ICE, [at, setAt] = useCursor(true), grow = useGrow(!!data, 900);
  const live = data?.filter((x) => !Number.isNaN(x)) ?? [], lo = Math.min(...live), hi = Math.max(...live), t0 = week?.t0 ?? 0, X = (i: number) => 1 + (i / Math.max(1, (data?.length ?? 2) - 1)) * (w - 5), Y = (x: number) => 4 + (1 - (x - lo) / (hi - lo || 1)) * (h - 9);
  const i = at !== null && data ? Math.max(0, Math.min(data.length - 1, Math.round((at - t0) / WEEK))) : -1, seen = i >= 0 && !Number.isNaN(data![i]);
  useDraw(cv, w, h, (g) => {
    if (!data || live.length < 2) return;
    const line = new Path2D(), area = new Path2D(); let from = -1, end = 0;
    data.forEach((x, j) => { if (Number.isNaN(x) || X(j) > grow * w) return; if (from < 0) { from = j; line.moveTo(X(j), Y(x)); area.moveTo(X(j), h); } else line.lineTo(X(j), Y(x)); area.lineTo(X(j), Y(x)); end = j; });
    if (from < 0) return;
    area.lineTo(X(end), h); area.closePath(); veil(g, area, X(from), X(end), 0, h, color, 0.55);
    g.lineWidth = 1.3; g.strokeStyle = lit(color, 0.35); g.stroke(line); orb(g, X(end), Y(data[end]), 3, color);
    if (seen) { g.fillStyle = "#fff"; g.fillRect(Math.round(X(i)), 0, 1, h); orb(g, X(i), Y(data[i]), 3, "#ffffff"); }
  }, [data, w, h, grow, i]);
  const unit = v.replace(/^[\d.,]+/, ""), places = v.split(".")[1]?.match(/^\d+/)?.[0].length ?? 0;
  return (
    <div className="beat" title={hint}>
      <span>{k}</span>{seen ? <b>{data![i].toFixed(places)}{unit}</b> : <Roll v={v} />}<i>{seen ? longDate(iso(t0 + i * WEEK)) : ""}</i>
      <div ref={box} onPointerMove={(e) => { if (data) setAt(t0 + ((e.nativeEvent.offsetX - 1) / Math.max(1, w - 5)) * (data.length - 1) * WEEK); }} onPointerLeave={() => setAt(null)}><canvas ref={cv} /></div>
    </div>
  );
}

type Say = { it?: Shared; over: string | null; pinned: string | null; who: string | null; setOver: (k: string | null) => void; setWho: (k: string | null) => void; setPinned: (k: string | null) => void };
/** Every shared loan, best to worst. Heights give the first points below par more room than the last ones. */
function Cliff({ list, it, over, pinned, who, setOver, setPinned, open, head }: Say & { list: Shared[]; open: Open; head: React.ReactNode }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [mouse, setMouse] = useState<Point>(null), [step, setStep] = useState<number | null>(null), grow = useGrow(list.length > 0 && w > 0, 1100);
  const L = 40, R = 14, T = 14, B = 14, n = list.length, pw = Math.max(1, w - L - R), low = Math.min(60, ...list.map((l) => Math.min(l.lo, l.was || 100))) - 3, high = Math.max(101, ...list.map((l) => l.hi));
  const Y = (v: number) => { const top = T + 26 * Math.min(1, (high - 100) / 6), k = Math.min(1, Math.max(0, (100 - v) / (100 - low))); return v >= 100 ? top - ((v - 100) / Math.max(1, high - 100)) * (top - T) : top + k ** 0.68 * (h - B - top); };
  const f = step !== null ? step / Math.max(1, n - 1) : mouse ? Math.max(0, Math.min(1, (mouse.x - L) / pw)) : null, xs = useMemo(() => lens(n, pw, f, 30), [n, pw, f]);
  const under = useMemo(() => { if (step !== null) return step; if (!mouse || mouse.x < L) return -1; let i = 0; while (i < n - 1 && xs[i + 1] < mouse.x - L) i++; return i; }, [mouse, step, xs, n]);
  const key = list[under]?.key ?? null; useEffect(() => { setOver(key); }, [key]);                                 // eslint-disable-line react-hooks/exhaustive-deps
  useDraw(cv, w, h, (g) => {
    const ticks = [100, 95, 90, 80, 70, 60, 50, 40, 30].filter((v) => v > low + 1); g.font = `500 11px ${FONT}`; g.textAlign = "right";
    for (const v of ticks) { g.fillStyle = v === 100 ? INK.hi : INK.mid; g.fillText(String(v), L - 12, Y(v)); }
    lattice(g, Array.from({ length: Math.floor(pw / 90) + 1 }, (_, i) => L + i * 90), ticks.map(Y), "#262e34");
    g.fillStyle = "#4d5a64"; for (let x = L; x < w - R; x += 3) g.fillRect(x, Math.round(Y(100)), 1, 1);
    const edge = new Path2D(); let began = false;
    list.forEach((l, i) => {
      if ((i + 0.5) / n > grow) return;
      const cw = xs[i + 1] - xs[i], x = L + xs[i] + cw / 2, mine = l.key === (over ?? pinned), held = who ? l.marks.find((m) => m.id === who) : undefined, dim = who ? (held ? 1 : 0.18) : over && !mine ? 0.62 : 1, c = tone(l.mid), y = Y(l.mid);
      // The trail back to a year ago: ticks that fade with distance.
      if (!Number.isNaN(l.was) && Math.abs(l.was - l.mid) > 0.4) {
        const from = Y(l.was), way = from < y ? -1 : 1, len = Math.abs(from - y), tc = l.was > l.mid ? EMBER : ICE, tw = Math.max(1, Math.min(5, cw * 0.34));
        for (let d = 3; d < len; d += 3) { g.fillStyle = rgba(tc, dim * (0.72 - 0.6 * (d / len))); g.fillRect(Math.round(x - tw / 2), Math.round(y + way * d), Math.max(1, Math.round(tw)), 1); }
      }
      if (l.hi - l.lo > 0.05) { g.fillStyle = rgba(c, 0.5 * dim); g.fillRect(Math.round(x), Math.round(Y(l.hi)), 1, Math.max(1, Math.round(Y(l.lo) - Y(l.hi)))); }
      const wide = cw > 13, k = l.marks.length;
      l.marks.forEach((m, j) => { const on = m === held, mx = wide ? x + ((j + 0.5) / k - 0.5) * (cw - 6) : x; orb(g, mx, Y(m.v), on ? 3 : wide ? 2.3 : Math.min(1.7, 0.8 + cw * 0.16), on ? "#ffffff" : c, dim); });
      if (began) edge.lineTo(x, y); else { edge.moveTo(x, y); began = true; }
      if (mine) { g.fillStyle = "#fff"; g.fillRect(Math.round(x - cw / 2), Math.round(y), Math.round(cw), 1); }
    });
    g.strokeStyle = "#ffffff2e"; g.lineWidth = 1; g.stroke(edge);
    // The far end is named, in the empty space the fall leaves.
    if (grow >= 1 && w > 560 && !who) {
      g.font = `500 12px ${FONT}`; g.textAlign = "right"; let ly = -99;
      for (let i = Math.max(0, n - 9); i < n; i++) {
        const l = list[i], x = L + (xs[i] + xs[i + 1]) / 2, y = Y(l.mid), mine = l.key === (over ?? pinned); if (y - ly < 16 || y < Y(80)) continue; ly = y;
        const tx = L + xs[Math.max(0, n - 9)] - 26; g.strokeStyle = mine ? "#fff" : "#39424a"; g.beginPath(); g.moveTo(x - 6, Math.round(y) + 0.5); g.lineTo(tx + 6, Math.round(y) + 0.5); g.stroke();
        g.fillStyle = "#000"; const t = `${plain(l.name)}`, tw = g.measureText(t).width, vw = g.measureText(price(l.mid)).width; g.fillRect(tx - tw - vw - 12, y - 8, tw + vw + 14, 16);
        g.fillStyle = "#ffb274"; g.fillText(price(l.mid), tx, y); g.fillStyle = mine ? "#fff" : INK.ink; g.fillText(t, tx - vw - 7, y);
      }
    }
    const l = list[under];
    if (l && (mouse || step !== null)) {
      const x = L + (xs[under] + xs[under + 1]) / 2, a = plain(l.name), b = `${price(l.mid)} · ${l.marks.length} lenders${l.hi - l.lo > 0.05 ? `, ${price(l.hi - l.lo)} apart` : " agree"}`;
      g.font = `600 13px ${FONT}`; const wa = g.measureText(a).width; g.font = `500 12px ${FONT}`; const bw = Math.max(wa, g.measureText(b).width) + 22, tx = Math.max(4, Math.min(w - bw - 4, x + (x > w * 0.6 ? -bw - 22 : 22))), ty = Math.min(h - 50, Math.max(4, Y(l.mid) + 24));
      plate(g, tx, ty, bw, 44); g.textAlign = "left"; g.fillStyle = "#fff"; g.font = `600 13px ${FONT}`; g.fillText(a, tx + 11, ty + 14); g.fillStyle = INK.mid; g.font = `500 12px ${FONT}`; g.fillText(b, tx + 11, ty + 31);
    }
  }, [list, w, h, xs, over, pinned, who, grow, under, it]);
  const key_ = (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (d && !e.shiftKey) { e.preventDefault(); const at = step ?? list.findIndex((l) => l.key === it?.key); setMouse(null); setStep(Math.max(0, Math.min(n - 1, at + d))); }
    else if (e.key === "Enter" && it) { e.preventDefault(); open(`BOOK ${it.key}`); } else if (e.key === "Escape" && step !== null) { e.preventDefault(); setStep(null); }
  };
  return (
    <div className="cliff" ref={box} tabIndex={0} role="img" aria-label="Every shared loan by value. Arrow keys walk along it, Enter opens the order book." onKeyDown={key_} onBlur={() => setStep(null)}
      onPointerMove={(e) => { const r = box.current!.getBoundingClientRect(); setStep(null); setMouse({ x: e.clientX - r.left, y: e.clientY - r.top }); }} onPointerLeave={() => setMouse(null)}
      onClick={() => { const k = list[under]?.key; if (k) setPinned(pinned === k ? null : k); }} onDoubleClick={() => { const k = list[under]?.key; if (k) open(`BOOK ${k}`); }}>
      <canvas ref={cv} /><div className="head">{head}</div>
    </div>
  );
}

/** One loan: its history lender by lender, then who says what now. */
function Card({ it, week, rows, day, who, setWho, open, held }: { it: Shared; week: Weekly | null; rows?: Record<string, unknown>[]; day: string; who: string | null; setWho: (k: string | null) => void; open: Open; held: boolean }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [at, setAt] = useCursor(true), line = week?.rows.find((r) => r.key === it.key), t1 = ms(day);
  const paths = useMemo(() => {
    const by = new Map<string, { t: number; v: number }[]>();
    for (const r of rows ?? []) if (r.asset === it.key) { const k = str(r.holder), p = { t: ms(r.known_since), v: Number(r.value) }, l = by.get(k); if (l) l.push(p); else by.set(k, [p]); }
    return by;
  }, [rows, it.key]);
  const all = [...paths.values()].flat(), t0 = Math.min(t1 - 1, ...all.map((p) => p.t)), vs = all.map((p) => p.v), hi = Math.max(...vs, 100), lo = Math.min(...vs, hi - 4), X = (t: number) => 34 + ((t - t0) / (t1 - t0)) * (w - 48), Y = (v: number) => 10 + ((hi - v) / (hi - lo)) * (h - 32);
  useDraw(cv, w, h, (g) => {
    if (!all.length) return;
    const step = (hi - lo) / 3, ticks = [hi, hi - step, hi - 2 * step, lo], when = timeTicks(t0, t1, w - 48).filter((q) => q.year); g.font = `500 11px ${FONT}`; g.textAlign = "right"; g.fillStyle = INK.mid;
    for (const v of ticks) g.fillText(v.toFixed(0), 27, Y(v)); lattice(g, when.map((q) => X(q.t)), ticks.map(Y), "#262e34"); g.textAlign = "center"; g.fillStyle = INK.mid; for (const q of when) g.fillText(q.label, X(q.t), h - 7);
    for (const [id, p] of paths) {
      const on = id === who; g.beginPath(); p.forEach((q, i) => { if (i) g.lineTo(X(q.t), Y(p[i - 1].v)); if (i) g.lineTo(X(q.t), Y(q.v)); else g.moveTo(X(q.t), Y(q.v)); });
      if (it.marks.some((m) => m.id === id)) g.lineTo(X(t1), Y(p[p.length - 1].v));
      g.strokeStyle = on ? "#fff" : rgba(tone(p[p.length - 1].v), who ? 0.2 : 0.55); g.lineWidth = on ? 2 : 1; g.stroke();
    }
    if (line && week && !who) { g.beginPath(); let up = true; line.vals.forEach((v, i) => { const t = i === week.N - 1 ? t1 : week.t0 + i * WEEK; if (Number.isNaN(v) || t < t0) { up = true; return; } if (up) g.moveTo(X(t), Y(v)); else g.lineTo(X(t), Y(v)); up = false; }); g.strokeStyle = "#000"; g.lineWidth = 4; g.stroke(); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke(); }
    orb(g, X(t1), Y(who ? it.marks.find((m) => m.id === who)?.v ?? it.mid : it.mid), 4, "#ffffff");
    if (at !== null && at >= t0 && at <= t1 && week && line) {
      const v = line.vals[Math.round((at - week.t0) / WEEK)]; g.fillStyle = "#93a0aa"; g.fillRect(Math.round(X(at)), 6, 1, h - 26);
      if (v !== undefined && !Number.isNaN(v)) { orb(g, X(at), Y(v), 4, "#ffffff"); const s = `${price(v)}  ${longDate(iso(at))}`, bw = g.measureText(s).width + 18, x = Math.min(w - bw - 2, Math.max(2, X(at) - bw / 2)), y = Y(v) > 40 ? Y(v) - 32 : Y(v) + 12; plate(g, x, y, bw, 21); g.fillStyle = "#fff"; g.textAlign = "left"; g.fillText(s, x + 9, y + 11); }
    }
  }, [paths, it, w, h, who, at, line, week]);
  const change = it.mid - it.was, top = it.marks.slice(0, 8), a = Math.min(it.lo, it.hi - 1), sp = Math.max(1, it.hi - a);
  return (
    <div className="loan-card" data-held={held}>
      <header><h3>{plain(it.name)}</h3><Roll v={price(it.mid)} /><p>{Number.isNaN(change) ? "Not valued a year ago" : <><em className={change < -0.05 ? "dn" : change > 0.05 ? "up" : ""}>{pts(change)}</em> in a year</>}<i />{money(it.face)} owed, {it.marks.length} lenders</p></header>
      <div className="past" ref={box} onPointerMove={(e) => setAt(t0 + ((e.nativeEvent.offsetX - 34) / Math.max(1, w - 48)) * (t1 - t0))} onPointerLeave={() => setAt(null)}><canvas ref={cv} /></div>
      <ul>{top.map((m) => <li key={m.id} data-on={m.id === who} onPointerEnter={() => setWho(m.id)} onPointerLeave={() => setWho(null)}><button onClick={() => open(`FUND ${m.id}`)} title={`At ${longDate(m.asOf)}, public since ${longDate(m.known)}`}><span>{m.who}</span><s><u style={{ left: `${((m.v - a) / sp) * 100}%` }} /></s><b>{price(m.v)}</b></button></li>)}{it.marks.length > 8 && <li className="rest">and {it.marks.length - 8} more</li>}</ul>
      <footer><button onClick={() => open(`BOOK ${it.key}`)}>Order book</button><button onClick={() => open(`MARK ${it.key}`)}>Every value</button><button onClick={() => open(`TODAY ${it.key}`)}>Next filing</button></footer>
    </div>
  );
}

/** Private shares that were just revalued. The name stands on the empty side of the line. */
function Movers({ rows, open }: { rows: Record<string, unknown>[]; open: Open }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [on, setOn] = useState(-1), grow = useGrow(rows.length > 0 && w > 0, 1200);
  const fit = Math.max(4, Math.floor((w - 60) / 15)), show = useMemo(() => (rows.length <= fit ? rows : [...rows].sort((a, b) => Math.abs(Math.log1p(Number(b.change))) - Math.abs(Math.log1p(Number(a.change)))).slice(0, fit).sort((a, b) => Number(b.change) - Number(a.change))), [rows, fit]);
  const L = 48, cw = (w - L - 10) / Math.max(1, show.length), T = 34, most = Math.max(Math.log(2), ...show.map((r) => Math.log1p(Number(r.change)))), least = Math.min(-Math.log(2), ...show.map((r) => Math.log1p(Number(r.change)))), Y = (c: number) => T + ((most - Math.log1p(c)) / (most - least)) * (h - T - 12), zero = Y(0);
  useDraw(cv, w, h, (g) => {
    if (!show.length) return;
    const ticks = [2, 1, 0.5, 0, -0.33, -0.5, -0.67].filter((c) => Math.log1p(c) <= most + 0.01 && Math.log1p(c) >= least - 0.01); g.font = `500 11px ${FONT}`; g.textAlign = "right";
    ticks.forEach((c) => { g.fillStyle = c ? INK.mid : INK.hi; g.fillText(c ? signedPct(c, 0) : "0", L - 11, Y(c)); }); lattice(g, Array.from({ length: Math.ceil((w - L) / 90) }, (_, i) => L + i * 90), ticks.filter(Boolean).map(Y), "#262e34");
    g.fillStyle = "#8b98a2"; g.fillRect(L, Math.round(zero), w - L - 10, 1);
    show.forEach((r, i) => {
      const c = Number(r.change), k = Math.max(0, Math.min(1, grow * 1.6 - (i / show.length) * 0.6)), x = L + (i + 0.5) * cw, end = zero + (Y(c) - zero) * k, color = c > 0 ? ICE : EMBER, hot = i === on;
      // A string of beads that tightens towards its head; the head grows with the number of funds behind it.
      const way = end < zero ? -1 : 1, far = Math.abs(end - zero), size = 2.4 + Math.min(3.6, Math.sqrt(Number(r.holders)) * 0.9), tint = hot ? "#ffffff" : color;
      for (let d = 4, gap = 6; d < far - size; d += gap, gap = Math.max(2, gap * 0.955)) { const p = d / far; g.fillStyle = rgba(tint, 0.25 + 0.75 * p); g.fillRect(Math.round(x - 0.5 - p * 1.4), Math.round(zero + way * d), Math.round(1 + p * 2.8), 1); }
      g.beginPath(); g.moveTo(x, end - size); g.lineTo(x + size, end); g.lineTo(x, end + size); g.lineTo(x - size, end); g.closePath(); g.fillStyle = "#000"; g.fill(); g.strokeStyle = hot ? "#fff" : lit(color, 0.35); g.lineWidth = 1.4; g.stroke(); g.fillStyle = "#fff"; g.fillRect(Math.round(x) - 1, Math.round(end) - 1, 2, 2);
      g.save(); g.translate(x, zero + (c > 0 ? 8 : -8)); g.rotate(-Math.PI / 2); g.textAlign = c > 0 ? "right" : "left"; g.font = `500 11px ${FONT}`; g.fillStyle = hot ? "#fff" : INK.mid; g.globalAlpha = k; g.fillText(clip(g, short(str(r.asset_name)), (c > 0 ? h - zero : zero - T) - 14), 0, 0); g.restore();
    });
    const r = show[on];
    if (r) {
      const a = short(str(r.asset_name)), b = `${signedPct(r.change, 0)} to ${sharePrice(r.value)} · ${str(r.holders)} funds`; g.font = `600 13px ${FONT}`; const wa = g.measureText(a).width; g.font = `500 12px ${FONT}`;
      const bw = Math.max(wa, g.measureText(b).width) + 22, x = Math.max(2, Math.min(w - bw - 2, L + (on + 0.5) * cw + 14)), y = Number(r.change) > 0 ? T : Math.max(2, zero - 52); plate(g, x, y, bw, 42); g.textAlign = "left"; g.fillStyle = "#fff"; g.font = `600 13px ${FONT}`; g.fillText(a, x + 11, y + 13); g.fillStyle = INK.mid; g.font = `500 12px ${FONT}`; g.fillText(b, x + 11, y + 30);
    }
  }, [show, w, h, on, grow]);
  return (
    <div className="movers" ref={box} data-hand={on >= 0} onPointerMove={(e) => { const r = box.current!.getBoundingClientRect(), i = Math.floor((e.clientX - r.left - L) / cw); setOn(i >= 0 && i < show.length ? i : -1); }} onPointerLeave={() => setOn(-1)} onClick={() => { const r = show[on]; if (r) open(`BOOK ${str(r.asset)}`); }}>
      <h4>Private shares the funds just revalued <span>{show.length ? "against each fund’s own value a period earlier" : "None had moved by this date"}</span></h4><canvas ref={cv} role="img" aria-label="Private share revaluations, largest rise to largest fall" />
    </div>
  );
}

/** Each lender's loans as ticks: right of the line, it says a loan is worth more than the others say. */
function Leaning({ rows, it, live, who, setWho, setOver, open }: { rows: Lean[]; it?: Shared; live: boolean; who: string | null; setWho: (k: string | null) => void; setOver: (k: string | null) => void; open: Open }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), T = 34, B = 18, L = Math.min(118, w * 0.34), R = 46, rh = Math.max(9, Math.min(22, (h - T - B) / Math.max(1, rows.length))), fit = Math.max(1, Math.floor((h - T - B) / rh)), show = rows.length <= fit ? rows : [...rows.slice(0, Math.ceil(fit / 2)), ...rows.slice(-Math.floor(fit / 2))];
  const mid = L + (w - L - R) / 2, half = (w - L - R) / 2 - 4, X = (d: number) => mid + Math.sign(d) * Math.min(1, Math.sqrt(Math.abs(d) / 12)) * half, on = show.findIndex((r) => r.id === who);
  useDraw(cv, w, h, (g) => {
    g.font = `500 11px ${FONT}`; g.textAlign = "center"; g.fillStyle = INK.mid; for (const d of [-10, -3, 0, 3, 10]) { g.fillText(d ? pts(d, 0) : "same", X(d), h - 8); if (d) { g.fillStyle = "#262e34"; for (let y = T; y < h - B; y += 6) g.fillRect(Math.round(X(d)), y, 1, 1); g.fillStyle = INK.mid; } }
    g.fillStyle = "#5d6a74"; g.fillRect(Math.round(mid), T - 2, 1, show.length * rh + 2);
    show.forEach((r, i) => {
      const y = T + (i + 0.5) * rh, mine = i === on, dim = on >= 0 && !mine ? 0.3 : 1, tall = Math.max(4, rh * 0.52);
      for (const k of r.by) { const hit = live && k.key === it?.key; if (hit) continue; g.fillStyle = rgba(Math.abs(k.d) < 0.05 ? "#8b98a2" : k.d > 0 ? ICE : EMBER, dim * (live ? 0.35 : 0.62)); g.fillRect(Math.round(X(k.d)), Math.round(y - tall / 2), 1, Math.round(tall)); }
      const pick = live ? r.by.find((k) => k.key === it?.key) : undefined; if (pick) { g.fillStyle = "#fff"; g.fillRect(Math.round(X(pick.d)) - 1, Math.round(y - rh / 2 + 1), 2, Math.round(rh - 2)); }
      const x = X(r.mid), s = Math.min(4, rh * 0.3); g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s, y); g.lineTo(x, y + s); g.lineTo(x - s, y); g.closePath(); g.fillStyle = "#000"; g.fill(); g.strokeStyle = rgba("#ffffff", dim); g.lineWidth = 1.3; g.stroke();
      g.textAlign = "right"; g.font = `${mine ? 600 : 500} 11.5px ${FONT}`; g.fillStyle = mine ? "#fff" : rgba("#b8c4cc", dim); g.fillText(clip(g, r.name, L - 14), L - 8, y); g.textAlign = "left"; g.fillStyle = mine ? "#fff" : rgba(INK.mid, dim); g.fillText(pts(r.mid, 2), w - R + 8, y);
    });
  }, [show, w, h, on, it, live]);
  return (
    <div className="leaning" ref={box} data-hand={on >= 0} onPointerMove={(e) => { const r = box.current!.getBoundingClientRect(), i = Math.floor((e.clientY - r.top - T) / rh), l = show[i]; setWho(l?.id ?? null); const x = e.clientX - r.left; const near = l?.by.map((k) => ({ k: k.key, d: Math.abs(X(k.d) - x) })).sort((a, b) => a.d - b.d)[0]; setOver(x > L && near && near.d < 3 && Math.abs(x - mid) > 6 ? near.k : null); }} onPointerLeave={() => { setWho(null); setOver(null); }} onClick={() => { if (on >= 0) open(`FUND ${show[on].id}`); }}>
      <h4>Who values the same loans higher <span>tick: a loan, diamond: average</span></h4><canvas ref={cv} role="img" aria-label="Each lender's values against the other lenders' on the same loans" />
    </div>
  );
}
