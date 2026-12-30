/** The FRONTIER soundtrack: one theme, the five voices it takes, the pieces in the order of the story, and the game's own sound manager to try out. */
import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Link } from "wouter";
import { ArrowRight, Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import hero from "@assets/landing-hero-planet.jpg";
import { ARCHETYPES, type Archetype } from "@shared/commanderGenesisCatalog";
import { DOCTRINES } from "@shared/doctrines";
import { CommanderPortrait } from "@/components/game/commander/CommanderIdentityMark";
import { SoundPanel, SoundSettings } from "@/components/game/SoundSettings";
import { ACTS, clock, nextOf, useAlbum } from "@/components/soundtrack/album";
import { Outline } from "@/components/soundtrack/Outline";
import { audio, type Cue, type Entry } from "@/audio/engine";
import { sceneOf, type SoundFacts } from "@/audio/scenes";
import { commanderVoice } from "@/audio/voice";
import { useAudioSettings } from "@/audio/settings";
import { cn } from "@/lib/utils";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200";
const CHIP = `inline-flex min-h-11 items-center gap-2 rounded-full border border-white/20 bg-black/20 px-4 text-sm hover:border-white/60 ${FOCUS}`;
const ON = "border-[#f4d9a0] bg-[#f4d9a0]/15 text-[#ffeecb]";
const H2 = "font-display text-2xl font-bold leading-tight sm:text-3xl";

/** Each step is what the game itself would report at that moment. */
const PLACES: readonly { name: string; facts: SoundFacts }[] = [
  { name: "Opening", facts: { opening: true } }, { name: "Meeting your commander", facts: { ceremony: "meeting" } }, { name: "The planet", facts: { level: "planet" } }, { name: "Close to cold land", facts: { level: "region", biome: "tundra" } },
  { name: "Your base", facts: { base: true } }, { name: "Headquarters", facts: { place: "overview" } }, { name: "Officers", facts: { place: "officers" } }, { name: "Academy", facts: { place: "academy" } }, { name: "Armory", facts: { place: "armory" } }, { name: "Market", facts: { place: "trade" } },
];
const TENSION: readonly { name: string; facts: SoundFacts }[] = [
  { name: "Peace", facts: { level: "planet" } }, { name: "War Room", facts: { place: "war-room" } }, { name: "You are being attacked", facts: { threat: true } },
  { name: "Your attack", facts: { battle: { side: "attack", over: false } } }, { name: "Your defence", facts: { battle: { side: "defend", over: false } } }, { name: "Battle decided", facts: { battle: { side: "attack", over: true } } },
];
/** The first phrase of the theme (THEME_A in script/soundtrack/score.mjs): [step of the scale, beats]. */
const THEME: readonly (readonly [number, number])[] = [[1, 1.5], [2, 0.5], [5, 2], [4, 1], [3, 0.5], [2, 0.5], [0, 2], [3, 1.5], [4, 0.5], [7, 2], [5, 4]];

function ThemeLine() {
  let x = 0; const notes = THEME.map(([step, beats]) => { const n = { x, y: 46 - step * 5.4, w: beats * 10 }; x += n.w; return n; });
  return (
    <svg viewBox={`-3 0 ${x + 6} 54`} className="w-full" role="img" aria-label="The first phrase of the FRONTIER theme: a step up, then a leap that hangs, and an answer that reaches higher">
      <polyline points={notes.map((n) => `${n.x},${n.y} ${n.x + n.w - 1.5},${n.y}`).join(" ")} fill="none" stroke="#7fd4e6" strokeOpacity={0.35} strokeWidth={0.7} />
      {notes.map((n, i) => <rect key={i} x={n.x} y={n.y - 1.3} width={n.w - 1.5} height={2.6} rx={1.3} fill={i < 3 ? "#f4d9a0" : "#bfe9f2"} />)}
    </svg>
  );
}

export default function SoundtrackPage() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [shapes, setShapes] = useState<Record<string, number[]>>({});
  const [step, setStep] = useState<string | null>(null);
  const settings = useAudioSettings(), status = useStatus();
  const album = useAlbum(entries, () => setStep(null));
  useEffect(() => {
    const read = (file: string) => fetch(`/audio/${file}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error("missing"))));
    read("audio-manifest.json").then((m: { entries: Entry[] }) => setEntries(m.entries)).catch(() => setEntries([]));
    read("audio-shapes.json").then(setShapes).catch(() => { /* the pieces play without their outline */ });
    return () => { audio.silence(); commanderVoice.stop(); };
  }, []);
  const of = (id: string | null) => entries?.find((e) => e.id === id);
  const go = async (name: string, facts: SoundFacts) => { album.stop(); setStep(name); await audio.unlock(); audio.enterScene(sceneOf(facts)); };
  const quiet = () => { setStep(null); album.stop(); audio.silence(); commanderVoice.stop(); };
  const moment = (id: string) => { album.stop(); void audio.unlock().then(() => audio.playMoment(id)); };
  const chip = (s: { name: string; facts: SoundFacts }) => <button key={s.name} type="button" aria-pressed={step === s.name} onClick={() => void go(s.name, s.facts)} data-testid={`go-${s.name}`} className={cn(CHIP, step === s.name && ON)}>{s.name}</button>;

  const now = of(album.id), playing = !!now && !album.paused;
  const scene = !now && status.unlocked ? of(status.moment ?? status.music)?.title : undefined, bed = !now && status.unlocked ? of(status.bed)?.title : undefined;
  const silent = settings.muted || settings.levels.master === 0 || settings.off.music;

  const row = (id: string, i: number) => {
    const e = of(id); if (!e) return null;
    const mine = album.id === id, bad = album.failed.has(id), on = mine && !album.paused;
    return (
      <li key={id} data-testid={`track-${id}`} className={cn("grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-white/10 py-2 sm:grid-cols-[2.75rem_minmax(0,15rem)_minmax(0,1fr)_3.5rem]", mine && "bg-[#f4d9a0]/[0.06]")}>
        <button type="button" disabled={bad} onClick={() => (on ? album.pause() : album.play(id))} aria-label={`${on ? "Pause" : "Play"} ${e.title}`} data-testid={`play-${id}`} className={cn("grid h-11 w-11 place-items-center rounded-full border border-white/20 hover:border-white/70 disabled:opacity-40", FOCUS, on && ON)}>{on ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}</button>
        <div className="min-w-0"><p className="truncate font-semibold" title={e.title}>{e.title}</p><p className="truncate text-sm text-white/70">{bad ? "Not available" : e.role}</p></div>
        <Outline shape={shapes[id] ?? []} title={e.title} seconds={e.seconds} at={mine ? album.at : 0} className="hidden h-10 sm:block" />
        <p className="text-right text-sm tabular-nums text-white/75">{clock(e.seconds)}</p>
        <span className="sr-only">{`Number ${i + 1}`}</span>
      </li>
    );
  };
  const oath = ARCHETYPES.find((a) => step === DOCTRINES[a].name) ?? null;

  return (
    <main className="h-[100dvh] overflow-y-auto scroll-smooth bg-[#04070f] text-white motion-reduce:scroll-auto" data-testid="soundtrack">
      <div className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-white/10 bg-[#04070f] px-4 py-2 sm:px-8">
        <span className="font-display text-sm font-bold tracking-[0.18em]">FRONTIER</span>
        <span className="flex items-center gap-2"><SoundSettings /><Link href="/game" className={cn("inline-flex min-h-11 items-center gap-2 rounded-lg bg-amber-100 px-4 text-sm font-bold text-slate-950 hover:bg-white", FOCUS)} data-testid="open-game">Enter the game<ArrowRight className="h-4 w-4" aria-hidden /></Link></span>
      </div>

      <header className="relative isolate flex min-h-[min(38rem,calc(100dvh-4rem))] items-end overflow-hidden sm:items-center">
        <img src={hero} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover object-[30%_50%]" />
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,#04070f_2%,rgba(4,7,15,0.55)_45%,rgba(4,7,15,0.1))] sm:bg-[linear-gradient(0deg,#04070f,transparent_35%),linear-gradient(270deg,rgba(4,7,15,0.85),transparent_65%)]" />
        <div className="mx-auto w-full max-w-7xl px-4 pb-10 sm:px-8 sm:pb-0">
          <div className="sm:ml-auto sm:max-w-md">
            <h1 className="font-display text-4xl font-bold leading-[1.05] sm:text-5xl">The sound of FRONTIER</h1>
            <p className="mt-4 text-base leading-relaxed text-white/85">Original music for a planet that never stops changing. It follows where you are, who commands for you, and how close the war is.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" onClick={() => (playing && album.id === "the-last-frontier" ? album.pause() : album.play("the-last-frontier"))} disabled={!entries?.length} data-testid="play-theme" className={cn("inline-flex min-h-12 items-center gap-2 rounded-lg bg-amber-100 px-6 font-bold text-slate-950 hover:bg-white disabled:opacity-50", FOCUS)}>
                {playing && album.id === "the-last-frontier" ? <Pause className="h-5 w-5" aria-hidden /> : <Play className="h-5 w-5" aria-hidden />}{playing && album.id === "the-last-frontier" ? "Pause the theme" : "Play the main theme"}
              </button>
              <a href="#album" className={cn("inline-flex min-h-12 items-center rounded-lg border border-white/40 bg-black/30 px-5 font-semibold hover:border-white", FOCUS)}>See every piece</a>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-20 px-4 pb-40 pt-12 sm:px-8 sm:pt-16">
        {entries?.length === 0 && <p role="alert" className="rounded-md border border-amber-300/50 p-3 text-amber-100">The sound files could not be loaded. Reload the page to try again.</p>}

        <section className="grid items-center gap-6 lg:grid-cols-[1fr_1.6fr] lg:gap-14" aria-labelledby="theme">
          <div className="space-y-3"><h2 id="theme" className={H2}>Three notes you will know</h2><p className="leading-relaxed text-white/80">A step up, then a leap that hangs in the air. That is the call of FRONTIER. Every answer reaches a little higher before it comes home, and you will hear it in every piece: on a distant flute over the planet, in brass and anvils in the armory, on piano and violin after a defeat.</p></div>
          <ThemeLine />
        </section>

        <section aria-labelledby="oaths" className="space-y-5">
          <div className="max-w-2xl space-y-2"><h2 id="oaths" className={H2}>Five commanders, one theme</h2><p className="leading-relaxed text-white/80">Each doctrine plays the theme its own way. Go from one to the next: the music changes hands in the middle of the phrase.</p></div>
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-5 sm:overflow-visible sm:px-0">
            {ARCHETYPES.map((a: Archetype) => { const d = DOCTRINES[a], on = oath === a; return (
              <button key={a} type="button" aria-pressed={on} onClick={() => void go(d.name, { ceremony: "doctrine", doctrine: a })} data-testid={`go-${d.name}`} style={{ "--ink": d.accent, borderColor: on ? d.accent : undefined } as CSSProperties}
                className={cn("group relative w-40 shrink-0 snap-start overflow-hidden rounded-xl border border-white/15 bg-slate-950 text-left hover:border-white/50 sm:w-auto", FOCUS)}>
                <span className="block aspect-[3/4] overflow-hidden"><CommanderPortrait commander={{ id: a, name: d.name, tier: "sentinel" }} archetype={a} className={cn("transition-opacity", oath && !on && "opacity-45")} /></span>
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/80 to-transparent px-3 pb-3 pt-10"><span className="block font-display text-base font-bold" style={{ color: d.accent }}>{d.name}</span><span className="block text-xs leading-snug text-white/85">{on ? "Playing" : d.focus}</span></span>
              </button>); })}
          </div>
        </section>

        <section aria-labelledby="war" className="grid gap-10 lg:grid-cols-2">
          <div className="space-y-4"><h2 className={H2}>It knows where you are</h2><p className="leading-relaxed text-white/80">Every button tells the game&rsquo;s own sound manager where you went. One piece leaves, there is a breath, and the next begins. Officers and Headquarters share a room, so nothing changes between them.</p><div className="flex flex-wrap gap-2">{PLACES.map(chip)}</div></div>
          <div className="space-y-4"><h2 id="war" className={H2}>It knows how close the war is</h2><p className="leading-relaxed text-white/80">From peace to a battle on your screen. It only reacts to what the game already shows you, so listening never gives away a hidden attack.</p><div className="flex flex-wrap gap-2">{TENSION.map(chip)}</div>
            <div className="flex flex-wrap items-center gap-2"><span className="w-full text-sm text-white/75">How it ends:</span>{([["Victory", "rise-of-a-civilization"], ["Defeat", "what-remains"], ["Chapter complete", "beyond-the-horizon"]] as const).map(([n, id]) => <button key={id} type="button" className={CHIP} onClick={() => moment(id)} data-testid={`moment-${id}`}>{n}</button>)}</div></div>
        </section>

        <section id="album" aria-labelledby="pieces" className="scroll-mt-20 space-y-8">
          <h2 id="pieces" className={H2}>Every piece, in the order of the story</h2>
          <div className="grid gap-x-12 gap-y-10 xl:grid-cols-2">
            {ACTS.map((act) => <div key={act.title}><h3 className="font-display text-lg font-bold text-[#f4d9a0]">{act.title}</h3><p className="mb-2 text-sm text-white/75">{act.about}</p><ol>{act.tracks.map(row)}</ol></div>)}
          </div>
        </section>

        <section className="grid gap-10 lg:grid-cols-[1fr_24rem]">
          <div className="space-y-10">
            <div className="space-y-4"><h2 className={H2}>Surroundings</h2><p className="text-white/80">They lie softly under the music and follow the land below your camera.</p><div className="flex flex-wrap gap-2">{entries?.filter((e) => e.kind === "ambience").map((e) => <button key={e.id} type="button" aria-pressed={step === e.title} className={cn(CHIP, step === e.title && ON)} data-testid={`bed-${e.id}`} onClick={() => { album.stop(); setStep(e.title); void audio.unlock().then(() => audio.enterScene({ id: `bed-${e.id}`, tracks: [], pause: 0, music: 1, bed: e.id, bedLevel: 1 })); }}>{e.title}</button>)}</div></div>
            <div className="space-y-4"><h2 className={H2}>Effects</h2><p className="text-white/80">Short, and only after something has really happened. A trade sounds done when the server says it is done.</p><div className="flex flex-wrap gap-2">{entries?.filter((e) => e.kind === "effects").map((e) => <button key={e.id} type="button" className={CHIP} data-testid={`fx-${e.id}`} onClick={() => void audio.unlock().then(() => audio.cue(e.id as Cue, { patient: true }))}>{e.role}</button>)}</div></div>
            <div className="space-y-4"><h2 className={H2}>Voices</h2><p className="text-white/80">A narrator, a tactical AI, your advisors and the five doctrines. The music steps back while they speak, and their words are shown on the screen.</p><Link href="/voices" className={CHIP} data-testid="open-voices">Listen to the voices and choose</Link></div>
          </div>
          <div className="self-start rounded-xl border border-white/15 bg-slate-950 p-5"><SoundPanel /></div>
        </section>

        <section className="max-w-3xl space-y-3 border-t border-white/10 pt-8 text-white/80"><h2 className="font-display text-xl font-bold text-white">How it was made</h2><p className="leading-relaxed">Written for this game and played by instruments built in code. There are no samples, no recordings and no borrowed melodies, and no orchestra has played it. The spoken voices are synthetic too. Real players and a mixing engineer could still take all of this further.</p></section>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/15 bg-[#060a14] px-3 py-2 sm:px-8" role="region" aria-label="Player" data-testid="player">
        <div className="mx-auto flex max-w-7xl items-center gap-2 sm:gap-4">
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" className={cn("hidden h-11 w-11 place-items-center rounded-full hover:bg-white/10 disabled:opacity-35 sm:grid", FOCUS)} disabled={!album.id || !nextOf(album.id, -1)} onClick={() => album.play(nextOf(album.id!, -1)!)} aria-label="Previous piece"><SkipBack className="h-5 w-5" aria-hidden /></button>
            <button type="button" className={cn("grid h-11 w-11 place-items-center rounded-full bg-amber-100 text-slate-950 hover:bg-white disabled:opacity-50", FOCUS)} disabled={!entries?.length} onClick={() => (playing ? album.pause() : album.play(album.id ?? "the-last-frontier"))} aria-label={playing ? `Pause ${now!.title}` : `Play ${now?.title ?? "The Last Frontier"}`} data-testid="player-toggle">{playing ? <Pause className="h-5 w-5" aria-hidden /> : <Play className="h-5 w-5" aria-hidden />}</button>
            <button type="button" className={cn("grid h-11 w-11 place-items-center rounded-full hover:bg-white/10 disabled:opacity-35", FOCUS)} disabled={!album.id || !nextOf(album.id, 1)} onClick={() => album.play(nextOf(album.id!, 1)!)} aria-label="Next piece" data-testid="player-next"><SkipForward className="h-5 w-5" aria-hidden /></button>
            <button type="button" className={cn("grid h-11 w-11 place-items-center rounded-full hover:bg-white/10 disabled:opacity-35", FOCUS)} disabled={!now && !step && !status.moment} onClick={quiet} aria-label="Stop all sound" data-testid="player-stop"><Square className="h-4 w-4" aria-hidden /></button>
          </div>
          <div className="min-w-0 flex-1 sm:w-72 sm:flex-none" data-testid="now" aria-live="polite">
            <p className="truncate text-sm font-semibold">{now?.title ?? scene ?? (bed ? "No music here" : "Nothing playing")}</p>
            <p className="truncate text-xs text-white/75">{silent ? "Music is off in the sound settings" : now ? now.role : bed ? `With ${bed.toLowerCase()}` : "Pick a piece, a place or a commander"}</p>
          </div>
          <div className="hidden min-w-0 flex-1 items-center gap-3 sm:flex">{now && <><Outline shape={shapes[now.id] ?? []} title={now.title} seconds={now.seconds} at={album.at} onSeek={album.seek} className="h-10 min-w-0 flex-1" /><span className="shrink-0 text-xs tabular-nums text-white/80">{clock(album.at)} / {clock(now.seconds)}</span></>}</div>
        </div>
      </div>
    </main>
  );
}
let last = audio.status();
function useStatus() {
  return useSyncExternalStore((l) => { const t = setInterval(l, 400), off = audio.subscribe(l); return () => { clearInterval(t); off(); }; }, () => {
    const s = audio.status(); if (s.music !== last.music || s.bed !== last.bed || s.moment !== last.moment || s.unlocked !== last.unlocked) last = s; return last;
  });
}
