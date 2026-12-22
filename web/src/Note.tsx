import { useState, type ReactNode } from "react";

/** What this screen is, in one line. Click for the whole explanation. */
export function Note({ children }: { children: ReactNode }) {
  const [full, setFull] = useState(false);
  return <div className={`note${full ? " full" : ""}`} role="button" tabIndex={0} aria-expanded={full} onClick={() => setFull(!full)} onKeyDown={(e) => { if (e.key === "Enter") setFull(!full); }}>{children}</div>;
}
