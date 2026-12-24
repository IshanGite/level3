// How Level 3 works, told twice beside one set of pictures. Scrolling the words moves the grains.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { VERBS, type Verb } from "../commands";
import { encodeLayout } from "../desk/layout";
import { SHELVES } from "../desk/desks";
import { EXAMPLE } from "../desk/help";
import { Mark3 } from "../desk/Mark";
import { getUi, openGuide, say, setUi, useUi, type Voice } from "../desk/ui";
import { DESKS, openDesk, showHash, TODAY } from "../state";
import { useBox } from "../viz/canvas";
import { facts, scenes, type Facts, type Saved } from "./scenes";
import { Stage } from "./stage";
import { EASY, STEPS, type Try } from "./words";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const VOICES: [Voice, string, string][] = [["plain", "New to this", "No finance needed"], ["pro", "I know markets", "Method, results and limits"]];
/** A page by its name, or by a command it explains. */
const find = (step: string) => Math.max(0, STEPS.findIndex((s) => s.id === step || s.uses.includes(step as Verb)));
const bold = (s: string) => s.split("**").map((t, i) => (i % 2 ? <b key={i}>{t}</b> : <Fragment key={i}>{t}</Fragment>));

let kept: Promise<Facts> | null = null;
const load = () => (kept ??= fetch(new URL("data/guide.json", document.baseURI)).then((r) => { if (!r.ok) throw new Error(`guide.json answered ${r.status}`); return r.json(); }).then((s: Saved) => facts(s)).catch((e) => { kept = null; throw e; }));

/** Leave the guide for the real thing. */
function go(t: Try): void {
  const desk = t.desk ? DESKS.find((d) => d.name === t.desk)! : { day: TODAY, layout: encodeLayout({ id: "p1", cmd: t.cmd! }) };
  setUi({ guide: "", landing: false }); openDesk({ day: t.day ?? desk.day, layout: desk.layout }); showHash(); say("Press G to go back to the guide");
}
const shut = () => { setUi({ guide: "" }); if (getUi().landing) history.replaceState(null, "", location.pathname + location.search); else showHash(); };

export default function Guide({ voice }: { voice: Voice }) {
  const [d, setD] = useState<Facts | null>(null), [error, setError] = useState("");
  useEffect(() => { load().then(setD, (e) => setError(String(e))); }, []);
  if (!d) return <div className="guide" role="dialog" aria-modal="true" aria-label="Guide"><div className="boot"><Mark3 size={3} /><p>{error ? `The guide could not be read: ${error}` : "Opening the guide"}</p>{error ? <button className="act" onClick={shut}>Close</button> : <i />}</div></div>;
  return <Pages d={d} voice={voice} />;
}

function Pages({ d, voice }: { d: Facts; voice: Voice }) {
  const { step } = useUi(), at = find(step), pro = voice === "pro", now = STEPS[at];
  const words = useRef<HTMLDivElement>(null), page = useRef<HTMLDivElement>(null), [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), stage = useRef<Stage>(null);
  const art = useMemo(() => scenes(d, pro), [d, pro]), scene = art[now.id], knob = scene.knob, [set, setV] = useState(0), auto = useRef(0);
  // On the first paint of a page the slider still holds the last page's value, which can lie outside this one's range.
  const v = knob ? Math.min(knob.max, Math.max(knob.min, set)) : set;

  const jump = (i: number, smooth = true) => { const el = words.current?.children[Math.max(0, Math.min(STEPS.length - 1, i))] as HTMLElement | undefined; if (el) words.current!.scrollTo({ top: el.offsetTop, behavior: smooth && !still() ? "smooth" : "auto" }); };
  // The page being read is the one that crosses a line a little above the middle.
  const read = () => {
    const el = words.current!, line = el.scrollTop + el.clientHeight * 0.42; let i = 0;
    for (let k = 0; k < STEPS.length; k++) if ((el.children[k] as HTMLElement).offsetTop <= line) i = k;
    if (STEPS[i].id !== getUi().step) setUi({ step: STEPS[i].id });
  };
  // Opening the guide, or changing tab, keeps the same page. The two texts differ in length, so it is found again.
  useLayoutEffect(() => { jump(at, false); }, [voice]);
  useEffect(() => { history.replaceState(null, "", `#guide=${voice}/${now.id}`); }, [voice, now]);
  useEffect(() => { const back = document.activeElement as HTMLElement | null; words.current!.focus({ preventScroll: true }); return () => { if (back?.isConnected) back.focus({ preventScroll: true }); }; }, []);
  // A link inside the guide's own address (the back button, a pasted link) moves the words to match.
  useEffect(() => { const f = () => requestAnimationFrame(() => jump(find(getUi().step), false)); window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, []);

  useEffect(() => {
    const st = (stage.current ??= new Stage(cv.current!, still())), k = scene.knob, start = k ? (k.play && still() ? k.max : k.start) : 0;
    st.show(scene, start, performance.now()); setV(start); auto.current = k?.play && !still() ? performance.now() + 1500 : 0;
  }, [scene]);
  useEffect(() => {
    let id = 0; stage.current!.size(w, h);
    const tick = (t: number) => {
      id = requestAnimationFrame(tick); const st = stage.current!, k = st.scene?.knob;
      if (auto.current && k?.play && t > auto.current) {
        const p = Math.min(1, (t - auto.current) / (k.play * 1000)), to = k.min + Math.round(((k.max - k.min) * p) / k.step) * k.step;
        if (p === 1) auto.current = 0; if (to !== st.v) { st.set(to); setV(to); }
      }
      st.frame(t);
    };
    id = requestAnimationFrame(tick); return () => cancelAnimationFrame(id);
  }, [w, h]);

  const slide = (to: number) => { auto.current = 0; stage.current!.set(to); setV(to); };
  const drag = useRef<[number, number] | null>(null);
  const point = (e: React.PointerEvent) => {
    const r = cv.current!.getBoundingClientRect(), st = stage.current!;
    if (drag.current) { st.spin((e.clientX - drag.current[0]) * 0.006, (e.clientY - drag.current[1]) * 0.005); drag.current = [e.clientX, e.clientY]; st.point(-1, -1); } else st.point(e.clientX - r.left, e.clientY - r.top);
  };
  const key = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement, own = el.tagName === "INPUT" || el.getAttribute("role") === "tab";
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); }
    else if (e.key === "Tab") {
      const all = [...page.current!.querySelectorAll<HTMLElement>("button:not([tabindex='-1']), input, [tabindex='0']")].filter((x) => x.offsetParent), i = all.indexOf(document.activeElement as HTMLElement);
      if (i === (e.shiftKey ? 0 : all.length - 1)) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); }
    } else if (!own && (["ArrowDown", "ArrowRight", "PageDown"].includes(e.key) || (e.key === " " && !e.shiftKey && el.tagName !== "BUTTON"))) { e.preventDefault(); jump(at + 1); }
    else if (!own && ["ArrowUp", "ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); jump(at - 1); }
  };
  const tabKey = (e: React.KeyboardEvent) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); const to = pro ? "plain" : "pro"; openGuide(to); document.getElementById(`voice-${to}`)?.focus(); } };

  return (
    <div className="guide" role="dialog" aria-modal="true" aria-label="How Level 3 works" ref={page} onKeyDown={key}>
      <header>
        <b><Mark3 size={1.15} />LEVEL 3</b>
        <div role="tablist" aria-label="Who is reading" onKeyDown={tabKey}>
          {VOICES.map(([id, name, sub]) => <button key={id} id={`voice-${id}`} role="tab" aria-selected={voice === id} aria-controls="guide-words" tabIndex={voice === id ? 0 : -1} onClick={() => openGuide(id)}><b>{name}</b><span>{sub}</span></button>)}
        </div>
        <button className="shut" onClick={shut} title="Close (Esc)">Close<kbd>Esc</kbd></button>
      </header>
      <nav aria-label="Pages">{STEPS.map((s, i) => <button key={s.id} aria-current={i === at ? "step" : undefined} data-past={i < at} title={s.short} onClick={() => jump(i)}><i /><span>{s.short}</span></button>)}</nav>
      <div className="words" id="guide-words" role="tabpanel" aria-labelledby={`voice-${voice}`} tabIndex={0} ref={words} onScroll={read}>
        {STEPS.map((s, i) => {
          const t = s[voice];
          return (
            <section key={s.id} data-on={i === at} aria-label={t.title}>
              <h2>{t.title}</h2>
              {t.body(d).map((p, k) => <p key={k}>{bold(p)}</p>)}
              {t.words && <dl>{t.words.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>}
              {s.tries.length > 0 && <div className="tries">{s.tries.map((x) => <button key={x.say} onClick={() => go(x)}><span>{x.say}</span><code>{x.cmd ?? `${x.desk} desk`}</code></button>)}</div>}
              {i === STEPS.length - 1 && <Index pro={pro} />}
            </section>
          );
        })}
      </div>
      <div className="stage">
        <div className="art" ref={box} data-turn={!!scene.turn}>
          <canvas ref={cv} role="img" aria-label={`${now[voice].title}. ${scene.key}`} onPointerMove={point} onPointerLeave={() => { if (!drag.current) stage.current?.point(-1, -1); }}
            onPointerDown={(e) => { if (scene.turn) { drag.current = [e.clientX, e.clientY]; e.currentTarget.setPointerCapture(e.pointerId); } else point(e); }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
        </div>
        <footer>
          {knob && <label><span>{knob.label}</span><input type="range" min={knob.min} max={knob.max} step={knob.step} value={v} style={{ "--at": `${((v - knob.min) / (knob.max - knob.min)) * 100}%` } as React.CSSProperties} aria-valuetext={knob.say(v)} onChange={(e) => slide(Number(e.target.value))} /><b>{knob.say(v)}</b></label>}
          <p>{scene.key}</p>
        </footer>
      </div>
    </div>
  );
}

/** Every command there is, by the shelf it sits on. A click opens a real one. */
function Index({ pro }: { pro: boolean }) {
  const does = new Map<Verb, string>(VERBS.map((v) => [v.verb, v.does]));
  return (
    <div className="index">
      {SHELVES.map((s) => (
        <div key={s.name}><h3>{s.name}</h3>
          {s.verbs.map((v) => <button key={v} onClick={() => go({ say: v, cmd: EXAMPLE[v] ?? v })}><b>{v}</b><span>{pro ? does.get(v) : EASY[v]}</span></button>)}
        </div>
      ))}
    </div>
  );
}
