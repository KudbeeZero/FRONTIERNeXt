import { describe, it, expect } from "vitest";
import { membershipAt, classifyChange, type MembershipRow } from "./factionMembership";

const row = (id: number, ts: number, faction: string | null, kind: MembershipRow["kind"], previousFaction: string | null = null): MembershipRow =>
  ({ id, ts, faction, previousFaction, kind });

describe("membershipAt (faction at the time of an event)", () => {
  const history = [row(1, 100, "NEXUS-7", "baseline"), row(2, 500, "SPECTRE", "switch", "NEXUS-7"), row(3, 900, null, "leave", "SPECTRE"), row(4, 1200, "KRONOS", "join")];

  it("returns the faction in force at that moment, from the latest row at or before it", () => {
    expect(membershipAt(history, 100)).toEqual({ known: true, faction: "NEXUS-7" });
    expect(membershipAt(history, 499)).toEqual({ known: true, faction: "NEXUS-7" });
    expect(membershipAt(history, 500)).toEqual({ known: true, faction: "SPECTRE" });
    expect(membershipAt(history, 1000)).toEqual({ known: true, faction: null });
    expect(membershipAt(history, 5000)).toEqual({ known: true, faction: "KRONOS" });
  });

  it("is unknown before the first recorded row, never 'no faction'", () => {
    expect(membershipAt(history, 99)).toEqual({ known: false, faction: null });
    expect(membershipAt([], 1_000)).toEqual({ known: false, faction: null });
  });

  it("does not depend on the order the rows arrive in; equal timestamps resolve by id", () => {
    const shuffled = [history[3], history[0], history[2], history[1]];
    for (const t of [99, 100, 499, 500, 900, 1199, 1200]) expect(membershipAt(shuffled, t)).toEqual(membershipAt(history, t));
    const tie = [row(8, 700, "VANGUARD", "switch", "SPECTRE"), row(7, 700, "SPECTRE", "join")];
    expect(membershipAt(tie, 700)).toEqual({ known: true, faction: "VANGUARD" });
  });
});

describe("classifyChange", () => {
  it("names the change, and returns null when membership does not change", () => {
    expect(classifyChange(null, "NEXUS-7")).toBe("join");
    expect(classifyChange("NEXUS-7", "SPECTRE")).toBe("switch");
    expect(classifyChange("NEXUS-7", null)).toBe("leave");
    expect(classifyChange("NEXUS-7", "NEXUS-7")).toBeNull();
    expect(classifyChange(null, null)).toBeNull();
  });
});
