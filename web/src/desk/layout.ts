// The desk as a tree of splits, and everything that can be done to it. No browser in here, so all of it can be tested.
//
// Panels are drawn from `rects`, a flat list, and not from the tree: moving a panel changes its box and nothing
// else, so a screen keeps its state (a 3D camera, a scroll position, a running query) wherever it is put.

export const LINKS = ["a", "b", "c", "d"] as const;
export type Link = (typeof LINKS)[number];
export type Panel = { id: string; cmd: string; link?: Link };   // cmd is a terminal command, e.g. "MARK medallia"
export type Split = { dir: "row" | "col"; ratio: number; a: Node; b: Node };
export type Node = Panel | Split;
export type Side = "left" | "right" | "top" | "bottom";
export const isSplit = (n: Node): n is Split => (n as Split).dir !== undefined;

export const panels = (n: Node): Panel[] => (isSplit(n) ? [...panels(n.a), ...panels(n.b)] : [n]);
export const find = (n: Node, id: string) => panels(n).find((p) => p.id === id);
export function mapNode(n: Node, f: (p: Panel) => Node): Node {
  return isSplit(n) ? { ...n, a: mapNode(n.a, f), b: mapNode(n.b, f) } : f(n);
}
export function freeId(n: Node): string {
  const used = new Set(panels(n).map((p) => p.id));
  let i = 1; while (used.has(`p${i}`)) i++;
  return `p${i}`;
}

/** Without one panel; its neighbour takes the room. Null when it was the last. */
export function drop(n: Node, id: string): Node | null {
  if (!isSplit(n)) return n.id === id ? null : n;
  const a = drop(n.a, id), b = drop(n.b, id);
  return a && b ? { ...n, a, b } : a ?? b;
}
const beside = (at: Node, it: Node, side: Side, share = 0.5): Split => {
  const first = side === "left" || side === "top";
  return { dir: side === "left" || side === "right" ? "row" : "col", ratio: first ? share : 1 - share, a: first ? it : at, b: first ? at : it };
};
/** Put a new panel on one side of another. */
export const insert = (n: Node, at: string, it: Panel, side: Side): Node => mapNode(n, (p) => (p.id === at ? beside(p, it, side) : p));

/** Take a panel up and put it down: on one side of another panel, or (at = null) along a whole edge of the desk. */
export function dock(n: Node, id: string, at: string | null, side: Side): Node {
  const it = find(n, id), rest = it && drop(n, id);
  if (!it || !rest || at === id || (at && !find(rest, at))) return n;
  return at ? insert(rest, at, it, side) : beside(rest, it, side, 0.34);
}
/** Two panels change places. */
export function swap(n: Node, x: string, y: string): Node {
  const p = find(n, x), q = find(n, y);
  return p && q && p !== q ? mapNode(n, (r) => (r.id === x ? q : r.id === y ? p : r)) : n;
}
export function resizeAt(n: Node, path: string, ratio: number): Node {
  if (!isSplit(n)) return n;
  if (!path) return { ...n, ratio: Math.min(0.85, Math.max(0.15, ratio)) };
  return path[0] === "a" ? { ...n, a: resizeAt(n.a, path.slice(1), ratio) } : { ...n, b: resizeAt(n.b, path.slice(1), ratio) };
}

export type Box = { x: number; y: number; w: number; h: number };
export type Gutter = Box & { path: string; dir: "row" | "col"; from: number; span: number };   // from, span: the split it divides
/** Whole-pixel boxes with a one-pixel line between them, so canvases stay sharp. */
export function rects(n: Node, w: number, h: number): { boxes: Map<string, Box>; gutters: Gutter[] } {
  const boxes = new Map<string, Box>(), gutters: Gutter[] = [];
  const walk = (n: Node, x: number, y: number, w: number, h: number, path: string) => {
    if (!isSplit(n)) { boxes.set(n.id, { x, y, w, h }); return; }
    const row = n.dir === "row", all = row ? w : h, one = Math.max(0, Math.round((all - 1) * n.ratio)), two = Math.max(0, all - 1 - one);
    if (row) { walk(n.a, x, y, one, h, path + "a"); walk(n.b, x + one + 1, y, two, h, path + "b"); }
    else { walk(n.a, x, y, w, one, path + "a"); walk(n.b, x, y + one + 1, w, two, path + "b"); }
    gutters.push(row ? { path, dir: "row", x: x + one, y, w: 1, h, from: x, span: w } : { path, dir: "col", x, y: y + one, w, h: 1, from: y, span: h });
  };
  walk(n, 0, 0, w, h, "");
  return { boxes, gutters };
}

/** The panel an arrow key should move to: the nearest one on that side, preferring those level with this one. */
export function neighbour(n: Node, id: string, side: Side): string | null {
  const { boxes } = rects(n, 10000, 10000), me = boxes.get(id);
  if (!me) return null;
  const row = side === "left" || side === "right", far = side === "right" || side === "bottom";
  let best: string | null = null, score = Infinity;
  for (const [k, b] of boxes) {
    const gap = far ? (row ? b.x - me.x - me.w : b.y - me.y - me.h) : row ? me.x - b.x - b.w : me.y - b.y - b.h;
    const over = row ? Math.min(b.y + b.h, me.y + me.h) - Math.max(b.y, me.y) : Math.min(b.x + b.w, me.x + me.w) - Math.max(b.x, me.x);
    if (k === id || gap < 0 || over <= 0) continue;
    // Level with the top or left of this panel wins a tie, as the eye would.
    const s = gap * 10 + Math.abs(row ? b.y - me.y : b.x - me.x);
    if (s < score) { score = s; best = k; }
  }
  return best;
}

/** Where a dragged panel would land: an outer edge of the desk, a side of a panel, or its middle, which trades places. */
export type Drop = { at: string | null; side: Side | "swap"; box: Box };
export function dropAt(n: Node, id: string, w: number, h: number, x: number, y: number): Drop | null {
  const EDGE = 14, half = (b: Box, side: Side, share = 0.5): Box =>
    side === "left" ? { ...b, w: b.w * share } : side === "right" ? { ...b, x: b.x + b.w * (1 - share), w: b.w * share }
      : side === "top" ? { ...b, h: b.h * share } : { ...b, y: b.y + b.h * (1 - share), h: b.h * share };
  if (panels(n).length < 2 || x < 0 || y < 0 || x > w || y > h) return null;
  const rim: Side | null = x < EDGE ? "left" : x > w - EDGE ? "right" : y < EDGE ? "top" : y > h - EDGE ? "bottom" : null;
  if (rim) return { at: null, side: rim, box: half({ x: 0, y: 0, w, h }, rim, 0.34) };
  for (const [k, b] of rects(n, w, h).boxes) {
    if (x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) continue;
    if (k === id) return null;
    const u = (x - b.x) / b.w, v = (y - b.y) / b.h, near = Math.min(u, 1 - u, v, 1 - v);
    if (near > 0.28) return { at: k, side: "swap", box: b };
    const side: Side = near === u ? "left" : near === 1 - u ? "right" : near === v ? "top" : "bottom";
    return { at: k, side, box: half(b, side) };
  }
  return null;
}

// ---------------------------------------------------------------- as text
// R55(p1:BANK,C50(p2~a:STOCK%20NVDA,p3~a:FA%20NVDA)): a row split at 55%, then a column of two linked panels.

export function encodeLayout(n: Node): string {
  // A SCREEN rule has brackets of its own, and encodeURIComponent leaves those alone.
  if (!isSplit(n)) return `${n.id}${n.link ? `~${n.link}` : ""}:${encodeURIComponent(n.cmd).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"))}`;
  return `${n.dir === "row" ? "R" : "C"}${Math.round(n.ratio * 100)}(${encodeLayout(n.a)},${encodeLayout(n.b)})`;
}
export function decodeLayout(s: string): Node {
  let i = 0;
  const seen = new Set<string>();
  const node = (): Node => {
    if (s[i] === "R" || s[i] === "C") {
      const dir = s[i] === "R" ? "row" : "col", open = s.indexOf("(", i), ratio = Number(s.slice(i + 1, open)) / 100;
      if (!(ratio > 0 && ratio < 1)) throw new Error("bad layout");
      i = open + 1;
      const a = node(); if (s[i++] !== ",") throw new Error("bad layout");
      const b = node(); if (s[i++] !== ")") throw new Error("bad layout");
      return { dir, ratio, a, b };
    }
    const m = /^(p\d+)(?:~([a-d]))?:([^,()]*)/.exec(s.slice(i));
    if (!m || seen.has(m[1])) throw new Error("bad layout");
    i += m[0].length; seen.add(m[1]);
    return { id: m[1], cmd: decodeURIComponent(m[3]), ...(m[2] ? { link: m[2] as Link } : {}) };
  };
  const n = node();
  if (i !== s.length) throw new Error("bad layout");
  return n;
}
