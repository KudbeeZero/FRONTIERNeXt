/**
 * Paying for land and claiming it are two steps, so the payment's id is kept on this device from before it is
 * sent until the server confirms the plot. While an id is kept, no new payment is signed for that plot.
 */
export type PurchasePhase =
  | "awaiting_payment" | "payment_pending" | "payment_confirmed" | "claim_pending"
  | "owned" | "recovery_required" | "failed";

export interface PendingPayment {
  txId: string;
  playerId: string;
  parcelId: string;
  plotId: number;
  amount: number;
  createdAt: number;
}

export interface PurchaseOutcome {
  phase: PurchasePhase;
  title: string;
  description: string;
}

/** A payment still unconfirmed after this long is past the chain's validity window, so it can no longer land. */
export const STALE_PAYMENT_MS = 60 * 60_000;

const key = (playerId: string, parcelId: string) => `frontier_pending_purchase:${playerId}:${parcelId}`;

export function loadPendingPayment(playerId: string, parcelId: string): PendingPayment | null {
  try {
    const raw = localStorage.getItem(key(playerId, parcelId));
    const value = raw ? (JSON.parse(raw) as PendingPayment) : null;
    return value && typeof value.txId === "string" && value.txId ? value : null;
  } catch {
    return null;
  }
}

export function clearPendingPayment(playerId: string, parcelId: string): void {
  try { localStorage.removeItem(key(playerId, parcelId)); } catch { /* nothing was stored */ }
}

/** Throws when the device cannot keep the id: paying would then risk paying twice. */
function savePendingPayment(p: PendingPayment): void {
  localStorage.setItem(key(p.playerId, p.parcelId), JSON.stringify(p));
}

export interface PaidPurchase {
  playerId: string;
  parcelId: string;
  plotId: number;
  amount: number;
  /** Signs and sends. Must call `onSubmitting` with the transaction id before sending it. */
  pay: (onSubmitting: (txId: string) => void) => Promise<string | null | "cancelled">;
  /** Asks the server to grant the plot for this payment. Throws `"<status>: <body>"` on refusal. */
  claim: (txId: string) => Promise<unknown>;
  onPhase?: (phase: PurchasePhase) => void;
  confirmDiscard?: (pending: PendingPayment) => boolean;
  now?: () => number;
}

function refusal(error: unknown): { code: string; message: string } {
  const text = error instanceof Error ? error.message : String(error);
  const body = text.slice(text.indexOf("{"));
  try {
    const parsed = JSON.parse(body);
    return { code: String(parsed.code ?? ""), message: String(parsed.error ?? text).replace(/\.$/, "") };
  } catch {
    return { code: "", message: text.replace(/\.$/, "") };
  }
}

/** The signing step has already told the player why; callers do not repeat it. */
export const NOT_SENT_TITLE = "Payment not sent";

/** Officers are paid for the same way as land; this stands in for the parcel id in the device's record. */
export const officerPurchaseId = (tier: string) => `officer:${tier}`;
export const officerTierOf = (parcelId: string) => (parcelId.startsWith("officer:") ? parcelId.slice("officer:".length) : null);

export async function runPaidPurchase(p: PaidPurchase): Promise<PurchaseOutcome | null> {
  const now = p.now ?? Date.now;
  const officer = officerTierOf(p.parcelId) !== null;
  const button = officer ? "Mint" : "Buy";
  const done = (phase: PurchasePhase, title: string, description: string): PurchaseOutcome => {
    p.onPhase?.(phase);
    return { phase, title, description };
  };

  let pending = loadPendingPayment(p.playerId, p.parcelId);
  if (!pending) {
    p.onPhase?.("awaiting_payment");
    const txId = await p.pay((id) => {
      savePendingPayment({ txId: id, playerId: p.playerId, parcelId: p.parcelId, plotId: p.plotId, amount: p.amount, createdAt: now() });
      p.onPhase?.("payment_pending");
    });
    pending = loadPendingPayment(p.playerId, p.parcelId);
    // Cancelled means nothing was sent. If an id was kept, something was: keep it, whatever the wallet said.
    if (txId === "cancelled" && !pending) return null;
    if (!txId || txId === "cancelled") {
      return pending
        ? done("payment_pending", "Payment Not Confirmed", `Your payment may have been sent (TX ${pending.txId.slice(0, 8)}…). Press ${button} again to check it. You will not be charged twice.`)
        : done("failed", NOT_SENT_TITLE, "Nothing was charged.");
    }
    pending ??= { txId, playerId: p.playerId, parcelId: p.parcelId, plotId: p.plotId, amount: p.amount, createdAt: now() };
    p.onPhase?.("payment_confirmed");
  }

  p.onPhase?.("claim_pending");
  try {
    await p.claim(pending.txId);
  } catch (error) {
    const { code, message } = refusal(error);
    const tx = `TX ${pending.txId}`;
    if (code === "payment_unverified" && now() - pending.createdAt > STALE_PAYMENT_MS && p.confirmDiscard?.(pending)) {
      clearPendingPayment(p.playerId, p.parcelId);
      return done("failed", "Old Payment Cleared", `Press ${button} again to make a new payment.`);
    }
    if (code === "recovery_required") {
      return done("recovery_required", "Paid, Under Review", `This plot can no longer be granted. Your payment is recorded for a manual refund review. Do not pay again. Reference: ${tx}`);
    }
    if (code === "payment_used" || /already owned|not for sale|no longer available/i.test(message)) {
      return done("recovery_required", "Paid, Not Granted", `${message}. Do not pay again. Keep this reference for a refund: ${tx}`);
    }
    return done("claim_pending", officer ? "Officer Not Minted Yet" : "Land Not Claimed Yet", `${message}. Your payment is saved: press ${button} again to finish without paying. ${tx}`);
  }
  clearPendingPayment(p.playerId, p.parcelId);
  return officer
    ? done("owned", "Officer Minted", "Your Officer is ready.")
    : done("owned", "Territory Acquired", "New land is now yours.");
}

const PREFIX = "frontier_pending_purchase:";
const dismissedKey = (txId: string) => `frontier_dismissed_recovery:${txId}`;

export function listPendingPayments(playerId: string): PendingPayment[] {
  try {
    const out: PendingPayment[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(`${PREFIX}${playerId}:`)) continue;
      const found = loadPendingPayment(playerId, k.slice(`${PREFIX}${playerId}:`.length));
      if (found) out.push(found);
    }
    return out;
  } catch {
    return [];
  }
}

/** A review as the server reports it. */
export interface ReviewItem {
  txId: string;
  parcelId: string;
  state: "recovery_required" | "refunded" | "closed";
  amountMicroAlgo: number;
  refundTxId: string | null;
}

export interface RecoveryEntry {
  /** "unfinished" is known only to this device and can be completed without paying. */
  status: "unfinished" | "review" | "refunded" | "closed";
  txId: string;
  parcelId: string;
  amount: number;
  refundTxId: string | null;
  pending: PendingPayment | null;
}

export function recoveryEntries(playerId: string, reviews: ReviewItem[]): RecoveryEntry[] {
  const pending = listPendingPayments(playerId);
  const known = new Set(reviews.map((r) => r.txId));
  const dismissed = (txId: string) => { try { return !!localStorage.getItem(dismissedKey(txId)); } catch { return false; } };
  return [
    ...reviews.map((r): RecoveryEntry => ({
      status: r.state === "recovery_required" ? "review" : r.state,
      txId: r.txId, parcelId: r.parcelId, amount: r.amountMicroAlgo / 1_000_000, refundTxId: r.refundTxId,
      pending: pending.find((p) => p.txId === r.txId) ?? null,
    })),
    ...pending.filter((p) => !known.has(p.txId)).map((p): RecoveryEntry => ({
      status: "unfinished", txId: p.txId, parcelId: p.parcelId, amount: p.amount, refundTxId: null, pending: p,
    })),
  ].filter((e) => !dismissed(e.txId));
}

/** Only a review the operator has settled can be put away; that also lets the device forget the payment. */
export function dismissRecovery(playerId: string, entry: RecoveryEntry): void {
  if (entry.status !== "refunded" && entry.status !== "closed") return;
  try { localStorage.setItem(dismissedKey(entry.txId), "1"); } catch { /* it will show again */ }
  if (entry.pending) clearPendingPayment(playerId, entry.parcelId);
}
