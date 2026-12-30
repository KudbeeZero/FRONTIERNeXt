/** The front door of the private alpha. Nothing of the game loads before a tester is signed in. */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { alphaState, enterAlpha, joinAlpha, type AlphaState } from "@/lib/alpha";

const FIELD = "mt-1.5 w-full rounded-lg border border-white/25 bg-black/50 px-3.5 py-3 text-base text-white placeholder:text-white/40 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-300/50";
const MAIN = "min-h-12 w-full rounded-lg bg-amber-300 px-5 text-base font-bold text-slate-950 hover:bg-amber-200 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white";
const PLAIN = "min-h-12 w-full rounded-lg border border-white/30 bg-black/40 px-5 text-base font-semibold text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300";

export function AlphaGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AlphaState | "asking">("asking");
  const [view, setView] = useState<"start" | "join" | "return" | "key">("start");
  const [code, setCode] = useState(""), [name, setName] = useState(""), [key, setKey] = useState(""), [mine, setMine] = useState("");
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null), [kept, setKept] = useState(false), [copied, setCopied] = useState(false);
  const ask = useCallback(() => { setState("asking"); void alphaState().then(setState); }, []);
  useEffect(ask, [ask]);
  if (state === "in") return <>{children}</>;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setProblem(null);
    const answer = view === "join" ? await joinAlpha(code, name) : await enterAlpha(key);
    setBusy(false);
    if (!answer.ok) return setProblem(answer.message);
    if (answer.key) { setMine(answer.key); setView("key"); } else setState("in");
  };
  const show = (next: typeof view) => { setProblem(null); setView(next); };

  return (
    <main className="fixed inset-0 z-[2000] overflow-y-auto bg-[radial-gradient(circle_at_50%_-10%,#1d3a5c_0%,#0a1524_45%,#04070d_100%)] text-white" data-testid="alpha-gate">
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center gap-6 px-6 py-10">
        <header className="text-center">
          <h1 className="font-display text-5xl font-bold tracking-[0.18em]">FRONTIER</h1>
          <p className="mt-2 text-sm font-semibold tracking-[0.35em] text-amber-300">PRIVATE ALPHA</p>
          <p className="mt-6 text-lg leading-relaxed text-white/85">A living planet.<br />Rival civilizations.<br />Your command.</p>
        </header>

        {state === "asking" && <p role="status" className="text-center text-white/75">Contacting the planet&hellip;</p>}
        {state === "unreachable" && <div className="space-y-3 text-center"><p role="alert">The game cannot be reached just now. Nothing is lost.</p><button type="button" className={MAIN} onClick={ask}>Try again</button></div>}

        {state === "out" && view === "start" && <div className="space-y-3">
          <button type="button" className={MAIN} onClick={() => show("join")} data-testid="alpha-join">Enter invitation code</button>
          <button type="button" className={PLAIN} onClick={() => show("return")} data-testid="alpha-return">Continue existing game</button>
        </div>}

        {state === "out" && (view === "join" || view === "return") && <form onSubmit={submit} className="space-y-4">
          {view === "join" ? <>
            <label className="block text-sm font-semibold">Invitation code<input className={`${FIELD} font-mono uppercase`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} required autoFocus data-testid="alpha-code" /></label>
            <label className="block text-sm font-semibold">Your name in the game<input className={FIELD} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" minLength={2} maxLength={24} required data-testid="alpha-name" /></label>
          </> : <label className="block text-sm font-semibold">Your personal key<input className={`${FIELD} font-mono uppercase`} value={key} onChange={(e) => setKey(e.target.value)} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} required autoFocus data-testid="alpha-key" /></label>}
          {problem && <p role="alert" className="rounded-lg border border-rose-300/50 bg-rose-500/15 px-3 py-2 text-sm text-rose-100" data-testid="alpha-problem">{problem}</p>}
          <button type="submit" className={MAIN} disabled={busy} data-testid="alpha-submit">{busy ? "One moment…" : view === "join" ? "Begin" : "Continue"}</button>
          <button type="button" className={PLAIN} onClick={() => show("start")}>Back</button>
          {view === "return" && <p className="text-center text-sm text-white/70">Lost your key? The person who invited you can give you a new one.</p>}
        </form>}

        {state === "out" && view === "key" && <section className="space-y-4" aria-label="Your personal key">
          <p className="text-white/90">This is your personal key. It brings you back to your civilization from any device. <strong>It is shown only now</strong>, so keep it somewhere safe and do not share it.</p>
          <p className="select-all rounded-lg border border-amber-300/60 bg-black/50 px-3 py-4 text-center font-mono text-lg tracking-wide text-amber-100" data-testid="alpha-new-key">{mine}</p>
          <button type="button" className={PLAIN} onClick={() => { void navigator.clipboard?.writeText(mine).then(() => setCopied(true), () => setCopied(false)); }}>{copied ? "Copied" : "Copy"}</button>
          <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 accent-amber-300" checked={kept} onChange={(e) => setKept(e.target.checked)} data-testid="alpha-kept" />I have saved my key</label>
          <button type="button" className={MAIN} disabled={!kept} onClick={() => { setMine(""); setState("in"); }} data-testid="alpha-start">Enter the Frontier</button>
        </section>}

        <p className="text-center text-xs leading-relaxed text-white/65">This world is an experiment. Progress may be reset between alpha seasons. All resources and ASCEND here are for testing only: they have no monetary value and cannot be withdrawn or exchanged.</p>
      </div>
    </main>
  );
}
