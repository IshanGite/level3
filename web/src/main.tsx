import { createRoot } from "react-dom/client";
import "./styles.css";
import { readHash } from "./state";
import { App } from "./App";

readHash();
// Canvases draw text once, so the typeface has to be in before they do; a second and a half is the most it may hold things up.
const type = Promise.all(["400", "600"].map((w) => document.fonts.load(`${w} 12px L3`))).catch(() => {});
Promise.race([type, new Promise((r) => setTimeout(r, 1500))]).then(() => createRoot(document.getElementById("root")!).render(<App />));
