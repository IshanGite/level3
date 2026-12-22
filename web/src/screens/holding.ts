// The two rules WORTH rests on, kept apart from the screen so they can be tested.
export type Group = "all" | "common" | "preferred" | "unstated";
/** What the fund's own label says. Preferred wins: "convertible preferred" often mentions common too. */
export function groupOf(label: string): Exclude<Group, "all"> {
  if (/\b(pfd|pref|preferred|cvt|cv[ty]|pc|perp|series|seres|ser|sr)\b/i.test(label)) return "preferred";
  if (/\b(common|cmn|com|ordinary|ord|class|cl)\b/i.test(label)) return "common";
  return "unstated";
}
export type Holding = { shares: number; strike: number };
/** Before tax. An option below its strike is worth nothing today, never less than nothing. */
export const worth = (h: Holding, price: number) => h.shares * Math.max(0, price - h.strike);

