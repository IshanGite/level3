// Fund managers by name. The clock hides those whose first list was not public yet; those that have stopped filing rank last.
import { useEffect, useState } from "react";
import { search, type Entry } from "../commands";
import { addDays } from "../format";

export type Manager = Entry & { id: number; first: string; last: string; value: number };
let all: Manager[] = [], byId = new Map<number, Manager>(), others = new Map<number, { ticker: string; name: string }>(), loading: Promise<void> | null = null;

export function loadManagers(): Promise<void> {
  const get = async (name: string) => { const r = await fetch(new URL(`data/listed/${name}`, document.baseURI)); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); };
  loading ??= Promise.all([get("managers.json"), get("others.json")]).then(([j, o]: [{ rows: [number, string, string, string, number][] }, { rows: [number, string, string][] }]) => {
    others = new Map(o.rows.map(([cik, ticker, name]) => [cik, { ticker, name }]));
    all = j.rows.map(([id, name, first, last, value]) => ({ key: `mgr:${id}`, kind: "manager", id, name, first, last, value, size: value }));
    byId = new Map(all.map((m) => [m.id, m]));
  });
  loading.catch(() => { loading = null; });
  return loading;
}
/** A holding that is not one of the companies covered here: an index fund or most foreign shares. */
export const otherOf = (cik: number) => others.get(cik);
export function useManagers(want = true): boolean {
  const [ready, setReady] = useState(all.length > 0);
  useEffect(() => { if (want && !ready) loadManagers().then(() => setReady(true), () => {}); }, [ready, want]);
  return ready;
}
export function suggestManager(day: string, q: string, n = 8): Manager[] {
  const old = addDays(day, -200);
  return search(all.filter((m) => m.first <= day).map((m) => (m.last < old ? { ...m, size: m.value / 1e4 } : m)), q, n) as Manager[];
}
export function findManager(day: string, q: string): Manager | null {
  const id = /^mgr:(\d+)$/i.exec(q);
  if (id) { const m = byId.get(Number(id[1])); return m && m.first <= day ? m : null; }
  return suggestManager(day, q, 1)[0] ?? null;
}
