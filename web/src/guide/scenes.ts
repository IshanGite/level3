// The guide's pictures. Each says where every grain stands, and what is written round them.
import { saved } from "../db";
import { nameOf } from "../directory";
import { count, longDate, price, str } from "../format";
import { TODAY } from "../desk/desks";
import { INK, iso, median, ms, niceTicks } from "../viz/canvas";
import { brackets, lattice } from "../viz/light";
import { loans, WEEK, type Weekly } from "../viz/market";
import { leaning, shared, type Shared } from "../market/pulse";
import { groupOf, GROUPS, LOAN, matrix, project, SHARE } from "../universe/space";
import { SCORES } from "../today/record";
import { back, bond, deals, draws, LENT, OWED, paid, PATHS, PUT_IN, STEPS, tail, worth } from "./sums";
import { line, text, type Scene, type Shot } from "./stage";

export type Saved = {
  day: string; apple: [string, number][]; nvidia: { weeks: [string, number][]; sales: [string, string, number][] }; first: Record<string, number>;
  shock: { k: number; funds: string[]; cover: [number, number][]; borrowers: number; dots: [string, number, number, number][]; failed: number[]; links: [number, number, number][] };
  banks: { day: string; rows: [string, number][] }; curve: { terms: number[]; rows: [string, ...number[]][] }; days: [string, number][];
  stars: { all: number; rows: [number, number, number, string, string, number, number][] };
};
type Claim = { holder: string; who: string; asOf: string; known: string; value: number; weight: number };
export type Facts = {
  file: Saved; week: Weekly; loans: Shared[]; medallia: Shared; path: Claim[]; under: number; lenders: number;
  brick: { price: number; dollars: number; who: string }[]; svb: number; held: number;
};
const HI = 0xf4f7f9, ICE = 0x8acbf1, BLUE = 0x338ced, EMBER = 0xff8a4a, HOT = 0xffb274, DIM = 0x34404a, FAINT = 0x232b31, GREY = 0x6f7c87;
const ice = "#8acbf1", hot = "#ffb274", white = "#f4f7f9";
const num = (hex: string) => parseInt(hex.slice(1), 16);
const GROUP = GROUPS.map((g) => num(g.color));
const plain = (s: string) => s.replace(/\s*\(.*\)$/, "").replace(/,? (Corporation|Corp\.?|Inc\.?|LLC|L\.?P\.?|Ltd\.?)$/i, "");
const across = (f: Shot, t: number) => f.x0 + (f.x1 - f.x0) * t;
const down = (f: Shot, t: number) => f.y0 + (f.y1 - f.y0) * t;

export function facts(file: Saved): Facts {
  const day = TODAY, wall = saved("wall", { day })!.rows(), week = loans(wall, ms(day)), all = shared(saved("cross", { day })!.rows(), week);
  const path = wall.filter((r) => r.asset === "loan:medallia").map((r) => ({ holder: str(r.holder), who: "", asOf: str(r.as_of).slice(0, 10), known: str(r.known_since).slice(0, 10), value: Number(r.value), weight: Number(r.weight) }));
  const brick = saved("book", { asset: "share:databricks", day })!.rows().filter((r) => str(r.rests_until).slice(0, 10) > day && Number(r.value) > 3)
    .map((r) => ({ price: Number(r.value), dollars: Number(r.dollars), who: str(r.holder_name) }));
  const alive = week.rows.filter((r) => !Number.isNaN(r.now));
  return { file, week, loans: all, medallia: all.find((l) => l.key === "loan:medallia")!, path, under: alive.filter((r) => r.now < 90).length, lenders: new Set(wall.map((r) => r.holder)).size,
    brick, held: brick.reduce((a, b) => a + b.dollars, 0), svb: file.banks.rows[0][1] };
}

export type Name = "tag" | "voices" | "everyone" | "clock" | "lean" | "book" | "sale" | "next" | "chain" | "rates" | "banks" | "listed" | "futures" | "buyout" | "risk" | "map" | "screen" | "mark";
export function scenes(d: Facts, pro: boolean): Record<Name, Scene> {
  return { tag: tag(d, pro), voices: voices(d), everyone: everyone(d), clock: clock(d), lean: lean(d), book: book(d), sale: sale(), next: next(pro), chain: chain(d), rates: rates(d), banks: banks(d), listed: listed(d), futures: futures(pro),
    buyout: buyout(), risk: risk(d, pro), map: map(d), screen: screen(), mark: mark() };
}

/** Year marks under a picture whose left edge is t0. */
function years(f: Shot, t0: number, t1: number, y: number): void {
  const a = new Date(t0).getUTCFullYear() + 1, b = new Date(t1).getUTCFullYear(), skip = (f.x1 - f.x0) / (b - a + 1) < 40 ? 2 : 1;
  for (let i = a; i <= b; i += skip) { const x = across(f, (Date.UTC(i, 0, 1) - t0) / (t1 - t0)); f.g.fillStyle = "#52606a"; f.g.fillRect(Math.round(x), Math.round(y), 1, 5); text(f.g, String(i), x, y + 15, { size: 11, align: "center" }); }
}

// ------------------------------------------------------------------ 1. something with a price, something without

function tag(d: Facts, pro: boolean): Scene {
  const a = d.file.apple, t0 = ms(a[0][0]), t1 = ms(TODAY), top = Math.max(...a.map((r) => r[1])), low = Math.min(...a.map((r) => r[1]));
  const A = (f: Shot, p: number) => down(f, 0.4) - ((p - low) / (top - low)) * (down(f, 0.4) - down(f, 0.08)), M = (f: Shot, v: number) => down(f, 1) - ((v - 35) / 70) * (down(f, 1) - down(f, 0.58));
  const X = (f: Shot, day: string) => across(f, (ms(day) - t0) / (t1 - t0));
  return {
    key: "Top: Apple's share price at the end of each week. Bottom: every value a lender has filed for one loan.",
    place(put, f) {
      for (const [day, p] of a) { const x = X(f, day), y = A(f, p); put(x, y, 2.4, HI); for (let k = 1; k < 6; k++) put(x, y + k * 6, 1.6, BLUE, 0.62 - k * 0.1); }
      for (const c of d.path) { const x = X(f, c.known), y = M(f, c.value); for (let i = 0; i < 9; i++) put(x + ((i % 3) - 1) * 4, y + (Math.floor(i / 3) - 1) * 4, 2.6, i === 4 ? HI : EMBER, i === 4 ? 1 : 0.85); }
    },
    draw(f) {
      const { g } = f, last = a[a.length - 1];
      text(g, "Apple shares", f.x0, f.y0 - 22, { size: 16, weight: 600, color: white }); text(g, "bought and sold all day, so the price is known", f.x0, f.y0 - 3, { size: 12.5 });
      text(g, `$${last[1].toFixed(0)}`, X(f, last[0]) - 4, A(f, last[1]) - 15, { size: 14, weight: 600, color: ice, align: "right", back: true });
      const y = down(f, 0.5); text(g, pro ? "Medallia, first-lien loan" : "A loan to a company called Medallia", f.x0, y - 6, { size: 16, weight: 600, color: white }); text(g, "never traded: each mark is one lender's own opinion", f.x0, y + 13, { size: 12.5 });
      for (const v of [100, 80, 60, 40]) { const Y = M(f, v); line(g, f.x0, Y, f.x1, Y, v === 100 ? "#39424a" : "#1c2227", v === 100 ? [] : [1, 5]); text(g, v === 100 ? "$100" : String(v), f.x0 - 8, Y, { size: 11, align: "right", color: v === 100 ? white : INK.mid }); }
      text(g, "what was lent", f.x1, M(f, 100) - 10, { size: 11, align: "right" }); years(f, t0, t1, f.y1 + 8);
    },
    tip(f) {
      let best = 14, at: Claim | null = null; for (const c of d.path) { const q = Math.hypot(X(f, c.known) - f.mx, M(f, c.value) - f.my); if (q < best) { best = q; at = c; } }
      if (at) return { x: f.mx, y: f.my, lines: [`Worth $${price(at.value)} for each $100 lent`, `Described ${longDate(at.asOf)}`, `Made public ${longDate(at.known)}`] };
      if (f.my > down(f, 0.44) || f.mx < f.x0) return null;
      const r = a.reduce((p, q) => (Math.abs(X(f, q[0]) - f.mx) < Math.abs(X(f, p[0]) - f.mx) ? q : p)); return { x: X(f, r[0]), y: A(f, r[1]), lines: [`$${r[1].toFixed(2)}`, longDate(r[0])] };
    },
  };
}

// ------------------------------------------------------------------ 2. one loan, four answers

function voices(d: Facts): Scene {
  // Two across, with the number beside its square: that leaves the squares as large as the room allows.
  const m = d.medallia.marks, down2 = Math.ceil(m.length / 2), room = (f: Shot): [number, number] => [(f.x1 - f.x0) / 2, (f.y1 - f.y0) / down2];
  const step = (f: Shot) => Math.min((room(f)[0] - (f.small ? 62 : 128)) / 10.5, room(f)[1] / (f.small ? 13 : 12.6)), X = (f: Shot, i: number) => f.x0 + room(f)[0] * (i % 2) + step(f) * 0.5, Y = (f: Shot, i: number) => f.y0 + room(f)[1] * (Math.floor(i / 2) + 0.5) + step(f) * (f.small ? 5.4 : 5);
  return {
    key: "Each square is 100 dots: $100 that was lent. Lit dots are what that lender says is left.",
    place(put, f) { const s = step(f), q = Math.max(2, Math.min(8, s * 0.34)); m.forEach((k, i) => { for (let j = 0; j < 100; j++) { const on = j < Math.round(k.v); put(X(f, i) + (j % 10) * s, Y(f, i) - Math.floor(j / 10) * s, on ? q : q * 0.55, on ? (j >= Math.round(k.v) - 1 ? HI : ICE) : EMBER, on ? 1 : 0.5); } }); },
    draw(f) {
      const s = step(f), { g } = f;
      m.forEach((k, i) => {
        const x = X(f, i) - s * 0.5, y = Y(f, i) + s * 0.5, right = x + s * 10 + (f.small ? 10 : 22), level = y - (k.v / 10) * s; brackets(g, x - 5, y - s * 10 - 5, s * 10 + 10, s * 10 + 10, 7, "#52606a");
        text(g, plain(k.who).split(" ").slice(0, 2).join(" "), x - 4, y - s * 10 - (f.small ? 14 : 20), { size: f.small ? 12 : 15, weight: 600, color: white });
        line(g, x + s * 10 + 2, level, right - 5, level, "#8acbf1"); text(g, `$${price(k.v)}`, right, level + 1, { size: f.small ? 18 : 34, weight: 600, color: ice }); if (!f.small) text(g, "of each $100", right + 1, level + 28, { size: 13 });
      });
    },
    tip(f) { const i = Math.floor((f.mx - f.x0) / room(f)[0]) + 2 * Math.floor((f.my - f.y0) / room(f)[1]), k = m[i]; if (!k || f.mx < f.x0 || f.my < f.y0) return null; return { x: f.mx, y: f.my, lines: [k.who, `Says $${price(k.v)} is left of each $100`, `Filed ${longDate(k.known)}, describing ${longDate(k.asOf)}`] }; },
  };
}

// ------------------------------------------------------------------ 3. every loan at once

const LEVELS = [100, 90, 80, 60, 40, 20, 0], Y100 = (f: Shot, v: number) => down(f, 1 - Math.max(0, Math.min(106, v)) / 106);
function ladder(f: Shot): void { for (const v of LEVELS) { line(f.g, f.x0, Y100(f, v), f.x1, Y100(f, v), v === 90 ? "#5c4030" : v === 100 ? "#39424a" : "#161b1f", v === 90 ? [3, 3] : v === 100 ? [] : [1, 5]); text(f.g, v === 100 ? "$100" : String(v), f.x0 - 8, Y100(f, v), { size: 11, align: "right", color: v === 100 ? white : v === 90 ? hot : INK.mid }); } }
function everyone(d: Facts): Scene {
  const all = d.week.rows.filter((r) => !Number.isNaN(r.now)).sort((a, b) => b.now - a.now), X = (f: Shot, i: number) => across(f, (i + 0.5) / all.length);
  return {
    key: "One column for each loan, the healthiest on the left. Small dots are single lenders, the large one is the middle.",
    place(put, f) {
      const n = d.week.N - 1;
      all.forEach((r, i) => { const x = X(f, i), bad = r.now < 90, lo = Y100(f, r.lo[n]), hi = Y100(f, r.hi[n]); for (let y = hi; y <= lo && y < hi + 80; y += 5) put(x, y, 1.5, bad ? EMBER : BLUE, 0.6); });
      all.forEach((r, i) => { const x = X(f, i), y = Y100(f, r.now), bad = r.now < 90; put(x, y, 3.4, bad ? HOT : ICE); if (bad) for (let k = 1; k < 9; k++) { const q = Y100(f, 100) + ((y - Y100(f, 100)) * k) / 9; put(x, q, 1.3, EMBER, 0.1 + k * 0.05); } });
    },
    draw(f) {
      ladder(f); const { g } = f, i = all.findIndex((r) => r.now < 90), x = across(f, i / all.length);
      line(g, x, Y100(f, 104), x, f.y1, "#5c4030"); text(g, `${i} loans above 90`, x - 12, f.y1 - 14, { size: 14, weight: 600, color: ice, align: "right", back: true });
      text(g, `${all.length - i} below 90`, f.small ? f.x1 : x + 12, f.y1 - (f.small ? 38 : 14), { size: 14, weight: 600, color: hot, align: f.small ? "right" : "left", back: true });
    },
    tip(f) { const i = Math.floor(((f.mx - f.x0) / (f.x1 - f.x0)) * all.length), r = all[i]; if (!r || f.my < f.y0 - 10) return null; const n = d.week.N - 1; return { x: X(f, i), y: Y100(f, r.now), lines: [plain(r.name), `Worth $${price(r.now)} for each $100 lent`, r.held[n] > 1 ? `${r.held[n]} lenders, from ${price(r.lo[n])} to ${price(r.hi[n])}` : "One lender"] }; },
  };
}

// ------------------------------------------------------------------ 4. the clock

function clock(d: Facts): Scene {
  const { rows, N, t0 } = d.week, first = rows.map((r) => r.vals.findIndex((v) => !Number.isNaN(v))), order = rows.map((_, i) => i).sort((a, b) => first[a] - first[b]), shown = order.slice(0, Math.floor(2600 / 5));
  const X = (f: Shot, i: number) => across(f, (i + 0.5) / shown.length), day = (v: number) => iso(v >= N - 1 ? ms(TODAY) : t0 + v * WEEK);
  return {
    key: "One dot for each loan, in the order they first appeared. The tail is where it stood in the weeks before.",
    knob: { label: "The day it is", min: 8, max: N - 1, step: 1, start: 8, say: (v) => longDate(day(v)), play: 11 },
    place(put, f) {
      const w = Math.round(f.v);
      shown.forEach((k, i) => { const r = rows[k], x = X(f, i), v = r.vals[w], on = !Number.isNaN(v), bad = v < 90;
        for (let b = 4; b > 0; b--) { const p = r.vals[Math.max(0, w - b * 4)]; put(x, Y100(f, Number.isNaN(p) ? (on ? v : 100) : p), 1.5, bad ? EMBER : BLUE, on && !Number.isNaN(p) ? 0.75 - b * 0.14 : 0); }
        put(x, on ? Y100(f, v) : f.y1 + 6, on ? 3.2 : 1.4, on ? (bad ? HOT : ICE) : DIM, on ? 1 : w < first[k] ? 0 : 0.5); });
    },
    draw(f) {
      ladder(f); const w = Math.round(f.v), live = rows.filter((r) => !Number.isNaN(r.vals[w])), bad = live.filter((r) => r.vals[w] < 90).length;
      text(f.g, longDate(day(w)), f.x0 + 10, f.y1 - (f.small ? 44 : 62), { size: f.small ? 20 : 34, weight: 600, color: white, back: true }); text(f.g, `${live.length} loans had a value by then, ${bad} of them under 90`, f.x0 + 10, f.y1 - 24, { size: f.small ? 11 : 13.5, back: true });
    },
    tip(f) { const i = Math.floor(((f.mx - f.x0) / (f.x1 - f.x0)) * shown.length), r = rows[shown[i]]; if (!r) return null; const v = r.vals[Math.round(f.v)]; return Number.isNaN(v) ? null : { x: X(f, i), y: Y100(f, v), lines: [plain(r.name), `Worth $${price(v)} on this day`] }; },
  };
}

// ------------------------------------------------------------------ 5. lender against lender

/** As many whole words of a name as the room allows, and always the first. */
function fit(name: string, room: number): string { const words = plain(name).split(" "); let n = 1; while (n < words.length && words.slice(0, n + 1).join(" ").length <= room) n++; return words.slice(0, n).join(" "); }
function lean(d: Facts): Scene {
  const all = leaning(d.loans), CLIP = 8, Y = (f: Shot, i: number) => down(f, (i + 0.5) / all.length), left = (f: Shot) => (f.small ? 96 : 190), X = (f: Shot, v: number) => { const a = left(f), t = (Math.max(-CLIP, Math.min(CLIP, v)) / CLIP + 1) / 2; return a + (f.x1 - a) * t; };
  return {
    key: "One row for each lender, one dot for each loan it shares: how far its value sits from the middle of the others. The diamond is its average.",
    place(put, f) { all.forEach((l, i) => { const y = Y(f, i); l.by.forEach((b, j) => put(X(f, b.d), y + ((j % 3) - 1) * 3, 2.2, b.d > 0.05 ? BLUE : b.d < -0.05 ? EMBER : GREY, 0.9)); for (let k = -2; k <= 2; k++) for (let q = -2; q <= 2; q++) if (Math.abs(k) + Math.abs(q) === 2) put(X(f, l.mid) + k * 2.6, y + q * 2.6, 2, HI); }); },
    draw(f) {
      const { g } = f, mid = X(f, 0); line(g, mid, f.y0 - 8, mid, f.y1 + 4, "#52606a");
      text(g, "the middle of the others", mid, f.y0 - 20, { size: 11.5, align: "center", color: white }); text(g, f.small ? "lower" : "values its loans lower", left(f), f.y0 - 20, { size: 11.5, color: hot }); text(g, f.small ? "higher" : "values its loans higher", f.x1, f.y0 - 20, { size: 11.5, align: "right", color: ice });
      all.forEach((l, i) => { const y = Y(f, i); line(g, left(f), y, f.x1, y, "#12171b"); if ((f.y1 - f.y0) / all.length > 10 || i % 2 === 0) text(g, fit(l.name, f.small ? 13 : 26), left(f) - 12, y, { size: 11.5, align: "right", color: INK.ink }); });
      for (const v of [-8, -4, 4, 8]) text(g, v > 0 ? `+${v}` : String(v).replace("-", "−"), X(f, v), f.y1 + 16, { size: 11, align: "center" });
    },
    tip(f) { const i = Math.floor(((f.my - f.y0) / (f.y1 - f.y0)) * all.length), l = all[i]; if (!l) return null; const hit = l.by.map((b) => ({ b, q: Math.abs(X(f, b.d) - f.mx) })).sort((a, b) => a.q - b.q)[0]; const near = hit.q < 5 ? d.loans.find((x) => x.key === hit.b.key) : null; const say = (v: number) => (Math.abs(v) < 0.05 ? "the same as the others" : `$${Math.abs(v).toFixed(1)} ${v > 0 ? "above" : "below"} the others`);
      return { x: f.mx, y: Y(f, i), lines: near ? [l.name, `${plain(near.name)}: ${say(hit.b.d)}`] : [l.name, `${l.by.length} shared loans, on average ${say(l.mid)}`] }; },
  };
}

// ------------------------------------------------------------------ 6. an order book made of opinions

const LUMP = 5e6;
function book(d: Facts): Scene {
  const by = new Map<number, { dollars: number; n: number }>(); for (const b of d.brick) { const k = Math.round(b.price), o = by.get(k) ?? { dollars: 0, n: 0 }; o.dollars += b.dollars; o.n++; by.set(k, o); }
  const rows = [...by].map(([p, o]) => ({ p, ...o })).sort((a, b) => a.p - b.p), lo = rows[0].p - 6, hi = rows[rows.length - 1].p + 6, big = Math.max(...rows.map((r) => r.dollars)), Y = (f: Shot, p: number) => f.y1 - ((p - lo) / (hi - lo)) * (f.y1 - f.y0);
  const gap = (f: Shot) => Math.min(4.4, (f.x1 - f.x0 - 8) / Math.ceil(big / LUMP / 2));
  return {
    key: "Each grain is $5m of Databricks shares, standing at the price its owner filed.",
    place(put, f) { const s = gap(f), q = Math.max(1.4, Math.min(2.6, s * 0.6)); for (const r of rows) { const n = Math.max(1, Math.round(r.dollars / LUMP)); for (let i = 0; i < n; i++) { const c = Math.floor(i / 2), t = i / n; put(f.x0 + 6 + c * s, Y(f, r.p) + (i % 2 ? 2.4 : -2.4), q, t > 0.97 ? HI : t > 0.5 ? ICE : BLUE, 0.45 + 0.55 * t); } } },
    draw(f) {
      const { g } = f, s = gap(f); line(g, f.x0, f.y0 - 6, f.x0, f.y1 + 6, "#39424a");
      for (const v of niceTicks(lo, hi, 7)) text(g, `$${v}`, f.x0 - 8, Y(f, v), { size: 11, align: "right" }); text(g, "price of one share", f.x0 - (f.small ? 20 : 40), f.y0 - 24, { size: 12 });
      // The largest levels are named, but never two so close that their words would touch.
      const named: typeof rows = []; for (const r of [...rows].sort((a, b) => b.dollars - a.dollars)) if (named.length < 4 && named.every((q) => Math.abs(Y(f, q.p) - Y(f, r.p)) > 22)) named.push(r);
      for (const r of named) { const x = f.x0 + 14 + Math.ceil(r.dollars / LUMP / 2) * s, m = `$${(r.dollars / 1e9).toFixed(1)}bn at $${r.p}`, end = x + 130 > f.w; text(g, m, end ? f.x1 : x, Y(f, r.p) - (end ? 15 : 0), { size: 12.5, weight: 600, color: ice, align: end ? "right" : "left", back: true }); }
    },
    tip(f) { const r = rows.reduce((a, b) => (Math.abs(Y(f, b.p) - f.my) < Math.abs(Y(f, a.p) - f.my) ? b : a)); if (Math.abs(Y(f, r.p) - f.my) > 8 || f.mx < f.x0) return null; const m = r.dollars / 1e6; return { x: f.mx, y: Y(f, r.p), lines: [`$${r.p} a share`, `${count(r.n)} holding${r.n > 1 ? "s" : ""}, ${m >= 1000 ? `$${(m / 1000).toFixed(1)}bn` : `$${m.toFixed(m < 1 ? 1 : 0)}m`}`] }; },
  };
}

// ------------------------------------------------------------------ 7. who gets paid first

function sale(): Scene {
  const names = ["Lender", "Investors", "Founders and staff"], owed = [LENT, PUT_IN, 0];
  const cell = (f: Shot) => Math.min((f.x1 - f.x0) / 3 / 12.5, (f.y1 - f.y0 - 50) / 15), X = (f: Shot, b: number) => f.x0 + ((f.x1 - f.x0) / 3) * (b + 0.5) - cell(f) * 4.5, base = (f: Shot) => f.y1 - 46;
  return {
    key: "Each dot is $1m. A made-up company: the lender is owed $60m, the investors put in $40m and own 40% of it.",
    knob: { label: "The company is sold for", min: 0, max: 220, step: 5, start: 120, say: (v) => `$${Math.round(v)}m` },
    place(put, f) {
      const p = paid(f.v), got = [p.loan, p.investors, p.founders].map(Math.round), s = cell(f), q = Math.max(2.4, Math.min(6, s * 0.34));
      got.forEach((n, b) => { for (let i = 0; i < Math.max(n, owed[b]); i++) put(X(f, b) + (i % 10) * s, base(f) - Math.floor(i / 10) * s, i < n ? q : q * 0.55, i < n ? (b === 0 ? HI : b === 1 ? ICE : BLUE) : EMBER, i < n ? 1 : 0.5); });
    },
    draw(f) {
      const p = paid(f.v), got = [p.loan, p.investors, p.founders], { g } = f, s = cell(f);
      names.forEach((n, b) => { const x = X(f, b) - s * 0.4; line(g, x, base(f) + s * 0.8, x + s * 9.8, base(f) + s * 0.8, "#39424a"); text(g, f.small ? n.split(" ")[0] : `${b + 1}  ${n}`, x, base(f) + s * 0.8 + 16, { size: f.small ? 12 : 14, weight: 600, color: white });
        const short = owed[b] - got[b]; text(g, `$${Math.round(got[b])}m`, x, base(f) + s * 0.8 + 37, { size: 15, weight: 600, color: b === 0 ? white : ice }); if (short > 0.5 && !f.small) text(g, `$${Math.round(short)}m short`, x + 52, base(f) + s * 0.8 + 37, { size: 12, color: hot }); });
      text(g, `Sold for $${Math.round(f.v)}m`, f.x0, f.y0 - 18, { size: f.small ? 17 : 24, weight: 600, color: white });
    },
  };
}

// ------------------------------------------------------------------ 8. the next filing, before it is filed

function next(pro: boolean): Scene {
  const s = SCORES.loan, ours = Math.round((1 - s.better) * 100), inside = Math.round(s.inside * 100), cut = (f: Shot) => (f.small ? down(f, 0.42) : f.y1), W = (f: Shot) => (f.small ? f.x1 - f.x0 : (f.x1 - f.x0) * 0.5);
  const size = (f: Shot) => (f.small ? Math.min((f.x1 - f.x0) / 12, (f.y1 - down(f, 0.56)) / 10) : Math.min(((f.x1 - f.x0) * 0.38) / 10, (f.y1 - f.y0) / 13)), gx = (f: Shot) => (f.small ? f.x0 : f.x1 - size(f) * 9.6), gy = (f: Shot) => (f.small ? down(f, 0.6) : f.y0 + (f.y1 - f.y0 - size(f) * 9) / 2);
  const bars: [string, number, number][] = [[pro ? "No change from the last filing" : "Guessing that nothing changes", 100, GREY], [pro ? "TODAY" : "The estimate in Level 3", ours, ICE]];
  const barY = (f: Shot, i: number) => (f.small ? f.y0 + (cut(f) - f.y0) * (0.3 + i * 0.5) : (f.y0 + f.y1) / 2 + (i ? 62 : -48));
  return {
    key: `Left: the average miss. Right: 100 forecasts, lit when the lender's filing landed inside the range. Scored on ${count(s.filings)} filings made after the model was finished.`,
    place(put, f) {
      const w = W(f) / 50; bars.forEach(([, n, c], b) => { for (let i = 0; i < 100; i++) { const on = i < n; for (let k = 0; k < 4; k++) put(f.x0 + (Math.floor(i / 2) + 0.5) * w, barY(f, b) + (i % 2) * 9 + (k % 2 ? 3 : 0) * (k < 2 ? 1 : -1) * 0.5, on ? 3 : 1.4, on ? c : FAINT, on ? 0.9 : 0.5); } });
      const s0 = size(f), q = Math.max(2.6, s0 * 0.36); for (let i = 0; i < 100; i++) { const spot = (i * 37) % 100, hit = i < inside; put(gx(f) + (spot % 10) * s0, gy(f) + Math.floor(spot / 10) * s0, q, hit ? ICE : EMBER, 1); }
    },
    draw(f) {
      const { g } = f; bars.forEach(([name, n], b) => { text(g, name, f.x0, barY(f, b) - 21, { size: f.small ? 12.5 : 14, weight: 600, color: white }); if (b) text(g, `${100 - n}% smaller miss`, f.x0, barY(f, b) + 30, { size: 13, color: ice }); });
      const s0 = size(f), x = gx(f) - s0 * 0.4; text(g, `${inside} of 100 inside the range`, x, gy(f) - s0 * 0.5 - 18, { size: f.small ? 12.5 : 14, weight: 600, color: white }); if (!f.small) text(g, "it was built to catch 80", x, gy(f) + s0 * 9.5 + 18, { size: 13 });
    },
  };
}

// ------------------------------------------------------------------ 9. who falls with whom

function chain(d: Facts): Scene {
  const s = d.file.shock, nf = s.funds.length, broke = s.cover.map((c, i) => (c[1] < 1.5 && c[0] >= 1.5 ? i : -1)).filter((i) => i >= 0), failed = new Set(s.failed);
  // Broken funds are spread round the ring so their names have room; each failed borrower sits towards the funds it hurts most.
  const spot = new Array<number>(nf), rest = [...Array(nf).keys()].filter((i) => !broke.includes(i)), places = broke.map((_, i) => Math.round(((i + 0.5) / broke.length) * nf)); broke.forEach((k, i) => { spot[k] = places[i]; }); let n = 0; for (const k of rest) { while (places.includes(n)) n++; spot[k] = n++; }
  const ang = (i: number) => (spot[i] / nf) * Math.PI * 2 - Math.PI / 2, toward = s.failed.map((j) => { let x = 0, y = 0; for (const [i, k, v] of s.links) if (k === j && broke.includes(i)) { x += Math.cos(ang(i)) * v; y += Math.sin(ang(i)) * v; } return Math.atan2(y, x); });
  const order = s.failed.map((_, i) => i).sort((a, b) => toward[a] - toward[b]), place = new Map(order.map((k, i) => [s.failed[k], toward[order[0]] + (i / order.length) * Math.PI * 2]));
  const R = (f: Shot) => Math.min((f.x1 - f.x0) / 2 - (f.small ? 10 : 90), (f.y1 - f.y0) / 2 - 8), C = (f: Shot): [number, number] => [(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2];
  const F = (f: Shot, i: number): [number, number] => { const [x, y] = C(f), r = R(f); return [x + r * Math.cos(ang(i)), y + r * Math.sin(ang(i))]; }, B = (f: Shot, j: number): [number, number] => { const [x, y] = C(f), a = place.get(j)!, r = R(f) * 0.55; return [x + r * Math.cos(a), y + r * Math.sin(a)]; };
  const links = s.links.filter((l) => broke.includes(l[0])).sort((a, b) => b[2] - a[2]), title = (w: string) => { const known = nameOf(`loan:${w}`); return /^loan:/.test(known) ? w.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : plain(known); };
  return {
    live: true, key: `Ring: ${nf} lending funds. Middle: the largest of the ${count(s.borrowers)} companies they lend to. Orange: the ${s.failed.length} whose failure breaks ${broke.length} funds.`,
    place(put, f) {
      const [cx, cy] = C(f), r = R(f), hit = Math.max(0, Math.min(1, (f.age - 1.6) / 0.6)), fall = Math.max(0, Math.min(1, (f.age - 3) / 0.8));
      s.cover.forEach((_, i) => { const [x, y] = F(f, i), bad = broke.includes(i), k = 9; for (let q = 0; q < k; q++) { const a = (q / k) * Math.PI * 2, w = bad ? 8 + 3 * fall : 5; put(x + Math.cos(a) * w, y + Math.sin(a) * w, bad ? 2.4 : 1.6, bad && fall > 0 ? HOT : ICE, bad ? 1 : 0.75); } });
      let m = 0; s.dots.forEach((_, j) => { if (failed.has(j)) return; const a = m * 2.39996, q = Math.sqrt((m + 0.5) / s.dots.length) * r * 0.84; m++; put(cx + q * Math.cos(a), cy + q * Math.sin(a), 1.6, BLUE, 0.55 - 0.25 * hit); });
      for (const j of s.failed) { const [x, y] = B(f, j); for (let q = 0; q < 8; q++) { const a = (q / 8) * Math.PI * 2 + (f.calm ? 0 : f.age * 0.3); put(x + Math.cos(a) * 5 * hit, y + Math.sin(a) * 5 * hit, 2.4, hit ? EMBER : BLUE, 0.6 + 0.4 * hit); } }
      if (f.age > 2.2) links.forEach(([i, j], n) => { const [x0, y0] = B(f, j), [x1, y1] = F(f, i); for (let q = 0; q < 9; q++) { const t = f.calm ? (q + 0.5) / 9 : (f.age * 0.22 + q / 9 + n * 0.13) % 1, in_ = Math.min(1, (f.age - 2.2) / 0.9); if (t <= in_) put(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 2, HOT, 0.25 + 0.6 * t); } });
    },
    draw(f) {
      const { g } = f, [cx] = C(f), a0 = g.globalAlpha, fall = Math.max(0, Math.min(1, (f.age - 3) / 0.8));
      g.globalAlpha = a0 * Math.max(0, Math.min(1, (f.age - 2.2) / 0.9)); for (const [i, j] of links) { const [a, b] = B(f, j), [x, y] = F(f, i); line(g, a, b, x, y, "#5c4030"); }
      g.globalAlpha = a0 * fall; for (const i of broke) { const [x, y] = F(f, i), right = x > cx + 8, mid = Math.abs(x - cx) < 60, up = y < (f.y0 + f.y1) / 2, X = mid ? x + 18 : x + (right ? 18 : -18); if (f.small) continue; const nm = plain(s.funds[i]).replace(/ OLP$| Private Credit BDC II$/, ""), w = 150, fits = right || mid ? X + w < f.w : X - w > 0; const al: CanvasTextAlign = fits ? (right || mid ? "left" : "right") : (right ? "right" : "left"), Xx = fits ? X : right ? f.w - 6 : 6, dy = fits ? 0 : up ? -26 : 26; text(g, nm, Xx, y - 8 + dy, { size: 12.5, weight: 600, color: white, align: al, back: true }); text(g, `${s.cover[i][0].toFixed(2)} to ${s.cover[i][1].toFixed(2)}`, Xx, y + 9 + dy, { size: 12, color: hot, align: al, back: true }); }
      if (!f.small) for (const j of s.failed) { const [x, y] = B(f, j); text(g, title(s.dots[j][0]), x, y + 16, { size: 11.5, color: INK.ink, align: "center", back: true }); }
    },
    tip(f) {
      for (const j of s.failed) { const [x, y] = B(f, j); if (Math.hypot(x - f.mx, y - f.my) < 12) return { x, y, lines: [title(s.dots[j][0]), `${s.dots[j][2]} funds lent it $${count(s.dots[j][1])}m`] }; }
      for (let i = 0; i < nf; i++) { const [x, y] = F(f, i); if (Math.hypot(x - f.mx, y - f.my) < 11) return { x, y, lines: [s.funds[i], `$${s.cover[i][0].toFixed(2)} of assets for each $1 borrowed`, broke.includes(i) ? `$${s.cover[i][1].toFixed(2)} after the failures, under the $1.50 floor` : `$${s.cover[i][1].toFixed(2)} after the failures`] }; }
      return null;
    },
  };
}

// ------------------------------------------------------------------ 10. interest rates

function rates(d: Facts): Scene {
  const { terms, rows } = d.file.curve, far = Math.sqrt(terms[terms.length - 1]), ten = terms.indexOf(10) + 1, ALONG = 26, peak = Math.max(...rows.flatMap((r) => r.slice(1) as number[]));
  const read = (r: (string | number)[], t: number) => { const y = (t * far) ** 2; let k = 1; while (k < terms.length - 1 && terms[k] < y) k++; const q = Math.max(0, Math.min(1, (Math.sqrt(y) - Math.sqrt(terms[k - 1])) / (Math.sqrt(terms[k]) - Math.sqrt(terms[k - 1])))), a = Number(r[k]), b = Number(r[k + 1]); return a + (b - a) * q; };
  const at = (f: Shot, m: number, t: number, y: number): [number, number] => { const z = 1 - m / (rows.length - 1), w = f.x1 - f.x0, h = f.y1 - f.y0; return [f.x0 + z * w * 0.2 + t * w * (0.8 - z * 0.06), f.y1 - z * h * 0.3 - (y / peak) * h * 0.6]; };
  return {
    key: "One line of dots for each month since 2019, the newest in front. Higher means a higher interest rate.",
    knob: { label: "Month", min: 0, max: rows.length - 1, step: 1, start: 0, say: (v) => new Date(ms(rows[Math.round(v)][0])).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }), play: 9 },
    place(put, f) { const on = Math.round(f.v); rows.forEach((r, m) => { for (let i = 0; i < ALONG; i++) { const t = i / (ALONG - 1), y = read(r, t), [X, Y] = at(f, m, t, y), hit = m === on; put(X, Y, hit ? 3.2 : 1.7, hit ? HI : y > 3.5 ? ICE : BLUE, hit ? 1 : 0.18 + 0.6 * (y / peak)); } }); },
    draw(f) {
      const { g } = f, m = Math.round(f.v), r = rows[m], y10 = Number(r[ten]), p = bond(y10 / 100), ink = g.globalAlpha; g.lineWidth = 1;
      for (let k = 0; k < rows.length; k++) { const high = read(rows[k], Math.sqrt(10) / far) / peak; g.globalAlpha = ink * (k <= m ? 0.12 + 0.34 * high : 0.07); g.strokeStyle = high > 0.6 ? ice : "#338ced"; g.beginPath(); for (let i = 0; i <= 30; i++) { const [x, y] = at(f, k, i / 30, read(rows[k], i / 30)); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); }
      g.globalAlpha = ink; g.strokeStyle = "#fff"; g.lineWidth = 1.4; g.beginPath(); for (let i = 0; i <= 60; i++) { const [x, y] = at(f, m, i / 60, read(r, i / 60)); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke();
      for (const t of [0.25, 2, 5, 10, 20, 30]) { const [x, y] = at(f, rows.length - 1, Math.sqrt(t) / far, 0); g.fillStyle = "#52606a"; g.fillRect(Math.round(x), Math.round(y), 1, 6); if (!(f.small && (t === 20 || t === 2))) text(g, t < 1 ? "3 months" : `${t} years`, x, y + 17, { size: 11, align: t < 1 ? "left" : t === 30 ? "right" : "center" }); }
      const top = f.y0 - (f.small ? 14 : 24); text(g, `10-year rate ${y10.toFixed(2)}%`, f.x0, top, { size: f.small ? 14 : 20, weight: 600, color: white, back: true }); text(g, `$100 of a 10-year bond paying 1.5% is worth $${p.toFixed(0)}`, f.x0, top + (f.small ? 19 : 25), { size: f.small ? 12 : 14, color: p < 90 ? hot : ice, back: true });
    },
  };
}

// ------------------------------------------------------------------ 11. hidden losses

function banks(d: Facts): Scene {
  const { rows } = d.file.banks, X = (f: Shot, i: number) => across(f, (i + 0.5) / rows.length), S = (f: Shot) => (f.y1 - f.y0) / 22, Y = (f: Shot, share: number) => f.y1 - share * 20 * S(f);
  return {
    key: "One column for each large bank on 30 November 2022. The column is its own money. Orange is the part eaten by losses it had not booked.",
    place(put, f) { const w = Math.min(5.5, (f.x1 - f.x0) / rows.length / 4), q = Math.max(1.6, w * 0.55); rows.forEach(([, v], i) => { for (let r = 0; r < Math.max(20, Math.ceil(v * 20)); r++) { const on = r < Math.round(v * 20); for (let c = -1; c <= 1; c++) put(X(f, i) + c * w, f.y1 - (r + 0.5) * S(f), on ? q + 0.6 : q * 0.7, on ? (i ? EMBER : HOT) : ICE, on ? 1 : 0.34); } }); },
    draw(f) {
      const { g } = f; line(g, f.x0, Y(f, 1), f.x1, Y(f, 1), "#dc3c3d", [4, 3]); text(g, f.small ? "all of its own money" : "losses equal to all of its own money", f.x1, Y(f, 1) - 11, { size: 12, align: "right", color: white, back: true });
      const [n, v] = rows[0]; text(g, `${plain(n)}: ${Math.round(v * 100)}%`, X(f, 0) + 14, Y(f, 1) - (f.small ? 28 : 11) - (f.small ? 0 : 20), { size: f.small ? 14 : 18, weight: 600, color: hot, back: true });
      for (const s of [0, 0.5, 1]) text(g, `${s * 100}%`, f.x0 - 8, Y(f, s), { size: 11, align: "right" }); if (!f.small) rows.slice(1, 5).forEach(([b, q], i) => { const x = X(f, i + 1), y = Y(f, 0.8 - 0.085 * i); line(g, x, Y(f, q) - 6, x, y - 6, "#52606a"); text(g, `${plain(b)} ${Math.round(q * 100)}%`, x + 7, y, { size: 13, weight: 600, color: INK.ink, back: true }); });
    },
    tip(f) { const r = rows[Math.floor(((f.mx - f.x0) / (f.x1 - f.x0)) * rows.length)]; return r ? { x: f.mx, y: f.my, lines: [r[0], `Unbooked bond losses equal to ${(r[1] * 100).toFixed(0)}% of its own money`] } : null; },
  };
}

// ------------------------------------------------------------------ 12. a listed company

function listed(d: Facts): Scene {
  const { weeks, sales } = d.file.nvidia, t0 = ms(weeks[0][0]), t1 = ms(TODAY), use = sales.filter((s) => ms(s[1]) >= t0), top = Math.max(...weeks.map((w) => w[1])), T = (f: Shot, day: string) => across(f, (ms(day) - t0) / (t1 - t0));
  const P = (f: Shot, p: number) => down(f, 0.56) - (Math.log(p / 2.5) / Math.log(top / 2.5)) * (down(f, 0.56) - down(f, 0.06)), most = Math.max(...use.map((s) => s[2] / 1e9)), cols = 4, rowH = (f: Shot) => (f.y1 - down(f, 0.66)) / Math.ceil(most / cols);
  return {
    key: "Top: Nvidia's share price each week, on a scale where equal steps are equal percentages. Bottom: its sales, one grain for each $1bn, on the day each quarter was reported.",
    place(put, f) {
      for (const [day, p] of weeks) { const x = T(f, day), y = P(f, p); put(x, y, 2.2, HI); put(x, y + 6, 1.5, BLUE, 0.55); put(x, y + 12, 1.5, BLUE, 0.35); }
      const w = Math.min(4, ((f.x1 - f.x0) / use.length) * 0.21); for (const [, known, v] of use) { const n = Math.round(v / 1e9); for (let i = 0; i < n; i++) put(T(f, known) + ((i % cols) - 1.5) * w, f.y1 - (Math.floor(i / cols) + 0.5) * rowH(f), Math.max(1.3, Math.min(2.4, rowH(f) * 0.6)), i >= n - cols ? HI : ICE, 0.85); }
    },
    draw(f) {
      const { g } = f, last = weeks[weeks.length - 1], s = use[use.length - 1]; lattice(g, [0.2, 0.4, 0.6, 0.8].map((t) => across(f, t)), [5, 20, 80].map((p) => P(f, p)), "#1c2227");
      for (const p of [5, 20, 80]) text(g, `$${p}`, f.x0 - 8, P(f, p), { size: 11, align: "right" }); text(g, "Nvidia, price of one share", f.x0, f.y0 - 16, { size: 15, weight: 600, color: white }); text(g, `$${last[1].toFixed(0)}`, T(f, last[0]) - 2, P(f, last[1]) + 26, { size: 14, weight: 600, color: ice, align: "right", back: true });
      text(g, "Sales each quarter", f.x0, down(f, 0.64), { size: 15, weight: 600, color: white }); text(g, `$${Math.round(s[2] / 1e9)}bn`, T(f, s[1]) - 14, down(f, 0.66) + 4, { size: 14, weight: 600, color: ice, align: "right", back: true }); years(f, t0, t1, f.y1 + 8);
    },
    tip(f) {
      if (f.mx < f.x0) return null; if (f.my > down(f, 0.62)) { const s = use.reduce((a, b) => (Math.abs(T(f, b[1]) - f.mx) < Math.abs(T(f, a[1]) - f.mx) ? b : a)); return { x: f.mx, y: f.my, lines: [`$${(s[2] / 1e9).toFixed(1)}bn of sales`, `In the quarter to ${longDate(s[0])}`, `Known from ${longDate(s[1])}`] }; }
      const r = weeks.reduce((p, q) => (Math.abs(T(f, q[0]) - f.mx) < Math.abs(T(f, p[0]) - f.mx) ? q : p)); return { x: T(f, r[0]), y: P(f, r[1]), lines: [`$${r[1].toFixed(2)}`, longDate(r[0])] };
    },
  };
}

// ------------------------------------------------------------------ 13. many futures

function futures(pro: boolean): Scene {
  const walk = draws(), row = STEPS + 1, RUN = 5, MOST = 260, Y = (f: Shot, v: number) => f.y1 - (Math.min(MOST, v) / MOST) * (f.y1 - f.y0), end = (i: number, vol: number) => worth(walk[i * row + STEPS], STEPS, vol), R = (f: Shot) => f.x1 - (f.small ? 60 : 130);
  const grown = (f: Shot) => Math.min(1, Math.max(0, (f.age - 1) / 4)), at = (i: number, s: number, vol: number) => { const a = Math.floor(s), b = Math.min(STEPS, a + 1); return worth(walk[i * row + a] + (walk[i * row + b] - walk[i * row + a]) * (s - a), s, vol); };
  return {
    live: true, key: `${PATHS} made-up futures of one made-up company, worth $100 today, over three years.`,
    knob: { label: pro ? "Asset volatility, a year" : "How jumpy the company is", min: 0.1, max: 0.8, step: 0.01, start: 0.35, say: (v) => (pro ? `${Math.round(v * 100)}%` : v < 0.25 ? "calm" : v < 0.45 ? "ordinary" : v < 0.62 ? "jumpy" : "wild") },
    place(put, f) {
      const t = grown(f), head = t * STEPS, bins = new Map<number, number>();
      for (let i = 0; i < PATHS; i++) {
        const bad = end(i, f.v) < OWED;
        for (let k = 0; k < RUN; k++) { const s = (((k + (i * 0.618) % 1) / RUN + (f.calm ? 0 : f.age * 0.05)) % 1) * head, v = at(i, s, f.v); put(f.x0 + (s / STEPS) * (R(f) - f.x0), Y(f, v), 2, t < 1 ? BLUE : bad ? HOT : ICE, v > MOST ? 0 : 0.75); }
        const y = Y(f, at(i, head, f.v)); if (t < 1) put(f.x0 + (head / STEPS) * (R(f) - f.x0), y, 3, HI); else { const b = Math.round(y / 6), n = bins.get(b) ?? 0; bins.set(b, n + 1); put(R(f) + 10 + n * 4.5, b * 6, 3, bad ? HOT : ICE); }
      }
    },
    draw(f) {
      const { g } = f, ends = Array.from({ length: PATHS }, (_, i) => end(i, f.v)), bad = ends.filter((v) => v < OWED).length, over = ends.filter((v) => v > MOST).length, head = grown(f) * STEPS, ink = g.globalAlpha;
      g.save(); g.beginPath(); g.rect(f.x0, f.y0, f.x1 - f.x0, f.y1 - f.y0); g.clip(); g.lineWidth = 1;
      for (const sunk of [false, true]) { g.strokeStyle = sunk ? "#ff8a4a" : "#338ced"; g.globalAlpha = ink * (sunk ? 0.42 : 0.3); for (let i = 0; i < PATHS; i++) { if ((ends[i] < OWED && head === STEPS) !== sunk) continue; g.beginPath(); g.moveTo(f.x0, Y(f, 100)); for (let s = 1; s <= Math.ceil(head); s++) { const q = Math.min(s, head); g.lineTo(f.x0 + (q / STEPS) * (R(f) - f.x0), f.y1 - (at(i, q, f.v) / MOST) * (f.y1 - f.y0)); } g.stroke(); } }
      g.restore(); if (over && head === STEPS) text(g, `${over} above $${MOST}`, f.x1, f.y0 - 12, { size: 11.5, align: "right" });
      for (const v of [0, 100, 200]) text(g, `$${v}`, f.x0 - 8, Y(f, v), { size: 11, align: "right" });
      line(g, f.x0, Y(f, OWED), f.x1, Y(f, OWED), "#ff8a4a", [4, 3]); text(g, `what it owes: $${OWED}`, f.x0 + 6, Y(f, OWED) + 13, { size: 12.5, color: hot, back: true }); text(g, "today", f.x0, f.y1 + 16, { size: 11 }); text(g, "in three years", R(f), f.y1 + 16, { size: 11, align: "right" });
      text(g, `${bad} of ${PATHS} end below what it owes`, f.x0, f.y0 - 18, { size: f.small ? 15 : 20, weight: 600, color: white, back: true });
    },
  };
}

// ------------------------------------------------------------------ 14. a buyout

function buyout(): Scene {
  const all = deals(), TOP = 6, BINS = 24, pile = (f: Shot) => (f.small ? Math.min(9, (down(f, 0.36) - f.y0) / 10) : Math.min((f.x1 - f.x0) * 0.028, (f.y1 - f.y0) / 14)), split = (f: Shot) => (f.small ? f.x0 : f.x0 + pile(f) * 10 + 54), low = (f: Shot) => (f.small ? down(f, 0.96) : f.y1 - 10);
  const X = (f: Shot, m: number) => split(f) + (Math.min(TOP, m) / TOP) * (f.x1 - split(f));
  return {
    key: "Left: each dot is $1 of the price. Right: each dot is one possible future, placed by what the buyer gets back for each $1 of their own. A made-up company.",
    knob: { label: "Share of the price that is borrowed", min: 0, max: 0.8, step: 0.05, start: 0.5, say: (v) => `${Math.round(v * 100)}%` },
    place(put, f) {
      const s = pile(f), lent = Math.round(f.v * 100), y1 = f.small ? down(f, 0.36) : (f.y0 + f.y1) / 2 + s * 5; for (let i = 0; i < 100; i++) put(f.x0 + (i % 10) * s + s / 2, y1 - Math.floor(i / 10) * s, i < lent ? Math.max(2, s * 0.24) : Math.max(2.6, s * 0.4), i < lent ? GREY : ICE);
      const bins = new Array<number>(BINS).fill(0), w = (f.x1 - split(f)) / BINS, cols = Math.max(1, Math.floor(w / 5)); for (const m of all.map((a) => back(f.v, a)).sort((a, b) => a - b)) { const b = Math.min(BINS - 1, Math.floor((m / TOP) * BINS)), n = bins[b]++; put(split(f) + b * w + 2.5 + (n % cols) * 5, low(f) - 4 - Math.floor(n / cols) * 5, 3, m < 1 ? EMBER : ICE, 0.95); }
    },
    draw(f) {
      const { g } = f, s = pile(f), m = all.map((a) => back(f.v, a)), lost = Math.round((m.filter((x) => x < 1).length / m.length) * 100), gone = Math.round((m.filter((x) => x < 0.01).length / m.length) * 100), lent = Math.round(f.v * 100);
      if (!f.small) { const x = f.x0, y = (f.y0 + f.y1) / 2 - s * 4.5; text(g, "Price paid: $100", x, y - 26, { size: 15, weight: 600, color: white }); text(g, `$${100 - lent} is the buyer's own`, x, y + s * 9.5 + 18, { size: 13, color: ice }); text(g, `$${lent} is borrowed`, x, y + s * 9.5 + 37, { size: 13 }); }
      line(g, split(f), low(f), f.x1, low(f), "#39424a"); line(g, X(f, 1), f.y0 + (f.small ? (f.y1 - f.y0) * 0.44 : 34), X(f, 1), low(f), "#ff8a4a", [4, 3]); for (let i = 0; i <= TOP; i += f.small ? 2 : 1) text(g, i === TOP ? `$${i}+` : `$${i}`, X(f, i), low(f) + 14, { size: 11, align: i === TOP ? "right" : "center" });
      const x = f.small ? f.x0 + s * 10 + 18 : split(f), y = f.small ? f.y0 + 6 : f.y0 - 18; text(g, f.small ? `Typical: $${median(m).toFixed(1)} back for $1` : `A typical future returns $${median(m).toFixed(1)} for each $1`, x, y, { size: f.small ? 13 : 20, weight: 600, color: white, back: true }); text(g, f.small ? `${lost} in 100 lose money` : `${lost} in 100 lose money, ${gone} in 100 lose all of it`, x, y + (f.small ? 20 : 25), { size: f.small ? 12.5 : 14, color: hot, back: true });
    },
  };
}

// ------------------------------------------------------------------ 15. bad days

function risk(d: Facts, pro: boolean): Scene {
  const days = d.file.days.map(([day, v]) => ({ day, v })).sort((a, b) => a.v - b.v), sorted = days.map((q) => q.v), EDGE = 0.055, BINS = 44, bin = (v: number) => Math.max(0, Math.min(BINS - 1, Math.floor(((v + EDGE) / (2 * EDGE)) * BINS))), full = new Array<number>(BINS).fill(0); for (const v of sorted) full[bin(v)]++;
  const tall = Math.max(...full), slot = (f: Shot) => (f.x1 - f.x0) / BINS, cols = (f: Shot) => Math.max(1, Math.floor(slot(f) / 4)), X = (f: Shot, v: number) => across(f, (Math.max(-EDGE, Math.min(EDGE, v)) + EDGE) / (2 * EDGE)), rowH = (f: Shot) => Math.min(6, (f.y1 - f.y0 - 40) / Math.ceil(tall / cols(f)));
  const sure = (v: number) => v / 100;
  return {
    key: "Each grain is one trading day for US shares since January 2019, placed by how much they rose or fell. Real days.",
    knob: { label: pro ? "Confidence" : "Set aside the worst", min: 90, max: 99.5, step: 0.5, start: 95, say: (v) => (pro ? `${v}%` : `${(100 - v).toFixed(v % 1 ? 1 : 0)} days in every 100`) },
    place(put, f) { const n = tail(sorted, sure(f.v)).n, seen = new Array<number>(BINS).fill(0), c = cols(f), h = rowH(f), q = Math.max(1.3, Math.min(2.6, h * 0.6)); days.forEach((r, i) => { const b = bin(r.v), k = seen[b]++; put(f.x0 + b * slot(f) + 2 + (k % c) * 4, f.y1 - 3 - Math.floor(k / c) * h, q, i < n ? EMBER : r.v >= 0 ? ICE : BLUE, i < n ? 1 : 0.8); }); },
    draw(f) {
      const { g } = f, t = tail(sorted, sure(f.v)), x = X(f, -t.line); line(g, f.x0, f.y1, f.x1, f.y1, "#39424a"); line(g, x, f.y0 + 52, x, f.y1, "#ff8a4a", [4, 3]); for (const v of [-0.05, -0.025, 0, 0.025, 0.05]) text(g, v ? `${v > 0 ? "+" : "−"}${Math.abs(v * 100)}%` : "0", X(f, v), f.y1 + 15, { size: 11, align: "center" });
      const odds = Math.round(1 / (1 - sure(f.v))); text(g, f.small ? `1 day in ${odds}: down ${(t.line * 100).toFixed(1)}% or more` : `One day in ${odds} fell ${(t.line * 100).toFixed(1)}% or more`, f.x0, f.y0 - 18, { size: f.small ? 14 : 20, weight: 600, color: white, back: true });
      text(g, `on $100,000 that is $${count(Math.round((t.line * 1e5) / 100) * 100)}; those days averaged $${count(Math.round((t.mean * 1e5) / 100) * 100)}`, f.x0, f.y0 + 7, { size: f.small ? 11.5 : 14, color: hot, back: true });
      const w = days[0]; text(g, f.small ? `worst: −${Math.abs(w.v * 100).toFixed(1)}%` : `worst: −${Math.abs(w.v * 100).toFixed(1)}% on ${longDate(w.day)}`, f.x0, f.y1 - 34, { size: 11.5, back: true });
    },
    tip(f) { const b = Math.floor((f.mx - f.x0) / slot(f)); if (b < 0 || b >= BINS || !full[b] || f.my < f.y1 - Math.ceil(full[b] / cols(f)) * rowH(f) - 14) return null; const lo = -EDGE + (b / BINS) * 2 * EDGE, say = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(2)}%`; return { x: f.mx, y: f.my, lines: [`${count(full[b])} days`, b === 0 ? `${say(lo + (2 * EDGE) / BINS)} or worse` : b === BINS - 1 ? `${say(lo)} or better` : `between ${say(lo)} and ${say(lo + (2 * EDGE) / BINS)}`] }; },
  };
}

// ------------------------------------------------------------------ 16. the map

function map(d: Facts): Scene {
  const rows = d.file.stars.rows, group = rows.map((r) => (r[5] === -1 ? SHARE : r[5] === -2 ? LOAN : groupOf(r[5]))), size = rows.map((r, i) => (r[5] < 0 ? 2 : Math.max(1.7, 7 * (i + 3) ** -0.32))), at = new Float32Array(rows.length * 3);
  const mid = [0, 1, 2].map((k) => median(rows.map((r) => Number(r[k]) / 32000)));
  const eye = (f: Shot) => matrix({ yaw: f.yaw + (f.calm ? 0 : f.age * 0.09), pitch: f.pitch, dist: f.small ? 1.5 : 1.12, x: mid[0], y: mid[1], z: mid[2] }, f.w, f.h);
  return {
    live: true, turn: true, key: `The ${count(rows.length)} largest of ${count(d.file.stars.all)} companies and private assets. Two dots are close when the same managers own both. Drag to turn it.`,
    place(put, f) { const m = eye(f); rows.forEach((r, i) => { const [x, y, z] = project(m, r[0] / 32000, r[1] / 32000, r[2] / 32000, f.w, f.h); at[i * 3] = x; at[i * 3 + 1] = y; at[i * 3 + 2] = z; const near = Math.max(0.25, Math.min(1.7, 1.12 / z)); put(x, y, Math.max(1.5, size[i] * near), GROUP[group[i]], Math.min(1, 0.25 + 0.6 * near ** 2)); }); },
    draw(f) {
      const { g } = f, used: [number, number][] = []; for (let i = 0; i < 60 && used.length < (f.small ? 6 : 14); i++) { const x = at[i * 3], y = at[i * 3 + 1]; if (used.some(([a, b]) => Math.abs(a - x) < 110 && Math.abs(b - y) < 20) || x < 10 || x > f.w - 90) continue; used.push([x, y]); text(g, plain(rows[i][3]), x + 9, y, { size: 12.5, weight: 600, color: INK.ink, back: true }); }
      if (!f.small) GROUPS.forEach((q, i) => { if (i === 8) return; const k = i > 8 ? i - 1 : i, x = f.x0 - 34, y = f.h - 18 - (9 - k) * 17; g.fillStyle = q.color; g.fillRect(x, y - 3, 6, 6); text(g, q.name, x + 14, y, { size: 11.5 }); });
    },
    tip(f) { let best = 11, k = -1; for (let i = 0; i < rows.length; i++) { const q = Math.hypot(at[i * 3] - f.mx, at[i * 3 + 1] - f.my); if (q < best) { best = q; k = i; } } if (k < 0) return null; const r = rows[k]; return { x: f.mx, y: f.my, lines: [r[4] ? `${r[3]} (${r[4]})` : r[3], GROUPS[group[k]].name, `${count(r[6])} holder${r[6] === 1 ? "" : "s"}`] }; },
  };
}

// ------------------------------------------------------------------ 17. driving it

const PARTS: { n: string; what: string; box: [number, number, number, number] }[] = [
  { n: "Desks", what: "ready-made screens, one key each", box: [0, 0, 0.7, 0.1] }, { n: "Search", what: "press / and type a name", box: [0.72, 0, 0.28, 0.1] }, { n: "The clock", what: "drag it to any day", box: [0, 0.14, 1, 0.12] },
  { n: "A panel", what: "one command, one screen", box: [0, 0.3, 0.56, 0.58] }, { n: "Another panel", what: "click anything to open it here", box: [0.58, 0.3, 0.42, 0.27] }, { n: "And another", what: "drag the edges, move them, save the layout", box: [0.58, 0.61, 0.42, 0.27] }, { n: "The tape", what: "what was filed last", box: [0, 0.92, 1, 0.08] },
];
function screen(): Scene {
  const at = (f: Shot, b: [number, number, number, number]) => ({ x: across(f, b[0]), y: down(f, b[1]), w: (f.x1 - f.x0) * b[2], h: (f.y1 - f.y0) * b[3] });
  return {
    key: "The parts of the terminal.",
    place(put, f) {
      const gap = 8; for (const p of PARTS) { const { x, y, w, h } = at(f, p.box); for (let i = 0; i <= w; i += gap) { put(x + i, y, 2, ICE, 0.9); put(x + i, y + h, 1.5, BLUE, 0.6); } for (let j = gap; j < h; j += gap) { put(x, y + j, 1.5, BLUE, 0.6); put(x + w, y + j, 1.5, BLUE, 0.6); } }
      const c = at(f, PARTS[2].box); for (let i = 0; i < 90; i++) put(c.x + 10 + (i / 89) * (c.w - 20), c.y + c.h - 8 - Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) * (c.h * 0.3), 2, i > 66 ? HI : GREY, 0.9);
      const m = at(f, PARTS[3].box); for (let i = 0; i < 110; i++) { const t = i / 109, y = 0.9 - 0.55 * t ** 1.4 - 0.06 * Math.sin(t * 19); put(m.x + 14 + t * (m.w - 28), m.y + m.h * Math.min(0.92, y + 0.02), 2.2, HI, 0.9); put(m.x + 14 + t * (m.w - 28), m.y + m.h * Math.min(0.95, y + 0.07), 1.5, BLUE, 0.5); }
    },
    draw(f) { for (const p of PARTS) { const { x, y, w, h } = at(f, p.box), flat = h < 60; text(f.g, p.n, x + 12, flat ? y + h / 2 : y + 20, { size: f.small ? 11.5 : 14, weight: 600, color: white, back: true }); if (f.small) continue; const a = f.g.measureText(p.n).width, long = f.g.measureText(p.what).width; if (flat) { if (a + long + 40 < w) text(f.g, p.what, x + 24 + a, y + h / 2, { size: 12.5, back: true }); } else text(f.g, p.what, x + 12, y + 39, { size: 12.5, back: true }); } },
  };
}

// ------------------------------------------------------------------ 18. the end

function mark(): Scene {
  const BARS: [number, number][] = [[0, 18], [6, 11], [11, 14]], at: [number, number, number][] = []; for (const [k, [y, w]] of BARS.entries()) for (let a = 0; a < w * 4; a++) for (let b = 0; b < 12; b++) at.push([a / 4, y + b / 4, k]);
  return {
    live: true, key: "The mark: three steps of a price ladder.",
    place(put, f) { const s = Math.min((f.x1 - f.x0) / 18, (f.y1 - f.y0) / 14) * 0.72, x0 = (f.x0 + f.x1) / 2 - s * 9, y0 = (f.y0 + f.y1) / 2 - s * 7; for (const [x, y, k] of at) { const wave = f.calm ? 0.5 : 0.5 + 0.5 * Math.sin(x * 0.7 + y * 0.35 - f.age * 1.5); put(x0 + (x + 0.12) * s, y0 + (y + 0.12) * s, 1.8 + wave * 1.1, k === 0 ? HI : ICE, 0.4 + 0.6 * wave); } },
  };
}
