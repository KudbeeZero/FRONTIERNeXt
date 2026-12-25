/**
 * Commander memory persistence. Postgres is authoritative; rows are account-scoped by player_id and written only
 * from memories derived on the server from verified state (shared/commanderMemory.ts). Writes are idempotent:
 * UNIQUE(player_id, memory_key) turns a repeat or a concurrent ingestion into a no-op, except the current
 * objective, which is the one memory allowed to move on.
 */
import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { commanderMemories } from "../db-schema";
import { MUTABLE_MEMORY_KEYS, type CommanderMemory, type MemoryDraft, type MemoryKind } from "@shared/commanderMemory";

export const MEMORIES_SENT = 60;

/** Record new memories for one player. Returns how many were new. Existing history is never rewritten. */
export async function recordMemories(playerId: string, drafts: MemoryDraft[], now: number = Date.now()): Promise<number> {
  if (drafts.length === 0) return 0;
  const rows = drafts.map((d) => ({
    id: randomUUID(),
    playerId,
    kind: d.kind,
    memoryKey: d.key,
    occurredAt: Math.round(d.occurredAt),
    title: d.title.slice(0, 200),
    body: d.body,
    refs: d.refs,
    importance: d.importance,
    recordedAt: now,
  }));
  const history = rows.filter((r) => !MUTABLE_MEMORY_KEYS.has(r.memoryKey));
  const mutable = rows.filter((r) => MUTABLE_MEMORY_KEYS.has(r.memoryKey));
  let added = 0;
  if (history.length) {
    const inserted = await db.insert(commanderMemories).values(history)
      .onConflictDoNothing({ target: [commanderMemories.playerId, commanderMemories.memoryKey] })
      .returning({ id: commanderMemories.id });
    added += inserted.length;
  }
  for (const r of mutable) {
    await db.insert(commanderMemories).values(r)
      .onConflictDoUpdate({
        target: [commanderMemories.playerId, commanderMemories.memoryKey],
        set: { title: r.title, body: r.body, occurredAt: sql`CASE WHEN ${commanderMemories.title} = ${r.title} THEN ${commanderMemories.occurredAt} ELSE ${r.occurredAt} END`, recordedAt: now },
      });
  }
  return added;
}

/** One player's memories, newest first. There is no way to ask for another player's. */
export async function listMemories(playerId: string, limit = MEMORIES_SENT): Promise<CommanderMemory[]> {
  const rows = await db.select().from(commanderMemories)
    .where(eq(commanderMemories.playerId, playerId))
    .orderBy(desc(commanderMemories.occurredAt), desc(commanderMemories.importance))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as MemoryKind,
    key: r.memoryKey,
    occurredAt: r.occurredAt,
    title: r.title,
    body: r.body,
    refs: (r.refs ?? {}) as CommanderMemory["refs"],
    importance: (Math.min(3, Math.max(1, r.importance)) as 1 | 2 | 3),
  }));
}

export async function countMemories(playerId: string): Promise<number> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(commanderMemories).where(and(eq(commanderMemories.playerId, playerId)));
  return n;
}
