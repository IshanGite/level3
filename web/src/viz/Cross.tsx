// CROSS: every lender against every other lender on the loans they share. Then the harder question:
// if one of them is right, what do the others lose?
import { beam, brackets, plate } from "./light";
import { useEffect, useMemo, useRef, useState } from "react";
import { took, useScreen } from "../state";
import type { Open } from "../screens/Screens";
import { count, money, price, str } from "../format";
import { clip, FONT, INK, useBox, useDraw } from "./canvas";
import { Cell } from "./Book";
import { Note } from "../Note";

type Mark = { asset: string; name: string; v: number; face: number };
type Lender = { id: string; name: string; marks: Map<string, Mark>; tilt: number };
const mix = (t: number) => {                  // blue: row lender values higher; ember: lower; grey: agree
  const g = [38, 42, 46], p = t > 0 ? [92, 182, 240] : [240, 120, 50], k = Math.min(1, Math.abs(t)) ** 0.6;
  return `rgb(${g.map((c, i) => Math.round(c + (p[i] - c) * k)).join()})`;
};
const signed = (v: number, d = 2) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}`;

export function CrossScreen({ day, open, setMeta }: { day: string; open: Open; setMeta: (m: string) => void }) {
  const res = useScreen("cross", ["loan"], { day });
  const [box, { w, h }] = useBox<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const [right, setRight] = useState<string | null>(null);                 // the lender assumed right; null = the lowest value on each loan
  const [pair, setPair] = useState<[string, string] | null>(null);

  const { lenders, cells, low } = useMemo(() => {
    const m = new Map<string, Lender>(), low = new Map<string, number>();
    for (const r of res?.frame?.rows() ?? []) {
      const id = str(r.holder), a = str(r.asset), v = Number(r.value);
      let l = m.get(id);
      if (!l) m.set(id, (l = { id, name: str(r.holder_name), marks: new Map(), tilt: 0 }));
      l.marks.set(a, { asset: a, name: str(r.asset_name), v, face: Number(r.weight) });
      low.set(a, Math.min(low.get(a) ?? Infinity, v));
    }
    const all = [...m.values()], cells = new Map<string, { n: number; d: number }>();
    for (const a of all) {
      let sum = 0, n = 0;
      for (const b of all) {
        if (a === b) continue;
        let k = 0, d = 0;
        for (const [asset, x] of a.marks) { const y = b.marks.get(asset); if (y) { k++; d += x.v - y.v; } }
        if (k) { cells.set(`${a.id}|${b.id}`, { n: k, d: d / k }); sum += d; n += k; }
      }
      a.tilt = n ? sum / n : 0;
    }
    return { lenders: all.sort((a, b) => b.tilt - a.tilt || a.name.localeCompare(b.name)), cells, low };
  }, [res]);

  const hit = useMemo(() => {
    const src = lenders.find((l) => l.id === right);
    const out = lenders.filter((l) => l !== src).map((l) => {
      let d = 0, n = 0;
      for (const [a, x] of l.marks) { const v = src ? src.marks.get(a)?.v : low.get(a); if (v != null) { d += ((v - x.v) / 100) * x.face; n++; } }
      return { l, d, n };
    }).filter((x) => x.n).sort((a, b) => a.d - b.d);
    return { src, out, total: out.reduce((a, x) => a + x.d, 0) };
  }, [lenders, low, right]);
  const loans = low.size;
  useEffect(() => setMeta(res?.frame ? `${lenders.length} lenders · ${loans} shared loans · ${took(res.ms)}` : ""), [res, lenders, loans, setMeta]);

  const n = lenders.length, NAME = 112, TOP = 8, SIDE = Math.max(190, Math.min(330, w * 0.4));
  const c = Math.max(4, Math.min((h - TOP - 8) / Math.max(1, n), 22)), cw = Math.max(4, Math.min((w - SIDE - NAME - 16) / Math.max(1, n), c * 2.6, 26)), gx = NAME, end = NAME + cw * n;
  const col = mouse ? Math.floor((mouse.x - gx) / cw) : -1, row = mouse ? Math.floor((mouse.y - TOP) / c) : -1;
  const over = row >= 0 && row < n && mouse!.x < end ? { row, col: col >= 0 && col < n ? col : -1 } : null;
  const sx = end + 16, sw = w - sx - 8, rowH = Math.max(13, Math.min(17, (h - 50) / Math.max(1, hit.out.length)));

  useDraw(cv, w, h, (g) => {
    g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
    if (!n) return;
    const fs = 11, step = Math.ceil(12.5 / c), near = over?.row ?? lenders.findIndex((l) => l.id === right);   // names keep a readable size: when rows are thinner than text, every few are named, and always the one under the mouse
    const most = Math.max(...[...cells.values()].map((x) => x.n));
    lenders.forEach((a, i) => {
      const y = TOP + i * c, hot = a.id === right || over?.row === i;
      if (near >= 0 && i !== near && Math.abs(i - near) * c < 12.5) return; if (i !== near && i % step) return;
      g.font = `${fs}px ${FONT}`; g.textAlign = "right"; g.fillStyle = a.id === right ? "#8acbf1" : hot ? INK.hi : INK.mid;
      g.fillText(clip(g, a.name, NAME - 14), NAME - 9, y + c / 2 + 0.5);
    });
    lenders.forEach((a, i) => {
      const y = TOP + i * c;
      lenders.forEach((b, j) => {
        const x = gx + j * cw;
        if (i === j) { g.fillStyle = INK.axis; g.fillRect(x + cw / 2 - 0.5, y + c / 2 - 0.5, 1, 1); return; }
        const e = cells.get(`${a.id}|${b.id}`);
        if (!e) return;
        const s = Math.max(3, (Math.min(c, cw) + 1) * Math.sqrt(0.18 + 0.82 * Math.min(1, e.n / (most * 0.5))));   // bigger diamond: more loans in common
        const k = mix(e.d / 2.5), cx = x + cw / 2, cy = y + c / 2, r = s / 2; g.strokeStyle = k; g.lineWidth = 1; g.beginPath(); g.moveTo(cx, cy - r); g.lineTo(cx + r, cy); g.lineTo(cx, cy + r); g.lineTo(cx - r, cy); g.closePath(); g.stroke(); if (r > 2) { g.fillStyle = k; g.beginPath(); g.moveTo(cx, cy - r * 0.55); g.lineTo(cx + r * 0.55, cy); g.lineTo(cx, cy + r * 0.55); g.lineTo(cx - r * 0.55, cy); g.fill(); }
      });
    });
    if (over) {
      brackets(g, gx, TOP + over.row * c - 1, cw * n, c + 1, 4, "#fff");
      if (over.col >= 0) brackets(g, gx + over.col * cw, TOP - 1, cw, c * n + 1, 4, "#fff");
    }
    if (sw < 90) return;
    // The bill.
    const wide = Math.max(1, ...hit.out.map((x) => Math.abs(x.d)));
    g.textAlign = "left"; g.fillStyle = INK.mid; g.font = `11px ${FONT}`;
    g.fillText(clip(g, hit.src ? `IF ${hit.src.name.toUpperCase()} IS RIGHT` : "IF THE LOWEST VALUE IS RIGHT", sw), sx, 14);
    g.fillStyle = INK.hi; g.font = `600 19px ${FONT}`; g.fillText(`${hit.total < 0 ? "−" : "+"}${money(Math.abs(hit.total))}`, sx, 32);
    g.fillStyle = INK.low; g.font = `11px ${FONT}`; g.textAlign = "right"; g.fillText("across the others", sx + sw, 33);
    hit.out.forEach((x, i) => {
      const y = 46 + i * rowH; if (y > h - rowH) return;
      const nw = Math.min(96, sw * 0.42), bw = sw - nw - 58;
      g.font = `11px ${FONT}`; g.textAlign = "left"; g.fillStyle = INK.mid; g.fillText(clip(g, x.l.name, nw - 6), sx, y + rowH / 2);
      beam(g, sx + nw, sx + nw + Math.max(2, (Math.abs(x.d) / wide) * bw), y + rowH / 2, Math.max(3, Math.min(7, rowH - 6)), x.d < 0 ? "#e76624" : "#338ced");
      g.fillStyle = INK.ink; g.textAlign = "right"; g.fillText(`${x.d < 0 ? "−" : "+"}${money(Math.abs(x.d)).replace("$", "")}`, sx + sw, y + rowH / 2);
    });
    if (over && over.col >= 0 && over.col !== over.row) {
      const a = lenders[over.row], b = lenders[over.col], e = cells.get(`${a.id}|${b.id}`);
      const s = [`${a.name} vs ${b.name}`, e ? `${signed(e.d)} points on ${e.n} shared loan${e.n > 1 ? "s" : ""}` : "no loans in common"];
      g.font = `11px ${FONT}`; const tw = Math.max(...s.map((t) => g.measureText(t).width)) + 16;
      const tx = Math.min(mouse!.x + 14, w - tw - 4), ty = Math.min(mouse!.y + 14, h - 40);
      plate(g, tx, ty, tw, 34);
      g.textAlign = "left"; g.fillStyle = INK.hi; g.fillText(s[0], tx + 8, ty + 11); g.fillStyle = INK.mid; g.fillText(s[1], tx + 8, ty + 24);
    }
  }, [lenders, cells, hit, over?.row, over?.col, mouse?.x, mouse?.y, right]);

  const click = () => {
    if (!over) return;
    if (over.col < 0) { const id = lenders[over.row].id; setRight(id === right ? null : id); setPair(null); }
    else if (cells.has(`${lenders[over.row].id}|${lenders[over.col].id}`)) setPair([lenders[over.row].id, lenders[over.col].id]);
  };
  const A = lenders.find((l) => l.id === pair?.[0]), Bn = lenders.find((l) => l.id === pair?.[1]);
  const shared = A && Bn ? [...A.marks.values()].filter((m) => Bn.marks.has(m.asset)).map((m) => ({ m, b: Bn.marks.get(m.asset)!.v })).sort((x, y) => Math.abs(y.m.v - y.b) - Math.abs(x.m.v - x.b)) : [];
  if (res?.error) return <div className="empty"><b>Query failed.</b><br />{res.error}</div>;
  if (res?.frame && !n) return <div className="empty">No loan had two lenders reporting by this date.</div>;
  return (
    <>
      <Note><b>Which lenders put a higher value on the very same loans.</b> Blue: the row's lender values the loans they share higher than the column's; orange, lower. A bigger diamond means more loans in common. Click a lender to assume it is right and see what the others would lose. Lenders can hold different slices of one loan, so a gap is a question to ask, not a forecast.</Note>
      <div className="tele">
        <Cell big k="Lenders" v={count(n)} note={`${count(loans)} loans in common`} />
        <Cell k="Highest marker" v={n ? signed(lenders[0].tilt) : "–"} note={lenders[0]?.name} /><Cell k="Lowest marker" v={n ? signed(lenders[n - 1].tilt) : "–"} note={lenders[n - 1]?.name} />
        <div className="key"><span>row lower</span><em style={{ background: `linear-gradient(90deg, ${[-1, -0.5, -0.15, 0, 0.15, 0.5, 1].map(mix).join()})` }} /><span>row higher</span></div>
      </div>
      <div className="viz pick" ref={box} role="img" aria-label="Lender by lender differences"
        onMouseMove={(e) => { const r = box.current!.getBoundingClientRect(); setMouse({ x: e.clientX - r.left, y: e.clientY - r.top }); }} onMouseLeave={() => setMouse(null)} onClick={click}>
        <canvas ref={cv} />
        {!res && <div className="empty">Reading filings…</div>}
      </div>
      {A && Bn && (
        <div className="lvl">
          <header><b>{A.name}</b> against <b>{Bn.name}</b> · {shared.length} shared<button onClick={() => setPair(null)} aria-label="Close">✕</button></header>
          {shared.map(({ m, b }) => <button key={m.asset} onClick={() => open(`BOOK ${m.asset}`)}><span>{m.name}</span><span /><span>{price(m.v)}</span><span>{price(b)}</span><span>{signed(m.v - b)}</span></button>)}
        </div>
      )}
    </>
  );
}
