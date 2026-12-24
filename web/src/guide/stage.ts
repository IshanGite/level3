// One set of grains draws every picture in the guide. A picture says where its grains belong; the stage moves them there.
import { FONT, INK } from "../viz/canvas";
import { plate } from "../viz/light";

export const N = 2600;
export type Shot = {
  g: CanvasRenderingContext2D; w: number; h: number; /** The box a picture should keep to. */ x0: number; y0: number; x1: number; y1: number;
  small: boolean; /** The slider. */ v: number; /** Seconds since this picture opened. */ age: number; yaw: number; pitch: number; mx: number; my: number; calm: boolean;
};
/** x, y, size in pixels, colour as 0xrrggbb, 0 to 1. Grains nobody places fade out where they are. */
export type Put = (x: number, y: number, size: number, color: number, alpha?: number) => void;
export type Tip = { x: number; y: number; lines: string[] };
export type Knob = { label: string; min: number; max: number; step: number; start: number; say: (v: number) => string; /** Seconds to run from end to end by itself, once. */ play?: number };
export type Scene = {
  /** What one grain stands for. */ key: string; /** Moves by itself. */ live?: boolean; /** Can be turned by dragging. */ turn?: boolean; knob?: Knob;
  place: (put: Put, f: Shot) => void; draw?: (f: Shot) => void; tip?: (f: Shot) => Tip | null;
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const shade = new Map<number, string>();
/** Colours are kept to 32 steps a channel and 16 of strength, so the strings are made once. */
function css(r: number, g: number, b: number, a: number): string {
  const k = ((r >> 3) << 14) | ((g >> 3) << 9) | ((b >> 3) << 4) | Math.min(15, Math.round(a * 15));
  let s = shade.get(k);
  if (!s) shade.set(k, (s = `rgba(${(r >> 3) * 8.2},${(g >> 3) * 8.2},${(b >> 3) * 8.2},${(k & 15) / 15})`));
  return s;
}

const LONG = 1250, SHORT = 260;
export class Stage {
  private now = new Float32Array(N * 7); private from = new Float32Array(N * 7); private to = new Float32Array(N * 7);      // x y size r g b alpha
  private late = new Float32Array(N); private bend = new Float32Array(N);
  private t0 = -1e9; private span = LONG; private born = 0; private old: Scene | null = null; private left = -1e9; private oldShot: Shot | null = null;
  scene: Scene | null = null; v = 0; yaw = 0; pitch = 0.3; mx = -1; my = -1; private w = 0; private h = 0; private dirty = true;

  constructor(private cv: HTMLCanvasElement, private calm: boolean) {
    for (let i = 0; i < N; i++) { this.late[i] = ((i * 0.61803) % 1) * 0.38; this.bend[i] = (((i * 0.7548) % 1) - 0.5) * 2; }
  }
  size(w: number, h: number): void {
    if (w === this.w && h === this.h) return;
    const first = !this.w; this.w = w; this.h = h;
    if (first) for (let i = 0; i < N; i++) { this.now[i * 7] = ((i * 0.7548) % 1) * w; this.now[i * 7 + 1] = ((i * 0.5698) % 1) * h; this.now[i * 7 + 2] = 2; }
    else this.move(1);
    this.dirty = true;
  }
  show(scene: Scene, v: number, at: number): void {
    if (scene === this.scene) return;
    this.old = this.scene; this.oldShot = this.scene ? this.shot(at) : null; this.left = at;
    this.scene = scene; this.v = v; this.born = at; this.yaw = 0.5; this.pitch = 0.3; this.move(LONG, at);
  }
  set(v: number): void { if (v !== this.v) { this.v = v; this.move(this.scene?.live ? 0 : SHORT); } }
  /** Point at something; the reading is drawn on the next frame. */
  point(x: number, y: number): void { this.mx = x; this.my = y; this.dirty = true; }
  spin(dx: number, dy: number): void { this.yaw += dx; this.pitch = Math.max(-1.3, Math.min(1.3, this.pitch + dy)); this.dirty = true; }

  private move(span: number, at = performance.now()): void { if (span) { this.from.set(this.now); this.t0 = at; this.span = this.calm ? 1 : span; } this.dirty = true; }
  private shot(at: number): Shot {
    const { w, h } = this, small = w < 560;
    return { g: this.cv.getContext("2d")!, w, h, x0: small ? 34 : 64, x1: w - (small ? 16 : 40), y0: small ? 34 : 64, y1: h - (small ? 30 : 48), small, v: this.v, age: this.calm ? 99 : (at - this.born) / 1000, yaw: this.yaw, pitch: this.pitch, mx: this.mx, my: this.my, calm: this.calm };
  }
  frame(at: number): void {
    const s = this.scene, { w, h, now, from, to } = this;
    if (!s || w < 2 || h < 2) return;
    const k = Math.min(1, (at - this.t0) / this.span), moving = k < 1, fresh = at - this.born, fading = at - this.left < 180;
    if (!moving && !this.dirty && !(s.live && !this.calm) && fresh > 2400) return;
    if (!moving) this.dirty = false;
    const dpr = Math.min(3, window.devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(h * dpr), cv = this.cv, f = this.shot(at), g = f.g;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    let n = 0;
    s.place((x, y, size, color, alpha = 1) => {
      if (n >= N || !Number.isFinite(x + y)) return;
      const o = n++ * 7; to[o] = x; to[o + 1] = y; to[o + 2] = size; to[o + 3] = color >> 16; to[o + 4] = (color >> 8) & 255; to[o + 5] = color & 255; to[o + 6] = alpha;
    }, f);
    for (let i = n; i < N; i++) { const o = i * 7; for (let j = 0; j < 6; j++) to[o + j] = from[o + j]; to[o + 6] = 0; }
    const long = this.span === LONG;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    for (let i = 0; i < N; i++) {
      const o = i * 7, t = !moving ? 1 : long ? ease(Math.max(0, Math.min(1, (k - this.late[i]) / 0.62))) : 1 - (1 - k) ** 3;
      for (let j = 0; j < 7; j++) now[o + j] = from[o + j] + (to[o + j] - from[o + j]) * t;
      const a = now[o + 6]; if (a < 0.03) continue;
      let x = now[o], y = now[o + 1];
      if (long && t > 0 && t < 1) { const arc = Math.sin(Math.PI * t) * this.bend[i] * 0.22, dx = to[o] - from[o], dy = to[o + 1] - from[o + 1]; x -= dy * arc; y += dx * arc; }
      const q = now[o + 2]; g.fillStyle = css(now[o + 3], now[o + 4], now[o + 5], a);
      g.fillRect(Math.round((x - q / 2) * dpr) / dpr, Math.round((y - q / 2) * dpr) / dpr, q, q);
    }
    g.textBaseline = "middle";
    if (fading && this.old?.draw && this.oldShot && !this.calm) { g.save(); g.globalAlpha = 1 - (at - this.left) / 180; this.old.draw(this.oldShot); g.restore(); }
    const ink = this.calm ? 1 : Math.max(0, Math.min(1, (fresh - 620) / 500));
    if (ink > 0) { g.save(); g.globalAlpha = ink; s.draw?.(f); g.restore(); }
    const tip = this.mx >= 0 && fresh > 900 ? s.tip?.(f) : null;
    if (tip) reading(f, tip);
  }
}

type Style = { size?: number; weight?: number; color?: string; align?: CanvasTextAlign; /** Black behind the words, where grains may be. */ back?: boolean };
export function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, { size = 12, weight = 500, color = INK.mid, align = "left", back = false }: Style = {}): number {
  g.font = `${weight} ${size}px ${FONT}`; g.textAlign = align; const w = g.measureText(s).width;
  if (back) { const l = align === "left" ? x : align === "right" ? x - w : x - w / 2; g.fillStyle = "#000"; g.fillRect(l - 4, y - size * 0.72, w + 8, size * 1.44); }
  g.fillStyle = color; g.fillText(s, x, y); return w;
}
export function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string, dash: number[] = []): void {
  g.strokeStyle = color; g.lineWidth = 1; g.setLineDash(dash); g.beginPath(); g.moveTo(Math.round(x0) + 0.5, Math.round(y0) + 0.5); g.lineTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5); g.stroke(); g.setLineDash([]);
}
function reading(f: Shot, { x, y, lines }: Tip): void {
  const g = f.g; g.font = `600 13.5px ${FONT}`; let w = g.measureText(lines[0]).width; g.font = `500 12px ${FONT}`; for (const l of lines.slice(1)) w = Math.max(w, g.measureText(l).width);
  const W = Math.min(f.w - 12, w + 26), H = 20 + lines.length * 17, a = Math.max(6, Math.min(f.w - W - 6, x + 14)), b = y - H - 12 < 6 ? y + 16 : y - H - 12;
  plate(g, a, b, W, H); lines.forEach((l, i) => text(g, l, a + 13, b + 19 + i * 17, i ? {} : { size: 13.5, weight: 600, color: "#fff" }));
}
