// SHOCK: which borrowers would have to fail to break the funds that lend to them?
// The set comes from a search that also proves nothing smaller will do. The losses are arithmetic on filed figures;
// only the forced selling that follows is a model, and it is drawn and labelled apart.
import { useEffect, useMemo, useRef, useState } from "react";
import { took, useScreen } from "../state";
import { nameOf } from "../directory";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { Plot, type Line } from "../viz/Plot";
import { clip, FONT, INK, useBox, useDraw } from "../viz/canvas";
import { Slide, type Common } from "../listed/parts";
import { shockText, type Shock } from "../commands";
import { count, edgar, longDate, money, pct, SERIES, str } from "../format";
import type { Row } from "../db";
import { Engine, type Book, type Spread } from "./engine";
import type { Ask, Reply } from "./worker";
import { Ring } from "./Ring";
import wasm from "./shock.wasm?url";
import { plate } from "../viz/light";

type Fund = { name: string; assets: number; equity: number; debt: number; from: string; asOf: string; filed: string; url: string | null };
export type World = { book: Book; funds: Fund[]; names: string[]; label: string[]; total: Float64Array; held: Uint16Array; order: number[]; missing: Fund[]; at: Map<string, number> };

const small = new Set(["of", "the", "and", "for", "at", "in", "on", "de", "new", "one", "two", "sub", "us", "tax", "oil", "gas", "ice", "sun", "car", "pet", "red", "big", "air", "sky", "art", "bay", "jet", "key", "max", "box", "lab", "pop", "hub", "bee", "fox", "top", "pro", "eye", "way", "sea", "ivy", "arc", "owl", "oak", "era", "ave", "vet", "pre", "run", "win", "day", "now", "old", "web", "add", "bar", "mix", "elk", "boy", "bus", "use", "pen", "leg", "pay", "own", "per", "tru", "you", "hey", "yes", "dog", "gem", "pam", "leo", "ben", "joe", "jam", "kid", "lot", "glo", "egg", "fly", "pat", "rex", "put", "ark", "oda", "evo", "neo", "six", "sho", "don", "van", "ram", "eau", "joy", "pug", "cup", "ken", "jon", "sam", "deb", "fry", "foy", "lew", "eve", "cox", "mac", "may", "let", "spa", "pty", "com", "go", "as", "an", "to", "by", "all", "out", "off"]);
const title = (key: string) => {
  const known = nameOf(`loan:${key}`);
  return known !== `loan:${key}` ? known : key.split(" ").map((w) => (w.length <= 3 && !small.has(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ");
};
const fundOf = (r: Row): Fund => ({ name: str(r.name), assets: Number(r.assets ?? 0), equity: Number(r.assets ?? 0) - Number(r.liabs ?? 0), debt: Number(r.debt ?? 0), from: str(r.debt_from), asOf: str(r.as_of), filed: str(r.known_since), url: edgar(r.cik, r.accession) });

function build(lenders: Row[], holdings: Row[]): World {
  const kept = lenders.filter((r) => r.kept), funds = kept.map(fundOf), row = new Map(kept.map((r, i) => [Number(r.cik), i]));
  const names = [...new Set(holdings.map((h) => str(h.borrower)))].sort(), at = new Map(names.map((x, j) => [x, j]));
  const total = new Float64Array(names.length), held = new Uint16Array(names.length);
  for (const h of holdings) { const j = at.get(str(h.borrower))!; total[j] += Number(h.value); held[j]++; }
  const f64 = (f: (x: Fund) => number) => Float64Array.from(funds, f);
  const book: Book = {
    funds: funds.length, names: names.length, assets: f64((f) => f.assets), equity: f64((f) => f.equity), debt: f64((f) => f.debt),
    fund: Uint32Array.from(holdings, (h) => row.get(Number(h.cik))!), name: Uint32Array.from(holdings, (h) => at.get(str(h.borrower))!), dollars: Float64Array.from(holdings, (h) => Number(h.value)),
  };
  const cover = (f: Fund) => (f.debt ? f.equity / f.debt : Infinity);
  return { book, funds, names, label: names.map(title), total, held, at, order: funds.map((_, i) => i).sort((a, b) => cover(funds[a]) - cover(funds[b])), missing: lenders.filter((r) => !r.kept).map(fundOf) };
}

/** The best match for a typed name: exact, then the start of the name, then the start of a word, then the most widely lent to. */
function match(w: World, typed: string, limit: number): number[] {
  const q = typed.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), out: [number, number][] = [];
  if (!q) return [];
  w.names.forEach((n, j) => { const s = n === q ? 0 : n.startsWith(q) ? 1 : ` ${n}`.includes(` ${q}`) ? 2 : -1; if (s >= 0) out.push([s, j]); });
  return out.sort((a, b) => a[0] - b[0] || w.total[b[1]] - w.total[a[1]]).slice(0, limit).map((x) => x[1]);
}

type Hunt = { key: string; set: number[]; lower: number; cases: number; done: boolean; impossible: boolean; resting: boolean; ms: number; trail: [number, number, number][]; verdict?: { ok: boolean; cases: number; why?: string; ms: number }; error?: string };

/** The search runs in its own worker and reports as it goes. A new question replaces the old one. */
function useHunt(world: World | null, on: boolean, k: number, left: number, seconds: number): Hunt | null {
  const [hunt, setHunt] = useState<Hunt | null>(null), worker = useRef<Worker | null>(null), id = useRef(0);
  useEffect(() => () => { worker.current?.terminate(); worker.current = null; }, []);
  const key = `${k} ${left}`;
  useEffect(() => {
    const mine = ++id.current;
    if (!world?.funds.length || !on) return;
    const wait = setTimeout(() => {
      const w = (worker.current ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));
      w.onmessage = (m: MessageEvent<Reply>) => {
        const r = m.data;
        if (r.id !== id.current) return;
        setHunt((was) => {
          const old = was?.key === key && was.trail.length ? was : null;
          if ("error" in r) return { key, set: [], lower: 0, cases: 0, done: true, impossible: false, resting: false, ms: 0, trail: [], error: r.error };
          if ("verdict" in r) return old && { ...old, verdict: { ...r.verdict, ms: r.ms } };
          const f = r.found, again = old && r.ms >= old.ms ? old.trail : [];
          return { key, set: f.set, lower: f.lower, cases: f.cases, done: f.done, impossible: f.impossible, resting: r.resting, ms: r.ms, trail: [...again, [r.ms / 1000, f.set.length, f.lower]] };
        });
      };
      w.onerror = (e) => setHunt({ key, set: [], lower: 0, cases: 0, done: true, impossible: false, resting: false, ms: 0, trail: [], error: e.message || "the search could not start" });
      w.postMessage({ id: mine, book: world.book, recovery: left, k, seconds } satisfies Ask);
    }, 150);
    return () => clearTimeout(wait);
  }, [world, on, key, seconds]);
  return hunt?.key === key ? hunt : null;
}

let compiled: Promise<WebAssembly.Module> | null = null;
function useEngine(book: Book | undefined): { engine: Engine | null; error: string } {
  const [s, set] = useState<{ book?: Book; engine: Engine | null; error: string }>({ engine: null, error: "" });
  useEffect(() => {
    if (!book?.funds) return;
    let live = true;
    compiled ??= fetch(wasm).then((r) => r.arrayBuffer()).then((b) => WebAssembly.compile(b));
    compiled.then((m) => Engine.start(m, book)).then((engine) => live && set({ book, engine, error: "" }), (e) => { compiled = null; if (live) set({ book, engine: null, error: String(e) }); });
    return () => { live = false; };
  }, [book]);
  return s.book === book ? s : { engine: null, error: "" };
}

const secs = (ms: number) => (ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${(ms / 1000).toFixed(ms < 1e4 ? 1 : 0)} s`);
export const cover = (equity: number, debt: number) => (debt > 0 ? 1 + equity / debt : Infinity);
export const coverText = (c: number) => (c === Infinity ? "no debt" : c > 9.995 ? "over 1,000%" : pct(c, Math.abs(c - 1.5) < 0.05 ? 1 : 0));

export function ShockScreen({ day, open, setMeta, self, cmd }: Common & { cmd: Shock }) {
  const lend = useScreen("lenders", ["lender"], { day }), hold = useScreen("holdings", ["lender", "position"], { day });
  const world = useMemo(() => (lend?.frame && hold?.frame && lend.day === hold.day ? build(lend.frame.rows(), hold.frame.rows()) : null), [lend?.frame, hold?.frame]);
  const { engine, error } = useEngine(world?.book);
  const [typed, setTyped] = useState(""), [picked, setPicked] = useState<Pick | null>(null), [seconds, setSeconds] = useState(30), [list, setList] = useState(false);
  const own = cmd.names.length > 0;
  const hunt = useHunt(world, !own, cmd.k, cmd.left, seconds);
  const shown = useRef<number[]>([]);                            // the last set found stays up while a new question is being answered
  const { set, unknown } = useMemo(() => {
    if (!world) return { set: [] as number[], unknown: [] as string[] };
    if (!own) return { set: hunt ? hunt.set : shown.current.filter((j) => j < world.names.length), unknown: [] };
    const hit = cmd.names.map((x) => match(world, x, 1)[0]);
    return { set: [...new Set(hit.filter((j) => j !== undefined))], unknown: cmd.names.filter((_, i) => hit[i] === undefined) };
  }, [world, own, hunt?.set, cmd.names.join("+")]);
  useEffect(() => { if (hunt) shown.current = hunt.set; }, [hunt?.set]);
  useEffect(() => { shown.current = []; setPicked(null); }, [world]);

  const out = useMemo<Spread | null>(() => {
    if (!engine || !world) return null;
    const keep = new Float64Array(world.names.length).fill(1);
    for (const j of set) keep[j] = cmd.left;
    return engine.spread(keep, -Math.log(1 - cmd.impact));
  }, [engine, world, set, cmd.left, cmd.impact]);
  useEffect(() => setMeta(world?.funds.length && lend ? `${world.funds.length} funds · ${count(world.names.length)} borrowers · ${took(lend.ms)}` : ""), [world, lend, setMeta]);

  const put = (p: Partial<Shock>) => self(shockText({ ...cmd, ...p }));
  const choose = (s: number[]) => { if (s.length) put({ names: s.map((j) => world!.names[j]) }); else put({ names: [] }); };
  const err = lend?.error ?? hold?.error ?? error;
  const trail = useMemo<Line[]>(() => {
    const t = hunt?.trail ?? [], x = [0, ...t.map((p) => p[0])];
    return [{ id: "found", label: "smallest found", color: SERIES[0], x, y: [NaN, ...t.map((p) => p[1])], step: true }, { id: "proven", label: "proven minimum", color: SERIES[1], x, y: [0, ...t.map((p) => p[2])], step: true }];
  }, [hunt?.trail]);
  const spread = useMemo<Line[]>(() => {
    // The last rounds creep towards the answer, so the line stops where it is within a thousandth of it.
    const all = (out?.rounds ?? []).map((r) => r.lost), end = all[all.length - 1] ?? 0, y = all.slice(0, all.findIndex((v) => v >= end * 0.999) + 1), x = y.map((_, i) => i);
    if (y.length === 1) { x.push(1); y.push(y[0]); }
    return [{ id: "lost", label: "lost by all funds", color: SERIES[1], x, y, step: true, area: true }];
  }, [out]);

  if (err) return <div className="empty"><b>This did not load.</b><br />{err}</div>;
  if (!world) return <div className="empty">Reading every fund's loans…</div>;
  if (!world.funds.length) return <div className="empty">No lending fund had a readable loan list public by {longDate(day)}. The first are from November 2022.</div>;
  const first = out?.rounds[0], last = out?.rounds[out.rounds.length - 1], v = hunt?.verdict, plural = (n: number, s: string) => `${count(n)} ${s}${n === 1 ? "" : "s"}`;
  const sizeAll = world.funds.reduce((a, f) => a + f.assets, 0), sizeOut = world.missing.reduce((a, f) => a + f.assets, 0);
  const verdict = hunt?.error ? "stopped" : !hunt ? "…" : hunt.impossible ? "none" : hunt.lower === hunt.set.length ? String(hunt.set.length) : `${hunt.lower} to ${hunt.set.length}`;
  const standing = hunt?.error ? hunt.error : !hunt ? "searching" : hunt.impossible ? "all failing would not do it" : hunt.lower === hunt.set.length ? "exact" : hunt.resting ? "paused" : "closing in";
  return (
    <>
      <Note><b>{own ? "What happens to the funds that lend to these borrowers if they all fail." : `The fewest borrowers whose failure would push ${cmd.k} lending fund${cmd.k > 1 ? "s" : ""} under 150% coverage, with a proof that no smaller set can.`}</b>{" "}
        Coverage is assets against debt. The search and its proof use filed figures only: no selling, no guesses. The proof splits every possibility into cases, and separate code re-adds each one here in your browser.
        What comes after is a model. Below 150% the law stops a fund borrowing more or paying dividends; it does not make it sell. We assume it sells an equal share of every loan until it is back at 150%, and that selling lowers the price for everyone. How far is your slider, not an estimate.
        This is a stress test, not a forecast, and says nothing about whether any borrower is in trouble. Borrowers are matched by name, so one filed under two spellings counts as two. Some funds are held to 200%, not 150%.
        {world.missing.length > 0 && <> Left out, because the loans we could read do not add up to their assets: {world.missing.length} funds with {money(sizeOut)}, among them {world.missing.slice(0, 8).map((f) => f.name).join(", ")}.</>}</Note>
      <div className="seg shock">
        {own ? <button className="btn" onClick={() => put({ names: [] })}>FIND THE FEWEST</button>
          : <span className="step">Break <button aria-label="One fund fewer" disabled={cmd.k <= 1} onClick={() => put({ k: cmd.k - 1 })}>−</button><b>{cmd.k}</b><button aria-label="One fund more" disabled={cmd.k >= Math.min(60, world.funds.length)} onClick={() => put({ k: cmd.k + 1 })}>+</button> fund{cmd.k > 1 ? "s" : ""}</span>}
        <Slide label="A failed loan is worth" value={cmd.left} min={0} max={0.9} step={0.05} fmt={(x) => pct(x)} onChange={(x) => put({ left: x })} />
        <Slide label="Price fall if every fund sells all of it" value={cmd.impact} min={0} max={0.9} step={0.05} fmt={(x) => pct(x)} onChange={(x) => put({ impact: x })} />
        <form onSubmit={(e) => { e.preventDefault(); const j = match(world, typed, 1)[0]; if (j !== undefined) { choose([...new Set([...set, j])]); setTyped(""); } }}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} list="shock-names" placeholder="+ fail another borrower" aria-label="Fail another borrower" />
          <datalist id="shock-names">{match(world, typed, 12).map((j) => <option key={j} value={world.names[j]}>{`${money(world.total[j])} · ${plural(world.held[j], "fund")}`}</option>)}</datalist>
        </form>
        {!own && hunt?.resting && <button className="btn" onClick={() => setSeconds(seconds * 4)}>SEARCH LONGER</button>}
        {unknown.length > 0 && <span className="bad">Not lent to by these funds: {unknown.join(", ")}</span>}
      </div>
      <div className="tele">
        {own ? <Cell big k="Borrowers failing" v={count(set.length)} note={money(set.reduce((a, j) => a + world.total[j], 0))} /> : <Cell big k={`Fewest failures that break ${plural(cmd.k, "fund")}`} v={verdict} note={standing} />}
        {!own && <Cell k="Cases searched" v={hunt ? count(hunt.cases) : "…"} note={hunt ? secs(hunt.ms) : ""} />}
        {!own && !hunt?.impossible && <Cell k="Proof, checked by separate code" v={v ? (v.ok ? `✓ at least ${hunt!.lower}` : "✕ refused") : hunt && (hunt.done || hunt.resting) ? "checking" : "waiting"} note={v ? (v.ok ? `${plural(v.cases, "case")} in ${secs(v.ms)}` : v.why) : ""} />}
        <Cell k="Funds under 150%" v={first ? String(first.breached) : "…"} note={first && last ? `${last.breached} after selling` : ""} />
        <Cell k="Lost by the funds" v={first ? money(first.lost) : "…"} note={last ? `${money(last.lost)} after selling` : ""} />
        <Cell k="Covered here" v={`${world.funds.length} funds`} note={`${money(sizeAll)} of ${money(sizeAll + sizeOut)}`} />
      </div>
      <div className="shocks">
        <div className="flowbox">
          <div className="turn">{(["Ring", "List"] as const).map((k) => <button key={k} aria-pressed={(k === "List") === list} onClick={() => setList(k === "List")}>{k}</button>)}</div>
          {list ? <Flow world={world} set={set} out={out} left={cmd.left} picked={picked} onPick={setPicked} /> : <Ring world={world} set={set} out={out} left={cmd.left} picked={picked} onPick={setPicked} />}
          <Legend /></div>
        <aside>
          {!own && <Plot lines={trail} fmt={(x) => (Number.isInteger(x) ? String(x) : "")} xFmt={(x) => `${+x.toFixed(2)}s`} title="Borrowers: found and proven" zero label="Smallest set found and proven minimum, by seconds searched" />}
          {out && !out.rounds[0].breached ? <div className="empty">No fund falls under 150%, so none has to sell.</div> : <Plot lines={spread} fmt={money} xFmt={(x) => (Number.isInteger(x) ? `${x}` : "")} title="Lost by all funds, by round of selling: our model" zero label="Dollars lost by all funds after each round of selling" />}
        </aside>
      </div>
      {picked && <Detail world={world} set={set} out={out} left={cmd.left} picked={picked} close={() => setPicked(null)} drop={(j) => { setPicked(null); choose(set.filter((x) => x !== j)); }} open={open} />}
    </>
  );
}

export type Pick = { fund: number } | { name: number };
type FlowProps = { world: World; set: number[]; out: Spread | null; left: number; picked: Pick | null; onPick: (p: Pick | null) => void };

/** Failed borrowers on the left, every fund on the right, and between them the dollars. Funds run from the thinnest cover to the thickest. */
function Flow({ world, set, out, left, picked, onPick }: FlowProps) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const { funds, order, label, total, book } = world, n = funds.length, TOP = 24;
  const rows = useMemo(() => { const y = new Int32Array(n); order.forEach((i, r) => { y[i] = r; }); return y; }, [order]);
  const { hits, lost } = useMemo(() => {
    const inSet = new Set(set), lost = new Float64Array(n), hits: { fund: number; name: number; usd: number }[] = [];
    for (let p = 0; p < book.dollars.length; p++) if (inSet.has(book.name[p])) { const usd = book.dollars[p] * (1 - left); lost[book.fund[p]] += usd; hits.push({ fund: book.fund[p], name: book.name[p], usd }); }
    return { hits, lost };
  }, [set, left, book]);

  const rh = Math.max(9, Math.min(17, (h - TOP - 4) / Math.max(1, n))), NW = Math.min(170, w * 0.2), GAP = Math.max(40, w * 0.17), FW = Math.min(200, w * 0.22);
  const fx = NW + 12 + GAP, px = fx + 10 + FW, pw = Math.max(20, w - px - 44), tall = n * rh;
  const nodes = useMemo(() => {                                  // heights follow dollars, but every name keeps room for its label
    const s = [...set].sort((a, b) => total[b] - total[a]), sum = s.reduce((a, j) => a + total[j], 0) || 1, least = Math.min(13, (tall - s.length * 2) / Math.max(1, s.length)), spare = Math.max(0, Math.min(tall, 520) - s.length * (least + 2));
    let y = TOP;
    return s.map((j) => { const hh = least + (spare * total[j]) / sum, o = { j, y, h: hh }; y += hh + 2; return o; });
  }, [set, total, tall]);
  const LO = 1, HI = 3, X = (c: number) => px + ((Math.max(LO, Math.min(HI, c)) - LO) / (HI - LO)) * pw;

  const over: Pick | null = !mouse ? null : mouse.x <= NW + 12 ? ((k) => (k ? { name: k.j } : null))(nodes.find((k) => mouse.y >= k.y && mouse.y < k.y + k.h + 2)) : mouse.x >= fx && mouse.y >= TOP && mouse.y < TOP + tall ? { fund: order[Math.floor((mouse.y - TOP) / rh)] } : null;
  const lit = over ?? picked, onFund = lit && "fund" in lit ? lit.fund : -1, onName = lit && "name" in lit ? lit.name : -1;

  useDraw(cv, w, h, (g) => {
    const fs = Math.max(8, Math.min(11, rh - 1)), small = `${fs}px ${FONT}`;
    // The scale: coverage from 100%, where a fund's debt equals its assets, to 300% and over.
    g.fillStyle = "#140a05"; g.fillRect(X(1), TOP, X(1.5) - X(1), tall);
    g.font = `11px ${FONT}`; g.textAlign = "center";
    for (const c of pw > 260 ? [1, 1.5, 2, 2.5, 3] : [1, 1.5, 3]) {
      const x = Math.round(X(c)) + 0.5;
      g.strokeStyle = c === 1.5 ? "#fff" : INK.line; g.beginPath(); g.moveTo(x, TOP - 3); g.lineTo(x, TOP + tall); g.stroke();
      g.fillStyle = c === 1.5 ? "#fff" : INK.low; g.fillText(c === 3 ? "300%+" : pct(c), x, 10);
    }
    g.textAlign = "left"; g.fillStyle = INK.low; g.fillText(clip(g, "FAILS", NW), 6, 10); g.fillText(clip(g, "FUND", FW), fx + 10, 10);

    // What each fund loses on each failed borrower.
    const widest = Math.max(1, ...hits.map((k) => k.usd)), place = new Map(nodes.map((k) => [k.j, k]));
    const used = new Map<number, number>();
    for (const k of [...hits].sort((a, b) => rows[a.fund] - rows[b.fund])) {
      const node = place.get(k.name)!, all = total[k.name] * (1 - left) || 1, from = used.get(k.name) ?? 0, part = k.usd / all;
      used.set(k.name, from + part);
      const y0 = node.y + (from + part / 2) * node.h, y1 = TOP + (rows[k.fund] + 0.5) * rh, on = onFund === k.fund || onName === k.name, broke = out?.when[k.fund] === 0;
      g.strokeStyle = on ? "#ffb274" : broke ? "#d65f1f" : "#74290c"; g.globalAlpha = lit ? (on ? 0.95 : 0.12) : broke ? 0.6 : 0.4;
      g.lineWidth = Math.max(0.6, Math.min(rh - 1, node.h * part, 9 * Math.sqrt(k.usd / widest)));
      g.beginPath(); g.moveTo(NW + 12, y0); g.bezierCurveTo(NW + 12 + GAP * 0.5, y0, fx - GAP * 0.5, y1, fx, y1); g.stroke();
    }
    g.globalAlpha = 1;
    for (const k of nodes) {
      const on = onName === k.j;
      g.fillStyle = on ? "#ffb274" : "#d65f1f"; g.fillRect(NW + 6, k.y, 5, Math.max(1, k.h));
      g.font = `${Math.max(8, Math.min(11, k.h - 1))}px ${FONT}`; g.textAlign = "right"; g.fillStyle = on ? INK.hi : INK.ink; g.fillText(clip(g, label[k.j], NW - 4), NW, k.y + k.h / 2);
    }

    order.forEach((i, r) => {
      const f = funds[i], y = TOP + (r + 0.5) * rh, on = onFund === i, when = out ? out.when[i] : -1;
      if (on) { g.fillStyle = "#12171b"; g.fillRect(fx, y - rh / 2, w - fx, rh); }
      if (when === 0) { g.fillStyle = "#d65f1f"; g.fillRect(fx + 1, y - 3, 6, 6); }
      else if (when > 0) { g.strokeStyle = "#d65f1f"; g.lineWidth = 1; g.strokeRect(fx + 1.5, y - 2.5, 5, 5); }
      g.font = small; g.textAlign = "left"; g.fillStyle = when >= 0 || on ? INK.hi : lost[i] > 0 ? INK.mid : INK.low;
      g.fillText(clip(g, f.name, FW - 8), fx + 12, y + 0.5);
      const a = cover(f.equity, f.debt), b = cover(f.equity - lost[i], f.debt), c = out ? cover(out.equity[i], f.debt) : b;
      const bar = (x0: number, x1: number, colour: string, t: number) => { if (Math.abs(x0 - x1) < 0.5) return; g.fillStyle = colour; g.fillRect(Math.min(x0, x1), y - t / 2, Math.abs(x0 - x1), t); };
      bar(X(b), X(a), "#d65f1f", Math.max(2, rh * 0.32));
      bar(X(c), X(b), "#8a4a24", Math.max(1, rh * 0.16));
      g.fillStyle = "#000"; g.beginPath(); g.arc(X(a), y, 4, 0, 7); g.fill();
      g.fillStyle = "#5cb6f0"; g.beginPath(); g.arc(X(a), y, 3, 0, 7); g.fill();
      if (pw > 200 && (when >= 0 || on)) { const short = (x: number) => coverText(x).replace("over 1,000%", "10×+"); g.fillStyle = INK.ink; g.textAlign = "right"; g.fillText(when > 0 ? `${short(b).replace("%", "")}→${short(c)}` : short(b), w - 4, y + 0.5); }
    });

    if (!mouse || !over) return;
    const lines = "fund" in over ? (() => {
      const i = over.fund, f = funds[i], b = cover(f.equity - lost[i], f.debt), c = out ? cover(out.equity[i], f.debt) : b;
      return [f.name, `${money(f.assets)} assets, ${money(f.debt)} debt at ${longDate(f.asOf)}`, `coverage ${coverText(cover(f.equity, f.debt))} as filed`, lost[i] > 0 ? `${coverText(b)} after losing ${money(lost[i])}` : "holds none of the failed borrowers",
        ...(out && c < b - 5e-4 ? [`${coverText(c)} once others sell${out.share[i] > 0 ? "" : ", without selling itself"}`] : []), ...(out && out.share[i] > 0 ? [`sells ${pct(out.share[i])} of its loans to get back to 150%`] : [])];
    })() : [label[over.name], `${money(total[over.name])} held by ${world.held[over.name]} fund${world.held[over.name] > 1 ? "s" : ""}`, "click for each of them"];
    g.font = `12px ${FONT}`; const tw = Math.max(...lines.map((t) => g.measureText(t).width)) + 16, th = lines.length * 15 + 8, tx = Math.max(2, Math.min(mouse.x + 14, w - tw - 4)), ty = Math.max(2, Math.min(mouse.y + 14, h - th - 4));
    plate(g, tx, ty, tw, th); g.lineWidth = 1;
    g.textAlign = "left"; lines.forEach((t, i) => { g.fillStyle = i ? INK.mid : INK.hi; g.fillText(t, tx + 8, ty + 12 + i * 15); });
  }, [world, nodes, hits, lost, out, onFund, onName, mouse?.x, mouse?.y, rh]);

  return (
    <div className="flow">
      <div className="viz pick" ref={box} style={{ minHeight: TOP + n * 9 + 4 }} role="img" aria-label="Failed borrowers, the funds that lent to them, and each fund's coverage before and after"
        onMouseMove={(e) => { const r = box.current!.getBoundingClientRect(); setMouse({ x: e.clientX - r.left, y: e.clientY - r.top }); }} onMouseLeave={() => setMouse(null)} onClick={() => onPick(over)}>
        <canvas ref={cv} />
      </div>
    </div>
  );
}

const Legend = () => (
  <div className="legend"><span><i style={{ background: "#5cb6f0", width: 7, height: 7, borderRadius: 4 }} />coverage as filed</span><span><i style={{ background: "#d65f1f" }} />lost to the failures: arithmetic</span><span><i style={{ background: "#8a4a24", height: 2 }} />lost to others selling: our model</span><span><i style={{ background: "#d65f1f", width: 7, height: 7 }} />under 150% at once</span><span><i style={{ border: "1px solid #d65f1f", width: 7, height: 7 }} />only after selling</span></div>
);

/** The rows behind one borrower or one fund. */
function Detail({ world, set, out, left, picked, close, drop, open }: { world: World; set: number[]; out: Spread | null; left: number; picked: Pick; close: () => void; drop: (j: number) => void; open: Common["open"] }) {
  const { book, funds, names, label, total } = world, byName = "name" in picked, id = byName ? picked.name : picked.fund, inSet = new Set(set);
  const rows: { at: number; usd: number }[] = [];
  for (let p = 0; p < book.dollars.length; p++) if (byName ? book.name[p] === id : book.fund[p] === id && inSet.has(book.name[p])) rows.push({ at: byName ? book.fund[p] : book.name[p], usd: book.dollars[p] });
  rows.sort((a, b) => b.usd - a.usd);
  const f = byName ? null : funds[id], known = byName && nameOf(`loan:${names[id]}`) !== `loan:${names[id]}`;
  const from = { ratio: "from its published coverage ratio", tag: "from its balance sheet", liabilities: "not stated, so everything it owes is counted" } as Record<string, string>;
  return (
    <div className="lvl shockd">
      <header><b>{byName ? label[id] : f!.name}</b>{" · "}
        {byName ? `${money(total[id])} across ${rows.length} fund${rows.length > 1 ? "s" : ""}` : <>{money(f!.debt)} debt, {from[f!.from] ?? ""} · filed {longDate(f!.filed)}{f!.url && <> · <a href={f!.url} target="_blank" rel="noreferrer">the filing</a></>}</>}
        <button onClick={close} aria-label="Close">✕</button>
        {byName && inSet.has(id) && set.length > 1 && <button onClick={() => drop(id)}>TAKE IT OUT</button>}
        {known && <button onClick={() => open(`BOOK loan:${names[id]}`)}>WHAT LENDERS SAY</button>}
      </header>
      {!rows.length && <p>It holds none of the failed borrowers{out && out.when[id] >= 0 ? ", and falls under 150% only because others sell" : ""}.</p>}
      {rows.map((r) => <div key={r.at}><span>{byName ? funds[r.at].name : label[r.at]}</span><span>{money(r.usd)} held</span><span>{money(r.usd * (1 - left))} lost</span><span>{pct((r.usd * (1 - left)) / (byName ? funds[r.at] : f!).equity, 1)} of its equity</span></div>)}
    </div>
  );
}
