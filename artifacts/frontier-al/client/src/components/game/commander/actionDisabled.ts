/**
 * Whether a Commander terminal action button is disabled.
 *
 * A navigation action (Show on Globe, Inspect Territory, View Defenses, Review Resources) is read-only,
 * so it waits only for another terminal action that is still executing. It does not wait for an
 * unrelated question. A question waits for any question still in flight, which blocks duplicate
 * submissions. The pending state belongs to the request that set it, so a failed or aborted request
 * releases its buttons as soon as it settles.
 */
export function actionDisabled(action: { kind: string }, state: { acting: boolean; askPending: boolean }): boolean {
  return action.kind === "ask" ? state.askPending : state.acting;
}
