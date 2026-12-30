import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RecoveryList } from "./PurchaseRecoveryNotice";
import type { RecoveryEntry } from "@/lib/purchaseRecovery";

const entry = (over: Partial<RecoveryEntry>): RecoveryEntry => ({ status: "review", txId: "TXREF123", parcelId: "l", amount: 0.5, refundTxId: null, pending: null, ...over });
const html = (entries: RecoveryEntry[]) => renderToStaticMarkup(<RecoveryList entries={entries} onFinish={() => {}} onDismiss={() => {}} onCopy={() => {}} />);

describe("RecoveryList", () => {
  it("shows an open review with its reference, no promise of money back and no way to dismiss it", () => {
    const out = html([entry({})]);
    expect(out).toContain("TXREF123");
    expect(out).toContain("Do not pay again");
    expect(out).toContain("Copy reference");
    expect(out).not.toMatch(/refunded|will be refunded|Dismiss|Finish/i);
  });

  it("offers to finish an unfinished payment without paying", () => {
    expect(html([entry({ status: "unfinished" })])).toContain("Finish without paying");
  });

  it("reports a refund only once settled, with the refund reference", () => {
    const out = html([entry({ status: "refunded", refundTxId: "BACK456" })]);
    expect(out).toContain("BACK456");
    expect(out).toContain("Dismiss");
  });

  it("renders nothing when there is nothing to attend to", () => {
    expect(html([])).toBe("");
  });

  it("names an unfinished officer payment as an officer, not land", () => {
    const out = html([entry({ status: "unfinished", parcelId: "officer:reaper" })]);
    expect(out).toContain("Officer not minted yet");
    expect(out).not.toContain("Land");
  });
});
