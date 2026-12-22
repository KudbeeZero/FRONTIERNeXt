import { describe, expect, it } from "vitest";
import { actionDisabled } from "./actionDisabled";

const idle = { acting: false, askPending: false };

describe("terminal action buttons", () => {
  it("does not block a navigation action because an unrelated question is pending", () => {
    expect(actionDisabled({ kind: "focus" }, { acting: false, askPending: true })).toBe(false);
    expect(actionDisabled({ kind: "open_base" }, { acting: false, askPending: true })).toBe(false);
  });

  it("blocks a navigation action while another action is executing, so it cannot be submitted twice", () => {
    expect(actionDisabled({ kind: "focus" }, { acting: true, askPending: false })).toBe(true);
  });

  it("blocks a question while another question is pending, so it cannot be submitted twice", () => {
    expect(actionDisabled({ kind: "ask" }, { acting: false, askPending: true })).toBe(true);
  });

  it("releases every button once the pending request has finished or failed", () => {
    expect(actionDisabled({ kind: "focus" }, idle)).toBe(false);
    expect(actionDisabled({ kind: "ask" }, idle)).toBe(false);
  });
});
