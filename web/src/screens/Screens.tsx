// The screens. Each one is a SQL file in sql/ (the same file the Python tests run) plus a view.
// Every query goes through visible(:day), so nothing here can show a figure the clock has not reached.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Note } from "../Note";
import type { Frame, Kind } from "../db";
import type { Cmd } from "../commands";
import { useScreen, type Result } from "../state";
import { Grid, type Col } from "../grid/Grid";
import { Lines, Legend, type Series } from "../charts/Lines";
import { Proof, type ProofSpec } from "../Proof";
import { findAsset, findHolder, labelOf } from "../directory";
import { money, pct, price, sharePrice, signedPct, count, str, num, longDate, SERIES, OTHER, STATUS } from "../format";

export type Open = (cmd: string, how?: "link" | "split") => void;
type Props = { day: string; open: Open; setMeta: (m: string) => void };

// ---------------------------------------------------------------- shared bits

function Body({ res, children, empty }: { res: Result | null; children: (f: Frame) => ReactNode; empty?: ReactNode }) {
  if (!res) return <div className="empty">Loading…</div>;
  if (res.error) return <div className="empty"><b>Query failed.</b><br />{res.error}</div>;
  if (!res.frame || res.frame.n === 0) return <div className="empty">{empty ?? "Nothing public by this date."}</div>;
  return <>{children(res.frame)}</>;
}

/** Report a line for the panel header (after render, never during it). */
function useMeta(setMeta: (m: string) => void, text: string) {
  useEffect(() => setMeta(text), [setMeta, text]);
}

const meta = (res: Result | null, label = "rows") =>
  res?.frame ? `${count(res.frame.n)} ${label} · ${res.ms.toFixed(0)} ms` : res?.error ? "error" : "…";

function ratioStatus(r: number | null): { color: string; text: string } | null {
  if (r == null) return null;
  if (r >= 1) return { color: STATUS.critical, text: "▲ Over equity" };
  if (r >= 0.5) return { color: STATUS.serious, text: "◆ Over half" };
  if (r >= 0.25) return { color: STATUS.warning, text: "● Over a quarter" };
  return null;
}

const unit = (kind: string) => (kind === "loan" ? "% of face" : kind === "share" ? "$ per share" : "$");
const fmtFor = (kind: string) => (kind === "loan" ? (v: unknown) => price(v) : kind === "share" ? sharePrice : money);
const kindOf = (key: string): Kind | null => (key.startsWith("bank:") ? "bank" : key.startsWith("loan:") ? "loan" : key.startsWith("share:") ? "share" : null);

/** Holder colours follow first appearance, then name: a holder keeps its colour as the clock moves. */
function colourByFirstSeen(ids: { id: string; first: string; name: string }[]): Map<string, string> {
  const order = [...ids].sort((a, b) => a.first.localeCompare(b.first) || a.name.localeCompare(b.name));
  return new Map(order.map((x, i) => [x.id, i < SERIES.length ? SERIES[i] : OTHER]));
}

function useSelection() {
  const [sel, setSel] = useState<number | null>(null);
  return { sel, setSel };
}

function Missing({ setMeta, children }: { setMeta: (m: string) => void; children: ReactNode }) {
  useMeta(setMeta, "");
  return <div className="empty">{children}</div>;
}

// ---------------------------------------------------------------- BANK

export function BankScreen({ day, open, cmd, setMeta }: Props & { cmd: Extract<Cmd, { verb: "BANK" }> }) {
  const res = useScreen("bank", ["bank"], { day, max_age_days: 200, min_assets: cmd.minAssets });
  const { sel, setSel } = useSelection();
  useMeta(setMeta, meta(res, "banks"));
  const cols: Col[] = useMemo(() => [
    { key: "rank", label: "#", width: 36, align: "right", fmt: (_v, r) => String(r + 1) },
    { key: "asset_name", label: "Bank", width: 210, sort: "text" },
    { key: "loss_to_equity", label: "Hidden loss / equity", width: 150, align: "right", fmt: (v) => pct(v),
      bar: (v) => { const x = num(v); return x == null ? null : { frac: x / 1.2, color: ratioStatus(x)?.color ?? "#4c5862" }; }, sort: "num" },
    { key: "flag", label: "Flag", width: 136, fmt: (_v, r) => ratioStatus(num(res?.frame?.get(r, res.frame.idx("loss_to_equity"))))?.text ?? "",
      ink: (_v, r) => ratioStatus(num(res?.frame?.get(r, res.frame.idx("loss_to_equity"))))?.color ?? null },
    { key: "loss", label: "Hidden loss", width: 92, align: "right", fmt: money, sort: "num" },
    { key: "equity", label: "Equity", width: 86, align: "right", fmt: money, sort: "num" },
    { key: "deposits", label: "Deposits", width: 90, align: "right", fmt: money, sort: "num" },
    { key: "assets", label: "Assets", width: 86, align: "right", fmt: money, sort: "num" },
    { key: "as_of", label: "Quarter", width: 92, sort: "text" },
    { key: "known_since", label: "Public since", width: 98, sort: "text" },
  ], [res]);
  const f = res?.frame;
  const proof = f && sel != null ? bankProof(f.rows()[sel]) : null;
  const top = f && f.n ? f.rows()[0] : null;
  return (
    <>
      <Note>
        {top && num(top.loss_to_equity)! >= 1 && (
          <><b style={{ color: STATUS.critical }}>▲ {str(top.asset_name)}: hidden losses were {pct(top.loss_to_equity)} of equity.</b>{" "}</>
        )}
        Held-to-maturity bonds sit on a bank's books at cost; any fall in their market value is disclosed in a note,
        not taken from equity. Ranked by that hidden loss against equity, using filings public by <b>{longDate(day)}</b>
        {cmd.minAssets ? <> · assets ≥ {money(cmd.minAssets)}</> : null}.
      </Note>
      <Body res={res} empty="No bank had both figures public by this date.">
        {(frame) => (
          <Grid frame={frame} cols={cols} selected={sel} onSelect={setSel}
            onOpen={(r) => open(`MARK ${str(frame.get(r, frame.idx("asset")))}`)}
            footer="Click a row for the proof · Enter opens its quarters" />
        )}
      </Body>
      {proof && <Proof p={proof} onClose={() => setSel(null)} />}
    </>
  );
}

function bankProof(r: Record<string, unknown>): ProofSpec {
  const lines: [string, string][] = [];
  if (r.cost != null) lines.push(["Bonds held to maturity, at cost", money(r.cost)]);
  if (r.fair != null) lines.push(["Same bonds, at fair value", money(r.fair)]);
  lines.push(["Unrecognised loss (as reported)", money(r.loss)]);
  lines.push(["Shareholders' equity", money(r.equity)]);
  return {
    title: str(r.asset_name), lines, result: ["Hidden loss ÷ equity", pct(r.loss_to_equity, 1)],
    why: num(r.loss_to_equity)! >= 1
      ? "Above 100%: had the bank been forced to sell these bonds, the loss would have used up all of its equity."
      : "The share of equity that would vanish if these bonds had to be sold at market prices.",
    cik: r.cik, accession: r.accession, filed: r.known_since, asOf: r.as_of, form: "10-Q / 10-K", filer: str(r.asset_name),
  };
}

// ---------------------------------------------------------------- MARK (dispatch)

export function MarkScreen(p: Props & { cmd: Extract<Cmd, { verb: "MARK" }> }) {
  const hit = findAsset(p.day, p.cmd.query);
  if (!hit) return <Missing setMeta={p.setMeta}>Nothing called <b>{p.cmd.query}</b> is public by {longDate(p.day)}.<br />Try the command line's suggestions.</Missing>;
  const kind = kindOf(hit.key)!;
  return kind === "bank" ? <BankHist {...p} asset={hit.key} name={hit.name} /> : <AssetMark {...p} asset={hit.key} name={hit.name} kind={kind} />;
}

function BankHist({ day, asset, name, setMeta }: Props & { asset: string; name: string }) {
  const res = useScreen("bankhist", ["bank"], { day, asset });
  const { sel, setSel } = useSelection();
  useMeta(setMeta, meta(res, "quarters"));
  const f = res?.frame;
  const rows = useMemo(() => (f ? f.rows() : []), [f]);
  const pts = rows.filter((r) => r.loss_to_equity != null).map((r) => ({ t: str(r.as_of), v: num(r.loss_to_equity)! }));
  const series: Series[] = pts.length ? [{ id: asset, label: "Hidden loss / equity", color: SERIES[0], points: pts }] : [];
  const last = [...rows].reverse().find((r) => r.loss_to_equity != null);
  const cols: Col[] = useMemo(() => [
    { key: "as_of", label: "Quarter", width: 92, sort: "text" },
    { key: "loss_to_equity", label: "Loss / equity", width: 120, align: "right", fmt: (v) => pct(v),
      bar: (v) => { const x = num(v); return x == null ? null : { frac: x / 1.2, color: ratioStatus(x)?.color ?? "#4c5862" }; }, sort: "num" },
    { key: "loss", label: "Hidden loss", width: 92, align: "right", fmt: money, sort: "num" },
    { key: "equity", label: "Equity", width: 86, align: "right", fmt: money, sort: "num" },
    { key: "cost", label: "HTM at cost", width: 92, align: "right", fmt: money, sort: "num" },
    { key: "deposits", label: "Deposits", width: 90, align: "right", fmt: money, sort: "num" },
    { key: "known_since", label: "Public since", width: 98, sort: "text" },
  ], []);
  const r = f && sel != null ? rows[sel] : null;
  const from = pts.length ? pts[Math.max(0, pts.length - 24)].t : undefined;
  return (
    <>
      <Note>
        <b>{name}</b> · quarter by quarter, as known on {longDate(day)}.
        {last && <> Latest: hidden losses <b style={{ color: ratioStatus(num(last.loss_to_equity))?.color }}>{pct(last.loss_to_equity)}</b> of equity at {longDate(str(last.as_of))}, public since {longDate(str(last.known_since))}.</>}
      </Note>
      <Body res={res} empty={`${name} has no held-to-maturity figures public by this date.`}>
        {(frame) => (
          <>
            <Lines series={series} day={day} from={from} fmt={(v) => pct(v)} refLine={{ v: 1, label: "Losses = all equity" }} yMin={0} />
            <div style={{ flex: 1, minHeight: 120, display: "flex" }}>
              <Grid frame={frame} cols={cols} selected={sel} onSelect={setSel} initialSort={{ key: "as_of", desc: true }} />
            </div>
          </>
        )}
      </Body>
      {r && <Proof p={bankProof({ ...r, asset_name: name, cik: asset.split(":")[1] })} onClose={() => setSel(null)} />}
    </>
  );
}

function AssetMark({ day, asset, name, kind, open, setMeta }: Props & { asset: string; name: string; kind: Kind }) {
  const res = useScreen("mark", [kind], { day, asset });
  const hist = useScreen("history", [kind], { day, asset });
  const { sel, setSel } = useSelection();
  useMeta(setMeta, meta(res, kind === "loan" ? "lenders" : "holdings"));
  const fmt = fmtFor(kind);
  const f = res?.frame;
  const h = hist?.frame;

  const { series, band } = useMemo(() => {
    if (!h) return { series: [] as Series[], band: undefined };
    const rows = h.rows();
    // One point per holder per period (a holder with two share classes gets their mean).
    const by = new Map<string, { name: string; pts: Map<string, number[]>; first: string }>();
    for (const r of rows) {
      const id = str(r.holder);
      let e = by.get(id);
      if (!e) by.set(id, (e = { name: str(r.holder_name), pts: new Map(), first: str(r.known_since) }));
      if (str(r.known_since) < e.first) e.first = str(r.known_since);
      const t = str(r.as_of);
      (e.pts.get(t) ?? e.pts.set(t, []).get(t)!).push(num(r.value)!);
    }
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    if (by.size <= SERIES.length) {
      const colours = colourByFirstSeen([...by].map(([id, e]) => ({ id, first: e.first, name: e.name })));
      const series = [...by].map(([id, e]) => ({
        id, label: e.name, color: colours.get(id)!,
        points: [...e.pts].sort((a, b) => a[0].localeCompare(b[0])).map(([t, v]) => ({ t, v: mean(v) })),
      })).sort((a, b) => a.label.localeCompare(b.label));
      return { series, band: undefined };
    }
    // Many holders (private shares held by hundreds of funds): the median per period and the range.
    const per = new Map<string, number[]>();
    for (const e of by.values()) for (const [t, v] of e.pts) (per.get(t) ?? per.set(t, []).get(t)!).push(mean(v));
    const ts = [...per.keys()].sort().filter((t) => per.get(t)!.length >= 3);
    const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    return {
      series: [{ id: "median", label: `Median of ${by.size} holders`, color: SERIES[0], points: ts.map((t) => ({ t, v: med(per.get(t)!), note: `${per.get(t)!.length} holders` })) }],
      band: ts.map((t) => ({ t, lo: Math.min(...per.get(t)!), hi: Math.max(...per.get(t)!) })),
    };
  }, [h]);

  const cols: Col[] = useMemo(() => [
    { key: "holder_name", label: kind === "loan" ? "Lender" : "Fund", width: 220, sort: "text" },
    { key: "value", label: unit(kind), width: 96, align: "right", fmt, sort: "num" },
    ...(kind === "share" ? [{ key: "detail", label: "Class as filed", width: 170, sort: "text" as const }] : [{ key: "detail", label: "Largest fund", width: 200, sort: "text" as const }]),
    { key: "weight", label: kind === "loan" ? "Face held" : "Shares", width: 96, align: "right", fmt: kind === "loan" ? money : count, sort: "num" },
    { key: "as_of", label: "Period", width: 92, sort: "text" },
    { key: "known_since", label: "Public since", width: 98, sort: "text" },
    { key: "age_days", label: "Age (d)", width: 64, align: "right", sort: "num" },
  ], [kind, fmt]);

  const vals = f ? Array.from({ length: f.n }, (_, i) => num(f.get(i, f.idx("value")))!).filter((x) => x != null) : [];
  const lo = vals.length ? Math.min(...vals) : null, hi = vals.length ? Math.max(...vals) : null;
  const r = f && sel != null ? f.rows()[sel] : null;
  return (
    <>
      <Note>
        <b>{name}</b> · {kind === "loan" ? "private loan" : "private company share"} ·{" "}
        {f && f.n ? <>{f.n} {kind === "loan" ? "lender groups" : "fund holdings"} value it between <b>{fmt(lo)}</b> and <b>{fmt(hi)}</b> ({unit(kind)}).</> : null}
        {kind === "share" && " Classes carry different rights, so compare like with like."}
        {" "}Differences are a place to dig, not a signal.
      </Note>
      <Body res={res} empty={`No holder had reported ${name} by this date.`}>
        {(frame) => (
          <>
            {series.length > 0 && <><Lines series={series} band={band} day={day} fmt={(v) => fmt(v)} /><Legend series={series} /></>}
            <div style={{ flex: 1, minHeight: 120, display: "flex" }}>
              <Grid frame={frame} cols={cols} selected={sel} onSelect={setSel}
                onOpen={(i) => open(`FUND ${str(frame.get(i, frame.idx("holder")))}`)}
                footer="Click for the filing · Enter opens the holder" />
            </div>
          </>
        )}
      </Body>
      {r && <Proof onClose={() => setSel(null)} p={{
        title: `${str(r.holder_name)} on ${name}`,
        lines: [
          ["Holder", str(r.holder_name)], ["As filed", str(r.detail)],
          [kind === "loan" ? "Face amount held" : "Shares held", kind === "loan" ? money(r.weight) : count(r.weight)],
          ["Period", longDate(str(r.as_of))],
        ],
        result: [kind === "loan" ? "Fair value ÷ face × 100" : "Fair value ÷ shares", fmt(r.value)],
        why: kind === "loan"
          ? "Each fund reports the loan's fair value and its face amount; a lender group's figure is the face-weighted value across its funds."
          : "Each fund reports the value and number of shares it holds; the ratio is the price per share it is carrying.",
        cik: r.cik, accession: r.accession, filed: r.known_since, form: r.form, asOf: r.as_of, filer: str(r.holder_name),
      }} />}
    </>
  );
}

// ---------------------------------------------------------------- GAP

export function GapScreen({ day, open, cmd, setMeta }: Props & { cmd: Extract<Cmd, { verb: "GAP" }> }) {
  const res = useScreen("gap", [cmd.kind], { day, kind: cmd.kind, min_holders: 2, limit: 500 });
  const { sel, setSel } = useSelection();
  useMeta(setMeta, meta(res, cmd.kind === "loan" ? "loans" : "share classes"));
  const fmt = fmtFor(cmd.kind);
  const cols: Col[] = useMemo(() => [
    { key: "asset_name", label: cmd.kind === "loan" ? "Borrower" : "Company", width: 220, sort: "text" },
    ...(cmd.kind === "share" ? [{ key: "class", label: "Class", width: 84, sort: "text" } as Col] : []),
    { key: "holders", label: "Holders", width: 70, align: "right", sort: "num" },
    { key: "low", label: "Low", width: 80, align: "right", fmt, sort: "num" },
    { key: "mid", label: "Median", width: 80, align: "right", fmt, sort: "num" },
    { key: "high", label: "High", width: 80, align: "right", fmt, sort: "num" },
    { key: "spread", label: "Spread / median", width: 120, align: "right", fmt: (v) => pct(v),
      bar: (v) => ({ frac: (num(v) ?? 0) / 0.6, color: "#338ced" }), sort: "num" },
    { key: "low_holder", label: "Lowest", width: 150, sort: "text" },
    { key: "high_holder", label: "Highest", width: 150, sort: "text" },
    { key: "as_of", label: "Period", width: 92, sort: "text" },
  ], [cmd.kind, fmt]);
  return (
    <>
      <Note>
        Where {cmd.kind === "loan" ? "lender groups" : "funds"} carry the same {cmd.kind === "loan" ? "loan" : "class of private share"} at different values ({unit(cmd.kind)}),
        newest period public by <b>{longDate(day)}</b> (dates can differ by up to 45 days). {cmd.kind === "share" && "Holdings whose filing names no class are left out. "}Disagreement says someone has a question to answer. It does not say who is right, and it is not a trading signal.
      </Note>
      <Body res={res} empty="No asset had two or more holders reporting by this date.">
        {(frame) => <Grid frame={frame} cols={cols} selected={sel} onSelect={setSel}
          onOpen={(r) => open(`MARK ${str(frame.get(r, frame.idx("asset")))}`)} footer="Enter opens every holder's value" />}
      </Body>
    </>
  );
}

// ---------------------------------------------------------------- FUND

export function FundScreen({ day, open, cmd, setMeta }: Props & { cmd: Extract<Cmd, { verb: "FUND" }> }) {
  const hit = findHolder(day, cmd.query);
  const kind: Kind = hit?.key.startsWith("firm:") ? "loan" : "share";
  const res = useScreen(hit ? "fund" : null, [kind], { day, holder: hit?.key ?? "" });
  const { sel, setSel } = useSelection();
  useMeta(setMeta, hit ? meta(res, "holdings") : "");
  const fmt = fmtFor(kind);
  const cols: Col[] = useMemo(() => [
    { key: "asset_name", label: kind === "loan" ? "Borrower" : "Company", width: 220, sort: "text" },
    ...(kind === "share" ? [{ key: "class", label: "Class", width: 84, sort: "text" } as Col] : []),
    { key: "value", label: "Its value", width: 86, align: "right", fmt, sort: "num" },
    { key: "others_mid", label: "Others' median", width: 110, align: "right", fmt, sort: "num" },
    { key: "others", label: "Others", width: 64, align: "right", sort: "num" },
    { key: "vs_others", label: "vs others", width: 90, align: "right", fmt: (v) => signedPct(v), sort: "num" },
    { key: "weight", label: kind === "loan" ? "Face held" : "Shares", width: 96, align: "right", fmt: kind === "loan" ? money : count, sort: "num" },
    { key: "as_of", label: "Period", width: 92, sort: "text" },
    { key: "known_since", label: "Public since", width: 98, sort: "text" },
  ], [kind, fmt]);
  if (!hit) return <div className="empty">No lender or fund called <b>{cmd.query}</b> had filed by {longDate(day)}.</div>;
  const r = res?.frame && sel != null ? res.frame.rows()[sel] : null;
  return (
    <>
      <Note>
        <b>{hit.name}</b> · {hit.label} · every {kind === "loan" ? "loan" : "private holding"} it reported, newest period public by {longDate(day)}, beside the median of everyone else holding the same {kind === "loan" ? "loan" : "class of share"}.
      </Note>
      <Body res={res} empty={`${hit.name} had no holdings public by this date.`}>
        {(frame) => <Grid frame={frame} cols={cols} selected={sel} onSelect={setSel} initialSort={{ key: "weight", desc: true }}
          onOpen={(i) => open(`MARK ${str(frame.get(i, frame.idx("asset")))}`)} footer="Enter opens the asset" />}
      </Body>
      {r && <Proof onClose={() => setSel(null)} p={{
        title: `${hit.name} on ${str(r.asset_name)}`,
        lines: [["Its value", fmt(r.value)], ["Median of other holders", fmt(r.others_mid)], ["Other holders", count(r.others)]],
        result: r.vs_others != null ? ["Its value ÷ others' median − 1", signedPct(r.vs_others)] : undefined,
        cik: r.cik, accession: r.accession, filed: r.known_since, asOf: r.as_of, filer: hit.name,
      }} />}
    </>
  );
}

// ---------------------------------------------------------------- TAPE

const MEASURE: Record<string, string> = {
  htm_loss: "HTM hidden loss", htm_cost: "HTM at cost", htm_fair: "HTM fair value", equity: "Equity", equity_nci: "Equity incl. minority",
  assets: "Total assets", deposits: "Deposits", price: "Value",
};

export function TapeScreen({ day, cmd, open, setMeta }: Props & { cmd: Extract<Cmd, { verb: "TAPE" }> }) {
  const kinds: Kind[] = cmd.kind === "all" ? ["bank", "loan", "share"] : [cmd.kind];
  const res = useScreen("tape", kinds, { day, kind: cmd.kind });
  const { sel, setSel } = useSelection();
  useMeta(setMeta, meta(res, "claims"));
  const f = res?.frame;
  const cols: Col[] = useMemo(() => {
    const k = f?.idx("kind") ?? -1, m = f?.idx("measure") ?? -1;
    const fmtRow = (v: unknown, r: number) => {
      const kind = str(f?.get(r, k)), meas = str(f?.get(r, m));
      return meas === "price" ? fmtFor(kind)(v) : money(v);
    };
    return [
      { key: "known_since", label: "Public", width: 92, sort: "text" },
      { key: "kind", label: "Kind", width: 70, fmt: (_v, r) => labelOf(str(f?.get(r, f.idx("asset")))), sort: "text" },
      { key: "asset_name", label: "Asset", width: 200, sort: "text" },
      { key: "holder_name", label: "Reported by", width: 190, sort: "text" },
      { key: "measure", label: "Figure", width: 130, fmt: (v) => MEASURE[str(v)] ?? str(v), sort: "text" },
      { key: "value", label: "Value", width: 92, align: "right", fmt: fmtRow, sort: "num" },
      { key: "as_of", label: "Period", width: 92, sort: "text" },
      { key: "form", label: "Form", width: 70, sort: "text" },
    ];
  }, [f]);
  const r = f && sel != null ? f.rows()[sel] : null;
  return (
    <>
      <Note>Every figure public by <b>{longDate(day)}</b>, newest filing first. Move the clock and the tape grows; nothing below the clock line exists yet.</Note>
      <Body res={res}>
        {(frame) => <Grid frame={frame} cols={cols} selected={sel} onSelect={setSel}
          onOpen={(i) => open(`MARK ${str(frame.get(i, frame.idx("asset")))}`)} footer="Canvas grid: only the visible rows are drawn" />}
      </Body>
      {r && <Proof onClose={() => setSel(null)} p={{
        title: `${MEASURE[str(r.measure)] ?? str(r.measure)} · ${str(r.asset_name)}`,
        lines: [["Reported by", str(r.holder_name)], ["As filed", str(r.detail) || "–"], ["Value", r.measure === "price" ? fmtFor(str(r.kind))(r.value) : money(r.value)]],
        cik: r.cik, accession: r.accession, filed: r.known_since, form: r.form, asOf: r.as_of, filer: str(r.holder_name),
      }} />}
    </>
  );
}

// ---------------------------------------------------------------- HELP

export function HelpScreen({ setMeta }: { setMeta: (m: string) => void }) {
  useMeta(setMeta, "");
  return (
    <div className="help">
      <p>Level 3 covers things with no market price (private loans, private company shares, banks' hidden bond losses) and the listed companies and interest rates they are measured against.
        Every figure comes from a public US government file and carries the day it became public. One clock decides what exists: drag it and
        every panel shows only what an investor could have read that day.</p>
      <table><tbody>
        {[
          ["BOOK <name>", "An order book built from opinions. Every value a holder filed rests at its price until that holder files again, and fades as it ages. Brighter means more dollars. Scroll to zoom the price, click a level to see who is there."],
          ["REWIND", "Every filed loan and share value on any day since 2022. Press play to watch them arrive, move and expire. CHECK AGAINST SQL rebuilds the day a second way and compares every figure."],
          ["WORTH <company>", "You own shares or options in a private company: what do the funds that own it say one share is worth? What you type stays in your browser."],
          ["FIRST", "One lender cuts a loan while the rest still call it healthy. Did they follow? Counts the calls nobody followed too."],
          ["WALL LOAN | WALL BANK", "A whole market on one screen, worst at the top, brighter means more trouble. Move the mouse to magnify, click to open a row."],
          ["CROSS", "Every lender against every other on the loans they share. Click a lender to see what the rest would lose if that lender is right."],
          ["BANK", "Banks ranked by hidden bond losses against equity. BANK ALL drops the $50B size floor; BANK MIN 10B sets it."],
          ["MARK <name>", "One asset. A bank shows its quarters; a loan or share shows what every holder says it is worth, and how that moved."],
          ["DEAL <company>", "Who gets what when a startup is sold or listed, worked out from its contracts: every sentence priced, fund values tested, a buyout bid built. Try servicetitan, chime or circle."],
          ["GAP LOAN | GAP SHARE", "Where holders disagree most. A place to dig, not a signal."],
          ["FUND <name>", "One lender group or fund against everyone else on the same assets."],
          ["TAPE [BANK | LOAN | SHARE]", "Every claim public by the clock, newest first."],
          ["REPLAY [BANK | LOAN]", "Five assets with the future hidden. Rank them, lock it in, then roll the clock forward and score against a simple rule."],
          ["STOCK <ticker or name>", "A listed company's price, market value and multiples, using only the accounts filed by the clock. The tabs lead to everything below."],
          ["FA <company>", "Income statement, balance sheet and cash flow by quarter or year. ▲ marks a figure the company later changed. Click any figure for the filing behind it."],
          ["VALUE <company>", "What growth would today's price need? A cash-flow model you can move, solved for every growth and margin at once, and 20,000 random futures."],
          ["PEERS | OWN | INSIDE <company>", "The company against its industry; the funds that hold it and what they bought or sold; what its directors paid with their own money."],
          ["DEFAULT <company>", "The chance it cannot pay its debts within a year, worked out from its share price, every week."],
          ["OPTION <company>", "Price an option, see its profit at every share price and day, or type a price and read the volatility it assumes."],
          ["SCREEN <rule>", "Write any rule. It is compiled and tested on every company today, then replayed over every month end since 2019. Example: SCREEN cap > 1B and roe > 15% and pe < industry(pe) BY roe"],
          ["CROSSOVER", "What funds said a private company was worth, against the price when it listed."],
          ["CURVE", "US Treasury yields on any day, with the zero and forward rates inside them."],
          ["BOND 1.5% 10 BOUGHT 2021-06-30", "Any Treasury bond, priced on any day since it was bought."],
          ["… ASOF 2023-03-09", "Any command can move the clock."],
        ].map(([c, d]) => <tr key={c}><td><code>{c}</code></td><td>{d}</td></tr>)}
      </tbody></table>
      <p style={{ marginTop: 12 }}>
        <kbd>1</kbd>–<kbd>9</kbd> <kbd>0</kbd> desks · <kbd>/</kbd> command line · <kbd>Enter</kbd> run in this panel · <kbd>Shift</kbd>+<kbd>Enter</kbd> open beside it ·{" "}
        <kbd>[</kbd> <kbd>]</kbd> clock ± 1 month · <kbd>{"{"}</kbd> <kbd>{"}"}</kbd> ± 1 year · <kbd>↑</kbd> <kbd>↓</kbd> rows · <kbd>Enter</kbd> on a row drills in.
        The URL holds the clock and the layout: copy it to share this exact view.
      </p>
      <p>Share prices are daily closes from the SEC's fails-to-deliver files, which arrive a few weeks late, so they end on 27 November 2026. A day with no fails has no price: gaps are drawn as gaps.
        Company names and tickers are the latest ones, whatever the clock says. There are no live quotes, because exchanges charge for those. Information, not advice.</p>
      <p className="src" style={{ color: "#93a0aa" }}>
        How the clock is enforced: every screen is a SQL file that reads only <code>visible(:day)</code>. A test copies every claim to the day after the clock with its value ×1000,
        and requires each screen's answer to be unchanged; copies of the screens with the clock removed must fail it.
      </p>
    </div>
  );
}
