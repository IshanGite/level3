import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open as openDb, loadBoot, boot, type Frame } from "./db";
import { loadDirectory, nameOf, suggest } from "./directory";
import { FIRMS, parse, VERBS, type Cmd } from "./commands";
import { Answers, useAppState, set, get, setCmd, split, close, resize, panels, isSplit, openDesk, encodeLayout, DESKS, type Node, type Panel } from "./state";
import { Clock, stepClock } from "./Clock";
import { BankScreen, MarkScreen, GapScreen, FundScreen, TapeScreen, HelpScreen, type Open } from "./screens/Screens";
import { ReplayScreen } from "./screens/Replay";
import { DealScreen } from "./screens/Deal";
import { BookScreen } from "./viz/Book";
import { WallScreen } from "./viz/Wall";
import { CrossScreen } from "./viz/Cross";
import { FirstScreen } from "./viz/First";
import { WorthScreen } from "./screens/Worth";
import { RewindScreen } from "./rewind/Rewind";
import { RunningTape } from "./viz/Tape";
import { csv, download } from "./csv";
import { findCompany, loadCompanies, suggestCompany, industry, useCompanies } from "./listed/companies";
import { FirmScreen } from "./listed/Firm";
import { ScreenScreen } from "./listed/Screen";
import { BondScreen, CurveScreen } from "./listed/Rates";
import { CrossoverScreen } from "./listed/Crossover";

/** Commands that take a name, so the first suggestion can stand in for a half-typed one. */
const NAMED = ["MARK", "BOOK", "FUND", "WORTH", ...FIRMS];

export function App() {
  const [msg, setMsg] = useState<string | null>("Opening…");
  useEffect(() => {
    // Saved answers paint the opening screen; the database engine follows once that is on screen.
    Promise.all([loadBoot(), loadDirectory()])
      .then(() => { setMsg(null); setTimeout(() => { openDb().catch((e) => setMsg(`The database could not start: ${e}`)); loadCompanies().catch(() => {}); }, 400); })
      .catch((e) => setMsg(`Could not start: ${e}`));
  }, []);
  return <div className="app">{msg ? <><Top ready={false} /><div /><div className="boot">{msg}</div></> : <Ready />}</div>;
}

/** Open a command from outside any panel: reuse a panel of the same kind, else split the focused one. */
function route(c: string): void {
  const verb = c.split(" ")[0], s = get(), other = panels(s.layout).find((x) => x.cmd.split(" ")[0] === verb);
  if (other) { setCmd(other.id, c); set({ focus: other.id }); } else split(s.focus, "row", c);
}

function Ready() {
  const s = useAppState();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const d = get().day;
      if (e.key === "/" || e.key === ":") { e.preventDefault(); document.getElementById("cmd")?.focus(); }
      else if (e.metaKey || e.ctrlKey || e.altKey) return;
      else if (DESKS.some((k) => k.key === e.key)) openDesk(DESKS.find((k) => k.key === e.key)!);
      else if (e.key === "[") set({ day: stepClock(d, -30) });
      else if (e.key === "]") set({ day: stepClock(d, 30) });
      else if (e.key === "{") set({ day: stepClock(d, -365) });
      else if (e.key === "}") set({ day: stepClock(d, 365) });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return (
    <>
      <Top ready />
      <Clock day={s.day} />
      <div className="work"><Tile node={s.layout} path="" day={s.day} focus={s.focus} /></div>
      <RunningTape day={s.day} open={route} />
    </>
  );
}

// ---------------------------------------------------------------- command line

function Top({ ready }: { ready: boolean }) {
  return (
    <div className="top">
      <div className="brand"><Mark3 />LEVEL 3</div>
      {ready && <Desks />}
      {ready ? <CommandLine /> : <div style={{ flex: 1 }} />}
      {ready && <Meter />}
    </div>
  );
}

/** Three rungs of a price ladder. */
function Mark3() {
  return <svg width="18" height="14" aria-hidden="true"><path d="M0 1h18v3H0zM0 6h11v3H0zM0 11h14v3H0z" fill="currentColor" /></svg>;
}

function Desks() {
  const s = useAppState(), here = encodeLayout(s.layout);
  return (
    <nav className="desks" aria-label="Desks">
      {DESKS.map((d) => <button key={d.key} title={d.what} aria-pressed={d.layout === here} onClick={() => openDesk(d)}><i>{d.key}</i>{d.name}</button>)}
    </nav>
  );
}

type Sug = { label: string; hint: string; kind: string; apply: string };

function CommandLine() {
  const s = useAppState();
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [pick, setPick] = useState(0);
  const [openList, setOpenList] = useState(false);
  const listed = useCompanies(FIRMS.includes(text.trimStart().split(/\s+/)[0]?.toUpperCase() ?? ""));
  const input = useRef<HTMLInputElement>(null);

  const sugs: Sug[] = useMemo(() => {
    const words = text.trimStart().split(/\s+/);
    const verb = words[0]?.toUpperCase() ?? "";
    if (words.length <= 1) {
      return VERBS.filter((v) => v.verb.startsWith(verb)).map((v) => ({ label: `${v.verb} ${v.args}`.trim(), hint: v.does, kind: "command", apply: `${v.verb} ` }));
    }
    const rest = words.slice(1).join(" ").replace(/\s+ASOF.*$/i, "");
    if (FIRMS.includes(verb) && rest) {
      return suggestCompany(s.day, rest).map((c) => ({ label: c.name, hint: industry(c.sic), kind: c.ticker, apply: `${verb} ${c.ticker}` }));
    }
    if (NAMED.includes(verb) && rest) {
      return suggest(s.day, rest, verb === "FUND" ? "holders" : "assets").map((e) => ({
        label: e.name, hint: `${e.label} · ${e.size.toLocaleString("en-US")} claims · public since ${e.first}`, kind: e.kind, apply: `${verb} ${e.key}`,
      }));
    }
    return [];
  }, [text, s.day, listed]);

  const run = (line: string, side: boolean) => {
    const p = parse(line);
    if ("error" in p) { setErr(p.error); return; }
    setErr("");
    if (p.asof) set({ day: p.asof });
    if (p.text) {
      if (side) split(s.focus, "row", p.text);
      else setCmd(s.focus, p.text);
    }
    setText(""); setOpenList(false);
    input.current?.blur();
  };

  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" && sugs.length) { e.preventDefault(); setPick((pick + 1) % sugs.length); setOpenList(true); }
    else if (e.key === "ArrowUp" && sugs.length) { e.preventDefault(); setPick((pick - 1 + sugs.length) % sugs.length); }
    else if (e.key === "Tab" && sugs.length) { e.preventDefault(); setText(sugs[pick].apply); setPick(0); }
    else if (e.key === "Escape") { setOpenList(false); input.current?.blur(); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const words = text.trim().split(/\s+/);
      const asof = /\sASOF\s+\S+$/i.exec(text)?.[0] ?? "";
      const needsName = NAMED.includes(words[0]?.toUpperCase()) && words.length > 1 && sugs.length && !words[1].includes(":");
      run(needsName ? sugs[pick].apply + asof : text, e.shiftKey);
    }
  };

  return (
    <div className="cmdline">
      <input id="cmd" ref={input} value={text} spellCheck={false} autoComplete="off"
        placeholder={"STOCK nvidia  ·  BOOK spacex  ·  SCREEN roe > 20% and pe < 15  ·  HELP"}
        aria-label="Command line" aria-autocomplete="list" aria-expanded={openList && sugs.length > 0}
        onChange={(e) => { setText(e.target.value); setPick(0); setOpenList(true); setErr(""); }}
        onFocus={() => setOpenList(true)} onBlur={() => setTimeout(() => setOpenList(false), 150)} onKeyDown={key} />
      {openList && sugs.length > 0 && (
        <div className="suggest" role="listbox">
          {sugs.map((g, i) => (
            <div key={g.apply + i} role="option" aria-selected={i === pick} onMouseDown={(e) => { e.preventDefault(); setText(g.apply); input.current?.focus(); }}>
              <span className="k">{g.kind}</span><span className="n">{g.label}</span><span className="h">{g.hint}</span>
            </div>
          ))}
        </div>
      )}
      {err && <div className="err">{err}</div>}
    </div>
  );
}

function Meter() {
  const [ready, setReady] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // After the first paint, like the app's own start; a failure is shown there.
    const id = setTimeout(() => openDb().then(() => setReady(true), () => {}), 400);
    return () => clearTimeout(id);
  }, []);
  return (
    <div className="meter" title="Every query runs in a database inside this tab. Nothing you type is sent anywhere.">
      <button onClick={() => navigator.clipboard.writeText(location.href).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {})} title="Copy a link to this exact view and day">{copied ? "COPIED" : "COPY LINK"}</button>
      <span><b>{boot.claims.toLocaleString("en-US")}</b> SEC claims</span>
      <span>{ready ? "engine ready" : "engine loading"}</span>
    </div>
  );
}

// ---------------------------------------------------------------- workspace

function Tile({ node, path, day, focus }: { node: Node; path: string; day: string; focus: string }) {
  const box = useRef<HTMLDivElement>(null);
  if (!isSplit(node)) return <PanelView panel={node} day={day} focused={node.id === focus} />;
  const drag = (e: React.PointerEvent) => {
    const el = box.current!, r = el.getBoundingClientRect(), g = e.currentTarget as HTMLElement;
    g.classList.add("drag");
    g.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => resize(path, node.dir === "row" ? (m.clientX - r.left) / r.width : (m.clientY - r.top) / r.height);
    const up = () => { g.classList.remove("drag"); g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", up); };
    g.addEventListener("pointermove", move);
    g.addEventListener("pointerup", up);
  };
  return (
    <div className={`split ${node.dir}`} ref={box}>
      <div className="pane" style={{ flex: `${node.ratio} 1 0` }}><Tile node={node.a} path={path + "a"} day={day} focus={focus} /></div>
      <div className="gutter" onPointerDown={drag} role="separator" aria-orientation={node.dir === "row" ? "vertical" : "horizontal"} />
      <div className="pane" style={{ flex: `${1 - node.ratio} 1 0` }}><Tile node={node.b} path={path + "b"} day={day} focus={focus} /></div>
    </div>
  );
}

function PanelView({ panel, day, focused }: { panel: Panel; day: string; focused: boolean }) {
  const [metaText, setMeta] = useState("");
  const p = parse(panel.cmd);
  const cmd: Cmd | null = "error" in p ? null : p.cmd;
  // Drilling in: reuse another panel of the same verb if there is one, else open beside this one.
  const open: Open = useCallback((c, how = "link") => {
    const all = panels(get().layout), bank = c.startsWith("MARK bank:");
    // On a desk with an order book, picking a loan or share anywhere loads it there.
    if (how === "link" && c.startsWith("MARK ") && !bank && all.some((x) => x.id !== panel.id && x.cmd.startsWith("BOOK "))) c = c.replace("MARK", "BOOK");
    const verb = c.split(" ")[0];
    const other = panels(get().layout).find((x) => x.id !== panel.id && x.cmd.split(" ")[0] === verb);
    if (how === "link" && other) { setCmd(other.id, c); set({ focus: other.id }); }
    else split(panel.id, "row", c);
  }, [panel.id]);
  const answers = useMemo(() => new Map<string, Frame>(), [panel.cmd]);
  const save = () => answers.forEach((f, name) => f.n <= 50_000 && download(`level3-${name}-${day}.csv`, csv(f)));
  const self = useCallback((c: string) => setCmd(panel.id, c), [panel.id]);
  const props = { day, open, setMeta, self };
  useCompanies(!!cmd && FIRMS.includes(cmd.verb));
  const title = cmd ? titleOf(cmd, day) : panel.cmd;
  return (
    <section className={`panel${focused ? " focus" : ""}`} onPointerDownCapture={() => { if (!focused) set({ focus: panel.id }); }} aria-label={panel.cmd}>
      <header className="ph">
        <span className="verb">{cmd?.verb ?? "?"}</span>
        <span className="title" title={panel.cmd}>{title}</span>
        <span className="meta">{metaText}</span>
        <span className="tools">
          {metaText && !["REWIND", "DEAL"].includes(cmd?.verb ?? "") && <button className="wide" title="Download the rows behind this panel" onClick={save}>CSV</button>}
          <button title="Open a copy to the right" onClick={() => split(panel.id, "row", panel.cmd)}>⇥</button>
          <button title="Open a copy below" onClick={() => split(panel.id, "col", panel.cmd)}>⤓</button>
          {panels(get().layout).length > 1 && <button title="Close" onClick={() => close(panel.id)}>✕</button>}
        </span>
      </header>
      <Answers.Provider value={answers}><div className="pb">
        {!cmd ? <div className="empty">{"error" in p ? p.error : ""}</div>
          : cmd.verb === "BANK" ? <BankScreen {...props} cmd={cmd} />
          : cmd.verb === "MARK" ? <MarkScreen key={cmd.query} {...props} cmd={cmd} />
          : cmd.verb === "BOOK" ? <BookScreen key={cmd.query} day={day} query={cmd.query} setMeta={setMeta} />
          : cmd.verb === "WALL" ? <WallScreen key={cmd.kind} day={day} kind={cmd.kind} open={open} setMeta={setMeta} />
          : cmd.verb === "FIRST" ? <FirstScreen {...props} />
          : cmd.verb === "WORTH" ? <WorthScreen {...props} cmd={cmd} />
          : cmd.verb === "REWIND" ? <RewindScreen {...props} />
          : cmd.verb === "CROSS" ? <CrossScreen day={day} open={open} setMeta={setMeta} />
          : cmd.verb === "DEAL" ? <DealScreen key={cmd.query} day={day} setMeta={setMeta} self={self} cmd={cmd} />
          : cmd.verb === "GAP" ? <GapScreen {...props} cmd={cmd} />
          : cmd.verb === "FUND" ? <FundScreen key={cmd.query} {...props} cmd={cmd} />
          : cmd.verb === "TAPE" ? <TapeScreen {...props} cmd={cmd} />
          : cmd.verb === "REPLAY" ? <ReplayScreen {...props} cmd={cmd} />
          : cmd.verb === "SCREEN" ? <ScreenScreen {...props} cmd={cmd} />
          : cmd.verb === "CURVE" ? <CurveScreen {...props} />
          : cmd.verb === "BOND" ? <BondScreen key={`${cmd.coupon} ${cmd.years} ${cmd.bought}`} {...props} cmd={cmd} />
          : cmd.verb === "CROSSOVER" ? <CrossoverScreen {...props} />
          : cmd.verb === "HELP" ? <HelpScreen setMeta={setMeta} />
          : <FirmScreen key={cmd.query} {...props} cmd={cmd} />}
      </div></Answers.Provider>
    </section>
  );
}

function titleOf(c: Cmd, day: string): string {
  switch (c.verb) {
    case "BANK": return c.minAssets ? `Hidden bond losses · banks over $${c.minAssets / 1e9}B` : "Hidden bond losses · all banks";
    case "MARK": return nameOf(c.query);
    case "BOOK": return `${nameOf(c.query)} · order book built from filings`;
    case "WALL": return c.kind === "loan" ? "Every private loan" : "Hidden losses, every large bank";
    case "FIRST": return "Who cut first, and who followed";
    case "WORTH": return `${nameOf(c.query)} · what your shares are worth`;
    case "REWIND": return "Every private value, any day";
    case "CROSS": return "Lender against lender";
    case "DEAL": return `${c.query} · who gets what`;
    case "GAP": return c.kind === "loan" ? "Lenders disagree" : "Funds disagree";
    case "FUND": return nameOf(c.query);
    case "TAPE": return c.kind === "all" ? "Every claim" : c.kind === "bank" ? "Bond figures from banks and companies" : `Every ${c.kind} claim`;
    case "REPLAY": return `Replay · ${c.kind === "bank" ? "banks" : "loans"}`;
    case "HELP": return "Help";
    case "SCREEN": return "Every listed company, then and now";
    case "CURVE": return "US Treasury yields";
    case "BOND": return `${c.coupon == null ? "Treasury bond" : `${+(c.coupon * 100).toFixed(3)}% Treasury`}, ${c.years} years${c.bought ? `, bought ${c.bought}` : ""}`;
    case "CROSSOVER": return "Private price against the first public price";
    default: return findCompany(day, c.query)?.name ?? c.query.toUpperCase();
  }
}
