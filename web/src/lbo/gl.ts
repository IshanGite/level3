// Thirty-two thousand futures, every one drawn as a line.
//
// Lines are first added up in a floating-point picture: one channel counts futures that end with a gain, one those that end
// with a loss, one the futures picked out by hand. A second pass turns the counts into light on a log scale, so a single
// stray future and the crowded middle can both be seen. When a slider moves, lines glide to where the new deal puts them.
import { EMBER, ICE } from "../viz/canvas";

export const TOP = 10;                                           // multiples above this are drawn at the top edge
/** Height of a multiple, 0 at the bottom to 1 at the top. Square root: losses and gains both get room. */
export const up = (m: number) => Math.sqrt(Math.min(TOP, Math.max(0, m)) / TOP);
export const down = (y: number) => TOP * Math.min(1, Math.max(0, y)) ** 2;

const LINES = `#version 300 es
layout(location=0) in float from; layout(location=1) in float to; layout(location=2) in float end;
uniform vec4 box; uniform vec2 view, span, pick; uniform float shown, par; uniform bool picked;
out vec4 tint;
void main() {
  float t = gl_VertexID == 0 ? 0.0 : min(1.0, max(0.0, (shown - span.x) / (span.y - span.x)));
  vec2 px = vec2(box.x + mix(span.x, span.y, t) * box.z, box.y + (1.0 - mix(from, to, t)) * box.w);
  bool mine = picked && end >= pick.x && end <= pick.y;
  float dim = picked && !mine ? 0.10 : 1.0;
  tint = vec4(end >= par ? dim : 0.0, end >= par ? 0.0 : dim, mine ? 1.0 : 0.0, 1.0);
  gl_Position = vec4(px / view * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}`;
const COUNT = `#version 300 es
precision highp float; in vec4 tint; uniform float unit; out vec4 c;
void main() { c = tint * unit; }`;
const FULL = `#version 300 es
out vec2 at;
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); at = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
const LIGHT = `#version 300 es
precision highp float; in vec2 at; uniform sampler2D counts, ice, ember; uniform float unit, crowd; uniform bool picked; out vec4 c;
float shade(float n) { return clamp(log(1.0 + n) / log(1.0 + crowd), 0.0, 1.0); }
void main() {
  vec3 n = texture(counts, at).rgb / unit;
  // How bright: every line there. What hue: which side of its money most of them end on, through grey where they are mixed.
  float all = n.r + n.g, f = smoothstep(0.08, 0.92, n.g / max(all, 1e-4)), s = shade(all) * 0.92;
  vec3 a = texture(ice, vec2(s, 0.5)).rgb, b = texture(ember, vec2(s, 0.5)).rgb;
  vec3 grey = vec3(dot(mix(a, b, f), vec3(0.3, 0.55, 0.15)));
  vec3 both = (f < 0.5 ? mix(a, grey, f * 1.7) : mix(b, grey, (1.0 - f) * 1.7)) * min(1.0, all * 3.0);
  c = vec4(picked ? mix(both, vec3(1.0), shade(n.b) * 0.35) : both, 1.0);
}`;

export type Box = { x: number; y: number; w: number; h: number };
export class Cloud {
  private g: WebGL2RenderingContext;
  private lines: WebGLProgram; private light: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null> = {}; private v: Record<string, WebGLUniformLocation | null> = {};
  private bufs: WebGLBuffer[] = []; private vao: WebGLVertexArrayObject; private bare: WebGLVertexArrayObject;
  private tex: WebGLTexture; private fbo: WebGLFramebuffer; private ramps: WebGLTexture[];
  private float: boolean; private size = [0, 0];
  private now: Float32Array[] = []; private want: Float32Array[] = []; private years = 0;
  private born = 0;

  constructor(cv: HTMLCanvasElement) {
    const g = cv.getContext("webgl2", { alpha: false, antialias: false });
    if (!g) throw new Error("The picture of every future needs WebGL 2, which this browser has turned off.");
    this.g = g;
    this.float = !!g.getExtension("EXT_color_buffer_float");
    const build = (vs: string, fs: string) => {
      const p = g.createProgram()!;
      for (const [type, src] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, fs]] as const) {
        const s = g.createShader(type)!;
        g.shaderSource(s, src); g.compileShader(s); g.attachShader(p, s);
        if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(s) ?? "shader");
      }
      g.linkProgram(p);
      if (!g.getProgramParameter(p, g.LINK_STATUS) && !g.isContextLost()) throw new Error(g.getProgramInfoLog(p) ?? "program");
      return p;
    };
    this.lines = build(LINES, COUNT); this.light = build(FULL, LIGHT);
    for (const n of ["box", "view", "span", "pick", "shown", "par", "picked", "unit"]) this.u[n] = g.getUniformLocation(this.lines, n);
    for (const n of ["counts", "ice", "ember", "unit", "crowd", "picked"]) this.v[n] = g.getUniformLocation(this.light, n);
    const texture = (filter: number) => {
      const t = g.createTexture()!;
      g.bindTexture(g.TEXTURE_2D, t);
      for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
      for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, filter);
      return t;
    };
    this.ramps = [ICE, EMBER].map((data) => { const t = texture(g.LINEAR); g.pixelStorei(g.UNPACK_ALIGNMENT, 1); g.texImage2D(g.TEXTURE_2D, 0, g.RGB8, 256, 1, 0, g.RGB, g.UNSIGNED_BYTE, data); return t; });
    this.tex = texture(g.NEAREST); this.fbo = g.createFramebuffer()!;
    this.vao = g.createVertexArray()!; this.bare = g.createVertexArray()!;
    g.blendFunc(g.ONE, g.ONE);
  }
  /** New places for every line: one array a year, as multiples of the money put in. They are copied. */
  aim(futures: Float32Array[]) {
    const n = futures[0].length, fresh = this.years !== futures.length || this.now[1]?.length !== n;
    this.years = futures.length;
    this.want = [new Float32Array(n).fill(up(1)), ...futures.map((f) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = up(f[i]); return a; })];
    if (fresh) { this.now = this.want.map((a) => a.slice()); this.born = performance.now(); }
  }
  /** One frame. Returns true while there is still something moving. */
  draw(w: number, h: number, dpr: number, b: Box, pick: [number, number] | null, still = false): boolean {
    const g = this.g, W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (!this.years || W < 2 || H < 2 || g.isContextLost()) return false;
    if (g.canvas.width !== W || g.canvas.height !== H) { g.canvas.width = W; g.canvas.height = H; }
    if (this.size[0] !== W || this.size[1] !== H) {
      this.size = [W, H];
      g.bindTexture(g.TEXTURE_2D, this.tex);
      if (this.float) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, W, H, 0, g.RGBA, g.HALF_FLOAT, null);
      else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, W, H, 0, g.RGBA, g.UNSIGNED_BYTE, null);
      g.bindFramebuffer(g.FRAMEBUFFER, this.fbo); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, this.tex, 0);
    }
    // Glide: each frame covers a quarter of what is left.
    let moving = false;
    for (let k = 1; k <= this.years; k++) {
      const a = this.now[k], z = this.want[k], n = a.length;
      let far = 0;
      for (let i = 0; i < n; i++) { const d = z[i] - a[i]; if (d > far) far = d; else if (-d > far) far = -d; a[i] += d * 0.25; }
      if (far < 0.002 || still) a.set(z); else moving = true;
      const buf = (this.bufs[k] ??= g.createBuffer()!);
      g.bindBuffer(g.ARRAY_BUFFER, buf); g.bufferData(g.ARRAY_BUFFER, a, g.DYNAMIC_DRAW);
    }
    if (!this.bufs[0]) this.bufs[0] = g.createBuffer()!;
    g.bindBuffer(g.ARRAY_BUFFER, this.bufs[0]); g.bufferData(g.ARRAY_BUFFER, this.now[0], g.STATIC_DRAW);
    const age = still ? 1 : Math.min(1, (performance.now() - this.born) / 900), shown = 1 - (1 - age) ** 3, unit = this.float ? 1 : 1 / 255, n = this.now[0].length;

    g.bindFramebuffer(g.FRAMEBUFFER, this.fbo); g.viewport(0, 0, W, H); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
    g.useProgram(this.lines); g.enable(g.BLEND); g.bindVertexArray(this.vao);
    g.uniform4f(this.u.box, b.x, b.y, b.w, b.h); g.uniform2f(this.u.view, w, h); g.uniform1f(this.u.shown, shown); g.uniform1f(this.u.unit, unit); g.uniform1f(this.u.par, up(1));
    g.uniform1i(this.u.picked, pick ? 1 : 0); if (pick) g.uniform2f(this.u.pick, up(pick[0]) - 1e-6, up(pick[1]) + 1e-6);
    const feed = (at: number, k: number) => { g.bindBuffer(g.ARRAY_BUFFER, this.bufs[k]); g.enableVertexAttribArray(at); g.vertexAttribPointer(at, 1, g.FLOAT, false, 4, 0); g.vertexAttribDivisor(at, 1); };
    feed(2, this.years);
    for (let k = 1; k <= this.years; k++) {
      if ((k - 1) / this.years > shown) break;
      feed(0, k - 1); feed(1, k);
      g.uniform2f(this.u.span, (k - 1) / this.years, k / this.years);
      g.drawArraysInstanced(g.LINES, 0, 2, n);
    }
    g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, W, H); g.disable(g.BLEND);
    g.useProgram(this.light); g.bindVertexArray(this.bare);
    ([[this.tex, "counts"], [this.ramps[0], "ice"], [this.ramps[1], "ember"]] as const).forEach(([t, name], i) => { g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, t); g.uniform1i(this.v[name], i); });
    g.activeTexture(g.TEXTURE0);
    g.uniform1f(this.v.unit, unit); g.uniform1f(this.v.crowd, Math.max(40, (n / Math.max(80, b.h * dpr)) * 9)); g.uniform1i(this.v.picked, pick ? 1 : 0);
    g.drawArrays(g.TRIANGLES, 0, 3);
    return moving || age < 1;
  }
}
