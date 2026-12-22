/**
 * Bounded request for a Commander question. A stalled connection must not hold the terminal's pending
 * state forever: after the timeout the request is aborted and the player gets a message they can act on.
 * Other failures pass through unchanged so the player sees the real cause.
 */
export const COMMANDER_ASK_TIMEOUT_MS = 20_000;

export async function requestCommanderAnswer<T>(
  send: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number = COMMANDER_ASK_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // Race the request against the abort: a request that ignores its signal must still time out.
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });
  aborted.catch(() => {}); // settled after the request wins; never an unhandled rejection
  try {
    return await Promise.race([send(controller.signal), aborted]);
  } catch (error) {
    if (controller.signal.aborted) throw new Error("The Commander took too long to answer. Try again.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
