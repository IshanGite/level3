// FIRST: one lender cuts a loan below 90 while every other lender still has it at 90 or more.
// Did the others follow? The calls nobody followed are shown beside the ones they did.
import { useEffect, useMemo, useRef, useState } from "react";
import { took, useScreen } from "../state";
import type { Open } from "../screens/Screens";
import type { Row } from "../db";
import { Note } from "../Note";
import { Cell } from "./Book";
import { edgar, money, price, str } from "../format";
import { clip, DAY, FONT, INK, iso, ms, niceTicks, useBox, useDraw } from "./canvas";
import { lattice, orb, plate, rgba, veil } from "./light";

const quarter = (d: string) => `Q${Math.ceil(Number(d.slice(5, 7)) / 3)} ${d.slice(0, 4)}`;
const quarters = (a: string, b: string) => Math.round((ms(b) - ms(a)) / (91.3 * DAY));
const SAYS: Record<string, string> = { followed: "Others followed", alone: "Nobody followed", "too early": "Too early to say" };
const LINE = 90, L = 32, R = 148, T = 12, B = 22, ABOVE = "#8fb4cb", BELOW = "#ff7a33";

type Path = { id: string; name: string; pts: { t: number; v: number }[]; cut: number | null; cutAt: number; last: number; face: number };
const read = (r: Row): Path => {
  const pts = str(r.path).split(" ").filter(Boolean).map((p) => { const k = p.indexOf(":"); return { t: ms(p.slice(0, k)), v: Number(p.slice(k + 1)) }; });
  return { id: str(r.holder), name: str(r.holder_name), pts, cut: r.cut ? ms(r.cut) : null, cutAt: Number(r.cut_price), last: Number(r.last_price), face: Number(r.face) };
};

/** One loan: every value each lender filed. Threads run cool above the line at 90 and burn below it. */
function Fall({ rows, t0, t1 }: { rows: Row[]; t0: number; t1: number }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [on, setOn] = useState<{ i: number; t: number } | null>(null);
  const paths = useMemo(() => rows.map(read), [rows]);
  const vs = paths.flatMap((p) => p.pts.map((q) => q.v)), hi = Math.max(101, ...vs), low = Math.min(LINE - 6, ...vs), lo = low - (hi - low) * 0.06;
  const X = (t: number) => L + 4 + ((t - t0) / Math.max(DAY, t1 - t0)) * (w - L - R - 12), Y = (v: number) => T + ((hi - v) / (hi - lo)) * (h - T - B), y90 = Y(LINE);
  // Names on the right, pushed apart so that no two overlap. When a loan has more lenders than room, the largest holders keep theirs.
  const names = useMemo(() => {
    const room = Math.max(1, Math.floor((h - T - 6) / 14)), keep = new Set([0, ...paths.map((_, i) => i).slice(1).sort((a, b) => paths[b].face - paths[a].face)].slice(0, room));
    const l = paths.map((p, i) => ({ i, y: Y(p.last) })).filter((x) => keep.has(x.i)).sort((a, b) => a.y - b.y || a.i - b.i);
    for (let k = 1; k < l.length; k++) l[k].y = Math.max(l[k].y, l[k - 1].y + 14);
    for (let k = l.length - 1, floor = h - 8; k >= 0; k--, floor -= 14) l[k].y = Math.min(l[k].y, floor);
    return l;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paths, w, h, hi, lo]);
  const near = (x: number, y: number) => {
    if (x > w - R + 4) { const n = [...names].sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0]; return n && Math.abs(n.y - y) < 9 ? { i: n.i, t: paths[n.i].pts.at(-1)!.t } : null; }
    let best: { i: number; t: number } | null = null, d = 18;
    paths.forEach((p, i) => p.pts.forEach((q) => { const e = Math.hypot(X(q.t) - x, Y(q.v) - y); if (e < d) { d = e; best = { i, t: q.t }; } }));
    return best;
  };
  useDraw(cv, w, h, (g) => {
    if (w < 60) return;
    const years = Array.from({ length: 14 }, (_, i) => Date.UTC(2019 + i, 0, 1)).filter((t) => t > t0 && t < t1), ticks = niceTicks(lo, hi, 4).filter((v) => Math.abs(Y(v) - y90) > 13 && v >= lo && v <= hi);
    g.font = `500 11px ${FONT}`; g.textBaseline = "middle"; lattice(g, years.map(X), ticks.map(Y), "#262e34");
    g.fillStyle = INK.mid; g.textAlign = "right"; for (const v of ticks) g.fillText(v.toFixed(0), L - 5, Y(v));
    const gap = years.length > 1 ? X(years[1]) - X(years[0]) : 99, every = Math.ceil(32 / gap); g.textAlign = "center"; years.forEach((t, k) => { if (k % every === 0) g.fillText(iso(t).slice(0, 4), X(t), h - 8); });
    // The line at 90, with short ticks hanging into the side that counts as a cut.
    g.fillStyle = "#fff"; g.textAlign = "right"; g.fillText("90", L - 5, y90); g.fillStyle = "#7c8993"; g.fillRect(L, Math.round(y90), w - L - R, 1);
    for (let x = L + 3; x < w - R; x += 7) { const a = g.createLinearGradient(0, y90, 0, y90 + 7); a.addColorStop(0, rgba(BELOW, 0.6)); a.addColorStop(1, rgba(BELOW, 0)); g.fillStyle = a; g.fillRect(Math.round(x), Math.round(y90) + 1, 1, 7); }
    const trace = (p: Path) => { g.beginPath(); p.pts.forEach((q, i) => { if (i) g.lineTo(X(q.t), Y(p.pts[i - 1].v)); if (i) g.lineTo(X(q.t), Y(q.v)); else g.moveTo(X(q.t), Y(q.v)); }); };
    const half = (up: boolean, draw: () => void) => { g.save(); g.beginPath(); g.rect(0, up ? 0 : y90, w, up ? y90 : h - y90); g.clip(); draw(); g.restore(); };
    // The fall of the lender that cut first, lit from the line down to its value.
    const first = paths[0];
    if (first.pts.length > 1 && !on) {
      const s = new Path2D(); first.pts.forEach((q, i) => { const y = Math.max(y90, Y(q.v)); if (i) { s.lineTo(X(q.t), Math.max(y90, Y(first.pts[i - 1].v))); s.lineTo(X(q.t), y); } else s.moveTo(X(q.t), y); });
      s.lineTo(X(first.pts.at(-1)!.t), y90); s.lineTo(X(first.pts[0].t), y90); s.closePath(); veil(g, s, X(first.pts[0].t), X(first.pts.at(-1)!.t), h - B, y90, BELOW, 0.32);
    }
    for (let i = paths.length - 1; i >= 0; i--) {
      const p = paths[i], mine = on?.i === i, a = on ? (mine ? 1 : 0.18) : i ? 0.62 : 1; g.lineWidth = mine || (!on && !i) ? 1.8 : 1;
      half(true, () => { trace(p); g.strokeStyle = mine ? "#fff" : rgba(ABOVE, a); g.stroke(); }); half(false, () => { trace(p); g.strokeStyle = mine ? "#fff" : rgba(BELOW, a); g.stroke(); });
      for (const q of p.pts) { g.fillStyle = mine ? "#fff" : rgba(q.v < LINE ? BELOW : ABOVE, a); const s = mine ? 3 : 2; g.fillRect(Math.round(X(q.t) - s / 2), Math.round(Y(q.v) - s / 2), s, s); }
    }
    // Where each of the others first went below 90, and the lone first cut as a white diamond.
    paths.forEach((p, i) => { if (i && p.cut !== null) orb(g, X(p.cut), Y(p.cutAt), 3, BELOW, on && on.i !== i ? 0.25 : 1); });
    if (first.cut !== null) { const x = X(first.cut), y = Y(first.cutAt), s = 5.5; g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s, y); g.lineTo(x, y + s); g.lineTo(x - s, y); g.closePath(); g.fillStyle = "#000"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.6; g.stroke(); g.fillStyle = "#fff"; g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2); }
    // Names, tied to the end of their thread.
    for (const n of names) {
      const p = paths[n.i], mine = on?.i === n.i, dim = on && !mine ? 0.35 : 1, x = X(p.pts.at(-1)!.t), y = Y(p.last), nx = w - R + 14; g.beginPath(); g.moveTo(x + 3, y); g.lineTo(nx - 9, y); g.lineTo(nx - 3, n.y); g.strokeStyle = rgba(p.last < LINE ? BELOW : ABOVE, 0.3 * dim); g.lineWidth = 1; g.stroke();
      g.font = `${n.i ? 500 : 600} 11.5px ${FONT}`; g.textAlign = "right"; g.fillStyle = mine ? "#fff" : rgba(p.last < LINE ? "#ffa56f" : "#b9d3e2", dim); const v = price(p.last); g.fillText(v, w - 2, n.y);
      g.textAlign = "left"; g.fillStyle = mine || !n.i ? rgba("#ffffff", dim) : rgba("#b8c4cc", dim); g.fillText(clip(g, p.name, R - 26 - g.measureText(v).width), nx, n.y);
    }
    if (on) {
      const p = paths[on.i], q = p.pts.find((k) => k.t === on.t) ?? p.pts.at(-1)!; orb(g, X(q.t), Y(q.v), 4, "#ffffff");
      const a = clip(g, p.name, 260), b = `${price(q.v)} at ${iso(q.t)}${q.t === p.cut ? ", first below 90" : ""} · holds ${money(p.face)}`; g.font = `600 12.5px ${FONT}`; const wa = g.measureText(a).width; g.font = `500 12px ${FONT}`;
      const bw = Math.max(wa, g.measureText(b).width) + 22, x = Math.max(2, Math.min(w - bw - 2, X(q.t) - bw / 2)), y = Y(q.v) > 58 ? Y(q.v) - 50 : Y(q.v) + 12; plate(g, x, y, bw, 38);
      g.textAlign = "left"; g.fillStyle = "#fff"; g.font = `600 12.5px ${FONT}`; g.fillText(a, x + 11, y + 12); g.fillStyle = INK.mid; g.font = `500 12px ${FONT}`; g.fillText(b, x + 11, y + 27);
    }
  }, [paths, names, w, h, on, t0, t1]);
  return (
    <div className="fall" ref={box} onPointerMove={(e) => { const r = box.current!.getBoundingClientRect(); setOn(near(e.clientX - r.left, e.clientY - r.top)); }} onPointerLeave={() => setOn(null)}>
      <canvas ref={cv} role="img" aria-label={paths.map((p) => `${p.name}: ${p.cut !== null ? `first below 90 at ${iso(p.cut)} (${price(p.cutAt)})` : "never below 90"}, newest ${price(p.last)}`).join(". ")} />
    </div>
  );
}

export function FirstScreen({ day, open, setMeta }: { day: string; open: Open; setMeta: (m: string) => void }) {
  const res = useScreen("first", ["loan"], { day });
  const { loans, n, board } = useMemo(() => {
    const by = new Map<string, Row[]>(), n: Record<string, number> = {}, board = new Map<string, { calls: number; followed: number; waiting: number }>();
    for (const r of res?.frame?.rows() ?? []) { const a = str(r.asset); if (!by.has(a)) by.set(a, []); by.get(a)!.push(r); }
    for (const rows of by.values()) {
      const o = str(rows[0].outcome);
      n[o] = (n[o] ?? 0) + 1;
      if (!SAYS[o]) continue;
      const who = str(rows[0].holder_name), b = board.get(who) ?? { calls: 0, followed: 0, waiting: 0 };
      b.calls++; if (o === "followed") b.followed++; if (o === "too early") b.waiting++;
      board.set(who, b);
    }
    return { loans: [...by.values()].filter((x) => SAYS[str(x[0].outcome)]), n, board: [...board].sort((a, b) => b[1].followed - a[1].followed || b[1].calls - a[1].calls || a[0].localeCompare(b[0])) };
  }, [res]);
  const followed = n.followed ?? 0, alone = n.alone ?? 0, wait = n["too early"] ?? 0, settled = followed + alone;
  const leads = loans.filter((x) => x[0].outcome === "followed").map((x) => {
    const next = x.slice(1).filter((r) => r.cut && r.seen_before && str(r.cut) > str(x[0].first_cut)).map((r) => str(r.cut)).sort()[0];
    return quarters(str(x[0].first_cut), next);
  }).sort((a, b) => a - b);
  useEffect(() => setMeta(res?.frame ? `${loans.length} lone calls · ${took(res.ms)}` : res?.error ? "error" : ""), [res, loans, setMeta]);
  if (res?.error) return <div className="empty"><b>Query failed.</b><br />{res.error}</div>;
  if (!res?.frame) return <div className="empty">Loading…</div>;
  if (!loans.length) return <div className="empty">No lender had cut a shared loan alone by this date.</div>;
  const t0 = Math.min(...loans.flat().map((r) => ms(r.started))), t1 = Math.max(...loans.flat().map((r) => ms(r.last_seen)));
  return (
    <>
      <Note>
        <b>One lender cuts a loan below 90 while every other lender still says 90 or more. {followed} of {settled} times, another lender followed.</b> Each thread is one lender's
        own values for that loan: blue at 90 or more, orange below. The white diamond is the lone first cut; the orange dots are where others came down after it. On the right, each lender's newest value.
        Left out: {n.together ?? 0} loans where two or more cut in the same quarter, {n["one quote"] ?? 0} where nobody else valued the loan that quarter, and {n["already low"] ?? 0} already
        below 90 when that lender first appears. Lenders can follow because the loan really weakened or because the whole market fell, and {settled} cases are too few to rank anyone's skill. A record of what happened, not a signal.
      </Note>
      <div className="tele">
        <Cell k="Cut alone" v={String(loans.length)} big /><Cell k="Others followed" v={String(followed)} /><Cell k="Nobody followed" v={String(alone)} /><Cell k="Too early to say" v={String(wait)} />
        {leads.length > 0 && <Cell k="Usual head start" v={`${leads[leads.length >> 1]} quarter${leads[leads.length >> 1] === 1 ? "" : "s"}`} />}
        {leads.length > 0 && <Cell k="Longest" v={`${leads[leads.length - 1]} quarters`} />}
      </div>
      <div className="race">
        {loans.map((rows) => {
          const f = rows[0], o = str(f.outcome), url = edgar(f.cik, f.accession);
          return (
            <section key={str(f.asset)}>
              <header>
                <button onClick={() => open(`BOOK ${str(f.asset)}`)}>{str(f.asset_name)}</button>
                <em className={o === "followed" ? "hot" : ""}>{SAYS[o]}</em>
                <p><b>{str(f.holder_name)}</b> said {Number(f.cut_price) >= 89.95 ? "just under 90" : price(f.cut_price)} in {quarter(str(f.first_cut))}, public {str(f.known)}{url && <> · <a href={url} target="_blank" rel="noreferrer">filing ↗</a></>}</p>
              </header>
              <Fall rows={rows} t0={t0} t1={t1} />
            </section>
          );
        })}
        <section>
          <header><b>Who cut alone</b><p>Every lender with at least one lone cut. Counts, not a ranking.</p></header>
          <table className="dt"><thead><tr><th>Lender</th><th>Cut alone</th><th>Others followed</th><th>Nobody did</th><th>Too early</th></tr></thead>
            <tbody>{board.map(([who, b]) => <tr key={who}><td>{who}</td><td>{b.calls}</td><td>{b.followed}</td><td>{b.calls - b.followed - b.waiting}</td><td>{b.waiting}</td></tr>)}</tbody></table>
          <p className="dim">Years run {iso(t0).slice(0, 4)} to {iso(t1).slice(0, 4)}, left to right, on the same scale in every box.</p>
        </section>
      </div>
    </>
  );
}
