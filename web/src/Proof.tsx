// PROOF: where a number came from. Every row in every screen can open the filing it rests on
// and show the arithmetic, so nothing on screen has to be taken on trust.
import { Fragment } from "react";
import { edgar, longDate } from "./format";

export type ProofSpec = {
  title: string;
  lines: [string, string][];          // inputs, in order
  result?: [string, string];          // the computed figure
  why?: string;                       // one sentence on what the figure means
  cik: unknown; accession: unknown; filed: unknown; form?: unknown; asOf?: unknown; filer?: string;
};

export function Proof({ p, onClose }: { p: ProofSpec; onClose: () => void }) {
  const url = edgar(p.cik, p.accession);
  return (
    <div className="proof" role="region" aria-label="Proof">
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <h4>PROOF · {p.title}</h4>
        <button onClick={onClose} aria-label="Close proof" style={{ color: "#93a0aa" }}>✕</button>
      </div>
      <div className="sum">
        {p.lines.map(([k, v]) => <Fragment key={k}><span className="src">{k}</span><span>{v}</span></Fragment>)}
        {p.result && <span className="eq">{p.result[0]} = <b>{p.result[1]}</b></span>}
      </div>
      {p.why && <div className="src" style={{ marginBottom: 6 }}>{p.why}</div>}
      <div className="src">
        Source: {p.form ? `${String(p.form)} ` : ""}{p.filer ? `from ${p.filer}, ` : ""}
        {p.asOf ? `period ending ${longDate(String(p.asOf))}, ` : ""}public since {p.filed ? longDate(String(p.filed)) : "–"}.{" "}
        {url ? <a href={url} target="_blank" rel="noreferrer">Open filing {String(p.accession)} on SEC EDGAR ↗</a> : "No filing link."}
      </div>
    </div>
  );
}
