// The rule language behind SCREEN, and its compiler.
//
//   pe < 15 and roe > 20% and cap > 1B
//   rank(fcf_yield) > 0.9 and not leverage > 3
//   ps < industry(ps) / 2 and growth > 10%
//
// A rule is checked against about 400,000 company-months each time it changes, so it is not interpreted:
// it is parsed, type-checked and compiled to a WebAssembly module in the browser, then run over whole columns.
// A figure a company never filed is NaN, and no comparison with NaN is true, even under `not`.

export type Expr =
  | { t: "num"; v: number }
  | { t: "col"; name: string }                                   // a figure, or the saved result of a market-wide function
  | { t: "neg"; a: Expr }
  | { t: "math"; op: "+" | "-" | "*" | "/"; a: Expr; b: Expr }
  | { t: "call"; fn: "abs" | "min" | "max" | "sqrt"; args: Expr[] }
  | { t: "cmp"; op: "<" | "<=" | ">" | ">=" | "=" | "!="; a: Expr; b: Expr }
  | { t: "both"; op: "and" | "or"; a: Expr; b: Expr }
  | { t: "known"; a: Expr; no: boolean };
export type Wide = { fn: "rank" | "median" | "industry"; arg: Expr; name: string };   // needs the whole market at once
export type Rule = { test: Expr; wide: Wide[]; fields: string[] };
export class RuleError extends Error { constructor(message: string, public at: number) { super(message); } }

// ------------------------------------------------------------------ parser

type Tok = { k: "num" | "name" | "op" | "end"; s: string; v: number; at: number };
const SIZE: Record<string, number> = { "%": 0.01, K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
function lex(src: string): Tok[] {
  const out: Tok[] = [], re = /\s*(?:(\d+(?:\.\d+)?|\.\d+)([%KMBT](?![a-z0-9_]))?|([a-z_][a-z0-9_]*)|(<=|>=|!=|==|[<>=+\-*/(),]))/iy;
  let i = 0;
  while (src.slice(i).trim()) {
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) { const at = i + src.slice(i).search(/\S/); throw new RuleError(`"${src[at]}" does not belong here`, at); }
    const at = i + m[0].search(/\S/);
    if (m[1]) out.push({ k: "num", s: m[0].trim(), v: Number(m[1]) * (m[2] ? SIZE[m[2].toUpperCase()] : 1), at });
    else if (m[3]) out.push({ k: "name", s: m[3].toLowerCase(), v: 0, at });
    else out.push({ k: "op", s: m[4] === "==" ? "=" : m[4], v: 0, at });
    i = re.lastIndex;
  }
  out.push({ k: "end", s: "the end", v: 0, at: src.length });
  return out;
}

const FLIP = { "<": ">=", "<=": ">", ">": "<=", ">=": "<", "=": "!=", "!=": "=" } as const;
const isBool = (e: Expr) => e.t === "cmp" || e.t === "both" || e.t === "known";
/** `not` is pushed down to the comparisons, so a missing figure still fails instead of passing. */
function negate(e: Expr): Expr {
  if (e.t === "cmp") return { ...e, op: FLIP[e.op] };
  if (e.t === "both") return { t: "both", op: e.op === "and" ? "or" : "and", a: negate(e.a), b: negate(e.b) };
  if (e.t === "known") return { ...e, no: !e.no };
  throw new Error("not a test");
}

export function parseRule(src: string, columns: ReadonlySet<string>): Rule {
  const toks = lex(src), wide: Wide[] = [], fields = new Set<string>();
  let i = 0, depth = 0;
  const peek = () => toks[i], is = (s: string) => peek().k !== "num" && peek().s === s;
  const eat = (s: string) => (is(s) ? (i++, true) : false);
  const want = (s: string) => { if (!eat(s)) throw new RuleError(`expected ${s}, found ${peek().s}`, peek().at); };
  const bool = (e: Expr, at: number) => { if (!isBool(e)) throw new RuleError("compare this with something, like pe < 15", at); return e; };
  const numb = (e: Expr, at: number) => { if (isBool(e)) throw new RuleError("a comparison cannot be used as a number", at); return e; };

  function or(): Expr {
    if (++depth > 60) throw new RuleError("too deeply nested", peek().at);
    const at = peek().at; let a = and();
    while (is("or")) { bool(a, at); i++; const at2 = peek().at; a = { t: "both", op: "or", a, b: bool(and(), at2) }; }
    depth--;
    return a;
  }
  function and(): Expr {
    const at = peek().at; let a = not();
    while (is("and")) { bool(a, at); i++; const at2 = peek().at; a = { t: "both", op: "and", a, b: bool(not(), at2) }; }
    return a;
  }
  function not(): Expr {
    let flip = false;
    while (eat("not")) flip = !flip;
    const at = peek().at, e = compare();
    return flip ? negate(bool(e, at)) : e;
  }
  function compare(): Expr {
    const at = peek().at; let a = sum(), out: Expr | null = null;
    while (["<", "<=", ">", ">=", "=", "!="].includes(peek().s)) {         // 5 < pe < 15 means both
      const op = toks[i++].s as "<", at2 = peek().at, b = numb(sum(), at2);
      const one: Expr = { t: "cmp", op, a: numb(a, at), b };
      out = out ? { t: "both", op: "and", a: out, b: one } : one;
      a = b;
    }
    return out ?? a;
  }
  function sum(): Expr {
    const at = peek().at; let a = product();
    while (is("+") || is("-")) { const op = toks[i++].s as "+", at2 = peek().at; a = { t: "math", op, a: numb(a, at), b: numb(product(), at2) }; }
    return a;
  }
  function product(): Expr {
    const at = peek().at; let a = unary();
    while (is("*") || is("/")) { const op = toks[i++].s as "*", at2 = peek().at; a = { t: "math", op, a: numb(a, at), b: numb(unary(), at2) }; }
    return a;
  }
  function unary(): Expr {
    let neg = false;
    while (eat("-")) neg = !neg;
    const at = peek().at, e = atom();
    return neg ? { t: "neg", a: numb(e, at) } : e;
  }
  function atom(): Expr {
    const x = toks[i++];
    if (x.k === "num") return { t: "num", v: x.v };
    if (x.s === "(" && x.k === "op") { const e = or(); want(")"); return e; }
    if (x.k !== "name" || ["and", "or", "not"].includes(x.s)) throw new RuleError(`expected a figure or a number, found ${x.s}`, x.at);
    if (!eat("(")) {
      if (!columns.has(x.s)) throw new RuleError(`no figure called ${x.s}`, x.at);
      fields.add(x.s);
      return { t: "col", name: x.s };
    }
    const args: Expr[] = [];
    do { const at = peek().at; args.push(numb(or(), at)); } while (eat(","));
    want(")");
    const need = { abs: 1, sqrt: 1, known: 1, rank: 1, median: 1, industry: 1, min: 2, max: 2 }[x.s];
    if (!need) throw new RuleError(`no function called ${x.s}`, x.at);
    if (args.length !== need) throw new RuleError(`${x.s} takes ${need} value${need > 1 ? "s" : ""}`, x.at);
    if (x.s === "known") return { t: "known", a: args[0], no: false };
    if (x.s === "rank" || x.s === "median" || x.s === "industry") {
      const name = `${x.s}#${JSON.stringify(args[0])}`;
      if (!wide.some((w) => w.name === name)) wide.push({ fn: x.s, arg: args[0], name });       // inner ones were pushed first
      return { t: "col", name };
    }
    return { t: "call", fn: x.s as "abs", args };
  }

  const test = bool(or(), 0);
  if (peek().k !== "end") throw new RuleError(`expected "and" or "or", found ${peek().s}`, peek().at);
  return { test, wide, fields: [...fields] };
}

/** The columns an expression reads, in a fixed order. */
export function columnsOf(e: Expr, out: string[] = []): string[] {
  if (e.t === "col") { if (!out.includes(e.name)) out.push(e.name); }
  else if (e.t === "call") e.args.forEach((x) => columnsOf(x, out));
  else if (e.t !== "num") { columnsOf(e.a, out); if ("b" in e) columnsOf(e.b, out); }
  return out;
}

// ------------------------------------------------------------------ compiler: expression -> WebAssembly bytes

const leb = (n: number): number[] => { const o: number[] = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const f64 = (v: number): number[] => [0x44, ...new Uint8Array(new Float64Array([v]).buffer)];
const part = (id: number, body: number[]) => [id, ...leb(body.length), ...body];
const text = (s: string) => [...leb(s.length), ...[...s].map((c) => c.charCodeAt(0))];
const I32 = 0x7f, F64 = 0x7c;

/**
 * One exported function `run(rows, out, col0, col1, …)`: each argument is where a column starts in memory.
 * Columns are 32-bit floats. A test writes one byte a row and returns how many passed; a number writes a 32-bit float.
 */
export function compile(e: Expr): { bytes: Uint8Array<ArrayBuffer>; cols: string[]; test: boolean } {
  const cols = columnsOf(e), test = isBool(e), I = cols.length + 2, HITS = I + 1, X = I + 2;   // locals after the arguments
  const code: number[] = [];
  const get = (n: number) => [0x20, ...leb(n)];
  // Each figure is loaded once a row into a local.
  cols.forEach((_, k) => code.push(...get(2 + k), ...get(I), 0x41, 2, 0x74, 0x6a, 0x2a, 2, 0, 0xbb, 0x21, ...leb(X + k)));
  const math = { "+": 0xa0, "-": 0xa1, "*": 0xa2, "/": 0xa3 }, cmp = { "<": 0x63, ">": 0x64, "<=": 0x65, ">=": 0x66, "=": 0x61 };
  const call = { abs: 0x99, sqrt: 0x9f, min: 0xa4, max: 0xa5 };
  const emit = (x: Expr): void => {
    switch (x.t) {
      case "num": code.push(...f64(x.v)); break;
      case "col": code.push(...get(X + cols.indexOf(x.name))); break;
      case "neg": emit(x.a); code.push(0x9a); break;
      case "math": emit(x.a); emit(x.b); code.push(math[x.op]); break;
      case "call": x.args.forEach(emit); code.push(call[x.fn]); break;
      // f64.ne is true for NaN, so "not equal" is spelled as less or greater.
      case "cmp": if (x.op === "!=") { emit(x.a); emit(x.b); code.push(0x63); emit(x.a); emit(x.b); code.push(0x64, 0x72); } else { emit(x.a); emit(x.b); code.push(cmp[x.op]); } break;
      case "both": emit(x.a); emit(x.b); code.push(x.op === "and" ? 0x71 : 0x72); break;
      case "known": emit(x.a); emit(x.a); code.push(x.no ? 0x62 : 0x61); break;
    }
  };
  if (test) {
    code.push(...get(1), ...get(I), 0x6a); emit(e); code.push(0x3a, 0, 0);                         // out[i] = test
    code.push(...get(HITS), ...get(1), ...get(I), 0x6a, 0x2d, 0, 0, 0x6a, 0x21, ...leb(HITS));     // hits += out[i]
  } else {
    code.push(...get(1), ...get(I), 0x41, 2, 0x74, 0x6a); emit(e); code.push(0xb6, 0x38, 2, 0);
  }
  const loop = [
    0x02, 0x40, ...get(0), 0x45, 0x0d, 0,                                                          // no rows: leave
    0x03, 0x40, ...code, ...get(I), 0x41, 1, 0x6a, 0x22, ...leb(I), ...get(0), 0x49, 0x0d, 0, 0x0b, 0x0b,
    ...get(HITS), 0x0b,
  ];
  const locals = [2, 2, I32, ...leb(cols.length), F64], body = [...locals, ...loop];
  const params = cols.length + 2;
  return {
    test, cols,
    bytes: new Uint8Array([
      0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
      ...part(1, [1, 0x60, ...leb(params), ...Array(params).fill(I32), 1, I32]),
      ...part(2, [1, ...text("m"), ...text("m"), 2, 0, 1]),
      ...part(3, [1, 0]),
      ...part(7, [1, ...text("run"), 0, 0]),
      ...part(10, [1, ...leb(body.length), ...body]),
    ]),
  };
}

// ------------------------------------------------------------------ running a rule over a table

/** Columns copied once into WebAssembly memory. `month` groups rows by day and `group` by industry; rows are sorted by month. */
export class Sheet {
  readonly n: number;
  private memory: WebAssembly.Memory;
  private at = new Map<string, number>();
  private top = 16;
  private starts: number[] = [];
  private built = new Map<string, WebAssembly.Module>();
  private base = 0;                                              // where the saved market-wide figures start
  constructor(cols: Map<string, Float32Array>, month: ArrayLike<number>, private group: ArrayLike<number>) {
    this.n = month.length;
    this.memory = new WebAssembly.Memory({ initial: Math.ceil(((cols.size + 1) * (this.n * 4 + 16) + 64) / 65536) + 1 });
    for (const [name, v] of cols) this.put(name, v);
    for (let i = 0; i < this.n; i++) if (!i || month[i] !== month[i - 1]) this.starts.push(i);
    this.starts.push(this.n);
    this.base = this.top;
  }
  col(name: string): Float32Array { return new Float32Array(this.memory.buffer, this.at.get(name)!, this.n); }
  private space(bytes: number): number {
    const p = this.top;
    this.top = (this.top + bytes + 15) & ~15;
    const short = this.top - this.memory.buffer.byteLength;
    if (short > 0) this.memory.grow(Math.ceil(short / 65536));
    return p;
  }
  private put(name: string, v: ArrayLike<number>) {
    const p = this.space(this.n * 4);
    new Float32Array(this.memory.buffer, p, this.n).set(v);
    this.at.set(name, p);
  }
  private exec(e: Expr): { p: number; hits: number } {
    const key = JSON.stringify(e), c = compile(e), mark = this.top;
    let m = this.built.get(key);
    if (!m) this.built.set(key, (m = new WebAssembly.Module(c.bytes)));
    const p = this.space(this.n * (c.test ? 1 : 4));
    const run = new WebAssembly.Instance(m, { m: { m: this.memory } }).exports.run as (...a: number[]) => number;
    const hits = run(this.n, p, ...c.cols.map((x) => this.at.get(x)!));
    this.top = mark;                                             // the caller copies the answer before anything else runs
    return { p, hits };
  }
  /** Market-wide figures become ordinary columns, kept for the next keystroke. */
  private spread(w: Wide) {
    if (this.at.has(w.name)) return;
    const { p } = this.exec(w.arg), v = new Float32Array(this.memory.buffer, p, this.n).slice(), out = new Float32Array(this.n).fill(NaN);
    for (let s = 0; s + 1 < this.starts.length; s++) {
      const by = new Map<number, number[]>();
      for (let i = this.starts[s]; i < this.starts[s + 1]; i++) {
        if (Number.isNaN(v[i])) continue;
        const g = w.fn === "industry" ? this.group[i] : 0, l = by.get(g);
        if (l) l.push(i); else by.set(g, [i]);
      }
      for (const [g, rows] of by) {
        rows.sort((a, b) => v[a] - v[b]);
        const n = rows.length;
        if (w.fn === "rank") for (let i = 0; i < n;) {                                  // equal values share a rank
          let j = i; while (j + 1 < n && v[rows[j + 1]] === v[rows[i]]) j++;
          for (let k = i; k <= j; k++) out[rows[k]] = n > 1 ? (i + j) / 2 / (n - 1) : 0.5;
          i = j + 1;
        } else if (w.fn === "median" || (g && n >= 5)) {                                // an industry needs five companies
          const mid = (v[rows[(n - 1) >> 1]] + v[rows[n >> 1]]) / 2;
          for (const k of rows) out[k] = mid;
        }
      }
    }
    if (w.fn !== "rank") {                                                              // a company missing the figure still has a market median
      for (let s = 0; s + 1 < this.starts.length; s++) {
        const seen = new Map<number, number>();
        for (let i = this.starts[s]; i < this.starts[s + 1]; i++) if (!Number.isNaN(out[i])) seen.set(w.fn === "industry" ? this.group[i] : 0, out[i]);
        for (let i = this.starts[s]; i < this.starts[s + 1]; i++) out[i] = seen.get(w.fn === "industry" ? this.group[i] : 0) ?? NaN;
      }
    }
    this.put(w.name, out);
  }
  test(r: Rule): { pass: Uint8Array; hits: number } {
    if (this.top - this.base > 64 << 20) {                       // a long editing session leaves many behind: start again
      this.top = this.base; this.built.clear();
      for (const [k, p] of this.at) if (p >= this.base) this.at.delete(k);
    }
    r.wide.forEach((w) => this.spread(w));
    const { p, hits } = this.exec(r.test);
    return { pass: new Uint8Array(this.memory.buffer, p, this.n).slice(), hits };
  }
}
