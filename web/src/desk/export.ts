// The rows behind a panel as an Excel file: one sheet per question asked of the database, and one that says what it is.
import { Book, letter } from "../xlsx";
import type { Frame } from "../db";

export const MOST = 20_000;
export function workbook(cmd: string, day: string, answers: Map<string, Frame>): Uint8Array<ArrayBuffer> {
  const book = new Book(), about = book.sheet("About"), used = new Set(["about"]);
  about.widths = [22, 90];
  about.put("A1", cmd, "title");
  [["Clock", `${day}: only what was public by this day`], ["Source", "Public US government filings, through Level 3"], ["Not advice", "Information only"]].forEach(([a, b], i) => { about.put(`A${i + 3}`, a, "text", { bold: true }); about.put(`B${i + 3}`, b); });
  let line = 7;
  for (const [name, f] of answers) {
    // Excel allows 31 characters in a sheet's name, no two alike whatever the case.
    let tab = name.replace(/[^A-Za-z0-9 _]/g, " ").slice(0, 28), n = 2;
    while (used.has(tab.toLowerCase())) tab = `${name.slice(0, 26)} ${n++}`;
    used.add(tab.toLowerCase());
    const rows = Math.min(f.n, MOST), s = book.sheet(tab);
    about.put(`A${line}`, tab, "text", { bold: true }); about.put(`B${line++}`, `${f.n.toLocaleString("en-US")} rows${rows < f.n ? `, first ${rows.toLocaleString("en-US")} kept` : ""}`);
    s.freeze = "A2";
    s.widths = f.names.map((x) => Math.min(44, Math.max(11, x.length + 3)));
    f.names.forEach((x, c) => s.put(`${letter(c)}1`, x, "head"));
    for (let r = 0; r < rows; r++) f.names.forEach((_, c) => {
      const v = f.get(r, c);
      if (v == null) return;
      // Written straight in, never through `put`: filed text that starts with "=" must stay text.
      const cell = typeof v === "number" || typeof v === "bigint" ? Number(v) : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, 32000);
      if (typeof cell !== "number" || Number.isFinite(cell)) s.cells.set(`${letter(c)}${r + 2}`, { v: cell, look: "text" });
      if (typeof cell === "string" && cell.length > s.widths[c]) s.widths[c] = Math.min(44, cell.length + 2);
    });
  }
  return book.file();
}
