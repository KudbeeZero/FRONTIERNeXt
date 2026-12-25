import { describe, expect, it } from "vitest";
import { applyDoctrineVoice } from "./genesisVoice";

describe("Genesis doctrine dialogue", () => {
  it("adds stable, distinct framing for all five archetypes without changing strategic facts", () => {
    const facts = ["Two attacks are pending.", "No confirmed losses are recorded."];
    const archetypes = ["sentinel", "phantom", "reaper", "architect", "diplomat"] as const;
    const rendered = archetypes.map((archetype) => applyDoctrineVoice(facts, archetype));

    expect(new Set(rendered.map((lines) => lines[0])).size).toBe(5);
    for (let index = 0; index < archetypes.length; index += 1) {
      expect(rendered[index].slice(1)).toEqual(facts);
      expect(applyDoctrineVoice(facts, archetypes[index])).toEqual(rendered[index]);
    }
  });

  it("preserves legacy dialogue when no Genesis profile exists", () => {
    const facts = ["Three plots are owned."];
    expect(applyDoctrineVoice(facts, null)).toEqual(facts);
  });
});
