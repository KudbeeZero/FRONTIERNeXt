import { describe, expect, it, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useBattleBriefing } from "./useBriefing";

const signedInAs = (token: string) => vi.stubGlobal("localStorage", { getItem: () => token, setItem: () => {}, removeItem: () => {} });
afterEach(() => vi.unstubAllGlobals());

describe("a briefing after the account changes", () => {
  it("is not shown to the next player, not even on the first render before any cache is cleared", () => {
    const qc = new QueryClient();
    const Orders = () => <p>{(useBattleBriefing("b1", true).data as { orders?: string } | null)?.orders ?? "nothing"}</p>;
    const show = () => renderToStaticMarkup(<QueryClientProvider client={qc}><Orders /></QueryClientProvider>);
    signedInAs("alice-session");
    show();
    qc.setQueryData(qc.getQueryCache().getAll()[0].queryKey, { orders: "alice's orders" });
    expect(show()).toContain("alice");
    signedInAs("bravo-session");
    expect(show()).toBe("<p>nothing</p>");
  });
});
