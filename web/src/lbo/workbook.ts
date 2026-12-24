// The buyout as an Excel model a deal team can take apart: blue inputs, black formulas, nothing pasted in. It is the case
// with no surprises. The engine and this workbook work the deal out separately, and a test checks that they agree.
import { Book, letter } from "../xlsx";
import { EXTRA_JUNIOR, FEES, capOnEbit, forwards, yearly, type Books, type Plan, type Play, type World } from "./engine";

export const M = 1e6, SELL_COST = 0.01, TILL = 0.02;
export function workbook(name: string, ticker: string, w: World, p: Plan, base: Books, play: Play): Book {
  const c = w.firm, n = p.years, b = new Book(), I = b.sheet("Inputs"), D = b.sheet("Deal"), O = b.sheet("Model"), R = b.sheet("Returns"), F = b.sheet("Futures");
  const col = (h: number) => letter(h + 1), years = Array.from({ length: n }, (_, i) => i + 1), start = Number(w.day.slice(0, 4));

  // Inputs
  I.widths = [40, 14, ...years.map(() => 12)]; I.put("A1", `${name} (${ticker}): leveraged buyout`, "title");
  I.put("A2", `$ millions. Public information on ${w.day}: accounts to ${c.asOf}, share price of ${c.priced}. Blue cells are inputs.`, "note");
  const at: Record<string, string> = {}; let r = 4;
  const input = (key: string, label: string, v: number, look: "money" | "pct" | "times" | "num") => { I.put(`A${r}`, label); I.put(`B${r}`, v, look, { input: true }); at[key] = `Inputs!$B$${r}`; r++; };
  input("price", "Share price", c.price, "num"); input("cap", "Equity value at that price", c.cap / M, "money"); input("bid", "Premium", p.bid, "pct");
  input("debt", "Existing debt, refinanced", c.debt / M, "money"); input("cash", "Existing cash", c.cash / M, "money"); input("till", "Cash left in the business, % of sales", TILL, "pct");
  input("rev", "Sales, last twelve months", c.revenue / M, "money"); input("earns", "Adjusted EBITDA (before stock pay)", c.earns / M, "money"); input("sbc", "Stock pay, % of sales", c.b, "pct");
  input("senior", "First lien, x adjusted EBITDA", p.senior, "times"); input("junior", "Junior PIK, x adjusted EBITDA", p.junior, "times");
  input("spread", "First lien spread", p.spread, "pct"); input("floor", "Base rate floor", w.loans.floor, "pct"); input("shift", "Base rate shift", p.base, "pct"); input("oid", "Original issue discount", w.loans.discount, "pct");
  input("more", "Junior rate over first lien", EXTRA_JUNIOR, "pct"); input("fees", "Fees, % of equity price and refinanced debt", FEES, "pct");
  input("capex", "Capex, % of sales", c.x, "pct"); input("da", "D&A, % of sales", c.da, "pct"); input("nwc", "Working capital, % of change in sales", c.w, "pct"); input("tax", "Tax rate", c.tax, "pct");
  input("limit", "Interest deductible up to, % of the tax base", 0.3, "pct"); input("cost", "Cost of selling", SELL_COST, "pct");
  r++; I.put(`A${r}`, "By year", "text", { bold: true }); years.forEach((h) => I.put(`${col(h)}${r}`, `Year ${h}`, "head")); r++;
  const line: Record<string, number> = {}, over = (key: string, label: string, v: number[], look: "pct" | "times" | "num") => { I.put(`A${r}`, label); years.forEach((h) => I.put(`${col(h)}${r}`, v[h - 1], look, { input: true })); line[key] = r; r++; };
  const s = base.years.map((y) => y.sales), s0 = c.revenue, earns = base.years.map((y) => y.ebitda + c.b * y.sales), onEarns = earns.every((e) => e > 0);
  over("growth", "Sales growth", s.map((v, i) => v / (i ? s[i - 1] : s0) - 1), "pct"); over("margin", "Adjusted EBITDA margin", s.map((v, i) => earns[i] / v), "pct");
  over("base", "Base rate, from the Treasury curve", forwards(w.curve), "pct"); over("onEbit", "Tax base for the interest limit: 1 EBIT, 0 EBITDA", capOnEbit(w.day), "num");
  over("multiple", onEarns ? "Exit multiple, EV / adjusted EBITDA" : "Exit multiple, EV / sales", base.years.map((y, i) => y.worth / (1 - SELL_COST) / (onEarns ? earns[i] : s[i])), "times");
  I.freeze = "B4";
  const byYear = (key: string, h: number) => `Inputs!${col(h)}$${line[key]}`;

  // Sources and uses
  D.widths = [38, 14, 12, 12]; D.put("A1", "Sources and uses", "title"); D.put("A2", "$ millions", "note");
  ["Uses", "$m", "% of total", "x EBITDA"].forEach((t, i) => D.put(`${letter(i)}4`, t, i ? "head" : "text", { bold: true }));
  const block = (from: number, rows: [string, string][], total: string) => {
    const end = from + rows.length;
    [...rows, [total, `=SUM(B${from}:B${end - 1})`] as [string, string]].forEach(([label, f], i) => {
      const y = from + i, last = i === rows.length, more = last ? { bold: true, top: true } : {};
      D.put(`A${y}`, label, "text", more); D.put(`B${y}`, f, "money", more); D.put(`C${y}`, `=B${y}/B$${end}`, "pct", more); D.put(`D${y}`, `=IF(${at.earns}>0,B${y}/${at.earns},0)`, "times", more);
    });
    return end;
  };
  const uses = block(5, [["Buy the shares", `=${at.cap}*(1+${at.bid})`], ["Repay existing debt", `=${at.debt}`], ["Fees", `=${at.fees}*(B5+B6)`], ["Discount on the first lien", `=${at.oid}*B${12}`]], "Total uses");
  ["Sources", "$m", "% of total", "x EBITDA"].forEach((t, i) => D.put(`${letter(i)}${uses + 2}`, t, i ? "head" : "text", { bold: true }));
  // rows: first lien 12, junior 13, cash 14, sponsor 15
  const sources = block(uses + 3, [["First lien", `=${at.senior}*${at.earns}`], ["Junior PIK", `=${at.junior}*${at.earns}`], ["Cash on hand above the till", `=${at.cash}-${at.till}*${at.rev}`], ["Sponsor equity", `=B${uses}-B12-B13-B14`]], "Total sources");
  const own = "Deal!$B$15";
  D.put(`A${sources + 2}`, "Offer price a share"); D.put(`B${sources + 2}`, `=${at.price}*(1+${at.bid})`, "num");
  D.put(`A${sources + 3}`, "Entry EV"); D.put(`B${sources + 3}`, `=B5+${at.debt}-${at.cash}`, "money"); const ev = `Deal!$B$${sources + 3}`;
  D.put(`A${sources + 4}`, "Entry EV / adjusted EBITDA"); D.put(`B${sources + 4}`, `=IF(${at.earns}>0,B${sources + 3}/${at.earns},0)`, "times");
  D.put(`A${sources + 5}`, "Check: sources less uses"); D.put(`B${sources + 5}`, `=B${sources}-B${uses}`, "money");

  // Operating model and debt schedule
  O.widths = [42, 12, ...years.map(() => 12)]; O.put("A1", "Operating model and debt schedule", "title"); O.put("A2", "$ millions. Interest is on the average balance, solved exactly, so the workbook has no circular reference.", "note");
  O.put("B4", "Close", "head"); years.forEach((h) => O.put(`${col(h)}4`, `${start + h}`, "head")); O.freeze = "B5";
  const row: Record<string, number> = {}; r = 5;
  type Get = (key: string, h?: number) => string;
  const add = (key: string, label: string, f: (g: Get, h: number) => string, look: "money" | "pct" | "times" | "num" = "money", zero?: string, bold = false) => {
    row[key] = r; O.put(`A${r}`, label, "text", { bold });
    if (zero) O.put(`B${r}`, zero, look, { bold });
    for (const h of years) O.put(`${col(h)}${r}`, `=${f((k, back = 0) => `${col(h - back)}${row[k]}`, h)}`, look, { bold });
    r++;
  };
  const gap = (t: string) => { r++; O.put(`A${r}`, t, "text", { bold: true }); r++; };
  add("sales", "Sales", (g, h) => `${g("sales", 1)}*(1+${byYear("growth", h)})`, "money", `=${at.rev}`, true);
  add("earns", "Adjusted EBITDA", (g, h) => `${g("sales")}*${byYear("margin", h)}`, "money", `=${at.earns}`, true);
  add("sbc", "Stock pay", (g) => `${g("sales")}*${at.sbc}`); add("ebitda", "EBITDA after stock pay", (g) => `${g("earns")}-${g("sbc")}`); add("da", "D&A", (g) => `${g("sales")}*${at.da}`); add("ebit", "EBIT", (g) => `${g("ebitda")}-${g("da")}`);
  gap("Cash flow");
  add("capex", "Capex", (g) => `${g("sales")}*${at.capex}`); add("nwc", "Increase in working capital", (g) => `(${g("sales")}-${g("sales", 1)})*${at.nwc}`); add("pre", "Cash flow before interest and tax", (g) => `${g("ebitda")}-${g("capex")}-${g("nwc")}`);
  add("rate", "First lien rate", (_, h) => `MAX(${at.floor},${byYear("base", h)}+${at.shift})+${at.spread}`, "pct");
  const jr = `(MAX(0,SUM(Inputs!${col(1)}${line.base}:${col(n)}${line.base})/${n}+${at.shift})+${at.spread}+${at.more})`;
  // The junior balance is needed before the year's tax, so its rows come first.
  add("pik", "Junior interest, added to the loan", (_, h) => `${h === 1 ? "Deal!$B$13" : `${col(h - 1)}${row.pik + 1}`}*${jr}`);
  add("junior", "Junior balance", (g) => `${g("junior", 1)}+${g("pik")}`, "money", "=Deal!$B$13");
  gap("Tax");
  add("profit", "Taxable profit before interest", (g) => `MAX(0,${g("ebit")})`); add("most", "Interest that may be deducted, at most", (g, h) => `MIN(${g("profit")},MAX(0,${at.limit}*IF(${byYear("onEbit", h)}=1,${g("ebit")},${g("ebitda")})))`);
  gap("Closing balance, solved without a circular reference");
  const open = (h: number) => `${col(h - 1)}${r0 + 4}`; const r0 = r;
  add("bill", "Before any interest", (g, h) => `${open(h)}-${g("pre")}+${at.tax}*${g("profit")}`);
  add("all", "If all interest is deductible", (g, h) => `(${g("bill")}+(1-${at.tax})*${g("rate")}/2*${open(h)}-${at.tax}*${g("pik")})/(1-(1-${at.tax})*${g("rate")}/2)`);
  add("part", "If it is over the limit", (g, h) => `(${g("bill")}+${g("rate")}/2*${open(h)}-${at.tax}*${g("most")})/(1-${g("rate")}/2)`);
  add("owed", "Whichever holds", (g, h) => `IF(${g("rate")}/2*(${open(h)}+${g("all")})+${g("pik")}>${g("most")},${g("part")},${g("all")})`);
  add("debt", "First lien, net of cash", (g, h) => `IF(${open(h)}+${g("owed")}<0,${g("bill")}-${at.tax}*MIN(${g("pik")},${g("most")}),${g("owed")})`, "money", `=Deal!$B$12-${at.till}*${at.rev}`, true);
  add("interest", "Interest paid", (g) => `${g("rate")}/2*MAX(0,${g("debt", 1)}+${g("debt")})`); add("tax", "Tax paid", (g) => `${at.tax}*(${g("profit")}-MIN(${g("interest")}+${g("pik")},${g("most")}))`);
  add("fcf", "Free cash flow to pay down debt", (g) => `${g("pre")}-${g("interest")}-${g("tax")}`, "money", undefined, true); add("check", "Check: opening less cash flow less closing", (g) => `${g("debt", 1)}-${g("fcf")}-${g("debt")}`);
  gap("Credit");
  add("lev", "Net debt / adjusted EBITDA", (g) => `IF(${g("earns")}>0,(${g("debt")}+${g("junior")})/${g("earns")},0)`, "times", `=IF(B${row.earns}>0,(B${row.debt}+B${row.junior})/B${row.earns},0)`);
  add("cover", "Adjusted EBITDA / interest paid", (g) => `IF(${g("interest")}>0,${g("earns")}/${g("interest")},0)`, "times"); add("fixed", "(Adjusted EBITDA - capex) / interest paid", (g) => `IF(${g("interest")}>0,(${g("earns")}-${g("capex")})/${g("interest")},0)`, "times");
  gap("If sold at the end of the year");
  add("ev", "Exit EV", (g, h) => `${g(onEarns ? "earns" : "sales")}*${byYear("multiple", h)}`); add("net", "After the cost of selling", (g) => `${g("ev")}*(1-${at.cost})`);
  add("equity", "Equity to the sponsor", (g) => `MAX(0,${g("net")}-${g("debt")}-${g("junior")})`, "money", `=${own}`, true); add("moic", "MOIC", (g) => `${g("equity")}/${own}`, "times", undefined, true); add("irr", "IRR", (g, h) => `${g("moic")}^(1/${h})-1`, "pct", undefined, true);

  // Returns
  const end = col(n), o = (k: string, c0 = end) => `Model!$${c0}$${row[k]}`;
  R.widths = [44, 14, ...Array(8).fill(12)]; R.put("A1", `Returns after ${n} years`, "title"); R.put("A2", "The case with no surprises. The Futures sheet has the range around it.", "note");
  R.put("A4", "Sponsor equity in"); R.put("B4", `=${own}`, "money"); R.put("A5", "Equity out"); R.put("B5", `=${o("equity")}`, "money"); R.put("A6", "MOIC", "text", { bold: true }); R.put("B6", "=B5/B4", "times", { bold: true }); R.put("A7", "IRR", "text", { bold: true }); R.put("B7", `=B6^(1/${n})-1`, "pct", { bold: true });
  R.put("A9", "Where the gain comes from", "text", { bold: true });
  const metric = onEarns && c.earns > 0 ? "earns" : "sales", m0 = `(${ev}/${o(metric, "B")})`, m1 = `(${o("ev")}/${o(metric)})`;
  const parts: [string, string][] = [[metric === "earns" ? "EBITDA growth, at the entry multiple" : "Sales growth, at the entry multiple", `=(${o(metric)}-${o(metric, "B")})*${m0}`], ["Change in the multiple", `=(${m1}-${m0})*${o(metric)}`], ["Net debt paid down, less junior interest added", `=${o("debt", "B")}+${o("junior", "B")}-${o("debt")}-${o("junior")}`], ["Fees, discount and the cost of selling", `=-Deal!$B$7-Deal!$B$8-${o("ev")}*${at.cost}`], ["Losses beyond the equity, borne by lenders", `=MAX(0,${o("debt")}+${o("junior")}-${o("net")})`]];
  parts.forEach(([t, f], i) => { R.put(`A${10 + i}`, t); R.put(`B${10 + i}`, f, "money"); }); R.put("A15", "Gain", "text", { bold: true, top: true }); R.put("B15", "=SUM(B10:B14)", "money", { bold: true, top: true }); R.put("A16", "Check: gain less equity out plus equity in"); R.put("B16", "=B15-B5+B4", "money");
  R.put("A18", "IRR, by exit multiple and year of sale", "text", { bold: true }); years.forEach((h) => R.put(`${letter(h)}18`, `Year ${h}`, "head"));
  [-2, -1, 0, 1, 2].forEach((d, i) => { const step = onEarns ? 1 : 0.25, y = 19 + i; R.put(`A${y}`, `${d < 0 ? "" : "+"}${d * step}x on each year's multiple`); years.forEach((h) => { const g = col(h); R.put(`${letter(h)}${y}`, `=(MAX(0,Model!${g}$${row[onEarns ? "earns" : "sales"]}*(${byYear("multiple", h)}+${d * step})*(1-${at.cost})-Model!${g}$${row.debt}-Model!${g}$${row.junior})/${own})^(1/${h})-1`, "pct"); }); });

  // The simulation's answer: values, because a spreadsheet cannot hold 32,768 futures
  F.widths = [34, ...years.map(() => 12)]; F.put("A1", "The same deal, 32,768 times", "title"); F.put("A2", "Results of the Level 3 engine on the inputs as exported. These are values: they do not move when an input changes.", "note");
  years.forEach((h) => F.put(`${letter(h)}4`, `Year ${h}`, "head"));
  ["5% do worse than", "10%", "25%", "Median", "75%", "90%", "95%"].forEach((t, i) => { F.put(`A${5 + i}`, `MOIC: ${t}`); F.put(`A${13 + i}`, `IRR: ${t}`); years.forEach((h) => { const q = play.years[h - 1].q[i]; F.put(`${letter(h)}${5 + i}`, q, "times"); F.put(`${letter(h)}${13 + i}`, yearly(q, h), "pct"); }); });
  F.put("A21", "Chance of losing money"); F.put("A22", "Chance of running short of cash by then"); years.forEach((h) => { F.put(`${letter(h)}21`, play.years[h - 1].loss, "pct"); F.put(`${letter(h)}22`, play.years[h - 1].short, "pct"); });
  F.put("A24", "Made with Level 3 from public SEC filings. A model of what could happen, not advice and not a forecast of a sale.", "note");
  return b;
}
