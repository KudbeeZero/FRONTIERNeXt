/** The words of the line being spoken, with a way to skip it. */
import { commanderVoice, useSpokenLine } from "@/audio/voice";
import { useAudioSettings } from "@/audio/settings";

export function VoiceSubtitles() {
  const line = useSpokenLine(), { subtitles } = useAudioSettings();
  if (!line || !subtitles) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[320] flex justify-center px-3" data-testid="voice-subtitles">
      {/* Skipping speech is not a click outside the window that is open. */}
      <div onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); }} className="pointer-events-auto flex max-w-2xl items-center gap-3 rounded-lg border border-white/20 bg-[#04070f]/95 py-2 pl-4 pr-2 text-white shadow-lg">
        <p className="text-base leading-snug"><span className="mr-2 text-sm font-semibold text-[#f4d9a0]">{line.name}</span>{line.text}</p>
        <button type="button" onClick={(e) => { e.stopPropagation(); commanderVoice.skip(); }} data-testid="voice-skip" className="min-h-11 shrink-0 rounded-md px-3 text-sm text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200">Skip</button>
      </div>
    </div>
  );
}
