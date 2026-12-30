import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(path.resolve(here, rel), "utf8");

// Desktop rail (288 px). Radix ScrollArea wraps its content in a display:table div that grows to the
// widest child, so cards and buttons were pushed past the rail and clipped at the screen edge
// (audit F9: War Room elements reached x=1642 at 1440 px). The Commander panel had a local fix;
// it now lives in the shared component so every panel gets it.
describe("desktop rail layout", () => {
  it("every ScrollArea viewport lays its content out as a block, so no panel grows wider than its rail", () => {
    const src = read("../components/ui/scroll-area.tsx");
    expect(src).toMatch(/<ScrollAreaPrimitive\.Viewport className="[^"]*\[&>div\]:!block[^"]*"/);
  });

  it("War Room tabs wrap onto a second row instead of hiding AI Factions and Targets off the rail", () => {
    const src = read("../components/game/WarRoomPanel.tsx");
    const list = src.match(/<TabsList className="([^"]*)"/)?.[1] ?? "";
    expect(list).toContain("flex-wrap");
    expect(list).not.toContain("overflow-x-auto");
  });

  it("battle card buttons stack when the rail is narrow instead of spilling past it", () => {
    const src = read("../components/game/WarRoomPanel.tsx");
    expect(src).toContain('<div className="flex flex-wrap gap-1.5">');
    expect(src.match(/flex-1 min-w-\[6\.5rem\] h-7/g)?.length).toBe(2);
  });

  it("no-scrollbar is defined, and other scrollbars are thin and themed (no white browser bars)", () => {
    const css = read("../index.css");
    expect(css).toMatch(/\.no-scrollbar\s*\{[^}]*scrollbar-width:\s*none/);
    expect(css).toMatch(/\.no-scrollbar::-webkit-scrollbar\s*\{[^}]*display:\s*none/);
    expect(css).toMatch(/scrollbar-color:\s*hsl\(var\(--primary\)/);
    expect(css).toMatch(/::-webkit-scrollbar-thumb\s*\{[^}]*background/);
  });

  it("War Room lists fill the rail's height instead of stopping at 400 px", () => {
    expect(read("../components/game/WarRoomPanel.tsx")).not.toContain("max-h-[400px]");
  });
});
