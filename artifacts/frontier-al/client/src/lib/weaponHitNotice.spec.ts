import { describe, expect, it } from "vitest";
import type { GameEvent } from "@shared/schema";
import { weaponHitNotice } from "./weaponHitNotice";

const hit = (id: string, timestamp: number, playerId = "me"): GameEvent => ({
  id,
  type: "weapon_hit",
  playerId,
  parcelId: `plot-${id}`,
  description: `hit ${id}`,
  timestamp,
});

describe("weaponHitNotice", () => {
  it("announces a hit on your plot that you have not seen", () => {
    expect(weaponHitNotice([hit("a", 200)], "me", 100)).toEqual({
      title: "Your plot was hit",
      description: "hit a",
      seenUpTo: 200,
    });
  });

  it("sums up several unseen hits and shows the latest", () => {
    expect(weaponHitNotice([hit("a", 200), hit("b", 300)], "me", 100)).toEqual({
      title: "Your plots were hit 2 times",
      description: "hit b The rest are listed under Events.",
      seenUpTo: 300,
    });
  });

  it("says nothing about seen hits, other players' plots or other events", () => {
    const events: GameEvent[] = [
      hit("old", 100),
      hit("theirs", 500, "them"),
      { ...hit("build", 500), type: "build" },
    ];
    expect(weaponHitNotice(events, "me", 100)).toBeNull();
  });
});
