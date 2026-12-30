import { describe, it, expect, afterEach, vi } from "vitest";
import algosdk from "algosdk";
import { algodClient, createCommanderMintTransaction, registerWalletSigner } from "./algorand";

afterEach(() => {
  registerWalletSigner(null);
  vi.restoreAllMocks();
});

describe("officer mint payment", () => {
  it("pays the tier's price to the server's address and gives its id before sending", async () => {
    const [player, treasury] = [algosdk.generateAccount(), algosdk.generateAccount()];
    registerWalletSigner(async (txns) => txns.map((t) => t.signTxn(player.sk)));
    vi.spyOn(algodClient, "getTransactionParams").mockReturnValue({
      do: async () => ({ fee: 0n, minFee: 1000n, firstValid: 1n, lastValid: 1000n, genesisID: "t", genesisHash: new Uint8Array(32).fill(1), flatFee: false }),
    } as any);
    let sent: Uint8Array | undefined;
    const told: string[] = [];
    vi.spyOn(algodClient, "sendRawTransaction").mockImplementation((blob: any) => ({
      do: async () => { sent = Array.isArray(blob) ? blob[0] : blob; expect(told).toHaveLength(1); throw new Error("connection dropped"); },
    }) as any);

    await expect(createCommanderMintTransaction(player.addr.toString(), treasury.addr.toString(), "reaper", 10, 5, (id) => told.push(id)))
      .rejects.toThrow("connection dropped");

    const { txn } = algosdk.decodeSignedTransaction(sent!);
    expect([Number(txn.payment!.amount), txn.payment!.receiver.toString(), told[0]]).toEqual([5_000_000, treasury.addr.toString(), txn.txID()]);
    expect(JSON.parse(new TextDecoder().decode(txn.note).replace("ASCEND:", ""))).toMatchObject({ action: "mint_commander", tier: "reaper" });
  });
});
