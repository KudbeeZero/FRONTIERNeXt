/**
 * Bounded chain requests.
 *
 * The chain client sets no request timeout, so a hung algod or indexer call would
 * hold the plot lock and the retry worker's drain forever. A deadline turns a hang
 * into an unknown outcome (ChainUnverifiedError): the caller holds the operation,
 * never counts it, and never refunds it. The underlying request may still finish;
 * the operation's real outcome is settled by reconciliation, not by this call.
 */
import { ChainUnverifiedError } from "./chainErrors";

/** Default limit for one chain call (lookup, submit, balance check). */
export const CHAIN_CALL_TIMEOUT_MS = 30_000;
/** Limit for waiting on a transaction's confirmation. */
export const CHAIN_CONFIRM_TIMEOUT_MS = 90_000;

export async function withChainDeadline<T>(
  label: string,
  fn: () => Promise<T>,
  timeoutMs: number = CHAIN_CALL_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new ChainUnverifiedError(`${label} did not finish within ${timeoutMs} ms`)),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([fn(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
