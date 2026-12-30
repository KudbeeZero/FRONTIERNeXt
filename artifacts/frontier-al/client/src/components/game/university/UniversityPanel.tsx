/**
 * client/src/components/game/university/UniversityPanel.tsx
 *
 * FRONTIER University — the in-game academy. A self-contained, replayable
 * "how to play" tutorial the player can open at any time: pick a module, walk
 * through its steps, then take a short knowledge check and see the result.
 *
 * Pure client state (no server, no globe/three dependency) — the curriculum and
 * grading come from the shared @shared/university module, so the logic is unit
 * tested separately. Drop it anywhere a player is present.
 */

import { useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { AcademyHall, LessonFrame } from "./AcademyHall";
import {
  CURRICULUM,
  gradeQuiz,
  type TutorialModule,
  type GameSystem,
  type QuizResult,
} from "@shared/university";

export const SYSTEM_LABEL: Record<GameSystem, string> = {
  globe: "Planet",
  builds: "Builds",
  combat: "Combat",
  economy: "Economy",
  wallet: "Wallet",
  factions: "Factions",
  commanders: "Commanders",
  trade: "Trade",
  markets: "Markets",
  terraform: "Terraform",
  seasons: "Seasons",
  orbital: "Orbital",
  nft: "NFT Minting",
  basics: "First Steps",
};

export const SYSTEM_COLOR: Record<GameSystem, string> = {
  globe: "#6ad1ff",
  builds: "#22d3ee",
  combat: "#fb7185",
  economy: "#fbbf24",
  wallet: "#a78bfa",
  factions: "#34d399",
  commanders: "#fb923c",
  trade: "#2dd4bf",
  markets: "#eab308",
  terraform: "#84cc16",
  seasons: "#e879f9",
  orbital: "#8b5cf6",
  nft: "#f472b6",
  basics: "#f97316",
};

export function UniversityPanel({ playerId, wide = false, instructor }: { playerId?: string; /** Inside the large Academy window. */ wide?: boolean; /** The commander's portrait, who presents the lessons there. */ instructor?: React.ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);

  // Persisted progress — only when a player is present (the standalone page and
  // tests render the panel bare, with no player and no network call).
  const { data: passedData, isError: progressFailed, refetch: retryProgress } = useQuery<{ passed: string[] }>({
    queryKey: ["university-passed", playerId],
    enabled: !!playerId,
    queryFn: async () =>
      (await apiRequest("GET", `/api/university/passed?playerId=${encodeURIComponent(playerId!)}`)).json(),
  });
  const passedSet = useMemo(() => new Set(passedData?.passed ?? []), [passedData]);

  const markPassed = useMutation({
    meta: { sound: "lesson" },
    mutationFn: async (moduleId: string) =>
      (await apiRequest("POST", "/api/university/complete", { playerId, moduleId })).json(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["university-passed", playerId] }),
  });

  const openModule = useMemo(
    () => (openId ? CURRICULUM.find((m) => m.id === openId) ?? null : null),
    [openId],
  );

  if (openModule) {
    return (
      <ModuleView
        module={openModule}
        wide={wide}
        onExit={() => setOpenId(null)}
        onPassed={(id) => { if (playerId) markPassed.mutate(id); }}
        saving={!playerId ? "off" : markPassed.isPending ? "saving" : markPassed.isError ? "failed" : "saved"}
        onSaveAgain={() => markPassed.mutate(openModule.id)}
      />
    );
  }
  if (wide) return <AcademyHall instructor={instructor} onOpen={setOpenId} passedSet={passedSet} progressFailed={progressFailed} onRetry={() => void retryProgress()} />;
  return <Catalog onOpen={setOpenId} passedSet={passedSet} progressFailed={progressFailed} onRetry={() => void retryProgress()} />;
}

// ── Catalog ──────────────────────────────────────────────────────────────────

function Catalog({ onOpen, passedSet, progressFailed, onRetry }: { onOpen: (id: string) => void; passedSet: Set<string>; progressFailed: boolean; onRetry: () => void }) {
  const passed = CURRICULUM.filter((m) => passedSet.has(m.id)).length;
  // The curriculum starts with the basics, so the first lesson not passed yet is a sensible next one.
  const next = CURRICULUM.find((m) => m.system === "basics" && !passedSet.has(m.id)) ?? CURRICULUM.find((m) => !passedSet.has(m.id));
  return (
    <Shell>
      <h1 className="font-display text-base font-bold uppercase tracking-wide text-slate-100">Lessons</h1>
      <p className="mt-1 text-xs leading-relaxed text-slate-300">
        A few minutes each, with a short quiz at the end. All are free, none is locked, and nothing in the game waits for them. Officers are not trained here: you recruit them under Officers.
      </p>
      {progressFailed ? (
        <p role="alert" className="mt-3 text-xs text-rose-300">Your progress could not be loaded. You can still take any lesson. <button type="button" onClick={onRetry} className="font-semibold underline">Try again</button></p>
      ) : (
        <div className="mt-3">
          <p className="text-xs text-slate-200">{passed} of {CURRICULUM.length} passed</p>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-800" aria-hidden><div className="h-full bg-emerald-400" style={{ width: `${(passed / CURRICULUM.length) * 100}%` }} /></div>
        </div>
      )}
      {next && !progressFailed && (
        <button type="button" onClick={() => onOpen(next.id)} className="mt-3 min-h-10 w-full rounded-lg bg-cyan-500 px-3 text-sm font-semibold text-slate-950 hover:bg-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="lesson-next">
          {passed === 0 ? "Start with" : "Next"}: {next.title}
        </button>
      )}
      <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2">
        {CURRICULUM.map((m) => {
          const isPassed = passedSet.has(m.id);
          return (
          <button
            key={m.id}
            onClick={() => onOpen(m.id)}
            className="rounded-lg border border-slate-700/60 bg-slate-900/40 p-3 text-left transition-colors hover:border-cyan-600/60 hover:bg-slate-900/70"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <span className="font-semibold text-slate-100">{m.title}</span>
              <div className="flex items-center gap-1.5">
                {isPassed && (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-400">
                    ✓ Passed
                  </span>
                )}
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                  style={{ color: SYSTEM_COLOR[m.system], border: `1px solid ${SYSTEM_COLOR[m.system]}55` }}
                >
                  {SYSTEM_LABEL[m.system]}
                </span>
              </div>
            </div>
            <div className="mt-1 text-xs text-slate-300">{m.summary}</div>
            <div className="mt-2 text-xs text-slate-300">
              {m.steps.length} steps · {m.quiz.length} questions · ~{m.estMinutes} min
            </div>
          </button>
          );
        })}
      </div>
    </Shell>
  );
}

// ── Module (walkthrough → quiz → result) ─────────────────────────────────────

export type Phase = "walkthrough" | "quiz" | "result";

type Saving = "off" | "saving" | "failed" | "saved";

function ModuleView({
  module, onExit, onPassed, saving, onSaveAgain, wide,
}: { wide: boolean; module: TutorialModule; onExit: () => void; onPassed: (moduleId: string) => void; saving: Saving; onSaveAgain: () => void }) {
  const [phase, setPhase] = useState<Phase>("walkthrough");
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number | undefined>>({});
  const [result, setResult] = useState<QuizResult | null>(null);

  const restart = () => {
    setPhase("walkthrough");
    setStepIndex(0);
    setAnswers({});
    setResult(null);
  };

  const accent = SYSTEM_COLOR[module.system];

  const Frame = wide ? LessonFrame : Shell;
  return (
    <Frame module={module} phase={phase} stepIndex={stepIndex}>
      <button onClick={onExit} className="text-xs text-slate-300 hover:text-slate-200">
        ← All lessons
      </button>
      <h1 className="mt-1 font-display text-sm font-bold uppercase tracking-wide text-slate-100">{module.title}</h1>

      {phase === "walkthrough" && (
        <Walkthrough
          module={module}
          stepIndex={stepIndex}
          accent={accent}
          onPrev={() => setStepIndex((i) => Math.max(0, i - 1))}
          onNext={() => {
            if (stepIndex < module.steps.length - 1) setStepIndex((i) => i + 1);
            else setPhase("quiz");
          }}
        />
      )}

      {phase === "quiz" && (
        <Quiz
          module={module}
          answers={answers}
          onPick={(qid, idx) => setAnswers((a) => ({ ...a, [qid]: idx }))}
          onSubmit={() => {
            const r = gradeQuiz(module, answers);
            setResult(r);
            if (r.passed) onPassed(module.id);
            setPhase("result");
          }}
        />
      )}

      {phase === "result" && result && (
        <>
          {result.passed && saving === "failed" && (
            <p role="alert" className="mt-3 text-xs text-rose-300">You passed, but it could not be saved. <button type="button" onClick={onSaveAgain} className="font-semibold underline">Save again</button></p>
          )}
          <Result module={module} result={result} onRetake={restart} onExit={onExit} accent={accent} />
        </>
      )}
    </Frame>
  );
}

function Walkthrough({
  module, stepIndex, accent, onPrev, onNext,
}: {
  module: TutorialModule;
  stepIndex: number;
  accent: string;
  onPrev: () => void;
  onNext: () => void;
}) {
  const step = module.steps[stepIndex];
  const last = stepIndex === module.steps.length - 1;
  return (
    <section className="mt-3">
      <div className="mb-2 flex items-center gap-1">
        {module.steps.map((_, i) => (
          <div
            key={i}
            className="h-1 flex-1 rounded"
            style={{ background: i <= stepIndex ? accent : "#1e293b" }}
          />
        ))}
      </div>
      <div className="rounded-lg border border-slate-700/60 bg-slate-900/50 p-4">
        <div className="text-xs text-slate-300">
          Step {stepIndex + 1} of {module.steps.length}
        </div>
        <h2 className="mt-1 text-base font-semibold text-slate-100">{step.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">{step.body}</p>
        {step.tip && (
          <div className="mt-3 rounded border-l-2 pl-3 text-xs text-slate-300" style={{ borderColor: accent }}>
            💡 {step.tip}
          </div>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between">
        <button
          onClick={onPrev}
          disabled={stepIndex === 0}
          className="rounded bg-slate-700 px-3 py-1.5 text-sm font-semibold text-slate-100 disabled:opacity-30"
        >
          Back
        </button>
        <button
          onClick={onNext}
          className="rounded px-3 py-1.5 text-sm font-semibold text-white"
          style={{ background: accent, color: "#0b1120" }}
        >
          {last ? "Take the quiz →" : "Next"}
        </button>
      </div>
    </section>
  );
}

function Quiz({
  module, answers, onPick, onSubmit,
}: {
  module: TutorialModule;
  answers: Record<string, number | undefined>;
  onPick: (qid: string, idx: number) => void;
  onSubmit: () => void;
}) {
  const allAnswered = module.quiz.every((q) => answers[q.id] !== undefined);
  return (
    <section className="mt-3 space-y-3">
      {module.quiz.map((q, qi) => (
        <div key={q.id} className="rounded-lg border border-slate-700/60 bg-slate-900/50 p-3">
          <div className="text-sm font-semibold text-slate-100">
            {qi + 1}. {q.prompt}
          </div>
          <div className="mt-2 space-y-1.5">
            {q.options.map((opt, oi) => {
              const picked = answers[q.id] === oi;
              return (
                <button
                  key={oi}
                  onClick={() => onPick(q.id, oi)}
                  className={`block w-full rounded border px-3 py-1.5 text-left text-sm transition-colors ${
                    picked
                      ? "border-cyan-500 bg-cyan-500/10 text-slate-100"
                      : "border-slate-700 bg-slate-800/40 text-slate-300 hover:border-slate-500"
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <button
        onClick={onSubmit}
        disabled={!allAnswered}
        className="rounded bg-cyan-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
      >
        {allAnswered ? "Submit answers" : "Answer every question to submit"}
      </button>
    </section>
  );
}

function Result({
  module, result, onRetake, onExit, accent,
}: {
  module: TutorialModule;
  result: QuizResult;
  onRetake: () => void;
  onExit: () => void;
  accent: string;
}) {
  const pct = Math.round(result.score * 100);
  return (
    <section className="mt-3">
      <div className="rounded-lg border border-slate-700/60 bg-slate-900/50 p-4 text-center">
        <div className="text-3xl font-bold" style={{ color: result.passed ? accent : "#fb7185" }}>
          {pct}%
        </div>
        <div className="mt-1 text-sm text-slate-300">
          {result.correct} / {result.total} correct — {result.passed ? "Passed ✓" : "Keep studying"}
        </div>
      </div>

      <div className="mt-3 space-y-2">
        {module.quiz.map((q, qi) => {
          const r = result.perQuestion.find((p) => p.questionId === q.id)!;
          return (
            <div key={q.id} className="rounded border border-slate-700/60 bg-slate-900/40 p-3 text-xs">
              <div className="font-semibold text-slate-200">
                {r.correct ? "✓" : "✗"} {qi + 1}. {q.prompt}
              </div>
              <div className="mt-1 text-slate-400">
                Correct answer: <span className="text-slate-200">{q.options[q.correctIndex]}</span>
              </div>
              <div className="mt-1 text-slate-300">{q.explanation}</div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={onRetake}
          className="rounded px-3 py-1.5 text-sm font-semibold"
          style={{ background: accent, color: "#0b1120" }}
        >
          Retake
        </button>
        <button onClick={onExit} className="rounded bg-slate-700 px-3 py-1.5 text-sm font-semibold text-slate-100">
          Back to lessons
        </button>
      </div>
    </section>
  );
}

function Shell({ children }: { children: React.ReactNode; module?: TutorialModule; phase?: Phase; stepIndex?: number }) {
  return (
    <div className="flex h-full flex-col overflow-y-auto backdrop-blur-md bg-card/80 border border-card-border rounded-md">
      <div className="mx-auto w-full max-w-3xl p-4 text-slate-100">{children}</div>
    </div>
  );
}
