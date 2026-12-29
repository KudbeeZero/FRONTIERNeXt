import { beforeEach, describe, expect, it, vi } from "vitest";

const params = vi.fn();
vi.mock("./client", () => ({ getAlgodClient: () => ({ getTransactionParams: () => ({ do: params }) }) }));

import { assertOwnChain, chainIdentity, resetChainIdentity } from "./identity";

const HASH = new Uint8Array(32).fill(7);
const OTHER = new Uint8Array(32).fill(9);
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

beforeEach(() => { resetChainIdentity(); params.mockReset(); params.mockResolvedValue({ genesisID: "dockernet-v1", genesisHash: HASH }); });

describe("the chain this server is on", () => {
  it("is what its own node says, asked once", async () => {
    expect(await chainIdentity()).toEqual({ genesisId: "dockernet-v1", genesisHash: b64(HASH) });
    await chainIdentity();
    expect(params).toHaveBeenCalledTimes(1);
  });

  it("is unknown while the node does not answer, and is asked again next time", async () => {
    params.mockRejectedValueOnce(new Error("down"));
    expect(await chainIdentity()).toBeNull();
    expect((await chainIdentity())?.genesisId).toBe("dockernet-v1");
  });

  it("does not hold a page up when the node hangs", async () => {
    params.mockReturnValueOnce(new Promise(() => {}));
    expect(await chainIdentity(20)).toBeNull();
  });
});

describe("signing for a local test account", () => {
  it("accepts transactions made for this chain", async () => {
    await expect(assertOwnChain([{ genesisHash: HASH }])).resolves.toBeUndefined();
  });

  it("refuses the whole request when any transaction is for another chain or for none", async () => {
    await expect(assertOwnChain([{ genesisHash: HASH }, { genesisHash: OTHER }])).rejects.toThrow(/another network/i);
    await expect(assertOwnChain([{}])).rejects.toThrow(/another network/i);
  });

  it("refuses when this server cannot say which chain it is on", async () => {
    params.mockRejectedValue(new Error("down"));
    await expect(assertOwnChain([{ genesisHash: HASH }])).rejects.toThrow(/cannot confirm/i);
  });
});
