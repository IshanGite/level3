// Any table of numbers with two axes, as a landscape you can turn. Takes what Heat takes, so the two trade places at the press of a button.
import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { Heat, type Tick } from "./Heat";
import { clip, FONT, INK, niceTicks, useBox, useDraw } from "./canvas";
import { back as away, between, camera, HOME, project, shapeOf, spot, under, type Eye } from "./terrain";
import { plate } from "./light";
import { SurfaceGL } from "./terrain-gl";

type Props = ComponentProps<typeof Heat> & {
  fmt: (v: number) => string;                                    // the height scale's labels
  lift?: (v: number) => number;                                  // value to height, 0 to 1; a straight line from least to most if left out
  z?: Tick[];                                                    // the height scale's marks, when `lift` is not a straight line
  every?: [number, number];                                      // columns and rows between ruled lines
  rings?: number;                                                // contour lines from bottom to top
  only?: boolean;                                                // no flat version offered
};
const PAD = { l: 44, r: 40, t: 24, b: 34 }, calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches, soft = (t: number) => 1 - (1 - t) ** 4;
let flatFirst = false;                                           // the last choice, kept while the page is open

export function Surface(p: Props) {
  const [flat, setFlat] = useState(flatFirst), [broken, setBroken] = useState(false);
  if (broken) return <Heat {...p} />;
  return (
    <div className="surf">
      {flat && !p.only ? <Heat {...p} /> : <Block {...p} fail={() => setBroken(true)} />}
      {!p.only && <div className="turn">{(["3D", "Flat"] as const).map((k) => <button key={k} aria-pressed={(k === "Flat") === flat} onClick={() => { flatFirst = k === "Flat"; setFlat(flatFirst); }}>{k}</button>)}</div>}
    </div>
  );
}

function Block({ cols, rows, v, color, x, y, z, title, here, path, tip, onPick, label, fmt, lift, every = [Math.max(1, Math.round(cols / 24)), Math.max(1, Math.round(rows / 12))], rings = 14, fail }: Props & { fail: () => void }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), back = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null), gl = useRef<SurfaceGL | null>(null);
  const [eye, setEye] = useState<Eye>(HOME), [hot, setHot] = useState<{ c: number; r: number } | null>(null), [live, setLive] = useState({ t: 1, grow: 0, turn: 0.5 }), first = useRef(true), held = useRef(false);
  const data = useMemo(() => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < cols * rows; i++) if (Number.isFinite(v[i])) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); }
    const up = lift ?? ((q: number) => (q - lo) / (hi - lo || 1)), out = new Float32Array(cols * rows), paint = new Uint8Array(cols * rows * 4);
    for (let i = 0; i < out.length; i++) { out[i] = Number.isFinite(v[i]) ? Math.max(0, Math.min(1, up(v[i]))) : NaN; if (!Number.isNaN(out[i])) paint.set(color(v[i]), i * 4); }
    return { lift: out, paint, marks: z ?? (hi > lo ? niceTicks(lo, hi, 4).map((q) => ({ at: up(q), label: fmt(q) })) : []) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cols, rows, v, color, lift, z]);

  useEffect(() => { try { gl.current = new SurfaceGL(cv.current!); } catch { fail(); } return () => { gl.current?.free(); gl.current = null; }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // Heights rise the first time and slide after that, so a change can be followed by eye.
  useEffect(() => {
    const g = gl.current;
    if (!g) return;
    const moved = g.load({ cols, rows, lift: data.lift, paint: data.paint }), rise = first.current, long = rise ? 1100 : 320, t0 = performance.now();
    first.current = false;
    if (calm() || (!rise && !moved)) { setLive({ t: 1, grow: 1, turn: 0 }); return; }
    let id = 0;
    const go = (now: number) => { const k = soft(Math.min(1, Math.max(0, now - t0) / long)); setLive(rise ? { t: 1, grow: k, turn: 0.5 * (1 - k) } : { t: k, grow: 1, turn: 0 }); if (k < 1) id = requestAnimationFrame(go); };
    id = requestAnimationFrame(go);
    return () => cancelAnimationFrame(id);
  }, [data, cols, rows]);
  useEffect(() => { gl.current?.line((path?.pts ?? []).map(([c, r]) => (Number.isNaN(r) || r < 0 || r > rows || c < 0 || c > cols ? [NaN, 0, 0] : [spot(c - 0.5, cols), between(data.lift, cols, rows, c - 0.5, r - 0.5), spot(r - 0.5, rows)]))); }, [path, data, cols, rows]);

  const shape = shapeOf(w, h), at: Eye = { ...eye, yaw: eye.yaw - live.turn }, view = camera(at, shape, w || 1, h || 1, PAD);
  const P = (a: number, b: number, c: number) => project(view, w, h, a * shape.ax, b * shape.ay, c * shape.az);
  // The two sides nearest the reader carry the labels; the two behind are ruled like graph paper.
  const nearZ = Math.cos(at.yaw) >= 0 ? -1 : 1, nearX = Math.sin(at.yaw) <= 0 ? -1 : 1, mark = here && { c: here.c - 0.5, r: here.r - 0.5 };

  useDraw(back, w, h, (g) => {
    if (w < 60 || h < 60) return;
    const line = (a: number[], b: number[], c: string) => { g.strokeStyle = c; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); };
    g.font = `11px ${FONT}`; g.lineWidth = 1;
    const X = (t: Tick) => spot(t.at - 0.5, cols), Y = (t: Tick) => spot(t.at - 0.5, rows), xs = x.filter((t) => Math.abs(X(t)) <= 1.03), ys = y.filter((t) => Math.abs(Y(t)) <= 1.03);
    for (const t of xs) { line(P(X(t), 0, -1), P(X(t), 0, 1), INK.line); line(P(X(t), 0, -nearZ), P(X(t), 1, -nearZ), INK.line); }
    for (const t of ys) { line(P(-1, 0, Y(t)), P(1, 0, Y(t)), INK.line); line(P(-nearX, 0, Y(t)), P(-nearX, 1, Y(t)), INK.line); }
    // The height scale stands on whichever upright is furthest to the left.
    const posts: [number, number][] = [[-nearX, nearZ], [nearX, -nearZ]], [px, pz] = P(posts[0][0], 0, posts[0][1])[0] < P(posts[1][0], 0, posts[1][1])[0] ? posts[0] : posts[1];
    let last = Infinity;
    for (const t of data.marks) if (t.at >= -0.001 && t.at <= 1.001) {
      line(P(-1, t.at, -nearZ), P(1, t.at, -nearZ), INK.line); line(P(-nearX, t.at, -1), P(-nearX, t.at, 1), INK.line);
      const q = P(px, t.at, pz);
      if (Math.abs(last - q[1]) < 13) continue;
      last = q[1]; g.fillStyle = INK.mid; g.textAlign = "right"; g.fillText(t.label, q[0] - 6, q[1]);
    }
    for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) line(P(a[0], 0, a[1]), P(b[0], 0, b[1]), INK.axis);
    line(P(px, 0, pz), P(px, 1, pz), INK.axis);
    // Labels hang off the near edges, on the outer side, and never touch one another.
    const hang = (list: Tick[], spotOf: (t: Tick) => [number, number], out: [number, number]) => {
      const used: [number, number, number][] = [];
      for (const t of list) {
        const [a, b] = spotOf(t), p = P(a, 0, b), q = P(a + out[0] * 0.07, 0, b + out[1] * 0.07), left = q[0] < p[0] - 1, tw = g.measureText(t.label).width;
        const cx = q[0] + (left ? -tw / 2 : tw / 2) * Math.min(1, Math.abs(q[0] - p[0]) / 8), cy = q[1] + 5;
        if (used.some(([ux, uy, uw]) => Math.abs(ux - cx) < (uw + tw) / 2 + 6 && Math.abs(uy - cy) < 12) || cx - tw / 2 < 0 || cx + tw / 2 > w || cy > h - 4) continue;
        used.push([cx, cy, tw]); line(p, q, INK.axis); g.textAlign = "center"; g.fillStyle = INK.mid; g.fillText(t.label, cx, cy + 2);
      }
    };
    hang(xs, (t) => [Math.max(-1, Math.min(1, X(t))), nearZ], [0, nearZ]); hang(ys, (t) => [nearX, Math.max(-1, Math.min(1, Y(t)))], [nearX, 0]);
  }, [eye, live, data, x, y]);

  useEffect(() => {
    if (w < 60 || h < 60) return;
    const c = Math.cos(at.yaw), s = Math.sin(at.yaw), p = Math.cos(at.pitch), q = Math.sin(at.pitch);
    const id = requestAnimationFrame(() => gl.current?.draw(w, h, { view, shape: [shape.ax, shape.ay, shape.az], eye: [away(shape) * s * p, away(shape) * q + 0.36, -away(shape) * c * p], t: live.t, grow: live.grow, hot, every, rings }));
    return () => cancelAnimationFrame(id);
  });

  useDraw(over, w, h, (g) => {
    g.font = `11px ${FONT}`; g.textAlign = "left"; g.fillStyle = INK.mid;
    // The 3D and Flat buttons sit at the right end, so a long title breaks at its dot.
    const cut = g.measureText(title).width > w - 104 ? title.indexOf(" · ") : -1;
    if (cut < 0) g.fillText(title, 9, 10); else { g.fillText(title.slice(0, cut), 9, 10); g.fillText(clip(g, title.slice(cut + 3), w - 104), 9, 25); }
    if (live.grow < 0.98) return;
    const say = (text: string[], px: number, py: number) => {
      const tw = Math.max(...text.map((t) => g.measureText(t).width)) + 16, th = text.length * 14 + 8, tx = px + 14 + tw > w ? Math.max(2, px - 14 - tw) : px + 14, ty = Math.max(2, Math.min(h - th - 2, py - th - 6));
      plate(g, tx, ty, tw, th); g.textAlign = "left";
      text.forEach((t, i) => { g.fillStyle = i ? INK.ink : INK.hi; g.fillText(t, tx + 8, ty + 11 + i * 14); });
    };
    if (path) { const s = path.pts.filter(([c, r]) => c >= 0 && c <= cols && !Number.isNaN(r) && r > rows * 0.12 && r < rows * 0.88), q = s[Math.floor(s.length * 0.6)]; if (q) { const a = P(spot(q[0] - 0.5, cols), between(data.lift, cols, rows, q[0] - 0.5, q[1] - 0.5), spot(q[1] - 0.5, rows)), tw = g.measureText(path.label).width + 10; g.fillStyle = "#000"; g.fillRect(a[0] + 6, a[1] - 20, tw, 15); g.fillStyle = "#fff"; g.fillText(path.label, a[0] + 11, a[1] - 12); } }
    if (mark && mark.c >= -0.5 && mark.c <= cols && mark.r <= rows) {
      // A pin standing where the rest of the screen is.
      const c = Math.max(0, Math.min(cols - 1, mark.c)), r = Math.max(0, Math.min(rows - 1, mark.r)), zz = between(data.lift, cols, rows, c, r);
      if (!Number.isNaN(zz)) { const a = P(spot(c, cols), zz, spot(r, rows)); g.fillStyle = "#fff"; g.fillRect(a[0] - 0.75, a[1] - 26, 1.5, 26); g.beginPath(); g.arc(a[0], a[1] - 28, 4.5, 0, 7); g.fill(); g.strokeStyle = "#000"; g.lineWidth = 1.5; g.stroke(); }
    }
    if (hot && !held.current) { const q = P(spot(hot.c, cols), data.lift[hot.r * cols + hot.c], spot(hot.r, rows)); g.fillStyle = "#fff"; g.beginPath(); g.arc(q[0], q[1], 3.5, 0, 7); g.fill(); g.strokeStyle = "#000"; g.stroke(); say(tip(hot.c, hot.r, v[hot.r * cols + hot.c]), q[0], q[1]); }
  }, [eye, live, hot, data, path, here?.c, here?.r, title]);

  const find = (e: React.PointerEvent | React.MouseEvent) => { const b = box.current!.getBoundingClientRect(); return under(view, shape, w, h, cols, rows, data.lift, e.clientX - b.left, e.clientY - b.top); };
  const down = (e: React.PointerEvent) => {
    if (e.button) return;
    const el = e.currentTarget as HTMLElement, x0 = e.clientX, y0 = e.clientY, from = eye; let turned = false;
    el.setPointerCapture(e.pointerId);
    const mv = (m: PointerEvent) => { if (!turned && Math.hypot(m.clientX - x0, m.clientY - y0) < 4) return; turned = true; held.current = true; setHot(null); setEye({ ...from, yaw: from.yaw + (m.clientX - x0) * 0.008, pitch: Math.max(0.14, Math.min(1.45, from.pitch + (m.clientY - y0) * 0.006)) }); };
    const up = (m: PointerEvent) => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); held.current = false; if (!turned && m.type === "pointerup") { const q = find(e); if (q && onPick) onPick(q.c, q.r); } };
    el.addEventListener("pointermove", mv); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  useEffect(() => { const el = box.current!, on = (e: WheelEvent) => { e.preventDefault(); setEye((q) => ({ ...q, zoom: Math.max(0.8, Math.min(3, q.zoom * Math.exp(-e.deltaY * 0.0022))) })); }; el.addEventListener("wheel", on, { passive: false }); return () => el.removeEventListener("wheel", on); }, [box]);
  const key = (e: React.KeyboardEvent) => { const d = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key]; if (!d || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); setEye((q) => ({ ...q, yaw: q.yaw + d[0], pitch: Math.max(0.14, Math.min(1.45, q.pitch + d[1])) })); };
  return (
    <div className="viz block" ref={box} role="img" tabIndex={0} aria-label={`${label}. Arrow keys turn it.`} title="" onPointerDown={down} onPointerMove={(e) => { if (!held.current && !e.buttons) setHot(find(e)); }} onPointerLeave={() => setHot(null)} onDoubleClick={() => setEye(HOME)} onKeyDown={key}>
      <canvas ref={back} /><canvas ref={cv} /><canvas ref={over} />
    </div>
  );
}
