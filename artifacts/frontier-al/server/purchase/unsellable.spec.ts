/**
 * N5: the older land purchase route must refuse a plot that cannot be sold BEFORE it verifies any
 * ALGO payment or claims the transaction id.
 *
 * Today `POST /api/actions/purchase` turns a null price into an expected amount of 0
 * (`server/routes.ts`: `Math.round((selectedParcel.purchasePriceAlgo ?? 0) * 1_000_000)`), so ANY
 * confirmed payment from the buyer to the admin passes verification. Only afterwards does
 * `purchaseLand` throw "Territory is not for sale", the claim is released, and the buyer's ALGO
 * stays with the admin with no refund. The atomic route already refuses at the earliest point
 * (`server/purchase/service.ts`: "This plot is not for sale"); this pins the same rule for the older
 * route, which is live on TestNet (default) and MainNet.
 *
 * The route itself cannot be mounted in a test: `registerRoutes` starts chain initialisation. So the
 * rule is a middleware in `guard.ts` (tested on a bare express app, like `refuseWhenAtomic`), and a
 * wiring check reads the real route registration.
 */
import { describe, it, expect, vi } from "vitest";
import express from "express";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import * as guard from "./guard";

type ParcelLike = { ownerId?: string | null; purchasePriceAlgo?: number | null; activeBattleId?: string | null } | undefined;

/** Mounts the middleware, then a stand-in for the payment-verifying handler, and posts a body. */
async function post(
  parcel: ParcelLike | Error,
  body: unknown = { playerId: "p1", parcelId: "plot-220", algoPaymentTxId: "TX1" },
) {
  const getParcel = vi.fn(async (_id: string) => {
    if (parcel instanceof Error) throw parcel;
    return parcel;
  });
  const reachedPaymentVerification = vi.fn();
  const app = express();
  app.use(express.json());
  app.post(
    "/api/actions/purchase",
    (guard as any).refuseUnsellableParcel(getParcel),
    (_req, res) => {
      reachedPaymentVerification();
      res.json({ ok: true });
    },
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}/api/actions/purchase`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  server.close();
  return { status: response.status, json: await response.json().catch(() => null), reachedPaymentVerification, getParcel };
}

describe("the older land purchase route refuses a plot that cannot be sold, before any payment check", () => {
  it("a plot with no price (plot 220 on the local world) is refused with 409 and never reaches payment verification", async () => {
    const r = await post({ ownerId: null, purchasePriceAlgo: null });
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: expect.stringMatching(/not for sale/i) });
    expect(r.reachedPaymentVerification).not.toHaveBeenCalled();
    expect(r.getParcel).toHaveBeenCalledWith("plot-220");
  });

  it("a plot that is already owned is refused with 409 before any payment check", async () => {
    const r = await post({ ownerId: "someone", purchasePriceAlgo: 0.1 });
    expect(r.status).toBe(409);
    expect(r.reachedPaymentVerification).not.toHaveBeenCalled();
  });

  it("a plot under attack is refused with 409 before any payment check (purchaseLand refuses it later)", async () => {
    const r = await post({ ownerId: null, purchasePriceAlgo: 0.1, activeBattleId: "battle-1" });
    expect(r.status).toBe(409);
    expect(r.reachedPaymentVerification).not.toHaveBeenCalled();
  });

  it("a priced, unowned plot goes on to payment verification", async () => {
    const r = await post({ ownerId: null, purchasePriceAlgo: 0.1 });
    expect(r.status).toBe(200);
    expect(r.reachedPaymentVerification).toHaveBeenCalledTimes(1);
  });

  it("a price of 0 is a price: it is left to the route (only a missing price means not for sale)", async () => {
    const r = await post({ ownerId: null, purchasePriceAlgo: 0 });
    expect(r.status).toBe(200);
  });

  it("an unknown parcel and a malformed body are left to the route, which already answers 404 and 400", async () => {
    expect((await post(undefined)).status).toBe(200);
    expect((await post({ ownerId: null, purchasePriceAlgo: 0.1 }, { playerId: "p1" })).status).toBe(200);
  });

  it("fails closed when the parcel cannot be read: 503, payment verification not reached", async () => {
    const r = await post(new Error("db down"));
    expect(r.status).toBe(503);
    expect(r.reachedPaymentVerification).not.toHaveBeenCalled();
  });
});

describe("the real route registration uses it", () => {
  it("POST /api/actions/purchase mounts refuseUnsellableParcel after refuseWhenAtomic and before the handler", () => {
    const source = readFileSync(fileURLToPath(new URL("../routes.ts", import.meta.url)), "utf8");
    expect(source).toMatch(
      /app\.post\(\s*"\/api\/actions\/purchase"\s*,\s*refuseWhenAtomic\s*,\s*refuseUnsellableParcel\(/,
    );
  });
});

/**
 * Review finding F1 (independent review of 4a513d8): before N5, every paid attempt reached the handler and was written
 * to purchase_intents / chain_events with its txid. The 409 now returns first, so a buyer who paid in the read-to-sign
 * race would leave no server trace. A refused request that carries a payment txid is now recorded (full txid, reason)
 * and logged, and the txid is never claimed.
 */
describe("F1: a refused request that carries a payment leaves a durable record", () => {
  async function postRecorded(parcel: ParcelLike | Error, body: unknown, record = vi.fn()) {
    const getParcel = vi.fn(async () => { if (parcel instanceof Error) throw parcel; return parcel; });
    const app = express();
    app.use(express.json());
    app.post("/api/actions/purchase", (guard as any).refuseUnsellableParcel(getParcel, record), (_req, res) => void res.json({ ok: true }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/api/actions/purchase`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    server.close();
    return { status: response.status, record };
  }
  const TX = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRST"; // 52 chars, like an Algorand txid
  const paid = { playerId: "p1", parcelId: "plot-220", algoPaymentTxId: TX };

  it.each([
    [{ ownerId: null, purchasePriceAlgo: null }, "not-for-sale", 409],
    [{ ownerId: "someone", purchasePriceAlgo: 0.1 }, "owned", 409],
    [{ ownerId: null, purchasePriceAlgo: 0.1, activeBattleId: "b1" }, "under-attack", 409],
    [new Error("db down"), "parcel-unreadable", 503],
  ] as const)("refusal %#: records the full txid, player, parcel and reason (%s)", async (parcel, reason, status) => {
    const r = await postRecorded(parcel as ParcelLike | Error, paid);
    expect(r.status).toBe(status);
    expect(r.record).toHaveBeenCalledTimes(1);
    expect(r.record).toHaveBeenCalledWith({ txId: TX, playerId: "p1", parcelId: "plot-220", reason, status });
  });

  it("the buyer is told the full txid was not applied, and never that no payment was taken", async () => {
    for (const parcel of [{ ownerId: null, purchasePriceAlgo: null }, new Error("db down")] as const) {
      const getParcel = vi.fn(async () => { if (parcel instanceof Error) throw parcel; return parcel; });
      const app = express();
      app.use(express.json());
      app.post("/api/actions/purchase", (guard as any).refuseUnsellableParcel(getParcel, vi.fn()), (_req, res) => void res.json({ ok: true }));
      const server = app.listen(0, "127.0.0.1");
      await new Promise((resolve) => server.once("listening", resolve));
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/api/actions/purchase`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(paid) });
      const json = await res.json();
      server.close();
      expect(json.error).toContain(TX);
      expect(json.error).not.toMatch(/no payment was taken/i);
    }
  });

  it("no record when the request carries no payment txid (free purchases)", async () => {
    const r = await postRecorded({ ownerId: null, purchasePriceAlgo: null }, { playerId: "p1", parcelId: "plot-220" });
    expect(r.status).toBe(409);
    expect(r.record).not.toHaveBeenCalled();
  });

  it("no record when the purchase is allowed through (the handler records it as before)", async () => {
    const r = await postRecorded({ ownerId: null, purchasePriceAlgo: 0.1 }, paid);
    expect(r.status).toBe(200);
    expect(r.record).not.toHaveBeenCalled();
  });

  it("a recorder that throws never changes the refusal", async () => {
    const r = await postRecorded({ ownerId: null, purchasePriceAlgo: null }, paid, vi.fn(() => { throw new Error("audit down"); }));
    expect(r.status).toBe(409);
  });

  it("the default recorder writes a failed purchase transition with the full txid and logs it, and claims nothing", () => {
    const transition = vi.fn();
    const warn = vi.fn();
    (guard as any).recordRefusedPayment({ txId: TX, playerId: "p1", parcelId: "plot-220", reason: "not-for-sale", status: 409 }, { transition, warn, newId: () => "intent-1" });
    expect(transition).toHaveBeenCalledWith(expect.objectContaining({
      intentId: "intent-1", playerId: "p1", kind: "plot", refId: "plot-220", txId: TX, state: "failed",
      event: "purchase_refused_unsellable", lastError: expect.stringContaining("not-for-sale"),
    }));
    expect(warn.mock.calls[0][0]).toContain(TX);
    const source = readFileSync(fileURLToPath(new URL("./guard.ts", import.meta.url)), "utf8");
    expect(source).not.toMatch(/paymentReplayGuard|\.claim\(/);
  });
});
