import { beforeEach, describe, expect, it, vi } from "vitest";
import algosdk from "algosdk";

const account = algosdk.generateAccount();
const me = account.addr.toString();
const calls: { url: string; body?: any }[] = [];
let active = true;
let walletOwner = me;

vi.mock("@/lib/devSession", () => ({
  devSessionActive: () => active,
  devSessionAddress: () => me,
}));
vi.mock("@/lib/queryClient", () => ({
  apiRequest: async (_method: string, url: string, body?: any) => {
    calls.push({ url, body });
    const answer = url.endsWith("/state")
      ? { accounts: [{ key: "bravo", address: walletOwner }] }
      : { signed: body.txns.map(() => btoa("signed")) };
    return { json: async () => answer };
  },
}));

import { localTestSigner } from "./devSigner";

const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
  sender: account.addr,
  receiver: account.addr,
  amount: 0,
  suggestedParams: { fee: 1000, minFee: 1000, flatFee: true, firstValid: 1, lastValid: 2, genesisID: "x", genesisHash: new Uint8Array(32) },
});

beforeEach(() => {
  calls.length = 0;
  active = true;
  walletOwner = me;
});

describe("signing for a local test player", () => {
  it("has no signer outside a test session", () => {
    active = false;
    expect(localTestSigner()).toBeNull();
  });

  it("asks the local server to sign with this player's own account", async () => {
    const signed = await localTestSigner()!([txn]);
    expect(new TextDecoder().decode(signed[0])).toBe("signed");
    expect(calls[1].url).toBe("/api/dev/tools/sign");
    expect(calls[1].body.account).toBe("bravo");
  });

  it("says so plainly when the server has no wallet for this player", async () => {
    walletOwner = "ANOTHER";
    await expect(localTestSigner()!([txn])).rejects.toThrow(/no local wallet/i);
  });
});
