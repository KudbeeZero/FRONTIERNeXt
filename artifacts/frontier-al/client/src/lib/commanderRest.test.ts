import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { commanderRestNotice } from "./commanderRest";

// Browser walk 2026-12-25 (alice, War Table): the only Commander was on its 12 h cooldown, but the
// planner let the player pick it, set a commitment and reach Review before the button turned into
// "COMMANDER LOCKED". The Commander step must say so up front.
describe("commander rest notice", () => {
  const locked = (ms: number) => ({ state: "locked" as const, lockRemainingMs: ms });
  const available = { state: "available" as const, lockRemainingMs: 0 };
  const maxed = { state: "maxed" as const, lockRemainingMs: 0 };

  it("warns when every officer is regrouping, with the soonest return", () => {
    expect(commanderRestNotice([locked(5_000_000), locked(14_000_000)], null)).toEqual({ readyInMs: 5_000_000 });
  });

  it("stays quiet when any officer can lead the attack", () => {
    expect(commanderRestNotice([locked(5_000_000), available], null)).toBeNull();
  });

  it("covers the free personal Commander", () => {
    expect(commanderRestNotice([], locked(60_000))).toEqual({ readyInMs: 60_000 });
    expect(commanderRestNotice([], available)).toBeNull();
  });

  it("does not claim a return time when Commanders are busy rather than resting", () => {
    expect(commanderRestNotice([maxed], null)).toBeNull();
    expect(commanderRestNotice([], null)).toBeNull();
  });

  it("the planner shows the notice on the Commander step (static wiring check)", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(path.resolve(here, "../components/game/BattlePlanner.tsx"), "utf8");
    const step = src.slice(src.indexOf('step === "commander" && ('), src.indexOf('step === "commitment" && ('));
    expect(step).toContain('data-testid="planner-commander-resting"');
    expect(src).toContain("commanderRestNotice(");
  });
});
