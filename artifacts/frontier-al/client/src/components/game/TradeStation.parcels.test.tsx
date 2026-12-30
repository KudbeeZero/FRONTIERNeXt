// Buying a listed sub-parcel: ownership, listings and balances are re-read, the
// button stays busy until the new listings arrive, and a failed read is shown.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

import { ParcelsTab } from "./TradeStation";

const listing = {
  id: "l1", subParcelId: "s1", parentPlotId: 7, subIndex: 2,
  sellerId: "them", sellerName: "Rival", askPriceAscend: 50, status: "open",
};
const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });

let listings: () => ReturnType<typeof reply>;
let buy: () => ReturnType<typeof reply>;

async function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["/api/plots/7/sub-parcels"], {});
  client.setQueryData(["/api/game/state"], {});
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(createElement(QueryClientProvider, { client },
      createElement(ParcelsTab, { currentPlayerId: "me" })));
  });
  await settle();
  const stale = (key: string) => client.getQueryState([key])?.isInvalidated;
  return { view, client, stale };
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = (view: ReactTestRenderer) => JSON.stringify(view.toJSON());
const buyButtons = (view: ReactTestRenderer) =>
  view.root.findAll((n) => n.type === "button" && n.children.includes("Buy"));
const clickBuy = async (view: ReactTestRenderer) => {
  await act(async () => { buyButtons(view)[0].props.onClick(); });
  await settle();
};

beforeEach(() => {
  toast.mockClear();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  listings = () => reply({ listings: [listing] });
  buy = () => reply({ success: true });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
    init?.method === "POST" ? buy() : listings()));
});

describe("Trade Station sub-parcel purchase", () => {
  it("re-reads ownership and balances after a purchase", async () => {
    const { view, stale } = await render();
    await clickBuy(view);
    expect(stale("/api/plots/7/sub-parcels")).toBe(true);
    expect(stale("/api/game/state")).toBe(true);
  });

  it("re-reads ownership after a refused purchase too", async () => {
    buy = () => reply({ error: "Listing not open" }, false);
    const { view, stale } = await render();
    await clickBuy(view);
    expect(stale("/api/plots/7/sub-parcels")).toBe(true);
  });

  it("keeps Buy disabled until the new listings arrive", async () => {
    const { view } = await render();
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    listings = () => ({ ok: true, status: 200, json: () => held.then(() => ({ listings: [] })) });
    await clickBuy(view);
    expect(buyButtons(view)[0].props.disabled).toBe(true);
    await act(async () => { release(); });
    await settle();
    expect(buyButtons(view)).toHaveLength(0);
  });

  it("says when the refresh failed and does not offer the old listing", async () => {
    const { view } = await render();
    listings = () => reply({ error: "Internal server error" }, false);
    await clickBuy(view);
    expect(text(view)).toContain("Listings could not be refreshed");
    expect(buyButtons(view)[0].props.disabled).toBe(true);
  });

  it("does not call a failed first load an empty market", async () => {
    listings = () => reply({ error: "Internal server error" }, false);
    const { view } = await render();
    expect(text(view)).toContain("Listings could not be refreshed");
    expect(text(view)).not.toContain("No sub-parcels listed");
  });
});
