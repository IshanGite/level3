// The cloud: every future of the deal as a line, from the day it is bought to the day it is sold. Light comes from gl.ts;
// this lays axes, the middle and the edges over it, reads values under the mouse, and lets a hand pick out some endings.
import { beam, plate } from "../viz/light";
import { useEffect, useMemo, useRef, useState } from "react";
import { clip, FONT, INK, useBox, useDraw } from "../viz/canvas";
import { pct, signedPct } from "../format";
import { times } from "../listed/parts";
import { yearly, type Engine, type Play } from "./engine";
import { Cloud, down, TOP, up, type Box } from "./gl";

const L = 40, T = 20, B = 32, TICKS = [0, 0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 10], BINS = 64;
type Props = { e: Engine; play: Play; pick: [number, number] | null; onPick: (p: [number, number] | null) => void; target: number; start: number };

export function Futures({ e, play, pick, onPick, target, start }: Props) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), gl = useRef<HTMLCanvasElement>(null), cv = useRef<HTMLCanvasElement>(null), cloud = useRef<Cloud | null>(null);
  const [bad, setBad] = useState(""), [at, setAt] = useState<{ x: number; y: number } | null>(null), [drag, setDrag] = useState<[number, number] | null>(null);
  const n = play.years.length, R = w > 460 ? 88 : 10, b: Box = useMemo(() => ({ x: L, y: T, w: Math.max(1, w - L - R), h: Math.max(1, h - T - B) }), [w, h, R]);
  // The hand's range lives in a ref as well: a quick drag is over before the screen is drawn again.
  const held = useRef<[number, number] | null>(null), hold = (d: [number, number] | null) => { held.current = d; setDrag(d); };
  const range = drag ? ([Math.min(...drag), Math.max(...drag)] as [number, number]) : pick;

  useEffect(() => { try { cloud.current ??= new Cloud(gl.current!); } catch (x) { setBad(String(x instanceof Error ? x.message : x)); } }, []);
  // Endings by size, for the bars at the right. Read now: the engine's memory is only good until its next call.
  const bars = useMemo(() => {
    const end = e.future(n), v = new Float64Array(BINS);
    for (let i = 0; i < end.length; i++) v[Math.min(BINS - 1, Math.floor(up(end[i]) * BINS))]++;
    return v;
  }, [e, play, n]);
  useEffect(() => { cloud.current?.aim(Array.from({ length: n }, (_, k) => e.future(k + 1))); }, [e, play, n]);
  const lo = range?.[0], hi = range?.[1];
  useEffect(() => {
    if (w < 2 || h < 2) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let id = 0;
    const step = () => { if (cloud.current?.draw(w, h, window.devicePixelRatio || 1, b, lo == null || hi == null ? null : [lo, hi], still)) id = requestAnimationFrame(step); };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [play, w, h, b, lo, hi]);

  const X = (year: number) => b.x + (year / n) * b.w, Y = (m: number) => b.y + (1 - up(m)) * b.h;
  const hot = at && at.x >= b.x - 6 ? Math.max(0, Math.min(n, Math.round(((at.x - b.x) / b.w) * n))) : null;

  useDraw(cv, w, h, (g) => {
    g.font = `11px ${FONT}`; g.lineWidth = 1; g.textAlign = "right";
    let last = Infinity;
    for (const m of TICKS) {
      const y = Math.round(Y(m)) + 0.5; if (last - y < 13) continue; last = y;
      g.globalAlpha = m === 1 ? 0.75 : 0.2; g.strokeStyle = m === 1 ? "#fff" : INK.axis; g.beginPath(); g.moveTo(b.x, y); g.lineTo(b.x + b.w, y); g.stroke(); g.globalAlpha = 1;
      g.fillStyle = m === 1 ? INK.hi : INK.low; g.fillText(m === TOP ? `${m}×+` : `${m}×`, L - 6, y);
    }
    // The goal.
    const goal = Y((1 + target) ** n);
    if ((1 + target) ** n < TOP) { g.setLineDash([3, 3]); g.strokeStyle = INK.mid; g.beginPath(); g.moveTo(b.x, goal); g.lineTo(b.x + b.w, goal); g.stroke(); g.setLineDash([]); label(g, `${pct(target)} a year`, b.x + 5, goal - 8); }
    // The middle, the half of all futures around it, and the nine in ten.
    const line = (k: number) => { const p = new Path2D(); p.moveTo(X(0), Y(1)); play.years.forEach((y, i) => p.lineTo(X(i + 1), Y(y.q[k]))); return p; };
    for (const [k, width, dash] of [[0, 1, [1, 3]], [6, 1, [1, 3]], [2, 1, []], [4, 1, []], [3, 2, []]] as [number, number, number[]][]) {
      const p = line(k); g.setLineDash([]); g.strokeStyle = "rgba(0,0,0,.65)"; g.lineWidth = width + 2.5; g.stroke(p); g.setLineDash(dash); g.strokeStyle = "#fff"; g.lineWidth = width; g.stroke(p);
    }
    g.setLineDash([]); g.lineWidth = 1;
    g.textAlign = "center";
    for (let y = 0; y <= n; y++) {
      const x = X(y); g.textAlign = y === 0 ? "left" : y === n && R < 20 ? "right" : "center";
      g.fillStyle = hot === y ? INK.hi : INK.mid; g.fillText(y === 0 ? `${start}` : b.w / n > 52 ? `year ${y}` : String(y), y === 0 ? b.x : x, h - 21);
      if (y && b.w / n > 52) { const s = play.years[y - 1].short; g.fillStyle = s >= 0.2 ? "#ffb274" : INK.low; g.fillText(`${pct(s, s < 0.095 ? 1 : 0)}${b.w / n > 84 || y === 1 ? " short" : ""}`, x, h - 8); }
    }
    g.textAlign = "left"; g.fillStyle = INK.mid; g.fillText(clip(g, "THE BUYER'S MONEY, AS A MULTIPLE OF WHAT IT PUT IN    white: the middle, the half around it, 9 in 10", w - L - 6), L, 9);
    if (R > 20) {
      const x0 = b.x + b.w + 8, big = Math.max(...bars), wide = R - 14, each = b.h / BINS;
      bars.forEach((c, i) => {
        if (!c) return;
        const m = down((i + 0.5) / BINS), on = !range || (m >= range[0] && m <= range[1]);
        g.globalAlpha = on ? 1 : 0.25; beam(g, x0, x0 + Math.max(2, (c / big) * wide), b.y + b.h - (i + 0.5) * each, Math.max(1, Math.round(each - 3)), m >= 1 ? "#338ced" : "#e76624");
      });
      g.globalAlpha = 1; g.fillStyle = INK.low; g.fillText("endings", x0 + 30, h - 21);
    }
    if (range) {
      const a = Y(range[1]), z = Y(range[0]); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(b.x + b.w + 7, a); g.lineTo(b.x + b.w + 3, a); g.lineTo(b.x + b.w + 3, z); g.lineTo(b.x + b.w + 7, z); g.stroke();
    }
    if (hot == null || drag) return;
    const x = Math.round(X(hot)) + 0.5; g.strokeStyle = "rgba(255,255,255,.5)"; g.lineWidth = 1; g.beginPath(); g.moveTo(x, b.y); g.lineTo(x, b.y + b.h); g.stroke();
    const y = hot ? play.years[hot - 1] : null, t = (m: number) => `${times(m, 2)}  ${signedPct(yearly(m, hot))} a year`;
    const rows: [string, string][] = y ? [["1 in 10 above", t(y.q[5])], ["1 in 4 above", t(y.q[4])], ["the middle", t(y.q[3])], ["1 in 4 below", t(y.q[2])], ["1 in 10 below", t(y.q[1])], ["below what it put in", pct(y.loss)], ["short of cash by then", pct(y.short, y.short < 0.095 ? 1 : 0)]] : [["the day it buys", "1×"]];
    const kw = Math.max(...rows.map((r) => g.measureText(r[0]).width)), tw = kw + Math.max(...rows.map((r) => g.measureText(r[1]).width)) + 34, th = rows.length * 14 + 24, tx = x + 12 + tw > w ? Math.max(2, x - 12 - tw) : x + 12, ty = Math.max(T, Math.min(h - th - 4, (at?.y ?? 0) - th / 2));
    plate(g, tx, ty, tw, th); g.lineWidth = 1;
    g.textAlign = "left"; g.fillStyle = INK.hi; g.fillText(hot ? `If sold after year ${hot}` : "Bought", tx + 8, ty + 12);
    rows.forEach((r, i) => { g.textAlign = "left"; g.fillStyle = INK.mid; g.fillText(r[0], tx + 8, ty + 28 + i * 14); g.textAlign = "right"; g.fillStyle = r[0] === "the middle" ? INK.hi : INK.ink; g.fillText(r[1], tx + tw - 8, ty + 28 + i * 14); });
  }, [play, bars, hot, at?.y, lo, hi, drag, b, target, start]);

  const spot = (v: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { x: v.clientX - r.left, y: v.clientY - r.top }; };
  const m = (y: number) => down(1 - (y - b.y) / b.h);
  if (bad) return <div className="viz" ref={box}><div className="empty">{bad}</div></div>;
  return (
    <div className="viz cloud" ref={box} role="img" aria-label={`Every future of the deal over ${n} years. The middle one ends at ${times(play.years[n - 1].q[3], 2)} the money put in.`}
      onPointerDown={(v) => { if (v.pointerType === "touch") return; v.currentTarget.setPointerCapture(v.pointerId); const y = m(spot(v).y); hold([y, y]); }}
      onPointerMove={(v) => { const p = spot(v); setAt(p); if (held.current) hold([held.current[0], m(p.y)]); }}
      onPointerUp={(v) => { if (!held.current) return; const y = m(spot(v).y), a = Math.min(held.current[0], y), z = Math.max(held.current[0], y); hold(null); onPick(up(z) - up(a) > 0.02 ? [a, z >= TOP * 0.995 ? Infinity : z] : null); }}
      onPointerCancel={() => hold(null)} onPointerLeave={() => setAt(null)}>
      <canvas ref={gl} /><canvas ref={cv} />
    </div>
  );
}
function label(g: CanvasRenderingContext2D, s: string, x: number, y: number) { const tw = g.measureText(s).width; g.textAlign = "left"; g.fillStyle = "rgba(0,0,0,.75)"; g.fillRect(x - 2, y - 6, tw + 4, 12); g.fillStyle = INK.ink; g.fillText(s, x, y); }
