import { beforeEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { useBlockchainActions } from "./useBlockchainActions";

const m = vi.hoisted(() => ({ toast: vi.fn(), pay: vi.fn(), treasury: "TREASURY" }));
vi.mock("./useWallet", () => ({ useWallet: () => ({ isConnected: true, isReady: true, address: "BUYER" }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }));
vi.mock("@/lib/queryClient", () => ({ queryClient: { invalidateQueries: () => {} } }));
vi.mock("@/lib/algorand", () => ({
  createPurchaseWithAlgoTransaction: m.pay,
  fetchBlockchainStatus: async () => ({ adminAddress: m.treasury }),
  getCachedTreasuryAddress: () => m.treasury,
  getCachedAsaId: () => null,
  registerTxnQueueAddress: () => {},
  registerBatchStatusCallback: () => {},
  algodClient: {},
}));

let actions: ReturnType<typeof useBlockchainActions>;
const Probe = () => { actions = useBlockchainActions(); return null; };
const buy = async () => {
  await act(async () => { TestRenderer.create(<Probe />); });
  let result: string | null = "unset";
  await act(async () => { result = await actions.signPurchaseAction(7, 0.5); });
  return result;
};
const said = () => m.toast.mock.calls.map(([t]) => `${t.title} ${t.description}`).join(" | ");
// Only the server can say the land is the player's; the wallet step must not.
const OWNERSHIP = /land purchased|purchase confirmed|claimed in-game|acquired|is yours/i;

beforeEach(() => { m.toast.mockReset(); m.pay.mockReset(); m.treasury = "TREASURY"; });

describe("what a land payment says before the server has granted the land", () => {
  it("reports a confirmed payment and that the claim is next, and still returns its id", async () => {
    m.pay.mockResolvedValue("TXID12345678");
    expect(await buy()).toBe("TXID12345678");
    expect(said()).not.toMatch(OWNERSHIP);
    expect(said()).toContain("Payment confirmed");
    expect(said()).toContain("Claiming your land");
    expect(said()).toContain("TXID1234");
  });

  it("says nothing was charged when it failed before sending", async () => {
    m.pay.mockRejectedValue(new Error("network timeout"));
    expect(await buy()).toBeNull();
    expect(said()).toBe("Payment not sent network timeout. Nothing was charged.");
  });

  it("claims nothing after sending: the kept payment id decides what happens next", async () => {
    for (const last of ["network timeout", "Transaction Rejected: pool error", "cancelled"]) {
      m.toast.mockReset();
      m.pay.mockImplementation(async (...args: unknown[]) => { (args[4] as (id: string) => void)("TXID12345678"); throw new Error(last); });
      expect(await buy(), last).toBeNull(); // never "cancelled": that would forget the payment
      expect(said(), last).toBe("");
    }
  });

  it("sends nothing when the payment id cannot be kept", async () => {
    m.pay.mockImplementation(async (...args: unknown[]) => { (args[4] as (id: string) => void)("TX"); return "TX"; });
    await act(async () => { TestRenderer.create(<Probe />); });
    let result: string | null = "unset";
    await act(async () => { result = await actions.signPurchaseAction(7, 0.5, () => { throw new Error("Storage is full"); }); });
    expect(result).toBeNull();
    expect(said()).toContain("Nothing was charged");
  });

  it("says nothing was charged when there is no address to pay", async () => {
    m.treasury = "";
    expect(await buy()).toBeNull();
    expect(m.pay).not.toHaveBeenCalled();
    expect(said()).not.toMatch(OWNERSHIP);
    expect(said()).toContain("Nothing was charged");
  });

  it("keeps a cancelled payment as cancelled", async () => {
    m.pay.mockRejectedValue(new Error("Transaction cancelled by user"));
    expect(await buy()).toBe("cancelled");
    expect(said()).toContain("Payment cancelled");
    expect(said()).toContain("Nothing was charged");
  });
});
