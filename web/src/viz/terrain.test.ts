import { describe, expect, it } from "vitest";
import { between, camera, HOME, project, shapeOf, spot, under } from "./terrain";

const W = 700, H = 420, pad = { l: 40, r: 30, t: 20, b: 34 };
describe("the 3D surface's camera", () => {
  it("keeps the whole block inside the panel from every side", () => {
    for (let yaw = -3; yaw < 3; yaw += 0.37) for (const pitch of [0.12, 0.5, 1, 1.5]) for (const [w, h] of [[W, H], [320, 500], [1400, 260]]) {
      const s = shapeOf(w, h), m = camera({ yaw, pitch, zoom: 1 }, s, w, h, pad);
      for (let i = 0; i < 8; i++) {
        const [x, y, d] = project(m, w, h, i & 1 ? s.ax : -s.ax, i & 2 ? s.ay : 0, i & 4 ? s.az : -s.az);
        expect(d).toBeGreaterThan(1);
        expect(x).toBeGreaterThan(pad.l - 0.6); expect(x).toBeLessThan(w - pad.r + 0.6); expect(y).toBeGreaterThan(pad.t - 0.6); expect(y).toBeLessThan(h - pad.b + 0.6);
      }
    }
  });
  it("draws up as up, and later rows as further away", () => {
    const s = shapeOf(W, H), m = camera({ ...HOME, yaw: 0 }, s, W, H, pad);
    expect(project(m, W, H, 0, 1, 0)[1]).toBeLessThan(project(m, W, H, 0, 0, 0)[1]);
    expect(project(m, W, H, 0, 0, 1)[2]).toBeGreaterThan(project(m, W, H, 0, 0, -1)[2]);
    expect(project(m, W, H, 1, 0, 0)[0]).toBeGreaterThan(project(m, W, H, -1, 0, 0)[0]);
  });
  it("finds the point under the mouse, and the ridge in front of the valley", () => {
    const C = 30, R = 20, z = new Float32Array(C * R).fill(0.1), s = shapeOf(W, H), m = camera(HOME, s, W, H, pad);
    const [x, y] = project(m, W, H, spot(12, C) * s.ax, 0.1 * s.ay, spot(7, R) * s.az);
    expect(under(m, s, W, H, C, R, z, x, y)).toEqual({ c: 12, r: 7 });
    expect(under(m, s, W, H, C, R, z, 2, 2)).toBeNull();
    z[7 * C + 12] = NaN;
    expect(under(m, s, W, H, C, R, z, x, y)).not.toEqual({ c: 12, r: 7 });
  });
  it("reads heights between points", () => {
    expect(between([0, 1, 2, 3], 2, 2, 0.5, 0.5)).toBeCloseTo(1.5);
    expect(between([0, 1, 2, 3], 2, 2, 9, 9)).toBeCloseTo(3);
  });
});
