// "Play with music" pressed late, with no sound to be had: the pictures still play from the start.
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sound = { music: null as string | null, at: 0 };
vi.mock("@/audio/engine", () => ({ audio: { status: () => sound, unlock: () => Promise.resolve(), entry: () => undefined } }));
vi.mock("@/audio/director", () => ({ hear: () => {} }));
vi.mock("@/audio/voice", () => ({ commanderVoice: { passage: () => {}, stop: () => {} } }));
vi.mock("@/audio/settings", () => ({ useAudioSettings: () => ({ muted: false, off: { music: false } }) }));

import { IntroCinematic } from "./IntroCinematic";

describe("opening with music that never starts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const g = globalThis as Record<string, unknown>;
    g.window = { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, dispatchEvent: () => true };
    sound.music = null; sound.at = 0;
  });
  afterEach(() => { vi.useRealTimers(); delete (globalThis as Record<string, unknown>).window; });

  it("counts from the press, not from when the screen appeared", () => {
    let r!: ReactTestRenderer;
    act(() => { r = create(createElement(IntroCinematic)); });
    const phase = () => r.root.findAll((n) => n.props["data-testid"] === "intro")[0].props["data-phase"];
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(phase()).toBe("briefing");
    act(() => { r.root.findAll((n) => n.type === "button" && n.props["data-testid"] === "intro-sound")[0].props.onClick({ stopPropagation() {} }); });
    act(() => { vi.advanceTimersByTime(2_700); }); // the wait for the music is over
    expect(phase()).toBe("approach");
    act(() => { vi.advanceTimersByTime(900); });
    expect(phase()).toBe("briefing");
  });

  it("Skip ends it at once while the music is still awaited", () => {
    let r!: ReactTestRenderer;
    act(() => { r = create(createElement(IntroCinematic)); });
    act(() => { r.root.findAll((n) => n.type === "button" && n.props["data-testid"] === "intro-sound")[0].props.onClick({ stopPropagation() {} }); });
    act(() => { r.root.findAll((n) => n.type === "button" && n.props["data-testid"] === "intro-skip")[0].props.onClick({ stopPropagation() {} }); });
    expect(r.toJSON()).toBeNull();
  });
});
