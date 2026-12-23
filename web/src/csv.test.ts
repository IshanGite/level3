import { expect, it } from "vitest";
import { csv } from "./csv";
it("quotes commas and quotes, blanks nulls, disarms formulas, keeps negative numbers", () => {
  const data = [["Ares, LP", -1.5], ['say "hi"', null], ["=1+1", 2]];
  const f = { names: ["who", "v"], n: 3, get: (r: number, c: number) => data[r][c], idx: () => 0, rows: () => [], floats: () => new Float32Array() };
  expect(csv(f)).toBe('who,v\r\n"Ares, LP",-1.5\r\n"say ""hi""",\r\n\'=1+1,2\r\n');
});
