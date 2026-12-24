// The geometry of UNIVERSE, with no drawing in it: what each star is, the camera, what is under the pointer, and where names fit.
import { FOLD } from "../lbo/engine";

export type Kind = "listed" | "share" | "loan";
export type Star = {
  id: number; asset: string; cik: number; kind: Kind; name: string; tag: string; industry: string; group: number;
  x: number; y: number; z: number; value: number; holders: number; was: number; ret: number; near: number[];
};

/** Colours are fixed to the group, so hiding one never repaints another. The last three are not companies we have an industry for. */
export const GROUPS: { name: string; color: string }[] = [
  { name: "Banks and insurance", color: "#4f68a2" }, { name: "Energy, materials, utilities", color: "#b08b36" }, { name: "Technology", color: "#69bdf5" },
  { name: "Consumer and retail", color: "#f6b663" }, { name: "Property", color: "#ac81c4" }, { name: "Drugs and health", color: "#289c7c" },
  { name: "Telecoms and media", color: "#3cdfb6" }, { name: "Industry and services", color: "#aa494d" },
  { name: "Index funds, foreign, other", color: "#74879b" }, { name: "Private shares", color: "#dfe8f2" }, { name: "Private loans", color: "#b9a67c" },
];
export const OTHER = 8, SHARE = 9, LOAN = 10;
const OF_SECTOR = [0, 0, 4, 1, 1, 7, 3, 3, 2, 2, 5, 5, 6, 1, OTHER];
/** The colour group of an SEC industry code. */
export function groupOf(sic: number): number {
  let s = 14;
  for (const [from, sector] of FOLD) if (from <= sic) s = sector;
  return OF_SECTOR[s];
}

/** How big a star is, in the map's own units. A little under the square root keeps Apple from hiding everyone else and still ranks them by eye. */
export const radius = (value: number) => (value > 0 ? 0.021 * (Math.min(value, 6e12) / 3e12) ** 0.45 : 0);

/** Coming closer opens the space between discs and hardly makes them larger, so that a knot of giants comes apart. */
export const shrink = (dist: number) => Math.min(1, dist / 1.2) ** 0.9;
/** Stars between the eye and what is being looked at melt away: 0 gone, 1 whole. `front` is where they are whole again. */
export function melt(d: number, front: number): number { const t = Math.min(1, Math.max(0, (d - front * 0.7) / (front * 0.3))); return t * t * (3 - 2 * t); }

// ------------------------------------------------------------------ camera

export type Cam = { yaw: number; pitch: number; dist: number; x: number; y: number; z: number };
export const HOME: Cam = { yaw: 0.35, pitch: 0.24, dist: 1.24, x: 0.02, y: 0.02, z: -0.15 };
export const ZOOM = 2.1, NEAR = 0.003, FAR = 12, CLOSEST = 0.02;                      // ZOOM is 1 / tan(half the field of view)

/** Map to screen: column by column, as WebGL wants it. `right` pixels are under the side panel, so the target sits in the middle of the rest. */
export function matrix(c: Cam, w: number, h: number, right = 0): Float32Array {
  const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
  // Rows of the turn: right, up, toward the eye.
  const r = [cy, 0, -sy], u = [-sy * sp, cp, -cy * sp], f = [sy * cp, sp, cy * cp];
  const o = (a: number[]) => -(a[0] * c.x + a[1] * c.y + a[2] * c.z);
  // On a tall narrow panel the width is what runs out.
  const fit = ZOOM * Math.min(1, (w - right) / h / 0.9), v = right / w, a = (fit * h) / w, k = (FAR + NEAR) / (NEAR - FAR), q = (2 * FAR * NEAR) / (NEAR - FAR), d = o(f) - c.dist;
  return new Float32Array([a * r[0] + v * f[0], fit * u[0], k * f[0], -f[0], a * r[1] + v * f[1], fit * u[1], k * f[1], -f[1], a * r[2] + v * f[2], fit * u[2], k * f[2], -f[2], a * o(r) + v * d, fit * o(u), k * d + q, -d]);
}
/** Pixels a length of 1 covers at a distance of 1. */
export const scale = (w: number, h: number) => (ZOOM * Math.min(1, w / h / 0.9) * h) / 2;
/** Screen x, y and distance from the eye; the distance is 0 or less behind it. */
export function project(m: Float32Array, x: number, y: number, z: number, w: number, h: number): [number, number, number] {
  const d = m[3] * x + m[7] * y + m[11] * z + m[15];
  return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / d * 0.5 + 0.5) * w, (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / d * 0.5) * h, d];
}
/** One step of an eased move: `left` of the way still to go after it. Turns take the short way round. */
export function toward(a: Cam, b: Cam, left: number): { cam: Cam; done: boolean } {
  const g = 1 - left, turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
  const cam = { yaw: a.yaw + turn * g, pitch: a.pitch + (b.pitch - a.pitch) * g, dist: a.dist * (b.dist / a.dist) ** g, x: a.x + (b.x - a.x) * g, y: a.y + (b.y - a.y) * g, z: a.z + (b.z - a.z) * g };
  const far = Math.abs(turn) + Math.abs(b.pitch - a.pitch) + Math.abs(Math.log(b.dist / a.dist)) + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / b.dist;
  return far < 0.002 ? { cam: { ...b }, done: true } : { cam, done: false };
}

// ------------------------------------------------------------------ what is where

/** `at` holds x, y, z, radius for every star; `light` how lit it is. Smallest gap to the pointer wins, then the one in front. */
export function under(at: Float32Array, light: Float32Array, m: Float32Array, w: number, h: number, px: number, py: number, grow = 1, front = NEAR, right = 0, reach = 9): number {
  const s = scale(w - right, h);
  let best = -1, gap = reach, depth = Infinity;
  for (let i = 0; i < light.length; i++) {
    if (light[i] < 0.3 || at[i * 4 + 3] <= 0) continue;
    const [x, y, d] = project(m, at[i * 4], at[i * 4 + 1], at[i * 4 + 2], w, h);
    const whole = melt(d, front); if (whole < 0.3) continue;
    const e = Math.max(0, Math.hypot(x - px, y - py) - Math.max(1.2, (at[i * 4 + 3] * grow * whole * s) / d));
    if (e < gap - 1e-6 || (e <= gap && best >= 0 && d < depth)) { best = i; gap = e; depth = d; }
  }
  return best;
}

export type Box = { x: number; y: number; w: number; h: number };
/** Boxes that do not touch, first come first served. */
export class Room {
  private used: Box[] = [];
  take(b: Box, pad = 2): boolean {
    if (this.used.some((u) => b.x < u.x + u.w + pad && u.x < b.x + b.w + pad && b.y < u.y + u.h + pad && u.y < b.y + b.h + pad)) return false;
    this.used.push(b);
    return true;
  }
}

export type Region = { name: string; group: number; n: number; x: number; y: number; z: number };
/** Places where one industry is the main thing: from its members' densest spot, kept only if they are over a quarter of everything nearby. */
export function regions(stars: Star[], R = 0.11, least = 12): Region[] {
  const by = new Map<string, Star[]>();
  for (const s of stars) if (s.industry) (by.get(s.industry) ?? by.set(s.industry, []).get(s.industry)!).push(s);
  const out: Region[] = [], close = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 < R * R;
  for (const [name, all] of by) {
    if (all.length < least) continue;
    let best: Star[] = [];
    const step = Math.max(1, Math.floor(all.length / 60));
    for (let i = 0; i < all.length; i += step) { const near = all.filter((s) => close(s, all[i])); if (near.length > best.length) best = near; }
    let c = { x: 0, y: 0, z: 0 };
    for (let k = 0; k < 6 && best.length; k++) {
      const n = best.length;
      c = { x: best.reduce((a, s) => a + s.x, 0) / n, y: best.reduce((a, s) => a + s.y, 0) / n, z: best.reduce((a, s) => a + s.z, 0) / n };
      best = all.filter((s) => close(s, c));
    }
    if (best.length < least || best.length < stars.reduce((a, s) => a + +close(s, c), 0) * 0.28) continue;
    out.push({ name, group: best[0].group, n: best.length, ...c });
  }
  return out.sort((a, b) => b.n - a.n);
}

/** The middle of each star's neighbourhood: its place averaged three times over with those of its closest owners. */
export function hubs(stars: Star[], place: Float32Array): Float32Array {
  let from = place;
  for (let round = 0; round < 3; round++) {
    const to = new Float32Array(place.length);
    for (const s of stars) {
      const i = s.id * 4; if (i + 3 >= place.length) continue;
      const near = [s.id, ...s.near].filter((n) => n * 4 + 3 < place.length && place[n * 4 + 3] > 0);
      for (const n of near) for (let k = 0; k < 3; k++) to[i + k] += from[n * 4 + k] / near.length;
    }
    from = to;
  }
  return from;
}

/** The colour and light of each star's neighbourhood: its own mixed twice over with those of its closest owners. Grey groups count for less,
    so that a strand takes the colour of the industry in it. Colours in and out are screen colours; the mixing is done in linear light. */
export function moods(stars: Star[], tint: Float32Array): Float32Array {
  const own = new Float32Array(tint.length), out = new Float32Array(tint.length);
  for (const s of stars) { const i = s.id * 4; if (i + 3 >= tint.length) continue; const c = [0, 1, 2].map((k) => tint[i + k] ** 2.2), w = s.group >= OTHER ? 0.25 : 1; for (let k = 0; k < 3; k++) own[i + k] = c[k] * w; own[i + 3] = w; out[i + 3] = tint[i + 3]; }
  let from = own;
  for (let round = 0; round < 2; round++) {
    const to = new Float32Array(tint.length);
    for (const s of stars) { const i = s.id * 4; if (i + 3 >= tint.length) continue; for (const n of [s.id, ...s.near]) if (n * 4 + 3 < from.length) for (let k = 0; k < 4; k++) to[i + k] += from[n * 4 + k] / (s.near.length + 1); }
    from = to;
  }
  for (const s of stars) {
    const i = s.id * 4; if (i + 3 >= tint.length || !from[i + 3]) continue;
    const c = [0, 1, 2].map((k) => from[i + k] / from[i + 3]), mean = (c[0] + c[1] + c[2]) / 3;
    for (let k = 0; k < 3; k++) out[i + k] = Math.min(1, Math.max(0, mean + (c[k] - mean) * 1.2)) ** (1 / 2.2);
  }
  return out;
}

// ------------------------------------------------------------------ quarters

/** A quarter's lists are due 45 days after it ends, plus up to three for a weekend and a holiday. */
export const LAG = 48;
export type Quarter = { end: string; known: string };
export function quartersTo(today: string): Quarter[] {
  const out: Quarter[] = [], iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  for (let y = 2018, q = 3; ; q === 4 ? (y++, q = 1) : q++) {
    const end = Date.UTC(y, q * 3, 0), known = iso(end + LAG * 864e5);
    if (known > today) return out;
    out.push({ end: iso(end), known });
  }
}
