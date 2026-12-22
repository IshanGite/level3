// The one clock. Above the track: how many figures became public each week, drawn only up to
// the clock (the future is blank because, as far as the screens know, it has not happened).
import { useEffect, useMemo, useRef, useState } from "react";
import { boot, type Kind } from "./db";
import { set, FIRST_DAY, TODAY } from "./state";
import { addDays } from "./format";

const KINDS: { kind: Kind; color: string; label: string }[] = [
  { kind: "bank", color: "#5d6b77", label: "BANKS" },
  { kind: "loan", color: "#d65f1f", label: "LOANS" },
  { kind: "share", color: "#2784c4", label: "SHARES" },
];
const t0 = Date.parse(FIRST_DAY), t1 = Date.parse(TODAY);
const toDay = (t: number) => new Date(Math.min(t1, Math.max(t0, t))).toISOString().slice(0, 10);

type Bins = Map<Kind, Map<number, number>>;

export function Clock({ day }: { day: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(800);
  const [playing, setPlaying] = useState(false);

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
    const el = cv.current!, H = 40, dpr = window.devicePixelRatio || 1;
    el.width = w * dpr; el.height = H * dpr;
    const g = el.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, H);
    const X = (t: number) => ((t - t0) / (t1 - t0)) * w;
    const now = Date.parse(day);
    // Year ticks.
    g.font = "10px ui-monospace, Menlo, monospace"; g.textBaseline = "top";
    const every = Math.ceil(34 / (X(t0 + 365 * 864e5) - X(t0)));   // skip labels when years are narrower than their text
    for (let y = new Date(t0).getUTCFullYear(); y <= new Date(t1).getUTCFullYear(); y++) {
      const x = X(Date.UTC(y, 0, 1));
      g.fillStyle = "#1c2227"; g.fillRect(x, 0, 1, H - 12);
      if (y % every === 0) { g.fillStyle = "#6f7c87"; g.fillText(String(y), x + 3, H - 11); }
    }
    // Stacked weekly bars, past only.
    let max = 1;
    const weeks = new Map<number, number[]>();
    KINDS.forEach(({ kind }, i) => bins.get(kind)?.forEach((n, t) => {
      const a = weeks.get(t) ?? [0, 0, 0]; a[i] = n; weeks.set(t, a);
    }));
    weeks.forEach((a) => (max = Math.max(max, a[0] + a[1] + a[2])));
    const bw = Math.max(1, X(t0 + 7 * 864e5) - X(t0) - 1);
    const top = 2, hh = H - 16;
    weeks.forEach((a, t) => {
      if (t > now) return;
      let y = top + hh;
      a.forEach((n, i) => {
        if (!n) return;
        const h = Math.max(1, Math.sqrt(n / max) * hh);
        g.fillStyle = KINDS[i].color; g.fillRect(X(t), y - h, bw, h); y -= h;
      });
    });
    // The future, shaded.
    g.fillStyle = "#000000c0"; g.fillRect(X(now), 0, w - X(now), H - 12);
    g.fillStyle = "#6f7c87";
    g.font = "10px ui-monospace, Menlo, monospace";
    if (w - X(now) > 130) g.fillText("NOT YET PUBLIC", X(now) + 8, 4);
    // The clock.
    g.fillStyle = "#ffffff"; g.fillRect(X(now) - 1, 0, 2, H - 12);
    g.beginPath(); g.moveTo(X(now) - 5, 0); g.lineTo(X(now) + 5, 0); g.lineTo(X(now), 6); g.fill();
  }, [w, bins, day]);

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
    const at = (x: number) => toDay(t0 + ((x - r.left) / r.width) * (t1 - t0));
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
        <button title={playing ? "Pause" : "Play forward"} onClick={() => setPlaying((p) => !p)}>{playing ? "❚❚" : "▶"}</button>
        <button title="Forward one month ( ] )" onClick={() => set({ day: toDay(Date.parse(addDays(day, 30))) })}>›</button>
      </div>
      <canvas ref={cv} onPointerDown={drag} role="slider" aria-label="Clock" aria-valuetext={day} aria-valuemin={t0} aria-valuemax={t1} aria-valuenow={Date.parse(day)} tabIndex={-1} />
      <div className="ck" title="Bar height: figures made public that week, square-root scale">{KINDS.map((k) => <span key={k.kind}><i style={{ background: k.color }} />{k.label}</span>)}</div>
    </div>
  );
}

export function stepClock(day: string, days: number): string {
  return toDay(Date.parse(addDays(day, days)));
}
