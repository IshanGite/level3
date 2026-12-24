// One box that finds everything: companies, funds, private loans and shares, commands, desks, dates.
// It takes a command ("LBO KSS BID 30%"), a name on its own ("nvidia"), or a name and then what to do with it ("nvda lbo").
import { FIRMS, parse, VERBS, type Entry, type Verb } from "../commands";
import { money } from "../format";
import type { Desk } from "./desks";

export type Item = {
  id: string; group: string;
  label: string; tag: string; hint: string;
  /** What can be done with it; ← and → choose. The first is what Enter does unless told otherwise. */
  verbs?: string[]; name?: string;
  cmd?: string; day?: string; desk?: { day: string; layout: string }; act?: string;
};
/** `ended` is the last price day of a company that had stopped trading by the clock. */
export type Company = Entry & { ticker: string; industry: string; ended?: string };
export type Sources = {
  companies: (q: string, n: number) => Company[];
  assets: (q: string, n: number) => (Entry & { label: string; first: string })[];
  holders: (q: string, n: number) => (Entry & { label: string; first: string })[];
  managers: (q: string, n: number) => (Entry & { last: string })[];
};
export type Action = { id: string; label: string; key: string; words?: string };
export type Around = { verb: string; desks: Desk[]; saved: { name: string; day: string; layout: string }[]; recent: string[]; actions: Action[]; first: string; last: string };

const DOES = new Map(VERBS.map((v) => [v.verb as string, v]));
const NAMED: string[] = ["MARK", "BOOK", "FUND", "WORTH", "TODAY", "PORT", "UNIVERSE", ...FIRMS];
const lead = (verbs: string[], now: string) => (verbs.includes(now) ? [now, ...verbs.filter((v) => v !== now)] : verbs);

const company = (c: Company, now: string): Item => ({ id: `c:${c.key}`, group: "Listed companies", label: c.name, tag: c.ticker, hint: c.ended ? `${c.industry} · last traded ${c.ended}` : c.industry, name: c.ticker, verbs: lead([...FIRMS, "UNIVERSE"], now) });
const asset = (e: Entry & { label: string; first: string }, now: string): Item => ({
  id: e.key, group: e.kind === "bank" ? "Banks" : "Private markets", label: e.name, tag: e.kind, hint: `${e.label} · public since ${e.first}`, name: e.key,
  verbs: e.kind === "bank" ? ["MARK"] : lead(e.kind === "loan" ? ["BOOK", "MARK", "TODAY", "UNIVERSE"] : ["BOOK", "MARK", "WORTH", "TODAY", "UNIVERSE"], now) });
const holder = (e: Entry & { label: string }): Item => ({ id: `h:${e.key}`, group: "Lenders and funds", label: e.name, tag: "lender", hint: e.label, name: e.key, verbs: ["FUND"] });
const manager = (m: Entry & { last: string }, now: string): Item => ({ id: `m:${m.key}`, group: "Managers", label: m.name, tag: "manager", hint: `${money(m.size)} book · list of ${m.last}`, name: m.key, verbs: lead(["PORT", "UNIVERSE"], now) });
const command = (v: { verb: string; args: string; does: string }): Item => ({ id: `v:${v.verb}`, group: "Commands", label: v.does, tag: v.verb, hint: v.args, ...(v.args.startsWith("<") ? {} : { cmd: v.verb }) });
const desk = (d: Desk): Item => ({ id: `d:${d.name}`, group: "Desks", label: d.what, tag: d.name, hint: d.key, desk: d });

/** True when every typed word starts a word of the text. */
const hits = (text: string, q: string) => { const t = ` ${text.toLowerCase()}`; return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(` ${w}`)); };

export function look(text: string, from: Sources, at: Around): Item[] {
  const typed = text.trim(), words = typed.split(/\s+/), first = words[0].toUpperCase(), rest = words.slice(1).join(" ").replace(/\s*\bASOF\b.*$/i, "");
  if (!typed) return [
    ...at.recent.slice(0, 5).map((c): Item => ({ id: `r:${c}`, group: "Recent", label: c, tag: c.split(" ")[0], hint: "", cmd: c })),
    ...at.saved.map((s): Item => ({ id: `s:${s.name}`, group: "Your layouts", label: s.name, tag: "layout", hint: s.day, desk: s })),
    ...at.desks.map(desk),
    ...at.actions.map((a): Item => ({ id: `a:${a.id}`, group: "This panel", label: a.label, tag: "", hint: a.key, act: a.id })),
  ];
  const out: Item[] = [], p = parse(typed), known = DOES.has(first);
  const whole = (): Item => ({ id: "run", group: "Run", label: "error" in p ? p.error : p.text || `Move the clock to ${p.asof}`, tag: "error" in p ? "" : "↵", hint: "", ...("error" in p ? {} : { cmd: typed }) });

  if (known && NAMED.includes(first) && rest) {
    const only = (i: Item): Item => ({ ...i, verbs: [first] });
    if (FIRMS.includes(first)) {
      // Options after the name ("LBO KSS BID 30%") make it a command to run as typed.
      const tail = first === "LBO" && /\s(BID|DEBT|JUNIOR|YEARS|GROWTH|MARGIN|RATES|SPREAD|SELL)\b/i.test(typed);
      return tail ? [whole()] : [...from.companies(rest, 10).map((c) => only(company(c, first))), ...("error" in p ? [whole()] : [])];
    }
    if (first === "PORT") {
      // A list being typed: complete the company after the last comma. Otherwise it is a manager's name.
      const cut = rest.lastIndexOf(","), last = rest.slice(cut + 1).trim();
      if (/\s[-+−]?\d+(\.\d+)?%?(\s+(ON|CUT)\b.*)?$/i.test(rest)) return [whole()];
      if (cut >= 0) return last ? from.companies(last, 8).map((c) => ({ ...company(c, first), verbs: undefined, act: `type:PORT ${rest.slice(0, cut)}, ${c.ticker} `, hint: "then its percent of the capital, minus for a short" })) : [];
      return from.managers(rest, 10).map((m) => only(manager(m, first)));
    }
    if (first === "TODAY" && /^(loan|share)s?$/i.test(rest)) return [whole()];
    if (first === "FUND") return from.holders(rest, 10).map((e) => only(holder(e)));
    const assets = from.assets(rest, 12).filter((e) => e.kind !== "bank" || first === "MARK").map((e) => only(asset(e, first)));
    return first === "UNIVERSE" ? [...from.companies(rest, 5).map((c) => only(company(c, first))), ...assets.slice(0, 3), ...from.managers(rest, 3).map((m) => only(manager(m, first)))] : assets.slice(0, 10);
  }
  if (known && (rest || /\bASOF\b/i.test(typed))) return [whole()];

  // "nvda lbo": the name first, then the function, as desks are used to typing it.
  const end = words[words.length - 1].toUpperCase();
  if (words.length > 1 && NAMED.includes(end)) {
    const turned = look(`${end} ${words.slice(0, -1).join(" ")}`, from, at);
    if (turned.length && turned[0].id !== "run") return turned;
  }
  const date = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(typed);
  if (date) {
    const day = `${date[1]}-${date[2] ?? "12"}-${date[3] ?? (date[2] ? "28" : "31")}`, ok = !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
    if (ok && day >= at.first) out.push({ id: "day", group: "Clock", label: `Go to ${day > at.last ? at.last : day}`, tag: "clock", hint: "every panel shows what was public that day", day: day > at.last ? at.last : day });
  }
  const verbs = VERBS.filter((v) => v.verb.startsWith(first) && words.length === 1), exact = known ? verbs.filter((v) => v.verb === first) : [];
  out.push(...exact.map(command));
  const companies = from.companies(typed, 6), assets = from.assets(typed, 5), ticker = companies[0]?.ticker.toUpperCase() === typed.toUpperCase();
  const names = [companies.map((c) => company(c, at.verb)), assets.map((e) => asset(e, at.verb))];
  // Private names lead when one of them starts with what was typed, no listed ticker is an exact match, and the listed name does not fit or no longer trades.
  const starts = (n?: string) => !!n?.toLowerCase().startsWith(typed.toLowerCase());
  if (!ticker && starts(assets[0]?.name) && (!starts(companies[0]?.name) || companies[0]?.ended)) names.reverse();
  out.push(...names.flat(), ...from.managers(typed, 4).map((m) => manager(m, at.verb)), ...from.holders(typed, 3).map(holder));
  out.push(...at.desks.filter((d) => hits(`${d.name} ${d.what}`, typed)).map(desk));
  out.push(...at.saved.filter((s) => hits(s.name, typed)).map((s): Item => ({ id: `s:${s.name}`, group: "Your layouts", label: s.name, tag: "layout", hint: s.day, desk: s })));
  out.push(...VERBS.filter((v) => !exact.includes(v) && (verbs.includes(v) || (typed.length > 2 && hits(`${v.verb} ${v.does}`, typed)))).slice(0, 6).map(command));
  out.push(...at.actions.filter((a) => hits(`${a.label} ${a.words ?? ""}`, typed)).map((a): Item => ({ id: `a:${a.id}`, group: "This panel", label: a.label, tag: "", hint: a.key, act: a.id })));
  if (!out.length) out.push(whole());
  // One heading per kind, in the order the kinds first came up.
  const order = [...new Set(out.map((i) => i.group))];
  return out.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}
export const does = (verb: string) => DOES.get(verb as Verb)?.does ?? "";
/** The command an item stands for once a function is chosen. */
export const commandOf = (i: Item, k = 0): string | null => (i.verbs?.length ? `${i.verbs[Math.min(k, i.verbs.length - 1)]} ${i.name}` : i.cmd ?? null);
