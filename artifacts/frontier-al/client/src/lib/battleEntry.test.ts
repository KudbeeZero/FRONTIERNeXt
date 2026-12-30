import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(path.resolve(here, rel), "utf8");
const layout = () => read("../components/game/GameLayout.tsx");
const between = (src: string, from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));

// Owner, 2026-12-25: the battle screen pops up in the middle and walks the player through the attack.
// Before: an attack request switched the 288 px right rail to the Commander tab and opened the
// planner there, with three different attack buttons on screen (browser walk, main 7b426cd).
describe("battle entry", () => {
  it("every attack request opens the centered battle window instead of the side rail", () => {
    const fn = between(layout(), "const handleRequestAttack", "const handleAttackConfirm");
    expect(fn).toContain("setLaunchOpen(true)");
    expect(fn).not.toContain('setActiveTab("commander")');
  });

  it("a successful launch closes the battle window and opens the live battle view", () => {
    const fn = between(layout(), "const handleAttackConfirm", "const handleBuild");
    const success = between(fn, "onSuccess", "onError");
    expect(success).toContain("setLaunchOpen(false)");
    expect(success).toContain("watchBattle(battleId)");
    expect(between(layout(), "const watchBattle", "const handleAttackConfirm")).toContain("setWatchingBattleId(battleId)");
  });

  it("the floating plot popup is hidden while the battle window is open, so it cannot cover the steps", () => {
    const src = layout();
    const at = src.indexOf("const plotWindowOpen =");
    const rule = src.slice(at, src.indexOf(";", at));
    expect(at).toBeGreaterThan(0);
    expect(rule).toContain("!launchOpen");
    // Nor does it sit on top of the Base window for the same plot.
    expect(rule).toContain("territoryWindows.base?.parcelId !== selectedParcel.id");
    expect(src).toContain("{plotWindowOpen && selectedParcel && (");
  });

  it("the battle window is rendered by the game layout and sends orders through the existing launch path", () => {
    const src = layout();
    const el = between(src, "<BattleLaunchDialog", "/>");
    expect(el).toContain("open={launchOpen}");
    expect(el).toContain("onAttack={handleAttackConfirm}");
    expect(el).toContain("isAttacking={attackMutation.isPending}");
  });
});
