// The running tape: a ticker for things that have no ticker. Click a name to open its book.
import { useScreen } from "../state";
import { price, sharePrice, signedPct, str } from "../format";

export function RunningTape({ day, open }: { day: string; open: (cmd: string) => void }) {
  const res = useScreen("ticker", ["loan", "share"], { day, limit: 60 });
  const rows = res?.frame?.rows() ?? [];
  if (!rows.length) return <div className="run"><span className="still">{res ? "No widely held private asset had moved by this date" : "Reading the tape…"}</span></div>;
  const items = (copy: number) => rows.map((r) => {
    const c = Number(r.change), flat = Math.abs(c) < 0.0005;
    return (
      <button key={`${copy}${str(r.asset)}`} tabIndex={copy ? -1 : 0} aria-hidden={copy > 0} onClick={() => open(`BOOK ${str(r.asset)}`)}
        title={`${str(r.asset_name)}: how far the typical holder moved its value from its own previous period. ${str(r.holders)} holders.`}>
        <b>{str(r.asset).split(":")[1].toUpperCase().slice(0, 22)}</b> {r.kind === "loan" ? price(r.value) : sharePrice(r.value)}{" "}
        <i className={flat ? "" : c > 0 ? "up" : "dn"}>{!flat && <svg width="7" height="8" viewBox="0 0 7 8" aria-hidden="true"><path d={c > 0 ? "M1 7L3.500 1 6 7" : "M1 1l2.500 6L6 1"} fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>}{signedPct(c)}</i>
      </button>
    );
  });
  return <div className="run"><div className="belt" style={{ animationDuration: `${rows.length * 3.2}s` }}>{items(0)}{items(1)}</div></div>;
}
