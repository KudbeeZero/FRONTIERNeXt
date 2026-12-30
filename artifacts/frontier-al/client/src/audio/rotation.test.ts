import { describe, expect, it } from "vitest";
import { nextPiece, trim } from "./rotation";
import { sceneOf } from "./scenes";

const settlement = sceneOf({ base: true });
/** A repeatable stand-in for chance. */
const chance = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe("the settlement's rotation", () => {
  it("has several pieces", () => expect(settlement.tracks.length).toBeGreaterThanOrEqual(5));
  it("does not bring a piece back until at least three others have played", () => {
    const heard: string[] = [], random = chance();
    for (let i = 0; i < 200; i++) heard.push(nextPiece(settlement.tracks, heard, settlement.weights, random));
    heard.forEach((id, i) => expect(heard.slice(Math.max(0, i - 2), i), `turn ${i}`).not.toContain(id));
    expect(new Set(heard).size).toBe(settlement.tracks.length);
  });
  it("favours the settlement's own piece", () => {
    const heard: string[] = [], random = chance(99);
    for (let i = 0; i < 1000; i++) heard.push(nextPiece(settlement.tracks, heard, settlement.weights, random));
    const times = (id: string) => heard.filter((h) => h === id).length;
    expect(times("first-settlement")).toBeGreaterThan(times("beneath-alien-skies"));
  });
  it("still alternates a pair", () => expect(nextPiece(["a", "b"], ["a"])).toBe("b"));
  it("only ever turns a recording down", () => {
    expect(trim(-19, -22)).toBeCloseTo(0.708, 2);
    expect(trim(-24, -22)).toBe(1);
    expect(trim(null, -22)).toBe(1);
  });
});
