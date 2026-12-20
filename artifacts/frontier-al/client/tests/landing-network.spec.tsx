/** The landing page names the network the server is really on. */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";

vi.mock("@/hooks/useNetworkName", () => ({ useNetworkName: () => "LocalNet" }));

import { HypeTicker, TokenSection } from "@/pages/landing.tsx";
import { LandingFooter } from "@/pages/landing-shared.tsx";

const render = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <Router ssrPath="/">{node}</Router>
    </QueryClientProvider>,
  );

describe("landing page network label", () => {
  it.each([["ticker", <HypeTicker />], ["token section", <TokenSection />], ["footer", <LandingFooter />]])(
    "the %s does not claim TestNet on another network",
    (_, node) => {
      const html = render(node);
      expect(html).toContain("LocalNet");
      expect(html).not.toMatch(/testnet/i);
    },
  );
});
