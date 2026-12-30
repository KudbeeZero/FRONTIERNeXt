import { describe, expect, it } from "vitest";
import { AtomicPurchaseError, describeAtomicFailure, describeSigningFailure } from "./paymentWords";

const NOTHING_CHARGED = /nothing was charged/i;

describe("a payment the wallet signs and the browser sends", () => {
  it("says nothing was charged only when nothing was handed to the network", () => {
    expect(describeSigningFailure(new Error("Transaction Request Rejected"), false)).toMatchObject({ kind: "cancelled", title: "Payment cancelled" });
    expect(describeSigningFailure(new Error("The User cancelled"), false).description).toMatch(NOTHING_CHARGED);
    expect(describeSigningFailure(new Error("Failed to fetch"), false)).toMatchObject({ kind: "not_sent", title: "Payment not sent" });
    expect(describeSigningFailure(new Error("Failed to fetch"), false).description).toMatch(NOTHING_CHARGED);
  });

  it("never reads a network error after sending as the player cancelling", () => {
    for (const text of ["Transaction Rejected: pool error", "request cancelled", "Failed to fetch", "Transaction not confirmed after 4 rounds"]) {
      const f = describeSigningFailure(new Error(text), true);
      expect(f.kind, text).toBe("unknown");
      expect(f.description, text).not.toMatch(NOTHING_CHARGED);
    }
  });
});

describe("an all-in-one land purchase", () => {
  const at = (stage: "prepare" | "sign" | "submit", message: string) => describeAtomicFailure(new AtomicPurchaseError(stage, new Error(message)));

  it("is certain before the signed purchase reaches the server", () => {
    expect(at("prepare", '409: {"error":"This plot is already owned"}')).toMatchObject({ kind: "not_sent", title: "Payment not sent" });
    expect(at("prepare", '409: {"error":"This plot is already owned"}').description).toBe("This plot is already owned. Nothing was charged.");
    expect(at("prepare", '402: {"error":"Not enough ALGO: this needs 1.2 spendable, you have 0.1"}').description).toMatch(NOTHING_CHARGED);
    expect(at("sign", "User rejected the request")).toMatchObject({ kind: "cancelled" });
  });

  it("is certain when the server refused before sending", () => {
    for (const status of [400, 401, 403, 404, 409, 429]) {
      expect(at("submit", `${status}: {"error":"This purchase expired; start it again"}`).description, String(status)).toMatch(NOTHING_CHARGED);
    }
  });

  it("knows the difference between offline and no answer", () => {
    const offline = "You are offline, so nothing was sent. Try again when you are back online.";
    const silent = "No reply arrived, so this may or may not have gone through. Check before trying again.";
    expect(at("submit", offline)).toMatchObject({ kind: "not_sent" });
    expect(at("submit", silent).kind).toBe("unknown");
    expect(at("prepare", silent).description).toBe("The game server did not answer. Nothing was charged.");
  });

  it("admits what it does not know once the purchase may have been sent", () => {
    for (const text of ['402: {"error":"The network rejected the purchase: timeout"}', '500: {"error":"Request failed"}', '502: Bad Gateway', "Failed to fetch"]) {
      const f = at("submit", text);
      expect(f.kind, text).toBe("unknown");
      expect(f.description, text).not.toMatch(NOTHING_CHARGED);
      expect(f.description, text).toMatch(/check/i);
    }
  });

  it("asks for recovery when the server says it was paid but not recorded", () => {
    const f = at("submit", '500: {"error":"Payment confirmed but the plot could not be recorded; it has been flagged for review"}');
    expect(f.kind).toBe("recovery");
    expect(f.description).toMatch(/do not pay again/i);
  });

  it("treats an error of unknown origin as unknown", () => {
    expect(describeAtomicFailure(new Error("boom")).kind).toBe("unknown");
  });
});
