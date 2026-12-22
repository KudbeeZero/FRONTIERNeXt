/**
 * Bounded request for a Commander question. A stalled connection must not hold the terminal's pending
 * state forever: after the timeout the request is aborted and the player gets a message they can act on.
 * Other failures pass through unchanged so the player sees the real cause.
 *
 * A timed-out question may still have been received and stored by the server, so the history is
 * refreshed again later (refreshAfterTimeout) and the message says so.
 */
export const COMMANDER_ASK_TIMEOUT_MS = 30_000;

/** When to refetch the history after a timeout, to pick up an answer the server stored late. */
export const LATE_ANSWER_REFRESH_MS: readonly number[] = [8_000, 30_000];

export class CommanderAskTimeout extends Error {
  constructor() {
    super("The Commander took too long to answer. Your question may still have been received: check the log before asking again.");
    this.name = "CommanderAskTimeout";
  }
}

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
    if (controller.signal.aborted) throw new CommanderAskTimeout();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Run `refresh` once after each delay. Returns a function that cancels the remaining runs. */
export function refreshAfterTimeout(refresh: () => void, delaysMs: readonly number[] = LATE_ANSWER_REFRESH_MS): () => void {
  const timers = delaysMs.map((delay) => setTimeout(refresh, delay));
  return () => timers.forEach(clearTimeout);
}

/**
 * Whether the terminal should still show an ask error. A real failure always shows. A timeout hides
 * once the log holds a Commander reply newer than the one that was latest when the question was sent:
 * that reply is the late answer, however it arrived (the response, a poll or a refresh). Briefings
 * do not count. Ordering, not clocks, decides "newer", so client and server clocks never disagree.
 */
export function askErrorVisible(
  error: unknown,
  history: readonly { id: string; role: string }[],
  lastReplyIdAtSend: string | null,
): boolean {
  if (!(error instanceof CommanderAskTimeout)) return true;
  const replies = history.filter((m) => m.role === "commander");
  const latest = replies[replies.length - 1];
  return !latest || latest.id === lastReplyIdAtSend;
}
