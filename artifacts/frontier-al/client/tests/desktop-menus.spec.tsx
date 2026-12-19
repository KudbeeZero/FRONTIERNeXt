import { describe, it, expect, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { fetchEconomics } from "@/lib/fetchEconomics";
import { RAIL_TABS } from "@/lib/railTabs";
import { isRailTab } from "@/lib/panelNav";
import { HelpContent } from "@/components/game/HelpDialog";

afterEach(() => vi.unstubAllGlobals());

const respond = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("fetchEconomics", () => {
  it("rejects a 503 instead of handing the error body to the page", async () => {
    respond(503, { error: "Blockchain not initialized yet" });
    await expect(fetchEconomics()).rejects.toThrow("503");
  });

  it("returns the figures on success", async () => {
    respond(200, { ownedParcelCount: 4 });
    await expect(fetchEconomics()).resolves.toEqual({ ownedParcelCount: 4 });
  });
});

describe("Help popup", () => {
  it("describes every side-panel tab", () => {
    const html = renderToStaticMarkup(<HelpContent />);
    expect(RAIL_TABS).toHaveLength(11);
    for (const tab of RAIL_TABS) {
      expect(isRailTab(tab.id)).toBe(true);
      expect(html).toContain(tab.label);
    }
    expect(html).toContain('href="/info/gameplay"');
  });
});
