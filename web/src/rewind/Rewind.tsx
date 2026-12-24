// REWIND: the whole private market on any day, as it was publicly known then. Press play and watch
// four years of opinions arrive, move and expire.
import { beam, plate } from "../viz/light";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { set, TODAY } from "../state";
import type { Open } from "../screens/Screens";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { count, money, sharePrice, signedPct } from "../format";
import { clip, DAY, FONT, INK, niceTicks, timeTicks, useBox, useDraw } from "../viz/canvas";
import { dayNo, dayOf, rewind, type Check, type Quote, type Rewind, type Stat } from "./engine";
import { loanAt, Scatter, shareAt, type Bands } from "./gl";

const L = 46, PROFILE = 92, STRIP = 64, SPEEDS = [7, 30, 90];
const LOANS = [100, 95, 90, 80, 60, 40], SHARES: [number, string][] = [[Math.log(2), "+100%"], [Math.log(1.1), "+10%"], [0, "median"], [Math.log(0.9), "−10%"], [Math.log(0.5), "−50%"]];
const END = dayNo(TODAY);

export function RewindScreen({ day, open, setMeta }: { day: string; open: Open; setMeta: (m: string) => void }) {
  const [r, setR] = useState<Rewind | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { let on = true; rewind().then((x) => on && setR(x), (e) => on && setErr(String(e.message ?? e))); return () => { on = false; }; }, []);
  if (err) return <div className="empty"><b>REWIND could not start.</b><br />{err}</div>;
  if (!r) return <div className="empty">Unpacking every value ever filed…</div>;
  return <View {...{ r, day, open, setMeta }} />;
}

type Hit = { slot: number; x: number; y: number; q: Quote; s: Stat; name: string; cls: string; loan: boolean };

function View({ r, day, open, setMeta }: { r: Rewind; day: string; open: Open; setMeta: (m: string) => void }) {
  const [box, { w, h }] = useBox<HTMLDivElement>();
  const gl = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null), scatter = useRef<Scatter | null>(null);
  const FIRST = r.about.first - 1;
  const clamp = (d: number) => Math.min(END, Math.max(FIRST, Math.floor(d)));
  const [now, setNow] = useState(() => clamp(dayNo(day)));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(SPEEDS[1]);
  const [hit, setHit] = useState<Hit | null>(null);
  const [check, setCheck] = useState<Check | "running" | string | null>(null);
  const [failed, setFailed] = useState("");
  const [lost, setLost] = useState(0);
  const pushed = useRef(day);

  // The shared clock follows this screen a few times a second while playing, so the other panels keep up.
  const push = useCallback((d: number) => { pushed.current = dayOf(d); set({ day: pushed.current }); }, []);
  useEffect(() => {
    if (day === pushed.current) return;
    pushed.current = day; setPlaying(false); setNow(clamp(dayNo(day)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  const past = useMemo(() => ({ ...r.history(FIRST, END), jump: r.jumpMs() }), [r, FIRST]);
  const state = useMemo(() => { const moved = r.seek(now); return { moved, ...r.totals() }; }, [r, now]);
  useEffect(() => setMeta(`${count(state.loan.quotes + state.share.quotes)} live quotes`), [state, setMeta]);

  const frames = useRef<number[]>([]);
  const [fps, setFps] = useState(0);
  useEffect(() => {
    if (!playing) return;
    let id = 0, last = performance.now(), sent = last, at = now >= END ? FIRST + 1 : now;
    frames.current = [];
    const step = (t: number) => {
      const dt = Math.max(0, t - last); last = t;
      at += (Math.min(dt, 100) / 1000) * speed;
      const d = clamp(at);
      setNow(d);
      frames.current.push(dt);
      if (frames.current.length === 60) { setFps(Math.round(60000 / frames.current.reduce((a, b) => a + b, 0))); frames.current = []; }
      if (d >= END) { push(END); setPlaying(false); return; }
      if (t - sent > 330) { sent = t; push(d); }
      id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speed]);
  const toggle = () => { if (playing) push(now); setPlaying(!playing); setHit(null); };

  const pw = Math.max(10, w - L - PROFILE), body = Math.max(60, h - STRIP - 20);
  const b = useMemo<Bands>(() => ({ left: L, width: pw, loan: [16, body * 0.44 - 16], share: [body * 0.44 + 18, body * 0.56 - 18] }), [pw, body]);
  const strip = h - STRIP - 2, X = (d: number) => L + ((d - FIRST) / (END - FIRST)) * (w - L - 12);

  useEffect(() => {
    const cv = gl.current!;
    const gone = (e: Event) => { e.preventDefault(); scatter.current = null; }, back = () => setLost((n) => n + 1);
    cv.addEventListener("webglcontextlost", gone); cv.addEventListener("webglcontextrestored", back);
    return () => { cv.removeEventListener("webglcontextlost", gone); cv.removeEventListener("webglcontextrestored", back); };
  }, []);
  useEffect(() => {
    if (w < 60 || h < 160) return;
    try {
      scatter.current ??= new Scatter(gl.current!);
      r.seek(now);
      scatter.current.draw(r.points(), r.firstShare, now, w, h, window.devicePixelRatio || 1, b);
    } catch (e) { setFailed(String((e as Error).message)); }
  }, [r, now, w, h, b, lost]);

  useDraw(over, w, h, (g) => {
    g.font = `11px ${FONT}`;
    const row = (y: number, label: string, strong = false) => {
      g.fillStyle = strong ? "#ffffff30" : "#ffffff14"; g.fillRect(L, Math.round(y), pw, 1);
      g.fillStyle = INK.mid; g.textAlign = "right"; g.fillText(label, L - 5, y);
    };
    LOANS.forEach((v) => row(b.loan[0] + loanAt(v) * b.loan[1], String(v), v === 100));
    SHARES.forEach(([v, s]) => row(b.share[0] + shareAt(v) * b.share[1], s, v === 0));
    g.textAlign = "left"; g.fillStyle = INK.hi;
    g.fillText("PRIVATE LOANS", L, 8); g.fillText("SHARES WITH NO MARKET", L, b.share[0] - 9);
    g.fillStyle = INK.low;
    if (pw > 460) {
      g.fillText("cents on the dollar · left to right: order they first appeared", L + 92, 8);
      g.fillText("each fund's price against the median for the same share", L + 140, b.share[0] - 9);
    }
    // Profile: where the dollars sit. Same axis as the picture beside it.
    r.seek(now);
    const p = r.points(), bins = [new Float64Array(48), new Float64Array(48)];
    for (let i = 0; i < p.length; i += 4) {
      if (p[i + 2] < 0) continue;
      const k = i / 4 >= r.firstShare ? 1 : 0, t = k ? shareAt(p[i + 1]) : loanAt(p[i + 1]);
      bins[k][Math.min(47, Math.floor(t * 48))] += 10 ** p[i + 2];
    }
    [b.loan, b.share].forEach(([top, high], k) => {
      const most = Math.max(...bins[k], 1), rh = high / 48;
      g.fillStyle = k ? "#2784c4" : "#d65f1f";
      bins[k].forEach((v, i) => v && beam(g, L + pw + 6, L + pw + 6 + Math.max(2, Math.sqrt(v / most) * (PROFILE - 14)), top + (i + 0.5) * rh, Math.max(1, Math.round(rh - 3)), k ? "#338ced" : "#e76624"));
    });
    g.fillStyle = INK.low; g.textAlign = "right"; g.fillText("$ HELD, √ SCALE", w - 6, 8);

    // Disagreement, replayed for every day up to the clock.
    const d = past.days, top = Math.max(1, ...d.filter((v) => !Number.isNaN(v))), sh = STRIP - 18, Y = (v: number) => strip + sh - (v / top) * (sh - 12);
    g.fillStyle = INK.bg; g.fillRect(0, strip - 4, w, STRIP + 6);
    g.fillStyle = INK.axis; g.fillRect(0, strip - 5, w, 1);
    for (const v of niceTicks(0, top, 2)) { g.fillStyle = INK.line; g.fillRect(L, Y(v), w - L - 12, 1); g.fillStyle = INK.mid; g.textAlign = "right"; g.fillText(`${v}%`, L - 5, Y(v)); }
    for (const k of timeTicks(FIRST * DAY, END * DAY, w - L)) {
      g.fillStyle = k.year ? INK.axis : INK.line; g.fillRect(X(k.t / DAY), strip, 1, sh);
      g.fillStyle = k.year ? INK.ink : INK.low; g.textAlign = "left"; g.fillText(k.label, X(k.t / DAY) + 3, h - 8);
    }
    ["#e76624", "#338ced"].forEach((c, k) => {
      g.strokeStyle = c; g.lineWidth = 1.5; g.beginPath();
      let on = false;
      for (let i = 0; i <= now - FIRST; i++) {
        const v = d[i * 2 + k];
        if (Number.isNaN(v)) { on = false; continue; }
        if (on) g.lineTo(X(FIRST + i), Y(v)); else g.moveTo(X(FIRST + i), Y(v));
        on = true;
      }
      g.stroke();
    });
    g.textAlign = "left"; g.fillStyle = INK.mid; g.fillText("DISAGREEMENT", L + 4, strip + 5);
    g.fillStyle = "#e76624"; g.fillRect(L + 88, strip + 4, 8, 2); g.fillStyle = "#338ced"; g.fillRect(L + 146, strip + 4, 8, 2);
    g.fillStyle = INK.mid; g.fillText("lenders", L + 100, strip + 5); g.fillText("funds", L + 158, strip + 5);
    g.fillStyle = "#ffffff"; g.fillRect(X(now) - 1, strip, 2, sh);

    if (!hit) return;
    const lines: [string, string][] = [
      [hit.q.holderName, hit.loan ? `${hit.q.value.toFixed(1)}¢` : sharePrice(hit.q.value)],
      ["Median", `${hit.loan ? `${hit.s.median.toFixed(1)}¢` : sharePrice(hit.s.median)} · ${hit.s.holders} holder${hit.s.holders > 1 ? "s" : ""}`],
      ["Against it", hit.s.holders > 1 && hit.s.median > 0 ? signedPct(hit.q.value / hit.s.median - 1) : "–"],
      ["Position", money(hit.q.cents / 100)], ["Filed", `${dayOf(hit.q.filed)}, for ${dayOf(hit.q.asOf)}`],
    ];
    const tw = 304, th = 30 + lines.length * 13, tx = hit.x + tw + 14 > w ? hit.x - tw - 12 : hit.x + 12, ty = Math.max(2, Math.min(hit.y - 20, strip - th - 8));
    g.strokeStyle = "#fff"; g.lineWidth = 1; g.beginPath(); g.arc(hit.x, hit.y, 6, 0, 7); g.stroke();
    plate(g, tx, ty, tw, th); g.lineWidth = 1;
    g.fillStyle = INK.hi; g.textAlign = "left"; g.fillText(clip(g, `${hit.name}${hit.cls ? ` · ${hit.cls}` : ""}`, tw - 16), tx + 8, ty + 12);
    lines.forEach(([a, v], i) => {
      const y = ty + 28 + i * 13;
      g.fillStyle = INK.hi; g.textAlign = "right"; g.fillText(v, tx + tw - 8, y); const used = g.measureText(v).width;
      g.fillStyle = INK.mid; g.textAlign = "left"; g.fillText(clip(g, a, tw - 26 - used), tx + 8, y);
    });
  }, [now, hit, b, past]);

  const find = (e: React.PointerEvent): Hit | null => {
    const c = box.current!.getBoundingClientRect(), mx = e.clientX - c.left, my = e.clientY - c.top;
    if (my > strip - 6) return null;
    r.seek(now);
    const p = r.points(), split = r.firstShare;
    let best = 120, slot = -1, hx = 0, hy = 0;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i + 2] < 0) continue;
      const share = i / 4 >= split, x = L + p[i] * pw, y = share ? b.share[0] + shareAt(p[i + 1]) * b.share[1] : b.loan[0] + loanAt(p[i + 1]) * b.loan[1];
      const d = (x - mx) ** 2 + (y - my) ** 2;
      if (d < best) { best = d; slot = i / 4; hx = x; hy = y; }
    }
    const q = slot < 0 ? null : r.describe(slot);
    if (!q) return null;
    const [key, name, cls] = r.about.instruments[q.instrument];
    return { slot, x: hx, y: hy, q, s: r.stat(q.instrument), name, cls, loan: key.startsWith("loan:") };
  };
  const scrub = (e: React.PointerEvent) => {
    const el = box.current!, c = el.getBoundingClientRect();
    if (e.clientY - c.top < strip - 5) return false;
    const to = (x: number) => { const d = clamp(FIRST + ((x - c.left - L) / (w - L - 12)) * (END - FIRST)); setNow(d); push(d); };
    setPlaying(false); setHit(null); to(e.clientX);
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => to(m.clientX), up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    return true;
  };
  const verify = () => {
    setPlaying(false); push(now); setCheck("running");
    r.check(dayOf(now)).then(setCheck, (e) => setCheck(String(e)));
  };
  const gap = (v: number | null) => (v == null ? "–" : `${v.toFixed(2)}%`);
  const low = state.loan.cents ? state.loan.lowCents / state.loan.cents : 0;

  return (
    <>
      <Note>
        <b>Every dot is one holder's filed value for one asset with no market price, on the day shown.</b> White dots were just filed; they fade as they age and vanish when replaced or 200 days old.
        A Rust engine in this page rebuilds the market from {count(r.about.events)} filed values and changes only what moved between two days: a jump to any day took {past.jump.toFixed(2)} ms here,
        and replaying all {count(END - FIRST + 1)} days for the lower chart took {past.ms.toFixed(0)} ms. Disagreement is how far the average dollar sits from the median value of the same thing, no single gap counting for more than 100%; it is a reason to look, not a signal.
        Hover a dot to see who said it, click to open its book, drag the lower chart to travel.
      </Note>
      <div className="tele">
        <Cell k="As known on" v={dayOf(now)} big />
        <Cell k="Lenders disagree" v={gap(state.loan.disagreement)} /><Cell k="Funds disagree" v={gap(state.share.disagreement)} />
        <Cell k="Loan $ under 90" v={state.loan.cents ? `${(low * 100).toFixed(1)}%` : "–"} />
        <Cell k="Loans" v={money(state.loan.cents / 100)} /><Cell k="Shares" v={money(state.share.cents / 100)} />
        <Cell k="Changed" v={count(state.moved)} /><Cell k="State hash" v={state.hash} />
      </div>
      <div className="viz" ref={box} role="img" aria-label={`${count(state.loan.quotes + state.share.quotes)} filed values live on ${dayOf(now)}`}
        onPointerDown={(e) => { if (!scrub(e)) { const f = find(e); if (f) open(`BOOK ${r.about.instruments[f.q.instrument][0]}`); } }}
        onPointerMove={(e) => { if (!playing && !e.buttons) setHit(find(e)); }} onPointerLeave={() => setHit(null)}>
        <canvas ref={gl} /><canvas ref={over} />
        {failed && <div className="empty">{failed}</div>}
      </div>
      <div className="deck">
        <button className="go" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚ PAUSE" : now >= END ? "▶ PLAY FROM 2022" : "▶ PLAY"}</button>
        {SPEEDS.map((s) => <button key={s} aria-pressed={s === speed} onClick={() => setSpeed(s)}>{s} days/s</button>)}
        <button onClick={verify} disabled={check === "running"} title="Rebuild this day from the filings with SQL and compare every instrument">CHECK AGAINST SQL</button>
        <span role="status">
          {check === "running" ? "Rebuilding this day in DuckDB…" : typeof check === "string" ? check
            : check ? (check.wrong.length ? <b className="bad">▲ {check.wrong.length} differ: {check.wrong.slice(0, 3).join(", ")}</b>
              : <><b>✓ {check.day}: {count(check.instruments)} instruments, {count(check.quotes)} values, all identical.</b> SQL {check.sqlMs.toFixed(0)} ms, engine {past.jump.toFixed(2)} ms.</>)
            : playing && fps ? `${fps} frames a second` : `Newest loan or share filing ${new Date(r.about.last * DAY).toISOString().slice(0, 10)}`}
        </span>
      </div>
    </>
  );
}
