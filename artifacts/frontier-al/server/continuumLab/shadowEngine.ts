/**
 * The external engine as a long-running child process, for shadow mode only. It receives event lists on stdin and answers on
 * stdout, one JSON line each way. It is given no database address, no network port and no other environment.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Fraction } from "@shared/continuumShadow";
import type { TerritoryResource } from "@shared/territory";

type Ledger = Record<"produced" | "collected" | "overflow", Fraction>;
export interface EngineAnswer {
  processed: boolean;
  failed?: boolean;
  reason?: string;
  unsupported: string[];
  state?: { stock: Record<TerritoryResource, Fraction>; rewardProgress: Fraction; buildings: Record<string, number>; construction: unknown; accruedAtMs: string };
  totals?: Record<TerritoryResource, Ledger>;
  rolls?: string;
}
export type EngineReply =
  | { ok: true; output: EngineAnswer; parseMs: number; prepareMs: number; computeMs: number; roundTripMs: number }
  | { ok: false; reason: string };
export interface ShadowEngine {
  status(): { connected: boolean; sha: string | null; reason: string | null };
  ask(input: unknown): Promise<EngineReply>;
  restart(): Promise<void>;
  stop(): void;
}

const TIMEOUT_MS = 10_000;

export function createShadowEngine(dir: string | undefined): ShadowEngine {
  let child: ChildProcess | null = null;
  let sha: string | null = null;
  let reason: string | null = "The engine has not started yet.";
  let nextId = 0;
  const waiting = new Map<number, (line: any) => void>();
  const fail = (why: string) => {
    reason = why;
    for (const answer of waiting.values()) answer({ failure: why });
    waiting.clear();
  };

  const start = (): Promise<void> => new Promise((resolve) => {
    sha = null;
    if (!dir) { reason = "No engine is configured (CONTINUUM_ENGINE_DIR is unset)."; return resolve(); }
    const started = spawn(process.execPath, [join(dir, "serve-lab.mjs")], {
      cwd: tmpdir(), stdio: ["pipe", "pipe", "ignore"], env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
    });
    child = started;
    const current = () => child === started;
    const timer = setTimeout(() => { if (current()) fail("The engine did not start in time."); started.kill(); resolve(); }, TIMEOUT_MS);
    const over = (why: string) => { clearTimeout(timer); if (current()) { child = null; fail(why); } resolve(); };
    started.on("error", () => over("The engine could not be started."));
    started.on("exit", () => over("The engine stopped."));
    started.stdin!.on("error", () => undefined);
    createInterface({ input: started.stdout! }).on("line", (text) => {
      if (!current()) return;
      let line: any;
      try { line = JSON.parse(text); } catch { return fail("The engine's answer was not JSON."); }
      if (line.ready) {
        clearTimeout(timer);
        const pinned = /^[0-9a-f]{40}$/.test(line.engineSha ?? "") && line.engineTreeClean === true && line.runtimeUnmodified === true;
        sha = pinned ? line.engineSha : null;
        reason = pinned ? null : "The engine's source has uncommitted changes, so its version cannot be named.";
        return resolve();
      }
      const answer = waiting.get(line.id);
      if (typeof answer !== "function") return; // answered already, timed out, or never asked
      waiting.delete(line.id);
      answer(line);
    });
  });

  const stop = () => { const old = child; child = null; old?.kill(); fail("The engine was stopped."); };
  let ready = start();
  return {
    status: () => ({ connected: child !== null, sha, reason }),
    async ask(input) {
      await ready;
      const to = child;
      if (!to) return { ok: false, reason: reason ?? "The engine is not running." };
      const id = ++nextId, sent = performance.now();
      return new Promise((resolve) => {
        const timer = setTimeout(() => { waiting.delete(id); resolve({ ok: false, reason: "The engine did not answer in time." }); }, TIMEOUT_MS);
        waiting.set(id, (line) => {
          clearTimeout(timer);
          if (line.failure || !line.output) return resolve({ ok: false, reason: line.failure ?? "The engine sent no answer." });
          resolve({ ok: true, output: line.output, parseMs: line.parseMs ?? 0, prepareMs: line.prepareMs ?? 0, computeMs: line.computeMs ?? 0, roundTripMs: performance.now() - sent });
        });
        to.stdin!.write(JSON.stringify({ id, input }) + "\n");
      });
    },
    async restart() { stop(); ready = start(); await ready; },
    stop,
  };
}
