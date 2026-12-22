import { describe, expect, it } from "vitest";
import { groupOf, worth } from "./holding";

describe("share class, from real filing labels", () => {
  it.each([
    ["DATABRICKS SER G CVY PFD STCK PP", "preferred"], ["OPENAI GROUP PBC A-2 PC PP", "preferred"], ["Databricks, Inc. Series L", "preferred"],
    ["STRIPE INC CL B COMMON PP", "common"], ["Space Exploration Technologies Corp., Class A", "common"], ["DISCORD COMMON SHARES   /", "common"],
    ["DATABRICKS INC PP", "unstated"], ["Epic Games, Inc.", "unstated"],
  ])("%s is %s", (label, want) => expect(groupOf(label)).toBe(want));
});
it("an option under water is worth nothing, not less than nothing", () => {
  expect(worth({ shares: 100, strike: 5 }, 12)).toBe(700);
  expect(worth({ shares: 100, strike: 20 }, 12)).toBe(0);
});
