// A failed list in the Market says so and can be retried. It used to read { error } as data and crash the panel.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { HistoryTab, OrdersTab, RankingsTab } from "./TradeStation";
import { MarketsTab, MyBetsTab, PastMarketsTab } from "./PredictionMarkets";

let answer: { ok: boolean; status: number; json: () => Promise<unknown> };
const fails = { ok: false, status: 500, json: async () => ({ error: "Failed to load" }) };
const empty = { ok: true, status: 200, json: async () => [] };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const shows = (view: ReactTestRenderer) => view.root.findAll((n) => n.props["data-testid"] === "could-not-load").length > 0;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn(async () => answer));
});

const props = { currentPlayerId: "me", currentPlayerName: "Me", currentPlayerAscend: 5 };
const lists = { OrdersTab, HistoryTab, RankingsTab, MarketsTab, MyBetsTab, PastMarketsTab } as unknown as Record<string, ComponentType<typeof props>>;

describe("Market lists when the server fails", () => {
  for (const [name, Tab] of Object.entries(lists)) {
    it(`${name} says so, then recovers with Try again`, async () => {
      answer = fails;
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      let view!: ReactTestRenderer;
      await act(async () => { view = create(createElement(QueryClientProvider, { client }, createElement(Tab, props))); });
      await settle();
      expect(shows(view)).toBe(true);
      answer = empty;
      const retry = view.root.findAll((n) => n.type === "button" && JSON.stringify(n.children.map(String)).includes("Try again"))[0];
      await act(async () => { retry.props.onClick(); });
      await settle();
      expect(shows(view)).toBe(false);
      await act(async () => { view.unmount(); });
    });
  }
});
