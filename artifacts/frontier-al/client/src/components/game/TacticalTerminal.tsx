/**
 * The Tactical AI Terminal, expanded: the player's commander. It talks to the
 * rule-based engine on the server and offers actions; nothing runs until the
 * player presses one. The plot scan readout is the same component the plot card
 * shows.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Keyboard, Maximize2, Minimize2, Send, Volume2, VolumeX, X } from "lucide-react";
import type { CommanderAction, CommanderMessage, CommanderSession } from "@shared/commander";
import { errorText, useAskCommander, useCommander, useTerminalPrefs } from "@/hooks/useTerritory";
import { territoryUi } from "@/lib/territoryUi";
import { resolveApiUrl } from "@/lib/queryClient";
import { actionDisabled } from "./commander/actionDisabled";
import { PlotTerminalReadout } from "./PlotTerminalReadout";
import { CommanderPortrait } from "./commander/CommanderIdentityMark";
import { cn } from "@/lib/utils";

const STATUS: Record<CommanderSession["status"], { label: string; color: string }> = {
  clear: { label: "Online · sector clear", color: "#34d399" },
  contact: { label: "Online · contacts nearby", color: "#fbbf24" },
  under_attack: { label: "Online · under attack", color: "#f87171" },
};

const QUICK = [
  { label: "Briefing", text: "briefing" },
  { label: "Next move", text: "what next" },
  { label: "Why?", text: "why" },
  { label: "History", text: "history" },
  { label: "Resources", text: "resources" },
  { label: "Threats", text: "threats" },
  { label: "Scan", text: "scan" },
  { label: "Help", text: "help" },
];

/** Messages that have already been typed out (or were there on opening). */
const seen = new Set<string>();

function blip(): void {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.04, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    osc.onended = () => void ctx.close();
  } catch {
    /* no audio available */
  }
}

function useTyped(text: string, animate: boolean): string {
  const [count, setCount] = useState(animate ? 0 : text.length);
  useEffect(() => {
    if (!animate) {
      setCount(text.length);
      return;
    }
    const id = setInterval(() => {
      setCount((c) => {
        if (c + 3 >= text.length) clearInterval(id);
        return c + 3;
      });
    }, 16);
    return () => clearInterval(id);
  }, [text, animate]);
  return text.slice(0, count);
}

function Entry({
  message,
  animate,
  accent,
  onAction,
  showActions,
  acting,
  askPending,
}: {
  message: CommanderMessage;
  animate: boolean;
  accent: string;
  onAction: (action: CommanderAction) => void;
  showActions: boolean;
  acting: boolean;
  askPending: boolean;
}) {
  const full = message.lines.join("\n");
  const shown = useTyped(full, animate);
  if (message.role === "player") {
    return <p className="text-right text-muted-foreground">&gt; {full}</p>;
  }
  return (
    <div className="border-l-2 pl-2.5" style={{ borderColor: accent }} data-testid={`commander-${message.role}`}>
      {message.role === "briefing" && (
        <p className="mb-0.5 text-[9px] uppercase tracking-widest text-muted-foreground">
          Briefing · {new Date(message.ts).toLocaleString()}
        </p>
      )}
      <pre className="whitespace-pre-wrap break-words font-mono text-cyan-100">{shown}</pre>
      {showActions && message.actions.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {message.actions.map((a, i) => (
            <button
              key={i}
              type="button"
              disabled={actionDisabled(a, { acting, askPending })}
              onClick={() => onAction(a)}
              className="rounded border px-2 py-1 text-[10px] uppercase tracking-wide hover:bg-cyan-500/15 disabled:opacity-40"
              style={{ borderColor: `${accent}88`, color: accent }}
              data-testid={`commander-action-${a.kind}`}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface Props {
  playerId: string;
  parcelId: string | null;
  plotId: number | null;
  ownerId: string | null;
  onAction: (action: Exclude<CommanderAction, { kind: "ask" | "set_focus" }>) => Promise<void> | void;
}

export function TacticalTerminal({ playerId, parcelId, plotId, ownerId, onAction }: Props) {
  const session = useCommander(playerId, parcelId);
  const ask = useAskCommander(playerId);
  const prefsMutation = useTerminalPrefs(playerId);
  const [draft, setDraft] = useState("");
  const [wide, setWide] = useState(false);
  const [acting, setActing] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const data = session.data;
  const history = data?.history ?? [];
  const last = history[history.length - 1];
  const persona = data?.persona;
  const equippedCommander = persona?.equippedCommander;
  const accent = persona?.accent ?? "#22d3ee";
  const prefs = data?.prefs ?? { typing: true, sound: false, focus: "balanced" as const };
  const reducedMotion = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // Anything already on screen when the terminal opens is not typed again.
  const firstLoad = useRef(true);
  if (firstLoad.current && data) {
    history.slice(0, -1).forEach((m) => seen.add(m.id));
    firstLoad.current = false;
  }
  const fresh = !!last && last.role !== "player" && !seen.has(last.id);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
    if (fresh && prefs.sound) blip();
    const id = last?.id;
    if (!id) return;
    const timer = setTimeout(() => seen.add(id), 4000);
    return () => clearTimeout(timer);
    // Runs once per new message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.id]);

  const send = (text: string) => {
    const value = text.trim();
    if (!value || ask.isPending) return;
    setDraft("");
    ask.mutate({ text: value, parcelId });
  };

  const run = async (action: CommanderAction) => {
    if (action.kind === "ask") return send(action.text);
    // The player's own preference: saved, then shown in the next recommendation.
    if (action.kind === "set_focus") {
      return prefsMutation.mutate({ ...prefs, focus: action.focus }, { onSuccess: () => send("next") });
    }
    setActing(true);
    try {
      await onAction(action);
    } finally {
      setActing(false);
    }
  };

  const lastFromCommander = [...history].reverse().find((m) => m.role !== "player");
  const status = STATUS[data?.status ?? "clear"];

  return createPortal(
    <section
      className={cn(
        "fixed inset-x-0 bottom-16 top-14 z-[58] flex flex-col border-t bg-[#05080f]/95 font-mono text-[11px] leading-relaxed backdrop-blur-md md:inset-x-auto md:bottom-4 md:left-4 md:top-16 md:rounded-2xl md:border md:shadow-2xl",
        wide ? "md:w-[44rem] md:max-w-[calc(100vw-2rem)]" : "md:w-[26rem]",
      )}
      style={{ borderColor: `${accent}55`, boxShadow: `inset 0 0 40px ${accent}0d` }}
      data-testid="tactical-terminal"
      aria-label="Tactical AI Terminal"
    >
      <header className="flex items-center gap-2.5 border-b border-border/60 px-3 py-2">
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border text-sm font-bold"
          style={{ borderColor: `${accent}88`, color: accent }}
        >
          {equippedCommander ? (
            <CommanderPortrait commander={equippedCommander} archetype={equippedCommander.archetype} featured />
          ) : persona?.portrait ? (
            <img src={resolveApiUrl(persona.portrait)} alt="" className="h-full w-full object-cover" />
          ) : (
            "CMD"
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-sm font-semibold uppercase tracking-wider" style={{ color: accent }}>
            {equippedCommander?.name ?? persona?.name ?? "Tactical AI Terminal"}
          </p>
          <p className="truncate text-[10px] text-muted-foreground">
            {equippedCommander
              ? equippedCommander.kind === "personal" && !equippedCommander.archetype
                ? "Personal Commander · choose a doctrine"
                : equippedCommander.archetype
                ? `${equippedCommander.archetype.toUpperCase()} · ${equippedCommander.specialization}`
                : `${equippedCommander.tier} · Officer`
              : persona?.title ?? "Connecting…"}
            {prefs.focus !== "balanced" && <span data-testid="commander-focus"> · {prefs.focus} focus</span>}
          </p>
          <p className="flex items-center gap-1.5 text-[9px] uppercase tracking-widest text-muted-foreground" data-testid="commander-status">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: status.color, boxShadow: `0 0 6px ${status.color}` }} />
            {status.label}
          </p>
        </div>
        <IconButton label={prefs.typing ? "Turn typing effect off" : "Turn typing effect on"} onClick={() => prefsMutation.mutate({ ...prefs, typing: !prefs.typing })}>
          <Keyboard className={cn("h-4 w-4", !prefs.typing && "opacity-30")} />
        </IconButton>
        <IconButton label={prefs.sound ? "Mute" : "Turn sound on"} onClick={() => prefsMutation.mutate({ ...prefs, sound: !prefs.sound })}>
          {prefs.sound ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 opacity-60" />}
        </IconButton>
        <span className="hidden md:block">
          <IconButton label={wide ? "Narrow terminal" : "Widen terminal"} onClick={() => setWide(!wide)}>
            {wide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </IconButton>
        </span>
        <IconButton label="Collapse terminal" onClick={territoryUi.closeTerminal} testid="terminal-close">
          <X className="h-4 w-4" />
        </IconButton>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3" data-testid="commander-log">
        {plotId !== null && <PlotTerminalReadout plotId={plotId} ownerId={ownerId} expandable={false} />}
        {session.isLoading && <p className="text-cyan-500/60">&gt; opening command channel…</p>}
        {session.isError && <p className="text-destructive">&gt; {errorText(session.error)}</p>}
        {history.map((m) => (
          <Entry
            key={m.id}
            message={m}
            accent={accent}
            animate={fresh && m.id === last?.id && prefs.typing && !reducedMotion}
            showActions={m.id === lastFromCommander?.id}
            onAction={run}
            acting={acting}
            askPending={ask.isPending}
          />
        ))}
        {ask.isPending && <p className="animate-pulse text-cyan-500/60">&gt; …</p>}
        {ask.isError && <p role="alert" className="text-destructive">&gt; {errorText(ask.error)}</p>}
        <div ref={bottom} />
      </div>

      <footer className="border-t border-border/60 px-3 py-2">
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
          {QUICK.map((q) => (
            <button
              key={q.text}
              type="button"
              onClick={() => send(q.text)}
              className="shrink-0 rounded border border-border px-2 py-1 text-[10px] uppercase tracking-wide text-muted-foreground hover:border-cyan-500/50 hover:text-cyan-200"
            >
              {q.label}
            </button>
          ))}
        </div>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
        >
          <span style={{ color: accent }}>&gt;</span>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={200}
            placeholder="Ask your commander…"
            aria-label="Message your commander"
            className="min-w-0 flex-1 bg-transparent text-[12px] text-cyan-100 outline-none placeholder:text-muted-foreground"
            data-testid="commander-input"
          />
          <button type="submit" aria-label="Send" className="p-1 text-muted-foreground hover:text-cyan-200" data-testid="commander-send">
            <Send className="h-4 w-4" />
          </button>
        </form>
        <p className="mt-1 text-[9px] text-muted-foreground/70">
          Rule-based intelligence from your server's game data. It never spends, transfers or attacks on its own.
        </p>
      </footer>
    </section>,
    document.body,
  );
}

function IconButton({ label, onClick, testid, children }: { label: string; onClick: () => void; testid?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      data-testid={testid}
      className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/40 hover:text-foreground"
    >
      {children}
    </button>
  );
}
