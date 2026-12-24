// Draws the map sharp: small shaded spheres with clean edges, and hair-thin threads between companies with nearly the same owners.
// The threads are combed toward the middle of their neighbourhood, so thousands of them gather into strands the way fibres do.
// Nothing here is decoration: every thread is a link in the data, and its colour is the mix of industries around it.
//
// Every star's place, size, colour and light sit in small textures, one set for where it was and one for where it is going. The graphics
// chip blends the two, so a whole quarter can glide to the next without a single star being touched by JavaScript. All light adds up in
// linear units and is turned into screen colours once, at the end.
import type { Cam } from "./space";
import { FAR, matrix, scale, shrink } from "./space";

/** Less light than this and a star is background: no name. */
export const SIDE = 0.4;
const W = 128;                                                     // stars per texture row
const MAPS = ["placeA", "placeB", "tintA", "tintB", "moodA", "moodB", "hubA", "hubB"];
const STEPS = 14, ARCS = 28;                                       // pieces in one thread, and in one link of a picked star
const FETCH = `
uniform highp sampler2D placeA, placeB, tintA, tintB, moodA, moodB, hubA, hubB; uniform highp float t;
ivec2 cell(int i) { return ivec2(i % ${W}, i / ${W}); }
vec4 place(int i) { return mix(texelFetch(placeA, cell(i), 0), texelFetch(placeB, cell(i), 0), t); }
vec4 light(vec4 c) { return vec4(pow(c.rgb, vec3(2.2)), c.a); }
vec4 tint(int i) { return light(mix(texelFetch(tintA, cell(i), 0), texelFetch(tintB, cell(i), 0), t)); }
vec4 mood(int i) { return light(mix(texelFetch(moodA, cell(i), 0), texelFetch(moodB, cell(i), 0), t)); }
vec3 hub(int i) { return mix(texelFetch(hubA, cell(i), 0), texelFetch(hubB, cell(i), 0), t).xyz; }
uniform mat4 view; uniform vec2 size; uniform float px, eye, grow, front, time;
float fog(float d) { return mix(1.0, 0.16, smoothstep(eye * 0.72, eye * 1.7, d)); }
float whole(float d) { return smoothstep(front * 0.7, front, d); }
float hash(float n) { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
// Links bow a little, each its own way, like something drawn by gravity rather than with a ruler.
vec3 bow(vec3 a, vec3 b, float s, float seed) {
  vec3 along = b - a, side = cross(along, normalize(vec3(hash(seed) - 0.5, hash(seed + 3.1) - 0.5, hash(seed + 7.7) - 0.5) + 1e-4));
  return mix(a, b, s) + side * 0.62 * s * (1.0 - s);
}`;
const GONE = "gl_Position = vec4(2.0, 2.0, 2.0, 1.0);";
const STAR = `#version 300 es
precision highp float; ${FETCH}
uniform float side; out vec2 q; out vec4 c; flat out float r, big;
void main() {
  vec4 p = place(gl_InstanceID), k = tint(gl_InstanceID);
  gl_Position = view * vec4(p.xyz, 1.0);
  float d = gl_Position.w, on = whole(d), real = p.w * grow * on * px / max(d, 0.001), least = 1.25 * px / 1150.0;
  r = max(real, least); big = smoothstep(3.0, 8.0, real);
  // Too small to see is drawn at the smallest size that shows, and fainter instead.
  c = vec4(k.rgb * k.a * fog(d) * mix(0.35, 1.0, clamp(real / least, 0.0, 1.0)), k.a);
  float reach = r + 1.0; q = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * reach;
  gl_Position.xy += q / size * 2.0 * d;
  bool lit = k.a >= ${SIDE};
  if (p.w <= 0.0 || on <= 0.0 || d <= 0.0 || k.a <= 0.0 || lit != (side > 0.0)) ${GONE}
}`;
const BALL = `#version 300 es
precision highp float; in vec2 q; in vec4 c; flat in float r, big; uniform float side; out vec4 o;
void main() {
  float e = length(q), a = clamp(r - e + 0.5, 0.0, 1.0); if (a < 0.02) discard;
  vec2 n = q / r; float z = sqrt(max(0.0, 1.0 - dot(n, n)));
  // One lamp, up and to the left, a thin rim of light on the far edge, and a small highlight.
  vec3 lamp = normalize(vec3(-0.5, 0.65, 0.62)), N = vec3(n, z);
  float day = max(0.0, dot(N, lamp) * 0.8 + 0.2), rim = pow(1.0 - z, 3.0), shine = pow(max(0.0, dot(N, normalize(lamp + vec3(0.0, 0.0, 1.0)))), 60.0);
  vec3 ball = c.rgb * (0.05 + 1.25 * day + 0.55 * rim) + vec3(0.5) * shine * min(1.0, c.a);
  o = vec4(mix(c.rgb * 1.25, ball, big) * a, side > 0.0 ? a : 0.0);
}`;
const THREAD = `#version 300 es
precision highp float; ${FETCH}
layout(location=0) in ivec2 ends; uniform float glow; out float side, s, bright; flat out float run; out vec3 c;
void main() {
  vec4 a = place(ends.x), b = place(ends.y), ka = mood(ends.x), kb = mood(ends.y); float far = distance(a.xyz, b.xyz);
  // Bend toward the strand, but never so far that a short thread turns into a loop.
  vec3 ha = hub(ends.x) - a.xyz, hb = hub(ends.y) - b.xyz, ab = b.xyz - a.xyz; ha = a.xyz + ab * 0.3 + ha * min(0.8, 0.32 * far / max(length(ha), 1e-5)); hb = b.xyz - ab * 0.3 + hb * min(0.8, 0.32 * far / max(length(hb), 1e-5));
  s = float(gl_VertexID >> 1) / float(${STEPS}); side = float(gl_VertexID & 1) * 2.0 - 1.0; float u = 1.0 - s, id = float(gl_InstanceID);
  vec3 at = u * u * u * a.xyz + 3.0 * u * u * s * ha + 3.0 * u * s * s * hb + s * s * s * b.xyz, along = u * u * (ha - a.xyz) + 2.0 * u * s * (hb - ha) + s * s * (b.xyz - hb);
  vec4 p = view * vec4(at, 1.0), n = view * vec4(at + along * 0.02, 1.0); vec2 way = (n.xy / n.w - p.xy / p.w) * size; way = length(way) > 1e-7 ? normalize(way) : vec2(1.0, 0.0);
  float d = p.w, half1 = 1.4; p.xy += vec2(-way.y, way.x) * side * half1 / size * 2.0 * d; side *= half1; gl_Position = p;
  c = mix(ka.rgb, kb.rgb, s) * pow(min(ka.a, kb.a), 1.8) * glow * fog(d) * whole(d) * exp(-far * 9.0) * smoothstep(0.42, 0.2, far) * smoothstep(0.0, 0.012, far);
  // One thread in seven carries a spark, each at its own pace.
  run = hash(id) < 0.14 ? hash(id + 2.0) + time * (0.05 + 0.10 * hash(id + 4.0)) : -1.0; bright = clamp(far * px / d / 24.0, 0.0, 1.0);
  if (a.w <= 0.0 || b.w <= 0.0 || d <= 0.0 || min(ka.a, kb.a) <= 0.0) ${GONE}
}`;
const HAIR = `#version 300 es
precision highp float; in float side, s, bright; flat in float run; in vec3 c; out vec4 o;
void main() { float spark = run < 0.0 ? 0.0 : exp(-pow((s - fract(run) * 1.4 + 0.2) * 16.0, 2.0)); o = vec4(c * exp(-side * side * 1.6) * (1.0 + 9.0 * spark * bright), 0.0); }`;
// The links of a picked star: arcs with light running along them.
const ARC = `#version 300 es
precision highp float; ${FETCH}
layout(location=0) in ivec2 ends; out float side, s; flat out float seed; out vec3 c;
void main() {
  vec4 a = place(ends.x), b = place(ends.y); s = float(gl_VertexID >> 1) / float(${ARCS}); side = float(gl_VertexID & 1) * 2.0 - 1.0; seed = hash(float(ends.y));
  float k = float(ends.x) * 1.37 + float(ends.y); vec4 p = view * vec4(bow(a.xyz, b.xyz, s, k), 1.0), n = view * vec4(bow(a.xyz, b.xyz, s + 0.01, k), 1.0);
  vec2 way = (n.xy / n.w - p.xy / p.w) * size; way = length(way) > 1e-6 ? normalize(way) : vec2(1.0, 0.0);
  p.xy += vec2(-way.y, way.x) * side * 2.2 * px / 1150.0 / size * 2.0 * p.w; gl_Position = p;
  c = mix(vec3(0.75, 0.88, 1.0), tint(ends.y).rgb, s) * min(tint(ends.x).a, tint(ends.y).a);
  if (a.w <= 0.0 || b.w <= 0.0) ${GONE}
}`;
const STREAM = `#version 300 es
precision highp float; in float side, s; flat in float seed; in vec3 c; uniform float time; out vec4 o;
void main() { float run = fract(s - time * 0.22 - seed), pulse = exp(-pow((run - 0.5) * 9.0, 2.0)); o = vec4(c * exp(-side * side * 5.0) * (0.35 + 1.3 * pulse), 0.0); }`;
const FULL = `#version 300 es
out vec2 at; void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); at = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
// Halving: four taps between pixels, so a small bright star does not flicker as it moves. Doubling: a soft tent.
const HALF = `#version 300 es
precision highp float; in vec2 at; uniform sampler2D from; uniform vec2 step1; uniform float knee; out vec4 o;
void main() { vec3 s = vec3(0.0); for (int i = 0; i < 4; i++) s += texture(from, at + step1 * vec2(i & 1, i >> 1) * 2.0 - step1).rgb * 0.25;
  float m = max(s.r, max(s.g, s.b)); o = vec4(knee > 0.0 ? s * smoothstep(knee * 0.4, knee * 2.0, m) : s, 1.0); }`;
const TWICE = `#version 300 es
precision highp float; in vec2 at; uniform sampler2D from; uniform vec2 step1; uniform float gain; out vec4 o;
void main() { vec3 s = texture(from, at).rgb * 4.0;
  s += (texture(from, at + vec2(step1.x, 0.0)).rgb + texture(from, at - vec2(step1.x, 0.0)).rgb + texture(from, at + vec2(0.0, step1.y)).rgb + texture(from, at - vec2(0.0, step1.y)).rgb) * 2.0;
  s += texture(from, at + step1).rgb + texture(from, at - step1).rgb + texture(from, at + step1 * vec2(1.0, -1.0)).rgb + texture(from, at + step1 * vec2(-1.0, 1.0)).rgb;
  o = vec4(s / 16.0 * gain, 1.0); }`;
const LENS = `#version 300 es
precision highp float; in vec2 at; uniform sampler2D from, bloom; uniform float spill; out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture(from, at).rgb + texture(bloom, at).rgb * spill;
  // Brightening each colour alone would drift it away from the legend, so all three rise together; only the very brightest turn white, as film does.
  float m = max(c.r, max(c.g, max(c.b, 1e-5))), up = 1.0 - exp(-m * 1.25); c = mix(c / m * up, vec3(up), 0.75 * smoothstep(1.2, 7.0, m));
  // Half a step of grain, which keeps long fades from showing bands.
  o = vec4(pow(c, vec3(1.0 / 2.2)) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;

/** `mood` is the colour and light of a star's neighbourhood, and `hub` the middle of it: threads take on the one and bend toward the other. */
export type Look = { place: Float32Array; tint: Float32Array; mood: Float32Array; hub: Float32Array; links: Int32Array };
type Program = { p: WebGLProgram; u: (name: string) => WebGLUniformLocation | null };
type Target = { fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number };

export class Sky {
  private g: WebGL2RenderingContext; private made: Record<string, Program> = {}; private float: boolean;
  private maps: WebGLTexture[]; private rows: number; private bare: WebGLVertexArrayObject;
  private web: { vao: WebGLVertexArrayObject; buf: WebGLBuffer; n: number }; private mine: { vao: WebGLVertexArrayObject; buf: WebGLBuffer; n: number };
  private scene: Target | null = null; private depth: WebGLRenderbuffer; private mips: Target[] = [];
  /** Where every star is now, x y z radius, and its colour and light: the same blend the graphics chip makes. */
  readonly place: Float32Array; readonly tint: Float32Array; private mood: Float32Array; private hub: Float32Array;
  private a: Look; private b: Look; private t = 1; private since = 0; private span = 1;

  constructor(cv: HTMLCanvasElement, readonly n: number) {
    const g = cv.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!g) throw new Error("The map needs WebGL 2, which this browser has turned off.");
    this.g = g;
    this.float = !!g.getExtension("EXT_color_buffer_float");
    this.rows = Math.ceil(n / W);
    const cells = W * this.rows * 4, none = (): Look => ({ place: new Float32Array(cells), tint: new Float32Array(cells), mood: new Float32Array(cells), hub: new Float32Array(cells), links: new Int32Array(0) });
    this.a = none(); this.b = none(); this.place = new Float32Array(cells); this.tint = new Float32Array(cells); this.mood = new Float32Array(cells); this.hub = new Float32Array(cells);
    for (const [name, vs, fs] of [["star", STAR, BALL], ["thread", THREAD, HAIR], ["arc", ARC, STREAM], ["half", FULL, HALF], ["twice", FULL, TWICE], ["lens", FULL, LENS]]) this.made[name] = this.build(vs, fs);
    this.maps = MAPS.map(() => this.texture(g.NEAREST));
    this.bare = g.createVertexArray()!; this.depth = g.createRenderbuffer()!;
    const lines = () => {
      const vao = g.createVertexArray()!, buf = g.createBuffer()!;
      g.bindVertexArray(vao); g.bindBuffer(g.ARRAY_BUFFER, buf); g.enableVertexAttribArray(0); g.vertexAttribIPointer(0, 2, g.INT, 8, 0); g.vertexAttribDivisor(0, 1); g.bindVertexArray(null);
      return { vao, buf, n: 0 };
    };
    this.web = lines(); this.mine = lines();
  }
  private build(vs: string, fs: string): Program {
    const g = this.g, p = g.createProgram()!, seen = new Map<string, WebGLUniformLocation | null>();
    for (const [type, src] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, fs]] as const) {
      const s = g.createShader(type)!;
      g.shaderSource(s, src); g.compileShader(s); g.attachShader(p, s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(s) ?? "shader");
    }
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS) && !g.isContextLost()) throw new Error(g.getProgramInfoLog(p) ?? "program");
    return { p, u: (name) => { if (!seen.has(name)) seen.set(name, g.getUniformLocation(p, name)); return seen.get(name)!; } };
  }
  private texture(filter: number): WebGLTexture {
    const g = this.g, t = g.createTexture()!;
    g.bindTexture(g.TEXTURE_2D, t);
    for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
    for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, filter);
    return t;
  }
  private target(w: number, h: number, depth = false): Target {
    const g = this.g, tex = this.texture(g.LINEAR), fbo = g.createFramebuffer()!;
    if (this.float) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, w, h, 0, g.RGBA, g.HALF_FLOAT, null);
    else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null);
    g.bindFramebuffer(g.FRAMEBUFFER, fbo); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, tex, 0);
    if (depth) { g.bindRenderbuffer(g.RENDERBUFFER, this.depth); g.renderbufferStorage(g.RENDERBUFFER, g.DEPTH_COMPONENT24, w, h); g.framebufferRenderbuffer(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.RENDERBUFFER, this.depth); }
    return { fbo, tex, w, h };
  }
  /** A new look for every star. Those that appear grow where they belong; those that leave shrink where they were. */
  aim(next: Look, span: number, now: number): void {
    const g = this.g;
    this.blend(now);
    const a: Look = { place: this.place.slice(), tint: this.tint.slice(), mood: this.mood.slice(), hub: this.hub.slice(), links: this.b.links };
    const b: Look = { place: next.place.slice(), tint: next.tint, mood: next.mood, hub: next.hub.slice(), links: next.links };
    for (let i = 0; i < a.place.length; i += 4) {
      const was = a.place[i + 3] > 0, will = b.place[i + 3] > 0;
      if (!was && will) for (let k = 0; k < 3; k++) { a.place[i + k] = b.place[i + k]; a.hub[i + k] = b.hub[i + k]; a.tint[i + k] = b.tint[i + k]; a.mood[i + k] = b.mood[i + k]; }
      if (was && !will) for (let k = 0; k < 3; k++) { b.place[i + k] = a.place[i + k]; b.hub[i + k] = a.hub[i + k]; }
    }
    this.a = a; this.b = b; this.since = now; this.span = span; this.t = span > 0 ? 0 : 1; this.settled = false;
    [a.place, b.place, a.tint, b.tint, a.mood, b.mood, a.hub, b.hub].forEach((d, i) => { g.bindTexture(g.TEXTURE_2D, this.maps[i]); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA32F, W, this.rows, 0, g.RGBA, g.FLOAT, d); });
    this.fill(this.web, next.links);
    this.blend(now);
  }
  private fill(l: { buf: WebGLBuffer; n: number }, ends: Int32Array): void { const g = this.g; g.bindBuffer(g.ARRAY_BUFFER, l.buf); g.bufferData(g.ARRAY_BUFFER, ends, g.DYNAMIC_DRAW); l.n = ends.length / 2; }
  /** The links drawn bright: from the star that was picked. */
  pick(ends: Int32Array): void { this.fill(this.mine, ends); }
  private blend(now: number): number {
    if (this.settled) return 1;
    const s = this.span > 0 ? Math.min(1, Math.max(0, (now - this.since) / this.span)) : 1, t = s < 0.5 ? 4 * s ** 3 : 1 - (2 - 2 * s) ** 3 / 2;
    for (let i = 0; i < this.place.length; i++) { this.place[i] = this.a.place[i] + (this.b.place[i] - this.a.place[i]) * t; this.tint[i] = this.a.tint[i] + (this.b.tint[i] - this.a.tint[i]) * t; this.mood[i] = this.a.mood[i] + (this.b.mood[i] - this.a.mood[i]) * t; this.hub[i] = this.a.hub[i] + (this.b.hub[i] - this.a.hub[i]) * t; }
    this.settled = t === 1; this.t = t;
    return t;
  }
  private settled = false;
  /** Bring the arrays up to date without drawing; true while stars are still moving. */
  step(now: number): boolean { return this.blend(now) < 1; }

  /** `right` is how much of the right side is under the panel: the map centres in what is left. `time` in seconds moves the sparks. */
  draw(cam: Cam, w: number, h: number, right: number, dpr: number, front: number, time: number): void {
    const g = this.g, X = Math.round(w * dpr), Y = Math.round(h * dpr);
    if (X < 2 || Y < 2 || g.isContextLost()) return;
    g.activeTexture(g.TEXTURE0);
    if (g.canvas.width !== X || g.canvas.height !== Y) { g.canvas.width = X; g.canvas.height = Y; }
    if (!this.scene || this.scene.w !== X || this.scene.h !== Y) {
      for (const x of [this.scene, ...this.mips]) if (x) { g.deleteTexture(x.tex); g.deleteFramebuffer(x.fbo); }
      this.scene = this.target(X, Y, true); this.mips = [];
      for (let k = 1; k <= 7 && Math.min(X, Y) >> k > 6; k++) this.mips.push(this.target(X >> k, Y >> k));
    }
    const m = matrix(cam, w, h, right), px = scale(w - right, h) * dpr, scene = this.scene;
    const use = (name: string) => {
      const p = this.made[name]; g.useProgram(p.p); 
      MAPS.forEach((s, i) => { g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, this.maps[i]); g.uniform1i(p.u(s), i); });
      g.uniform1f(p.u("t"), this.t); g.uniformMatrix4fv(p.u("view"), false, m); g.uniform2f(p.u("size"), X, Y); g.uniform1f(p.u("px"), px);
      g.uniform1f(p.u("eye"), Math.min(cam.dist, FAR)); g.uniform1f(p.u("grow"), shrink(cam.dist)); g.uniform1f(p.u("front"), front); g.uniform1f(p.u("time"), time);
      return p;
    };
    g.bindFramebuffer(g.FRAMEBUFFER, scene.fbo); g.viewport(0, 0, X, Y); g.clearColor(0, 0, 0, 1); g.depthMask(true); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
    g.enable(g.BLEND); g.enable(g.DEPTH_TEST); g.depthFunc(g.LEQUAL);
    // Lit spheres first and solid, so that threads behind one are hidden by it. Unlit ones only add a little light: they must not hide a lit one.
    let p = use("star"); g.bindVertexArray(this.bare); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); g.uniform1f(p.u("side"), 1); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, this.n);
    g.depthMask(false); g.blendFunc(g.ONE, g.ONE); g.uniform1f(p.u("side"), 0); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, this.n);
    if (this.web.n) { p = use("thread"); g.uniform1f(p.u("glow"), 0.17); g.bindVertexArray(this.web.vao); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, STEPS * 2 + 2, this.web.n); }
    if (this.mine.n) { use("arc"); g.bindVertexArray(this.mine.vao); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, ARCS * 2 + 2, this.mine.n); }
    g.bindVertexArray(this.bare); g.disable(g.DEPTH_TEST);

    g.disable(g.BLEND); g.activeTexture(g.TEXTURE0);
    p = this.made.half; g.useProgram(p.p); g.uniform1i(p.u("from"), 0);
    let from = scene;
    this.mips.forEach((to, i) => { g.bindFramebuffer(g.FRAMEBUFFER, to.fbo); g.viewport(0, 0, to.w, to.h); g.bindTexture(g.TEXTURE_2D, from.tex); g.uniform2f(p.u("step1"), 0.5 / from.w, 0.5 / from.h); g.uniform1f(p.u("knee"), i ? 0 : 0.5); g.drawArrays(g.TRIANGLES, 0, 3); from = to; });
    p = this.made.twice; g.useProgram(p.p); g.uniform1i(p.u("from"), 0); g.enable(g.BLEND); g.uniform1f(p.u("gain"), 0.9);
    for (let i = this.mips.length - 1; i > 0; i--) { const s = this.mips[i], to = this.mips[i - 1]; g.bindFramebuffer(g.FRAMEBUFFER, to.fbo); g.viewport(0, 0, to.w, to.h); g.bindTexture(g.TEXTURE_2D, s.tex); g.uniform2f(p.u("step1"), 1 / s.w, 1 / s.h); g.drawArrays(g.TRIANGLES, 0, 3); }
    g.disable(g.BLEND);
    p = this.made.lens; g.useProgram(p.p); g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, X, Y);
    g.bindTexture(g.TEXTURE_2D, scene.tex); g.uniform1i(p.u("from"), 0); g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, (this.mips[0] ?? scene).tex); g.uniform1i(p.u("bloom"), 1); g.uniform1f(p.u("spill"), this.mips.length ? 0.03 : 0);
    g.drawArrays(g.TRIANGLES, 0, 3); g.activeTexture(g.TEXTURE0);
  }
}
