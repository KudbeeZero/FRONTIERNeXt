import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(path.resolve(here, rel), "utf8");

/** Each `<CommanderPanel ... />` element's prop block. */
function commanderPanelBlocks(src: string): string[] {
  const out: string[] = [];
  let i = src.indexOf("<CommanderPanel");
  while (i !== -1) {
    const end = src.indexOf("/>", i);
    out.push(src.slice(i, end));
    i = src.indexOf("<CommanderPanel", end);
  }
  return out;
}

describe("War Room target lists", () => {
  it("every CommanderPanel in GameLayout receives the world parcels, so target lists are not empty", () => {
    const blocks = commanderPanelBlocks(read("../components/game/GameLayout.tsx"));
    expect(blocks.length).toBeGreaterThanOrEqual(3);
    for (const b of blocks) expect(b).toMatch(/allParcels=\{/);
  });

  it("the Commander panel scroll area cannot grow wider than its rail", () => {
    expect(read("../components/game/CommanderPanel.tsx")).toContain("[&_[data-radix-scroll-area-viewport]>div]:!block");
  });
});
