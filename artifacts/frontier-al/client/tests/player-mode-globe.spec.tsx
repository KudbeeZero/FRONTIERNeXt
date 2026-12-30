// What a player sees over the planet, and what only appears once developer tools are switched on.
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setDevMode } from "@/lib/devMode";
import { GlobeHUD, PlayerLegend } from "@/components/game/globe/GlobeHUD";

vi.mock("@/hooks/useGameSocket", () => ({ useChainHealth: () => null }));
afterEach(() => setDevMode(false));

const read = async (node: React.ReactNode) => {
  let view: ReturnType<typeof create>;
  await act(async () => { view = create(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>); });
  const box = view!.root.findByProps({ "data-testid": "globe-telemetry" });
  const out = { hidden: box.props.hidden, text: JSON.stringify(view!.toJSON()) };
  await act(async () => view!.unmount());
  return out;
};

describe("the planet in player mode", () => {
  it("has no clock and no recording mark", async () => {
    const quiet = await read(<GlobeHUD activeBattleCount={0} />);
    expect(quiet.hidden).toBe(true);
    const fighting = await read(<GlobeHUD activeBattleCount={2} />);
    expect(fighting.hidden).toBe(false);
    expect(fighting.text).toContain("under way");
    expect(fighting.text).not.toMatch(/UTC|REC"/);
  });
  it("shows the clock with developer tools", async () => {
    expect((await read(<GlobeHUD activeBattleCount={0} replayTime={0} />)).text).not.toContain("UTC");
    setDevMode(true);
    expect((await read(<GlobeHUD activeBattleCount={0} replayTime={0} />)).text).toContain("00:00:00 UTC");
  });
  it("says what the green mark means", () => {
    expect(renderToStaticMarkup(<PlayerLegend />)).toContain("Your land");
  });
});
