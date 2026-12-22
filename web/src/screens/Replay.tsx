// REPLAY: five banks or loans as they stood on the clock's day. Rank them by risk with the
// future hidden, lock the ranking, and the clock rolls forward to score you against a simple rule.
//
// What keeps it honest: the question is sql/replay.sql run at the round's day (tests prove no
// round changes when later filings are added), and the outcome query is not even issued until
// the ranking is locked.
import { useEffect, useMemo, useState } from "react";
import type { Cmd } from "../commands";
import { useScreen, set, TODAY } from "../state";
import { money, pct, price, signedPct, str, num, addDays, longDate, STATUS } from "../format";
import { Proof } from "../Proof";
import type { Open } from "./Screens";

type Props = { day: string; open: Open; setMeta: (m: string) => void; cmd: Extract<Cmd, { verb: "REPLAY" }> };
type Row = Record<string, unknown>;

const HORIZON = { bank: 365, loan: 180 };
const tally = { you: 0, rule: 0, pairs: 0, rounds: 0 };   // this visit only

export function ReplayScreen({ day, cmd, setMeta }: Props) {
  const kind = cmd.kind;
  const [round, setRound] = useState(0);
  const [roundDay, setRoundDay] = useState(day);
  const [ranking, setRanking] = useState<string[]>([]);
  const [locked, setLocked] = useState(false);
  const [proof, setProof] = useState<Row | null>(null);

  // Until locked, the round follows the clock.
  useEffect(() => { if (!locked) { setRoundDay(day); setRanking([]); } }, [day, locked]);

  const q = useScreen("replay", [kind], { day: roundDay, kind, round });
  const rows: Row[] = useMemo(() => (q?.frame ? q.frame.rows().sort((a, b) => str(a.asset_name).localeCompare(str(b.asset_name))) : []), [q]);
  const later = addDays(roundDay, HORIZON[kind]);
  const tooLate = later > TODAY;
  const out = useScreen(locked ? "outcome" : null, [kind], { day: later, kind, assets: rows.map((r) => str(r.asset)).join(",") });
  useEffect(() => setMeta(`round ${round + 1} · ${longDate(roundDay)}`), [setMeta, round, roundDay]);

  // Score when the outcome arrives.
  const result = useMemo(() => {
    if (!locked || !out?.frame) return null;
    const o = new Map(out.frame.rows().map((r) => [str(r.asset), r]));
    const change = new Map<string, number | null>();
    for (const r of rows) {
      const x = o.get(str(r.asset));
      change.set(str(r.asset), x && str(x.as_of) > str(r.as_of) ? num(x.value)! / num(r.base)! - 1 : null);
    }
    const ruleOrder = [...rows].sort((a, b) => num(b.rule)! - num(a.rule)! || str(a.asset).localeCompare(str(b.asset))).map((r) => str(r.asset));
    const scored = rows.map((r) => str(r.asset)).filter((a) => change.get(a) != null);
    // Pairs with different outcomes: the riskier one is the one that fell more.
    const score = (order: string[]) => {
      let good = 0, n = 0;
      for (let i = 0; i < scored.length; i++) for (let j = i + 1; j < scored.length; j++) {
        const a = scored[i], b = scored[j], ca = change.get(a)!, cb = change.get(b)!;
        if (ca === cb) continue;
        n++;
        const aFirst = order.indexOf(a) < order.indexOf(b);
        if (aFirst === ca < cb) good++;
      }
      return { good, n };
    };
    return { change, ruleOrder, you: score(ranking), rule: score(ruleOrder), outcome: o };
  }, [locked, out, rows, ranking]);

  useEffect(() => {
    if (!result) return;
    tally.you += result.you.good; tally.rule += result.rule.good; tally.pairs += result.you.n; tally.rounds++;
  }, [result]);

  const pick = (a: string) => {
    if (locked) return;
    setRanking((r) => (r.includes(a) ? r.filter((x) => x !== a) : [...r, a]));
  };

  const lock = () => {
    setLocked(true);
    // Roll the shared clock forward a week at a time to the scoring day: every panel replays it.
    let d = roundDay;
    const id = setInterval(() => {
      d = addDays(d, 14);
      if (d >= later) { set({ day: later }); clearInterval(id); } else set({ day: d });
    }, 40);
  };
  const next = () => { setLocked(false); setRanking([]); setRound((n) => n + 1); set({ day: roundDay }); };

  const fact = (r: Row) => kind === "bank"
    ? <>hidden loss / equity <b>{pct(r.fact, 1)}</b> · deposits {money(r.base)} · assets {money(r.size)}</>
    : <>marked at <b>{price(r.fact)}</b> (% of face) · {str(r.holders)} lender group{num(r.holders) === 1 ? "" : "s"} · {money(r.size)} held</>;
  const outcomeText = (r: Row) => {
    if (!result) return null;
    const c = result.change.get(str(r.asset));
    if (c == null) return <span style={{ color: "#93a0aa" }}>left the books · not scored</span>;
    const bad = c < (kind === "bank" ? -0.1 : -0.05);
    return <span style={{ color: bad ? STATUS.critical : undefined }}>{bad ? "▼ " : ""}{kind === "bank" ? "deposits" : "mark"} {signedPct(c)}</span>;
  };

  if (!q) return <div className="empty">Dealing a round…</div>;
  if (rows.length < 5) return <div className="empty">Fewer than five {kind === "bank" ? "banks" : "loans below par"} were public on {longDate(roundDay)}. Move the clock{kind === "loan" ? " to 2023 or later" : ""}.</div>;
  return (
    <div className="replay">
      <h3>Which of these is in the most trouble?</h3>
      <p>
        It is <b>{longDate(roundDay)}</b>. You see only what was public that day. Click the five in order, riskiest first.
        When you lock in, the clock rolls forward {HORIZON[kind]} days and scores you on what happened next to each one's{" "}
        {kind === "bank" ? "deposits (the money that ran from banks in 2023)" : "mark"}. The rule you play against:{" "}
        <b>{kind === "bank" ? "highest hidden loss against equity first" : "lowest current mark first"}</b>.
      </p>
      <div className="cards">
        {rows.map((r) => {
          const a = str(r.asset), at = ranking.indexOf(a);
          return (
            <button key={a} className={`card${at >= 0 ? " on" : ""}`} onClick={() => pick(a)} aria-pressed={at >= 0}>
              <span className="rk">{at >= 0 ? at + 1 : ""}</span>
              <span>
                <span style={{ fontWeight: 600 }}>{str(r.asset_name)}</span>
                <span className="facts" style={{ display: "block", textAlign: "left" }}>{fact(r)} · as of {str(r.as_of)}</span>
              </span>
              <span className="facts">{result && <>rule #{result.ruleOrder.indexOf(a) + 1}</>}</span>
              <span className="out">{outcomeText(r)}{locked && <> <a href="#" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setProof(r); }}>proof</a></>}</span>
            </button>
          );
        })}
      </div>
      <div className="actions">
        {!locked && <button className="btn primary" disabled={ranking.length < 5 || tooLate} onClick={lock}>Lock in and roll forward {HORIZON[kind]} days</button>}
        {!locked && ranking.length > 0 && <button className="btn" onClick={() => setRanking([])}>Clear</button>}
        {!locked && <button className="btn" onClick={() => setRound((n) => n + 1)}>Deal another five</button>}
        {locked && <button className="btn primary" onClick={next}>Next round</button>}
        {tooLate && <span style={{ color: STATUS.warning }}>● This round would be scored on {longDate(later)}, which has not happened yet. Move the clock back.</span>}
        {locked && !result && <span className="facts">Rolling forward…</span>}
      </div>
      {result && (
        <div className="score">
          <span />
          <span>pairs in the right order</span>
          <span>this visit</span>
          <span>You</span>
          <b>{result.you.good} of {result.you.n}</b>
          <span>{tally.you} of {tally.pairs}</span>
          <span>The rule</span>
          <b>{result.rule.good} of {result.rule.n}</b>
          <span>{tally.rule} of {tally.pairs}</span>
        </div>
      )}
      {result && (
        <p style={{ marginTop: 8 }}>
          Scored only on assets with a newer figure by {longDate(later)}. {kind === "bank" ? "Deposits also move with mergers, so one round proves little; the tally over many rounds is the test." : "One round proves little; the tally over many rounds is the test."}
        </p>
      )}
      {proof && <Proof onClose={() => setProof(null)} p={{
        title: str(proof.asset_name),
        lines: [[kind === "bank" ? "Deposits then" : "Mark then", kind === "bank" ? money(proof.base) : price(proof.base)],
          ["Period then", str(proof.as_of)],
          ...(result?.outcome.get(str(proof.asset)) ? [
            [kind === "bank" ? "Deposits later" : "Mark later", kind === "bank" ? money(result.outcome.get(str(proof.asset))!.value) : price(result.outcome.get(str(proof.asset))!.value)] as [string, string],
            ["Period later", str(result.outcome.get(str(proof.asset))!.as_of)] as [string, string],
          ] : [])],
        result: result?.change.get(str(proof.asset)) != null ? ["Later ÷ then − 1", signedPct(result.change.get(str(proof.asset)))] : undefined,
        cik: proof.cik, accession: proof.accession, filed: proof.known_since, asOf: proof.as_of, filer: str(proof.asset_name),
      }} />}
    </div>
  );
}
