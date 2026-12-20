// The header badge must name the chain the server is on, not a fixed build label.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/hooks/useNetworkName", () => ({ useNetworkName: () => "LocalNet" }));
vi.mock("@/components/theme-provider", () => ({ useTheme: () => ({ theme: "dark", toggleTheme: () => {} }) }));
vi.mock("./WalletConnect", () => ({ WalletConnect: () => null }));
vi.mock("./HelpDialog", () => ({ HelpDialog: () => null }));
vi.mock("wouter", () => ({ Link: () => null }));

import { TopBar } from "./TopBar";

describe("TopBar network badge", () => {
  it("shows the network the server reports", () => {
    const html = renderToStaticMarkup(createElement(TopBar, { isConnected: true }));
    expect(html).toContain("LOCALNET");
    expect(html).not.toContain("TESTNET");
  });
});
