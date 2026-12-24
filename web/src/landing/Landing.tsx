// The opening page. Its picture is the data itself: every private loan as one thread, at what its lenders have said it is worth.
import { useEffect, useMemo, useRef, useState } from "react";
import { boot, saved } from "../db";
import { count, longDate, price } from "../format";
import { DESKS, openDesk, setCmd, TODAY, useAppState } from "../state";
import { Emblem } from "../desk/Emblem";
import { press } from "../desk/actions";
import { getUi, openGuide, setUi } from "../desk/ui";
import { clip, FONT, INK, iso, useBox } from "../viz/canvas";
import { plate } from "../viz/light";
import { loans, WEEK } from "../viz/market";
import { Mark3 } from "../desk/Mark";
import { across, camera, depth, level, project, Threads, WIDE } from "./threads";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const nice = (s: string) => s.replace(/\s*\(.*\)$/, "");

export function Landing({ ready, error, leave, done }: { ready: boolean; error: string; leave: () => void; done: () => void }) {
  const s = useAppState(), first = useRef(s), [leaving, setLeaving] = useState(false), [tip, setTip] = useState("");
  const [box, { w, h }] = useBox<HTMLDivElement>(), gl = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null);
  const live = useRef({ t0: 0, tx: 0, ty: 0, x: 0, y: 0, mx: -1, my: -1, pick: -1, moved: false, leave: 0, m: new Float32Array(16) });
  const data = useMemo(() => {
    const f = ready ? saved("wall", { day: TODAY }) : null;
    if (!f) return null;
    const now = Date.parse(TODAY + "T00:00:00Z"), d = loans(f.rows(), now), alive = d.rows.filter((r) => !Number.isNaN(r.now));
    return { ...d, alive: alive.length, under: alive.filter((r) => r.now < 90).length, lenders: new Set(f.rows().map((r) => r.holder)).size };
  }, [ready]);

  const go = () => { if (live.current.leave || !ready) return; live.current.leave = performance.now(); setLeaving(true); leave(); setTimeout(done, still() ? 0 : 520); };
  const enter = useRef(go); enter.current = go;
  // Whatever changes the desk (a digit, the finder, a click on a loan) opens it.
  useEffect(() => { if (s.layout !== first.current.layout || s.day !== first.current.day) enter.current(); }, [s]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (getUi().over || e.defaultPrevented) return;
      const name = press(e), desk = DESKS.find((d) => d.key && d.key === name);
      if (name === "mod+k" || name === "/") { e.preventDefault(); setUi({ over: "find", seed: "" }); }
      else if (e.metaKey || e.ctrlKey || e.altKey) return;
      else if (name === "Enter" || name === "Escape") { if (name === "Enter" && (e.target as HTMLElement).tagName === "BUTTON") return; e.preventDefault(); enter.current(); }
      else if (desk) openDesk(desk);
      else if (/^[a-z]$/.test(name)) { e.preventDefault(); setUi({ over: "find", seed: name }); }
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, []);

  useEffect(() => {
    if (!data || w < 2 || h < 2) return;
    let art: Threads;
    try { art = new Threads(gl.current!); } catch { return; }                 // no WebGL: the words and the desks still work
    art.load(data);
    const l = live.current, calm = still(), n = data.rows.length, phone = w < 860, dpr = Math.min(2, window.devicePixelRatio || 1), top = over.current!, g = top.getContext("2d")!;
    top.width = w * dpr; top.height = h * dpr; l.t0 ||= performance.now();
    const at = (rank: number) => depth(rank / Math.max(1, n - 1));
    let id = 0, drawn = "";
    const edge = box.current!.getBoundingClientRect(), say = box.current!.querySelector(".ask-land")!.getBoundingClientRect(), covered = (x: number, y: number) => x < say.right - edge.left + 24 && y > say.top - edge.top - 12;
    const frame = (now: number) => {
      id = requestAnimationFrame(frame);
      const age = (now - l.t0) / 1000, k = calm ? 1 : Math.min(1, age / 3.1), open = 1 - (1 - k) ** 2.4, out = l.leave && !calm ? Math.min(1, (now - l.leave) / 520) : 0;
      l.x += (l.tx - l.x) * 0.06; l.y += (l.ty - l.y) * 0.06;
      const sway = calm ? 0 : Math.sin(age * 0.17), push = out * out;
      const ang = -0.34 + 0.05 * sway + l.x * 0.13 + (1 - open) * -0.28, up = 0.5 + 0.03 * Math.sin(age * 0.13) - l.y * 0.1, R = (phone ? 7.4 : 5.5) - push * 4;
      const m = camera([Math.sin(ang) * Math.cos(up) * R, Math.sin(up) * R - 0.3, Math.cos(ang) * Math.cos(up) * R], [0, -0.42, 0], 0.62, w / h, phone ? 0 : 0.13, phone ? 0.36 : 0.1);
      l.m = m;
      const shown = k < 1 ? -WIDE / 2 + open * WIDE : 99, beat = calm ? -99 : -WIDE / 2 + (((age - 3.6) % 9) / 3.4) * (WIDE + 0.6);
      const mark = calm ? `${l.pick} ${l.x.toFixed(3)} ${l.y.toFixed(3)} ${l.leave}` : "";
      if (calm && mark === drawn) return;
      drawn = mark;

      // The thread under the pointer: nearest on the page, among those already drawn.
      if (l.moved) {
        l.moved = false; let best = 14, pick = -1; const f = 1;
        if (l.mx >= 0) for (let i = 0; i < n; i++) {
          const r = data.rows[i], z = at(i); let px = NaN, py = NaN;
          for (let j = 0; j < data.N; j += f) {
            const v = r.vals[j]; if (Number.isNaN(v)) { px = NaN; continue; }
            const [x, y] = project(m, across(j / (data.N - 1)), level(v), z, w, h);
            if (!Number.isNaN(px) && l.mx >= Math.min(px, x) - 3 && l.mx <= Math.max(px, x) + 3) { const d = distance(l.mx, l.my, px, py, x, y); if (d < best) { best = d; pick = i; } }
            px = x; py = y;
          }
        }
        l.pick = pick; box.current!.style.cursor = pick >= 0 ? "pointer" : "";
      }
      art.draw(m, w, h, dpr, shown, beat, l.pick);

      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.textBaseline = "middle"; g.globalAlpha = Math.max(0, Math.min(1, age / 0.8)) * (1 - out);
      const P = (x: number, v: number, z: number) => project(m, x, level(v), z, w, h), zf = depth(0) + 0.12, xr = WIDE / 2 + 0.1;
      // Years along the near edge of the sheet, values down the far right.
      g.font = `500 11px ${FONT}`; g.textAlign = "center";
      for (let y = new Date(data.t0).getUTCFullYear() + 1; y <= 2026; y++) {
        const k0 = (Date.UTC(y, 0, 1) - data.t0) / ((data.N - 1) * WEEK), [a, b] = P(across(k0), 100, zf), [c, d] = P(across(k0), 100, zf + 0.09);
        g.strokeStyle = "#52606a"; g.lineWidth = 1; g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); g.fillStyle = INK.mid; if (phone || !covered(c, d + 10)) g.fillText(String(y), c + (c - a) * 0.6, d + 10);
      }
      if (!phone) {
        // The scale stands where the threads end, on the plane of the most troubled loan.
        const zs = depth(0), [ax, ay] = P(xr, 100, zs), [bx, by] = P(xr, 36, zs); g.strokeStyle = "#39424a"; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.textAlign = "left";
        for (const v of [100, 90, 80, 60, 40]) { const [x, y] = P(xr, v, zs); g.fillStyle = "#8b98a2"; g.fillRect(x - 3, Math.round(y), 7, 1); g.fillStyle = v === 100 ? INK.hi : INK.mid; g.font = `${v === 100 ? 600 : 500} 11px ${FONT}`; g.fillText(v === 100 ? "100 owed" : String(v), x + 8, y); }
        // The furthest fallen are named where their threads end, spaced so no two names touch.
        if (k >= 1) {
          g.globalAlpha *= Math.min(1, (age - 3.1) / 0.6); g.font = `500 12px ${FONT}`;
          const lx = Math.max(ax, bx) + 44, room = w - lx - 58, named = data.rows.slice(0, 9).map((r, i) => ({ r, i, at: P(WIDE / 2, r.now, at(i)), y: 0 })).filter((q) => !Number.isNaN(q.r.now)).sort((p, q) => p.at[1] - q.at[1]);
          named.forEach((q) => { q.y = q.at[1]; });
          for (let turn = 0; turn < 12; turn++) for (let i = 1; i < named.length; i++) { const gap = 17 - (named[i].y - named[i - 1].y); if (gap > 0) { named[i].y += gap / 2; named[i - 1].y -= gap / 2; } }
          if (room > 40) for (const { r, i, at: [x, y0], y } of named) {
            const on = i === l.pick; g.strokeStyle = on ? "#fff" : "#39424a"; g.lineWidth = 1; g.beginPath(); g.moveTo(x + 6, y0); g.lineTo(lx - 22, y); g.lineTo(lx - 5, y); g.stroke();
            const t = clip(g, nice(r.name), room); g.fillStyle = on ? "#fff" : INK.ink; g.fillText(t, lx, y); const tw = g.measureText(t).width; g.fillStyle = "#ffb274"; g.fillText(price(r.now), lx + tw + 7, y);
          }
        }
      }
      const r = data.rows[l.pick];
      if (r) {
        g.globalAlpha = 1 - out; const last = lastOf(r.vals), start = r.vals.find((v) => !Number.isNaN(v))!, when = iso(data.t0 + last * WEEK), tail = Number.isNaN(r.now) ? `Last valued ${longDate(when)} at ${price(r.vals[last])}` : `${price(start)} at first, ${price(r.now)} now`;
        g.font = `600 15px ${FONT}`; const a = g.measureText(nice(r.name)).width; g.font = `500 12px ${FONT}`; const bw = Math.max(a, g.measureText(tail).width, 150) + 26;
        const x = Math.min(w - bw - 10, Math.max(10, l.mx + 18)), y = Math.max(10, l.my - 72);
        plate(g, x, y, bw, 58); g.textAlign = "left"; g.fillStyle = "#fff"; g.font = `600 15px ${FONT}`; g.fillText(nice(r.name), x + 13, y + 20); g.fillStyle = INK.mid; g.font = `500 12px ${FONT}`; g.fillText(tail, x + 13, y + 40);
      }
    };
    id = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(id); };
  }, [data, w, h, box]);
  useEffect(() => { const cv = gl.current; return () => { cv?.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext(); }; }, []);

  const point = (e: React.PointerEvent) => { const l = live.current, r = box.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, words = (e.target as HTMLElement).tagName !== "CANVAS"; l.tx = (x / w) * 2 - 1; l.ty = (y / h) * 2 - 1; l.mx = words ? -1 : x; l.my = y; l.moved = true; };
  const pick = () => { const r = data?.rows[live.current.pick]; if (r) { setCmd(s.focus, `BOOK ${r.key}`); enter.current(); } };
  const desk = DESKS.find((d) => d.name === tip);
  return (
    <div className="land" data-out={leaving} ref={box} onPointerMove={point} onPointerLeave={() => { const l = live.current; l.tx = l.ty = 0; l.mx = -1; l.moved = true; }}>
      <canvas ref={gl} onClick={pick} aria-label="Every private loan as a thread, falling as its lenders mark it down" /><canvas ref={over} className="names" aria-hidden="true" />
      <header><b><Mark3 size={1.3} />LEVEL 3</b><span>{data ? <>{longDate(TODAY)}<i />{count(boot.claims)} values from SEC filings<i />the database runs in this tab</> : null}</span></header>
      <div className="say">
        <h1>What things are worth when no market says.</h1>
        <p>{error || (data ? <>Each thread is a private loan: what its lenders say <b>$100</b> of it is worth. {count(data.rows.length)} loans, {data.lenders} lenders. <b className="hot">{data.under} of the {data.alive}</b> valued now are under 90.</> : "Reading the filings…")}</p>
        <div className="ask-land"><button className="line" disabled={!ready} onClick={() => setUi({ over: "find", seed: "" })}><em>›</em><span>Company, fund, loan or command</span><u /></button><button className="go" disabled={!ready} onClick={go}>Open the terminal <kbd>↵</kbd></button></div>
        <p className="guide-in"><span>First time here?</span><button disabled={!ready} onClick={() => openGuide("plain", "tag")}>Explain it simply</button><button disabled={!ready} onClick={() => openGuide("pro", "tag")}>I work with markets</button></p>
      </div>
      <nav aria-label="Desks" onPointerLeave={() => setTip("")}>
        <p>{desk?.what ?? "Ten desks, one key each"}</p>
        {DESKS.filter((d) => d.key).map((d) => <button key={d.key} disabled={!ready} onPointerEnter={() => setTip(d.name)} onFocus={() => setTip(d.name)} onClick={() => openDesk(d)}><Emblem of={d.name} size={34} /><span>{d.name}</span><i>{d.key}</i></button>)}
      </nav>
    </div>
  );
}
const lastOf = (v: Float32Array) => { let i = v.length - 1; while (i > 0 && Number.isNaN(v[i])) i--; return i; };
function distance(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
