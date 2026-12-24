// The opening picture: every private loan as one thread, time running right, the most troubled nearest the viewer.
// Threads are drawn as thin quads whose edges fade over a single device pixel, and overlapping ones keep the brighter
// value instead of adding up, so a crowd of them stays a crowd of lines and never turns into a glow.
import type { Weekly } from "../viz/market";

export const WIDE = 3.5, FALL = 1.5;
/** Height for a value: 100 sits at zero, and the first points below par get more room than the last. */
export const level = (v: number) => (v >= 100 ? Math.min(0.05, (v - 100) * 0.012) : -FALL * ((100 - v) / 62) ** 0.72);
/** Depth for a rank from 0 (most troubled) to 1. */
export const depth = (r: number) => 1.15 - 4.4 * r ** 0.72;
export const across = (k: number) => (k - 0.5) * WIDE;

type M = Float32Array<ArrayBuffer>;
const mul = (a: M, b: M): M => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
/** The view from `eye` to `to`, shifted on the page by `sx, sy` (in half-screens) so the words have room. */
export function camera(eye: number[], to: number[], fov: number, aspect: number, sx: number, sy: number): M {
  const f = 1 / Math.tan(fov / 2), z = eye.map((e, i) => e - to[i]), zl = Math.hypot(...z), Z = z.map((v) => v / zl);
  const xl = Math.hypot(Z[2], Z[0]), X = [Z[2] / xl, 0, -Z[0] / xl], Y = [Z[1] * X[2], Z[2] * X[0] - Z[0] * X[2], -Z[1] * X[0]];
  const dot = (a: number[]) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  const view = new Float32Array([X[0], Y[0], Z[0], 0, X[1], Y[1], Z[1], 0, X[2], Y[2], Z[2], 0, dot(X), dot(Y), dot(Z), 1]);
  const near = 0.05, far = 40, proj = new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, -sx, -sy, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
  return mul(proj, view);
}
export function project(m: M, x: number, y: number, z: number, w: number, h: number): [number, number] {
  const W = m[3] * x + m[7] * y + m[11] * z + m[15];
  return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / W + 1) * 0.5 * w, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / W) * 0.5 * h];
}

const COLOUR = `
vec3 tone(float v) {                                   // blue at par, pale on the way down, ember once it is in trouble
  vec3 ice = vec3(.20, .56, .82), pale = vec3(.74, .82, .87), ember = vec3(1., .47, .17), hot = vec3(1., .76, .52);
  float t = 100. - v;
  vec3 c = mix(ice, pale, smoothstep(1.5, 8., t)); c = mix(c, ember, smoothstep(8., 18., t)); return mix(c, hot, smoothstep(34., 60., t));
}`;
const LINE_V = `#version 300 es
layout(location=0) in vec4 seg; layout(location=1) in vec4 of;   // xa ya xb yb | z row va vb
uniform mat4 m; uniform vec2 px; uniform float wide, pick, dim;
out float side, t, v, k, near;
void main() {
  int i = gl_VertexID; float e = float(i & 1), s = float(i >> 1) * 2. - 1.;
  vec4 a = m * vec4(seg.xy, of.x, 1.), b = m * vec4(seg.zw, of.x, 1.);
  vec2 d = (b.xy / b.w - a.xy / a.w) * px; float l = length(d); d = l > .001 ? d / l : vec2(1., 0.);
  float mine = of.y == pick ? 1. : 0.;
  near = clamp((6.6 - a.w) / 4.6, 0., 1.);
  float r = wide * mix(.62, 1.15, near) * (1. + mine * .9) + 1.;                     // half a width, and a pixel for the edge
  vec4 p = mix(a, b, e);
  p.xy += (vec2(-d.y, d.x) * s * r + d * (e * 2. - 1.) * .5) / px * p.w;
  side = s * r; t = mix(seg.x, seg.z, e); v = mix(of.z, of.w, e); k = mix(pick < 0. ? 1. : dim, 1.6, mine);
  p.z -= mine * .02 * p.w; gl_Position = p;
}`;
const LINE_F = `#version 300 es
precision highp float;
in float side, t, v, k, near; uniform float wide, shown, scan, half_; out vec4 c;
${COLOUR}
void main() {
  if (t > shown) discard;
  float edge = clamp(wide * mix(.62, 1.15, near) * (k > 1.5 ? 1.9 : 1.) + .5 - abs(side), 0., 1.);
  float fallen = smoothstep(2., 16., 100. - v), back = mix(mix(.2, .56, near), 1., fallen);
  float behind = scan - t, pass = behind > 0. && behind < .5 ? pow(1. - behind / .5, 2.) : 0.;
  float head = shown < half_ ? smoothstep(.16, 0., shown - t) : 0.;
  vec3 q = tone(v); q = mix(q, vec3(1.), max(head * .8, pass * .55) * (k < .9 ? .2 : 1.)); if (k > 1.5) q = mix(q, vec3(1.), .55);
  c = vec4(q * edge * min(1., back * k * (1. + pass * 1.1 + head)), 1.);
}`;
const DOT_V = `#version 300 es
layout(location=0) in vec4 at; layout(location=1) in float row;                      // x y z v
uniform mat4 m; uniform float size, pick, dim; out float v, k, r;
void main() { gl_Position = m * vec4(at.xyz, 1.); float mine = row == pick ? 1. : 0.; v = at.w; k = mix(pick < 0. ? 1. : dim, 1.4, mine);
  float near = clamp((6.6 - gl_Position.w) / 4.6, 0., 1.); r = size * mix(.7, 1.5, near) * mix(1., 1.6, mine) * mix(.7, 1.25, smoothstep(2., 16., 100. - at.w)); gl_PointSize = r * 2. + 2.; }`;
const DOT_F = `#version 300 es
precision highp float; in float v, k, r; uniform float on; out vec4 c; ${COLOUR}
void main() { vec2 d = abs((gl_PointCoord - .5) * (r * 2. + 2.)); float a = clamp(r + .5 - d.x - d.y, 0., 1.); c = vec4(mix(tone(v), vec3(1.), .5) * a * min(1., k) * on, 1.); }`;

export class Threads {
  private g: WebGL2RenderingContext; private line: WebGLProgram; private dot: WebGLProgram; private ends: WebGLVertexArrayObject; private heads: WebGLVertexArrayObject; private n = 0; private d = 0;
  constructor(private cv: HTMLCanvasElement) {
    const g = cv.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!g) throw new Error("no WebGL 2");
    this.g = g; this.line = this.build(LINE_V, LINE_F); this.dot = this.build(DOT_V, DOT_F); this.ends = g.createVertexArray()!; this.heads = g.createVertexArray()!;
  }
  private build(v: string, f: string): WebGLProgram {
    const g = this.g, p = g.createProgram()!;
    for (const [kind, text] of [[g.VERTEX_SHADER, v], [g.FRAGMENT_SHADER, f]] as [number, string][]) { const s = g.createShader(kind)!; g.shaderSource(s, text); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(s) ?? "shader"); g.attachShader(p, s); }
    g.linkProgram(p); return p;
  }
  load(w: Weekly): void {
    const g = this.g, seg: number[] = [], dot: number[] = [], n = w.rows.length;
    w.rows.forEach((r, i) => {
      const z = depth(i / Math.max(1, n - 1)); let from = -1;
      const push = (a: number, b: number) => seg.push(across(a / (w.N - 1)), level(r.vals[a]), across(b / (w.N - 1)), level(r.vals[b]), z, i, r.vals[a], r.vals[b]);
      // A run of weeks with one value is one straight piece.
      for (let k = 0; k < w.N; k++) {
        if (Number.isNaN(r.vals[k])) { if (from >= 0 && k - 1 > from) push(from, k - 1); from = -1; continue; }
        if (from < 0) from = k;
        else if (r.vals[k] !== r.vals[from]) { if (k - 1 > from) push(from, k - 1); push(k - 1, k); from = k; }
      }
      if (from >= 0 && w.N - 1 > from) push(from, w.N - 1);
      if (!Number.isNaN(r.now)) dot.push(across(1), level(r.now), z, r.now, i);
    });
    const fill = (vao: WebGLVertexArrayObject, data: number[], sizes: number[], each: number) => {
      const buf = g.createBuffer(); g.bindVertexArray(vao); g.bindBuffer(g.ARRAY_BUFFER, buf); g.bufferData(g.ARRAY_BUFFER, new Float32Array(data), g.STATIC_DRAW);
      const stride = sizes.reduce((a, b) => a + b) * 4; let off = 0;
      sizes.forEach((s, i) => { g.enableVertexAttribArray(i); g.vertexAttribPointer(i, s, g.FLOAT, false, stride, off); g.vertexAttribDivisor(i, each); off += s * 4; });
    };
    fill(this.ends, seg, [4, 4], 1); fill(this.heads, dot, [4, 1], 0); g.bindVertexArray(null);
    this.n = seg.length / 8; this.d = dot.length / 5;
  }
  /** `shown` and `scan` are places across the picture; `pick` is a rank or -1. */
  draw(m: M, w: number, h: number, dpr: number, shown: number, scan: number, pick: number): void {
    const g = this.g, W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; }
    g.viewport(0, 0, W, H); g.clearColor(0, 0, 0, 1); g.clear(g.COLOR_BUFFER_BIT);
    g.enable(g.BLEND); g.blendEquation(g.MAX); g.blendFunc(g.ONE, g.ONE);
    const set = (p: WebGLProgram, o: Record<string, number>) => { g.useProgram(p); g.uniformMatrix4fv(g.getUniformLocation(p, "m"), false, m); for (const k in o) g.uniform1f(g.getUniformLocation(p, k), o[k]); };
    set(this.line, { wide: 0.5 * dpr, pick, dim: 0.42, shown, scan, half_: WIDE / 2 - 0.001 });
    g.uniform2f(g.getUniformLocation(this.line, "px"), W / 2, H / 2);
    g.bindVertexArray(this.ends); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, this.n);
    set(this.dot, { size: 1.9 * dpr, pick, dim: 0.42, on: Math.max(0, Math.min(1, (shown - WIDE / 2) / 0.12 + 1)) });
    g.bindVertexArray(this.heads); g.drawArrays(g.POINTS, 0, this.d);
  }
  free(): void { this.g.getExtension("WEBGL_lose_context")?.loseContext(); }
}
