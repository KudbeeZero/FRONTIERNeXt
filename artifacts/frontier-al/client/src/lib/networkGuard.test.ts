import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import algosdk from "algosdk";
import {
  buildAndSignGroupedWithFreshParams, buildAndSignWithFreshParams, optInToASA, registerWalletSigner,
  resetSignQueue, signGroupedTransactionsWithActiveWallet, signTransactionWithActiveWallet, algodClient,
} from "./algorand";

const LOCAL = new Uint8Array(32).fill(7);
const TESTNET = Uint8Array.from(atob("SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI="), (c) => c.charCodeAt(0));
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const me = algosdk.generateAccount().addr.toString();
const params = (genesisHash: Uint8Array, genesisID: string) => ({ fee: 1000, minFee: 1000, flatFee: true, firstValid: 1, lastValid: 100, genesisID, genesisHash }) as algosdk.SuggestedParams;
const pay = (p: algosdk.SuggestedParams) => algosdk.makePaymentTxnWithSuggestedParamsFromObject({ sender: me, receiver: me, amount: 0, suggestedParams: p });
const local = params(LOCAL, "dockernet-v1"), testnet = params(TESTNET, "testnet-v1.0");

const wallet = vi.fn(async (txns: algosdk.Transaction[]) => txns.map(() => new Uint8Array([1])));
let status: () => Promise<unknown>;

beforeEach(() => {
  resetSignQueue(); wallet.mockClear(); registerWalletSigner(wallet);
  status = async () => ({ network: "localnet", chain: { genesisId: "dockernet-v1", genesisHash: b64(LOCAL) } });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: () => status() })));
});
afterEach(() => { registerWalletSigner(null); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("a wallet only ever signs for the game server's own chain", () => {
  it("signs when the page and the server are on the same chain", async () => {
    await signTransactionWithActiveWallet(pay(local), me);
    expect(wallet).toHaveBeenCalledTimes(1);
  });

  it("the reported case: a LocalNet game in a page that talks to TestNet never signs or sends an opt-in", async () => {
    vi.spyOn(algodClient, "getTransactionParams").mockReturnValue({ do: async () => testnet } as never);
    const send = vi.spyOn(algodClient, "sendRawTransaction");
    await expect(optInToASA(me, 1005)).rejects.toThrow(/different network/i);
    expect(wallet).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses in every signing function, before the wallet sees anything", async () => {
    vi.spyOn(algodClient, "getTransactionParams").mockReturnValue({ do: async () => testnet } as never);
    await expect(signTransactionWithActiveWallet(pay(testnet), me)).rejects.toThrow(/different network/i);
    await expect(signGroupedTransactionsWithActiveWallet([pay(local), pay(testnet)], me)).rejects.toThrow(/different network/i);
    await expect(buildAndSignWithFreshParams(pay, me)).rejects.toThrow(/different network/i);
    await expect(buildAndSignGroupedWithFreshParams((p) => [pay(p), pay(p)], me)).rejects.toThrow(/different network/i);
    expect(wallet).not.toHaveBeenCalled();
  });

  it("goes by the chain's hash, not by its name", async () => {
    await expect(signTransactionWithActiveWallet(pay(params(TESTNET, "dockernet-v1")), me)).rejects.toThrow(/different network/i);
  });

  it.each([
    ["the server does not answer", async () => { throw new Error("offline"); }],
    ["the server cannot say", async () => ({ network: "localnet", chain: null })],
    ["an older server says nothing", async () => ({ network: "testnet" })],
  ])("refuses when %s", async (_name, answer) => {
    status = answer as () => Promise<unknown>;
    await expect(signTransactionWithActiveWallet(pay(local), me)).rejects.toThrow(/could not confirm/i);
    expect(wallet).not.toHaveBeenCalled();
  });

  it("a refusal does not block the next signature, and the server is asked each time", async () => {
    await expect(signTransactionWithActiveWallet(pay(testnet), me)).rejects.toThrow();
    await signTransactionWithActiveWallet(pay(local), me);
    expect(wallet).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
