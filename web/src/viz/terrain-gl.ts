// Draws a surface sharp: lit from one side, ruled with contour lines and its own grid, every line one pixel wide at any size.
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 h; layout(location=1) in vec4 slope; layout(location=2) in vec4 ca; layout(location=3) in vec4 cb;
uniform mat4 view; uniform vec3 shape; uniform vec2 n; uniform float t, grow;
out vec3 c, nrm; out float z; out vec2 cell; out vec3 world;
void main() {
  cell = vec2(float(gl_VertexID % int(n.x)), float(gl_VertexID / int(n.x)));
  z = mix(h.x, h.y, t); vec2 d = mix(slope.xy, slope.zw, t) * grow * shape.y; vec2 at = cell / (n - 1.0) * 2.0 - 1.0;
  world = vec3(at.x * shape.x, z * grow * shape.y, at.y * shape.z);
  nrm = vec3(-d.x * (n.x - 1.0) / (2.0 * shape.x), 1.0, -d.y * (n.y - 1.0) / (2.0 * shape.z));
  c = mix(ca.rgb, cb.rgb, t); gl_Position = view * vec4(world, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 c, nrm, world; in float z; in vec2 cell; uniform vec2 every, hot; uniform vec3 eye; uniform float rings; out vec4 o;
float line(float v, float wide) { float w = max(fwidth(v), 1e-6), d = abs(fract(v - 0.5) - 0.5) / w; return (1.0 - smoothstep(wide * 0.5, wide * 0.5 + 1.0, d)) * smoothstep(0.42, 0.14, w); }
float mark(float v, float at) { return 1.0 - smoothstep(0.4, 1.4, abs(v - at) / max(fwidth(v), 1e-6)); }
void main() {
  vec3 N = normalize(nrm), L = normalize(vec3(-0.55, 0.75, -0.35)), V = normalize(eye - world);
  float day = max(0.0, dot(N, L)), shine = pow(max(0.0, dot(N, normalize(L + V))), 42.0), edge = pow(1.0 - max(0.0, dot(N, V)), 3.0);
  // Threads, not a solid: the faces are nearly black and only hide what is behind them; the light is all in the lines.
  float some = smoothstep(0.02, 0.3, max(c.r, max(c.g, c.b)));
  vec3 thread = mix(vec3(0.13, 0.17, 0.2), min(c * 1.45 + 0.1, vec3(1.0)), some), k = c * (0.05 + 0.13 * day + 0.12 * edge);
  float wx = fwidth(cell.x), wy = fwidth(cell.y), sx = max(1.0, exp2(ceil(log2(max(wx * 5.0, 1e-4))))), sy = max(1.0, exp2(ceil(log2(max(wy * 5.0, 1e-4)))));
  float along = line(cell.y / sy, 0.6), across = line(cell.x / sx, 0.35), ring = line(z * rings, 0.5) * step(0.004, z);
  k = mix(k, thread * (0.6 + 0.55 * day), along); k = mix(k, thread * 0.62, across * 0.42); k = mix(k, min(thread * 1.25, vec3(1.0)), ring * 0.55); k += vec3(0.55, 0.7, 0.8) * shine * 0.12 * some * along;
  if (hot.x >= 0.0) k = mix(k, vec3(1.0), max(mark(cell.x, hot.x), mark(cell.y, hot.y)));
  o = vec4(k, 1.0);
}`;
// A line laid on the surface, a set number of pixels wide, with a dark edge so it reads over any colour.
const LVS = `#version 300 es
precision highp float; layout(location=0) in vec4 a; layout(location=1) in vec4 b; uniform mat4 view; uniform vec2 size; uniform vec3 shape; uniform float grow, wide, nearer; out float side;
void main() {
  bool end = gl_VertexID > 1; side = float(gl_VertexID & 1) * 2.0 - 1.0; vec4 p = view * vec4(a.xyz * vec3(shape.x, shape.y * grow, shape.z), 1.0), q = view * vec4(b.xyz * vec3(shape.x, shape.y * grow, shape.z), 1.0);
  vec2 way = (q.xy / q.w - p.xy / p.w) * size; way = length(way) > 1e-6 ? normalize(way) : vec2(1.0, 0.0); vec4 r = end ? q : p;
  r.xy += (vec2(-way.y, way.x) * side + way * (end ? 0.4 : -0.4)) * wide / size * r.w; r.z -= nearer * r.w; gl_Position = r;
}`;
const LFS = `#version 300 es
precision highp float; in float side; uniform vec3 ink; out vec4 o; void main() { o = vec4(ink, 1.0); }`;

function program(g: WebGL2RenderingContext, vs: string, fs: string) {
  const p = g.createProgram()!;
  for (const [k, src] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, fs]] as const) { const s = g.createShader(k)!; g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(s) ?? "shader"); g.attachShader(p, s); }
  g.linkProgram(p);
  const at = new Map<string, WebGLUniformLocation | null>();
  return { p, u: (n: string) => { if (!at.has(n)) at.set(n, g.getUniformLocation(p, n)); return at.get(n)!; } };
}
/** How steep the surface is at each point, along its columns and its rows. */
function slopes(z: Float32Array, cols: number, rows: number): Float32Array {
  const out = new Float32Array(cols * rows * 2), at = (c: number, r: number, or: number) => { const v = z[r * cols + c]; return Number.isNaN(v) ? or : v; };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const me = at(c, r, 0), c0 = Math.max(0, c - 1), c1 = Math.min(cols - 1, c + 1), r0 = Math.max(0, r - 1), r1 = Math.min(rows - 1, r + 1), i = (r * cols + c) * 2;
    out[i] = (at(c1, r, me) - at(c0, r, me)) / Math.max(1, c1 - c0); out[i + 1] = (at(c, r1, me) - at(c, r0, me)) / Math.max(1, r1 - r0);
  }
  return out;
}
export type Sheet = { cols: number; rows: number; lift: Float32Array; paint: Uint8Array };
export type Look = { view: Float32Array; shape: [number, number, number]; eye: [number, number, number]; t: number; grow: number; hot: { c: number; r: number } | null; every: [number, number]; rings: number };

export class SurfaceGL {
  private g: WebGL2RenderingContext; private face; private rule; private mesh; private strip; private buf; private idx; private seg; private count = 0; private segs = 0; private now: Sheet | null = null;
  constructor(private cv: HTMLCanvasElement) {
    const g = cv.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: "high-performance" });
    if (!g) throw new Error("no WebGL2");
    this.g = g; this.face = program(g, VS, FS); this.rule = program(g, LVS, LFS); this.mesh = g.createVertexArray()!; this.strip = g.createVertexArray()!; this.buf = g.createBuffer()!; this.idx = g.createBuffer()!; this.seg = g.createBuffer()!;
    g.bindVertexArray(this.mesh); g.bindBuffer(g.ARRAY_BUFFER, this.buf);
    const S = 32; [[0, 2, g.FLOAT, 0], [1, 4, g.FLOAT, 8], [2, 4, g.UNSIGNED_BYTE, 24], [3, 4, g.UNSIGNED_BYTE, 28]].forEach(([l, n, k, o]) => { g.enableVertexAttribArray(l); g.vertexAttribPointer(l, n, k, k === g.UNSIGNED_BYTE, S, o); });
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, this.idx);
    g.bindVertexArray(this.strip); g.bindBuffer(g.ARRAY_BUFFER, this.seg);
    [0, 1].forEach((l) => { g.enableVertexAttribArray(l); g.vertexAttribPointer(l, 4, g.FLOAT, false, 32, l * 16); g.vertexAttribDivisor(l, 1); });
    g.bindVertexArray(null);
  }
  /** Load new heights. If the grid is the same size the old ones are kept to move from; returns whether they were. */
  load(s: Sheet): boolean {
    const g = this.g, old = this.now && this.now.cols === s.cols && this.now.rows === s.rows ? this.now : s, N = s.cols * s.rows, raw = new ArrayBuffer(N * 32), f = new Float32Array(raw), b = new Uint8Array(raw), sa = slopes(old.lift, s.cols, s.rows), sb = old === s ? sa : slopes(s.lift, s.cols, s.rows);
    for (let i = 0; i < N; i++) {
      const z = s.lift[i], y = old.lift[i], o = i * 8;
      f[o] = Number.isNaN(y) ? (Number.isNaN(z) ? 0 : z) : y; f[o + 1] = Number.isNaN(z) ? f[o] : z; f[o + 2] = sa[i * 2]; f[o + 3] = sa[i * 2 + 1]; f[o + 4] = sb[i * 2]; f[o + 5] = sb[i * 2 + 1];
      for (let k = 0; k < 4; k++) { b[i * 32 + 24 + k] = old.paint[i * 4 + k]; b[i * 32 + 28 + k] = s.paint[i * 4 + k]; }
    }
    const ix: number[] = [], ok = (i: number) => !Number.isNaN(s.lift[i]);
    for (let r = 0; r + 1 < s.rows; r++) for (let c = 0; c + 1 < s.cols; c++) {
      const i = r * s.cols + c, j = i + s.cols;
      if (ok(i) && ok(i + 1) && ok(j)) ix.push(i, i + 1, j);
      if (ok(i + 1) && ok(j + 1) && ok(j)) ix.push(i + 1, j + 1, j);
    }
    g.bindVertexArray(this.mesh); g.bindBuffer(g.ARRAY_BUFFER, this.buf); g.bufferData(g.ARRAY_BUFFER, raw, g.DYNAMIC_DRAW); g.bufferData(g.ELEMENT_ARRAY_BUFFER, new Uint32Array(ix), g.DYNAMIC_DRAW); g.bindVertexArray(null);
    this.count = ix.length; this.now = s;
    return old !== s;
  }
  /** Points along a line, x and z from -1 to 1 and y from 0 to 1; a point with no height breaks it. */
  line(pts: [number, number, number][]): void {
    const out: number[] = [];
    for (let i = 1; i < pts.length; i++) if (!pts[i].some(Number.isNaN) && !pts[i - 1].some(Number.isNaN)) out.push(...pts[i - 1], 0, ...pts[i], 0);
    this.segs = out.length / 8; this.g.bindBuffer(this.g.ARRAY_BUFFER, this.seg); this.g.bufferData(this.g.ARRAY_BUFFER, new Float32Array(out), this.g.DYNAMIC_DRAW);
  }
  draw(w: number, h: number, k: Look): void {
    const g = this.g, dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(h * dpr), s = this.now;
    if (!s || g.isContextLost()) return;
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; }
    g.viewport(0, 0, W, H); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); g.enable(g.DEPTH_TEST); g.enable(g.POLYGON_OFFSET_FILL); g.polygonOffset(1, 1);
    const { p, u } = this.face; g.useProgram(p); g.uniformMatrix4fv(u("view"), false, k.view); g.uniform3f(u("shape"), ...k.shape); g.uniform2f(u("n"), s.cols, s.rows); g.uniform1f(u("t"), k.t); g.uniform1f(u("grow"), k.grow); g.uniform3f(u("eye"), ...k.eye); g.uniform2f(u("every"), ...k.every); g.uniform2f(u("hot"), k.hot?.c ?? -1, k.hot?.r ?? -1); g.uniform1f(u("rings"), k.rings);
    g.bindVertexArray(this.mesh); g.drawElements(g.TRIANGLES, this.count, g.UNSIGNED_INT, 0); g.disable(g.POLYGON_OFFSET_FILL);
    if (this.segs) {
      const l = this.rule; g.useProgram(l.p); g.uniformMatrix4fv(l.u("view"), false, k.view); g.uniform3f(l.u("shape"), ...k.shape); g.uniform2f(l.u("size"), W, H); g.uniform1f(l.u("grow"), k.grow); g.bindVertexArray(this.strip);
      for (const [wide, near, ink] of [[3.6 * dpr, 0.0022, 0], [1.6 * dpr, 0.0034, 1]]) { g.uniform1f(l.u("wide"), wide); g.uniform1f(l.u("nearer"), near); g.uniform3f(l.u("ink"), ink, ink, ink); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, this.segs); }
    }
    g.bindVertexArray(null);
  }
  free(): void { this.g.getExtension("WEBGL_lose_context")?.loseContext(); }
}
