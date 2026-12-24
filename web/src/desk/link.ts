// Linked panels. Panels with the same letter are about the same thing: choose a company in one and the others follow.
import { FIRMS, parse } from "../commands";
import { mapNode, type Link, type Node } from "./layout";

/** What a command is about. A listed company, a private asset, a lender or fund, or a manager's book. */
export type Subject = { kind: "company" | "asset" | "holder" | "manager"; name: string };
const ASSETS = ["MARK", "BOOK", "WORTH"];

export function subjectOf(cmd: string): Subject | null {
  const p = parse(cmd);
  if ("error" in p) return null;
  const c = p.cmd;
  if (FIRMS.includes(c.verb)) return { kind: "company", name: (c as { query: string }).query };
  if (c.verb === "FUND") return { kind: "holder", name: c.query };
  if (c.verb === "TODAY") return c.query ? { kind: "asset", name: c.query } : null;
  if (c.verb === "PORT") return c.list.length ? null : { kind: "manager", name: c.query };
  return ASSETS.includes(c.verb) ? { kind: "asset", name: (c as { query: string }).query } : null;
}
/** The same command about something else, or null when it cannot be. */
export function about(cmd: string, s: Subject): string | null {
  const verb = cmd.trim().split(/\s+/)[0].toUpperCase(), now = subjectOf(cmd);
  // A bank has its quarters and nothing else: no order book, no share price to work out.
  if (s.kind === "asset" && /^bank:/i.test(s.name) && verb !== "MARK") return null;
  if (verb === "TODAY") return s.kind === "asset" ? `TODAY ${s.name}` : null;
  // The map finds listed companies and managers; it has private assets too.
  if (verb === "UNIVERSE") return s.kind === "holder" ? null : `UNIVERSE ${s.name}`;
  return now?.kind === s.kind ? `${verb} ${s.name}` : null;
}
/** Every panel in the group turned to what `cmd` is about. A panel already showing that kind of screen takes `cmd` itself, settings and all. */
export function follow(n: Node, link: Link, cmd: string): { layout: Node; moved: number } {
  const s = subjectOf(cmd), verb = cmd.split(" ")[0];
  let moved = 0;
  if (!s) return { layout: n, moved };
  const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();
  const layout = mapNode(n, (p) => {
    if (p.link !== link) return p;
    const now = subjectOf(p.cmd), next = same(p.cmd.split(" ")[0], verb) ? cmd : about(p.cmd, s);
    if (!next || same(next, p.cmd) || (next !== cmd && now?.kind === s.kind && same(now.name, s.name))) return p;
    moved++;
    return { ...p, cmd: next };
  });
  return { layout, moved };
}
