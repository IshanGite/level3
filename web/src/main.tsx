import { createRoot } from "react-dom/client";
import "./styles.css";
import { readHash } from "./state";
import { App } from "./App";

readHash();
createRoot(document.getElementById("root")!).render(<App />);
