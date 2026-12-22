// The screen SQL lives in ../../sql and is shared with the Python tests, which prove that
// no screen can see a filing before its date. This file only binds parameters.
const files = import.meta.glob("../../sql/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export const SQL: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, text]) => [path.split("/").pop()!.replace(".sql", ""), text]),
);

export type Param = string | number | null;

// Same rules as pipeline/db.py bind(): :name -> ?, skipping quoted text, comments and :: casts.
const TOKEN = /'(?:[^']|'')*'|--[^\n]*|(?<![:\w]):([a-z_][a-z0-9_]*)/g;

export function bind(sql: string, params: Record<string, Param>): { text: string; values: Param[] } {
  const values: Param[] = [];
  const text = sql.replace(TOKEN, (whole, name?: string) => {
    if (name === undefined) return whole;
    if (!(name in params)) throw new Error(`missing parameter :${name}`);
    values.push(params[name]);
    return "?";
  });
  return { text, values };
}
