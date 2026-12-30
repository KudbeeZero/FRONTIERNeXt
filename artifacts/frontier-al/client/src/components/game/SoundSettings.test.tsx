import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULTS, changeSettings, getSettings } from "@/audio/settings";
import { SoundPanel } from "./SoundSettings";

let view: ReactTestRenderer;
const at = (id: string) => view.root.findByProps({ "data-testid": id }).props;
const use = (id: string, how: "onClick" | "onChange", value?: unknown) => act(() => { at(id)[how](how === "onChange" ? { target: value } : undefined); });

describe("the sound settings", () => {
  beforeEach(() => { changeSettings(DEFAULTS); act(() => { view = create(<SoundPanel />); }); });
  it("offers every volume, each with its own switch", () => {
    for (const k of ["master", "music", "effects", "voice", "ambience", "interface", "battle"]) expect(at(`sound-${k}`).type).toBe("range");
    use("sound-battle", "onChange", { value: "35" }); expect(getSettings().levels.battle).toBe(0.35);
    use("sound-voice", "onChange", { value: "20" }); expect(getSettings().levels.voice).toBe(0.2);
    use("sound-effects-on", "onClick"); expect(getSettings().off.effects).toBe(true); expect(getSettings().off.music).toBe(false);
    use("sound-music-on", "onClick"); expect(getSettings().off.music).toBe(true); expect(at("sound-music-on")["aria-pressed"]).toBe(false);
  });
  it("applies a preset, mutes everything and goes back to the defaults", () => {
    use("sound-preset-ambient", "onClick"); expect([getSettings().off.music, at("sound-preset-ambient")["aria-pressed"]]).toEqual([true, true]);
    use("sound-mute-all", "onChange", { checked: true }); use("sound-mute-unfocused", "onChange", { checked: false }); expect([getSettings().muted, getSettings().muteUnfocused]).toEqual([true, false]);
    use("sound-defaults", "onClick"); expect(getSettings()).toEqual(DEFAULTS);
  });
});
