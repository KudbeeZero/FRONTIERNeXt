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
