/**
 * Whether a Commander terminal action button is disabled.
 *
 * Only the read-only navigation actions ignore a pending question: they change no state and ask
 * nothing, so there is no reason to make the player wait. Everything else waits for a pending
 * question: an action that changes state would make the pending reply describe a state that no longer
 * exists, and set_focus asks a follow-up question that is dropped while one is in flight. An action
 * kind that is not listed here is treated as state-changing.
 *
 * Every action waits for an action that is still executing, and a question waits for a question in
 * flight, which blocks duplicate submissions. The pending state belongs to its own request, so a
 * failed, aborted or timed-out request releases its buttons when it settles.
 */
export const READ_ONLY_ACTIONS: ReadonlySet<string> = new Set([
  "focus",
  "open_base",
  "view_defenses",
  "review_resources",
  "plan_attack", // opens the battle planner; the attack itself is confirmed there
]);

export function actionDisabled(action: { kind: string }, state: { acting: boolean; askPending: boolean }): boolean {
  if (state.acting) return true;
  if (action.kind === "ask") return state.askPending;
  return !READ_ONLY_ACTIONS.has(action.kind) && state.askPending;
}
