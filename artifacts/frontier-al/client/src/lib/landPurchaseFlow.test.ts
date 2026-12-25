/**
 * N5 integration regression: the land purchase sequence that `GameLayout.handlePurchase` runs after
 * the wallet is connected and the session is authenticated.
 *
 * EXECUTED here: `runLandPurchase` (the whole decision sequence of the handler) with the real
 * `apiRequest` from `queryClient.ts` against a stubbed `fetch` standing in for the server, and a
 * recording mock wallet in place of `signPurchaseAction`. Nothing is signed and nothing reaches a
 * chain: the wallet is a recorder.
 *
 * STATIC (source read, not executed): that `GameLayout.handlePurchase` delegates to
 * `runLandPurchase` and wires the real wallet, the real reader and the real purchase mutation into
 * it. Rendering GameLayout in the node test environment is not practical (three.js, sockets, the
 * whole game state), so the wiring is pinned by reading the source.
 *
 * Limitation, stated in the PR: this narrows the window between the price read and the signature;
 * it cannot close it. A plot can still be bought, or repriced, while the wallet dialog is open. Only
 * the atomic purchase path, where the server prepares one group for payment and delivery, removes
 * that race.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runLandPurchase, serverParcelReader, type LandPurchaseDeps } from "./landPurchaseFlow";

type ServerParcel = { id: string; plotId: number; ownerId: string | null; purchasePriceAlgo: number | null; activeBattleId?: string | null };

/** A stand-in for the server: answers GET /api/game/parcel/:id and records every request. */
function mockApi(answer: (id: string) => { status: number; body?: unknown } | Error) {
  const requests: string[] = [];
  const fetchStub = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    requests.push(`${init?.method ?? "GET"} ${u}`);
    const m = u.match(/\/api\/game\/parcel\/([^/?]+)$/);
    if (!m) return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    const a = answer(decodeURIComponent(m[1]));
    if (a instanceof Error) throw a;
    return new Response(a.body === undefined ? "" : JSON.stringify(a.body), { status: a.status });
  });
  return { fetchStub, requests };
}

/** Records every signing request; returns what the test says the wallet does. */
function mockWallet(result: string | null | "cancelled" = "TXID-OK") {
  const signed: Array<{ plotId: number; priceAlgo: number }> = [];
  const signPayment = vi.fn(async (plotId: number, priceAlgo: number) => {
    signed.push({ plotId, priceAlgo });
    return result;
  });
  return { signPayment, signed };
}

const SHOWN: ServerParcel = { id: "parcel-220", plotId: 220, ownerId: null, purchasePriceAlgo: 0.1 };

function harness(opts: {
  cached?: Partial<ServerParcel>;
  server: (id: string) => { status: number; body?: unknown } | Error;
  wallet?: string | null | "cancelled";
  atomic?: boolean;
  freePurchases?: boolean;
}) {
  const api = mockApi(opts.server);
  vi.stubGlobal("fetch", api.fetchStub);
  const wallet = mockWallet(opts.wallet === undefined ? "TXID-OK" : opts.wallet);
  const submitted: Array<string | undefined> = [];
  const stops: Array<{ title: string; description: string }> = [];
  const order: string[] = [];
  const parcel = { ...SHOWN, ...opts.cached };
  const deps: LandPurchaseDeps = {
    readServerParcel: async () => {
      order.push("read");
      return serverParcelReader(parcel.id)();
    },
    signPayment: async (plotId, priceAlgo) => {
      order.push("sign");
      return wallet.signPayment(plotId, priceAlgo);
    },
    submitPurchase: (txId) => {
      order.push("submit");
      submitted.push(txId);
    },
    buyAtomically: vi.fn(async () => {
      order.push("atomic");
    }),
    stop: (title, description) => stops.push({ title, description }),
    refreshTerritory: vi.fn(),
  };
  const run = () => runLandPurchase({ parcel, atomic: !!opts.atomic, freePurchases: !!opts.freePurchases }, deps);
  return { run, api, wallet, submitted, stops, order, deps };
}

const ok = (body: Partial<ServerParcel>) => () => ({ status: 200, body: { ...SHOWN, ...body } });

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe("handlePurchase sequence: zero signing and zero submission when the plot cannot be sold", () => {
  it("cached null price (plot 220): blocked before any read, signature or submission", async () => {
    const h = harness({ cached: { purchasePriceAlgo: null }, server: ok({ purchasePriceAlgo: null }) });
    const out = await h.run();
    expect(out.kind).toBe("blocked");
    expect(h.api.requests).toEqual([]);
    expect(h.wallet.signed).toEqual([]);
    expect(h.submitted).toEqual([]);
    expect(h.stops[0].title).toMatch(/not for sale/i);
  });

  it("server now has a null price (cache was stale): stopped, nothing signed or submitted", async () => {
    const h = harness({ server: ok({ purchasePriceAlgo: null }) });
    const out = await h.run();
    expect(out.kind).toBe("stopped");
    expect(h.api.requests).toEqual(["GET /api/game/parcel/parcel-220"]);
    expect(h.wallet.signed).toEqual([]);
    expect(h.submitted).toEqual([]);
    expect(h.deps.refreshTerritory).toHaveBeenCalled();
  });

  it("server price changed (0.1 shown, 0.2 now): stopped, nothing signed", async () => {
    const h = harness({ server: ok({ purchasePriceAlgo: 0.2 }) });
    expect((await h.run()).kind).toBe("stopped");
    expect(h.wallet.signed).toEqual([]);
    expect(h.submitted).toEqual([]);
    expect(h.stops[0].description).toMatch(/price changed/i);
  });

  it("a lower server price also stops: the buyer reviews any change before paying", async () => {
    const h = harness({ server: ok({ purchasePriceAlgo: 0.05 }) });
    expect((await h.run()).kind).toBe("stopped");
    expect(h.wallet.signed).toEqual([]);
  });

  it("stale cache, plot already bought: stopped, nothing signed", async () => {
    const h = harness({ server: ok({ ownerId: "someone-else" }) });
    expect((await h.run()).kind).toBe("stopped");
    expect(h.wallet.signed).toEqual([]);
    expect(h.submitted).toEqual([]);
  });

  it("unavailable, plot under attack now: stopped, nothing signed", async () => {
    const h = harness({ server: ok({ activeBattleId: "battle-1" }) });
    expect((await h.run()).kind).toBe("stopped");
    expect(h.wallet.signed).toEqual([]);
  });

  it.each([
    ["404 parcel not found", () => ({ status: 404, body: { error: "Parcel not found" } })],
    ["429 rate limited", () => ({ status: 429, body: { error: "Too many requests" } })],
    ["500 server error", () => ({ status: 500, body: { error: "Failed to fetch parcel" } })],
    ["network failure", () => new Error("fetch failed")],
    ["200 with a body that is not JSON", () => ({ status: 200 })],
  ] as const)("failed price read (%s): stopped, nothing signed or submitted", async (_label, server) => {
    const h = harness({ server });
    expect((await h.run()).kind).toBe("stopped");
    expect(h.wallet.signed).toEqual([]);
    expect(h.submitted).toEqual([]);
  });

  it("cached owned or under-attack plot: blocked before any read", async () => {
    for (const cached of [{ ownerId: "p" }, { activeBattleId: "b" }]) {
      const h = harness({ cached, server: ok({}) });
      expect((await h.run()).kind).toBe("blocked");
      expect(h.api.requests).toEqual([]);
      expect(h.wallet.signed).toEqual([]);
    }
  });
});

describe("handlePurchase sequence: a valid purchase reaches the wallet with the server's price", () => {
  it("reads the server, then signs plot 220 at the server price, then submits that transaction id", async () => {
    const h = harness({ server: ok({ purchasePriceAlgo: 0.1 }) });
    const out = await h.run();
    expect(out).toEqual({ kind: "submitted", algoPaymentTxId: "TXID-OK", priceAlgo: 0.1 });
    expect(h.order).toEqual(["read", "sign", "submit"]);
    expect(h.wallet.signed).toEqual([{ plotId: 220, priceAlgo: 0.1 }]);
    expect(h.submitted).toEqual(["TXID-OK"]);
  });

  it("a price of 0 is a price: signed at 0 and submitted", async () => {
    const h = harness({ cached: { purchasePriceAlgo: 0 }, server: ok({ purchasePriceAlgo: 0 }) });
    expect((await h.run()).kind).toBe("submitted");
    expect(h.wallet.signed).toEqual([{ plotId: 220, priceAlgo: 0 }]);
  });

  it("wallet cancelled: nothing submitted", async () => {
    const h = harness({ server: ok({}), wallet: "cancelled" });
    expect((await h.run()).kind).toBe("cancelled");
    expect(h.submitted).toEqual([]);
  });

  it("wallet returned no transaction id: nothing submitted, the buyer is told payment is required", async () => {
    const h = harness({ server: ok({}), wallet: null });
    expect((await h.run()).kind).toBe("unpaid");
    expect(h.submitted).toEqual([]);
    expect(h.stops[0].title).toMatch(/payment required/i);
  });

  it("free test purchases: no read, no signature, submitted without a transaction id", async () => {
    const h = harness({ server: ok({}), freePurchases: true });
    expect((await h.run()).kind).toBe("submitted");
    expect(h.api.requests).toEqual([]);
    expect(h.wallet.signed).toEqual([]);
    expect(h.submitted).toEqual([undefined]);
  });

  it("atomic purchase: the server-prepared path runs and the older pay-first path does not", async () => {
    const h = harness({ server: ok({}), atomic: true });
    expect((await h.run()).kind).toBe("atomic");
    expect(h.order).toEqual(["atomic"]);
    expect(h.wallet.signed).toEqual([]);
    expect(h.submitted).toEqual([]);
  });

  it("atomic purchase still refuses a cached unsellable plot first", async () => {
    const h = harness({ cached: { purchasePriceAlgo: null }, server: ok({}), atomic: true });
    expect((await h.run()).kind).toBe("blocked");
    expect(h.deps.buyAtomically).not.toHaveBeenCalled();
  });
});

describe("static wiring: GameLayout.handlePurchase delegates to runLandPurchase (source read, not executed)", () => {
  const src = readFileSync(fileURLToPath(new URL("../components/game/GameLayout.tsx", import.meta.url)), "utf8");
  const body = src.slice(src.indexOf("const handlePurchase = async"), src.indexOf("const handleCollectAll"));

  it("calls runLandPurchase with the real wallet signer, server reader and purchase mutation", () => {
    expect(body).toMatch(/await runLandPurchase\(/);
    expect(body).toMatch(/readServerParcel:\s*serverParcelReader\(selectedParcelId\)/);
    expect(body).toMatch(/signPayment:\s*signPurchaseAction/);
    expect(body).toMatch(/submitPurchase:\s*submitPurchase/);
  });

  it("keeps no second path to the wallet or the purchase mutation outside the flow", () => {
    expect(body.match(/signPurchaseAction\(/g) ?? []).toHaveLength(0);
    // The only direct mutate calls are inside submitPurchase and its single 401 retry.
    expect(body.match(/purchaseMutation\.mutate\(/g) ?? []).toHaveLength(2);
    expect(body.indexOf("const submitPurchase")).toBeGreaterThan(-1);
    expect(body.indexOf("purchaseMutation.mutate(")).toBeGreaterThan(body.indexOf("const submitPurchase"));
  });
});
