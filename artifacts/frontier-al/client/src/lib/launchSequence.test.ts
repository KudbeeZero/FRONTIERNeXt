import { describe, it, expect } from "vitest";
import { launchReducer, LAUNCH_COUNTDOWN_SECONDS, IDLE, type LaunchPhase } from "./launchSequence";

const run = (events: Parameters<typeof launchReducer>[1][], start: LaunchPhase = IDLE) =>
  events.reduce(launchReducer, start);

describe("battle launch sequence", () => {
  it("arming starts a 3-second countdown", () => {
    expect(LAUNCH_COUNTDOWN_SECONDS).toBe(3);
    expect(run([{ type: "arm" }])).toEqual({ kind: "countdown", remaining: 3 });
  });

  it("counts 3, 2, 1, then fires", () => {
    expect(run([{ type: "arm" }, { type: "tick" }])).toEqual({ kind: "countdown", remaining: 2 });
    expect(run([{ type: "arm" }, { type: "tick" }, { type: "tick" }])).toEqual({ kind: "countdown", remaining: 1 });
    expect(run([{ type: "arm" }, { type: "tick" }, { type: "tick" }, { type: "tick" }])).toEqual({ kind: "firing" });
  });

  it("abort during the countdown cancels the launch", () => {
    expect(run([{ type: "arm" }, { type: "tick" }, { type: "abort" }])).toEqual(IDLE);
  });

  it("abort after firing changes nothing: the order has been sent", () => {
    const firing = run([{ type: "arm" }, { type: "tick" }, { type: "tick" }, { type: "tick" }]);
    expect(launchReducer(firing, { type: "abort" })).toEqual({ kind: "firing" });
  });

  it("a second Launch press during the countdown does not restart or double it", () => {
    expect(run([{ type: "arm" }, { type: "tick" }, { type: "arm" }])).toEqual({ kind: "countdown", remaining: 2 });
  });

  it("a second Launch press while firing is ignored", () => {
    expect(launchReducer({ kind: "firing" }, { type: "arm" })).toEqual({ kind: "firing" });
  });

  it("returns to idle once the server answers, so a failed launch can be retried", () => {
    expect(launchReducer({ kind: "firing" }, { type: "settled" })).toEqual(IDLE);
  });

  it("ticks and settles outside their phase are ignored", () => {
    expect(launchReducer(IDLE, { type: "tick" })).toEqual(IDLE);
    expect(launchReducer(IDLE, { type: "settled" })).toEqual(IDLE);
    expect(launchReducer({ kind: "countdown", remaining: 2 }, { type: "settled" })).toEqual({ kind: "countdown", remaining: 2 });
  });

  it("reset returns any phase to idle (dialog closed)", () => {
    expect(launchReducer({ kind: "countdown", remaining: 1 }, { type: "reset" })).toEqual(IDLE);
    expect(launchReducer({ kind: "firing" }, { type: "reset" })).toEqual(IDLE);
  });
});
