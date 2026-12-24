import { Children, isValidElement, useState, type ReactNode } from "react";

const length = (n: ReactNode): number => Children.toArray(n).reduce<number>((a, c) => a + (typeof c === "string" || typeof c === "number" ? String(c).length : isValidElement<{ children?: ReactNode }>(c) ? length(c.props.children) : 0), 0);

/** What this screen is: its bold headline, always whole, with the explanation a click away. */
export function Note({ children }: { children: ReactNode }) {
  const [full, setFull] = useState(false), all = Children.toArray(children), at = all.findIndex((c) => isValidElement(c) && c.type === "b");
  // A name on its own is not a headline: "Medallia" says nothing without what follows it.
  if (at < 0 || all.length === at + 1 || length(all.slice(0, at + 1)) < 45) return <div className="note">{children}</div>;
  return (
    <div className="note" data-full={full}>
      {all.slice(0, at + 1)}{full ? <span>{all.slice(at + 1)}</span> : null}{" "}
      <button aria-expanded={full} onClick={() => setFull(!full)}>{full ? "less" : "more"}</button>
    </div>
  );
}
