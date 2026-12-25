/**
 * The old "AI Battle Test" banner (ObjectiveHud) is retired from normal gameplay:
 * its win condition (rival territory count reaches zero) cannot happen while AI
 * factions keep expanding, and it polled /api/factions every 30 seconds.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

describe("game page", () => {
  it("does not mount the retired AI Battle Test banner", () => {
    const src = readFileSync(path.join(here, "game.tsx"), "utf8");
    expect(src).not.toMatch(/<ObjectiveHud\b|from\s+["'][^"']*ObjectiveHud/);
    expect(existsSync(path.join(here, "../components/game/ObjectiveHud.tsx"))).toBe(false);
  });
});
