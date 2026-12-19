/**
 * client/tests/battle-planner-page.spec.tsx
 *
 * SSR smoke for the Battle Planner page (`@/pages/battle-planner`).
 * Uses `renderToStaticMarkup` to prove the page mounts without throwing
 * with a real query client and a mocked, disconnected wallet hook.
 *
 * NOT covered (future DOM harness): full planner interaction flow,
 * wallet connect/disconnect, attack mutation success/error branches.
 */

import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import BattlePlannerPage from "@/pages/battle-planner";

vi.mock("@/hooks/useWallet", () => ({
  useWallet: () => ({ isConnected: false }),
}));

describe("BattlePlannerPage", () => {
  it("renders the loading state without throwing", () => {
    const queryClient = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <BattlePlannerPage />
      </QueryClientProvider>,
    );
    expect(html).toContain("Loading battle planner");
  });
});
