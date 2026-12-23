// The fourth quarter is never filed. This works it out, and says how.
import type { Row } from "../db";
import { addDays, str } from "../format";

export type Fig = { v: number; row: Row | null; made?: string };        // `made` says how, when no filing states the figure
const SHORTER: Record<string, string> = { "12M": "9M", "9M": "6M", "6M": "3M" };

/** Three months ending on a day: as filed, or the longer period less the shorter one inside it. */
export function quarter(get: (line: string, span: string, end: string) => Row | undefined, line: string, end: string): Fig | null {
  const own = get(line, "3M", end);
  if (own) return { v: Number(own.value), row: own };
  if (line === "diluted") return null;                           // an average, so it cannot be subtracted
  for (const span of ["6M", "9M", "12M"]) {
    const long = get(line, span, end);
    if (!long) continue;
    for (let k = 84; k <= 98; k++) {
      const short = get(line, SHORTER[span], addDays(end, -k));
      if (short) return { v: Number(long.value) - Number(short.value), row: long, made: `${span.replace("M", " months")} to ${end} less ${SHORTER[span].replace("M", " months")} to ${str(short.as_of)}` };
    }
  }
  return null;
}
