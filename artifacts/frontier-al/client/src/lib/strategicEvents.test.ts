import { describe, expect, it } from "vitest";
import { advance, dismiss, emptyFeed, happened, noticeFor, read, type Reading } from "./strategicEvents";

const base: Reading = { at: 1_000, bases: { a: { plotId: 7, buildings: { headquarters: 1 }, full: [], collections: 0 } }, battles: {}, officers: { o: { name: "Ilse", until: 1_500 } }, regroup: 0, trades: {}, chapters: [] };
const ids = (prev: Reading | null, next: Partial<Reading>) => happened(prev, { ...base, at: 2_000, officers: {}, ...next }).map((i) => i.id);
const fight = (over = {}) => ({ status: "pending" as const, mine: true, plotId: 9, won: null, at: 1_800, rival: "Rook", ...over });

describe("what happened between two readings", () => {
  it("says nothing on the very first reading: old state is not news", () => {
    expect(ids(null, { battles: { b: fight() }, chapters: ["Establishment"] })).toEqual([]);
  });
  it("reports a finished building once, by plot, type and level", () => {
    const next = { bases: { a: { ...base.bases.a, buildings: { headquarters: 2, mine: 1 } } } };
    expect(ids(base, next)).toEqual(["built:a:headquarters:2", "built:a:mine:1"]);
  });
  it("reports full storage when it fills, not while it stays full, and again after a collection", () => {
    const full = { ...base.bases.a, full: ["iron"] };
    expect(ids(base, { bases: { a: full } })).toEqual(["full:a:0"]);
    expect(ids({ ...base, bases: { a: full } }, { bases: { a: full } })).toEqual([]);
    expect(ids(base, { bases: { a: { ...full, collections: 1 } } })).toEqual(["full:a:1"]);
  });
  it("tells an incoming raid from the player's own, and only the raid is urgent", () => {
    const items = happened(base, { ...base, at: 2_000, officers: {}, battles: { mine: fight(), theirs: fight({ mine: false }) } });
    expect(items.map((i) => [i.id, i.weight])).toEqual([["sent:mine", 0], ["raid:theirs", 2]]);
  });
  it("reports a result once, also for a battle that began and ended while away, but not old history", () => {
    const won = fight({ status: "resolved", won: true });
    expect(ids({ ...base, battles: { b: fight() } }, { battles: { b: won } })).toEqual(["end:b"]);
    expect(ids(base, { battles: { b: won } })).toEqual(["end:b"]);
    expect(ids(base, { battles: { b: { ...won, at: 500 } } })).toEqual([]);
    expect(ids({ ...base, battles: { b: won } }, { battles: { b: won } })).toEqual([]);
  });
  it("reports an officer's rest ending from the clock, once", () => {
    expect(ids(base, { officers: base.officers })).toEqual(["officer:o:1500"]);
    expect(ids({ ...base, at: 1_600 }, { officers: base.officers })).toEqual([]);
  });
  it("land that changed hands is not a finished building", () => {
    expect(ids(base, { bases: { ...base.bases, z: { plotId: 8, buildings: { mine: 3 }, full: ["iron"], collections: 0 } } })).toEqual([]);
  });
});

describe("a reading", () => {
  const order = (id: string, offererId: string, status = "filled") => ({ id, offererId, status, giveAmount: 5, giveResource: "iron", wantAmount: 2, wantResource: "fuel", filledAt: 1_900, filledByName: "Rook" });
  const reading = read({
    player: { id: "me", commanders: [] } as never, overview: { territories: [], collections: 0 } as never, chapters: [], now: 2_000, plotOf: () => 9, nameOf: () => "Rook",
    battles: [{ id: "x", attackerId: "p", defenderId: "q" }, { id: "y", attackerId: "p", defenderId: "me", status: "resolved", outcome: "attacker_wins", resolveTs: 5, startTs: 1, targetParcelId: "t" }] as never,
    trades: [order("1", "me"), order("2", "other"), order("3", "me", "open")] as never,
  });
  it("holds only this player's battles and accepted offers", () => {
    expect(Object.keys(reading.battles)).toEqual(["y"]);
    expect(reading.battles.y).toMatchObject({ mine: false, won: false });
    expect(Object.keys(reading.trades)).toEqual(["1"]);
  });
});

describe("the feed", () => {
  const next = { ...base, at: 2_000, battles: { b: fight() } };
  it("never adds the same thing twice, even after it was dismissed", () => {
    const one = advance({ ...emptyFeed, last: base }, next);
    expect(one.fresh).toHaveLength(2);
    const cleared = dismiss(one.feed, one.fresh.map((i) => i.id));
    expect(cleared.items).toEqual([]);
    expect(advance({ ...cleared, last: base }, next).fresh).toEqual([]);
  });
  it("gives one notice for several things, and none for an attack or the player's own launch", () => {
    const { fresh } = advance({ ...emptyFeed, last: base }, next);
    expect(noticeFor(fresh)?.title).toBe("Ilse is ready again");
    expect(noticeFor([...fresh, { ...fresh[0], id: "q", weight: 1 }, { ...fresh[0], id: "r", weight: 1 }])?.title).toMatch(/things happened/);
    expect(noticeFor(fresh.filter((i) => i.id === "sent:b"))).toBeNull();
  });
});

describe("an offer accepted while the player is in the game", () => {
  const trade = { t: { text: "2 iron for 1 fuel.", at: 1_200 } };
  it("is reported although the clock-driven readings have moved past it", () => {
    // The list was last read at 1_000; readings since then were stamped later without reading it again.
    const items = happened({ ...base, at: 2_000, tradesAt: 1_000 }, { ...base, at: 2_100, tradesAt: 2_100, trades: trade });
    expect(items.map((i) => i.id)).toEqual(["trade:t"]);
  });
  it("is not news when the list already held it, or it is older than the last read of the list", () => {
    expect(happened({ ...base, tradesAt: 1_300, trades: trade }, { ...base, at: 2_000, tradesAt: 2_000, trades: trade }).filter((i) => i.id.startsWith("trade:"))).toEqual([]);
    expect(happened({ ...base, tradesAt: 1_500 }, { ...base, at: 2_000, tradesAt: 2_000, trades: trade }).filter((i) => i.id.startsWith("trade:"))).toEqual([]);
  });
});
