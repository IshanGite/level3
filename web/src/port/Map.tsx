// The book as a map: area is money, colour is risk. A holding that brings more than its share of the risk glows ember,
// one that brings less is blue. What a proposed trade would sell is cut away.
import { field, lit, plate, rgba } from "../viz/light";
import { useMemo, useRef, useState } from "react";
import { clip, FONT, INK, swing, useBox, useDraw } from "../viz/canvas";

export type Tile = { id: number; label: string; name: string; group: string; size: number; heat: number; short: boolean; cut: number; lines: string[] };
type Rect = { x: number; y: number; w: number; h: number };

/** Squarified treemap: rows are filled while that keeps the tiles closer to square. Sizes must come largest first. */
export function squarify<T extends { size: number }>(items: T[], box: Rect): (T & Rect)[] {
  const out: (T & Rect)[] = [], sum = items.reduce((a, x) => a + x.size, 0);
  let { x, y, w, h } = box, left = sum, i = 0;
  while (i < items.length && w > 0 && h > 0 && left > 0) {
    const side = Math.min(w, h), scale = (w * h) / left;
    let row = 0, worst = Infinity, j = i;
    for (; j < items.length; j++) {
      const s = row + items[j].size, thick = (s * scale) / side, a = (items[i].size * scale) / thick, b = (items[j].size * scale) / thick, now = Math.max(a / thick, thick / b);
      if (now > worst) break;
      worst = now; row = s;
    }
    const thick = (row * scale) / side;
    let at = 0;
    for (; i < j; i++) {
      const len = (items[i].size * scale) / thick;
      out.push(w >= h ? { ...items[i], x, y: y + at, w: thick, h: len } : { ...items[i], x: x + at, y, w: len, h: thick });
      at += len;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    left -= row;
  }
  return out;
}

export function BookMap({ tiles, onPick, label }: { tiles: Tile[]; onPick: (id: number) => void; label: string }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const { groups, cells } = useMemo(() => {
    const by = new Map<string, Tile[]>();
    for (const t of tiles) if (t.size > 0) (by.get(t.group) ?? by.set(t.group, []).get(t.group)!).push(t);
    const all = [...by].map(([name, list]) => ({ name, list: list.sort((a, b) => b.size - a.size), size: list.reduce((a, t) => a + t.size, 0) })).sort((a, b) => b.size - a.size);
    const groups = squarify(all, { x: 0, y: 0, w, h: h - 16 });
    return { groups, cells: groups.flatMap((g) => { const head = g.h > 40 && g.w > 50 ? 13 : 0; return squarify(g.list, { x: g.x + 1, y: g.y + 1 + head, w: g.w - 2, h: g.h - 2 - head }); }) };
  }, [tiles, w, h]);
  const over = at && cells.find((c) => at.x >= c.x && at.x < c.x + c.w && at.y >= c.y && at.y < c.y + c.h);
  useDraw(cv, w, h, (g) => {
    for (const c of cells) {
      const [r, gr, b] = swing(-Math.max(-1, Math.min(1, c.heat))), hex = `#${[Math.max(r, 74), Math.max(gr, 84), Math.max(b, 94)].map((v) => Math.min(255, Math.round(v)).toString(16).padStart(2, "0")).join("")}`;
      const iw = Math.max(0.5, c.w - 1), ih = Math.max(0.5, c.h - 1), room = c.cut > 0 && ih * (1 - c.cut) > 16 ? ih * (1 - c.cut) : ih;
      const keep = ih * (1 - c.cut), hot = c === over; field(g, c.x + 2, c.y + 2, iw - 3, keep - 2, hot ? "#fff" : lit(hex, 0.3), rgba(hex, 0.45)); g.strokeStyle = rgba(hex, 0.75); g.lineWidth = 1; g.strokeRect(Math.round(c.x) + 0.5, Math.round(c.y) + 0.5, Math.max(1, Math.round(iw) - 1), Math.max(1, Math.round(ih) - 1));
      if (c.cut > 0) { const y = c.y + ih * (1 - c.cut); g.fillStyle = "#000"; g.fillRect(c.x, y, iw, ih * c.cut); g.strokeStyle = "#fff"; g.lineWidth = 1; g.strokeRect(c.x + 0.5, c.y + 0.5, iw - 1, ih - 1); g.beginPath(); g.moveTo(c.x, y); g.lineTo(c.x + iw, y); g.stroke(); }
      if (c.short) { g.strokeStyle = INK.ink; g.lineWidth = 1; g.setLineDash([3, 3]); g.strokeRect(c.x + 1.5, c.y + 1.5, iw - 3, ih - 3); g.setLineDash([]); }
      if (iw > 26 && room > 14) {
        const big = Math.max(9, Math.min(22, iw / (c.label.length * 0.85), room * 0.4)), two = room > 44 && iw > 46;
        g.font = `600 ${big}px ${FONT}`; g.textAlign = "center"; const lw = Math.min(iw - 4, g.measureText(c.label).width + 10); g.fillStyle = "#000000e0"; g.fillRect(Math.round(c.x + iw / 2 - lw / 2), Math.round(c.y + room / 2 - big * 0.62 - (two ? 6 : 0)), Math.round(lw), Math.round(big * 1.2 + (two ? 16 : 0))); g.fillStyle = "#fff"; g.fillText(clip(g, c.label, iw - 4), c.x + iw / 2, c.y + room / 2 - (two ? 6 : 0));
        if (two) { const s = c.lines[0]; g.font = `11px ${FONT}`; const sw = Math.min(iw - 4, g.measureText(s).width + 8), sy = c.y + room / 2 + big * 0.55 + 3; g.fillStyle = "#000000e0"; g.fillRect(Math.round(c.x + iw / 2 - sw / 2), Math.round(sy - 7), Math.round(sw), 14); g.fillStyle = INK.ink; g.fillText(clip(g, s, iw - 4), c.x + iw / 2, sy); }
      }
    }
    g.font = `11px ${FONT}`; g.textAlign = "left";
    for (const k of groups) { g.strokeStyle = "#000"; g.lineWidth = 2; g.strokeRect(k.x, k.y, k.w, k.h); if (k.h > 40 && k.w > 50) { g.fillStyle = INK.mid; g.fillText(clip(g, k.name.toUpperCase(), k.w - 8), k.x + 4, k.y + 7); } }
    // The key: what the colours mean.
    const y = h - 7; let x = 2;
    const say = (t: string) => { g.fillStyle = INK.mid; g.fillText(t, x, y); x += g.measureText(t).width + 6; };
    say("AREA money  COLOUR less than its share of the risk");
    for (let i = 0; i <= 40; i++) { const [r, gr, b] = swing(1 - i / 20); g.fillStyle = `rgb(${r | 0},${gr | 0},${b | 0})`; g.fillRect(x + i * 2, y - 4, 2, 8); } x += 88;
    say("more"); if (tiles.some((t) => t.short)) say("  DASHED short"); if (tiles.some((t) => t.cut > 0)) say("  CUT AWAY what the trades below sell");
    if (!over || !at) return;
    g.strokeStyle = "#fff"; g.lineWidth = 2; g.strokeRect(over.x, over.y, over.w - 1, over.h - 1);
    const lines = [over.name, ...over.lines]; g.font = `12px ${FONT}`;
    const tw = Math.min(w - 8, Math.max(...lines.map((s) => g.measureText(s).width)) + 16), th = lines.length * 15 + 8, tx = Math.max(4, Math.min(at.x + 14, w - tw - 4)), ty = Math.max(2, Math.min(at.y + 14, h - th - 4));
    plate(g, tx, ty, tw, th);
    lines.forEach((s, i) => { g.fillStyle = i ? INK.ink : INK.hi; g.fillText(clip(g, s, tw - 12), tx + 8, ty + 12 + i * 15); });
  }, [cells, groups, over, at]);
  return (
    <div className="viz pick" ref={box} role="img" aria-label={label} onPointerLeave={() => setAt(null)} onClick={() => over && onPick(over.id)}
      onPointerMove={(e) => { const r = box.current!.getBoundingClientRect(); setAt({ x: e.clientX - r.left, y: e.clientY - r.top }); }}><canvas ref={cv} /></div>
  );
}
