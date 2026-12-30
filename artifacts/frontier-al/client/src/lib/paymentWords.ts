/**
 * What to tell a player when a payment does not finish. "Nothing was charged" is said only when the payment
 * provably never left: before it was handed to the network, or when our server refused it before sending.
 * Anything later is reported as not known yet, with what to check.
 */
export type PaymentFailureKind = "cancelled" | "not_sent" | "unknown" | "recovery";
export interface PaymentFailure { kind: PaymentFailureKind; title: string; description: string }

const NOTHING = "Nothing was charged.";

function sentence(error: unknown): string {
  const raw = (error instanceof Error ? error.message : String(error ?? "")).replace(/^\d{3}:\s*/, "");
  let text = raw;
  try { text = String(JSON.parse(raw).error ?? raw); } catch { /* plain text */ }
  text = text.trim().slice(0, 200);
  return text && !/[.!?]$/.test(text) ? `${text}.` : text;
}

const saysCancelled = (error: unknown) => /cancel|reject|declin|denied/i.test(error instanceof Error ? error.message : String(error ?? ""));

const cancelled: PaymentFailure = { kind: "cancelled", title: "Payment cancelled", description: `You cancelled it in your wallet. ${NOTHING}` };
/** apiRequest's own words (lib/queryClient.ts) for "offline, never sent" and "sent, no answer". */
const OFFLINE = /^You are offline/;
const NO_REPLY = /^No reply arrived/;
const notSent = (error: unknown): PaymentFailure => {
  const why = sentence(error);
  // Preparing a purchase pays nothing, so a missing answer there is not an open question.
  return { kind: "not_sent", title: "Payment not sent", description: `${NO_REPLY.test(why) ? "The game server did not answer." : why} ${NOTHING}`.trim() };
};

/** A payment this browser signs and sends. `submitted`: it was handed to the network before the error. */
export function describeSigningFailure(error: unknown, submitted: boolean): PaymentFailure {
  // A network error can also say "rejected"; after sending it is never the player cancelling.
  if (submitted) return { kind: "unknown", title: "Payment not confirmed yet", description: "It may still go through. Do not pay again until you have checked it." };
  return saysCancelled(error) ? cancelled : notSent(error);
}

export type AtomicStage = "prepare" | "sign" | "submit";

export class AtomicPurchaseError extends Error {
  constructor(readonly stage: AtomicStage, readonly reason: unknown) {
    super(reason instanceof Error ? reason.message : String(reason));
    this.name = "AtomicPurchaseError";
  }
}

/** Answers our submit endpoint gives before it sends anything (server/purchase/service.ts, submitPurchase). */
const REFUSED_BEFORE_SENDING = new Set(["400", "401", "403", "404", "409", "429"]);

/** Payment, opt-in and NFT delivery in one group. It succeeds whole or not at all. */
export function describeAtomicFailure(error: unknown): PaymentFailure {
  if (error instanceof AtomicPurchaseError) {
    if (error.stage === "sign" && saysCancelled(error.reason)) return cancelled;
    if (error.stage !== "submit" || OFFLINE.test(error.message)) return notSent(error.reason);
    if (/flagged for review/i.test(error.message)) {
      return { kind: "recovery", title: "Paid, under review", description: "Your payment went through, but the plot could not be recorded. It has been flagged for review. Do not pay again." };
    }
    if (REFUSED_BEFORE_SENDING.has(/^(\d{3}):/.exec(error.message)?.[1] ?? "")) return notSent(error.reason);
  }
  return {
    kind: "unknown",
    title: "Purchase not confirmed yet",
    description: "We could not confirm whether it went through. If it did, the plot becomes yours within about a minute. Check the plot and your wallet before trying again.",
  };
}
