/**
 * The battle launch sequence: Launch arms a 3-second countdown the player can abort, then the order
 * fires once. Pure, so the "fires once, never twice" and "abort only before firing" rules are tested.
 */
export const LAUNCH_COUNTDOWN_SECONDS = 3;

export type LaunchPhase =
  | { kind: "idle" }
  | { kind: "countdown"; remaining: number }
  | { kind: "firing" };

export type LaunchEvent =
  | { type: "arm" }
  | { type: "tick" }
  | { type: "abort" }
  | { type: "settled" }
  | { type: "reset" };

export const IDLE: LaunchPhase = { kind: "idle" };

export function launchReducer(state: LaunchPhase, event: LaunchEvent): LaunchPhase {
  switch (event.type) {
    case "arm":
      return state.kind === "idle" ? { kind: "countdown", remaining: LAUNCH_COUNTDOWN_SECONDS } : state;
    case "tick":
      if (state.kind !== "countdown") return state;
      return state.remaining > 1 ? { kind: "countdown", remaining: state.remaining - 1 } : { kind: "firing" };
    case "abort":
      return state.kind === "countdown" ? IDLE : state;
    case "settled":
      return state.kind === "firing" ? IDLE : state;
    case "reset":
      return IDLE;
  }
}
