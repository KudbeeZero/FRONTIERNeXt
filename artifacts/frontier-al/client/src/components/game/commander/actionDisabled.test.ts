import { describe, expect, it } from "vitest";
import { actionDisabled, READ_ONLY_ACTIONS } from "./actionDisabled";

const idle = { acting: false, askPending: false };
const questionPending = { acting: false, askPending: true };
const actionRunning = { acting: true, askPending: false };
const readOnly = ["focus", "open_base", "view_defenses", "review_resources", "plan_attack"];
const stateChanging = ["claim_starter", "build", "collect", "set_focus"];

describe("terminal action buttons", () => {
  it("does not block a read-only navigation action because an unrelated question is pending", () => {
    for (const kind of readOnly) expect(actionDisabled({ kind }, questionPending), kind).toBe(false);
  });

  it("blocks every action that changes state, or triggers a question, while a question is pending", () => {
    // Otherwise the reply to the pending question describes a state that has already changed, and
    // set_focus saves a preference but its follow-up question is dropped.
    for (const kind of stateChanging) expect(actionDisabled({ kind }, questionPending), kind).toBe(true);
  });

  it("blocks every action while another action is executing, so nothing is submitted twice", () => {
    for (const kind of [...readOnly, ...stateChanging]) expect(actionDisabled({ kind }, actionRunning), kind).toBe(true);
  });

  it("blocks a question while another question is pending, so it cannot be submitted twice", () => {
    expect(actionDisabled({ kind: "ask" }, questionPending)).toBe(true);
  });

  it("treats an unknown action kind as state-changing, the safe default", () => {
    expect(actionDisabled({ kind: "something_new" }, questionPending)).toBe(true);
  });

  it("releases every button once the pending request has finished or failed", () => {
    for (const kind of [...readOnly, ...stateChanging, "ask"]) expect(actionDisabled({ kind }, idle), kind).toBe(false);
  });

  it("lists exactly the read-only kinds", () => {
    expect([...READ_ONLY_ACTIONS].sort()).toEqual([...readOnly].sort());
  });
});
