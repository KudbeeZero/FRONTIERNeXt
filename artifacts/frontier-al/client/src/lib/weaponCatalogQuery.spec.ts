import { describe, it, expect, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { weaponCatalogQuery } from "./weaponCatalogQuery";

describe("weaponCatalogQuery", () => {
  it("asks the server again each time a weapon screen opens", async () => {
    // Same caching default as the app: data never goes stale on its own.
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    let requests = 0;
    const openScreen = async () => {
      const observer = new QueryObserver(client, {
        ...weaponCatalogQuery("player-1"),
        queryFn: async () => ++requests,
      });
      const close = observer.subscribe(() => {});
      await vi.waitFor(() => expect(observer.getCurrentResult().isFetching).toBe(false));
      close();
    };

    await openScreen();
    await openScreen();

    expect(requests).toBe(2);
  });
});
