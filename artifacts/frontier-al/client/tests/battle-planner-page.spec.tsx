/**
 * client/tests/battle-planner-page.spec.tsx
 *
 * SSR smoke for the Battle Planner page (`@/pages/battle-planner`).
 * Uses `renderToStaticMarkup` with a real query client and a mocked wallet hook.
 *
 * NOT covered (future DOM harness): full planner interaction flow,
 * wallet connect/disconnect, attack mutation success/error branches.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import BattlePlannerPage from "@/pages/battle-planner";

const h = vi.hoisted(() => ({ wallet: { isConnected: false, address: null as string | null } }));

vi.mock("@/hooks/useWallet", () => ({ useWallet: () => h.wallet }));

function renderPage(gameState?: unknown): string {
  const queryClient = new QueryClient();
  if (gameState) queryClient.setQueryData(["/api/game/state"], gameState);
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <BattlePlannerPage />
    </QueryClientProvider>,
  );
}

describe("BattlePlannerPage", () => {
  beforeEach(() => {
    h.wallet = { isConnected: false, address: null };
  });

  it("renders the loading state without throwing", () => {
    expect(renderPage()).toContain("Loading battle planner");
  });

  it("renders the planner for a connected wallet that has a player", () => {
    h.wallet = { isConnected: true, address: "ADDR" };
    const html = renderPage({
      players: [{ id: "p1", address: "ADDR", commanders: [] }],
      parcels: [],
      battles: [],
    });
    expect(html).toContain('data-testid="battle-planner"');
  });
});
