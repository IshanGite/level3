// Listed companies by ticker or name. The clock hides the ones that had not filed or traded yet.
import { useEffect, useState } from "react";
import { search, type Entry } from "../commands";

export type Company = Entry & { cik: number; ticker: string; sic: number; country: string; first: string; last: string; former: string[] };
let all: Company[] = [], byCik = new Map<number, Company>(), loading: Promise<void> | null = null;

export function loadCompanies(): Promise<void> {
  loading ??= fetch(new URL("data/listed/companies.json", document.baseURI)).then(async (r) => {
    if (!r.ok) throw new Error(`companies.json: ${r.status}`);
    const j = (await r.json()) as { rows: [number, string, string, number, string, string, string, number, string[]][] };
    all = j.rows.map(([cik, ticker, name, sic, country, first, last, size, former]) => ({ key: ticker, kind: "listed", cik, ticker, name, sic, country, first, last, size, former }));
    byCik = new Map(all.map((c) => [c.cik, c]));
  });
  loading.catch(() => { loading = null; });
  return loading;
}
/** True once the list is in memory; panels wait for it. */
export function useCompanies(want = true): boolean {
  const [ready, setReady] = useState(all.length > 0);
  useEffect(() => { if (want && !ready) loadCompanies().then(() => setReady(true), () => {}); }, [ready, want]);
  return ready;
}
export const companyOf = (cik: number): Company | undefined => byCik.get(cik);

const flat = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** A ticker first (today's, then a former one), then the name. */
export function suggestCompany(day: string, q: string, n = 8): Company[] {
  const pool = all.filter((c) => c.first <= day), t = flat(q);
  if (!t) return [];
  const hits = [...pool.filter((c) => flat(c.ticker) === t), ...pool.filter((c) => c.former.some((f) => flat(f) === t)), ...(search(pool, q, n) as Company[]),
    ...(t.length < 5 ? pool.filter((c) => flat(c.ticker).startsWith(t)).slice(0, n) : [])];
  return [...new Set(hits)].slice(0, n);
}
export function findCompany(day: string, q: string): Company | null {
  const cik = /^cik:(\d+)$/i.exec(q);
  if (cik) { const c = byCik.get(Number(cik[1])); return c && c.first <= day ? c : null; }
  return suggestCompany(day, q, 1)[0] ?? null;
}
/** The two-digit file number a company's prices, accounts and owners are kept under. */
export const shard = (cik: number) => String(cik % 64).padStart(2, "0");

// SIC codes, as the SEC groups them.
const GROUPS: [number, string][] = [[100, "Farming"], [1000, "Mining"], [1300, "Oil and gas"], [1400, "Mining"], [1500, "Construction"], [2000, "Food and drink"], [2200, "Clothing"], [2400, "Wood, paper and print"],
  [2800, "Chemicals"], [2833, "Drugs"], [2837, "Chemicals"], [2900, "Oil refining"], [3000, "Rubber, glass and stone"], [3300, "Metals"], [3500, "Machinery"], [3570, "Computers"], [3580, "Machinery"], [3600, "Electronics"], [3670, "Chips"],
  [3680, "Electronics"], [3700, "Vehicles and aircraft"], [3800, "Instruments"], [3840, "Medical devices"], [3860, "Instruments"], [3900, "Other goods"], [4000, "Transport"], [4800, "Telecoms and media"], [4900, "Utilities"],
  [5000, "Wholesale"], [5200, "Retail"], [6000, "Banks"], [6200, "Brokers and funds"], [6300, "Insurance"], [6500, "Property"], [6770, "Blank-cheque companies"], [6780, "Property"], [7000, "Hotels and services"], [7370, "Software and internet"],
  [7380, "Services"], [7800, "Entertainment"], [8000, "Health care"], [8100, "Services"], [8731, "Research"], [8900, "Services"], [9000, "Other"]];
export function industryNo(sic: number): number {
  let g = 0;
  if (sic >= 100) while (g < GROUPS.length && GROUPS[g][0] <= sic) g++;
  if (!g) return 0;
  return GROUPS.findIndex((x) => x[1] === GROUPS[g - 1][1]) + 1;          // the same name is the same group
}
export const industry = (sic: number): string => { const g = industryNo(sic); return g ? GROUPS[g - 1][1] : "Not stated"; };
