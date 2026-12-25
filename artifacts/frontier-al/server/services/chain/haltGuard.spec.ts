/**
 * HALT_DB must stop the queue workers' one-off startup drains too, not just their
 * interval ticks. With HALT_DB=true a drain must return before touching the database.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => ({
  select: vi.fn((): any => {
    throw new Error("db.select must not be called while HALT_DB=true");
  }),
  insert: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../../db", () => ({ db: dbMock }));
vi.mock("./land", () => ({ mintLandNft: vi.fn(), attemptDelivery: vi.fn() }));
vi.mock("./refund", () => ({ refundAlgoPayment: vi.fn() }));
vi.mock("./asa", () => ({
  getAscendAsaId: vi.fn(() => 1234),
  isAddressOptedIn: vi.fn(),
  inspectAscendTransfer: vi.fn(),
  transferAsa: vi.fn(),
}));

import { drainPlotMintRetries } from "./mintRetryQueue";
import { drainAscendTransfers } from "./transferQueue";

describe("HALT_DB guards the queue drains", () => {
  const prev = process.env.HALT_DB;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.HALT_DB = "true";
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.HALT_DB;
    else process.env.HALT_DB = prev;
  });

  it("drainPlotMintRetries does not query the database when halted", async () => {
    await drainPlotMintRetries();
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("drainAscendTransfers does not query the database when halted", async () => {
    await drainAscendTransfers();
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("drains still query when HALT_DB is not 'true' (guard is not a blanket no-op)", async () => {
    process.env.HALT_DB = "false";
    dbMock.select.mockImplementation(() => ({ from: () => ({ where: async () => [] }) }) as any);
    await drainPlotMintRetries();
    await drainAscendTransfers();
    expect(dbMock.select).toHaveBeenCalledTimes(2);
  });
});
