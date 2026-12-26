import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import type { Battle } from "@shared/schema";
import { IncomingRaidBanner, incomingRaids } from "./IncomingRaidBanner";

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

  it("shows nothing to the attacker or in peace", () => {
    expect(renderToStaticMarkup(<IncomingRaidBanner state={state([battle("b1")])} playerId="alice" now={() => NOW} />)).toBe("");
    expect(renderToStaticMarkup(<IncomingRaidBanner state={state([])} playerId="bravo" now={() => NOW} />)).toBe("");
  });
});
