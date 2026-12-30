// Trades must go out signed in. They used to be bare requests, so the server refused every one of them.
import { beforeEach, expect, it, vi } from "vitest";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const said = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: said }) }));
import { OrdersTab, ParcelsTab } from "./TradeStation";

type Sent = { url: string; method: string; auth: string | null };
let sent: Sent[] = [], refuse = false;
const order = (id: string, offererId: string) => ({ id, offererId, offererName: offererId, giveResource: "iron", giveAmount: 3, wantResource: "fuel", wantAmount: 2, status: "open", createdAt: 1 });
const listing = (id: string, sellerId: string) => ({ id, sellerId, sellerName: sellerId, parentPlotId: 7, subIndex: 0, askPriceAscend: 5, status: "open", createdAt: 1 });

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  sent = []; refuse = false; said.mockClear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "frontier_session_token" ? "TOKEN" : null), setItem() {}, removeItem() {} });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      sent.push({ url, method, auth: new Headers(init!.headers).get("authorization") });
      return refuse ? new Response(JSON.stringify({ error: "Offerer no longer has enough iron" }), { status: 400 }) : Response.json({ success: true });
    }
    return Response.json(url.includes("sub-parcels") ? { listings: [listing("l1", "me"), listing("l2", "you")] } : [order("o1", "me"), order("o2", "you")]);
  }));
});

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });
async function open(Tab: ComponentType<{ currentPlayerId: string }>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); let view!: ReactTestRenderer;
  await act(async () => { view = create(createElement(QueryClientProvider, { client }, createElement(Tab, { currentPlayerId: "me" }))); });
  await settle();
  const words = (n: any): string => (typeof n === "string" ? n : n.children.map(words).join(""));
  return { client, view, press: async (label: RegExp) => { const b = view.root.findAll((n) => n.type === "button" && label.test(words(n)))[0]; expect(b, String(label)).toBeTruthy(); await act(async () => { b.props.onClick({ stopPropagation() {}, preventDefault() {} }); }); await settle(); } };
}

it("accepting and cancelling an offer carry the session", async () => {
  const { press, view } = await open(OrdersTab); await press(/Accept/); await press(/Cancel/);
  expect(sent.map((s) => [s.method, s.url.replace(/^.*\/api/, "/api"), s.auth])).toEqual([["POST", "/api/trade/orders/o2/fill", "Bearer TOKEN"], ["DELETE", "/api/trade/orders/o1", "Bearer TOKEN"]]);
  await act(async () => view.unmount());
});
it("buying and withdrawing a parcel carry the session", async () => {
  const { press, view } = await open(ParcelsTab); await press(/Cancel/); await press(/Buy/);
  expect(sent.map((s) => s.auth)).toEqual(["Bearer TOKEN", "Bearer TOKEN"]); await act(async () => view.unmount());
});
it("three presses before the first answer send one request", async () => {
  const { view } = await open(OrdersTab); const words = (n: any): string => (typeof n === "string" ? n : n.children.map(words).join(""));
  const b = view.root.findAll((n) => n.type === "button" && /Accept/.test(words(n)))[0];
  await act(async () => { for (let i = 0; i < 3; i++) b.props.onClick({ stopPropagation() {}, preventDefault() {} }); }); await settle();
  expect(sent).toHaveLength(1); expect(said.mock.calls.map((c) => c[0].title)).toEqual(["Trade Complete"]); await act(async () => view.unmount());
});
it("says the server's own reason, and re-reads what the player holds", async () => {
  refuse = true; const { press, client, view } = await open(OrdersTab); const again = vi.spyOn(client, "invalidateQueries"); await press(/Accept/);
  expect(said.mock.calls[0][0]).toMatchObject({ title: "Trade not made", description: "Offerer no longer has enough iron" });
  expect(again.mock.calls.map((c) => (c[0] as any).queryKey[0])).toEqual(expect.arrayContaining(["territory", "/api/trade/orders"])); await act(async () => view.unmount());
});
