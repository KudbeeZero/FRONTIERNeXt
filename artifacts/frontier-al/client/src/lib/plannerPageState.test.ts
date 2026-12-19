import { describe, it, expect } from "vitest";
import {
  resolveInitialSource,
  resolveTarget,
  buildAttackPayload,
} from "@/lib/plannerPageState";

const p = (id: string, ownerId: string | null) => ({ id, ownerId }) as any;
const parcels = [p("a", "me"), p("b", "me"), p("t", "enemy"), p("free", null)];
const owned = parcels.filter((x) => x.ownerId === "me");

describe("resolveInitialSource", () => {
  it("uses the draft source when the player still owns it", () => {
    expect(resolveInitialSource(owned, "b")).toBe("b");
  });
  it("falls back to first owned when draft source is stale/unowned", () => {
    expect(resolveInitialSource(owned, "t")).toBe("a");
    expect(resolveInitialSource(owned, null)).toBe("a");
  });
  it("returns null when the player owns nothing", () => {
    expect(resolveInitialSource([], "a")).toBeNull();
  });
});

describe("resolveTarget", () => {
  it("returns the target parcel, distinct from the source", () => {
    expect(resolveTarget(parcels, "t", "me")?.id).toBe("t");
  });
  it("never resolves to a parcel the player owns (no self-attack)", () => {
    expect(resolveTarget(parcels, "a", "me")).toBeNull();
  });
  it("returns null for unknown / null ids", () => {
    expect(resolveTarget(parcels, "zzz", "me")).toBeNull();
    expect(resolveTarget(parcels, null, "me")).toBeNull();
  });
});

describe("buildAttackPayload", () => {
  it("targets the TARGET parcel and sources from the origin parcel", () => {
    const payload = buildAttackPayload({
      playerId: "me",
      target: p("t", "enemy"),
      troops: 5, iron: 1, fuel: 2, crystal: 3,
      commanderId: "c1", sourceParcelId: "a", idempotencyKey: "k",
    });
    expect(payload.targetParcelId).toBe("t");
    expect(payload.sourceParcelId).toBe("a");
    expect(payload.resourcesBurned).toEqual({ iron: 1, fuel: 2 });
    expect(payload.crystalBurned).toBe(3);
    expect(payload.attackerId).toBe("me");
  });
});
