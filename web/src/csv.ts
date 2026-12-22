import type { Frame } from "./db";

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // A leading = + - @ in filed text would run as a formula in Excel, so it is quoted off.
  const safe = typeof v === "string" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function csv(f: Frame): string {
  const out = [f.names.map(cell).join(",")];
  for (let r = 0; r < f.n; r++) out.push(f.names.map((_, c) => cell(f.get(r, c))).join(","));
  return out.join("\r\n") + "\r\n";
}
export function download(name: string, text: string) {
  const a = document.createElement("a"), url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
