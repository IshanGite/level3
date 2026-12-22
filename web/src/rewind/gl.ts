// Draws every live quote as one point. The vertex buffer is the engine's own memory, so a frame is:
// move the market, upload, draw. Two bands share one canvas: loans above, shares below.
import { EMBER, ICE } from "../viz/canvas";

export type Bands = { left: number; width: number; loan: [number, number]; share: [number, number] };   // CSS pixels: [top, height]

// Both scales stretch the crowded part. JavaScript uses the same formulas for axes and hit-testing.
const TOP = 106, DEEP = 76, WIDE = Math.log(4);
export const loanAt = (v: number) => Math.pow(Math.min(1, Math.max(0, (TOP - v) / DEEP)), 0.6);                       // 0 at the top
export const shareAt = (ln: number) => 0.5 - 0.5 * Math.sign(ln) * Math.sqrt(Math.min(1, Math.abs(ln) / WIDE));

const VERT = `#version 300 es
layout(location=0) in vec4 p;                 // x, y, log10 dollars, day filed
uniform vec2 view; uniform vec3 band; uniform vec2 at; uniform bool share; uniform float dpr, day;
uniform sampler2D ramp; out vec4 tint;
void main() {
  if (p.z < 0.0) { gl_Position = vec4(2.0); gl_PointSize = 0.0; tint = vec4(0.0); return; }
  float t = share ? 0.5 - 0.5 * sign(p.y) * sqrt(min(1.0, abs(p.y) / ${WIDE.toFixed(6)}))
                  : pow(clamp((${TOP}.0 - p.y) / ${DEEP}.0, 0.0, 1.0), 0.6);
  vec2 px = vec2(at.x + p.x * at.y, band.x + t * band.y);
  float money = clamp((p.z - 4.5) / 4.5, 0.0, 1.0);             // $30K to $1B
  float fresh = exp(-max(0.0, day - p.w) / 5.0);                // just filed: a white flash that fades over days
  float shade = share ? 0.46 + 0.46 * money : 0.52 + 0.46 * clamp((100.0 - p.y) / 45.0, 0.0, 1.0);
  tint = vec4(mix(texture(ramp, vec2(shade, 0.5)).rgb, vec3(1.0), fresh * 0.9), 0.42 + 0.4 * money + 0.5 * fresh);
  gl_PointSize = (2.0 + 5.5 * money * money + 3.0 * fresh) * dpr;
  gl_Position = vec4(px / view * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision mediump float; in vec4 tint; out vec4 c;
void main() { float r = length(gl_PointCoord - 0.5) * 2.0, a = tint.a * (1.0 - smoothstep(0.7, 1.0, r)); c = vec4(tint.rgb * a, a); }`;

export class Scatter {
  private g: WebGL2RenderingContext;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private ramps: WebGLTexture[];
  constructor(cv: HTMLCanvasElement) {
    const g = cv.getContext("webgl2", { alpha: false, antialias: false });
    if (!g) throw new Error("This screen needs WebGL 2, which this browser has turned off.");
    this.g = g;
    const prog = g.createProgram()!;
    for (const [type, src] of [[g.VERTEX_SHADER, VERT], [g.FRAGMENT_SHADER, FRAG]] as const) {
      const s = g.createShader(type)!;
      g.shaderSource(s, src); g.compileShader(s); g.attachShader(prog, s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(s) ?? "shader");
    }
    g.linkProgram(prog); g.useProgram(prog);
    for (const n of ["view", "band", "at", "share", "dpr", "day", "ramp"]) this.u[n] = g.getUniformLocation(prog, n);
    this.ramps = [EMBER, ICE].map((data) => {
      const t = g.createTexture()!;
      g.bindTexture(g.TEXTURE_2D, t);
      g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGB8, 256, 1, 0, g.RGB, g.UNSIGNED_BYTE, data);
      for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
      for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.LINEAR);
      return t;
    });
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 4, g.FLOAT, false, 16, 0);
    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
  }
  draw(points: Float32Array, firstShare: number, day: number, w: number, h: number, dpr: number, b: Bands): void {
    const g = this.g, u = this.u, W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (g.canvas.width !== W || g.canvas.height !== H) { g.canvas.width = W; g.canvas.height = H; }
    g.viewport(0, 0, W, H); g.clearColor(0, 0, 0, 1); g.clear(g.COLOR_BUFFER_BIT);
    g.bufferData(g.ARRAY_BUFFER, points, g.STREAM_DRAW);
    g.uniform2f(u.view, w, h); g.uniform2f(u.at, b.left, b.width); g.uniform1f(u.dpr, dpr); g.uniform1f(u.day, day); g.uniform1i(u.ramp, 0);
    ([[b.loan, 0, firstShare], [b.share, firstShare, points.length / 4 - firstShare]] as const).forEach(([band, from, n], k) => {
      g.bindTexture(g.TEXTURE_2D, this.ramps[k]);
      g.uniform3f(u.band, band[0], band[1], 0); g.uniform1i(u.share, k);
      g.drawArrays(g.POINTS, from, n);
    });
  }
}
