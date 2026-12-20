import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const chain = vi.hoisted(() => ({
  accountInfo: vi.fn(),
  getAdminAccount: vi.fn(),
  getAlgodClient: vi.fn(),
  getNetwork: vi.fn(),
  getTransactionParams: vi.fn(),
  sendRawTransaction: vi.fn(),
}));
const sdk = vi.hoisted(() => ({
  makeAssetCreateTxnWithSuggestedParamsFromObject: vi.fn(),
  waitForConfirmation: vi.fn(),
}));

vi.mock("./client", () => ({
  getAdminAccount: chain.getAdminAccount,
  getAlgodClient: chain.getAlgodClient,
  getNetwork: chain.getNetwork,
}));
vi.mock("algosdk", () => ({ default: sdk }));

import { getOrCreateAscendAsa } from "./asa";

const savedAscendAsaId = process.env.ASCEND_ASA_ID;

beforeEach(() => {
  delete process.env.ASCEND_ASA_ID;
  chain.accountInfo.mockReset().mockResolvedValue({ "created-assets": [] });
  chain.getAdminAccount.mockReset().mockReturnValue({
    addr: { toString: () => "LOCAL_TEST_ADMIN_ADDRESS" },
    sk: new Uint8Array(),
  });
  chain.getNetwork.mockReset().mockReturnValue("mainnet");
  chain.getTransactionParams.mockReset().mockReturnValue({
    do: vi.fn().mockResolvedValue({}),
  });
  chain.sendRawTransaction.mockReset().mockReturnValue({
    do: vi.fn().mockResolvedValue({ txid: "local-test-asa-create" }),
  });
  chain.getAlgodClient.mockReset().mockReturnValue({
    accountInformation: vi.fn(() => ({ do: chain.accountInfo })),
    getTransactionParams: chain.getTransactionParams,
    sendRawTransaction: chain.sendRawTransaction,
  });
  sdk.makeAssetCreateTxnWithSuggestedParamsFromObject.mockReset().mockReturnValue({
    signTxn: vi.fn(() => new Uint8Array([1])),
    txID: () => "local-test-asa-create",
  });
  sdk.waitForConfirmation.mockReset().mockResolvedValue({ assetIndex: 77 });
});

afterEach(() => {
  if (savedAscendAsaId === undefined) delete process.env.ASCEND_ASA_ID;
  else process.env.ASCEND_ASA_ID = savedAscendAsaId;
});

describe("ASCEND ASA bootstrap guard", () => {
  it.each(["mainnet", "testnet"] as const)(
    "refuses to create an unpinned token on %s when lookup finds no existing ASA",
    async (network) => {
      chain.getNetwork.mockReturnValue(network);

      await expect(getOrCreateAscendAsa()).rejects.toThrow(
        "No existing ASCEND ASA found; refusing implicit creation",
      );
      expect(chain.getTransactionParams).not.toHaveBeenCalled();
    },
  );

  it("refuses FORCE_NEW_ASA on MainNet even when a matching token already exists", async () => {
    chain.accountInfo.mockResolvedValue({
      "created-assets": [{ index: 42, params: { name: "Ascend", "unit-name": "ASCEND" } }],
    });

    await expect(getOrCreateAscendAsa({ forceNew: true })).rejects.toThrow(
      "FORCE_NEW_ASA cannot create an ASCEND token on MainNet",
    );
    expect(chain.getTransactionParams).not.toHaveBeenCalled();
  });

  it("still permits the disposable LocalNet to bootstrap its first ASA", async () => {
    chain.getNetwork.mockReturnValue("localnet");

    await expect(getOrCreateAscendAsa()).resolves.toBe(77);
    expect(chain.sendRawTransaction).toHaveBeenCalledOnce();
  });
});
