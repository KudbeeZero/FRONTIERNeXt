import { describe, expect, it } from "vitest";
import { plotRetryDecision, plotStatusFromQueueRow, type PlotQueueRow } from "./plotMintStatus";

const row = (status: string, extra: Partial<PlotQueueRow> = {}): PlotQueueRow => ({
  status,
  buyerAddress: "BUYERADDR",
  updatedAt: 1700000000000,
  lastError: null,
  refundTxId: null,
  ...extra,
});

describe("plot mint status for a queue row", () => {
  it("reports a pending row as minting", () => {
    expect(plotStatusFromQueueRow(7, row("pending"))).toMatchObject({ plotId: 7, status: "minting", assetId: null });
  });

  it("reports delivered with the buyer address", () => {
    expect(plotStatusFromQueueRow(7, row("delivered"))).toMatchObject({ status: "delivered", mintedToAddress: "BUYERADDR" });
  });

  it("reports refunded with the refund transaction id", () => {
    expect(plotStatusFromQueueRow(7, row("refunded", { refundTxId: "REFUNDTX" }))).toMatchObject({
      status: "refunded",
      refundTxId: "REFUNDTX",
    });
  });

  it("does not call a refund-needed row 'failed': the client retries on 'failed' and the route refuses", () => {
    const body = plotStatusFromQueueRow(7, row("refund_needed", { lastError: "mint failed 5 times" }));
    expect(body).toMatchObject({ status: "refund_pending", error: "mint failed 5 times" });
  });

  it("does not call a refund-failed row 'failed' either, and keeps the error", () => {
    const body = plotStatusFromQueueRow(7, row("refund_failed", { lastError: "refund rejected" }));
    expect(body).toMatchObject({ status: "refund_failed", error: "refund rejected" });
  });

  it("returns null for a status it does not know (the route then answers 404)", () => {
    expect(plotStatusFromQueueRow(7, row("something_new"))).toBeNull();
  });
});

describe("plot mint retry decision", () => {
  it("allows a retry only while the row is still pending", () => {
    expect(plotRetryDecision("pending")).toBe("allow");
  });

  it("reports finished rows without retrying", () => {
    expect(plotRetryDecision("delivered")).toBe("already_delivered");
    expect(plotRetryDecision("refunded")).toBe("already_refunded");
  });

  it("blocks a retry once a refund is owed or has failed (a second mint could pay out twice)", () => {
    expect(plotRetryDecision("refund_needed")).toBe("refund_blocked");
    expect(plotRetryDecision("refund_failed")).toBe("refund_blocked");
  });
});

describe("retry button and retry route agree", () => {
  const statuses = ["pending", "delivered", "refund_needed", "refunded", "refund_failed"];

  it.each(statuses)("never reports %s as 'failed' (the retryable state) when the route refuses it", (status) => {
    const body = plotStatusFromQueueRow(7, row(status));
    if (body?.status === "failed") expect(plotRetryDecision(status)).toBe("allow");
  });
});

// Third review (finding 1): the buyer-facing retry route must never reset a row that
// is mid-refund or awaiting a manual decision; that could pay a second refund.
describe("retry route never resets a refund in progress (third review, finding 1)", () => {
  it.each(["refunding", "manual_review", "refund_needed", "refund_failed", "refunded", "delivered"])(
    "refuses to retry a %s row",
    (status) => {
      expect(plotRetryDecision(status)).not.toBe("allow");
    },
  );
});

// The route must answer for every state the worker can write, never 404 for a row that exists.
describe("plot status route covers every worker state", () => {
  it("reports a refund in progress as refund_pending, not 404", () => {
    expect(plotStatusFromQueueRow(9, row("refunding"))).toMatchObject({ status: "refund_pending" });
  });

  it("reports a manual review as under_review and keeps the reason", () => {
    expect(plotStatusFromQueueRow(9, row("manual_review", { lastError: "missing payment record" }))).toMatchObject({
      status: "under_review",
      error: "missing payment record",
    });
  });

  it("answers for every status the worker writes", () => {
    for (const status of ["pending", "delivered", "refund_needed", "refunding", "refunded", "refund_failed", "manual_review"]) {
      expect(plotStatusFromQueueRow(9, row(status)), status).not.toBeNull();
    }
  });
});
