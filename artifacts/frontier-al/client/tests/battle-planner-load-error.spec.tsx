/** A signed-in player whose game state failed to load is told so, not asked to connect a wallet. */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import BattlePlannerPage from "@/pages/battle-planner";

vi.mock("@/hooks/useWallet", () => ({ useWallet: () => ({ isConnected: true, address: "ADDR" }) }));
vi.mock("@/hooks/useGameState", () => ({
  useGameState: () => ({ data: undefined, isLoading: false, isError: true, refetch: () => {} }),
  useCurrentPlayer: () => null,
  useAttack: () => ({ mutate: () => {} }),
}));

vi.mock("@/lib/personalCommander", () => ({ usePersonalCommander: () => ({ data: undefined }) }));

describe("BattlePlannerPage when the game state fails", () => {
  it("says it could not load and offers a retry", () => {
    const html = renderToStaticMarkup(<BattlePlannerPage />);
    expect(html).toContain("Could not load the game");
    expect(html).toContain("Retry");
    expect(html).not.toContain("Connect your wallet");
  });
});
