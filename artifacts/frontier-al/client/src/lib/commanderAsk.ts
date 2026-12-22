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
 * only once the log holds this question's own player message (after the reply that was latest when it
 * was sent) followed by a Commander reply: that reply is its late answer, however it arrived. A reply
 * to some other question, or a briefing, does not count. Ordering decides, not clocks.
 */
export function askErrorVisible(
  error: unknown,
  history: readonly { id: string; role: string; lines: readonly string[] }[],
  sent: { replyIdAtSend: string | null; text: string },
): boolean {
  if (!(error instanceof CommanderAskTimeout)) return true;
  const from = sent.replyIdAtSend === null ? 0 : history.findIndex((m) => m.id === sent.replyIdAtSend) + 1;
  if (from === 0 && sent.replyIdAtSend !== null) return true; // the anchor left the log: cannot tell, keep it
  const question = history.findIndex((m, i) => i >= from && m.role === "player" && m.lines.join(" ").trim() === sent.text);
  if (question < 0) return true;
  return !history.slice(question + 1).some((m) => m.role === "commander");
}
