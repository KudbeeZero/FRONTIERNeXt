/**
 * The engine as the observer uses it: one question at a time, a time limit, a check of every answer and a bounded queue.
 * Whatever the engine does (die, hang, talk nonsense), each question is answered or refused with a reason.
 */
import { fromWire, radd, rsub } from "@shared/continuumShadow";
import { TERRITORY_RESOURCES } from "@shared/territory";
import type { ObserveHealth } from "@shared/continuumObserve";
import type { Question } from "./observedTerritory";
import type { EngineReply, ShadowEngine } from "./shadowEngine";

export const COMPARISONS_LIMIT = 256;
const PAUSES_MS = [500, 1_000, 2_000, 5_000, 10_000, 30_000];

/** Null when the answer can be used. Only the form, the instant and the ledger's own sums are checked, never the amounts' truth. */
export function malformed(reply: EngineReply, target: number): string | null {
  if (!reply.ok) return null;
  const a = reply.output;
  try {
    if (typeof a.processed !== "boolean") return "no result";
    if (!a.processed) return null;
    if (a.state!.accruedAtMs !== String(target)) return "another instant than asked";
    if (!/^\d{1,15}$/.test(a.rolls ?? "")) return "no roll count";
    fromWire(a.state!.rewardProgress);
    for (const r of TERRITORY_RESOURCES) {
      const stock = fromWire(a.state!.stock[r]), t = a.totals![r], [made, over, out] = [fromWire(t.produced), fromWire(t.overflow), fromWire(t.collected)];
      if ([stock, made, over, out].some((x) => x.n < 0n)) return `a negative amount of ${r}`;
      const opening = fromWire((reply as { opening?: Record<string, never> }).opening?.[r] ?? { num: "0", den: "1" });
      if (rsub(radd(opening, made), radd(radd(over, out), stock)).n !== 0n) return `a ledger that does not add up for ${r}`;
    }
    return null;
  } catch { return "values that cannot be read"; }
}

export interface SteadyEngine {
  /** Never throws and never waits. When the queue is full the oldest waiting question is refused. */
  put(q: Question): void;
  status(): ShadowEngine["status"] extends () => infer S ? S : never;
  health(): { engine: ObserveHealth["engine"]; queue: ObserveHealth["queues"]["comparisons"]; dropped: number };
  idle(): Promise<void>;
  stop(): void;
}

export function steadyEngine(engine: ShadowEngine, options: { timeoutMs?: number; limit?: number; pauses?: number[]; answered?: (reply: EngineReply) => void } = {}): SteadyEngine {
  const timeoutMs = options.timeoutMs ?? 2_000, limit = options.limit ?? COMPARISONS_LIMIT, pauses = options.pauses ?? PAUSES_MS;
  const waiting: Question[] = [], idle: (() => void)[] = [], health: ObserveHealth["engine"] = { state: "ready", timeouts: 0, malformed: 0, restarts: 0 };
  let working = false, max = 0, dropped = 0, failures = 0, notBefore = 0, stopped = false, why = "";

  const finish = (q: Question, reply: EngineReply) => {
    try { q.done(reply); options.answered?.(reply); } catch (error) { console.error("[continuum-observe] a comparison failed:", error); }
  };
  const ask = async (q: Question): Promise<EngineReply> => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<EngineReply>((ok) => { timer = setTimeout(() => ok({ ok: false, reason: LATE }), timeoutMs); });
    try { return await Promise.race([engine.ask(q.input), late]); } catch (e) { return { ok: false, reason: `The engine failed: ${(e as Error).message}` }; } finally { clearTimeout(timer); }
  };
  const LATE = `The engine did not answer within ${timeoutMs} ms.`;

  /** After a failure the engine is started afresh, less and less often. Questions in the meantime are refused at once. */
  const failed = (reason: string) => {
    why = reason; health.state = "restarting"; health.restarts++;
    const pause = pauses[Math.min(failures++, pauses.length - 1)];
    notBefore = Date.now() + pause;
    const timer = setTimeout(() => void engine.restart().catch(() => undefined).then(() => {
      if (stopped) return;
      if (engine.status().connected) { health.state = "ready"; notBefore = 0; } else failed(engine.status().reason ?? reason);
    }), pause);
    timer.unref();
  };

  async function work() {
    working = true;
    for (let q = waiting.shift(); q; q = waiting.shift()) {
      if (stopped || health.state !== "ready") { finish(q, { ok: false, reason: `The engine is being restarted. ${why}`.trim() }); continue; }
      let reply = await ask(q);
      const wrong = malformed(reply.ok ? Object.assign(reply, { opening: (q.input as { stock: never }).stock }) : reply, q.target);
      if (wrong) { health.malformed++; reply = { ok: false, reason: `The engine's answer was refused: ${wrong}.` }; }
      if (reply.ok) failures = 0;
      else { if (reply.reason === LATE) health.timeouts++; failed(reply.reason); }
      finish(q, reply);
      await new Promise((ok) => setImmediate(ok)); // the game goes first
    }
    working = false;
    idle.splice(0).forEach((f) => f());
  }
  return {
    put(q) {
      if (waiting.length >= limit) { dropped++; finish(waiting.shift()!, { ok: false, reason: `More than ${limit} comparisons were waiting, so this one was dropped.` }); }
      waiting.push(q);
      max = Math.max(max, waiting.length);
      if (!working) void work();
    },
    status: () => engine.status(),
    health: () => ({ engine: { ...health, state: health.state !== "ready" ? "restarting" : engine.status().connected ? "ready" : "down" }, queue: { depth: waiting.length + Number(working), max, limit }, dropped }),
    idle: () => (working ? new Promise((ok) => idle.push(ok)) : Promise.resolve()),
    stop() { stopped = true; engine.stop(); },
  };
}
