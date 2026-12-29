import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import type { Battle } from "@shared/schema";
import { IncomingRaidBanner, endedRaids, incomingRaids } from "./IncomingRaidBanner";

const NOW = 1_000_000;
const battle = (id: string, extra: Partial<Battle> = {}) =>
  ({ id, attackerId: "alice", defenderId: "bravo", targetParcelId: "p7", status: "pending", startTs: NOW - 1_000, resolveTs: NOW + 90_000, ...extra }) as Battle;
const state = (battles: Battle[]) => ({ battles, players: [{ id: "alice", name: "Alice" }], parcels: [{ id: "p7", plotId: 7 }] }) as never;

describe("incoming raids", () => {
  it("lists raids on the player that still run, the soonest first", () => {
    const list = [battle("late", { resolveTs: NOW + 200_000 }), battle("soon"), battle("over", { resolveTs: NOW }), battle("done", { status: "resolved" }), battle("not mine", { defenderId: "cole" })];
    expect(incomingRaids(list, "bravo", NOW).map((b) => b.id)).toEqual(["soon", "late"]);
    expect(incomingRaids(list, undefined, NOW)).toEqual([]);
  });

  it("names the attacker, the plot and the time left, and leads to that battle", () => {
    const html = renderToStaticMarkup(
      <Router ssrPath="/"><IncomingRaidBanner state={state([battle("b/1"), battle("b2", { resolveTs: NOW + 200_000 })])} playerId="bravo" now={() => NOW} /></Router>);
    expect(html).toContain("Alice is raiding plot #7");
    expect(html).toContain("1:30");
    expect(html).toContain("1 more");
    expect(html).toContain('href="/battle-planner?battle=b%2F1"');
  });

  it("reports the raids that ended since the defender last looked, the newest first, and only their own", () => {
    const done = (id: string, extra: Partial<Battle> = {}) => battle(id, { status: "resolved", outcome: "defender_wins", resolveTs: NOW - 5_000, ...extra });
    const list = [done("old", { resolveTs: NOW - 90_000 }), done("new"), done("not mine", { defenderId: "cole" }), battle("running")];
    expect(endedRaids(list, "bravo", 0).map((b) => b.id)).toEqual(["new", "old"]);
    expect(endedRaids(list, "bravo", NOW - 60_000).map((b) => b.id)).toEqual(["new"]);
    expect(endedRaids(list, undefined, 0)).toEqual([]);
  });

  it("says how the last raid ended, that the plot is kept, and opens its report", () => {
    const at = (outcome: "attacker_wins" | "defender_wins") => renderToStaticMarkup(
      <Router ssrPath="/"><IncomingRaidBanner state={state([battle("b1", { status: "resolved", outcome, resolveTs: NOW - 5_000 })])} playerId="bravo" now={() => NOW} seenUpTo={0} /></Router>);
    expect(at("defender_wins")).toContain("Plot #7 held against Alice");
    expect(at("attacker_wins")).toContain("Alice raided plot #7. It is still yours.");
    expect(at("attacker_wins")).toContain('href="/battle-planner?battle=b1"');
  });

  it("shows nothing to the attacker or in peace", () => {
    expect(renderToStaticMarkup(<IncomingRaidBanner state={state([battle("b1")])} playerId="alice" now={() => NOW} />)).toBe("");
    expect(renderToStaticMarkup(<IncomingRaidBanner state={state([])} playerId="bravo" now={() => NOW} />)).toBe("");
  });
});
