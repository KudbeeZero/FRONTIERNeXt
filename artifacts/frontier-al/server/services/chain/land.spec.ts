/**
 * server/services/chain/land.spec.ts
 *
 * Tripwire tests for the Plot NFT mint/transfer service.
 *
 * These encode the blast radius of any change near the NFT delivery path:
 *  - the asset-transfer transaction constructed for identical inputs must not
 *    change (sender, receiver, amount, assetIndex, fee, note),
 *  - the asset-create (mint) transaction for identical inputs must not change,
 *  - attemptDelivery() keeps its not_opted_in / transfer_failed / delivered
 *    semantics and never submits a transfer for a non-opted-in receiver.
 *
 * All chain interaction is mocked — no algod, no network, no real keys.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { vi } from "vitest";
import algosdk from "algosdk";

vi.mock("./client", async () => {
  const { default: sdk } = await import("algosdk");
  const account = sdk.generateAccount(); // throwaway in-memory test key
  const state = {
    sent: [] as Uint8Array[],
    failNextSend: false,
    // Test hook: runs when a create is submitted, so the indexer can "see" it.
    onSend: null as null | (() => void),
    // Test hooks: calls that never return.
    indexerHang: false,
    confirmHang: false,
    // Who holds the asset: the admin (custody), or nobody the admin can see.
    adminHolds: true,
    pendingConfirmed: true,
    balances: [] as { address: string; amount: number }[],
    // Indexer view of the admin's created assets (duplicate-ASA guard).
    indexerAssets: [] as any[],
    indexerFail: false,
    // algod view of the admin's created assets (LocalNet path only) and how often it was read.
    algodCreatedAssets: [] as any[],
    algodAccountFail: false,
    algodAccountCalls: 0,
    // algod's last round, and the round the indexer reports (queue first, then the fixed value).
    algodRound: 1n as bigint,
    indexerRound: 1n as bigint | undefined,
    indexerRounds: [] as (bigint | undefined)[],
  };
  const indexerQuery: any = {
    creator() { return this; },
    unit() { return this; },
    name() { return this; },
    limit() { return this; },
    nextToken() { return this; },
    do: async () => {
      if (state.indexerHang) return new Promise(() => {});
      if (state.indexerFail) throw new Error("mock: indexer unreachable");
      const currentRound = state.indexerRounds.length ? state.indexerRounds.shift() : state.indexerRound;
      return { assets: state.indexerAssets, currentRound };
    },
  };
  const fixedParams = {
    flatFee: false,
    fee: 0n,
    minFee: 1000n,
    firstValid: 1000n,
    lastValid: 2000n,
    genesisID: "testnet-v1.0",
    genesisHash: new Uint8Array(32),
  };
  const algod = {
    getTransactionParams: () => ({ do: async () => ({ ...fixedParams }) }),
    sendRawTransaction: (bytes: Uint8Array) => ({
      do: async () => {
        if (state.failNextSend) {
          state.failNextSend = false;
          throw new Error("mock: send rejected");
        }
        state.sent.push(bytes);
        state.onSend?.();
        return { txid: "MOCKTXID" };
      },
    }),
    status: () => ({ do: async () => ({ lastRound: state.algodRound }) }),
    statusAfterBlock: (_round: bigint) => ({ do: async () => ({ lastRound: 2n }) }),
    accountInformation: (_addr: string) => ({
      do: async () => {
        state.algodAccountCalls++;
        if (state.algodAccountFail) throw new Error("mock: algod account lookup failed");
        return { createdAssets: state.algodCreatedAssets };
      },
    }),
    accountAssetInformation: (_addr: string, _id: number) => ({
      do: async () => ({ assetHolding: { amount: state.adminHolds ? 1n : 0n } }),
    }),
    pendingTransactionInformation: (_txid: string) => ({
      do: async () => (state.confirmHang ? new Promise(() => {}) : ({ confirmedRound: state.pendingConfirmed ? 5n : 0n, poolError: "", assetIndex: 777n })),
    }),
  };
  return {
    getAlgodClient: () => algod,
    getIndexerClient: () => ({
      searchForAssets: () => indexerQuery,
      lookupAssetBalances: () => ({
        currencyGreaterThan() { return this; },
        limit() { return this; },
        do: async () => ({ balances: state.balances }),
      }),
    }),
    getAdminAccount: () => account,
    getAdminAddress: () => account.addr.toString(),
    getNetwork: () => "testnet",
    __testState: state,
  };
});

vi.mock("./asa", () => {
  const state = { optedIn: true };
  return {
    isAddressOptedIn: async (_addr: string, _assetId?: number) => state.optedIn,
    __optInState: state,
  };
});

import { transferLandNft, mintLandNft, attemptDelivery, setMintOperationStore, reconcilePlotAsset, setIndexerFreshness } from "./land";
import { createMemoryMintOperationStore, type MintOperationStore } from "./plotMintOperations";
import { ChainUnverifiedError } from "./chainErrors";
import * as clientMock from "./client";
import * as asaMock from "./asa";

const chainState = (clientMock as any).__testState as {
  sent: Uint8Array[];
  failNextSend: boolean;
  indexerAssets: any[];
  indexerFail: boolean;
  algodCreatedAssets: any[];
  algodAccountFail: boolean;
  algodAccountCalls: number;
  algodRound: bigint;
  indexerRound: bigint | undefined;
  indexerRounds: (bigint | undefined)[];
  onSend: null | (() => void);
  indexerHang: boolean;
  confirmHang: boolean;
  adminHolds: boolean;
  pendingConfirmed: boolean;
  balances: { address: string; amount: number }[];
};
const optInState = (asaMock as any).__optInState as { optedIn: boolean };
const adminAddr = (clientMock as any).getAdminAddress() as string;

const RECEIVER = algosdk.generateAccount().addr.toString();

beforeEach(() => {
  setMintOperationStore(createMemoryMintOperationStore());
  chainState.sent.length = 0;
  chainState.failNextSend = false;
  chainState.indexerAssets = [];
  chainState.indexerFail = false;
  chainState.algodCreatedAssets = [];
  chainState.algodAccountFail = false;
  chainState.algodAccountCalls = 0;
  chainState.algodRound = 1n;
  chainState.indexerRound = 1n;
  chainState.indexerRounds = [];
  setIndexerFreshness({ attempts: 3, delayMs: 0 });
  chainState.onSend = null;
  chainState.indexerHang = false;
  chainState.confirmHang = false;
  chainState.adminHolds = true;
  chainState.pendingConfirmed = true;
  chainState.balances = [];
  optInState.optedIn = true;
});

describe("transferLandNft — transaction construction snapshot", () => {
  it("builds the exact asset-transfer txn for fixed inputs", async () => {
    const { txId } = await transferLandNft({ assetId: 4242, toAddress: RECEIVER });

    expect(txId).toBe("MOCKTXID");
    expect(chainState.sent).toHaveLength(1);

    const decoded = algosdk.decodeSignedTransaction(chainState.sent[0]);
    const txn = decoded.txn;

    expect(txn.type).toBe("axfer");
    expect(txn.sender.toString()).toBe(adminAddr);
    expect(txn.assetTransfer).toBeDefined();
    expect(txn.assetTransfer!.receiver.toString()).toBe(RECEIVER);
    expect(txn.assetTransfer!.amount).toBe(1n);
    expect(txn.assetTransfer!.assetIndex).toBe(4242n);
    // flatFee=false, fee=0 ⇒ per-byte fee floored at minFee
    expect(txn.fee).toBe(1000n);
    expect(txn.firstValid).toBe(1000n);
    expect(txn.lastValid).toBe(2000n);
    expect(new TextDecoder().decode(txn.note)).toBe(
      `FRONTIER Land NFT transfer to ${RECEIVER}`
    );
  });

  it("uses the caller-supplied note verbatim when provided", async () => {
    await transferLandNft({ assetId: 7, toAddress: RECEIVER, note: "FRONTIER Plot #7 delivery" });
    const txn = algosdk.decodeSignedTransaction(chainState.sent[0]).txn;
    expect(new TextDecoder().decode(txn.note)).toBe("FRONTIER Plot #7 delivery");
  });
});

describe("mintLandNft — duplicate-ASA guard", () => {
  it("does not create a second ASA when the chain already holds this plot's ASA", async () => {
    chainState.indexerAssets = [
      {
        index: 555,
        params: { name: "Frontier Plot #123", unitName: "PLOT", url: "https://game.example.com/nft/metadata/123#arc3" },
      },
    ];

    const result = await mintLandNft({
      plotId: 123,
      receiverAddress: RECEIVER,
      metadataBaseUrl: "https://game.example.com",
    });

    expect(chainState.sent).toHaveLength(0);
    expect(result.assetId).toBe(555);
    expect(result.createTxId).toBe("");
    expect(result.custodyHeld).toBe(true);
  });

  it("refuses to mint when the chain cannot be checked (fails closed)", async () => {
    chainState.indexerFail = true;

    await expect(
      mintLandNft({ plotId: 123, receiverAddress: RECEIVER, metadataBaseUrl: "https://game.example.com" })
    ).rejects.toThrow(/chain_unverified/);
    expect(chainState.sent).toHaveLength(0);
  });
});

describe("mintLandNft — asset-create construction snapshot", () => {
  it("creates a 1-of-1 PLOT ASA held in admin custody", async () => {
    const result = await mintLandNft({
      plotId: 123,
      receiverAddress: RECEIVER,
      metadataBaseUrl: "https://game.example.com/",
    });

    expect(result.assetId).toBe(777);
    expect(result.custodyHeld).toBe(true);
    expect(result.mintedToAddress).toBe(adminAddr);
    expect(result.transferTxId).toBeUndefined();

    expect(chainState.sent).toHaveLength(1);
    const txn = algosdk.decodeSignedTransaction(chainState.sent[0]).txn;

    expect(txn.type).toBe("acfg");
    expect(txn.sender.toString()).toBe(adminAddr);
    expect(txn.assetConfig).toBeDefined();
    expect(txn.assetConfig!.total).toBe(1n);
    expect(txn.assetConfig!.decimals).toBe(0);
    expect(txn.assetConfig!.defaultFrozen).toBe(false);
    expect(txn.assetConfig!.unitName).toBe("PLOT");
    expect(txn.assetConfig!.assetName).toBe("Frontier Plot #123");
    // trailing slash stripped — no double slash in the metadata URL
    expect(txn.assetConfig!.assetURL).toBe("https://game.example.com/nft/metadata/123#arc3");
    expect(txn.assetConfig!.manager?.toString()).toBe(adminAddr);
    expect(txn.assetConfig!.reserve?.toString()).toBe(adminAddr);
    // testnet: freeze + clawback kept for recovery
    expect(txn.assetConfig!.freeze?.toString()).toBe(adminAddr);
    expect(txn.assetConfig!.clawback?.toString()).toBe(adminAddr);
  });
});

describe("attemptDelivery — semantics", () => {
  it("does NOT submit a transfer when the receiver is not opted in", async () => {
    optInState.optedIn = false;
    const result = await attemptDelivery(4242, RECEIVER, 99);
    expect(result).toEqual({ delivered: false, reason: "not_opted_in" });
    expect(chainState.sent).toHaveLength(0);
  });

  it("delivers when the receiver is opted in", async () => {
    const result = await attemptDelivery(4242, RECEIVER, 99);
    expect(result).toEqual({ delivered: true });
    expect(chainState.sent).toHaveLength(1);
  });

  it("reports transfer_failed (without throwing) when the chain rejects", async () => {
    chainState.failNextSend = true;
    const result = await attemptDelivery(4242, RECEIVER, 99);
    expect(result).toEqual({ delivered: false, reason: "transfer_failed" });
  });
});

// Regression, independent review finding 3: two callers (the purchase route and
// the retry worker) both check then create. Without a per-plot lock, both can see
// "no ASA" before either creates one, and two ASAs are created for one plot.
describe("mintLandNft — concurrent mints for one plot", () => {
  it("two concurrent mints for one plot create one ASA", async () => {
    chainState.onSend = () =>
      chainState.indexerAssets.push({
        index: 777,
        params: { name: "Frontier Plot #123", unitName: "PLOT", url: "https://game.example.com/nft/metadata/123#arc3" },
      });
    const args = { plotId: 123, receiverAddress: RECEIVER, metadataBaseUrl: "https://game.example.com" };

    const [a, b] = await Promise.all([mintLandNft(args), mintLandNft(args)]);

    expect(chainState.sent).toHaveLength(1);
    expect(a.assetId).toBe(777);
    expect(b.assetId).toBe(777);
  });
});

// Second review: a submission that the node rejects has an unknown outcome, so it is not a clean failure.
describe("mintLandNft — unknown outcome", () => {
  it("a rejected submission is reported as an unverified outcome, not a plain failure", async () => {
    chainState.failNextSend = true;
    await expect(
      mintLandNft({ plotId: 124, receiverAddress: RECEIVER, metadataBaseUrl: "https://game.example.com" }),
    ).rejects.toBeInstanceOf(ChainUnverifiedError);
  });
});

// Bounded chain requests: a hung call is an unknown outcome, never a wedge.
describe("mintLandNft — hung chain calls", () => {
  afterEach(() => vi.useRealTimers());

  it("a hung indexer lookup times out as an unverified outcome and creates nothing", async () => {
    vi.useFakeTimers();
    chainState.indexerHang = true;
    const minted = mintLandNft({ plotId: 125, receiverAddress: RECEIVER, metadataBaseUrl: "https://game.example.com" });
    const assertion = expect(minted).rejects.toBeInstanceOf(ChainUnverifiedError);
    await vi.advanceTimersByTimeAsync(31_000);
    await assertion;
    expect(chainState.sent).toHaveLength(0);
  });

  it("a hung confirmation times out as an unknown outcome, and releases the plot lock", async () => {
    vi.useFakeTimers();
    chainState.confirmHang = true;
    const first = mintLandNft({ plotId: 126, receiverAddress: RECEIVER, metadataBaseUrl: "https://game.example.com" });
    const assertion = expect(first).rejects.toBeInstanceOf(ChainUnverifiedError);
    await vi.advanceTimersByTimeAsync(95_000);
    await assertion;
    expect(chainState.sent).toHaveLength(1);

    // The lock is free again: a later mint for the same plot is not wedged behind the hung one.
    chainState.confirmHang = false;
    chainState.sent.length = 0;
    const second = mintLandNft({ plotId: 126, receiverAddress: RECEIVER, metadataBaseUrl: "https://game.example.com" });
    await vi.advanceTimersByTimeAsync(1000);
    await expect(second).resolves.toMatchObject({ assetId: 777 });
  });
});

// ── Durable mint operations: identity recorded before sending; unknown outcomes settled by txid.
describe("mintLandNft — durable operation", () => {
  const args = { plotId: 130, receiverAddress: RECEIVER, metadataBaseUrl: "https://game.example.com" };

  it("records the transaction identity before the transaction is sent", async () => {
    const base = createMemoryMintOperationStore();
    const order: string[] = [];
    const store: MintOperationStore = {
      ...base,
      recordSubmitted: async (...a) => { order.push("recordSubmitted"); return base.recordSubmitted(...a); },
    };
    setMintOperationStore(store);
    chainState.onSend = () => order.push("send");

    await mintLandNft(args);

    expect(order).toEqual(["recordSubmitted", "send"]);
  });

  it("a confirmed operation survives indexer lag: the second mint reuses the ASA and sends nothing", async () => {
    await mintLandNft(args);
    expect(chainState.sent).toHaveLength(1);
    chainState.indexerAssets = []; // the indexer has not caught up

    const again = await mintLandNft(args);

    expect(chainState.sent).toHaveLength(1);
    expect(again.assetId).toBe(777);
  });

  it("settles a transaction left submitted by a crash from the chain by txid, with an empty indexer", async () => {
    const store = createMemoryMintOperationStore();
    setMintOperationStore(store);
    const begun = await store.begin(130, Date.now());
    if (begun.kind !== "started") throw new Error("setup");
    await store.recordSubmitted(begun.op.id, { txId: "CRASHEDTX", firstValid: 1000, lastValid: 2000 }, Date.now());

    const result = await mintLandNft(args);

    expect(chainState.sent).toHaveLength(0);
    expect(result.assetId).toBe(777);
  });

  it("refuses to mint while another live operation holds the plot, and sends nothing", async () => {
    const store = createMemoryMintOperationStore();
    setMintOperationStore(store);
    await store.begin(130, Date.now()); // a fresh reservation, e.g. from another process

    await expect(mintLandNft(args)).rejects.toBeInstanceOf(ChainUnverifiedError);
    expect(chainState.sent).toHaveLength(0);
  });

  it("leaves a submitted operation behind when the outcome is unknown, so it can be settled later", async () => {
    const store = createMemoryMintOperationStore();
    setMintOperationStore(store);
    chainState.failNextSend = true;

    await expect(mintLandNft(args)).rejects.toBeInstanceOf(ChainUnverifiedError);

    const live = await store.findLive(130);
    expect(live?.phase).toBe("submitted");
    expect(live?.createTxId).toBeTruthy();
  });

  it("abandons the reservation when nothing was submitted, freeing the plot", async () => {
    const store = createMemoryMintOperationStore();
    setMintOperationStore(store);
    chainState.indexerFail = true; // the pre-create lookup fails: nothing is reserved or sent

    await expect(mintLandNft(args)).rejects.toBeInstanceOf(ChainUnverifiedError);

    expect(await store.findLive(130)).toBeNull();
  });
});

// ── The recovered ASA's holder is read from the chain, never assumed to be the admin.
describe("recovered ASA holder is verified on chain", () => {
  const listed = {
    index: 555,
    params: { name: "Frontier Plot #140", unitName: "PLOT", url: "https://game.example.com/nft/metadata/140#arc3" },
  };

  it("reports the admin as holder when the admin account still holds the asset", async () => {
    chainState.indexerAssets = [listed];
    chainState.adminHolds = true;
    await expect(reconcilePlotAsset(140)).resolves.toMatchObject({ kind: "exists", assetId: 555, holder: adminAddr });
  });

  it("reports the real holder when the asset has left the admin account", async () => {
    chainState.indexerAssets = [listed];
    chainState.adminHolds = false;
    chainState.balances = [{ address: "BUYERADDR", amount: 1 }];
    await expect(reconcilePlotAsset(140)).resolves.toMatchObject({ kind: "exists", holder: "BUYERADDR" });
  });

  it("reports no holder when it cannot be verified, never the admin by assumption", async () => {
    chainState.indexerAssets = [listed];
    chainState.adminHolds = false;
    chainState.balances = [];
    const result = await reconcilePlotAsset(140);
    expect(result.kind).toBe("exists");
    expect((result as { holder?: string }).holder).toBeUndefined();
  });

  it("a mint that finds the ASA away from the admin with an unknown holder is held, not recorded as admin custody", async () => {
    chainState.indexerAssets = [listed];
    chainState.adminHolds = false;
    chainState.balances = [];
    await expect(
      mintLandNft({ plotId: 140, receiverAddress: RECEIVER, metadataBaseUrl: "https://game.example.com" }),
    ).rejects.toBeInstanceOf(ChainUnverifiedError);
    expect(chainState.sent).toHaveLength(0);
  });
});

// ── Audit 4, finding 2: a refund decision must consult the durable operation, not the indexer alone.
describe("reconcilePlotAsset consults the durable operation", () => {
  it("is unverified while a submitted operation is still inside its validity window, however empty the indexer", async () => {
    const store = createMemoryMintOperationStore();
    setMintOperationStore(store);
    const begun = await store.begin(150, Date.now());
    if (begun.kind !== "started") throw new Error("setup");
    await store.recordSubmitted(begun.op.id, { txId: "PENDINGTX", firstValid: 1000, lastValid: 2000 }, Date.now());
    chainState.indexerAssets = [];
    // algod reports the transaction as still pending (no confirmed round, no pool error).
    chainState.pendingConfirmed = false;

    const result = await reconcilePlotAsset(150);

    expect(result.kind).toBe("unverified");
  });

  it("is exists when a confirmed operation knows the asset, even when the indexer has not caught up", async () => {
    const store = createMemoryMintOperationStore();
    setMintOperationStore(store);
    const begun = await store.begin(151, Date.now());
    if (begun.kind !== "started") throw new Error("setup");
    await store.recordSubmitted(begun.op.id, { txId: "OKTX", firstValid: 1000, lastValid: 2000 }, Date.now());
    await store.recordConfirmed(begun.op.id, { assetId: 8181, holder: adminAddr }, Date.now());
    chainState.indexerAssets = [];

    await expect(reconcilePlotAsset(151)).resolves.toMatchObject({ kind: "exists", assetId: 8181, holder: adminAddr });
  });

  it("does not trust an indexer holder that conflicts with algod: the admin holds none yet the indexer shows the admin", async () => {
    chainState.indexerAssets = [
      { index: 555, params: { name: "Frontier Plot #152", unitName: "PLOT", url: "https://game.example.com/nft/metadata/152#arc3" } },
    ];
    chainState.adminHolds = false;
    chainState.balances = [{ address: adminAddr, amount: 1 }];

    const result = await reconcilePlotAsset(152);

    expect(result.kind).toBe("exists");
    expect((result as { holder?: string }).holder).toBeUndefined();
  });
});

// ── Independent review at f11424c, concern 1: a lagging indexer must not turn into "clear".
// Review 63bd851, concern d: reading algod's whole created-asset list does not scale (response size,
// MaxAPIResourcesPerAccount). Off LocalNet the indexer answer is now trusted only at algod's round.
describe("plot ASA lookup trusts the indexer only once it has reached algod's round (reviews f11424c 1, 63bd851 d)", () => {
  const onChain = {
    index: 9090,
    params: { name: "Frontier Plot #160", unitName: "PLOT", url: "https://game.example.com/nft/metadata/160#arc3" },
  };

  it("is unverified when the indexer stays behind algod, however empty its answer", async () => {
    chainState.algodRound = 50n;
    chainState.indexerRound = 40n;
    chainState.indexerAssets = [];

    await expect(reconcilePlotAsset(160)).resolves.toMatchObject({ kind: "unverified" });
  });

  it("a mint with a lagging indexer creates nothing", async () => {
    chainState.algodRound = 50n;
    chainState.indexerRound = 40n;
    chainState.indexerAssets = [];

    await expect(
      mintLandNft({ plotId: 160, receiverAddress: RECEIVER, metadataBaseUrl: "https://game.example.com" }),
    ).rejects.toBeInstanceOf(ChainUnverifiedError);
    expect(chainState.sent).toHaveLength(0);
  });

  it("is unverified when the indexer reports no round", async () => {
    chainState.algodRound = 50n;
    chainState.indexerRound = undefined;
    chainState.indexerAssets = [];

    await expect(reconcilePlotAsset(161)).resolves.toMatchObject({ kind: "unverified" });
  });

  it("waits for a lagging indexer to catch up, then reports what it sees", async () => {
    chainState.algodRound = 50n;
    chainState.indexerRounds = [40n, 45n];
    chainState.indexerRound = 50n;
    chainState.indexerAssets = [onChain];

    await expect(reconcilePlotAsset(160)).resolves.toMatchObject({ kind: "exists", assetId: 9090 });
  });

  it("is clear only when the indexer has reached algod's round and holds no plot ASA", async () => {
    chainState.algodRound = 50n;
    chainState.indexerRound = 50n;
    chainState.indexerAssets = [];

    await expect(reconcilePlotAsset(162)).resolves.toMatchObject({ kind: "clear" });
  });

  it("never reads the admin's whole account off LocalNet (no resource-limit stall)", async () => {
    chainState.algodRound = 50n;
    chainState.indexerRound = 50n;
    chainState.algodAccountFail = true;

    await expect(reconcilePlotAsset(163)).resolves.toMatchObject({ kind: "clear" });
    expect(chainState.algodAccountCalls).toBe(0);
  });
});
