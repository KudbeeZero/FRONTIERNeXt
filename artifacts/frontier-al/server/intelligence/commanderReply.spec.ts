import { describe, it, expect } from "vitest";
import { terminalReply, ACTION_LABELS } from "./commanderReply";
import type { CommanderAnswer } from "./commanderAnswers";

const base = { question: "vulnerable" as const, answer: "Plot 7 is weakest.", evidencePlotIds: [7], focus: null, generatedAt: 1 };

describe("terminal reply for a Commander answer", () => {
  it("keeps the answer text as the single line and tags the intent", () => {
    const r = terminalReply({ ...base, actions: [] } as CommanderAnswer);
    expect(r.lines).toEqual(["Plot 7 is weakest."]);
    expect(r.intent).toBe("intelligence:vulnerable");
    expect(r.actions).toEqual([]);
  });

  it("maps each answer action onto the terminal's action contract with the player-facing labels", () => {
    const r = terminalReply({
      ...base,
      actions: [
        { kind: "show_on_globe", parcelId: "p7" },
        { kind: "inspect_territory", parcelId: "p7" },
        { kind: "view_defenses", parcelId: "p7" },
        { kind: "review_resources" },
      ],
    } as CommanderAnswer);
    expect(r.actions).toEqual([
      { kind: "focus", parcelId: "p7", label: "Show on Globe" },
      { kind: "open_base", parcelId: "p7", label: "Inspect Territory" },
      { kind: "view_defenses", parcelId: "p7", label: "View Defenses" },
      { kind: "review_resources", label: "Review Resources" },
    ]);
    expect(ACTION_LABELS.review_resources).toBe("Review Resources");
  });
});
