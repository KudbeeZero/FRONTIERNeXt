/** The sound settings, behind one button that is always in reach. Every change is heard at once and kept. */
import { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cue } from "@/audio/director";
import { audio } from "@/audio/engine";
import { commanderVoice, useSpokenLine } from "@/audio/voice";
import { PRESETS, applyPreset, changeSettings, presetOf, restoreDefaults, setLevel, setOff, useAudioSettings, type Channel, type PresetId } from "@/audio/settings";
import { cn } from "@/lib/utils";

const NAMES: Record<"master" | Channel, string> = { master: "Master volume", music: "Music", effects: "Sound effects", voice: "Commander voice", ambience: "Surroundings", interface: "Menus", battle: "Battle" };
const FINER = ["ambience", "interface", "battle"] as const;
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200";
/** Opens the settings from another menu. */
export const SOUND_SETTINGS_EVENT = "frontier:sound-settings";
/** Music and ambience are already sounding; the short ones play an example when the slider is let go. */
const example = async (k: "master" | Channel) => {
  // On a page without the game's own sound, this press is what allows it.
  await audio.unlock();
  if (k === "interface" || k === "master" || k === "effects") cue("notice");
  if (k === "battle") cue("impact", { patient: true });
  if (k === "voice") { commanderVoice.stop(); commanderVoice.passage(["system.voice.test.001"]); }
};

export function SoundPanel() {
  const s = useAudioSettings(), preset = presetOf(s); useSpokenLine();
  const [voice, setVoice] = useState(true);
  useEffect(() => { let live = true; void commanderVoice.recorded().then((n) => live && setVoice(n > 0)); return () => { live = false; }; }, []);
  const row = (k: "master" | Channel) => {
    const off = k !== "master" && s.off[k], percent = Math.round(s.levels[k] * 100);
    return (
      <div key={k} className="grid grid-cols-[8.5rem_1fr_2.75rem_2.25rem] items-center gap-2 text-sm">
        <label htmlFor={`sound-${k}`} className={cn(off && "text-white/65")}>{NAMES[k]}</label>
        <input id={`sound-${k}`} type="range" min={0} max={100} step={5} value={percent} aria-valuetext={off ? `${percent}%, off` : `${percent}%`} data-testid={`sound-${k}`}
          onChange={(e) => setLevel(k, Number(e.target.value) / 100)} onPointerUp={() => void example(k)} onKeyUp={(e) => { if (e.key.startsWith("Arrow")) void example(k); }}
          className={cn("h-6 w-full min-w-0 cursor-pointer accent-cyan-300", FOCUS, off && "opacity-50")} />
        <span className="text-right tabular-nums text-white/75">{percent}%</span>
        {k === "master" ? <span /> : (
          <button type="button" aria-pressed={!off} aria-label={`${NAMES[k]} ${off ? "off" : "on"}`} title={off ? `Turn ${NAMES[k].toLowerCase()} on` : `Turn ${NAMES[k].toLowerCase()} off`} onClick={() => setOff(k, !off)} data-testid={`sound-${k}-on`}
            className={cn("grid h-9 w-9 place-items-center rounded-md hover:bg-white/10", FOCUS, off ? "text-white/65" : "text-cyan-200")}>
            {off ? <VolumeX className="h-4 w-4" aria-hidden /> : <Volume2 className="h-4 w-4" aria-hidden />}
          </button>
        )}
      </div>
    );
  };
  const check = (label: string, on: boolean, change: (on: boolean) => void, id: string) => (
    <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={on} onChange={(e) => change(e.target.checked)} data-testid={id} className={cn("h-4 w-4 accent-cyan-300", FOCUS)} />{label}</label>
  );
  return (
    <div className="space-y-3" data-testid="sound-panel">
      <h2 className="text-base font-semibold">Sound</h2>
      <div role="group" aria-label="Sound presets" className="grid grid-cols-2 gap-2">
        {(Object.keys(PRESETS) as PresetId[]).map((id) => (
          <button key={id} type="button" aria-pressed={preset === id} title={PRESETS[id].help} onClick={() => applyPreset(id)} data-testid={`sound-preset-${id}`}
            className={cn("min-h-9 rounded-md border px-2 text-sm", FOCUS, preset === id ? "border-cyan-300/70 bg-cyan-300/15 text-white" : "border-white/20 text-white/85 hover:border-white/50")}>{PRESETS[id].label}</button>
        ))}
      </div>
      <div className="space-y-1">{row("master")}{row("music")}{row("effects")}{row("voice")}</div>
      {!voice && <p className="text-xs leading-relaxed text-white/75" data-testid="sound-no-voice">The voices are not recorded yet, so for now your commander only writes.</p>}
      <details className="group border-t border-white/10 pt-1">
        <summary className={cn("flex min-h-9 cursor-pointer items-center text-sm text-white/85 hover:text-white", FOCUS)} data-testid="sound-finer">Adjust the sound effects one by one</summary>
        <div className="space-y-1">{FINER.map(row)}</div>
      </details>
      <div className="border-t border-white/10 pt-2">
        {check("Mute all", s.muted, (on) => changeSettings({ muted: on }), "sound-mute-all")}
        {check("Mute when the game is not in front", s.muteUnfocused, (on) => changeSettings({ muteUnfocused: on }), "sound-mute-unfocused")}
        {check("Show the words of what is spoken", s.subtitles, (on) => changeSettings({ subtitles: on }), "sound-subtitles")}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" className="min-h-10" onClick={restoreDefaults} data-testid="sound-defaults">Restore defaults</Button>
        {commanderVoice.canRepeat && <Button variant="outline" size="sm" className="min-h-10" onClick={() => commanderVoice.again()} data-testid="voice-again">Hear the last message again</Button>}
      </div>
    </div>
  );
}

export function SoundSettings() {
  const s = useAudioSettings();
  const [open, setOpen] = useState(false);
  useEffect(() => { const show = () => setOpen(true); window.addEventListener(SOUND_SETTINGS_EVENT, show); return () => window.removeEventListener(SOUND_SETTINGS_EVENT, show); }, []);
  const silent = s.muted || s.levels.master === 0;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={silent ? "Sound settings, sound is off" : "Sound settings"} title="Sound settings" data-testid="button-sound">
          {silent ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={8} className="z-[70] max-h-[calc(100dvh-5rem)] w-[min(23rem,calc(100vw-1rem))] overflow-y-auto border-white/15 bg-slate-950 text-white"><SoundPanel /></PopoverContent>
    </Popover>
  );
}
