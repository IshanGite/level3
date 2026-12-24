// The workspace. Panels are drawn from a flat list of boxes, so a panel that moves is never rebuilt.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dropAt, find, rects, type Box, type Drop, type Gutter } from "./layout";
import { get, move, panels, resize, toggleFull, useAppState } from "../state";
import { PanelView } from "./Panel";

const PHONE = "(max-width: 860px)";
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Workspace() {
  const s = useAppState(), box = useRef<HTMLDivElement>(null), [{ w, h }, setSize] = useState({ w: 0, h: 0 }), [phone, setPhone] = useState(() => matchMedia(PHONE).matches);
  const [drop, setDrop] = useState<Drop | null>(null), [held, setHeld] = useState(""), sizing = useRef(false), was = useRef<{ size: string; boxes: Map<string, Box> }>({ size: "", boxes: new Map() });
  useLayoutEffect(() => {
    const el = box.current!, read = () => setSize({ w: el.clientWidth, h: el.clientHeight }), ro = new ResizeObserver(read), mq = matchMedia(PHONE), flip = () => setPhone(mq.matches);
    read(); ro.observe(el); mq.addEventListener("change", flip);
    return () => { ro.disconnect(); mq.removeEventListener("change", flip); };
  }, []);
  const { boxes, gutters } = useMemo(() => rects(s.layout, w, h), [s.layout, w, h]);
  const all = panels(s.layout), byId = [...all].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));   // a fixed order, so React never moves an element

  // A panel that changed place slides there; a new one fades in. Not while a line is dragged or the window resized.
  useLayoutEffect(() => {
    const before = was.current, size = `${w} ${h} ${phone}`, quiet = before.size !== size || sizing.current || !!s.full || phone || still();
    was.current = { size, boxes };
    if (quiet) return;
    for (const [id, b] of boxes) {
      const a = before.boxes.get(id), el = box.current!.querySelector<HTMLElement>(`[data-panel="${id}"]`);
      if (!el) continue;
      const how = { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" };
      if (!a) el.animate([{ opacity: 0 }, { opacity: 1 }], how);
      else if (a.x !== b.x || a.y !== b.y) el.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px)` }, { transform: "none" }], how);
    }
  }, [boxes, w, h, phone, s.full]);

  const size = (g: Gutter) => (e: React.PointerEvent) => {
    const el = e.currentTarget as HTMLElement, r = box.current!.getBoundingClientRect();
    e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add("drag"); sizing.current = true;
    const to = (m: PointerEvent) => resize(g.path, ((g.dir === "row" ? m.clientX - r.left : m.clientY - r.top) - g.from) / g.span);
    const up = () => { el.classList.remove("drag"); sizing.current = false; el.removeEventListener("pointermove", to); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
    el.addEventListener("pointermove", to); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  const nudge = (g: Gutter) => (e: React.KeyboardEvent) => {
    const d = g.dir === "row" ? { ArrowLeft: -1, ArrowRight: 1 }[e.key] : { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (d && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); resize(g.path, ((g.dir === "row" ? g.x : g.y) - g.from) / g.span + d * 0.02); }
  };

  // Pick a panel up by its title bar.
  const lift = useCallback((id: string, e: React.PointerEvent) => {
    if (e.button || matchMedia(PHONE).matches || get().full || panels(get().layout).length < 2) return;
    const r = box.current!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    let to: Drop | null = null, on = false;
    const end = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", end); window.removeEventListener("keydown", esc, true); setDrop(null); setHeld(""); };
    const mv = (m: PointerEvent) => {
      if (!on && Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return;
      if (!on) { on = true; setHeld(id); getSelection()?.removeAllRanges(); }
      to = dropAt(get().layout, id, r.width, r.height, m.clientX - r.left, m.clientY - r.top); setDrop(to);
    };
    const up = () => { end(); if (on && to) move(id, to); };
    const esc = (k: KeyboardEvent) => { if (k.key === "Escape" && on) { k.preventDefault(); k.stopPropagation(); end(); } };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", end); window.addEventListener("keydown", esc, true);
  }, []);
  useEffect(() => { document.body.classList.toggle("holding", !!held); return () => document.body.classList.remove("holding"); }, [held]);

  const full = !phone && s.full, link = find(s.layout, s.focus)?.link;
  return (
    <div className="work" ref={box}>
      {(phone || w > 0) && (phone ? all : byId).map((p) => {
        const b = full === p.id ? { x: 0, y: 0, w, h } : boxes.get(p.id)!;
        return <PanelView key={p.id} panel={p} day={s.day} focused={p.id === s.focus} near={!!link && p.link === link} full={full === p.id} only={all.length < 2} held={held === p.id} lift={lift} grow={toggleFull}
          style={phone ? undefined : { left: b.x, top: b.y, width: b.w, height: b.h, visibility: full && full !== p.id ? "hidden" : undefined }} />;
      })}
      {!phone && !full && gutters.map((g) => <div key={g.path} className={`gutter ${g.dir}`} role="separator" tabIndex={0} aria-label="Resize panels" aria-orientation={g.dir === "row" ? "vertical" : "horizontal"}
        aria-valuenow={Math.round((((g.dir === "row" ? g.x : g.y) - g.from) / g.span) * 100)} style={{ left: g.x, top: g.y, width: g.w, height: g.h }} onPointerDown={size(g)} onKeyDown={nudge(g)} />)}
      {drop && <div className="landing" style={{ left: drop.box.x, top: drop.box.y, width: drop.box.w, height: drop.box.h }}><span>{drop.side === "swap" ? "Trade places" : drop.at ? `Put ${{ left: "left", right: "right", top: "above", bottom: "below" }[drop.side]}` : `Along the ${drop.side} edge`}</span></div>}
    </div>
  );
}
