// The geometry behind a 3D surface: a camera that always fits the panel, and finding the point under the mouse.
// World space: x runs along the columns, y up, z along the rows, away from the reader when yaw is 0.
export type Eye = { yaw: number; pitch: number; zoom: number };
export type Shape = { ax: number; ay: number; az: number };       // half width, full height, half depth
export type Pad = { l: number; r: number; t: number; b: number };
export const HOME: Eye = { yaw: -0.46, pitch: 0.46, zoom: 1 };
const LENS = 2.4, RISE = 0.36;                                    // how long the lens is, and the height it looks at
/** How far back the camera sits: far enough that turning a wide block never brings a corner past the lens. */
export const back = (s: Shape) => 2 + 1.75 * Math.hypot(s.ax, s.az);

/** The wider the panel, the wider the block of data. */
export const shapeOf = (w: number, h: number): Shape => ({ ax: Math.max(1, Math.min(3.4, (w / Math.max(1, h)) * 1.15)), ay: 0.95, az: 1 });

function raw(e: Eye, far: number, x: number, y: number, z: number): [number, number, number] {
  const c = Math.cos(e.yaw), s = Math.sin(e.yaw), u = c * x + s * z, d = -s * x + c * z, p = Math.cos(e.pitch), q = Math.sin(e.pitch), v = y - RISE;
  return [u * LENS, (p * v + q * d) * LENS, far + p * d - q * v];
}
/** The matrix that puts the whole block inside the panel, column by column, ready for the graphics chip. */
export function camera(e: Eye, s: Shape, w: number, h: number, pad: Pad): Float32Array {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  const dist = back(s);
  for (let i = 0; i < 8; i++) {
    const [x, y, d] = raw(e, dist, i & 1 ? s.ax : -s.ax, i & 2 ? s.ay : 0, i & 4 ? s.az : -s.az), a = x / d, b = y / d;
    x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
  }
  // Pixels per unit, the same both ways, so nothing is stretched; then centred in what the labels leave free.
  const k = Math.min((w - pad.l - pad.r) / (x1 - x0), (h - pad.t - pad.b) / (y1 - y0)) * e.zoom;
  const cx = (pad.l + w - pad.r) / 2, cy = (pad.t + h - pad.b) / 2;
  const sx = (2 * k) / w, sy = (2 * k) / h, ox = (2 * cx) / w - 1 - (sx * (x0 + x1)) / 2, oy = 1 - (2 * cy) / h - (sy * (y0 + y1)) / 2;
  const c = Math.cos(e.yaw), n = Math.sin(e.yaw), p = Math.cos(e.pitch), q = Math.sin(e.pitch), up = RISE, near = 1, far = dist * 2;
  const X = [c * LENS, 0, n * LENS, 0], Y = [-n * q * LENS, p * LENS, c * q * LENS, -p * up * LENS], D = [-n * p, -q, c * p, dist + q * up];
  const A = (far + near) / (far - near), B = (-2 * far * near) / (far - near), out = new Float32Array(16);
  for (let i = 0; i < 4; i++) { out[i * 4] = sx * X[i] + ox * D[i]; out[i * 4 + 1] = sy * Y[i] + oy * D[i]; out[i * 4 + 2] = A * D[i] + (i === 3 ? B : 0); out[i * 4 + 3] = D[i]; }
  return out;
}
/** Where a point lands in the panel, in pixels, and how far away it is. */
export function project(m: Float32Array, w: number, h: number, x: number, y: number, z: number): [number, number, number] {
  const d = m[3] * x + m[7] * y + m[11] * z + m[15];
  return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / d + 1) * 0.5 * w, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / d) * 0.5 * h, d];
}
/** The data point under the mouse: of those within reach, the one closest to the reader. */
export function under(m: Float32Array, s: Shape, w: number, h: number, cols: number, rows: number, lift: ArrayLike<number>, mx: number, my: number, reach = 14): { c: number; r: number } | null {
  let best: { c: number; r: number } | null = null, cost = Infinity;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const v = lift[r * cols + c];
    if (Number.isNaN(v)) continue;
    const [x, y, d] = project(m, w, h, spot(c, cols) * s.ax, v * s.ay, spot(r, rows) * s.az), far = Math.hypot(x - mx, y - my);
    // A point hidden behind a ridge is further away, so it has to be much nearer the mouse to win.
    if (far < reach && far + d * 26 < cost) { cost = far + d * 26; best = { c, r }; }
  }
  return best;
}
/** A column or row number as a place from -1 to 1. */
export const spot = (i: number, n: number) => (n < 2 ? 0 : (i / (n - 1)) * 2 - 1);
/** The height between data points. */
export function between(lift: ArrayLike<number>, cols: number, rows: number, c: number, r: number): number {
  const a = Math.max(0, Math.min(cols - 1, c)), b = Math.max(0, Math.min(rows - 1, r)), i = Math.min(cols - 2, Math.floor(a)), j = Math.min(rows - 2, Math.floor(b)), u = a - i, v = b - j;
  const at = (x: number, y: number) => lift[y * cols + x];
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}
