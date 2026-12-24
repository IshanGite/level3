// What is open over the desk, and the short messages it shows. None of it belongs in a link, so it is kept apart from the state.
import { useSyncExternalStore } from "react";

export type Over = "" | "find" | "desks" | "keys" | "save";
/** The guide is written twice: for someone new to all this, and for someone who works with it. */
export type Voice = "plain" | "pro";
type Ui = { over: Over; seed: string; playing: boolean; said: string; /** The opening page is up. A link to a view skips it. */ landing: boolean; guide: Voice | ""; /** The guide's page, by name; kept while the guide is shut. */ step: string };
const asked = () => /^#guide=(plain|pro)(?:\/([a-z]+))?/.exec(location.hash);
const LAST = "level3.guide", first = asked();
let ui: Ui = { over: "", seed: "", playing: false, said: "", landing: !/[#&]l=/.test(location.hash), guide: (first?.[1] as Voice) ?? "", step: first?.[2] ?? "" }, timer = 0;
const subs = new Set<() => void>();
export const setUi = (patch: Partial<Ui>) => { ui = { ...ui, ...patch }; subs.forEach((f) => f()); };
export const getUi = () => ui;
export const useUi = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => ui);
/** A line at the foot of the screen for two seconds. */
export function say(said: string): void { setUi({ said }); clearTimeout(timer); timer = window.setTimeout(() => setUi({ said: "" }), 2200); }

/** The tab this reader used last. Someone who has never opened the guide gets the simple one. */
export function lastVoice(): Voice { try { return localStorage.getItem(LAST) === "pro" ? "pro" : "plain"; } catch { return "plain"; } }
/** Open the guide at a page, or at the page that explains a command. */
export function openGuide(voice: Voice = lastVoice(), step = ui.step): void {
  try { localStorage.setItem(LAST, voice); } catch { /* private window */ }
  setUi({ guide: voice, step, over: "", playing: false });
}
window.addEventListener("hashchange", () => { const m = asked(); if (m) openGuide(m[1] as Voice, m[2] ?? ui.step); });
