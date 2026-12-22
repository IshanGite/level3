// WORTH: for people who own shares in a private company. What do the funds that must publish a price say
// one share is worth, and what does that make your holding? What you type stays in this page.
import { useEffect, useMemo, useState } from "react";
import type { Cmd } from "../commands";
import { took, useScreen } from "../state";
import { suggest } from "../directory";
import { groupOf, worth, type Group, type Holding } from "./holding";
import type { Row } from "../db";
import type { Open } from "./Screens";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { Lines, type Point } from "../charts/Lines";
import { isUnitPrice, median } from "../viz/canvas";
import { loadIndex } from "./Deal";
import { addDays, daysBetween, edgar, longDate, money, sharePrice, SERIES, str } from "../format";

const LABEL: Record<Group, string> = { all: "Every class", common: "Common or Class A/B", preferred: "Preferred", unstated: "Class not stated" };
type Quote = { holder: string; name: string; detail: string; group: Group; value: number; asOf: string; known: string; cik: unknown; accession: unknown };
const quote = (r: Row, detail: string): Quote => ({ holder: str(r.holder), name: str(r.holder_name), detail, group: groupOf(detail), value: Number(r.value), asOf: str(r.as_of), known: str(r.known_since), cik: r.cik, accession: r.accession });
/** One number per fund: its middle price across the classes in this group. */
function perFund(q: Quote[]): number[] {
  const by = new Map<string, number[]>();
  for (const x of q) by.set(x.holder, [...(by.get(x.holder) ?? []), x.value]);
  return [...by.values()].map(median).sort((a, b) => a - b);
}
const parse = (s: string) => { const v = Number(s.replace(/[$,\s]/g, "")); return Number.isFinite(v) && v >= 0 ? v : NaN; };

type Props = { day: string; open: Open; setMeta: (m: string) => void; cmd: Extract<Cmd, { verb: "WORTH" }> };
export function WorthScreen(p: Props) {
  const hit = suggest(p.day, p.cmd.query, "assets", 40).find((e) => e.key.startsWith("share:"));
  if (!hit) return <div className="empty">No fund had published a price for <b>{p.cmd.query}</b> shares by {longDate(p.day)}.<br />Funds publish only what they hold, so many companies are missing.</div>;
  return <View key={hit.key} {...p} asset={hit.key} name={hit.name} />;
}

function View({ day, open, setMeta, asset, name }: Props & { asset: string; name: string }) {
  const res = useScreen("mark", ["share"], { day, asset }), past = useScreen("history", ["share"], { day, asset });
  const [shares, setShares] = useState("1000"), [strike, setStrike] = useState("0");
  const [deal, setDeal] = useState("");
  useEffect(() => { loadIndex().then((d) => setDeal(d.find((x) => x.asset === asset)?.name ?? "")).catch(() => {}); }, [asset]);
  const [pick, setPick] = useState<Group | null>(null);
  const { live, old } = useMemo(() => {
    const all = (res?.frame?.rows() ?? []).map((r) => quote(r, str(r.detail)));
    const fresh = all.filter((q) => daysBetween(q.asOf, day) <= 200), m = median(fresh.map((q) => q.value));
    return { live: fresh.filter((q) => !isUnitPrice(q.value, m)), old: all.length };
  }, [res, day]);
  const groups = (["all", "common", "preferred", "unstated"] as Group[]).map((g) => ({ g, q: perFund(live.filter((x) => g === "all" || x.group === g)) })).filter((x) => x.q.length);
  // Staff usually hold common, so start there when at least two funds price it.
  const basis: Group = pick && groups.some((x) => x.g === pick) ? pick : groups.some((x) => x.g === "common" && x.q.length > 1) ? "common" : "all";
  const now = groups.find((x) => x.g === basis)?.q ?? [];
  const h: Holding = { shares: parse(shares), strike: parse(strike) }, ok = !Number.isNaN(h.shares) && !Number.isNaN(h.strike);

  const path = useMemo(() => {
    const rows = (past?.frame?.rows() ?? []).map((r) => quote(r, str(r.class))).filter((q) => basis === "all" || q.group === basis);
    const usual = median(rows.map((q) => q.value));
    const days = [...new Set(rows.map((q) => q.known))].sort();
    const points: Point[] = [], band: { t: string; lo: number; hi: number }[] = [];
    for (const t of days) {
      const top = new Map<string, Quote>();
      for (const q of rows) {
        if (isUnitPrice(q.value, usual) || q.known > t || q.asOf < addDays(t, -200)) continue;
        const k = `${q.holder}|${q.detail}`, o = top.get(k);
        if (!o || q.asOf > o.asOf || (q.asOf === o.asOf && q.known > o.known)) top.set(k, q);
      }
      const v = perFund([...top.values()]);
      if (!v.length) continue;
      points.push({ t, v: median(v), note: `${v.length} fund${v.length > 1 ? "s" : ""}` });
      band.push({ t, lo: v[Math.floor((v.length - 1) * 0.1)], hi: v[Math.ceil((v.length - 1) * 0.9)] });
    }
    return { points, band };
  }, [past, basis]);

  useEffect(() => setMeta(res?.frame ? `${new Set(live.map((q) => q.holder)).size} fund${new Set(live.map((q) => q.holder)).size === 1 ? "" : "s"} · ${took(res.ms)}` : ""), [res, live, setMeta]);
  if (res?.error) return <div className="empty"><b>Query failed.</b><br />{res.error}</div>;
  if (!res?.frame) return <div className="empty">Loading…</div>;
  if (!now.length) return <div className="empty">{old ? <>Every fund price for <b>{name}</b> is more than 200 days old, so none is shown.<br />The company may have listed, been sold, or been dropped by the funds.</> : "Nothing public by this date."}</div>;
  const mid = median(now), lo = now[0], hi = now[now.length - 1], few = now.length < 3;
  const newest = live.reduce((a, q) => (q.asOf > a ? q.asOf : a), "");
  const show = [...live].filter((q) => basis === "all" || q.group === basis).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  return (
    <>
      <Note>
        <b>{name}: what funds that own it told the SEC one share is worth.</b> These are estimates in filings, not offers: nobody has to buy at this price.
        Funds mostly own preferred shares, which get paid before common, so common is often worth less. Check that your shares have been through the same splits.
        Many funds share one manager, so {now.length} funds are fewer separate opinions. Figures are before tax. Information, not advice.
      </Note>
      <div className="mine">
        <label>Shares or options you hold<input inputMode="numeric" value={shares} onChange={(e) => setShares(e.target.value)} aria-invalid={Number.isNaN(h.shares)} /></label>
        <label>Price you pay per share (0 if you own them)<input inputMode="decimal" value={strike} onChange={(e) => setStrike(e.target.value)} aria-invalid={Number.isNaN(h.strike)} /></label>
        <output><small>At the middle fund price, before tax</small>{ok ? money(worth(h, mid)) : "Enter numbers"}</output>
        <p>Never sent anywhere, saved, or put in the link.</p>
      </div>
      {hi / lo > 3 && <div className="note warn">▲ These prices sit {(hi / lo).toFixed(0)}× apart. That usually means a share split or classes that convert differently, not a disagreement. Find the fund price that matches your shares below before using the middle.</div>}
      {few && <div className="note warn">▲ Only {now.length === 1 ? "one fund prices" : "two funds price"} this now. If the company has since listed, use the market price instead.</div>}
      <div className="tele">
        <Cell k="Middle price" v={sharePrice(mid)} big /><Cell k="Lowest fund" v={sharePrice(lo)} /><Cell k="Highest fund" v={sharePrice(hi)} />
        <Cell k="Funds" v={String(now.length)} /><Cell k="Newest value for" v={newest} />
        {deal && <button className="btn" onClick={() => open(`DEAL ${deal.toLowerCase()}`)}>What common gets in a sale</button>}
        {ok && h.strike > 0 && <Cell k="Against your price" v={mid > h.strike ? `${sharePrice(mid - h.strike)} above` : `${sharePrice(h.strike - mid)} below`} />}
      </div>
      <div className="seg" role="group" aria-label="Share class">
        {groups.map(({ g, q }) => <button key={g} aria-pressed={g === basis} onClick={() => setPick(g)}>{LABEL[g]} · {sharePrice(median(q))}</button>)}
      </div>
      <Lines series={path.points.length ? [{ id: "mid", label: "Middle price", color: SERIES[0], points: path.points }] : []} band={path.band} day={day} fmt={sharePrice}
        refLine={ok && h.strike > 0 ? { v: h.strike, label: "Your price" } : undefined} />
      <div className="scroll">
        <table className="dt"><thead><tr><th>If a share is worth</th><th>Per share</th><th>Your holding</th></tr></thead>
          <tbody>{([["What the lowest fund says", lo], ["The middle fund price", mid], ["What the highest fund says", hi], ["Half the middle price", mid / 2]] as [string, number][]).map(([k, v]) =>
            <tr key={k}><td>{k}</td><td>{sharePrice(v)}</td><td>{ok ? money(worth(h, v)) : "–"}</td></tr>)}</tbody></table>
        <table className="dt"><thead><tr><th>Fund</th><th>What it calls the shares</th><th>Per share</th><th>Value for</th><th>Filing</th></tr></thead>
          <tbody>{show.slice(0, 60).map((q) => { const url = edgar(q.cik, q.accession); return (
            <tr key={`${q.holder}|${q.detail}`}><td>{q.name}</td><td title={q.detail}>{q.detail.slice(0, 44) || "–"}</td><td>{sharePrice(q.value)}</td><td>{q.asOf}</td><td>{url ? <a href={url} target="_blank" rel="noreferrer">open ↗</a> : "–"}</td></tr>); })}</tbody></table>
        <p className="say dim">{show.length > 60 ? `Showing the 60 highest of ${show.length}. ` : ""}<button className="btn" onClick={() => open(`MARK ${asset}`)}>Every fund's history</button> <button className="btn" onClick={() => open(`BOOK ${asset}`)}>As an order book</button></p>
      </div>
    </>
  );
}
