import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import battles from "@/replay-lab/battles.json";
import type { View } from "@/replay-lab/staging";
import { BATTLE_REPLAY } from "@/lib/battlefront/replayFlag";
import { took, verdict } from "./BattleReplay";

const list = battles as unknown as { views: Record<"attacker" | "defender" | "spectator", View> }[];
describe("the step-by-step replay", () => {
  it("is off unless the build switches it on", () => { expect(BATTLE_REPLAY).toBe(false); });
  it("names the recorded winner, whoever watches", () => {
    for (const b of list) for (const v of Object.values(b.views)) expect(verdict(v)[0]).toContain(v.outcome === "attacker_wins" ? `${v.attacker.name} won the raid` : `${v.defender.name} held the plot`);
  });
  it("tells a spectator nothing about what was sent, built or taken", () => {
    for (const b of list) { const words = verdict(b.views.spectator).join(" "); expect(words).not.toMatch(/Sent:|Taken:|troops/); expect(words).toContain("known to the two sides only"); }
  });
  it("can only read: it never sends an order to the server", () => {
    const code = readFileSync(new URL("./BattleReplay.tsx", import.meta.url), "utf8");
    expect(code).not.toMatch(/useMutation|"(POST|PUT|PATCH|DELETE)"/);
  });
  it("tells recorded time in minutes and seconds", () => { expect(took(0)).toBe("0:00"); expect(took(605_000)).toBe("10:05"); });
});
