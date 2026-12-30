// A refused cell purchase usually means the grid on screen is out of date: it
// must be re-read and the refusal shown, or the Buy button stays live and silent.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClientProvider } from "@tanstack/react-query";
import type { LandParcel, Player } from "@shared/schema";

const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

import { queryClient } from "@/lib/queryClient";
import { SubParcelGrid } from "./SubParcelGrid";

const parcel = { id: "p1", plotId: 7, ownerId: "them", isSubdivided: true } as unknown as LandParcel;
const player = { id: "me", ascend: 500 } as unknown as Player;
const cell = { id: "s1", parentPlotId: 7, subIndex: 0, ownerId: null, purchasePriceAscend: 50, improvements: [] };
const KEY = ["/api/plots/7/sub-parcels"];

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  toast.mockClear();
  queryClient.clear();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});

describe("SubParcelGrid purchase", () => {
  it("re-reads the grid and says why when a purchase is refused", async () => {
    queryClient.setQueryData(KEY, { subParcels: [cell] });
    queryClient.setQueryData(["/api/sub-parcels/listings"], { listings: [] });
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? { ok: false, status: 400, statusText: "Bad Request", text: async () => '{"error":"Already owned"}' }
        : { ok: true, status: 200, json: async () => ({ subParcels: [{ ...cell, ownerId: "them" }] }) }));
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(createElement(QueryClientProvider, { client: queryClient },
        createElement(SubParcelGrid, { parcel, player })));
    });
    const buy = () => view.root.findAll((n) => n.type === "button" && n.children.join("") === "Buy 50F");
    await act(async () => { buy()[0].props.onClick(); });
    await settle();
    await settle();
    expect(buy()).toHaveLength(0);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Purchase Failed", variant: "destructive" }));
    expect(queryClient.getQueryState(["/api/sub-parcels/listings"])?.isInvalidated).toBe(true);
  });
});
