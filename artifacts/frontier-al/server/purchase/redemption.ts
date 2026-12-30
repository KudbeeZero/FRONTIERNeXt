// How one ALGO payment relates to the plot it pays for.

/** A payment that cannot grant anything now: it already did, or it belongs to another purchase. */
export class PaymentRedemptionError extends Error {
  constructor(readonly code: "already_granted" | "payment_used") {
    super(code === "already_granted"
      ? "This payment was already used for this purchase."
      : "This payment transaction has already been redeemed.");
  }
}

/**
 * The client writes `ASCEND:{"action":...}` in the payment's note. Checking it stops a payment made for one
 * thing from buying another. The network is already bound: the server reads its own chain.
 */
function paymentNote(note: unknown): { action?: unknown; plotId?: unknown; tier?: unknown } {
  if (!note) return {};
  const text = typeof note === "string" ? Buffer.from(note, "base64").toString("utf8") : Buffer.from(note as Uint8Array).toString("utf8");
  try {
    return JSON.parse(text.slice(text.indexOf("{"))) ?? {};
  } catch {
    return {};
  }
}

export function paymentNoteNamesPlot(note: unknown, plotId: number): boolean {
  const data = paymentNote(note);
  return data.action === "purchase" && data.plotId === plotId;
}

export function paymentNoteNamesOfficer(note: unknown, tier: string): boolean {
  const data = paymentNote(note);
  return data.action === "mint_commander" && data.tier === tier;
}
