/**
 * What the personal Commander remembers about this civilization. Read-only: memories are recorded by the server
 * from verified game state. "Copy as Markdown" gives an Obsidian-compatible note; Obsidian is never required.
 */
import { useState } from "react";
import { Brain } from "lucide-react";
import type { CommanderMemory } from "@shared/commanderMemory";
import { fetchCommanderMemoryMarkdown, useCommanderMemories } from "@/hooks/useTerritory";

const SHOWN = 8;

export function CommanderMemoryList({ memories, onCopy, copyState }: {
  memories: CommanderMemory[];
  onCopy?: () => void;
  copyState?: "idle" | "copied" | "failed";
}) {
  const shown = memories.filter((m) => m.kind !== "objective").slice(0, SHOWN);
  const objective = memories.find((m) => m.kind === "objective");
  return (
    <section aria-label="Commander memory" data-testid="commander-memory" className="rounded-xl border border-violet-300/15 bg-slate-950/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[.22em] text-violet-100/70"><Brain className="h-3 w-3" aria-hidden />Your Commander remembers</p>
        {onCopy && memories.length > 0 && (
          <button type="button" onClick={onCopy} data-testid="commander-memory-copy" className="min-h-8 rounded px-2 text-[10px] uppercase tracking-wider text-violet-200/80 hover:text-white">
            {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy as Markdown"}
          </button>
        )}
      </div>
      {objective && <p data-testid="commander-memory-objective" className="mt-2 text-[11px] text-cyan-100/80">{objective.title}</p>}
      {shown.length === 0 ? (
        <p className="mt-2 text-[11px] text-white/55">Nothing yet. Settle a plot, build, or fight, and I will remember it.</p>
      ) : (
        <ol className="mt-2 space-y-1.5">
          {shown.map((m) => (
            <li key={m.id} className="flex gap-2 text-[11px] leading-snug text-white/80">
              <time className="w-14 shrink-0 font-mono text-[11px] text-white/65" dateTime={new Date(m.occurredAt).toISOString()}>
                {new Date(m.occurredAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              </time>
              <span className={m.importance === 3 ? "font-semibold text-white" : undefined}>{m.title}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function CommanderMemoryPanel({ playerId }: { playerId: string | undefined }) {
  const query = useCommanderMemories(playerId);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  if (!playerId || !query.data) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(await fetchCommanderMemoryMarkdown(playerId));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };
  return <CommanderMemoryList memories={query.data.memories} onCopy={copy} copyState={copyState} />;
}
