import { describe, it, expect } from "vitest";
import algosdk from "algosdk";
import { PURCHASE_VALID_ROUNDS, buildPurchaseGroup, checkSignedByBuyer } from "./atomicGroup";

const admin = algosdk.generateAccount();
const buyer = algosdk.generateAccount();
const params = {
  flatFee: false, fee: BigInt(0), minFee: BigInt(1000), firstValid: BigInt(10), lastValid: BigInt(1010),
  genesisID: "test", genesisHash: new Uint8Array(32),
} as algosdk.SuggestedParams;

const group = () =>
  buildPurchaseGroup({ suggestedParams: params, admin, buyer: buyer.addr.toString(), assetId: 7, priceMicroAlgos: 100_000, plotId: 3 });

const unsigned = (b: string) => algosdk.decodeUnsignedTransaction(new Uint8Array(Buffer.from(b, "base64")));
const sign = (b: string, sk = buyer.sk) => Buffer.from(unsigned(b).signTxn(sk)).toString("base64");

describe("atomic land purchase group", () => {
  it("pays, opts in and delivers in one group", () => {
    const g = group();
    const [pay, optIn] = g.buyerTxns.map(unsigned);
    const transfer = algosdk.decodeSignedTransaction(new Uint8Array(Buffer.from(g.adminSigned, "base64"))).txn;
    expect(pay.payment?.amount).toBe(BigInt(100_000));
    expect(pay.payment?.receiver.toString()).toBe(admin.addr.toString());
    expect(optIn.assetTransfer?.amount).toBe(BigInt(0));
    expect(transfer.assetTransfer?.amount).toBe(BigInt(1));
    expect(transfer.assetTransfer?.receiver.toString()).toBe(buyer.addr.toString());
    for (const t of [pay, optIn, transfer]) expect(Buffer.from(t.group!).toString("base64")).toBe(g.groupId);
    expect(g.lastValid).toBe(10 + PURCHASE_VALID_ROUNDS);
  });

  it("accepts the buyer's signatures on exactly those transactions", () => {
    const g = group();
    expect(checkSignedByBuyer(g.buyerTxns.map((t) => sign(t)), g.buyerTxIds)).toHaveLength(2);
  });

  it("rejects a changed price, a swapped order and an unsigned transaction", () => {
    const g = group();
    const cheap = buildPurchaseGroup({
      suggestedParams: params, admin, buyer: buyer.addr.toString(), assetId: 7, priceMicroAlgos: 1, plotId: 3,
    });
    expect(() => checkSignedByBuyer(cheap.buyerTxns.map((t) => sign(t)), g.buyerTxIds)).toThrow(/does not match/);
    expect(() => checkSignedByBuyer([sign(g.buyerTxns[1]), sign(g.buyerTxns[0])], g.buyerTxIds)).toThrow(/does not match/);
    const bare = Buffer.from(algosdk.msgpackRawEncode({ txn: unsigned(g.buyerTxns[0]).toEncodingData() })).toString("base64");
    expect(() => checkSignedByBuyer([bare, sign(g.buyerTxns[1])], g.buyerTxIds)).toThrow();
  });
});
