import { describe, it, expect } from "vitest";
import { viewSubplotWar, mergeSubplotNotices, unseenFor, claimLiveToast, type SubplotWarRecord } from "./subplotWar";

const rec = (over: Partial<SubplotWarRecord> = {}): SubplotWarRecord => ({
  id: "b1", subParcelId: "sp1", parentPlotId: 12, parentParcelId: "parcel-12", subIndex: 3,
  attackerId: "A", defenderId: "D", attackerName: "Alice", defenderName: "Bob",
  outcome: "attacker_wins", ownershipChanged: true,
  ts: 1000, attackerSeenAt: null, defenderSeenAt: null, ...over,
});

describe("viewSubplotWar", () => {
  it("tells an attacker who won that the subplot is theirs", () => {
    const v = viewSubplotWar(rec(), "A")!;
    expect(v.role).toBe("attacker");
    expect(v.headline).toBe("You captured subplot 4 of plot #12 from Bob");
    expect(v.parcelId).toBe("parcel-12");
  });
  it("tells an offline defender what was lost and to whom", () => {
    const v = viewSubplotWar(rec(), "D")!;
    expect(v.role).toBe("defender");
    expect(v.headline).toBe("Alice captured your subplot 4 on plot #12");
  });
  it("reports a repelled strike on both sides without claiming ownership moved", () => {
    const r = rec({ outcome: "defender_wins", ownershipChanged: false });
    expect(viewSubplotWar(r, "A")!.headline).toBe("Your strike on Bob's subplot 4 of plot #12 was repelled");
    expect(viewSubplotWar(r, "D")!.headline).toBe("You held subplot 4 on plot #12 against Alice");
  });
  it("shows nothing to a player who was not in the battle", () => {
    expect(viewSubplotWar(rec(), "X")).toBeNull();
    expect(viewSubplotWar(rec(), null)).toBeNull();
  });
  it("never exposes power numbers or the other side's id in the view", () => {
    const json = JSON.stringify(viewSubplotWar(rec(), "D"));
    expect(json).not.toMatch(/power/i);
    expect(json).not.toContain("\"A\"");
  });
});

describe("unseen and dedupe", () => {
  it("counts only the viewer's own unseen side", () => {
    const rs = [rec({ id: "1", defenderSeenAt: 5 }), rec({ id: "2" })];
    expect(unseenFor(rs, "D").map((r) => r.id)).toEqual(["2"]);
    expect(unseenFor(rs, "A").map((r) => r.id)).toEqual(["1", "2"]);
  });
  it("merging a reconnect replay does not duplicate and keeps newest first", () => {
    const a = rec({ id: "1", ts: 1 });
    const b = rec({ id: "2", ts: 2 });
    const merged = mergeSubplotNotices([b, a], [a, b, rec({ id: "3", ts: 3 })]);
    expect(merged.map((r) => r.id)).toEqual(["3", "2", "1"]);
  });
});

describe("claimLiveToast", () => {
  it("toasts a battle once, even when it is delivered again after a reconnect", () => {
    const seen = new Set<string>();
    expect(claimLiveToast(seen, "b1", true)).toBe(true);
    expect(claimLiveToast(seen, "b1", true)).toBe(false);
    expect(claimLiveToast(seen, "b2", true)).toBe(true);
  });
  it("an instance without a handler never claims the battle, so the one with a handler still toasts", () => {
    const seen = new Set<string>();
    expect(claimLiveToast(seen, "b1", false)).toBe(false);
    expect(claimLiveToast(seen, "b1", true)).toBe(true);
  });
});
