// How amounts are drawn here: never as blocks. A length is a run of fine ticks that brighten towards a lit head, an area is
// a veil of hairlines under its edge, a count is that many points. All of it sits on whole pixels, so nothing blurs.
type G = CanvasRenderingContext2D;
export const rgba = (hex: string, a: number) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
/** A colour part of the way to white, for the head of a line. */
export const lit = (hex: string, t = 0.55) => `#${[1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(v + (255 - v) * t).toString(16).padStart(2, "0"); }).join("")}`;
const MOVE = 3, LEVELS = 5;

/** A horizontal length from x0 to x1, centred on y. The head is at x1. */
export function beam(g: G, x0: number, x1: number, y: number, h: number, color: string, head = true) {
  const a = Math.round(Math.min(x0, x1)), b = Math.round(Math.max(x0, x1)), way = x1 >= x0 ? 1 : -1, len = b - a, top = Math.round(y - h / 2);
  for (let k = 0; k < LEVELS; k++) {                             // ticks in a few brightnesses, one fill each
    g.fillStyle = rgba(color, 0.2 + (0.75 * k) / (LEVELS - 1));
    g.beginPath();
    for (let d = 2; d < len; d += MOVE) if (Math.min(LEVELS - 1, Math.floor((1 - d / Math.max(1, len)) * LEVELS)) === k) g.rect(way > 0 ? b - d - 1 : a + d, top, 1, h);
    g.fill();
  }
  if (!head || (len < 1 && x0 !== x1)) return;
  g.fillStyle = lit(color); g.fillRect(way > 0 ? b - 1 : a - 1, top - 1, 2, h + 2);
}

/** A vertical length from the floor y0 up to y1. */
export function column(g: G, x: number, w: number, y0: number, y1: number, color: string, head = true) {
  const n = Math.round(Math.abs(y0 - y1)), way = y1 <= y0 ? -1 : 1, left = Math.round(x), wide = Math.max(1, Math.round(w)), end = Math.round(y1);
  for (let k = 0; k < LEVELS; k++) {
    g.fillStyle = rgba(color, 0.16 + (0.7 * k) / (LEVELS - 1));
    g.beginPath();
    for (let d = 2; d < n; d += MOVE) if (Math.min(LEVELS - 1, Math.floor((1 - d / Math.max(1, n)) * LEVELS)) === k) g.rect(left, end - way * d, wide, 1);
    g.fill();
  }
  if (head && n > 0) { g.fillStyle = lit(color); g.fillRect(left, end, wide, 1); }
}

/** Hairlines hanging from an edge to a floor, brightest at the edge. `shape` is the closed area. */
export function veil(g: G, shape: Path2D, x0: number, x1: number, top: number, floor: number, color: string, strength = 0.5) {
  g.save(); g.clip(shape);
  const fade = g.createLinearGradient(0, top, 0, floor);
  fade.addColorStop(0, rgba(color, strength)); fade.addColorStop(1, rgba(color, strength * 0.12));
  g.fillStyle = fade; g.beginPath();
  for (let x = Math.ceil(x0 / MOVE) * MOVE; x < x1; x += MOVE) g.rect(x, Math.min(top, floor), 1, Math.abs(floor - top));
  g.fill(); g.restore();
}

/** A length out from a circle: short arcs, one behind another. Angles in radians. */
export function ray(g: G, cx: number, cy: number, r0: number, r1: number, a0: number, a1: number, color: string, head = true) {
  const n = r1 - r0;
  g.lineWidth = 1;
  for (let k = 0; k < LEVELS; k++) {
    g.strokeStyle = rgba(color, 0.22 + (0.68 * k) / (LEVELS - 1));
    g.beginPath();
    for (let d = MOVE; d < n; d += MOVE) if (Math.min(LEVELS - 1, Math.floor((1 - d / Math.max(1, n)) * LEVELS)) === k) { const r = r1 - d; g.moveTo(cx + r * Math.cos(a0), cy + r * Math.sin(a0)); g.arc(cx, cy, r, a0, a1); }
    g.stroke();
  }
  if (head && n > 0.5) { g.strokeStyle = lit(color); g.lineWidth = 1.8; g.beginPath(); g.arc(cx, cy, r1, a0, a1); g.stroke(); }
}

/** A count as grains on a fixed lattice, piled from the floor up: taller piles hold more of them. */
export function grains(g: G, x: number, w: number, y0: number, y1: number, color: string, alpha = 1) {
  const n = Math.round((y0 - y1) / 4), cols = Math.max(1, Math.floor((w + 1) / 4)), left = Math.round(x + (w - cols * 4 + 2) / 2);
  for (let k = 0; k < LEVELS; k++) {
    g.fillStyle = rgba(color, alpha * (0.3 + (0.6 * k) / (LEVELS - 1))); g.beginPath();
    for (let i = 0; i < n - 1; i++) if (Math.min(LEVELS - 1, Math.floor((i / Math.max(1, n)) * LEVELS)) === k) for (let c = 0; c < cols; c++) g.rect(left + c * 4, Math.round(y0) - 3 - i * 4, 2, 2);
    g.fill();
  }
  if (n < 1) return;
  g.fillStyle = rgba(lit(color), alpha); for (let c = 0; c < cols; c++) g.fillRect(left + c * 4, Math.round(y0) - 3 - (n - 1) * 4, 2, 2);
}

/** One thing on a chart: a bright core inside a fine ring, so size reads while neighbours stay visible through it. */
export function orb(g: G, x: number, y: number, r: number, color: string, alpha = 1) {
  if (r > 2.6) {
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = rgba(color, 0.12 * alpha); g.fill(); g.strokeStyle = rgba(color, 0.85 * alpha); g.lineWidth = 1; g.stroke();
    if (r > 7) { g.beginPath(); g.arc(x, y, r * 0.62, 0, 7); g.strokeStyle = rgba(color, 0.35 * alpha); g.stroke(); }
  }
  g.beginPath(); g.arc(x, y, Math.max(1, Math.min(2.2, r * 0.42)), 0, 7); g.fillStyle = rgba(r > 2.6 ? lit(color) : color, alpha); g.fill();
}

/** Small crosses where the scale lines would meet, in place of a full grid. */
export function lattice(g: G, xs: number[], ys: number[], color = "#2c353c") {
  g.fillStyle = color; g.beginPath();
  for (const x of xs) for (const y of ys) { const a = Math.round(x), b = Math.round(y); g.rect(a - 2, b, 5, 1); g.rect(a, b - 2, 1, 5); }
  g.fill();
}

/** Corner brackets round a box. */
export function brackets(g: G, x: number, y: number, w: number, h: number, arm = 6, color = "#fff") {
  g.strokeStyle = color; g.lineWidth = 1; g.beginPath();
  for (const [a, b, i, j] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) { const X = Math.round(a) + 0.5 * i, Y = Math.round(b) + 0.5 * j; g.moveTo(X + arm * i, Y); g.lineTo(X, Y); g.lineTo(X, Y + arm * j); }
  g.stroke();
}

/** The box behind a reading: black, hairline, two corners cut. */
export function plate(g: G, x0: number, y0: number, w0: number, h0: number, color = "#8b98a2") {
  const x = Math.round(x0) + 0.5, y = Math.round(y0) + 0.5, w = Math.round(w0) - 1, h = Math.round(h0) - 1, c = 7;
  g.beginPath(); g.moveTo(x + c, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h - c); g.lineTo(x + w - c, y + h); g.lineTo(x, y + h); g.lineTo(x, y + c); g.closePath();
  g.fillStyle = "#000000f2"; g.fill(); g.strokeStyle = color; g.lineWidth = 1; g.stroke();
}

/** A field of grains inside a box, brightest at its top edge. */
export function field(g: G, x: number, y: number, w: number, h: number, from: string, to: string, gap = 4) {
  const fade = g.createLinearGradient(0, y, 0, y + h); fade.addColorStop(0, from); fade.addColorStop(1, to);
  g.fillStyle = fade; g.beginPath();
  for (let b = Math.ceil(y / gap) * gap; b < y + h - 1; b += gap) for (let a = Math.ceil(x / gap) * gap; a < x + w - 1; a += gap) g.rect(a, b, 2, 2);
  g.fill();
}
