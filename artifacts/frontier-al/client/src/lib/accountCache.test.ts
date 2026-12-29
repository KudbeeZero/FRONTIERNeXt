import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { clearPrivateQueries, createAccountCacheGuard, isPrivateQuery } from "./accountCache";
import { personalCommanderQueryKey } from "./personalCommander";

const seed = (qc: QueryClient, playerId: string) => {
  qc.setQueryData(personalCommanderQueryKey(playerId), { status: "named", commander: { id: `pc-${playerId}`, name: `Cmdr ${playerId}` } });
  qc.setQueryData(["commander-memories", playerId], { memories: [{ title: `secret of ${playerId}` }] });
  qc.setQueryData(["commander-welcome", playerId], { show: true });
  qc.setQueryData(["commander", playerId], { name: "x" });
  qc.setQueryData(["commander-genesis", `pc-${playerId}`], { dna: "private" });
  qc.setQueryData(["territory", playerId], { territories: [] });
};

describe("account-scoped Commander cache", () => {
  it("keys the personal Commander by player, so two players never share an entry", () => {
    expect(personalCommanderQueryKey("a")).not.toEqual(personalCommanderQueryKey("b"));
  });

  it("treats every Commander, memory, welcome, Genesis and territory query as private, and the world map as public", () => {
    expect(isPrivateQuery(personalCommanderQueryKey("a"))).toBe(true);
    for (const root of ["commander-memories", "commander-welcome", "commander", "commander-genesis", "territory", "commander-service-record-nft"]) {
      expect(isPrivateQuery([root, "a"])).toBe(true);
    }
    expect(isPrivateQuery(["territory-map"])).toBe(false);
    expect(isPrivateQuery(["/api/game/state"])).toBe(false);
  });

  it("drops Battlefront briefings, which are answered for one viewer but keyed by plot or battle only", () => {
    const qc = new QueryClient();
    const guard = createAccountCacheGuard(qc);
    guard("a");
    qc.setQueryData(["battlefront", "/api/battlefront/battles/1"], { orders: "a's stores" });
    guard("b");
    expect(qc.getQueryData(["battlefront", "/api/battlefront/battles/1"])).toBeUndefined();
  });

  it("removes one player's private data and keeps public data", () => {
    const qc = new QueryClient();
    seed(qc, "a");
    qc.setQueryData(["territory-map"], { plots: 3 });
    clearPrivateQueries(qc);
    expect(qc.getQueryData(["commander-memories", "a"])).toBeUndefined();
    expect(qc.getQueryData(personalCommanderQueryKey("a"))).toBeUndefined();
    expect(qc.getQueryData(["commander-genesis", "pc-a"])).toBeUndefined();
    expect(qc.getQueryData(["territory-map"])).toEqual({ plots: 3 });
  });

  it("clears when the signed-in player changes, including through a logged-out gap, but not on first sign-in or reloads of the same player", () => {
    const qc = new QueryClient();
    const guard = createAccountCacheGuard(qc);
    guard(null);
    guard("a");
    seed(qc, "a");
    guard("a");
    expect(qc.getQueryData(["commander-memories", "a"])).toBeDefined();
    guard(null); // logged out: the next player must not see a's data
    guard("b");
    expect(qc.getQueryData(["commander-memories", "a"])).toBeUndefined();
    expect(qc.getQueryData(personalCommanderQueryKey("a"))).toBeUndefined();
    seed(qc, "b");
    guard("c"); // direct switch without a gap
    expect(qc.getQueryData(["commander-memories", "b"])).toBeUndefined();
  });
});
