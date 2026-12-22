// Names for the command line. Each entry carries the day it first became public; the clock
// hides later ones, so search never reveals that an asset or holder will exist.
import { useMemo } from "react";
import { search, type Entry } from "./commands";

type Raw = { columns: string[]; assets: [string, string, string, string, number, string][]; holders: [string, string, string, string, number, string][] };
export type DirEntry = Entry & { first: string; label: string };

let dir: { assets: DirEntry[]; holders: DirEntry[] } = { assets: [], holders: [] };

let labels: Map<string, string> | null = null;

export async function loadDirectory(): Promise<void> {
  const r = await fetch(new URL("data/directory.json", document.baseURI));
  const j = (await r.json()) as Raw;
  const conv = (x: Raw["assets"][number]): DirEntry => ({ kind: x[0], key: x[1], name: x[2], first: x[3], size: x[4], label: x[5] });
  dir = { assets: j.assets.map(conv), holders: j.holders.map(conv) };
}

export function useDirectory(day: string) {
  return useMemo(() => ({
    assets: dir.assets.filter((e) => e.first <= day),
    holders: dir.holders.filter((e) => e.first <= day),
  }), [day]);
}

export function findAsset(day: string, q: string): DirEntry | null {
  const pool = dir.assets.filter((e) => e.first <= day);
  return (search(pool, q, 1)[0] as DirEntry) ?? null;
}
export function findHolder(day: string, q: string): DirEntry | null {
  const pool = dir.holders.filter((e) => e.first <= day);
  return (search(pool, q, 1)[0] as DirEntry) ?? null;
}
export function suggest(day: string, q: string, which: "assets" | "holders", n = 8): DirEntry[] {
  return search(dir[which].filter((e) => e.first <= day), q, n) as DirEntry[];
}
/** "bank", "loan", "share", or "company" for a non-bank that reports the same bond figures. */
export function labelOf(key: string): string {
  labels ??= new Map(dir.assets.map((e) => [e.key, e.label]));
  return labels.get(key) ?? key.split(":")[0];
}
export function nameOf(key: string): string {
  return dir.assets.find((e) => e.key === key)?.name ?? dir.holders.find((e) => e.key === key)?.name ?? key;
}
