// SCREEN: type a rule, see who passes today, and see what the same rule would have picked at every month end since 2019,
// using only the accounts that were public at the time.
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Answers, useScreen } from "../state";
import type { Cmd } from "../commands";
import type { Frame } from "../db";
import { Note } from "../Note";
import { Grid, type Col } from "../grid/Grid";
import { Cell } from "../viz/Book";
import { Plot } from "../viz/Plot";
import { FONT, INK, logTicks, niceTicks, useBox, useDraw } from "../viz/canvas";
import { companyOf, industry, industryNo, useCompanies } from "./companies";
import { parseRule, RuleError, Sheet, type Rule } from "./rule";
import { COLUMNS, EXAMPLES, FIELD, FIELDS, table, type Field } from "./fields";
import { Wait, type Common } from "./parts";
import { count, longDate, pct, SERIES, signedPct, str } from "../format";

const sheetOf = (f: Frame, month: ArrayLike<number>) => {
  const k = f.idx("cik"), cik = Array.from({ length: f.n }, (_, i) => Number(f.get(i, k)));
  return { cik, sheet: new Sheet(new Map(FIELDS.map((x) => [x.k, f.floats(x.k)])), month, cik.map((c) => industryNo(companyOf(c)?.sic ?? 0))) };
};
type Read = { rule: Rule } | { error: string; at: number };
const read = (src: string): Read => { try { return { rule: parseRule(src, COLUMNS) }; } catch (e) { return { error: e instanceof Error ? e.message : String(e), at: e instanceof RuleError ? e.at : 0 }; } };

export function ScreenScreen({ day, open, self, setMeta, cmd }: Common & { cmd: Extract<Cmd, { verb: "SCREEN" }> }) {
  const [src, setSrc] = useState(cmd.rule), [good, setGood] = useState(cmd.rule), [x, setX] = useState("pe"), [y, setY] = useState("growth"), [view, setView] = useState<"list" | "map">("list");
  useEffect(() => { setSrc(cmd.rule); setGood(cmd.rule); }, [cmd.rule]);
  const ready = useCompanies(), res = useScreen("universe", ["metrics", "months"], { day }), got = read(src), answers = useContext(Answers);
  const edit = (v: string) => { setSrc(v); if ("rule" in read(v)) setGood(v); };      // half-typed rules leave the last whole one on screen
  const by = FIELD.has(cmd.by) ? cmd.by : "cap", now = useMemo(() => (res?.frame && ready ? { f: res.frame, ...sheetOf(res.frame, new Uint8Array(res.frame.n)) } : null), [res?.frame, ready]);
  const rule = useMemo(() => read(good), [good]);
  const hit = useMemo(() => {
    if (!now || !("rule" in rule)) return null;
    const t0 = performance.now(), r = now.sheet.test(rule.rule), ms = performance.now() - t0, rows: number[] = [];
    r.pass.forEach((p, i) => { if (p && companyOf(now.cik[i])) rows.push(i); });
    const v = now.f.floats(by), dir = cmd.up ? 1 : -1;
    rows.sort((a, b) => (Number.isNaN(v[a]) ? 1 : Number.isNaN(v[b]) ? -1 : dir * (v[a] - v[b])));
    const show = [...new Set([by, "cap", ...rule.rule.fields, "pe", "growth", "margin", "ret"])].filter((k) => FIELD.has(k)).slice(0, 12);
    const cols: Record<string, ArrayLike<unknown>> = { ticker: rows.map((i) => companyOf(now.cik[i])!.ticker), name: rows.map((i) => companyOf(now.cik[i])!.name), industry: rows.map((i) => industry(companyOf(now.cik[i])!.sic)) };
    for (const k of show) { const c = now.f.floats(k); cols[k] = rows.map((i) => c[i]); }
    return { frame: table(cols), pass: r.pass, show, ms, n: rows.length };
  }, [now, rule, by, cmd.up]);
  const past = useReplay(day, rule, ready && !!now);
  useEffect(() => { if (hit) answers.set("screen", hit.frame); }, [hit, answers]);
  useEffect(() => setMeta(res?.frame && hit ? `${count(hit.n)} of ${count(res.frame.n)} pass · ${hit.ms < 1 ? "under 1" : hit.ms.toFixed(0)} ms` : ""), [res, hit, setMeta]);
  const cols = useMemo((): Col[] => [{ key: "ticker", label: "Ticker", width: 66, sort: "text" }, { key: "name", label: "Company", width: 168, sort: "text" }, { key: "industry", label: "Industry", width: 104, sort: "text" },
    ...(hit?.show ?? []).map((k): Col => { const f = FIELD.get(k)!; return { key: k, label: f.label, width: Math.max(82, f.label.length * 7 + 18), align: "right", sort: "num", fmt: (v) => (v == null ? "–" : f.fmt(Number(v))) }; })], [hit?.show.join()]);
  const [sel, setSel] = useState<number | null>(null);
  useEffect(() => setSel(null), [hit]);
  const store = () => { if ("rule" in got) self(`SCREEN ${src.trim()}${cmd.by !== "cap" || cmd.up ? ` BY ${by}${cmd.up ? " ASC" : ""}` : ""}`); };
  return (
    <div className="scr">
      <Note>
        <b>Type any rule. It is compiled to machine code in your browser and tested on every company, now and at every month end since 2019.</b> Use and, or, not, brackets, + − × ÷, and the figures listed under the box. Each company is priced at the latest month end.
        <b> rank(x)</b> is a company's place in the market from 0 to 1, <b>median(x)</b> the middle of the market and <b>industry(x)</b> the middle of its industry. Sizes take K, M, B, T and %. A figure a company did not report never passes.
      </Note>
      <div className="rule">
        <span aria-hidden="true">›</span>
        <input value={src} spellCheck={false} autoComplete="off" aria-label="Rule" aria-invalid={"error" in got} onChange={(e) => edit(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { store(); e.currentTarget.blur(); } }} onBlur={store} />
        {"error" in got ? <p className="bad"><i style={{ width: `${got.at}ch` }} />▲ {got.error}</p> : <p>{rule && "rule" in rule && rule.rule.fields.map((k) => <span key={k}><b>{k}</b> {FIELD.get(k)?.what}</span>)}</p>}
      </div>
      <div className="seg chips">{EXAMPLES.map(([name, r]) => <button key={name} aria-pressed={src === r} title={r} onClick={() => self(`SCREEN ${r}`)}>{name}</button>)}
        <details><summary>All figures</summary><div>{FIELDS.map((f) => <button key={f.k} title={f.what} onClick={() => edit(`${src.trim()} and ${f.k} > `)}><b>{f.k}</b> {f.what}</button>)}</div></details></div>
      {!now || !hit ? <Wait res={res}>Loading every company's accounts (10 MB, once)…</Wait> : <div className="scrb">
        <section>
          <div className="seg"><button aria-pressed={view === "list"} onClick={() => setView("list")}>{count(hit.n)} companies</button><button aria-pressed={view === "map"} onClick={() => setView("map")}>The whole market</button>
            {view === "map" && <>{([["across", x, setX], ["up", y, setY]] as const).map(([name, v, put]) => <label key={name}>{name} <select value={v} onChange={(e) => put(e.target.value)}>{FIELDS.map((f) => <option key={f.k} value={f.k}>{f.label}</option>)}</select></label>)}</>}
            {view === "list" && <span>{longDate(day)} · double-click a company to open it</span>}</div>
          {view === "list" ? (hit.n ? <Grid key={`${by}${cmd.up}`} frame={hit.frame} cols={cols} selected={sel} onSelect={setSel} onOpen={(r) => open(`STOCK ${str(hit.frame.get(r, 0))}`)} /> : <div className="empty">No company passes on {longDate(day)}.</div>)
            : <Field2 f={now.f} cik={now.cik} pass={hit.pass} x={FIELD.get(x)!} y={FIELD.get(y)!} open={open} />}
        </section>
        <section><Past {...past} /></section>
      </div>}
    </div>
  );
}

// ---------------------------------------------------------------- the market as a scatter

function Field2({ f, cik, pass, x, y, open }: { f: Frame; cik: number[]; pass: Uint8Array; x: Field; y: Field; open: Common["open"] }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [m, setM] = useState<[number, number] | null>(null);
  const L = 56, R = 12, T = 22, B = 22;
  const d = useMemo(() => {
    const a = f.floats(x.k), b = f.floats(y.k), cap = f.floats("cap"), rows: number[] = [];
    for (let i = 0; i < f.n; i++) if (Number.isFinite(a[i]) && Number.isFinite(b[i]) && cap[i] > 0 && (!x.log || a[i] > 0) && (!y.log || b[i] > 0) && companyOf(cik[i])) rows.push(i);
    // The middle 96% fills the chart; anything beyond is pinned to its edge.
    const edge = (v: Float32Array, log?: boolean): [number, number] => { const s = rows.map((i) => v[i]).sort((p, q) => p - q), lo = s[Math.floor(s.length * 0.02)], hi = s[Math.floor(s.length * 0.98)]; return log ? [lo, Math.max(hi, lo * 1.5)] : [lo, hi > lo ? hi : lo + 1]; };
    rows.sort((p, q) => pass[p] - pass[q] || cap[q] - cap[p]);
    return { a, b, cap, rows, ex: rows.length ? edge(a, x.log) : [0, 1], ey: rows.length ? edge(b, y.log) : [0, 1] };
  }, [f, cik, pass, x, y]);
  const to = (v: number, [lo, hi]: number[], log?: boolean) => { const t = log ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo); return Math.min(1, Math.max(0, t)); };
  const px = (i: number) => L + to(d.a[i], d.ex, x.log) * (w - L - R), py = (i: number) => h - B - to(d.b[i], d.ey, y.log) * (h - T - B), size = (i: number) => 1.5 + Math.min(12, Math.sqrt(d.cap[i] / 1.5e10));
  const hot = useMemo(() => { if (!m || w < 80) return -1; let best = 22, at = -1; for (const i of d.rows) { const r = Math.hypot(px(i) - m[0], py(i) - m[1]) - size(i) - (pass[i] ? 3 : 0); if (r < best) { best = r; at = i; } } return at; }, [m, d, w, h]);
  useDraw(cv, w, h, (g) => {
    if (w < 80 || h < 80) return;
    g.font = `10px ${FONT}`; g.lineWidth = 1;
    const ticks = (e: number[], log?: boolean, n = 5) => (log && e[1] / e[0] > 4 ? logTicks(e[0], e[1]) : niceTicks(e[0], e[1], n));
    let last = 1e9; g.textAlign = "right"; for (const t of ticks(d.ey, y.log, h / 50)) { const p = Math.round(h - B - to(t, d.ey, y.log) * (h - T - B)) + 0.5; if (last - p < 14) continue; last = p; g.strokeStyle = t === 0 ? INK.axis : INK.line; g.beginPath(); g.moveTo(L, p); g.lineTo(w - R, p); g.stroke(); g.fillStyle = INK.low; g.fillText(y.fmt(t), L - 6, p); }
    last = -1e9; g.textAlign = "center"; for (const t of ticks(d.ex, x.log, w / 90)) { const p = Math.round(L + to(t, d.ex, x.log) * (w - L - R)) + 0.5, half = g.measureText(x.fmt(t)).width / 2; if (p - half < last + 8 || p + half > w) continue; last = p + half; g.strokeStyle = t === 0 ? INK.axis : INK.line; g.beginPath(); g.moveTo(p, T); g.lineTo(p, h - B); g.stroke(); g.fillStyle = INK.low; g.fillText(x.fmt(t), p, h - 9); }
    for (const i of d.rows) { const on = pass[i]; g.globalAlpha = on ? 0.85 : 0.3; g.fillStyle = on ? SERIES[0] : INK.low; g.beginPath(); g.arc(px(i), py(i), size(i), 0, 7); g.fill(); if (on) { g.globalAlpha = 1; g.strokeStyle = "#000"; g.stroke(); } }
    g.globalAlpha = 1; g.textAlign = "left"; g.fillStyle = SERIES[0]; g.fillRect(L, 6, 8, 8); g.fillStyle = INK.mid; g.fillText("passes", L + 12, 10); g.fillStyle = INK.low; g.fillRect(L + 58, 6, 8, 8); g.fillStyle = INK.mid; g.fillText(`does not · ${y.label} up, ${x.label} across, size is market value`, L + 70, 10);
    // Names on the largest that pass, where there is room.
    const used: number[][] = []; for (const i of d.rows.filter((i) => pass[i]).sort((a, b) => d.cap[b] - d.cap[a]).slice(0, 60)) { const s = companyOf(cik[i])!.ticker, a = px(i) + size(i) + 3, b = py(i), tw = g.measureText(s).width; if (a + tw > w - R || used.some((u) => a < u[0] + u[2] + 4 && a + tw + 4 > u[0] && Math.abs(b - u[1]) < 11)) continue; used.push([a, b, tw]); g.fillStyle = INK.ink; g.fillText(s, a, b); }
    if (hot < 0) return;
    const c = companyOf(cik[hot])!, text = [`${c.ticker} · ${c.name}`, `${x.label} ${x.fmt(d.a[hot])}`, `${y.label} ${y.fmt(d.b[hot])}`, `Market value ${FIELD.get("cap")!.fmt(d.cap[hot])}`], tw = Math.max(...text.map((t) => g.measureText(t).width)) + 16, p = px(hot), q = py(hot), tx = p + 14 + tw > w ? Math.max(2, p - 14 - tw) : p + 14, ty = Math.min(h - 62, Math.max(2, q - 28));
    g.strokeStyle = "#fff"; g.beginPath(); g.arc(p, q, size(hot) + 2, 0, 7); g.stroke(); g.fillStyle = "#000"; g.fillRect(tx, ty, tw, 60); g.strokeRect(tx + 0.5, ty + 0.5, tw - 1, 59);
    text.forEach((t, i) => { g.fillStyle = i ? INK.ink : INK.hi; g.fillText(t, tx + 8, ty + 11 + i * 13); });
  }, [d, hot, pass, x, y]);
  return <div className="viz pick" ref={box} role="img" aria-label={`Every company by ${x.label} and ${y.label}`} onPointerMove={(e) => { const b = box.current!.getBoundingClientRect(); setM([e.clientX - b.left, e.clientY - b.top]); }} onPointerLeave={() => setM(null)} onClick={() => { if (hot >= 0) open(`STOCK ${companyOf(cik[hot])!.ticker}`); }}><canvas ref={cv} /></div>;
}

// ---------------------------------------------------------------- the same rule at every month end

type Months = { at: number[]; n: number[]; rule: number[]; market: number[] };
type Replay = { state: "wait" | "load" | "ready"; error?: string; m?: Months; tested?: number; hits?: number; gone?: number; ms?: number };
const end = (month: number) => Date.UTC(Math.floor(month / 12), (month % 12) + 1, 0);

function useReplay(day: string, rule: Read, go: boolean): Replay {
  const [rest, setRest] = useState<string | null>(null);         // the clock, once it has stopped moving
  useEffect(() => { if (!go) return; const id = setTimeout(() => setRest(day), rest ? 700 : 150); return () => clearTimeout(id); }, [day, go]);
  const res = useScreen(rest ? "panel" : null, ["metrics", "months"], { day: rest ?? day });
  const big = useMemo(() => { const f = res?.frame; if (!f) return null; const month = f.floats("month"); return { month, next: f.floats("next"), cap: f.floats("cap"), ...sheetOf(f, month) }; }, [res?.frame]);
  return useMemo((): Replay => {
    if (res?.error) return { state: "wait", error: res.error };
    if (!big || !("rule" in rule)) return { state: "load" };
    const t0 = performance.now(), r = big.sheet.test(rule.rule), ms = performance.now() - t0, m: Months = { at: [], n: [], rule: [], market: [] }, N = big.month.length, last = N ? big.month[N - 1] : 0;
    let gone = 0;
    for (let i = 0; i < N;) {
      const now = big.month[i]; let n = 0, a = 0, b = 0, c = 0, d = 0;
      for (; i < N && big.month[i] === now; i++) {
        const p = r.pass[i], x = big.next[i], w = big.cap[i]; n += p;
        if (Number.isNaN(x)) { if (p && now < last) gone++; continue; }
        c += w; d += w * x; if (p) { a += w; b += w * x; }
      }
      m.at.push(now); m.n.push(n); m.rule.push(now < last ? (a ? b / a : 0) : NaN); m.market.push(now < last && c ? d / c : NaN);
    }
    return { state: "ready", m, tested: N, hits: r.hits, gone, ms };
  }, [big, rule, res?.error]);
}

function Past({ state, error, m, tested, hits, gone, ms }: Replay) {
  const v = useMemo(() => {
    if (!m || m.at.length < 3) return null;
    const x = [end(m.at[0])], a = [100], b = [100], years = new Map<number, { a: number; b: number; n: number; k: number }>(); let ahead = 0, k = 0;
    for (let i = 0; i + 1 < m.at.length; i++) {
      if (Number.isNaN(m.rule[i])) continue;
      const t = end(m.at[i] + 1), y = new Date(t).getUTCFullYear(), o = years.get(y) ?? { a: 1, b: 1, n: 0, k: 0 };
      o.a *= 1 + m.rule[i]; o.b *= 1 + m.market[i]; o.n += m.n[i]; o.k++; years.set(y, o);
      x.push(t); a.push(a[a.length - 1] * (1 + m.rule[i])); b.push(b[b.length - 1] * (1 + m.market[i])); k++; if (m.n[i] && m.rule[i] > m.market[i]) ahead++;
    }
    let worst = 0, top = 0; for (const p of a) { top = Math.max(top, p); worst = Math.min(worst, p / top - 1); }
    return { grow: [{ id: "a", label: "Passed the rule", color: SERIES[0], x, y: a }, { id: "b", label: "Whole market", color: SERIES[1], x, y: b }], passed: [{ id: "n", label: "Companies", color: SERIES[0], x: m.at.map(end), y: m.n, step: true, area: true }],
      years: [...years], a: a[a.length - 1] / 100, b: b[b.length - 1] / 100, span: k / 12, ahead: ahead / k, worst };
  }, [m]);
  if (error) return <div className="empty"><b>The history did not load.</b><br />{error}</div>;
  if (state !== "ready") return <div className="empty">Rebuilding every month end from what was public at the time…</div>;
  if (!v) return <div className="empty">Fewer than three month ends by this date. Move the clock later.</div>;
  if (!hits) return <div className="empty">No company passed at any month end.</div>;
  const rate = (g: number) => g ** (1 / v.span) - 1;
  return (
    <>
      <div className="tele"><Cell k="Passed the rule, a year" v={signedPct(rate(v.a))} big /><Cell k="Whole market, a year" v={signedPct(rate(v.b))} /><Cell k="Months ahead of the market" v={pct(v.ahead)} /><Cell k="Worst fall" v={signedPct(v.worst, 0)} /><Cell k="Tested" v={`${count(tested)} in ${ms! < 1 ? "<1" : ms!.toFixed(0)} ms`} note="company-months" /></div>
      <Plot lines={v.grow} time log fmt={(x) => x.toFixed(0)} title="100 at the start, re-picked every month end" label="Growth of companies passing the rule against the market" />
      <div className="short"><Plot lines={v.passed} time zero fmt={count} title="Companies passing" label="How many passed each month" /></div>
      <div className="scroll low"><table className="dt"><thead><tr><th>Year</th>{v.years.map(([y, o]) => <th key={y}>{y}{o.k < 12 ? "*" : ""}</th>)}</tr></thead><tbody>
        <tr><td>Rule</td>{v.years.map(([y, o]) => <td key={y}>{signedPct(o.a - 1, 0)}</td>)}</tr><tr><td>Market</td>{v.years.map(([y, o]) => <td key={y}>{signedPct(o.b - 1, 0)}</td>)}</tr>
        <tr><td>Difference</td>{v.years.map(([y, o]) => <td key={y}><i className={o.a >= o.b ? "up" : "dn"}>{o.a >= o.b ? "▲" : "▼"}</i> {signedPct(o.a - o.b, 0)}</td>)}</tr><tr><td>Companies</td>{v.years.map(([y, o]) => <td key={y}>{count(Math.round(o.n / o.k))}</td>)}</tr></tbody></table>
        <p className="say dim">Weighted by market value. Price change only: no dividends, no trading costs, no tax. {gone ? `${count(gone)} picks had no price a month later, mostly takeovers and failures, and are left out. ` : ""}* part of a year. <b>A rule chosen because it did well here will usually do worse next.</b></p></div>
    </>
  );
}
