// The finder: one box over the desk. ↑↓ choose what, ←→ choose what to do with it, Enter opens it here, Shift+Enter beside.
import { addDays } from "../format";
import { useEffect, useMemo, useRef, useState } from "react";
import { commandOf, does, look, type Item, type Sources } from "./find";
import { DESKS, FIRST_DAY, get, openDesk, recentCmds, remember, savedLayouts, set, setCmd, split, TODAY, useAppState } from "../state";
import { find } from "./layout";
import { KEYS } from "./actions";
import { Mini, Sheet, shut } from "./Over";
import { useUi } from "./ui";
import { parse, VERBS } from "../commands";
import { nameOf, suggest } from "../directory";
import { industry, suggestCompany, useCompanies } from "../listed/companies";
import { suggestManager, useManagers } from "../port/directory";
import { Icon } from "./Icon";

/** Run a line of text in the panel that has the keyboard, or beside it. Returns what was wrong with it, if anything. */
export function run(line: string, side = false): string {
  const p = parse(line);
  if ("error" in p) return p.error;
  if (p.asof) set({ day: p.asof });
  if (p.text) {
    remember(p.text);
    const s = get();
    if (side) split(s.focus, "row", p.text); else setCmd(s.focus, p.text);
  }
  return "";
}

export function Finder() {
  const s = useAppState(), { seed } = useUi(), [text, setText] = useState(seed), [at, setAt] = useState(0), [fn, setFn] = useState(0), [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), listed = useCompanies(), funds = useManagers();
  const verb = find(s.layout, s.focus)?.cmd.split(" ")[0] ?? "";
  const items = useMemo(() => {
    const from: Sources = {
      companies: (q, n) => suggestCompany(s.day, q, n).map((c) => ({ ...c, industry: industry(c.sic), ended: c.last < addDays(s.day, -200) ? c.last : undefined })),
      assets: (q, n) => suggest(s.day, q, "assets", n), holders: (q, n) => suggest(s.day, q, "holders", n), managers: (q, n) => suggestManager(s.day, q, n),
    };
    return look(text, from, { verb, desks: DESKS, saved: savedLayouts(), recent: recentCmds(), actions: KEYS.filter((k) => !k.hidden), first: FIRST_DAY, last: TODAY });
  }, [text, s.day, verb, listed, funds]);
  const pick = items[Math.min(at, items.length - 1)] as Item | undefined, verbs = pick?.verbs ?? [], k = Math.min(fn, Math.max(0, verbs.length - 1));
  useEffect(() => { list.current?.querySelector("[aria-selected='true']")?.scrollIntoView({ block: "nearest" }); }, [at, items]);

  const type = (t: string) => { setText(t); setAt(0); setFn(0); setErr(""); input.current?.focus(); };
  const go = (i: Item | undefined, n: number, side: boolean) => {
    if (!i) return;
    if (i.act?.startsWith("type:")) { type(i.act.slice(5)); return; }
    if (i.act) { shut(); KEYS.find((x) => x.id === i.act)?.run(); return; }
    if (i.day) { set({ day: i.day }); shut(); return; }
    if (i.desk) { openDesk(i.desk); shut(); return; }
    const cmd = commandOf(i, n), asof = i.id === "run" ? "" : /\sASOF\s+\S+$/i.exec(text)?.[0] ?? "";
    if (!cmd) { if (i.id.startsWith("v:")) type(`${i.tag} `); else setErr(i.label); return; }
    const wrong = run(cmd + asof, side);
    if (wrong) setErr(wrong); else shut();
  };
  const key = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget, end = el.selectionStart === text.length && el.selectionEnd === text.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((Math.min(at, items.length - 1) + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length); setFn(0); }
    else if (e.key === "ArrowRight" && end && k < verbs.length - 1) { e.preventDefault(); setFn(k + 1); }
    else if (e.key === "ArrowLeft" && end && k > 0) { e.preventDefault(); setFn(k - 1); }
    else if (e.key === "Tab" && pick) { e.preventDefault(); const c = commandOf(pick, k); type(pick.id.startsWith("v:") ? `${pick.tag} ` : pick.verbs ? `${verbs[k]} ${pick.tag && pick.id.startsWith("c:") ? pick.tag : pick.name} ` : c ? `${c} ` : text); }
    else if (e.key === "Enter") { e.preventDefault(); go(pick, k, e.shiftKey); }
  };
  let group = "";
  return (
    <Sheet name="Find anything" className="finder">
      <div className="ask-line"><Icon of="find" /><input ref={input} autoFocus value={text} spellCheck={false} autoComplete="off" placeholder="Company, fund, loan, command, desk or date" role="combobox" aria-expanded="true" aria-controls="found"
        aria-activedescendant={pick ? `found-${Math.min(at, items.length - 1)}` : undefined} aria-label="Find anything" onChange={(e) => type(e.target.value)} onKeyDown={key} /><kbd>esc</kbd></div>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="found">
        <div className="list" id="found" role="listbox" ref={list}>
          {items.map((i, n) => { const head = i.group !== group; group = i.group; return (
            <div key={i.id + n}>{head && <h3>{i.group}</h3>}
              <div role="option" id={`found-${n}`} aria-selected={i === pick} className="item" onPointerMove={(e) => { if (i !== pick && (e.movementX || e.movementY)) { setAt(n); setFn(0); } }} onClick={(e) => go(i, i === pick ? k : 0, e.shiftKey)}>
                <span className="n">{i.label}</span>{i.tag && <span className="t">{i.tag}</span>}</div></div>); })}
        </div>
        <aside>{pick && <About item={pick} k={k} choose={(n, side) => go(pick, n, side)} hover={setFn} />}</aside>
      </div>
      <footer><span><kbd>↑</kbd><kbd>↓</kbd> choose</span>{verbs.length > 1 && <span><kbd>←</kbd><kbd>→</kbd> function</span>}<span><kbd>↵</kbd> open here</span><span><kbd>⇧↵</kbd> open beside</span><span><kbd>tab</kbd> complete</span></footer>
    </Sheet>
  );
}

function About({ item: i, k, choose, hover }: { item: Item; k: number; choose: (n: number, side: boolean) => void; hover: (n: number) => void }) {
  const v = VERBS.find((x) => x.verb === (i.id.startsWith("v:") ? i.tag : i.cmd?.trim().split(/\s+/)[0].toUpperCase()));
  if (i.desk) return <><h2>{i.group === "Desks" ? i.tag : i.label}</h2><Mini layout={i.desk.layout} w={250} h={130} /><p>{i.group === "Desks" ? i.label : ""} Clock at {i.desk.day}.</p></>;
  if (i.verbs) return <><h2>{i.label}</h2><p>{i.hint}</p><div className="fns">{i.verbs.map((x, n) => (
    <button key={x} tabIndex={-1} aria-pressed={n === k} onPointerMove={() => hover(n)} onClick={(e) => choose(n, e.shiftKey)}><b>{x}</b><span>{does(x)}</span></button>))}</div></>;
  if (v) return <><h2>{v.verb}</h2><p>{v.does}.</p>{v.args && <p><code>{v.verb} {v.args}</code></p>}{i.id === "run" && <p>Runs as <code>{i.label}</code></p>}</>;
  return <><h2>{i.label}</h2>{i.hint && <p>{i.group === "This panel" ? <>Key <kbd>{i.hint}</kbd></> : i.hint}</p>}{i.name && <p>{nameOf(i.name)}</p>}</>;
}
