import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { type Cam, CLOSEST, groupOf, GROUPS, HOME, hubs, LAG, matrix, melt, moods, NEAR, project, quartersTo, radius, regions, Room, scale, shrink, type Star, toward, under } from "./space";

const W = 1180, H = 570;
const star = (o: Partial<Star>): Star => ({ id: 0, asset: "1", cik: 1, kind: "listed", name: "", tag: "", industry: "", group: 0, x: 0, y: 0, z: 0, value: 1, holders: 1, was: 1, ret: 0, near: [], ...o });

test("the camera looks at its target from its distance, and right, up and nearer are where they should be", () => {
  for (const c of [HOME, { ...HOME, yaw: 2.4, pitch: -1.1, x: 0.3, y: -0.2, z: 0.5, dist: 0.4 }]) {
    const [x, y, d] = project(matrix(c, W, H), c.x, c.y, c.z, W, H);
    expect(x).toBeCloseTo(W / 2, 3); expect(y).toBeCloseTo(H / 2, 3); expect(d).toBeCloseTo(c.dist, 5);
  }
  const flat: Cam = { yaw: 0, pitch: 0, dist: 1, x: 0, y: 0, z: 0 }, m = matrix(flat, W, H);
  const [x, y, d] = project(m, 0.1, 0.1, 0.2, W, H);
  expect(d).toBeCloseTo(0.8, 5);
  expect(x - W / 2).toBeCloseTo((0.1 * scale(W, H)) / 0.8, 2); expect(H / 2 - y).toBeCloseTo((0.1 * scale(W, H)) / 0.8, 2);
  // Looking from above, something nearer the eye along the floor sits lower on the screen.
  expect(project(matrix({ ...flat, pitch: 0.5 }, W, H), 0, 0, 0.2, W, H)[1]).toBeGreaterThan(H / 2);
});

test("depth stays between the near and far planes", () => {
  const m = matrix({ yaw: 0, pitch: 0, dist: 1, x: 0, y: 0, z: 0 }, W, H), depth = (z: number) => (m[10] * z + m[14]) / (m[11] * z + m[15]);
  expect(depth(1 - NEAR)).toBeCloseTo(-1, 2); expect(depth(-11)).toBeCloseTo(1, 4); expect(depth(0.5)).toBeLessThan(depth(0));
});

test("an eased move gets there, whatever the frame rate, and turns the short way", () => {
  const to: Cam = { yaw: Math.PI * 1.9, pitch: 0.5, dist: CLOSEST, x: 0.3, y: 0.1, z: -0.4 };
  let one = HOME, n = 0;
  for (let done = false; !done && n < 2000; n++) ({ cam: one, done } = toward(one, to, Math.exp(-3 / 60)));
  expect(one).toEqual(to); expect(n).toBeLessThan(400);
  const once = toward(HOME, to, Math.exp(-0.5)).cam, twice = toward(toward(HOME, to, Math.exp(-0.25)).cam, to, Math.exp(-0.25)).cam;
  expect(once.dist).toBeCloseTo(twice.dist, 9); expect(once.x).toBeCloseTo(twice.x, 9);
  expect(toward({ ...HOME, yaw: 0.1 }, to, 0.5).cam.yaw).toBeLessThan(0.1);
});

test("the pointer finds the star it is over, the front one of two, and nothing unlit, too far or melted away", () => {
  const m = matrix({ yaw: 0, pitch: 0, dist: 1, x: 0, y: 0, z: 0 }, W, H), at = new Float32Array([0, 0, 0, 0.02, 0, 0, 0.3, 0.02, 0.4, 0, 0, 0.02, -0.4, 0, 0, 0.02]), light = new Float32Array([1, 1, 1, 0.1]);
  const find = (x: number, y: number, front = NEAR) => under(at, light, m, W, H, x, y, 1, front);
  expect(find(W / 2, H / 2)).toBe(1);
  expect(find(W / 2, H / 2, 0.98)).toBe(0);
  expect(find(W / 2 + 0.4 * scale(W, H), H / 2)).toBe(2);
  expect(find(W / 2 - 0.4 * scale(W, H), H / 2)).toBe(-1);
  expect(find(30, 30)).toBe(-1);
});

test("melting and shrinking are smooth and go only one way", () => {
  expect(melt(0.69, 1)).toBe(0); expect(melt(1, 1)).toBe(1); expect(melt(0.85, 1)).toBeCloseTo(0.5, 6);
  expect(shrink(3)).toBe(1);
  // Closer never makes a disc smaller on the screen, and never more than about twice as large.
  for (let d = 1.2; d > CLOSEST; d *= 0.8) { const now = shrink(d) / d, next = shrink(d * 0.8) / (d * 0.8); expect(next).toBeGreaterThanOrEqual(now); expect(next * 1.2).toBeLessThan(2); }
  expect(radius(0)).toBe(0); expect(radius(8e11) / radius(1e11)).toBeCloseTo(8 ** 0.45, 6);
});

test("names never overlap", () => {
  const r = new Room();
  expect(r.take({ x: 0, y: 0, w: 50, h: 12 })).toBe(true); expect(r.take({ x: 40, y: 5, w: 50, h: 12 })).toBe(false); expect(r.take({ x: 0, y: 15, w: 50, h: 12 })).toBe(true);
});

test("a region is named only where its industry really gathers", () => {
  const knot = (n: number, x: number, industry: string) => Array.from({ length: n }, (_, i) => star({ x: x + 0.02 * Math.sin(i * 7), y: 0.02 * Math.cos(i * 3), z: 0.02 * Math.sin(i), industry }));
  const spread = Array.from({ length: 200 }, (_, i) => star({ x: Math.sin(i * 12.9) * 0.9, y: Math.sin(i * 78.2) * 0.9, z: Math.sin(i * 37.7) * 0.9, industry: "Everywhere" }));
  const got = regions([...knot(40, 0.5, "Banks"), ...knot(200, -0.5, "Drugs"), ...knot(14, -0.5, "Lost in drugs"), ...knot(5, 0, "Few"), ...spread]);
  expect(got.map((r) => r.name)).toEqual(["Drugs", "Banks"]);
  expect(got[1].x).toBeCloseTo(0.5, 1);
});

test("industry codes land in the colour they belong to", () => {
  const name = (sic: number) => GROUPS[groupOf(sic)].name;
  expect(name(6021)).toBe("Banks and insurance"); expect(name(6798)).toBe("Property"); expect(name(3674)).toBe("Technology"); expect(name(7372)).toBe("Technology");
  expect(name(2834)).toBe("Drugs and health"); expect(name(1311)).toBe("Energy, materials, utilities"); expect(name(4911)).toBe("Energy, materials, utilities"); expect(name(0)).toBe("Index funds, foreign, other");
});

test("the play bar has the same quarters, on the same days, as the data", () => {
  const q = quartersTo("2026-12-21");
  expect([q.length, q[0].end, q[0].known, q[q.length - 1].end, q[q.length - 1].known]).toEqual([33, "2018-09-30", "2018-11-17", "2026-09-30", "2026-11-17"]);
  expect(quartersTo("2026-11-16")).toHaveLength(32);
  expect(readFileSync(new URL("../../../pipeline/universe_rows.py", import.meta.url), "utf8")).toMatch(new RegExp(`^LAG = .*\\b${LAG}\\b`, "m"));
});

test("a side column moves the middle of the picture, and only sideways", () => {
  const [x, y, d] = project(matrix(HOME, W, H, 292), HOME.x, HOME.y, HOME.z, W, H);
  expect(x).toBeCloseTo((W - 292) / 2, 3); expect(y).toBeCloseTo(H / 2, 3); expect(d).toBeCloseTo(HOME.dist, 5);
});

test("threads gather toward the middle of their own group and take its colour, never another group's", () => {
  const stars = [star({ id: 0, near: [1, 2] }), star({ id: 1, near: [0, 2] }), star({ id: 2, near: [0, 1] }), star({ id: 3, near: [4] }), star({ id: 4, near: [3] })];
  const place = new Float32Array([0, 0, 0, 1, 3, 0, 0, 1, 0, 3, 0, 1, 9, 9, 9, 1, 9, 9, 7, 1]), hub = hubs(stars, place);
  for (const i of [0, 1, 2]) { expect(hub[i * 4]).toBeCloseTo(1, 5); expect(hub[i * 4 + 1]).toBeCloseTo(1, 5); }
  expect([...hub.slice(12, 15)]).toEqual([9, 9, 8]);
  const tint = new Float32Array([1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1]), mood = moods(stars, tint);
  for (const i of [0, 1, 2]) expect(mood[i * 4]).toBeGreaterThan(mood[i * 4 + 2]);
  for (const i of [3, 4]) expect(mood[i * 4 + 2]).toBeGreaterThan(mood[i * 4]);
});
