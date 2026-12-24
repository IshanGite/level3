// UNIVERSE: every listed company and private asset as a star, placed by who owns it. Two stars are close when the same managers hold both.
// Nobody chose the places: they come out of the filings, and the map of each quarter appears on the day its last filing was due.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FIRST_DAY, set, TODAY, took, useScreen } from "../state";
import { Note } from "../Note";
import { Wait, type Common } from "../listed/parts";
import { companyOf, findCompany, industry, industryNo, useCompanies } from "../listed/companies";
import { findManager, otherOf, useManagers, type Manager } from "../port/directory";
import { findAsset, nameOf } from "../directory";
import { clip, EMBER, FONT, ICE, INK, rgb, useBox } from "../viz/canvas";
import { count, longDate, money, signedPct, str } from "../format";
import { SIDE, Sky } from "./gl";
import { type Cam, CLOSEST, GROUPS, groupOf, HOME, hubs, LOAN, matrix, moods, OTHER, project, quartersTo, radius, regions, Room, scale, SHARE, shrink, melt, type Region, type Star, toward, under } from "./space";
import { plate } from "../viz/light";

const SLOTS = 16384, DIM = 0.07, SIDEBAR = 292, REST = 5000;                  // after five idle seconds the map drifts again
type Mode = "group" | "ret" | "flow";
const MODES: { key: Mode; name: string; what: string }[] = [
  { key: "ret", name: "PAST YEAR", what: "Colour by the share price over the past year: blue up, orange down. Private assets have no price, so they go dark" },
  { key: "group", name: "INDUSTRY", what: "Colour by industry" },
  { key: "flow", name: "OWNERS", what: "Colour by how the number of managers holding it changed over a year: blue more, orange fewer" },
];
const FULL: Record<Mode, number> = { group: 1, ret: 0.6, flow: 0.4 };
const QUARTERS = quartersTo(TODAY);

let said: Map<number, string> | null = null;
/** Names of companies known only from what fund managers call them in their filings. */
function useNames(): boolean {
  const [ready, setReady] = useState(!!said);
  useEffect(() => {
    if (said) return;
    fetch(new URL("data/listed/star-names.json", document.baseURI)).then((r) => r.json()).then((j: { rows: [number, string][] }) => { said = new Map(j.rows); }, () => { said = new Map(); }).finally(() => setReady(true));
  }, []);
  return ready;
}

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const TINT = GROUPS.map((g) => hex(g.color)), GREY = [0.2, 0.23, 0.26];
const change = (s: Star) => (s.was > 0 ? s.holders / s.was - 1 : NaN);
function colour(s: Star, mode: Mode): number[] {
  if (mode === "group") return TINT[s.group];
  const v = mode === "ret" ? s.ret : change(s);
  if (Number.isNaN(v)) return [0.1, 0.115, 0.13];
  const t = Math.min(1, Math.abs(v) / FULL[mode]) ** 0.7, to = v >= 0 ? rgb(ICE, 0.74) : rgb(EMBER, 0.71);
  return GREY.map((g, k) => g + (to[k] / 255 - g) * t);
}
const place = (s: Star) => (s.kind === "listed" ? s.industry || (otherOf(s.cik) ? "Index fund or foreign company" : "Closed fund or company") : s.kind === "share" ? "Private company, held by funds" : "Private loan");
const link = (s: Star) => (s.kind === "listed" ? companyOf(s.cik)?.ticker ?? `cik:${s.cik}` : s.asset);

type Target = { star: Star } | { manager: Manager } | { missing: string } | null;
function resolve(q: string, day: string, stars: Map<string, Star>): Target {
  if (!q) return null;
  const direct = stars.get(q.toLowerCase()) ?? stars.get(/^cik:(\d+)$/i.exec(q)?.[1] ?? "");
  if (direct) return { star: direct };
  if (!/^mgr:/i.test(q)) {
    const c = findCompany(day, q), s = c && stars.get(String(c.cik));
    if (s) return { star: s };
    const a = findAsset(day, q), p = a && stars.get(a.key);
    if (p) return { star: p };
  }
  const manager = findManager(day, q);
  return manager ? { manager } : { missing: q };
}

function Missing({ q, day }: { q: string; day: string }) {
  const later = findManager("9999-12-31", q);
  return later ? <p><b>{later.name}</b>: its holdings are only here from {longDate(later.first)}.</p> : <p>Nothing called <b>{q}</b> is on the map for {longDate(day)}.</p>;
}

/** Everything the drawing loop reads. React fills it; the loop never waits for React. */
type Live = { stars: Star[]; byId: (Star | undefined)[]; sel: Star | null; near: Set<number>; top: Set<number>; quiet: boolean; hover: number; regions: Region[]; mode: Mode; touched: number; seen: boolean; right: number; want: Cam; cam: Cam; rate: number };
/** With a star picked, whatever stands in front of it melts away. */
const front = (l: Live) => (l.sel ? l.cam.dist * 0.72 : 0.01);

export function UniverseScreen({ day, open, setMeta, self, query }: Common & { query: string }) {
  const named = useNames(), listed = useCompanies(), funds = useManagers();
  const res = useScreen("stars", ["star", "months"], { day }), f = named && listed && funds ? res?.frame : null;
  const stars = useMemo((): Star[] => {
    if (!f) return [];
    const [x, y, z, value, holders, was, ret] = ["x", "y", "z", "value", "holders", "was", "ret"].map((n) => f.floats(n)), near = [0, 1, 2, 3, 4, 5].map((k) => f.floats(`n${k}`)), id = f.floats("id"), asset = f.idx("asset");
    return Array.from({ length: f.n }, (_, i) => {
      const key = str(f.get(i, asset)), kind = key.startsWith("loan:") ? "loan" as const : key.startsWith("share:") ? "share" as const : "listed" as const, cik = kind === "listed" ? Number(key) : 0;
      const c = cik ? companyOf(cik) : undefined, o = cik && !c ? otherOf(cik) : undefined, name = c?.name ?? o?.name ?? (cik ? said?.get(cik) ?? `SEC filer ${cik}` : nameOf(key));
      return { id: id[i], asset: key, cik, kind, name, tag: c?.ticker ?? (o?.ticker || name), industry: c && industryNo(c.sic) ? industry(c.sic) : "", group: kind === "loan" ? LOAN : kind === "share" ? SHARE : c ? groupOf(c.sic) : OTHER,
        x: x[i] / 32000, y: y[i] / 32000, z: z[i] / 32000, value: value[i], holders: holders[i], was: was[i], ret: ret[i], near: near.map((n) => n[i]).filter((n) => !Number.isNaN(n)) };
    });
  }, [f]);
  const byAsset = useMemo(() => new Map(stars.map((s) => [s.asset, s])), [stars]), byId = useMemo(() => { const a: (Star | undefined)[] = []; for (const s of stars) a[s.id] = s; return a; }, [stars]);
  const target = useMemo(() => resolve(query, day, byAsset), [query, day, byAsset]);
  const star = target && "star" in target ? target.star : null, manager = target && "manager" in target ? target.manager : null;
  const lit = useScreen(manager ? "lit" : null, manager ? [`book-${String(manager.id % 64).padStart(2, "0")}`, "quarter"] : [], { day, manager: manager?.id ?? 0 });
  const book = useMemo(() => {
    if (!manager || !lit?.frame || (lit.frame.n && !lit.frame.names.includes("value"))) return null;
    const cik = lit.frame.floats("cik"), v = lit.frame.floats("value"), k = lit.frame.idx("as_of");
    const rows = Array.from(cik, (c, i) => ({ star: byAsset.get(String(c)), value: v[i] || 0 }));
    return { rows: rows.filter((r): r is { star: Star; value: number } => !!r.star), missing: rows.filter((r) => !r.star).length, total: rows.reduce((a, r) => a + r.value, 0), asOf: rows.length ? str(lit.frame.get(0, k)) : "" };
  }, [manager, lit, byAsset]);
  const [asked, setMode] = useState<Mode>("ret"), [only, setOnly] = useState<number | null>(null), [playing, setPlaying] = useState(false), [failed, setFailed] = useState("");
  const asOf = f?.n ? str(f.get(0, f.idx("as_of"))) : "";
  // Before anything has a year of history there is nothing to colour by but the industry.
  const known = useMemo(() => stars.some((s) => !Number.isNaN(asked === "flow" ? change(s) : s.ret)), [stars, asked]), mode = known || !stars.length ? asked : "group";
  useEffect(() => setMeta(f?.n ? `${count(f.n)} stars · ${took(res!.ms)}` : ""), [f, res, setMeta]);

  // ---------------------------------------------------------------- the drawing loop
  const [box, { w, h }] = useBox<HTMLDivElement>(), gl = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null), sky = useRef<Sky | null>(null);
  const still = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const live = useRef<Live>({ stars: [], byId: [], sel: null, near: new Set(), top: new Set(), quiet: false, hover: -1, regions: [], mode: "ret", touched: -REST, seen: true, right: 0, want: { ...HOME }, cam: { ...HOME, dist: HOME.dist * 1.7, yaw: HOME.yaw - 0.9 }, rate: 1.6 });
  const raf = useRef(0), last = useRef(0), side = useRef<HTMLElement>(null), odd = useRef(false), size = useRef({ w, h }), shown = useRef(new Set<number>());
  size.current = { w, h };
  const wake = useCallback(() => {
    if (raf.current) return;
    last.current = performance.now();
    const tick = (now: number) => {
      raf.current = 0;
      const s = sky.current, l = live.current, { w, h } = size.current;
      if (!s || w < 2 || h < 2) return;
      const dt = Math.min(0.05, Math.max(0, now - last.current) / 1000); last.current = now;
      const moving = s.step(now);
      if (l.sel) { const i = l.sel.id * 4; l.want.x = s.place[i]; l.want.y = s.place[i + 1]; l.want.z = s.place[i + 2]; }
      const idle = !still && !document.hidden && l.hover < 0 && now - l.touched > REST;
      if (idle) l.want.yaw += dt * 0.035 * Math.min(1, (now - l.touched - REST) / 2500);
      const go = toward(l.cam, l.want, still ? 0 : Math.exp(-dt * l.rate)); l.cam = go.cam;
      // When only the slow drift and the sparks are moving, every second frame is enough.
      const calm = go.done && !moving; odd.current = calm && !odd.current;
      if (!odd.current) { s.draw(l.cam, w, h, l.right, Math.min(2, window.devicePixelRatio || 1), front(l), still ? 0 : now / 1000); write(over.current!, s, l, w, h, shown.current); }
      if (moving || !go.done || (!still && l.seen)) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }, [still]);
  useEffect(() => () => { cancelAnimationFrame(raf.current); raf.current = 0; }, []);
  // Scrolled out of sight, the map stops moving.
  useEffect(() => { const o = new IntersectionObserver(([e]) => { live.current.seen = e.isIntersecting; if (e.isIntersecting) wake(); }); if (box.current) o.observe(box.current); return () => o.disconnect(); }, [box, wake]);

  // Where every star goes next: its place, its size, its colour, and how lit it is.
  const before = useRef("");
  useEffect(() => {
    if (!stars.length || !gl.current) return;
    if (!sky.current) try { sky.current = new Sky(gl.current, SLOTS); } catch (e) { setFailed(e instanceof Error ? e.message : String(e)); return; }
    const place = new Float32Array(SLOTS * 4), tint = new Float32Array(SLOTS * 4), l = live.current, held = book ? new Set(book.rows.map((r) => r.star.id)) : null, near = new Set(star?.near ?? []), weight = new Map(book?.rows.map((r) => [r.star.id, r.value / book.total]) ?? []);
    for (const s of stars) {
      if (s.id >= SLOTS) continue;
      place.set([s.x, s.y, s.z, weight.has(s.id) ? Math.max(0.004, 0.05 * Math.cbrt(weight.get(s.id)!)) : Math.max(1e-5, radius(s.value))], s.id * 4);
      const on = (only === null || s.group === only) && (!held || held.has(s.id)), light = !on && s !== star ? DIM : star ? (s === star || near.has(s.id) ? 1.25 : 0.42) : held ? 1.2 : 1;
      tint.set([...colour(s, mode), light], s.id * 4);
    }
    const links: number[] = [];
    for (const s of stars) for (const n of s.near) { const o = byId[n]; if (o && (s.id < n || !o.near.includes(s.id))) links.push(s.id, n); }
    const fresh = before.current !== asOf, first = !before.current; before.current = asOf;
    sky.current.aim({ place, tint, mood: moods(stars, tint), hub: hubs(stars, place), links: Int32Array.from(links) }, still ? 0 : first ? 1600 : fresh ? 1500 : 450, performance.now());
    sky.current.pick(Int32Array.from(star ? star.near.flatMap((n) => [star.id, n]) : []));
    Object.assign(l, { stars, byId, near, mode, quiet: !!star || !!held || only !== null, top: new Set(book?.rows.slice(0, 14).map((r) => r.star.id) ?? []), hover: byId[l.hover] ? l.hover : -1 });
    if (fresh) l.regions = regions(stars);
    wake();
  }, [stars, byId, star, book, mode, only, asOf, still, wake]);
  // Fly to what was picked; fly home when nothing is.
  const key = star ? star.asset : manager ? manager.key : "";
  useEffect(() => {
    const l = live.current; l.sel = star;
    if (star) { l.touched = performance.now(); l.rate = 2.4; // Close enough to tell its six neighbours apart, far enough to see most of them.
      const far = star.near.map((n) => byId[n]).filter((n) => n !== undefined).map((n) => Math.hypot(n.x - star.x, n.y - star.y, n.z - star.z)).sort((a, b) => a - b);
      l.want = { ...l.want, x: star.x, y: star.y, z: star.z, dist: Math.min(0.9, Math.max(CLOSEST, (far[far.length - 2] ?? 0.1) * 3.6)) }; }
    else if (l.want.x !== HOME.x || l.want.y !== HOME.y || l.want.z !== HOME.z) { l.rate = 2.6; l.want = { ...HOME, yaw: l.want.yaw, pitch: l.want.pitch }; }
    wake();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, !!star, asOf]);
  // On a wide panel the side column floats over the map; on a narrow one it sits below.
  useEffect(() => { live.current.right = side.current && side.current.offsetTop < 40 && w > SIDEBAR * 2 ? SIDEBAR : 0; wake(); }, [w, h, wake]);
  useEffect(() => { setPlaying((p) => p && !failed); }, [failed]);

  // Play: one quarter after another, each from the day it became public. The shared clock moves, so every other panel follows.
  const at = QUARTERS.findIndex((q) => q.end === asOf), due = QUARTERS.filter((q) => q.known <= day).length - 1;
  const goTo = useCallback((i: number) => set({ day: QUARTERS[i].known < FIRST_DAY ? FIRST_DAY : QUARTERS[i].known }), []);
  useEffect(() => {
    // `due` is the quarter the clock asks for, `at` the one on screen: wait until they agree.
    if (!playing || at < 0 || at !== due) return;
    if (at >= QUARTERS.length - 1) { setPlaying(false); return; }
    const id = setTimeout(() => goTo(at + 1), 1750);
    return () => clearTimeout(id);
  }, [playing, at, due, goTo]);

  // ---------------------------------------------------------------- hands
  const down = useRef(new Map<number, { x: number; y: number }>()), moved = useRef(0), pinch = useRef(0);
  const touch = () => { const l = live.current; l.touched = performance.now(); l.rate = 14; };
  const zoom = useCallback((by: number) => { const l = live.current; l.touched = performance.now(); l.rate = 10; l.want.dist = Math.min(4.5, Math.max(CLOSEST, l.want.dist * by)); wake(); }, [wake]);
  useEffect(() => {
    const el = box.current!, wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.0035))); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [box, zoom, !!f]);
  const point = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const find = (p: { x: number; y: number }) => { const s = sky.current; if (!s) return -1; const light = new Float32Array(SLOTS); for (let i = 0; i < SLOTS; i++) light[i] = s.tint[i * 4 + 3]; return under(s.place, light, matrix(live.current.cam, w, h, live.current.right), w, h, p.x, p.y, shrink(live.current.cam.dist), front(live.current), live.current.right); };
  const [hand, setHand] = useState(false);
  const onMove = (e: React.PointerEvent) => {
    const was = down.current.get(e.pointerId), l = live.current;
    if (!was) { const i = e.pointerType === "touch" ? -1 : find(point(e)); if (i !== l.hover) { l.hover = i; setHand(i >= 0); wake(); } return; }
    const dx = e.clientX - was.x, dy = e.clientY - was.y;
    was.x = e.clientX; was.y = e.clientY; moved.current += Math.abs(dx) + Math.abs(dy);
    if (moved.current < 4) return;
    touch(); l.hover = -1;
    if (down.current.size > 1) {
      const [a, b] = [...down.current.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current) zoom(pinch.current / d);
      pinch.current = d; return;
    }
    l.want.yaw -= dx * 0.0055; l.want.pitch = Math.max(-1.5, Math.min(1.5, l.want.pitch + dy * 0.0055)); wake();
  };
  const pick = (s: Star | null) => { if (s ? s.asset !== star?.asset : query) self(s ? `UNIVERSE ${link(s)}` : "UNIVERSE"); };
  const enter = (s: Star) => { if (s.kind !== "listed") open(`BOOK ${s.asset}`); else if (companyOf(s.cik)) open(`STOCK ${companyOf(s.cik)!.ticker}`); };
  const onUp = (e: React.PointerEvent) => {
    const had = down.current.delete(e.pointerId); pinch.current = 0;
    if (!had || moved.current >= 4) return;
    const i = find(point(e)); if (i >= 0) pick(byId[i] ?? null); else if (star) pick(null);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const l = live.current, turn: Record<string, [number, number]> = { ArrowLeft: [0.2, 0], ArrowRight: [-0.2, 0], ArrowUp: [0, 0.15], ArrowDown: [0, -0.15] };
    if (turn[e.key]) { touch(); l.rate = 7; l.want.yaw += turn[e.key][0]; l.want.pitch = Math.max(-1.5, Math.min(1.5, l.want.pitch + turn[e.key][1])); wake(); }
    else if (e.key === "+" || e.key === "=") zoom(0.8);
    else if (e.key === "-") zoom(1.25);
    else if (e.key === "Escape") { pick(null); setOnly(null); }
    else if (e.key === "Enter" && star) enter(star);
    else return;
    e.preventDefault();
  };

  if (failed) return <div className="empty"><b>The map could not start.</b><br />{failed}</div>;
  const sizes = GROUPS.map((_, i) => stars.reduce((a, s) => a + +(s.group === i), 0));
  return (
    <>
      <Note><b>Two companies are close here when the same fund managers own both. Nobody chose the places: they come out of {f ? count(stars.length) : "thousands of"} assets' lists of owners.</b>{" "}
        Every manager with over $100 million in US-listed shares must publish what it holds after each quarter; private shares and loans are placed by the funds that report them. A 3D picture cannot keep every distance, so the lines and the list at the side show the closest owners as calculated,
        {" "}not as drawn. Size is the money the reporting holders have in it. Drag to turn, scroll to zoom, click a star, double-click to open it. Press play to watch the owners rearrange the market, quarter by quarter.</Note>
      <div className="uni">
        <div className="space">
          <div className={`viz sky${hand ? " hand" : ""}`} ref={box} tabIndex={0} role="application" aria-label="The market in three dimensions, placed by who owns what. Arrow keys turn it, plus and minus zoom, Escape clears."
            onPointerDown={(e) => { if (!down.current.size) moved.current = 0; down.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={(e) => { down.current.delete(e.pointerId); pinch.current = 0; }} onPointerLeave={() => { if (live.current.hover >= 0) { live.current.hover = -1; wake(); } }}
            onDoubleClick={(e) => { const i = find(point(e)); if (i >= 0 && byId[i]) enter(byId[i]!); }} onKeyDown={onKey}>
            <canvas ref={gl} /><canvas ref={over} />
            {!stars.length && <Wait res={res}>Placing every company by who owns it…</Wait>}
          </div>
          <div className="quarters">
            <button className="play" aria-pressed={playing} onClick={() => { if (!playing && at >= QUARTERS.length - 1) goTo(0); setPlaying(!playing); }}>{playing ? "PAUSE" : "PLAY"}</button>
            {QUARTERS.map((q, i) => <button key={q.end} className={`q${i === at ? " on" : ""}${q.known > day ? " ahead" : ""}`} title={`Owners on ${longDate(q.end)}, public by ${longDate(q.known)}`} aria-label={`Owners on ${q.end}`} onClick={() => { setPlaying(false); goTo(i); }}>{q.end.slice(5, 7) === "03" ? <i>{q.end.slice(0, 4)}</i> : null}</button>)}
          </div>
        </div>
        <aside ref={side}>
          <div className="seg">{MODES.map((m) => <button key={m.key} title={m.what} aria-pressed={mode === m.key} onClick={() => setMode(m.key)}>{m.name}</button>)}</div>
          {mode !== asked && <p>No {asked === "ret" ? "share price here" : "list of owners here"} goes back a full year by {longDate(day)}, so this is by industry.</p>}
          {mode === "group" ? <div className="groups">{GROUPS.map((g, i) => <button key={g.name} aria-pressed={only === i} className={only !== null && only !== i ? "off" : ""} disabled={!sizes[i]} title={only === i ? "Show everything" : "Show only these"} onClick={() => setOnly(only === i ? null : i)}><i style={{ background: g.color }} />{g.name}<b>{count(sizes[i])}</b></button>)}</div>
            : <><div className="ramp-of">{mode === "ret" ? "Share price over the past year" : "Managers holding it, against a year before"}</div><div className="ramp"><span>−{FULL[mode] * 100}%</span><i /><span>+{FULL[mode] * 100}%</span></div></>}
          {star ? <StarCard {...{ star, byId, pick, enter, open }} /> : manager ? <BookCard {...{ manager, book, pick, open, clear: () => pick(null), wait: lit }} /> : target ? <Missing q={(target as { missing: string }).missing} day={day} /> : <Meaning asOf={asOf} />}
        </aside>
      </div>
    </>
  );
}

// -------------------------------------------------------------------- side

function StarCard({ star: s, byId, pick, enter, open }: { star: Star; byId: (Star | undefined)[]; pick: (s: Star | null) => void; enter: (s: Star) => void; open: Common["open"] }) {
  const near = s.near.map((n) => byId[n]).filter((n): n is Star => !!n), c = companyOf(s.cik);
  return (
    <section>
      <h3>{s.name}<button onClick={() => pick(null)} aria-label="Clear" title="Back to the whole map">✕</button></h3>
      <em>{place(s)}</em>
      <dl>
        <dt>Held by {s.kind === "listed" ? "managers" : "funds"}</dt><dd>{money(s.value)}</dd>
        <dt>How many</dt><dd>{count(s.holders)}</dd>
        <dt>A year before</dt><dd>{Number.isNaN(s.was) ? "not on the map" : <>{count(s.was)} <u className={change(s) >= 0 ? "up" : "dn"}>{signedPct(change(s), 0)}</u></>}</dd>
        {s.kind === "listed" && <><dt>Price, past year</dt><dd>{Number.isNaN(s.ret) ? "no price" : <u className={s.ret >= 0 ? "up" : "dn"}>{signedPct(s.ret, 0)}</u>}</dd></>}
      </dl>
      <div className="acts">{s.kind !== "listed" ? <><button onClick={() => enter(s)}>BOOK</button><button onClick={() => open(`MARK ${s.asset}`)}>MARK</button></> : c && <><button onClick={() => enter(s)}>STOCK</button><button onClick={() => open(`OWN ${c.ticker}`)}>OWN</button><button onClick={() => open(`PEERS ${c.ticker}`)}>PEERS</button></>}</div>
      <h4>Owners most like its own{s.kind === "listed" && ", and their past year"}</h4>
      <Rows rows={near.map((n) => ({ star: n, value: n.kind === "listed" && !Number.isNaN(n.ret) ? signedPct(n.ret, 0) : money(n.value), cls: n.kind === "listed" && !Number.isNaN(n.ret) ? (n.ret >= 0 ? "up" : "dn") : "" }))} pick={pick} />
    </section>
  );
}

type Book = { rows: { star: Star; value: number }[]; missing: number; total: number; asOf: string };
function BookCard({ manager, book, pick, open, clear, wait }: { manager: Manager; book: Book | null; pick: (s: Star) => void; open: Common["open"]; clear: () => void; wait: Parameters<typeof Wait>[0]["res"] }) {
  const by = GROUPS.map((g, i) => ({ ...g, v: book?.rows.reduce((a, r) => a + (r.star.group === i ? r.value : 0), 0) ?? 0 })).filter((g) => g.v > 0).sort((a, b) => b.v - a.v), most = by[0]?.v ?? 1;
  return (
    <section>
      <h3>{manager.name}<button onClick={clear} aria-label="Clear" title="Back to the whole map">✕</button></h3>
      {!book ? <Wait res={wait}>Reading its list…</Wait> : !book.rows.length ? <p>No list of holdings from it is public on this day. They start with the last quarter of 2024.</p> : <>
        <em>What it held on {longDate(book.asOf)}</em>
        <dl><dt>Book</dt><dd>{money(book.total)}</dd><dt>On the map</dt><dd>{count(book.rows.length)}{book.missing ? ` of ${count(book.rows.length + book.missing)}` : ""}</dd></dl>
        <div className="acts"><button onClick={() => open(`PORT ${manager.key}`)}>PORT</button></div>
        <p className="small">Only what it holds is lit, each star sized by its share of the book.</p>
        <h4>Where the money is</h4>
        <div className="where">{by.map((g) => <div key={g.name}><span>{g.name}</span><b>{Math.round((g.v / book.total) * 100)}%</b><i style={{ width: `${(g.v / most) * 100}%`, background: g.color }} /></div>)}</div>
        <h4>Largest</h4>
        <Rows rows={book.rows.slice(0, 10).map((r) => ({ star: r.star, value: money(r.value), cls: "" }))} pick={pick} />
      </>}
    </section>
  );
}
function Rows({ rows, pick }: { rows: { star: Star; value: string; cls: string }[]; pick: (s: Star) => void }) {
  return <div className="stars">{rows.map((r) => <button key={r.star.id} onClick={() => pick(r.star)} title={`${r.star.name} · ${place(r.star)}`}><i style={{ background: GROUPS[r.star.group].color }} /><span>{r.star.name}</span><b className={r.cls}>{r.value}</b></button>)}</div>;
}

/** Measured by universe/check.py. */
const TESTED: [string, number][] = [["Owners most alike", 0.124], ["…and in another sector", 0.084], ["Nearest in the picture", 0.088], ["Same sector", 0.047], ["Any two", 0.002]];
function Meaning({ asOf }: { asOf: string }) {
  return (
    <section>
      <h4>Does close mean anything?</h4>
      <p>We checked what share prices did in the half year <b>after</b> each map was public. Companies with similar owners went on to move together far more than companies in the same sector did, on all 32 maps tested.</p>
      <div className="where">{TESTED.map(([name, v]) => <div key={name}><span>{name}</span><b>{v.toFixed(2)}</b><i style={{ width: `${(v / TESTED[0][1]) * 100}%`, background: "#2784c4" }} /></div>)}</div>
      <p className="small">Average correlation of weekly moves once the whole market's move is taken out; 1 would be in step. 454 to 1,360 companies a map, those with a price nearly every week. It says they move together, not which way.</p>
      <h4>Try</h4>
      <p className="small">UNIVERSE nvidia · UNIVERSE spacex · or a manager, to light up what it owns.{asOf && ` This is who owned what on ${longDate(asOf)}.`}</p>
    </section>
  );
}

// -------------------------------------------------------------------- names over the stars

function write(cv: HTMLCanvasElement, sky: Sky, l: Live, w: number, h: number, shown: Set<number>): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext("2d")!, m = matrix(l.cam, w, h, l.right), s = scale(w - l.right, h) * shrink(l.cam.dist), wide = w - l.right, edge = front(l), room = new Room(), at = sky.place;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.textBaseline = "middle"; g.lineWidth = 1;
  const spot = (i: number) => { const [x, y, d] = project(m, at[i * 4], at[i * 4 + 1], at[i * 4 + 2], w, h); return { i, x, y, d, r: Math.max(1.2, (at[i * 4 + 3] * melt(d, edge) * s) / d) }; };
  type Spot = ReturnType<typeof spot>;
  const inside = (p: Spot) => p.d > 0.003 && melt(p.d, edge) > 0.3 && p.x > -20 && p.x < wide + 20 && p.y > -20 && p.y < h + 20;
  const label = (p: Spot, text: string, ink: string, must: boolean, font = `11.5px ${FONT}`, most = 170) => {
    g.font = font;
    const t = clip(g, text, most), tw = g.measureText(t).width, gap = p.r + 5;
    const spots = [[p.x + gap, p.y], [p.x - gap - tw, p.y], [p.x - tw / 2, p.y + gap + 5], [p.x - tw / 2, p.y - gap - 5]].filter(([x, y]) => x > 2 && x + tw < wide - 2 && y > 8 && y < h - 8);
    const free = spots.find(([x, y]) => room.take({ x, y: y - 6.5, w: tw, h: 13 }, must ? 0 : 3));
    if (!free) return false;
    const [x, y] = free;
    g.textAlign = "left"; g.lineWidth = 3; g.lineJoin = "round"; g.strokeStyle = "rgba(0,0,0,.6)"; g.strokeText(t, x, y); g.fillStyle = ink; g.fillText(t, x, y);
    return true;
  };
  const ring = (p: Spot, grow: number, ink: string) => { g.lineWidth = 1.25; g.strokeStyle = ink; g.beginPath(); g.arc(p.x, p.y, p.r + grow, 0, 7); g.stroke(); };
  const next = new Set<number>();
  if (l.sel) {
    const p = spot(l.sel.id);
    if (inside(p)) {
      ring(p, 4, "#fff"); g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 1; g.beginPath();
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(p.x + a * (p.r + 8), p.y + b * (p.r + 8)); g.lineTo(p.x + a * (p.r + 22), p.y + b * (p.r + 22)); }
      g.stroke(); label({ ...p, r: p.r + 22 }, l.sel.name, "#fff", true, `600 13px ${FONT}`, 330);
    }
    for (const n of l.near) { const o = l.byId[n]; if (!o) continue; const q = spot(n); if (inside(q)) { ring(q, 2.5, "rgba(217,237,255,.6)"); label({ ...q, r: q.r + 3 }, o.name, INK.ink, false); } }
  }
  // The names of industries, while the whole map is in view.
  if (!l.quiet && l.cam.dist > 0.75) {
    const fade = Math.min(1, (l.cam.dist - 0.75) / 0.3);
    for (const r of l.regions.slice(0, 26)) {
      const [x, y, d] = project(m, r.x, r.y, r.z, w, h); if (d < 0.1) continue;
      const depth = Math.max(0.35, Math.min(1, 1 - (d - l.cam.dist) / 1.3));
      g.font = `400 ${Math.round(9 + Math.min(2, Math.sqrt(r.n) / 9))}px ${FONT}`; g.letterSpacing = "3.5px";
      const t = r.name.toUpperCase(), tw = g.measureText(t).width;
      if (x - tw / 2 > 2 && x + tw / 2 < wide - 2 && y > 8 && y < h - 8 && room.take({ x: x - tw / 2, y: y - 8, w: tw, h: 16 }, 4)) { g.globalAlpha = fade * depth * 0.8; g.textAlign = "center"; g.lineWidth = 3; g.strokeStyle = "rgba(0,0,0,.5)"; g.strokeText(t, x, y); g.fillStyle = "#fff"; g.fillText(t, x, y); g.globalAlpha = 1; }
      g.letterSpacing = "0px";
    }
  }
  // Tickers for whatever looks largest, holding on to the ones already shown so that they do not flicker as the map turns.
  const big: (Spot & { k: number })[] = [];
  for (const o of l.stars) {
    if (sky.tint[o.id * 4 + 3] < SIDE || l.near.has(o.id) || o === l.sel) continue;
    const p = spot(o.id), first = l.top.has(o.id);
    if ((p.r > 3.4 || first) && inside(p)) big.push({ ...p, k: p.r * (shown.has(o.id) ? 1.4 : 1) + (first ? 100 : 0) });
  }
  big.sort((a, b) => b.k - a.k);
  for (const p of big.slice(0, 70)) { const o = l.byId[p.i]!; if (label(p, o.kind === "listed" ? o.tag : o.name, p.r > 7 ? INK.hi : INK.ink, false)) next.add(p.i); }
  shown.clear(); next.forEach((i) => shown.add(i));

  const o = l.byId[l.hover];
  if (!o) return;
  const p = spot(o.id); if (!inside(p)) return;
  ring(p, 3, "#fff");
  g.font = `12px ${FONT}`;
  const lines = [o.name, place(o), `${money(o.value)} held by ${count(o.holders)} ${o.kind === "listed" ? "managers" : "funds"}`, ...(l.mode === "flow" && o.was > 0 ? [`${signedPct(change(o), 0)} holders in a year`] : []), ...(Number.isNaN(o.ret) ? [] : [`${signedPct(o.ret, 0)} past year`])];
  const tw = Math.min(wide - 8, Math.max(...lines.map((t) => g.measureText(t).width)) + 18), th = lines.length * 15 + 10, tx = Math.max(4, Math.min(p.x + p.r + 12, wide - tw - 4)), ty = Math.max(4, Math.min(p.y + 10, h - th - 4));
  plate(g, tx, ty, tw, th); g.lineWidth = 1; g.textAlign = "left";
  lines.forEach((t, i) => { g.fillStyle = i ? INK.ink : INK.hi; g.fillText(clip(g, t, tw - 14), tx + 9, ty + 13 + i * 15); });
}
