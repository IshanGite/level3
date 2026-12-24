// One panel: its title bar, and the screen its command asks for.
import { Component, memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Frame } from "../db";
import { nameOf } from "../directory";
import { FIRMS, parse, VERBS, type Cmd } from "../commands";
import { Answers, close, get, panels, set, setCmd, split, tellGroup, type Panel } from "../state";
import { csv, download } from "../csv";
import { saveFile } from "../xlsx";
import { workbook } from "./export";
import { cycleLink } from "./actions";
import { Icon } from "./Icon";
import { openGuide } from "./ui";
import { BankScreen, MarkScreen, GapScreen, FundScreen, TapeScreen, HelpScreen, type Open } from "../screens/Screens";
import { ReplayScreen } from "../screens/Replay";
import { DealScreen } from "../screens/Deal";
import { BookScreen } from "../viz/Book";
import { WallScreen } from "../viz/Wall";
import { CrossScreen } from "../viz/Cross";
import { MarketScreen } from "../market/Market";
import { FirstScreen } from "../viz/First";
import { WorthScreen } from "../screens/Worth";
import { RewindScreen } from "../rewind/Rewind";
import { findCompany, useCompanies } from "../listed/companies";
import { FirmScreen } from "../listed/Firm";
import { ScreenScreen } from "../listed/Screen";
import { BondScreen, CurveScreen } from "../listed/Rates";
import { CrossoverScreen } from "../listed/Crossover";
import { ShockScreen } from "../shock/Shock";
import { TodayScreen } from "../today/Today";
import { PortScreen } from "../port/Port";
import { ManagersScreen } from "../port/Managers";
import { DealsScreen } from "../lbo/Deals";
import { UniverseScreen } from "../universe/Universe";
import { findManager, useManagers } from "../port/directory";

/** A screen that fails takes down its own panel, not the desk. Changing the command or the day tries again. */
class Contain extends Component<{ on: string; children: ReactNode }, { error: string }> {
  state = { error: "" };
  componentDidUpdate(was: { on: string }) { if (was.on !== this.props.on && this.state.error) this.setState({ error: "" }); }
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? e.message : String(e) }; }
  render() { return this.state.error ? <div className="empty"><b>This screen failed.</b><br />{this.state.error}</div> : this.props.children; }
}

const DOES = new Map(VERBS.map((v) => [v.verb as string, v.does]));

/** Open a command from a click. The group the panel is linked to takes it first, then a panel already showing that kind of screen, then a new one. */
export function openFrom(id: string, c: string, how: "link" | "split" = "link"): void {
  // On a desk with an order book, picking a loan or share anywhere loads it there.
  if (how === "link" && c.startsWith("MARK ") && !c.startsWith("MARK bank:") && panels(get().layout).some((x) => x.id !== id && x.cmd.startsWith("BOOK "))) c = c.replace("MARK", "BOOK");
  const verb = c.split(" ")[0], same = panels(get().layout).filter((x) => x.id !== id && x.cmd.split(" ")[0] === verb);
  if (how === "link" && tellGroup(id, c)) { if (same.length === 1) set({ focus: same[0].id }); return; }
  if (how === "link" && same.length) { setCmd(same[0].id, c); set({ focus: same[0].id }); } else split(id, "row", c);
}

type Props = { panel: Panel; day: string; focused: boolean; near: boolean; full: boolean; only: boolean; held: boolean; style?: CSSProperties; lift: (id: string, e: React.PointerEvent) => void; grow: (id: string) => void };
export const PanelView = memo(function PanelView({ panel, day, focused, near, full, only, held, style, lift, grow }: Props) {
  const [metaText, setMeta] = useState(""), el = useRef<HTMLElement>(null);
  const p = useMemo(() => parse(panel.cmd), [panel.cmd]), cmd: Cmd | null = "error" in p ? null : p.cmd, id = panel.id;
  const open: Open = useCallback((c, how = "link") => openFrom(id, c, how), [id]);
  const self = useCallback((c: string) => setCmd(id, c), [id]);
  const answers = useMemo(() => new Map<string, Frame>(), [panel.cmd]);
  const file = `level3-${(cmd?.verb ?? "").toLowerCase()}-${day}`, rows = metaText && cmd && !["REWIND", "DEAL", "HELP"].includes(cmd.verb);
  const props = { day, open, setMeta, self };
  useCompanies(!!cmd && FIRMS.includes(cmd.verb));
  useManagers(cmd?.verb === "PORT" && !cmd.list.length);
  // Moving to a panel by key puts the keyboard in it, so the arrows work its table at once.
  useEffect(() => { const now = document.activeElement; if (focused && el.current && now && !el.current.contains(now) && (now === document.body || now.closest(".panel"))) el.current.focus({ preventScroll: true }); }, [focused]);
  const title = cmd ? titleOf(cmd, day) : panel.cmd;
  return (
    <section ref={el} data-panel={id} tabIndex={-1} style={style} className={`panel${focused ? " focus" : ""}${held ? " held" : ""}`} onPointerDownCapture={() => { if (!focused) set({ focus: id }); }} aria-label={panel.cmd}>
      <header className="ph" onPointerDown={(e) => { if (!(e.target as HTMLElement).closest("button")) lift(id, e); }} onDoubleClick={(e) => { if (!only && !(e.target as HTMLElement).closest("button")) grow(id); }}>
        <span className="verb" title={DOES.get(cmd?.verb ?? "")}>{cmd?.verb ?? "?"}</span>
        <button className="lk" data-on={!!panel.link} data-near={near} title={panel.link ? `Linked to group ${panel.link.toUpperCase()}: panels in it follow each other. Click to change (L)` : "Link panels so they show the same company or loan (L)"} aria-label={panel.link ? `Link group ${panel.link.toUpperCase()}` : "Not linked"} onClick={() => cycleLink(id)}>{panel.link ? panel.link.toUpperCase() : <Icon of="link" />}</button>
        <span className="title" title={panel.cmd}>{title}</span>
        <span className="meta">{metaText}</span>
        <span className="tools">
          {rows && <button className="wide" title="The rows behind this panel, as an Excel file" onClick={() => saveFile(`${file}.xlsx`, workbook(panel.cmd, day, answers))}>XLSX</button>}
          {rows && <button className="wide" title="The same rows as plain text, one file per table. Tables over 50,000 rows are left out" onClick={() => answers.forEach((f, name) => f.n <= 50_000 && download(`level3-${name}-${day}.csv`, csv(f)))}>CSV</button>}
          {cmd && cmd.verb !== "HELP" && <button className="opt" title={`How to read ${cmd.verb}`} aria-label={`How to read ${cmd.verb}`} onClick={() => openGuide(undefined, cmd.verb)}><Icon of="ask" /></button>}
          <button className="opt" title="Open a copy to the right ( \\ )" aria-label="Open a copy to the right" onClick={() => split(id, "row", panel.cmd)}><Icon of="right" /></button>
          <button className="opt" title="Open a copy below ( - )" aria-label="Open a copy below" onClick={() => split(id, "col", panel.cmd)}><Icon of="below" /></button>
          {!only && <button className="opt" title={full ? "Back to the desk (F)" : "Fill the screen (F)"} aria-label={full ? "Back to the desk" : "Fill the screen"} aria-pressed={full} onClick={() => grow(id)}><Icon of={full ? "back" : "full"} /></button>}
          {!only && <button title="Close (X)" aria-label="Close" onClick={() => close(id)}><Icon of="close" /></button>}
        </span>
      </header>
      <Answers.Provider value={answers}><div className="pb"><Contain on={`${panel.cmd} ${day}`}>
        {!cmd ? <div className="empty">{"error" in p ? p.error : ""}</div>
          : cmd.verb === "BANK" ? <BankScreen {...props} cmd={cmd} />
          : cmd.verb === "MARK" ? <MarkScreen key={cmd.query} {...props} cmd={cmd} />
          : cmd.verb === "BOOK" ? <BookScreen key={cmd.query} day={day} query={cmd.query} setMeta={setMeta} />
          : cmd.verb === "WALL" ? <WallScreen key={cmd.kind} day={day} kind={cmd.kind} open={open} setMeta={setMeta} />
          : cmd.verb === "MARKET" ? <MarketScreen day={day} open={open} setMeta={setMeta} />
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
          : cmd.verb === "SHOCK" ? <ShockScreen {...props} cmd={cmd} />
          : cmd.verb === "TODAY" ? <TodayScreen {...props} cmd={cmd} />
          : cmd.verb === "PORT" ? <PortScreen {...props} cmd={cmd} />
          : cmd.verb === "MANAGERS" ? <ManagersScreen {...props} />
          : cmd.verb === "UNIVERSE" ? <UniverseScreen {...props} query={cmd.query} />
          : cmd.verb === "DEALS" ? <DealsScreen {...props} />
          : cmd.verb === "HELP" ? <HelpScreen setMeta={setMeta} open={open} />
          : <FirmScreen key={cmd.query} {...props} cmd={cmd} />}
      </Contain></div></Answers.Provider>
    </section>
  );
});

/** A name typed in small letters, written as a name. */
const titled = (q: string) => { const n = nameOf(q); return n === n.toLowerCase() ? n.replace(/(^|\s)[a-z]/g, (x) => x.toUpperCase()) : n; };
function titleOf(c: Cmd, day: string): string {
  switch (c.verb) {
    case "BANK": return c.minAssets ? `Hidden bond losses · banks over $${c.minAssets / 1e9}B` : "Hidden bond losses · all banks";
    case "MARK": return titled(c.query);
    case "BOOK": return `${titled(c.query)} · order book built from filings`;
    case "WALL": return c.kind === "loan" ? "Every private loan" : "Hidden losses, every large bank";
    case "FIRST": return "Who cut first, and who followed";
    case "WORTH": return `${titled(c.query)} · what your shares are worth`;
    case "REWIND": return "Every private value, any day";
    case "MARKET": return "Private credit and private shares";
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
    case "SHOCK": return c.names.length ? "If these borrowers fail" : `The fewest failures that break ${c.k} lending fund${c.k > 1 ? "s" : ""}`;
    case "TODAY": return c.query ? `${nameOf(c.query)} · what each holder should file next` : `What funds should file next${c.kind ? ` · ${c.kind}s` : ""}`;
    case "PORT": return c.list.length ? `Your book · ${c.list.map(([n]) => n.toUpperCase()).join(", ")}` : `${findManager(day, c.query)?.name ?? c.query} · what it can lose`;
    case "MANAGERS": return "Every fund that files its holdings";
    case "UNIVERSE": return "The market, placed by who owns it";
    case "DEALS": return "Listed companies bought for cash";
    case "CROSSOVER": return "Private price against the first public price";
    default: return findCompany(day, c.query)?.name ?? c.query.toUpperCase();
  }
}
