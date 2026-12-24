// Everything a key can do to the desk. The finder lists these, the key map prints them and the keyboard runs them, from this one table.
import { close, get, move, panels, redo, set, setLink, split, toggleFull, undo, DESKS, openDesk } from "../state";
import { find, LINKS, neighbour, type Side } from "./layout";
import { getUi, openGuide, say, setUi } from "./ui";
import { stepClock } from "../Clock";
import type { Action } from "./find";

const here = () => { const s = get(); return find(s.layout, s.focus)!; };
export function cycleLink(id: string): void {
  const now = find(get().layout, id)?.link, next = now ? LINKS[LINKS.indexOf(now) + 1] : LINKS[0];
  setLink(id, next);
  say(next ? `Linked to group ${next.toUpperCase()}: panels in it follow each other` : "No longer linked");
}
const go = (side: Side) => () => { const s = get(), to = neighbour(s.layout, s.focus, side); if (to) set({ focus: to, ...(s.full ? { full: to } : {}) }); };
const carry = (side: Side) => () => { const s = get(), to = neighbour(s.layout, s.focus, side); if (to) move(s.focus, { at: to, side: "swap", box: { x: 0, y: 0, w: 0, h: 0 } }); };
const step = (days: number) => () => set({ day: stepClock(get().day, days) });

type Key = Action & { group: string; on: string[]; run: () => void; hidden?: boolean };
export const KEYS: Key[] = [
  { id: "find", group: "Find", label: "Find anything", key: "/ or ⌘K", on: ["/", ":", "mod+k"], run: () => setUi({ over: "find", seed: "" }), hidden: true },
  { id: "desks", group: "Find", label: "All desks and your saved layouts", key: "`", on: ["`", "~"], run: () => setUi({ over: "desks" }), words: "launchpad home" },
  { id: "keys", group: "Find", label: "Show every key", key: "?", on: ["?"], run: () => setUi({ over: "keys" }), words: "keyboard shortcuts help" },
  { id: "guide", group: "Find", label: "Open the guide: how Level 3 works", key: "G", on: ["g"], run: () => openGuide(), words: "help explain tutorial beginner learn what is this how" },
  { id: "full", group: "Panels", label: "Fill the screen with this panel, or put it back", key: "F", on: ["f"], run: () => toggleFull(get().focus), words: "maximise maximize zoom full" },
  { id: "right", group: "Panels", label: "Open a copy to the right", key: "\\", on: ["\\"], run: () => split(get().focus, "row", here().cmd), words: "split" },
  { id: "below", group: "Panels", label: "Open a copy below", key: "-", on: ["-"], run: () => split(get().focus, "col", here().cmd), words: "split" },
  { id: "link", group: "Panels", label: "Link this panel to a group, so they show the same company", key: "L", on: ["l"], run: () => cycleLink(get().focus), words: "group follow" },
  { id: "close", group: "Panels", label: "Close this panel", key: "X", on: ["x"], run: () => { const s = get(); if (panels(s.layout).length > 1) close(s.focus); else say("The last panel stays open"); } },
  { id: "save", group: "Panels", label: "Save this layout", key: "S", on: ["s"], run: () => setUi({ over: "save" }) },
  { id: "undo", group: "Panels", label: "Undo", key: "⌘Z", on: ["mod+z"], run: undo, words: "back" },
  { id: "redo", group: "Panels", label: "Redo", key: "⇧⌘Z", on: ["mod+shift+z"], run: redo, words: "forward" },
  ...(["left", "right", "top", "bottom"] as Side[]).flatMap((d, i): Key[] => {
    const arrow = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"][i], sign = "←→↑↓"[i];
    return [{ id: `go-${d}`, group: "Panels", label: "Move to the next panel that way", key: `⇧ ${sign}`, on: [`shift+${arrow}`], run: go(d), hidden: true },
      { id: `carry-${d}`, group: "Panels", label: "Trade places with the panel that way", key: `⌥⇧ ${sign}`, on: [`alt+shift+${arrow}`], run: carry(d), hidden: true }];
  }),
  { id: "play", group: "Clock", label: "Play the clock forward, or pause it", key: "P", on: ["p"], run: () => setUi({ playing: !getUi().playing }) },
  { id: "month-", group: "Clock", label: "Back a month", key: "[", on: ["["], run: step(-30) },
  { id: "month+", group: "Clock", label: "Forward a month", key: "]", on: ["]"], run: step(30) },
  { id: "year-", group: "Clock", label: "Back a year", key: "{", on: ["{"], run: step(-365) },
  { id: "year+", group: "Clock", label: "Forward a year", key: "}", on: ["}"], run: step(365) },
];
/** The name of a key press, the way KEYS writes it. */
export function press(e: KeyboardEvent): string {
  const mod = e.metaKey || e.ctrlKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, arrow = k.startsWith("Arrow");
  return `${mod ? "mod+" : ""}${e.altKey ? "alt+" : ""}${e.shiftKey && (mod || e.altKey || arrow) ? "shift+" : ""}${k}`;
}
export function onKey(e: KeyboardEvent): void {
  const tag = (e.target as HTMLElement).tagName, name = press(e), typing = tag === "INPUT" && (e.target as HTMLInputElement).type !== "range" || tag === "TEXTAREA" || tag === "SELECT";
  if (e.defaultPrevented || (typing && name !== "mod+k")) return;
  if (getUi().guide || (getUi().over && name !== "mod+k")) return;                         // an overlay has the keyboard to itself
  const desk = DESKS.find((d) => d.key === name), k = KEYS.find((x) => x.on.includes(name));
  if (desk) openDesk(desk); else if (k) { e.preventDefault(); k.run(); }
}
