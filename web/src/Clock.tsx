// The one clock. Above the track: how many figures became public each week, drawn only up to
// the clock (the future is blank because, as far as the screens know, it has not happened).
import { useEffect, useMemo, useRef, useState } from "react";
import { boot, type Kind } from "./db";
import { set, FIRST_DAY, TODAY } from "./state";
import { addDays } from "./format";
import { setUi, useUi } from "./desk/ui";
import { FONT } from "./viz/canvas";
import { lit, rgba } from "./viz/light";

const KINDS: { kind: Kind; color: string; label: string }[] = [
  { kind: "bank", color: "#93a0aa", label: "BANKS" },
  { kind: "loan", color: "#e76624", label: "LOANS" },
  { kind: "share", color: "#338ced", label: "SHARES" },
];
const t0 = Date.parse(FIRST_DAY), t1 = Date.parse(TODAY);
const toDay = (t: number) => new Date(Math.min(t1, Math.max(t0, t))).toISOString().slice(0, 10);

type Bins = Map<Kind, Map<number, number>>;

export function Clock({ day }: { day: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(800), [hover, setHover] = useState<number | null>(null);
  const { playing } = useUi(), setPlaying = (on: boolean) => setUi({ playing: on });

  // Weekly counts of filings (counts only, never values).
  const bins = useMemo(() => {
    const b: Bins = new Map();
    for (const [k, w, n] of boot.weeks) (b.get(k) ?? b.set(k, new Map()).get(k)!).set(Date.parse(w), n);
    return b;
  }, []);

  useEffect(() => {
    const el = cv.current!;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = cv.current!, H = 56, dpr = window.devicePixelRatio || 1;
    el.width = Math.round(w * dpr); el.height = H * dpr;
    const g = el.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, H);
    const X = (t: number) => ((t - t0) / (t1 - t0)) * (w - 8) + 1, now = Date.parse(day), mid = 23, reach = 19;
    // The record as a trace: shares swing up, loans swing down, banks beat on the line between them.
    const most = KINDS.map(({ kind }) => Math.max(1, ...(bins.get(kind)?.values() ?? [])));
    g.font = `11px ${FONT}`; g.textBaseline = "top"; g.textAlign = "left";
    const every = Math.ceil(34 / (X(t0 + 365 * 864e5) - X(t0)));   // skip labels when years are narrower than their text
    for (let y = new Date(t0).getUTCFullYear(); y <= new Date(t1).getUTCFullYear(); y++) for (let m = 0; m < 12; m++) {
      const t = Date.UTC(y, m, 1), x = Math.round(X(t)); if (t > t1) break;
      g.fillStyle = t > now ? "#1c2227" : m ? "#39424a" : "#93a0aa"; g.fillRect(x, H - 13, 1, m ? 2 : 5);
      if (!m && y % every === 0) { g.fillStyle = t > now ? "#39424a" : "#93a0aa"; g.fillText(String(y), x + 4, H - 11); }
    }
    g.fillStyle = "#39424a"; for (let x = 0; x < w; x += 4) g.fillRect(x, mid, 1, 1);
    KINDS.forEach(({ kind, color }, i) => bins.get(kind)?.forEach((n, t) => {
      if (t > now) return;
      const x = Math.round(X(t)), len = Math.max(2, Math.sqrt(n / most[i]) * (i ? reach : 7)), near = 0.5 + 0.5 * Math.max(0, 1 - (now - t) / (365 * 864e5)), hot = hover != null && Math.abs(t - hover) < 4 * 864e5;
      if (!i) { g.fillStyle = hot ? "#fff" : rgba(color, 0.9); g.fillRect(x, mid - len / 2, 1, len); return; }
      const way = i === 2 ? -1 : 1, tip = mid + way * (len + 2), fade = g.createLinearGradient(0, mid, 0, tip);
      fade.addColorStop(0, rgba(color, 0.15)); fade.addColorStop(1, rgba(color, hot ? 1 : near));
      g.fillStyle = fade; g.fillRect(x, Math.min(mid + way * 2, tip), 1, len);
      g.fillStyle = hot ? "#fff" : lit(color, 0.35 + 0.4 * near); g.fillRect(x - 0.5, tip - 1, 2, 2);
    }));
    const say = (text: string, x: number, y: number, c: string) => { const tw = g.measureText(text).width, a = x + 7 + tw > w ? x - 7 - tw : x + 7; g.fillStyle = "#000000d9"; g.fillRect(a - 3, y - 1, tw + 6, 13); g.fillStyle = c; g.fillText(text, a, y); };
    if (w - X(now) > 130) { g.fillStyle = "#6f7c87"; g.fillText("Not yet public", X(now) + 10, 4); }
    // The needle.
    const p = Math.round(X(now)); g.fillStyle = "#fff"; g.fillRect(p, 0, 1, H - 9); g.beginPath(); g.moveTo(p + 0.5, mid - 5); g.lineTo(p + 5.5, mid); g.lineTo(p + 0.5, mid + 5); g.lineTo(p - 4.5, mid); g.closePath(); g.fillStyle = "#000"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1; g.stroke();
    if (hover != null) {
      const x = Math.round(X(hover)), at = (k: Kind) => { let sum = 0; bins.get(k)?.forEach((n, t) => { if (t <= now && Math.abs(t - hover) < 4 * 864e5) sum += n; }); return sum; };
      g.fillStyle = "#ffffff66"; g.fillRect(x, 0, 1, H - 13);
      say(`${toDay(hover)}${hover > now ? "  not yet public" : `  ${at("share")} shares  ${at("loan")} loans  ${at("bank")} banks`}`, x, 1, "#d5dce1");
    }
  }, [w, bins, day, hover]);

  // Play: one week per frame tick, stopping at today.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const next = addDays(day, 7);
      if (next >= TODAY) { set({ day: TODAY }); setPlaying(false); } else set({ day: next });
    }, 120);
    return () => clearInterval(id);
  }, [playing, day]);

  const drag = (e: React.PointerEvent) => {
    const el = cv.current!, r = el.getBoundingClientRect();
    const at = (x: number) => toDay(t0 + ((x - r.left - 1) / (r.width - 8)) * (t1 - t0));
    set({ day: at(e.clientX) });
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => set({ day: at(m.clientX) });
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  return (
    <div className="clock">
      <div className="day" aria-live="polite">{day}<small>{day > boot.newest ? `newest filing ${boot.newest}` : "as known that day"}</small></div>
      <div className="btns">
        <button title="Back one month ( [ )" onClick={() => set({ day: toDay(Date.parse(addDays(day, -30))) })}>‹</button>
        <button title={playing ? "Pause (P)" : "Play forward (P)"} onClick={() => setPlaying(!playing)}><svg width="9" height="10" aria-hidden="true"><path fill="currentColor" d={playing ? "M0 0h3v10H0zM6 0h3v10H6z" : "M0 0l9 5-9 5z"} /></svg></button>
        <button title="Forward one month ( ] )" onClick={() => set({ day: toDay(Date.parse(addDays(day, 30))) })}>›</button>
      </div>
      <canvas ref={cv} onPointerDown={drag} onMouseMove={(e) => { const r = cv.current!.getBoundingClientRect(); setHover(t0 + Math.max(0, Math.min(1, (e.clientX - r.left - 1) / (r.width - 8))) * (t1 - t0)); }} onMouseLeave={() => setHover(null)} role="slider" aria-label="Clock" aria-valuetext={day} aria-valuemin={t0} aria-valuemax={t1} aria-valuenow={Date.parse(day)} tabIndex={-1} />
      <div className="ck" title="Each stroke is one week: the longer it is, the more figures became public (square-root scale, each kind on its own)">{[KINDS[2], KINDS[0], KINDS[1]].map((k) => <span key={k.kind}><i style={{ background: k.color }} />{k.label}</span>)}</div>
    </div>
  );
}

export function stepClock(day: string, days: number): string {
  return toDay(Date.parse(addDays(day, days)));
}
