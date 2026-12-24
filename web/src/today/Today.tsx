// TODAY: funds file late, and each on its own day. Given everything public by the clock, what should each fund's next filing say?
// The forecasts come from the Rust engine in today/. Its settings were frozen before it was scored; record.ts has the score.
import { orb, plate, veil } from "../viz/light";
import { useEffect, useMemo, useRef, useState } from "react";
import { set, took, useScreen } from "../state";
import { nameOf, suggest } from "../directory";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { clip, DAY, FONT, INK, iso, ms, niceTicks, timeTicks, useBox, useDraw } from "../viz/canvas";
import { Wait, type Common } from "../listed/parts";
import { count, edgar, longDate, money, pct, price, SERIES, sharePrice, signedPct, str } from "../format";
import type { Cmd } from "../commands";
import type { Frame, Row } from "../db";
import { pack, type Call, type Step } from "./engine";
import type { Ask, Reply } from "./worker";
import { SCORES, TEST_FROM, type Score } from "./record";

type Today = Extract<Cmd, { verb: "TODAY" }>;
const n = (v: unknown) => (v == null ? NaN : Number(v));
const plural = (k: number, s: string) => `${count(k)} ${s}${k === 1 ? "" : "s"}`;
/** A position counts as open if its last value is at most this many days older than the newest filing, and the holder has not filed since without it. */
const OPEN = 200;
const usd = (r: Row) => (n(r.value) * n(r.weight)) / (r.kind === "loan" ? 100 : 1);

type Mind = { frame: Frame; now: Call[]; past: Call[]; shifts: Map<number, number>; ms: number };
/** The worker, and its answer for the frame on screen. The last answer stays up until the next one is ready. */
function useMind(frame: Frame | null | undefined, one: boolean, line: number | null) {
  const worker = useRef<Worker | null>(null), last = useRef({ load: 0, path: 0 }), id = useRef(0);
  const [mind, setMind] = useState<Mind | null>(null), [path, setPath] = useState<{ line: number; frame: Frame; steps: Step[] } | null>(null), [error, setError] = useState("");
  const send = (q: Ask, got: (r: Reply) => void, move?: Transferable[]) => {
    const w = (worker.current ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));
    const hear = ({ data: r }: MessageEvent<Reply>) => { if (r.id !== q.id) return; w.removeEventListener("message", hear); if ("error" in r) setError(r.error); else got(r); };
    w.addEventListener("message", hear);
    w.postMessage(q, move ?? []);
  };
  useEffect(() => () => { worker.current?.terminate(); worker.current = null; }, []);
  useEffect(() => {
    if (!frame) return;
    const mine = (last.current.load = ++id.current), rows = pack(frame);
    send({ id: mine, rows, one }, (r) => { if (mine === last.current.load && "now" in r) { setError(""); setMind({ frame, now: r.now, past: r.past, shifts: r.shifts, ms: r.ms }); } }, [rows.buffer]);
  }, [frame, one]);
  useEffect(() => {
    if (line == null || !mind || mind.frame !== frame) return;
    const mine = (last.current.path = ++id.current);
    send({ id: mine, line }, (r) => { if (mine === last.current.path && "path" in r) setPath({ line, frame: mind.frame, steps: r.path }); });
  }, [mind, line, frame]);
  return { mind, path: path && path.line === line && path.frame === mind?.frame ? path.steps : null, error };
}

export function TodayScreen(p: Common & { cmd: Today }) {
  if (!p.cmd.query) return <All {...p} />;
  const hit = suggest(p.day, p.cmd.query, "assets", 12).find((e) => e.kind === "loan" || e.kind === "share");
  return hit ? <One key={hit.key} {...p} asset={hit.key} /> : <div className="empty">No private share or loan matching “{p.cmd.query}” had been filed by {longDate(p.day)}.</div>;
}

const LIMITS = <>It estimates what funds will file, not a price anyone will pay, and it is not a signal. It adds nothing when no other holder has filed. A holding written down to exactly zero is missing from this data, so those are not tested.</>;
const tuned = (day: string) => day < TEST_FROM && <> <b>The model's settings were chosen on filings from before October 2025, so on this date it is working on filings it was tuned on.</b></>;

// ---------------------------------------------------------------- every company and loan

type Item = { asset: string; name: string; kind: "loan" | "share"; holders: number; behind: number; blind: number; dollars: number; shift: number; move: number; band: number; newest: string };

function All({ day, open, setMeta, self, cmd }: Common & { cmd: Today }) {
  const res = useScreen("today", ["loan", "share"], { day, asset: "" }), { mind, error } = useMind(res?.frame, false, null);
  const [by, setBy] = useState<"shift" | "move" | "dollars">("shift");
  const { items, newest, busy } = useMemo(() => {
    const f = mind?.frame, m = new Map<string, { it: Item; holders: Set<string>; behind: Set<string>; wide: number }>();
    if (!mind || !f?.n) return { items: [] as Item[], newest: "", busy: "" };
    const c = Object.fromEntries(f.names.map((x, i) => [x, i])), get = (r: number, x: string) => f.get(r, c[x]);
    let newest = "";
    for (let r = 0; r < f.n; r++) { const d = str(get(r, "known_since")); if (d > newest) newest = d; }
    const from = iso(ms(newest) - OPEN * DAY);
    for (const k of mind.now) {
      const asOf = str(get(k.row, "as_of"));
      if (asOf < from || get(k.row, "gone")) continue;
      const asset = str(get(k.row, "asset")), kind = str(get(k.row, "kind")) as Item["kind"], d = (n(get(k.row, "value")) * n(get(k.row, "weight"))) / (kind === "loan" ? 100 : 1);
      let e = m.get(asset);
      if (!e) m.set(asset, (e = { it: { asset, name: nameOf(asset), kind, holders: 0, behind: 0, blind: 0, dollars: 0, shift: 0, move: 0, band: 0, newest: "" }, holders: new Set(), behind: new Set(), wide: 0 }));
      const h = str(get(k.row, "holder"));
      e.holders.add(h); if (k.news) e.behind.add(h);
      if (k.blank) e.it.blind++;
      e.it.dollars += d; e.it.shift += d * (Math.exp(k.guess - k.last) - 1); e.wide += d * k.band;
      if (asOf > e.it.newest) e.it.newest = asOf;
    }
    // The middle of the newest round of filings: the day when the most holders are still waiting.
    const round = new Map<string, string[]>();
    for (let r = 0; r < f.n; r++) if (!cmd.kind || get(r, "kind") === cmd.kind) { const q = str(get(r, "as_of")); (round.get(q) ?? round.set(q, []).get(q)!).push(str(get(r, "known_since"))); }
    const wave = [...round].filter(([, k]) => k.length > 100).sort((a, b) => (a[0] < b[0] ? 1 : -1))[0]?.[1].sort() ?? [];
    return { newest, busy: wave[wave.length >> 1] ?? "", items: [...m.values()].map(({ it, holders, behind, wide }) => ({ ...it, holders: holders.size, behind: behind.size, move: it.shift / it.dollars, band: wide / it.dollars })) };
  }, [mind, cmd.kind]);
  const mine = useMemo(() => items.filter((x) => !cmd.kind || x.kind === cmd.kind), [items, cmd.kind]);
  const moving = useMemo(() => mine.filter((x) => Math.abs(x.move) >= 0.0005).sort((a, b) => Math.abs(b[by]) - Math.abs(a[by])), [mine, by]);
  useEffect(() => setMeta(mind && res ? `${count(mind.now.length)} forecasts in ${took(mind.ms)}` : ""), [mind, res, setMeta]);
  if (res?.error || error) return <div className="empty"><b>This did not load.</b><br />{res?.error ?? error}</div>;
  if (!mind) return <Wait res={null}>Working out what every fund should file next…</Wait>;
  if (!items.length) return <div className="empty">No fund had filed a value for a private share or loan by {longDate(day)}.</div>;
  const go = (a: string) => open(`TODAY ${a}`), up = moving.filter((x) => x.move > 0).length, sum = (f: (x: Item) => number) => mine.reduce((a, x) => a + f(x), 0);
  const Head = ({ k, children }: { k: typeof by; children: string }) => <th><button aria-pressed={by === k} onClick={() => setBy(k)}>{children}{by === k ? " ↓" : ""}</button></th>;
  return (
    <>
      <Note><b>Funds publish the value of what they own months late, each on its own day. This estimates what every fund's next filing will say, from what the others have already filed.</b>{" "}
        Each company or loan has one hidden value that drifts from day to day. A filing is that value plus the habits of the share class, the fund family and the fund. The model solves for all of them at once, so one new filing moves the estimate for every other holder.
        {" "}{LIMITS}{tuned(day)} The newest filing here is from {longDate(newest)}.</Note>
      <div className="seg">
        {(["", "share", "loan"] as const).map((k) => <button key={k} aria-pressed={cmd.kind === k} onClick={() => self(`TODAY ${k.toUpperCase()}`.trim())}>{k ? `${k[0].toUpperCase()}${k.slice(1)}s` : "Both"}</button>)}
      </div>
      <div className="tele">
        <Cell big k="Expected to change" v={`${count(moving.length)} of ${count(mine.length)}`} note={`${count(up)} up, ${count(moving.length - up)} down`} />
        <Cell k="Funds behind the news" v={count(sum((x) => x.behind))} note={`of ${plural(sum((x) => x.holders), "holding")}${sum((x) => x.blind) ? `, ${count(sum((x) => x.blind))} not estimated` : ""}`} />
        <Cell k="Value last filed" v={money(sum((x) => x.dollars))} />
        <Cell k="Newest filing used" v={newest} note={day > iso(ms(newest) + 45 * DAY) ? "later ones are not in the data" : undefined} />
        <Cell k="Expected change, all together" v={money(sum((x) => x.shift))} note={`${signedPct(sum((x) => x.shift) / sum((x) => x.dollars), 3)} of it`} />
      </div>
      {!sum((x) => x.behind) && busy && <p className="foot">Every holder has filed for the newest date, so there is no news left to pass on. In filing season there is: <button onClick={() => set({ day: busy })}>set the clock to {longDate(busy)}</button></p>}
      <div className="two side now">
        <Cloud items={moving} both={!cmd.kind} onPick={go} />
        <section className="col"><Scorecard kinds={cmd.kind ? [cmd.kind] : ["loan", "share"]} /></section>
      </div>
      <div className="scroll"><table className="dt tight"><thead><tr><th>Company or loan</th><th>Holders</th><th>Behind the news</th><Head k="dollars">Last filed</Head><Head k="move">Likely change</Head><Head k="shift">In dollars</Head><th>Give or take</th><th>Newest value for</th></tr></thead><tbody>
        {moving.slice(0, 150).map((x) => (
          <tr key={x.asset} tabIndex={0} onClick={() => go(x.asset)} onKeyDown={(e) => { if (e.key === "Enter") go(x.asset); }}>
            <td>{x.name}{!cmd.kind && <small> {x.kind}</small>}</td><td>{x.holders}</td><td>{x.behind}</td><td>{money(x.dollars)}</td><td><Swing v={x.move} /></td><td>{money(x.shift)}</td><td>{pct(Math.exp(x.band) - 1, x.band < 0.095 ? 1 : 0)}</td><td>{x.newest}</td>
          </tr>))}
      </tbody></table>
        <p className="foot">{moving.length > 150 && `The first 150 of ${count(moving.length)}. `}{count(mine.length - moving.length)} more are expected to stay where they are.</p></div>
    </>
  );
}

const digits = (v: number) => (Math.abs(v) < 0.0995 ? 1 : 0);
function Swing({ v }: { v: number }) { return <span className={Math.abs(v) < 0.0005 ? "" : v > 0 ? "up" : "down"}>{Math.abs(v) < 0.0005 ? "no change" : `${v > 0 ? "▲" : "▼"} ${signedPct(v, digits(v))}`}</span>; }

type Tip = { x: number; y: number; lines: string[] };
function tip(g: CanvasRenderingContext2D, w: number, h: number, t: Tip) {
  g.font = `12px ${FONT}`; g.textAlign = "left";
  const tw = Math.min(w - 8, Math.max(...t.lines.map((s) => g.measureText(s).width)) + 16), th = t.lines.length * 15 + 8, x = Math.max(4, Math.min(t.x + 14, w - tw - 4)), y = Math.max(2, Math.min(t.y + 14, h - th - 4));
  plate(g, x, y, tw, th);
  t.lines.forEach((s, i) => { g.fillStyle = i ? INK.ink : INK.hi; g.fillText(clip(g, s, tw - 12), x + 8, y + 12 + i * 15); });
}
const hue = (k: string) => (k === "loan" ? SERIES[3] : SERIES[0]);

/** Every company or loan expected to change: how much, against how many dollars it is. */
function Cloud({ items, both, onPick }: { items: Item[]; both: boolean; onPick: (a: string) => void }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [m, setM] = useState<{ x: number; y: number } | null>(null);
  const L = 46, R = 12, T = 22, B = 30, bend = (v: number) => Math.asinh(v / 0.01);
  const v = useMemo(() => {
    const all = items.map((x) => x.dollars), lo = Math.max(1e4, Math.min(...all)) / 1.5, hi = Math.max(...all, 1e6) * 1.5, far = Math.max(0.02, ...items.map((x) => Math.abs(x.move))) * 1.15;
    return { lo, hi, far };
  }, [items]);
  const X = (a: number) => L + ((bend(a) / bend(v.far) + 1) / 2) * (w - L - R), Y = (d: number) => h - B - (Math.log(Math.max(v.lo, d) / v.lo) / Math.log(v.hi / v.lo)) * (h - T - B);
  const near = useMemo(() => {
    if (!m) return null;
    let best: Item | null = null, far = 18;
    for (const x of items) { const d = Math.hypot(X(x.move) - m.x, Y(x.dollars) - m.y); if (d < far) { far = d; best = x; } }
    return best;
  }, [m, items, w, h]);
  useDraw(cv, w, h, (g) => {
    if (w < 160 || h < 90) return;
    g.font = `11px ${FONT}`; g.lineWidth = 1; g.textAlign = "center";
    let end = -Infinity;
    for (const t of [-0.5, -0.2, -0.05, -0.01, 0, 0.01, 0.05, 0.2, 0.5, 1, 2]) {
      if (Math.abs(t) > v.far) continue;
      const p = Math.round(X(t)) + 0.5, s = t ? signedPct(t, 0) : "0"; g.strokeStyle = t ? INK.line : INK.axis; g.beginPath(); g.moveTo(p, T); g.lineTo(p, h - B); g.stroke();
      if (p - end > g.measureText(s).width + 8) { g.fillStyle = INK.low; g.fillText(s, p, h - B + 9); end = p; }
    }
    g.fillStyle = INK.mid; g.fillText("expected change in the next filings", L + (w - L - R) / 2, h - 7);
    g.textAlign = "right"; let above = Infinity;
    for (let e = Math.ceil(Math.log10(v.lo)); 10 ** e <= v.hi; e++) { const y = Math.round(Y(10 ** e)) + 0.5; if (above - y < 14) continue; above = y; g.strokeStyle = INK.line; g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); g.fillStyle = INK.low; g.fillText(money(10 ** e).replace(/\.0+(?=\D*$)/, ""), L - 5, y); }
    g.textAlign = "left"; g.fillStyle = INK.mid; g.fillText("Value last filed", 6, 8);
    if (both) { let x = 6 + g.measureText("Value last filed").width + 16; for (const k of ["share", "loan"]) { g.fillStyle = hue(k); g.beginPath(); g.arc(x, 8, 4, 0, 7); g.fill(); g.fillStyle = INK.mid; g.fillText(`${k}s`, x + 8, 8); x += 58; } }
    for (const x of [...items].sort((a, b) => +(a.kind === "loan") - +(b.kind === "loan"))) { orb(g, X(x.move), Y(x.dollars), 4.5, hue(x.kind)); }
    // The largest changes in dollars are named, wherever there is room.
    const used: [number, number, number][] = [];
    for (const x of [...items].sort((a, b) => Math.abs(b.shift) - Math.abs(a.shift)).slice(0, 24)) {
      const s = x.name.length > 22 ? `${x.name.slice(0, 21)}…` : x.name, tw = g.measureText(s).width, px = X(x.move), right = px + 8 + tw < w - R, a = right ? px + 8 : px - 8 - tw, y = Y(x.dollars);
      if (a < L || used.some((u) => Math.abs(u[2] - y) < 12 && a < u[1] + 6 && a + tw > u[0] - 6) || items.some((o) => o !== x && Math.abs(Y(o.dollars) - y) < 8 && X(o.move) > a - 4 && X(o.move) < a + tw + 4)) continue;
      used.push([a, a + tw, y]); g.fillStyle = INK.ink; g.textAlign = "left"; g.fillText(s, a, y);
    }
    if (!near || !m) return;
    g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.beginPath(); g.arc(X(near.move), Y(near.dollars), 6.5, 0, 7); g.stroke();
    tip(g, w, h, { ...m, lines: [near.name, `${signedPct(near.move, digits(near.move))}, or ${money(near.shift)}, on ${money(near.dollars)}`, `${near.behind} of ${plural(near.holders, "holder")} behind the news`, ...(near.blind ? [`${near.blind} not estimated`] : [])] });
  }, [items, v, near, m, both]);
  return <div className="viz pick" ref={box} role="img" aria-label="Expected change against value last filed, one dot for each company or loan" onPointerMove={(e) => { const r = box.current!.getBoundingClientRect(); setM({ x: e.clientX - r.left, y: e.clientY - r.top }); }} onPointerLeave={() => setM(null)} onClick={() => near && onPick(near.asset)}><canvas ref={cv} /></div>;
}

/** The score on filings the model had never seen. */
function Scorecard({ kinds }: { kinds: ("loan" | "share")[] }) {
  return (
    <div className="record">
      <header>Tested on filings it had never seen, October 2025 to September 2026</header>
      {kinds.map((k) => { const s: Score = SCORES[k], rows: [string, number, boolean][] = [["Say nothing changed", s.same, false], ["Copy newest other holder", s.other, false], ["This model", s.model, true]]; return (
        <section key={k}>
          <h4>{s.name}: average miss, {count(s.filings)} filings</h4>
          {rows.map(([t, v, on]) => <div key={t} className={on ? "on" : ""}><span>{t}</span><span><i style={{ width: `${(v / s.same) * 100}%`, background: on ? hue(k) : undefined }} /></span><b>{pct(v, 1)}</b></div>)}
        </section>); })}
      {kinds.map((k) => { const s: Score = SCORES[k]; return (
        <p key={k}><b>{s.name}: {pct(s.better)} smaller miss than saying nothing changed</b> (95% range {pct(s.lo)} to {pct(s.hi)}). {pct(s.perAsset)} if each of the {count(s.assets)} {k === "loan" ? "loans" : "companies"} counts once{k === "share" ? ", so the gain is mostly in widely held companies" : ""}.
          {" "}Closer on {pct(s.closer)} of filings, further on {pct(s.further)}, the same on the rest{k === "share" ? ": more small misses than hits, but the hits are bigger" : ""}. When it called a change and the value did change, the direction was right {pct(s.right)} of the time. The 80% range held {pct(s.inside)} of the time.
          {" "}Where nobody else had filed yet ({pct(s.aloneShare)} of filings) it was no better.</p>); })}
    </div>
  );
}

// ---------------------------------------------------------------- one company or loan

const BLANK = ["", "Over 160 newer values", "Shares split since it filed"];
const WHY = ["Nobody else has filed since", "Its own fund family has filed since", "Another firm has filed since"];

function One({ day, open, setMeta, self, asset }: Common & { asset: string }) {
  const res = useScreen("today", ["loan", "share"], { day, asset }), [pick, setPick] = useState("");
  const frame = res?.frame, rows = useMemo(() => frame?.rows() ?? [], [frame]);
  const key = (r: Row) => `${str(r.holder)}|${str(r.class)}|${str(r.title)}`;
  const [line, setLine] = useState<number | null>(null);
  const { mind, path, error } = useMind(frame, true, line);
  const view = useMemo(() => {
    if (!mind || mind.frame !== frame || !rows.length) return null;
    const newest = rows.reduce((a, r) => (str(r.known_since) > a ? str(r.known_since) : a), ""), from = iso(ms(day) - OPEN * DAY < ms(newest) - OPEN * DAY ? ms(day) - OPEN * DAY : ms(newest) - OPEN * DAY);
    const live = mind.now.map((c) => ({ c, r: rows[c.row] })).filter(({ r }) => !r.gone && str(r.as_of) >= from).sort((a, b) => usd(b.r) - usd(a.r));
    return { live, newest };
  }, [mind, rows, frame, day]);
  const live = view?.live ?? [], on = live.find((x) => key(x.r) === pick) ?? live.find((x) => x.c.news === 2 && !x.c.blank) ?? live.find((x) => !x.c.blank) ?? live[0];
  useEffect(() => { if (view) setLine(on ? n(on.r.line_id) : null); }, [view, on]);
  useEffect(() => setMeta(mind ? `${plural(rows.length, "filed value")} · ${took(mind.ms)}` : ""), [mind, rows, setMeta]);
  if (res?.error || error) return <div className="empty"><b>This did not load.</b><br />{res?.error ?? error}</div>;
  if (!view) return <Wait res={null}>Working out what every holder should file next…</Wait>;
  const kind = asset.startsWith("loan:") ? "loan" : "share", name = nameOf(asset), fmt = (v: number) => (kind === "loan" ? price(v) : sharePrice(v));
  if (!on) return <div className="empty">Every fund that held {name} has since filed without it, or stopped filing.</div>;
  const total = live.reduce((a, x) => a + usd(x.r), 0), shift = live.reduce((a, x) => a + usd(x.r) * (Math.exp(x.c.guess - x.c.last) - 1), 0);
  const calls = mind!.past.map((c) => ({ c, y: Math.log(n(rows[c.row].value)) })), miss = (f: (x: (typeof calls)[number]) => number) => calls.reduce((a, x) => a + Math.min(0.5, Math.abs(x.y - f(x))), 0) / calls.length;
  const same = miss((x) => x.c.last), ours = miss((x) => x.c.guess), behind = new Set(live.filter((x) => x.c.news).map((x) => str(x.r.holder))).size;
  const g = Math.exp(on.c.guess), low = Math.exp(on.c.guess - on.c.band), high = Math.exp(on.c.guess + on.c.band);
  return (
    <>
      <Note><b>What each holder of {name} should file next, given what the others have already said.</b> The blue line is the estimate for one holder, redrawn each day any filing arrived. The band is the range its next filing should land in 8 times in 10, measured on the evening before a filing.
        {" "}The hollow squares are what that holder then filed, on the day it became public. The model reads the 160 newest values, so in the most widely held companies a fund that has not filed for a while gets no estimate. Nor does one still quoting old shares after a split. {LIMITS}{tuned(day)}</Note>
      <div className="tele">
        <Cell big k={clipText(str(on.r.holder_name))} v={on.c.blank ? "not estimated" : fmt(g)} note={on.c.blank ? "" : `next, ${fmt(low)} to ${fmt(high)}`} />
        <Cell k="Its last value" v={fmt(Math.exp(on.c.last))} note={`for ${str(on.r.as_of)}`} />
        <Cell k="Behind the news" v={`${behind} of ${new Set(live.map((x) => str(x.r.holder))).size}`} note="holders" />
        <Cell k="Expected change, all holders" v={signedPct(shift / total, 2)} note={`${money(shift)} on ${money(total)}`} />
        {calls.length > 0 && <Cell k={`Average miss here, ${plural(calls.length, "filing")}`} v={pct(ours, 1)} note={`${pct(same, 1)} saying nothing changed`} />}
      </div>
      <div className="two side now one">
        <Track rows={rows} shifts={mind!.shifts} path={path} on={on.r} day={day} fmt={fmt} kind={kind} />
        <section className="col">
          <Moves path={path} rows={rows} shifts={mind!.shifts} on={on.r} onDay={(d) => set({ day: d })} />
          <Calls calls={calls} rows={rows} kind={kind} />
        </section>
      </div>
      <div className="scroll low"><table className="dt tight"><thead><tr><th>Holder</th><th>Holds</th><th>Last filed</th><th>For</th><th>Next filing, for</th><th>Should say</th><th>Change</th><th>8 times in 10</th><th>Worth</th><th>Because</th></tr></thead><tbody>
        {live.map(({ c, r }) => { const a = edgar(r.cik, r.accession); return (
          <tr key={key(r)} className={r === on.r ? "on" : ""} tabIndex={0} onClick={() => setPick(key(r))} onKeyDown={(e) => { if (e.key === "Enter") setPick(key(r)); }}>
            <td>{str(r.holder_name)}</td><td title={str(r.title)}>{clipText(str(r.title) || str(r.class) || "–", 26)}</td>
            <td>{fmt(Math.exp(c.last))} {a && <a href={a} target="_blank" rel="noreferrer" aria-label="Filing" onClick={(e) => e.stopPropagation()}>↗</a>}</td><td>{str(r.as_of)}</td><td>{str(r.next)}</td>
            {c.blank ? <><td>–</td><td>not estimated</td><td>–</td></> : <><td><b>{fmt(Math.exp(c.guess))}</b></td><td><Swing v={Math.exp(c.guess - c.last) - 1} /></td><td>{fmt(Math.exp(c.guess - c.band))} to {fmt(Math.exp(c.guess + c.band))}</td></>}
            <td>{money(usd(r))}</td><td>{BLANK[c.blank] || WHY[c.news]}</td>
          </tr>); })}
      </tbody></table></div>
      <div className="seg"><button onClick={() => self("TODAY")}>All companies and loans</button><button onClick={() => open(`BOOK ${asset}`)}>Order book ↗</button><button onClick={() => open(`MARK ${asset}`)}>Every value ↗</button></div>
    </>
  );
}
const clipText = (s: string, k = 34) => (s.length > k ? `${s.slice(0, k - 1).trimEnd()}…` : s);

type Dot = { day: number; v: number; own: boolean; who: string; asOf: string };
/** Values in today's shares, on the day each became public. Only the newest version of a value is kept. */
function dotsOf(rows: Row[], shifts: Map<number, number>, on: Row): Dot[] {
  return [...shifts].map(([i, up]) => ({ r: rows[i], up })).filter(({ r }) => r.class === on.class)
    .map(({ r, up }) => ({ day: ms(r.known_since), v: Math.exp(Math.log(n(r.value)) + up), own: r.line_id === on.line_id, who: str(r.holder_name), asOf: str(r.as_of) })).sort((a, b) => a.day - b.day);
}

/** One holder: the estimate through time with its range, what it then filed, and what everyone else filed. */
function Track({ rows, shifts, path, on, day, fmt, kind }: { rows: Row[]; shifts: Map<number, number>; path: Step[] | null; on: Row; day: string; fmt: (v: number) => string; kind: string }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [mx, setMx] = useState<number | null>(null);
  const dots = useMemo(() => dotsOf(rows, shifts, on), [rows, shifts, on]);
  const L = 52, R = 14, T = 24, B = 18, color = hue(kind);
  const v = useMemo(() => {
    if (!path?.length) return null;
    const a = path[0].day - 20 * DAY, b = Math.max(ms(day), path[path.length - 1].day + 10 * DAY), seen = dots.filter((d) => d.day >= a), own = seen.filter((d) => d.own).map((d) => d.v);
    // The view follows this holder and its estimate; a far-off value of another holder is drawn at the edge, not allowed to flatten the rest.
    const est = path.flatMap((s) => [Math.exp(s.guess)]), last = path.filter((s) => !s.blank).pop() ?? path[path.length - 1], lo0 = Math.min(...own, ...est, Math.exp(last.guess - last.band)), hi0 = Math.max(...own, ...est, Math.exp(last.guess + last.band)), pad = Math.max((hi0 - lo0) * 0.12, hi0 * (kind === "loan" ? 0.002 : 0.02));
    return { a, b, lo: Math.max(0, lo0 - pad), hi: hi0 + pad, seen };
  }, [path, dots, day]);
  const X = (t: number) => L + ((t - v!.a) / (v!.b - v!.a)) * (w - L - R), Y = (y: number) => h - B - ((Math.max(v!.lo, Math.min(v!.hi, y)) - v!.lo) / (v!.hi - v!.lo)) * (h - T - B);
  useDraw(cv, w, h, (g) => {
    g.font = `11px ${FONT}`;
    if (!v || !path || w < 160 || h < 80) return;
    g.lineWidth = 1; g.textAlign = "right";
    for (const y of niceTicks(v.lo, v.hi, Math.max(2, (h - T - B) / 36))) { const p = Math.round(Y(y)) + 0.5; g.strokeStyle = INK.line; g.beginPath(); g.moveTo(L, p); g.lineTo(w - R, p); g.stroke(); g.fillStyle = INK.low; g.fillText(fmt(y), L - 6, p); }
    g.textAlign = "center"; let end = -Infinity;
    for (const t of timeTicks(v.a, v.b, w - L - R)) { const p = Math.round(X(t.t)) + 0.5, half = g.measureText(t.label).width / 2; if (p - half < end + 6 || p + half > w) continue; end = p + half; g.strokeStyle = INK.line; g.beginPath(); g.moveTo(p, T); g.lineTo(p, h - B); g.stroke(); g.fillStyle = t.year ? INK.mid : INK.low; g.fillText(t.label, p, h - 8); }
    path.forEach((s, i) => { if (s.blank) return; const x0 = X(s.day), x1 = X(path[i + 1]?.day ?? v.b), y0 = Y(Math.exp(s.guess + s.band)), y1 = Y(Math.exp(s.guess - s.band)); const p = new Path2D(); p.rect(x0, y0, x1 - x0, y1 - y0); veil(g, p, x0, x1, y0, y1, color, 0.6); g.fillStyle = color; g.fillRect(x0, y0, x1 - x0, 1); g.fillRect(x0, y1, x1 - x0, 1); });
    for (const d of v.seen) if (!d.own) { g.fillStyle = d.v > v.hi || d.v < v.lo ? "#3b444c" : INK.low; g.beginPath(); g.arc(X(d.day), Y(d.v), 2.2, 0, 7); g.fill(); }
    g.strokeStyle = color; g.lineWidth = 2; g.beginPath();
    path.forEach((s, i) => { if (s.blank) return; const y = Y(Math.exp(s.guess)); if (i && !path[i - 1].blank) g.lineTo(X(s.day), y); else g.moveTo(X(s.day), y); g.lineTo(X(path[i + 1]?.day ?? v.b), y); }); g.stroke();
    for (const d of v.seen) if (d.own) { const x = X(d.day), y = Y(d.v); g.fillStyle = "#000"; g.fillRect(x - 4, y - 4, 8, 8); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.strokeRect(x - 4, y - 4, 8, 8); }
    g.textAlign = "left"; let lx = L;
    const key: [string, () => void][] = [["estimate, 8 in 10 range", () => { g.globalAlpha = 0.3; g.fillStyle = color; g.fillRect(lx, 5, 12, 10); g.globalAlpha = 1; g.fillRect(lx, 9, 12, 2); }], ["then filed", () => { g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.strokeRect(lx + 2, 6, 8, 8); }], ["other holders, same class", () => { g.fillStyle = INK.low; g.beginPath(); g.arc(lx + 6, 10, 2.5, 0, 7); g.fill(); }]];
    for (const [t, mark] of key) { const tw = g.measureText(t).width; if (lx + tw + 18 > w) break; mark(); g.fillStyle = INK.mid; g.fillText(t, lx + 17, 10); lx += tw + 32; }
    if (mx == null) return;
    const t = v.a + ((Math.max(L, Math.min(w - R, mx)) - L) / (w - L - R)) * (v.b - v.a), s = path.filter((q) => q.day <= t).pop() ?? path[0], x = Math.round(X(Math.max(t, s.day))) + 0.5;
    g.strokeStyle = INK.mid; g.lineWidth = 1; g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke();
    const mine = v.seen.filter((d) => d.own).reduce<Dot | null>((a, d) => (Math.abs(X(d.day) - x) < 6 && (!a || Math.abs(d.day - t) < Math.abs(a.day - t)) ? d : a), null);
    tip(g, w, h, { x, y: T, lines: [iso(Math.max(t, s.day)), ...(s.blank ? [`not estimated: ${BLANK[s.blank].toLowerCase()}`] : [`next filing should say ${fmt(Math.exp(s.guess))}`, `8 in 10: ${fmt(Math.exp(s.guess - s.band))} to ${fmt(Math.exp(s.guess + s.band))}`]), `its last value then: ${fmt(Math.exp(s.last))}`, ...(mine ? [`filed ${fmt(mine.v)} for ${mine.asOf}`] : [])] });
  }, [v, path, mx, fmt]);
  return <div className="viz" ref={box} role="img" aria-label={`Estimate of the next value ${str(on.holder_name)} will file, through time`} onPointerMove={(e) => setMx(e.clientX - box.current!.getBoundingClientRect().left)} onPointerLeave={() => setMx(null)}><canvas ref={cv} />{!path && <div className="empty">Tracing the estimate back…</div>}</div>;
}

/** Which filings moved the estimate, newest first. */
function Moves({ path, rows, shifts, on, onDay }: { path: Step[] | null; rows: Row[]; shifts: Map<number, number>; on: Row; onDay: (d: string) => void }) {
  const list = useMemo(() => {
    const by = new Map<number, Row[]>();
    for (const i of shifts.keys()) { const d = ms(rows[i].known_since); by.set(d, [...(by.get(d) ?? []), rows[i]]); }
    return (path ?? []).map((s, i) => ({ s, was: path![i - 1], who: by.get(s.day) ?? [] })).filter((x) => x.was && !x.was.blank && !x.s.blank).map((x) => ({ day: iso(x.s.day), by: Math.exp(x.s.guess - x.was.guess) - 1, who: x.who }))
      .filter((x) => Math.abs(x.by) >= 0.0005).reverse();
  }, [path, rows, shifts]);
  return (
    <div className="moves"><header>What moved the estimate</header>
      {list.slice(0, 60).map((x) => { const own = x.who.some((r) => r.line_id === on.line_id), names = [...new Set(x.who.filter((r) => r.line_id !== on.line_id).map((r) => str(r.holder_name)))]; return (
        <button key={x.day} onClick={() => onDay(x.day)} title={`Set the clock to ${x.day}\n${[own ? "its own filing" : "", ...names].filter(Boolean).join("\n")}`}><span>{x.day}</span><span><Swing v={x.by} /></span><span>{own ? "its own filing" : names[0] ?? "a correction"}{names.length > (own ? 0 : 1) && ` + ${plural(names.length - (own ? 0 : 1), "other")}`}</span></button>); })}
      {path && !list.length && <p>No filing has moved it yet.</p>}
    </div>
  );
}

/** Every forecast for this company or loan the evening before a filing, against the change that was then filed. */
function Calls({ calls, rows, kind }: { calls: { c: Call; y: number }[]; rows: Row[]; kind: string }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [m, setM] = useState<{ x: number; y: number } | null>(null);
  const L = 44, R = 10, T = 20, B = 28, pts = useMemo(() => calls.map(({ c, y }) => ({ a: c.guess - c.last, b: y - c.last, row: c.row })), [calls]);
  const far = useMemo(() => { const s = pts.flatMap((p) => [Math.abs(p.a), Math.abs(p.b)]).filter((x) => x > 0).sort((a, b) => a - b); return Math.max(kind === "loan" ? 0.005 : 0.05, s[Math.floor(s.length * 0.98)] ?? 0) * 1.1; }, [pts, kind]);
  const cut = (v: number) => Math.max(-far, Math.min(far, v)), X = (v: number) => L + ((cut(v) / far + 1) / 2) * (w - L - R), Y = (v: number) => T + ((1 - cut(v) / far) / 2) * (h - T - B);
  useDraw(cv, w, h, (g) => {
    if (w < 120 || h < 90) return;
    g.font = `11px ${FONT}`; g.lineWidth = 1;
    if (!pts.length) { g.fillStyle = INK.low; g.textAlign = "center"; g.fillText("No holder has filed twice yet", w / 2, h / 2); return; }
    const step = [0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002].find((q) => -Math.log(1 - q) <= far * 0.95) ?? 0.001;
    for (const t of [Math.log(1 - step), 0, Math.log(1 + step)]) {
      g.strokeStyle = Math.abs(t) < 1e-9 ? INK.axis : INK.line; const x = Math.round(X(t)) + 0.5, y = Math.round(Y(t)) + 0.5;
      g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke();
      const s = t ? signedPct(Math.exp(t) - 1, step < 0.01 ? 1 : 0) : "0"; g.fillStyle = INK.low; g.textAlign = "right"; g.fillText(s, L - 5, y); g.textAlign = "center"; g.fillText(s, x, h - B + 8);
    }
    g.setLineDash([3, 3]); g.strokeStyle = INK.mid; g.beginPath(); g.moveTo(X(-far), Y(-far)); g.lineTo(X(far), Y(far)); g.stroke(); g.setLineDash([]);
    g.fillStyle = hue(kind); g.globalAlpha = 0.6; for (const p of pts) { g.beginPath(); g.arc(X(p.a), Y(p.b), 2.8, 0, 7); g.fill(); } g.globalAlpha = 1;
    g.fillStyle = INK.mid; g.textAlign = "left"; g.fillText("Change then filed (dashed: exactly as expected)", 6, 8); g.textAlign = "center"; g.fillText("change expected the evening before", L + (w - L - R) / 2, h - 6);
    if (!m) return;
    let best = null as (typeof pts)[number] | null, d = 12; for (const p of pts) { const k = Math.hypot(X(p.a) - m.x, Y(p.b) - m.y); if (k < d) { d = k; best = p; } }
    if (!best) return;
    g.strokeStyle = "#fff"; g.beginPath(); g.arc(X(best.a), Y(best.b), 5, 0, 7); g.stroke();
    tip(g, w, h, { ...m, lines: [str(rows[best.row].holder_name), `filed ${str(rows[best.row].known_since)}, for ${str(rows[best.row].as_of)}`, `expected ${signedPct(Math.exp(best.a) - 1)}, filed ${signedPct(Math.exp(best.b) - 1)}`] });
  }, [pts, far, m]);
  return <div className="viz" ref={box} role="img" aria-label="Change expected against change filed" onPointerMove={(e) => { const r = box.current!.getBoundingClientRect(); setM({ x: e.clientX - r.left, y: e.clientY - r.top }); }} onPointerLeave={() => setM(null)}><canvas ref={cv} /></div>;
}
