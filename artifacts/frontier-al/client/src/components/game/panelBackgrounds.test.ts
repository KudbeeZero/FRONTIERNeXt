// Tailwind 3 silently drops a colour whose opacity step it does not have
// (bg-card/97), which left whole panels see-through.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SCALE = new Set([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100]);
const PANELS = ["territory/TerritoryPanel.tsx", "territory/TerritoryHud.tsx", "TacticalTerminal.tsx", "dev/DevPanel.tsx"];

describe("game panel colours", () => {
  it.each(PANELS)("%s only uses opacity steps that exist", (file) => {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    const unknown = [...source.matchAll(/\b(?:bg|border|text)-(?:\[[^\]]+\]|[a-z]+(?:-\d+)?)\/(\d+)\b/g)]
      .filter((m) => !SCALE.has(Number(m[1])))
      .map((m) => m[0]);
    expect(unknown).toEqual([]);
  });
});
