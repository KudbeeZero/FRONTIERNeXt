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
    const src = read("../components/game/GameLayout.tsx");
    const blocks = commanderPanelBlocks(src);
    expect(blocks.length).toBeGreaterThanOrEqual(3);
    for (const b of blocks) expect(b).toMatch(/\{\.\.\.commanderPanelProps\}|allParcels=\{/);
    const shared = src.slice(src.indexOf("const commanderPanelProps: CommanderPanelProps = {"));
    expect(shared.slice(0, shared.indexOf("\n  };"))).toContain("allParcels: gameState?.parcels ?? []");
  });

  it("the Commander panel scroll area cannot grow wider than its rail", () => {
    expect(read("../components/game/CommanderPanel.tsx")).toContain("[&_[data-radix-scroll-area-viewport]>div]:!block");
  });

  it("the planner's launch button truncates long states instead of widening the rail", () => {
    const src = read("../components/game/BattlePlanner.tsx");
    expect(src).toMatch(/className="flex-1 min-w-0 font-display uppercase tracking-wide text-xs"/);
    expect(src).toContain('<span className="truncate">{footerLabel()}</span>');
  });
});

describe("CommanderPanel strike odds", () => {
  it("has no local win-chance formula; odds come from the server forecast", () => {
    const src = read("../components/game/CommanderPanel.tsx");
    expect(src).not.toMatch(/Math\.min\(95/);
    expect(src).toContain("/api/sub-parcels/${selectedSubParcelId}/forecast");
    expect(src).not.toMatch(/fetch\(resolveApiUrl\(`\/api\/sub-parcels/);
  });
});
