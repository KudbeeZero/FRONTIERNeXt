/**
 * Choosing the voices of FRONTIER. The examples are the voice service's own free ones, saved on this computer, so
 * listening costs nothing. Choices stay in this browser; recording is done by the developer with script/voices.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Pause, Play, RotateCcw, Square } from "lucide-react";
import { masterGain, getSettings, categoryGain, onSettings } from "@/audio/settings";
import { SoundSettings } from "@/components/game/SoundSettings";
import { cn } from "@/lib/utils";

interface Candidate { id: string; name: string; about: string; file: string | null }
export interface Cast { id: string; name: string; direction: string; approved: boolean; voice: string; candidates: Candidate[]; sample: string; lines: { id: string; text: string; recorded: boolean }[] }
interface Audition { credits: { lines: number; credits: number }; characters: Cast[] }

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200";
const ROUND = `grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/25 hover:border-white disabled:opacity-35 ${FOCUS}`;
const KEY = "frontier:voice-choices";
export const creditsOf = (c: Cast) => c.lines.filter((l) => !l.recorded).reduce((n, l) => n + l.text.length, 0);
export const choicesText = (cast: readonly Cast[], chosen: Record<string, string>) => cast.map((c) => { const v = c.candidates.find((x) => x.id === (chosen[c.id] ?? c.voice)); return `${c.name}: ${v?.name ?? "?"}${chosen[c.id] ? "" : " (suggested)"}`; }).join("\n");
const readChoices = (): Record<string, string> => { try { const o = JSON.parse(window.localStorage.getItem(KEY) ?? "{}"); return o && typeof o === "object" ? o : {}; } catch { return {}; } };

export default function VoicesPage() {
  const [data, setData] = useState<Audition | null | undefined>(undefined);
  const [chosen, setChosen] = useState<Record<string, string>>(readChoices);
  const [now, setNow] = useState<{ key: string; paused: boolean } | null>(null);
  const [failed, setFailed] = useState<string | null>(null), [copied, setCopied] = useState(false);
  const el = useRef<HTMLAudioElement | null>(null);
  const volume = () => { const s = getSettings(); return masterGain(s) * categoryGain(s, "voice"); };
  useEffect(() => { fetch("/audio/voices/audition.json").then((r) => (r.ok ? r.json() : null)).then(setData, () => setData(null)); const off = onSettings(() => { if (el.current) el.current.volume = volume(); }); return () => { off(); el.current?.pause(); }; }, []);
  const stop = () => { if (el.current) { el.current.onended = el.current.onerror = null; el.current.pause(); } el.current = null; setNow(null); };
  const play = (key: string, file: string) => {
    if (now?.key === key && el.current) { if (now.paused) { void el.current.play().catch(() => {}); setNow({ key, paused: false }); } else { el.current.pause(); setNow({ key, paused: true }); } return; }
    stop(); setFailed(null); const a = new Audio(`/audio/voices/${file}`); a.volume = volume(); a.onended = stop; a.onerror = () => { stop(); setFailed(key); }; el.current = a; void a.play().catch(() => {}); setNow({ key, paused: false });
  };
  const choose = (c: string, v: string) => { const next = { ...chosen, [c]: v }; setChosen(next); setCopied(false); try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* this visit only */ } };
  const copy = () => void navigator.clipboard?.writeText(choicesText(data!.characters, chosen)).then(() => setCopied(true), () => setCopied(false));
  const controls = (key: string, file: string | null, what: string) => (
    <span className="flex gap-1.5">
      <button type="button" className={cn(ROUND, now?.key === key && !now.paused && "border-[#f4d9a0] text-[#ffeecb]")} disabled={!file} onClick={() => play(key, file!)} aria-label={`${now?.key === key && !now.paused ? "Pause" : "Play"} ${what}`} data-testid={`voice-play-${key}`}>{now?.key === key && !now.paused ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}</button>
      {now?.key === key && <><button type="button" className={ROUND} onClick={() => { if (el.current) { el.current.currentTime = 0; void el.current.play().catch(() => {}); setNow({ key, paused: false }); } }} aria-label={`Play ${what} from the start`}><RotateCcw className="h-4 w-4" aria-hidden /></button><button type="button" className={ROUND} onClick={stop} aria-label={`Stop ${what}`} data-testid="voice-stop"><Square className="h-4 w-4" aria-hidden /></button></>}
    </span>
  );
  const recorded = data?.characters.reduce((n, c) => n + c.lines.filter((l) => l.recorded).length, 0) ?? 0;
  return (
    <main className="h-[100dvh] overflow-y-auto bg-[#04070f] text-white" data-testid="voices">
      <div className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-white/10 bg-[#04070f] px-4 py-2 sm:px-8"><Link href="/soundtrack" className={cn("inline-flex min-h-11 items-center rounded-md px-2 text-sm font-semibold hover:bg-white/10", FOCUS)}>Back to the soundtrack</Link><SoundSettings /></div>
      <div className="mx-auto max-w-6xl space-y-10 px-4 pb-24 pt-10 sm:px-8">
        <header className="max-w-3xl space-y-3"><h1 className="font-display text-3xl font-bold leading-tight sm:text-5xl">Choose the voices of FRONTIER</h1>
          <p className="leading-relaxed text-white/85">Listen to the examples and pick one voice for each character. The examples are the voice service&rsquo;s own, so they speak other words; what each character will say is written beside them. Nothing is recorded, and nothing is charged, until you approve it.</p></header>
        {data === null && <p role="alert" className="rounded-md border border-amber-300/50 p-3 text-amber-100">The voice examples are not on this computer. A developer can fetch them with script/voices.</p>}
        {data && <>
          <section aria-label="What it would cost" className="flex flex-wrap items-center gap-x-10 gap-y-4 border-y border-white/15 py-4">
            <p><span className="block text-2xl font-bold tabular-nums">{data.credits.lines}</span><span className="text-sm text-white/75">lines written</span></p><p><span className="block text-2xl font-bold tabular-nums">{recorded}</span><span className="text-sm text-white/75">recorded</span></p>
            <p><span className="block text-2xl font-bold tabular-nums">{data.characters.reduce((n, c) => n + creditsOf(c), 0).toLocaleString("en-US")}</span><span className="text-sm text-white/75">credits for everything still to record</span></p>
            <button type="button" onClick={copy} data-testid="copy-choices" className={cn("min-h-11 rounded-lg bg-amber-100 px-5 font-bold text-slate-950 hover:bg-white sm:ml-auto", FOCUS)}>{copied ? "Copied" : "Copy my choices"}</button></section>
          {data.characters.map((c) => { const pick = chosen[c.id] ?? c.voice; return (
            <section key={c.id} className="grid gap-5 border-b border-white/10 pb-10 lg:grid-cols-[1fr_1.4fr] lg:gap-12" data-testid={`cast-${c.id}`}>
              <div className="space-y-3"><h2 className="font-display text-2xl font-bold">{c.name}</h2><p className="text-sm text-white/75">{c.direction}. {c.lines.filter((l) => l.recorded).length} of {c.lines.length} lines recorded; {creditsOf(c).toLocaleString("en-US")} credits to record the rest.</p>
                <blockquote className="text-lg leading-relaxed text-[#ffeecb]">{c.lines.find((l) => l.id === c.sample)?.text}</blockquote>
                <details><summary className={cn("flex min-h-11 cursor-pointer items-center text-sm font-semibold text-white/85 hover:text-white", FOCUS)}>Read all {c.lines.length} lines</summary><ul className="space-y-2 text-sm leading-relaxed text-white/85">{c.lines.map((l) => <li key={l.id} className="flex items-center gap-3">{l.recorded && controls(l.id, `${l.id.split(".")[0]}/${l.id}.webm`, l.text)}<span>{l.text}{!l.recorded && <span className="ml-2 text-white/70">(not recorded)</span>}</span></li>)}</ul></details></div>
              <div role="radiogroup" aria-label={`Voice of the ${c.name}`} className="divide-y divide-white/10">
                {c.candidates.map((v) => { const key = `${c.id}-${v.id}`; return (
                  <div key={v.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-3", pick === v.id && "bg-[#f4d9a0]/[0.08]")}>
                    {controls(key, v.file, `the example of ${v.name}`)}
                    <span className="min-w-32 flex-1"><span className="block font-semibold">{v.name}{v.id === c.voice && <span className="ml-2 text-sm font-normal text-white/70">Suggested</span>}</span><span className="block text-sm text-white/75">{failed === key ? "Could not be played" : v.about}</span></span>
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><input type="radio" name={c.id} checked={pick === v.id} onChange={() => choose(c.id, v.id)} data-testid={`choose-${key}`} className={cn("h-5 w-5 accent-amber-200", FOCUS)} />{pick === v.id ? "Chosen" : "Choose"}</label>
                  </div>); })}
              </div>
            </section>); })}
        </>}
      </div>
    </main>
  );
}
