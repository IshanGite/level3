// FIRST: one lender cuts a loan below 90 while every other lender still has it at 90 or more.
// Did the others follow? The calls nobody followed are shown beside the ones they did.
import { useEffect, useMemo } from "react";
import { took, useScreen } from "../state";
import type { Open } from "../screens/Screens";
import type { Row } from "../db";
import { Note } from "../Note";
import { Cell } from "./Book";
import { edgar, money, price, str } from "../format";
import { DAY, INK, iso, ms } from "./canvas";

const quarter = (d: string) => `Q${Math.ceil(Number(d.slice(5, 7)) / 3)} ${d.slice(0, 4)}`;
const quarters = (a: string, b: string) => Math.round((ms(b) - ms(a)) / (91.3 * DAY));
const SAYS: Record<string, string> = { followed: "● FOLLOWED", alone: "○ NOBODY FOLLOWED", "too early": "… TOO EARLY" };
const LANE = 13, W = 560, NAME = 118, PAD = 34;

export function FirstScreen({ day, open, setMeta }: { day: string; open: Open; setMeta: (m: string) => void }) {
  const res = useScreen("first", ["loan"], { day });
  const { loans, n, board } = useMemo(() => {
    const by = new Map<string, Row[]>(), n: Record<string, number> = {}, board = new Map<string, { calls: number; followed: number; waiting: number }>();
    for (const r of res?.frame?.rows() ?? []) { const a = str(r.asset); if (!by.has(a)) by.set(a, []); by.get(a)!.push(r); }
    for (const rows of by.values()) {
      const o = str(rows[0].outcome);
      n[o] = (n[o] ?? 0) + 1;
      if (!SAYS[o]) continue;
      const who = str(rows[0].holder_name), b = board.get(who) ?? { calls: 0, followed: 0, waiting: 0 };
      b.calls++; if (o === "followed") b.followed++; if (o === "too early") b.waiting++;
      board.set(who, b);
    }
    return { loans: [...by.values()].filter((x) => SAYS[str(x[0].outcome)]), n, board: [...board].sort((a, b) => b[1].followed - a[1].followed || b[1].calls - a[1].calls || a[0].localeCompare(b[0])) };
  }, [res]);
  const followed = n.followed ?? 0, alone = n.alone ?? 0, wait = n["too early"] ?? 0, settled = followed + alone;
  const leads = loans.filter((x) => x[0].outcome === "followed").map((x) => {
    const next = x.slice(1).filter((r) => r.cut && r.seen_before && str(r.cut) > str(x[0].first_cut)).map((r) => str(r.cut)).sort()[0];
    return quarters(str(x[0].first_cut), next);
  }).sort((a, b) => a - b);
  useEffect(() => setMeta(res?.frame ? `${loans.length} lone calls · ${took(res.ms)}` : res?.error ? "error" : ""), [res, loans, setMeta]);
  if (res?.error) return <div className="empty"><b>Query failed.</b><br />{res.error}</div>;
  if (!res?.frame) return <div className="empty">Loading…</div>;
  if (!loans.length) return <div className="empty">No lender had cut a shared loan alone by this date.</div>;
  const t0 = Math.min(...loans.flat().map((r) => ms(r.started))), t1 = Math.max(...loans.flat().map((r) => ms(r.last_seen)));
  const X = (d: unknown) => NAME + ((ms(d) - t0) / Math.max(DAY, t1 - t0)) * (W - NAME - PAD);
  const years = Array.from({ length: 12 }, (_, i) => `${2020 + i}-01-01`).filter((d) => ms(d) > t0 && ms(d) < t1);
  return (
    <>
      <Note>
        <b>One lender cuts a loan below 90 while every other lender still says 90 or more. {followed} of {settled} times, another lender followed.</b> Each line is one lender's
        record on that loan: grey while it said 90 or more, orange from its first quarter below 90; the white mark is the lone first cut. Figures on the right are each lender's newest value.
        Left out: {n.together ?? 0} loans where two or more cut in the same quarter, {n["one quote"] ?? 0} where nobody else valued the loan that quarter, and {n["already low"] ?? 0} already
        below 90 when that lender first appears. Lenders can follow because the loan really weakened or because the whole market fell, and {settled} cases are too few to rank anyone's skill. A record of what happened, not a signal.
      </Note>
      <div className="tele">
        <Cell k="Cut alone" v={String(loans.length)} big /><Cell k="Others followed" v={String(followed)} /><Cell k="Nobody followed" v={String(alone)} /><Cell k="Too early to say" v={String(wait)} />
        {leads.length > 0 && <Cell k="Usual head start" v={`${leads[leads.length >> 1]} quarter${leads[leads.length >> 1] === 1 ? "" : "s"}`} />}
        {leads.length > 0 && <Cell k="Longest" v={`${leads[leads.length - 1]} quarters`} />}
      </div>
      <div className="race">
        {loans.map((rows) => {
          const f = rows[0], o = str(f.outcome), url = edgar(f.cik, f.accession), h = rows.length * LANE + 4;
          return (
            <section key={str(f.asset)}>
              <header>
                <button onClick={() => open(`BOOK ${str(f.asset)}`)}>{str(f.asset_name)}</button>
                <span><b>{str(f.holder_name)}</b> said {price(f.cut_price)} in {quarter(str(f.first_cut))}</span>
                <span className="dim">public {str(f.known)}{url && <> · <a href={url} target="_blank" rel="noreferrer">filing ↗</a></>}</span>
                <em className={o === "followed" ? "hot" : ""}>{SAYS[o]}</em>
              </header>
              <svg viewBox={`0 0 ${W} ${h}`} role="img" aria-label={`${str(f.asset_name)}: ${rows.map((r) => `${str(r.holder_name)} ${r.cut ? `below 90 from ${str(r.cut)}` : "never below 90"}`).join(", ")}`}>
                {years.map((y) => <g key={y}><line x1={X(y)} x2={X(y)} y1={0} y2={h} stroke={INK.line} /></g>)}
                {rows.map((r, i) => {
                  const y = i * LANE + LANE / 2 + 2, cut = r.cut ? X(r.cut) : null, a = X(r.started), b = Math.max(X(r.last_seen), a + 3);
                  return (
                    <g key={str(r.holder)}>
                      <title>{`${str(r.holder_name)}: ${r.cut ? `first below 90 at ${str(r.cut)} (${price(r.cut_price)}), public ${str(r.known)}` : "never below 90"}. Newest ${price(r.last_price)} at ${str(r.last_seen)}, holding ${money(r.face)} of face.`}</title>
                      <rect x={0} y={y - LANE / 2} width={W} height={LANE} fill="transparent" />
                      <text x={NAME - 8} y={y + 3} textAnchor="end" fill={i ? INK.mid : INK.hi}>{str(r.holder_name).slice(0, 18)}</text>
                      <rect x={a} y={y - 1.5} width={(cut ?? b) - a} height={3} fill="#4c5862" />
                      {cut != null && <rect x={cut} y={y - 3} width={Math.max(2, b - cut)} height={6} fill="#e76624" />}
                      {i === 0 && cut != null && <rect x={cut - 1.5} y={y - 6} width={3} height={12} fill="#fff" />}
                      <text x={W - 2} y={y + 3} textAnchor="end" fill={INK.ink}>{price(r.last_price)}</text>
                    </g>
                  );
                })}
              </svg>
            </section>
          );
        })}
        <section>
          <header><b>WHO CUT ALONE</b><span className="dim">Every lender with at least one lone cut. Counts, not a ranking.</span></header>
          <table className="dt"><thead><tr><th>Lender</th><th>Cut alone</th><th>Others followed</th><th>Nobody did</th><th>Too early</th></tr></thead>
            <tbody>{board.map(([who, b]) => <tr key={who}><td>{who}</td><td>{b.calls}</td><td>{b.followed}</td><td>{b.calls - b.followed - b.waiting}</td><td>{b.waiting}</td></tr>)}</tbody></table>
          <p className="dim">Years run {iso(t0).slice(0, 4)} to {iso(t1).slice(0, 4)}, left to right, on the same scale in every box.</p>
        </section>
      </div>
    </>
  );
}
