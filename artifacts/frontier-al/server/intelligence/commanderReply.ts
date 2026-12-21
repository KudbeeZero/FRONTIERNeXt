/**
 * Turns a Commander answer into the Tactical Terminal's reply shape, so the six questions use the
 * same reply and action contract as every other terminal intent (shared/commander.ts).
 */
import type { CommanderAction as TerminalAction } from "@shared/commander";
import type { CommanderAnswer } from "./commanderAnswers";

export interface TerminalReply {
  intent: string;
  lines: string[];
  actions: TerminalAction[];
}

/** Button labels, named as the player sees them. */
export const ACTION_LABELS = {
  show_on_globe: "Show on Globe",
  inspect_territory: "Inspect Territory",
  review_resources: "Review Resources",
  view_defenses: "View Defenses",
} as const;

export function terminalReply(answer: CommanderAnswer): TerminalReply {
  const actions: TerminalAction[] = answer.actions.map((action): TerminalAction => {
    switch (action.kind) {
      case "show_on_globe":
        return { kind: "focus", parcelId: action.parcelId, label: ACTION_LABELS.show_on_globe };
      case "inspect_territory":
        return { kind: "open_base", parcelId: action.parcelId, label: ACTION_LABELS.inspect_territory };
      case "view_defenses":
        return { kind: "view_defenses", parcelId: action.parcelId, label: ACTION_LABELS.view_defenses };
      case "review_resources":
        return { kind: "review_resources", label: ACTION_LABELS.review_resources };
    }
  });
  return { intent: `intelligence:${answer.question}`, lines: [answer.answer], actions };
}
