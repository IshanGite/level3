// A small Excel writer. Cells hold numbers, text or formulas, and it works the formulas out itself, so a reader that does
// not calculate (a phone, a mail preview) still shows the right figures, and a test can compare the sheet with the engine.
export type Look = "text" | "head" | "title" | "note" | "money" | "pct" | "times" | "num" | "date";
type Cell = { v: number | string; f?: string; look: Look; input?: boolean; bold?: boolean; top?: boolean };
const LOOKS: Look[] = ["text", "head", "title", "note", "money", "pct", "times", "num", "date"];
const FORMATS: Record<Look, string> = { text: "General", head: "General", title: "General", note: "General", money: '#,##0.0_);\\(#,##0.0\\);\\-_)', pct: '0.0%_);\\(0.0%\\);0.0%_)', times: '0.00"x"', num: "#,##0.00", date: "General" };

export const letter = (c: number): string => (c >= 26 ? letter(Math.floor(c / 26) - 1) : "") + String.fromCharCode(65 + (c % 26));
export class Sheet {
  cells = new Map<string, Cell>(); widths: number[] = []; freeze = "";
  constructor(readonly name: string) {}
  /** `v` starting with "=" is a formula. `input` marks a number a person may change: blue, by the usual convention. */
  put(at: string, v: number | string, look: Look = "text", more: Partial<Cell> = {}) {
    if (typeof v === "string" && v.startsWith("=")) this.cells.set(at, { v: NaN, f: v.slice(1), look, ...more });
    else this.cells.set(at, { v, look, ...more });
  }
}

/** Enough of Excel's grammar for our own sheets: + - * / ^, comparisons, IF, MAX, MIN, SUM, ABS, ranges, other sheets. */
export class Book {
  sheets: Sheet[] = [];
  sheet(name: string): Sheet { const s = new Sheet(name); this.sheets.push(s); return s; }
  private busy = new Set<Cell>(); private done = new Set<Cell>();
  value(sheet: string, at: string): number {
    const c = this.sheets.find((s) => s.name === sheet)?.cells.get(at);
    if (!c) return 0;
    if (c.f && !this.done.has(c)) {
      if (this.busy.has(c)) throw new Error(`${sheet}!${at} refers to itself`);
      this.busy.add(c); c.v = this.work(c.f, sheet); this.busy.delete(c); this.done.add(c);
    }
    return typeof c.v === "number" ? c.v : 0;
  }
  private work(f: string, home: string): number {
    const toks = f.match(/[A-Za-z]+!\$?[A-Z]+\$?\d+|\$?[A-Z]+\$?\d+|\d+\.?\d*(?:[eE][-+]?\d+)?|[A-Z]+|<>|<=|>=|[-+*/^(),:<>=]/g) ?? [];
    let i = 0;
    const eat = (t: string) => { if (toks[i] !== t) throw new Error(`wanted ${t} in ${f}`); i++; };
    const place = (t: string): [string, string] => { const [a, b] = t.includes("!") ? t.split("!") : [home, t]; return [a, b.replace(/\$/g, "")]; };
    const atom = (): number => {
      const t = toks[i++];
      if (t === "(") { const v = compare(); eat(")"); return v; }
      if (t === "-") return -power();
      if (t === "+") return power();
      if (/^[A-Z]+$/.test(t) && toks[i] === "(") {
        i++;
        const args: number[] = [];
        while (toks[i] !== ")") {
          if (toks[i + 1] === ":") {
            const [s, a] = place(toks[i]), [, b] = place(toks[i + 2]), pa = /([A-Z]+)(\d+)/.exec(a)!, pb = /([A-Z]+)(\d+)/.exec(b)!, no = (x: string) => [...x].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
            for (let r = Number(pa[2]); r <= Number(pb[2]); r++) for (let c = no(pa[1]); c <= no(pb[1]); c++) args.push(this.value(s, letter(c) + r));
            i += 3;
          } else args.push(compare());
          if (toks[i] === ",") i++;
        }
        i++;
        switch (t) { case "IF": return args[0] ? args[1] : args[2]; case "MAX": return Math.max(...args); case "MIN": return Math.min(...args); case "SUM": return args.reduce((a, b) => a + b, 0); case "ABS": return Math.abs(args[0]); }
        throw new Error(`no ${t} in this writer`);
      }
      if (/^[\d.]/.test(t)) return Number(t);
      return this.value(...place(t));
    };
    const power = (): number => { let v = atom(); while (toks[i] === "^") { i++; v = v ** atom(); } return v; };
    const product = (): number => { let v = power(); while (toks[i] === "*" || toks[i] === "/") v = toks[i++] === "*" ? v * power() : v / power(); return v; };
    const sum = (): number => { let v = product(); while (toks[i] === "+" || toks[i] === "-") v = toks[i++] === "+" ? v + product() : v - product(); return v; };
    const compare = (): number => {
      const a = sum(), op = toks[i];
      if (!["<", ">", "<=", ">=", "=", "<>"].includes(op)) return a;
      i++; const b = sum();
      return Number(op === "<" ? a < b : op === ">" ? a > b : op === "<=" ? a <= b : op === ">=" ? a >= b : op === "=" ? a === b : a !== b);
    };
    const v = compare();
    if (i !== toks.length) throw new Error(`cannot read ${f}`);
    return v;
  }

  file(): Uint8Array<ArrayBuffer> {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"), X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", pack = "http://schemas.openxmlformats.org/package/2006";
    for (const s of this.sheets) for (const at of s.cells.keys()) this.value(s.name, at);
    // Fonts: black, blue input, bold, white head, title, grey note, green link to another sheet.
    const styleOf = (c: Cell) => LOOKS.indexOf(c.look) * 16 + (c.input ? 1 : c.f && /[A-Za-z]+!/.test(c.f) && !/[-+*/(]/.test(c.f) ? 2 : 0) + (c.bold ? 4 : 0) + (c.top ? 8 : 0);
    const xfs: string[] = [];
    for (const look of LOOKS) for (let k = 0; k < 16; k++) {
      const font = look === "head" ? 3 : look === "title" ? 4 : look === "note" ? 5 : (k & 3) === 1 ? 1 : (k & 3) === 2 ? 6 : k & 4 ? 2 : 0;
      xfs.push(`<xf numFmtId="${FORMATS[look] === "General" ? 0 : 164 + LOOKS.indexOf(look)}" fontId="${font}" fillId="${look === "head" ? 2 : (k & 3) === 1 ? 3 : 0}" borderId="${k & 8 ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${look === "head" ? ' applyAlignment="1"><alignment horizontal="right"/></xf>' : "/>"}`);
    }
    const font = (more: string, color: string, size = 10) => `<font>${more}<sz val="${size}"/><color rgb="FF${color}"/><name val="Arial"/></font>`;
    const styles = `${X}<styleSheet ${main}><numFmts count="${LOOKS.length}">${LOOKS.map((l, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(FORMATS[l])}"/>`).join("")}</numFmts>` +
      `<fonts count="7">${font("", "000000")}${font("", "0000FF")}${font("<b/>", "000000")}${font("<b/>", "FFFFFF")}${font("<b/>", "000000", 14)}${font("<i/>", "666666", 9)}${font("", "007A33")}</fonts>` +
      `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0A0E11"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF9E5"/></patternFill></fill></fills>` +
      `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF000000"/></top><bottom/><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs></styleSheet>`;
    const files: [string, string][] = [
      ["[Content_Types].xml", `${X}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${this.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
      ["_rels/.rels", `${X}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `${X}<workbook ${main} xmlns:r="${rel}"><sheets>${this.sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
      ["xl/_rels/workbook.xml.rels", `${X}<Relationships xmlns="${pack}/relationships">${this.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${this.sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", styles]];
    this.sheets.forEach((s, i) => {
      const rows = new Map<number, [number, string][]>();
      for (const [at, c] of s.cells) {
        const [, l, r] = /([A-Z]+)(\d+)/.exec(at)!, col = [...l].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0), st = styleOf(c);
        const xml = c.f ? `<c r="${at}" s="${st}"><f>${esc(c.f)}</f>${Number.isFinite(c.v) ? `<v>${c.v}</v>` : ""}</c>` : typeof c.v === "number" ? (Number.isFinite(c.v) ? `<c r="${at}" s="${st}"><v>${c.v}</v></c>` : "") : `<c r="${at}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
        rows.set(Number(r), [...(rows.get(Number(r)) ?? []), [col, xml]]);
      }
      const split = /([A-Z]+)(\d+)/.exec(s.freeze), view = split ? `<pane xSplit="${split[1].charCodeAt(0) - 65}" ySplit="${Number(split[2]) - 1}" topLeftCell="${s.freeze}" activePane="bottomRight" state="frozen"/>` : "";
      files.push([`xl/worksheets/sheet${i + 1}.xml`, `${X}<worksheet ${main}><sheetViews><sheetView showGridLines="0" workbookViewId="0"${i ? "" : ' tabSelected="1"'}>${view}</sheetView></sheetViews>${s.widths.length ? `<cols>${s.widths.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : ""}<sheetData>${[...rows].sort((a, b) => a[0] - b[0]).map(([r, cs]) => `<row r="${r}">${cs.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join("")}</row>`).join("")}</sheetData></worksheet>`]);
    });
    return zip(files);
  }
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
/** A zip with nothing squeezed: an Excel file is a zip of XML, and these are small. */
export function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], index: Uint8Array[] = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), b = enc.encode(text);
    let crc = ~0; for (const x of b) crc = TABLE[(crc ^ x) & 255] ^ (crc >>> 8);
    const head = (central: boolean) => {
      const h = new DataView(new ArrayBuffer(central ? 46 : 30)); let o = 0;
      const u16 = (v: number) => { h.setUint16(o, v, true); o += 2; }, u32 = (v: number) => { h.setUint32(o, v >>> 0, true); o += 4; };
      u32(central ? 0x02014b50 : 0x04034b50); if (central) u16(20);
      u16(20); u16(0x0800); u16(0); u16(0); u16(0x21); u32(~crc); u32(b.length); u32(b.length); u16(n.length); u16(0);
      if (central) { u16(0); u16(0); u16(0); u32(0); u32(at); }
      return new Uint8Array(h.buffer);
    };
    index.push(head(true), n); parts.push(head(false), n, b); at += 30 + n.length + b.length;
  }
  const size = index.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  const all = [...parts, ...index, new Uint8Array(end.buffer)], out = new Uint8Array(at + size + 22);
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}
export function saveFile(name: string, data: Uint8Array<ArrayBuffer>) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
