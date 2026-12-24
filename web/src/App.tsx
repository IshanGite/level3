import { lazy, Suspense, useEffect, useState } from "react";
import { open as openDb, loadBoot, boot } from "./db";
import { loadDirectory } from "./directory";
import { useAppState, set, get, setCmd, split, panels, openDesk, DESKS } from "./state";
import { Clock } from "./Clock";
import { RunningTape } from "./viz/Tape";
import { loadCompanies } from "./listed/companies";
import { Workspace } from "./desk/Desk";
import { Finder } from "./desk/Finder";
import { Sheets } from "./desk/Over";
import { onKey } from "./desk/actions";
import { encodeLayout } from "./desk/layout";
import { openGuide, say, setUi, useUi } from "./desk/ui";
import { Icon } from "./desk/Icon";
import { Emblem } from "./desk/Emblem";
import { Mark3 } from "./desk/Mark";
import { Landing } from "./landing/Landing";

const Guide = lazy(() => import("./guide/Guide"));

export function App() {
  const [msg, setMsg] = useState<string | null>("");
  useEffect(() => {
    // Saved answers paint the opening screen; the database engine follows once that is on screen.
    Promise.all([loadBoot(), loadDirectory()])
      .then(() => { setMsg(null); setTimeout(() => { openDb().catch((e) => setMsg(`The database could not start: ${e}`)); loadCompanies().catch(() => {}); }, 400); })
      .catch((e) => setMsg(`Could not start: ${e}`));
  }, []);
  const { landing, over, guide } = useUi(), ready = msg === null, [under, setUnder] = useState(false);
  return (
    <>
      <div className="app" inert={landing || !!guide}>{ready && (!landing || under) ? <Ready /> : !landing && <div className="boot"><Mark3 size={3} /><p>{msg || "Reading the filings"}</p>{!msg && <i />}</div>}</div>
      {landing && !guide && <Landing ready={ready} error={msg ?? ""} leave={() => setUnder(true)} done={() => { setUi({ landing: false }); setUnder(false); }} />}
      {ready && guide && <Suspense fallback={<div className="guide" />}><Guide voice={guide} /></Suspense>}
      {ready && landing && over === "find" && <Finder />}
      {ready && landing && <Sheets />}
    </>
  );
}

/** Open a command from outside any panel: reuse a panel of the same kind, else split the focused one. */
function route(c: string): void {
  const verb = c.split(" ")[0], s = get(), other = panels(s.layout).find((x) => x.cmd.split(" ")[0] === verb);
  if (other) { setCmd(other.id, c); set({ focus: other.id }); } else split(s.focus, "row", c);
}

function Ready() {
  const s = useAppState(), { over } = useUi();
  useEffect(() => { window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, []);
  return (
    <>
      <Top />
      <Clock day={s.day} />
      <Workspace />
      <RunningTape day={s.day} open={route} />
      {over === "find" && <Finder />}
      <Sheets />
    </>
  );
}

function Top() {
  const here = encodeLayout(useAppState().layout);
  return (
    <div className="top">
      <button className="brand" title="Opening page" onClick={() => setUi({ landing: true })}><Mark3 />LEVEL 3</button>
      <nav className="desks" aria-label="Desks">
        {DESKS.filter((d) => d.key).map((d) => <button key={d.key} title={d.what} aria-pressed={d.layout === here} onClick={() => openDesk(d)}><Emblem of={d.name} size={17} /><i>{d.key}</i><span>{d.name}</span></button>)}
      </nav>
      <button className="seek" onClick={() => setUi({ over: "find", seed: "" })} title="Find anything ( / )"><Icon of="find" /><span>Company, fund, loan or command</span><kbd>/</kbd></button>
      <Meter />
    </div>
  );
}

function Meter() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // After the first paint, like the app's own start; a failure is shown there.
    const id = setTimeout(() => openDb().then(() => setReady(true), () => {}), 400);
    return () => clearTimeout(id);
  }, []);
  return (
    <div className="meter">
      <span className="eng" data-on={ready} title="Every query runs in a database inside this tab. Nothing you type is sent anywhere."><i /><b>{boot.claims.toLocaleString("en-US")}</b> SEC claims</span>
      <button onClick={() => navigator.clipboard.writeText(location.href).then(() => say("Copied a link to this exact view and day"), () => say("The browser refused; copy the address bar instead"))} title="Copy a link to this exact view and day">Copy link</button>
      <button onClick={() => openGuide()} title="How everything here works, in plain words or in finance terms (G)">Guide</button>
      <button onClick={() => setUi({ over: "keys" })} title="Keys ( ? )" aria-label="Keys">?</button>
    </div>
  );
}
