// The sheets that open over the desk: every desk at a glance, the key map, and naming a layout.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { decodeLayout, encodeLayout, rects } from "./layout";
import { DESKS, forgetLayout, openDesk, savedLayouts, saveLayout, useAppState } from "../state";
import { KEYS } from "./actions";
import { say, setUi, useUi } from "./ui";
import { Icon } from "./Icon";

export const shut = () => setUi({ over: "", seed: "" });

/** Holds the keyboard while it is open and hands it back to whatever had it. */
export function Sheet({ name, children, className = "" }: { name: string; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    if (!box.current!.contains(document.activeElement)) box.current!.focus();
    return () => was?.isConnected ? was.focus({ preventScroll: true }) : undefined;
  }, []);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); shut(); }
    if (e.key !== "Tab" || e.defaultPrevented) return;
    const all = [...box.current!.querySelectorAll<HTMLElement>("button, input, [tabindex='0']")], at = all.indexOf(document.activeElement as HTMLElement);
    e.preventDefault(); all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
  };
  return (
    <div className="over" onPointerDown={(e) => { if (e.target === e.currentTarget) shut(); }}>
      <div className={`sheet-over ${className}`} role="dialog" aria-modal="true" aria-label={name} tabIndex={-1} ref={box} onKeyDown={key}>{children}</div>
    </div>
  );
}

/** A desk drawn small: its panels where they will be, each with its command. */
export function Mini({ layout, w = 196, h = 98 }: { layout: string; w?: number; h?: number }) {
  const tree = decodeLayout(layout), { boxes } = rects(tree, w, h), cmd = new Map<string, string>();
  const walk = (n: ReturnType<typeof decodeLayout>): void => { if ("dir" in n) { walk(n.a); walk(n.b); } else cmd.set(n.id, n.cmd); };
  walk(tree);
  return (
    <svg className="mini" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      {[...boxes].map(([id, b]) => { const [verb, ...rest] = cmd.get(id)!.split(" "); return (
        <g key={id}><rect x={b.x + 0.5} y={b.y + 0.5} width={Math.max(0, b.w - 1)} height={Math.max(0, b.h - 1)} />
          <text x={b.x + 7} y={b.y + 15}>{verb}</text>{b.h > 34 && <text className="of" x={b.x + 7} y={b.y + 28}>{rest.join(" ").replace("bank:719739", "SVB").slice(0, Math.floor((b.w - 10) / 6))}</text>}</g>); })}
    </svg>
  );
}

function Launch() {
  const s = useAppState(), now = encodeLayout(s.layout), mine = savedLayouts(), groups = [...new Set(DESKS.map((d) => d.group))];
  return (
    <Sheet name="Desks" className="launch">
      <header><h2>Desks</h2><p>A desk is a set of panels on the day that shows them best. Change one however you like; press <kbd>S</kbd> to keep it.</p><button onClick={shut} aria-label="Close"><Icon of="close" /></button></header>
      {mine.length > 0 && <section><h3>Yours</h3><div>{mine.map((d) => (
        <div className="slot" key={d.name}><button className="deskcard" aria-pressed={d.layout === now} onClick={() => { openDesk(d); shut(); }}><Mini layout={d.layout} /><b>{d.name}</b><span>Clock at {d.day}</span></button>
          <button className="forget" title="Forget this layout" aria-label={`Forget ${d.name}`} onClick={() => forgetLayout(d.name)}><Icon of="close" /></button></div>))}</div></section>}
      {groups.map((g) => <section key={g}><h3>{g}</h3><div>{DESKS.filter((d) => d.group === g).map((d) => (
        <button className="deskcard" key={d.name} aria-pressed={d.layout === now} onClick={() => { openDesk(d); shut(); }}><Mini layout={d.layout} /><b>{d.name}{d.key && <kbd>{d.key}</kbd>}</b><span>{d.what}</span></button>))}</div></section>)}
    </Sheet>
  );
}

function KeyMap() {
  const arrows = (id: string) => /^(go|carry)-/.test(id), rows = KEYS.filter((k) => !arrows(k.id) || k.id.endsWith("-left"));
  return (
    <Sheet name="Keys" className="keymap">
      <header><h2>Keys</h2><button onClick={shut} aria-label="Close"><Icon of="close" /></button></header>
      <div>{["Find", "Panels", "Clock"].map((g) => <section key={g}><h3>{g}</h3><dl>{rows.filter((k) => k.group === g).map((k) => <div key={k.id}><dt>{k.label}</dt><dd><kbd>{arrows(k.id) ? k.key.replace("←", "arrow") : k.key}</kbd></dd></div>)}
        {g === "Find" && <div><dt>Open a desk</dt><dd><kbd>1</kbd> to <kbd>0</kbd></dd></div>}
        {g === "Clock" && <div><dt>Any day</dt><dd>drag the bar</dd></div>}
      </dl></section>)}
        <section><h3>Mouse</h3><dl>
          <div><dt>Move a panel</dt><dd>drag its title bar</dd></div><div><dt>Trade two panels</dt><dd>drop on the middle</dd></div><div><dt>Fill the screen</dt><dd>double-click the title</dd></div>
          <div><dt>Resize</dt><dd>drag the line between</dd></div><div><dt>Compare a day across charts</dt><dd>point at one</dd></div></dl></section>
        <section><h3>In a table</h3><dl><div><dt>Rows</dt><dd><kbd>↑</kbd> <kbd>↓</kbd></dd></div><div><dt>Open the row</dt><dd><kbd>Enter</kbd></dd></div><div><dt>Sort</dt><dd>click a heading</dd></div></dl></section>
      </div>
    </Sheet>
  );
}

function Save() {
  const s = useAppState(), input = useRef<HTMLInputElement>(null), desk = DESKS.find((d) => d.layout === encodeLayout(s.layout));
  const [name, setName] = useState(desk ? `My ${desk.name.toLowerCase()}` : `Layout ${savedLayouts().length + 1}`), taken = savedLayouts().some((x) => x.name === name.trim());
  useEffect(() => input.current!.select(), []);
  const save = (e: React.FormEvent) => { e.preventDefault(); const n = name.trim(); if (!n) return; saveLayout(n); shut(); say(`Saved ${n}`); };
  return (
    <Sheet name="Save this layout" className="save"><form onSubmit={save}><Mini layout={encodeLayout(s.layout)} />
      <label>Name<input ref={input} autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
      <p>{taken ? "Replaces the layout with this name. " : ""}Keeps the panels, what they show and the day, in this browser only.</p>
      <div className="acts"><button type="submit" disabled={!name.trim()}>Save</button><button type="button" onClick={shut}>Cancel</button></div></form></Sheet>
  );
}

export function Sheets() {
  const { over, said } = useUi();
  return <>{over === "desks" && <Launch />}{over === "keys" && <KeyMap />}{over === "save" && <Save />}<div className="said" role="status" data-on={!!said}>{said}</div></>;
}
