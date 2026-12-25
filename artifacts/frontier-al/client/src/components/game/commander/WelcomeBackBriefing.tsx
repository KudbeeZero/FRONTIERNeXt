/**
 * Welcome-back briefing: the personal Commander's report for a returning player, built for a two-minute visit.
 * Everything shown comes from the server (GET /api/commander/:playerId/welcome); the three buttons run the same
 * Commander actions as the Tactical Terminal. Closing it, by any route, marks the visit seen.
 */
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Brain, Crosshair, Hammer, Package, Shield, Swords } from "lucide-react";
import { formatAway, type WelcomeAction, type WelcomeBriefing } from "@shared/commanderMemory";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { markWelcomeSeen, useWelcomeBriefing } from "@/hooks/useTerritory";
import { acknowledgeWarNotices, warNoticesKey } from "@/hooks/useWarNotices";
import { queryClient } from "@/lib/queryClient";

export const welcomeTitle = (b: WelcomeBriefing) => (b.commanderName ? `Welcome back. ${b.commanderName} reporting.` : "Welcome back, Commander.");

const seenKey = (playerId: string, lastSeenAt: number | null) => `frontier.welcome.${playerId}.${lastSeenAt ?? "first"}`;

/** Pure view, exported for tests and for previews. */
export function WelcomeBackView({ briefing, onAction, onClose }: {
  briefing: WelcomeBriefing;
  onAction: (action: WelcomeAction) => void;
  onClose: () => void;
}) {
  const away = formatAway(briefing.awayMs);
  const quiet = (briefing.subplotWar ?? []).length === 0 && briefing.happened.length === 0 && briefing.completed.length === 0 && briefing.threats.length === 0 && !briefing.collect;
  return (
    <div data-testid="welcome-back" className="space-y-3">
      <header className="space-y-1">
        <p className="text-[10px] font-mono uppercase tracking-[0.25em] text-cyan-300/80">Commander's report · away {away}</p>
        <h2 className="font-display text-xl uppercase tracking-wider text-cyan-100">{welcomeTitle(briefing)}</h2>
        <p className="text-xs text-slate-300">{quiet ? "The frontier was quiet while you were away." : "Here is what changed, and what I recommend."}</p>
      </header>

      {briefing.threats.length > 0 && (
        <Section icon={<AlertTriangle className="h-3.5 w-3.5" />} title="Needs your attention now" tone="danger" testid="welcome-threats">
          {briefing.threats.map((t) => (
            <li key={t.parcelId}>{t.opponent} is attacking {t.plotId == null ? "your territory" : `Plot #${t.plotId}`}</li>
          ))}
        </Section>
      )}
      {(briefing.attackers ?? []).length > 0 && (
        <Section icon={<Crosshair className="h-3.5 w-3.5" />} title="Who attacked" testid="welcome-attackers">
          {briefing.attackers.map((a) => <li key={a.opponent}>{describeAttacker(a)}</li>)}
        </Section>
      )}
      {(briefing.subplotWar ?? []).length > 0 && (
        <Section icon={<Swords className="h-3.5 w-3.5" />} title="Subplot battles" testid="welcome-subplot-war">
          {briefing.subplotWar.map((v) => (
            <li key={v.id} className="flex flex-col gap-1 py-0.5">
              <span>{v.headline}</span>
              <button type="button" data-testid={`welcome-subplot-go-${v.id}`} onClick={() => onAction({ kind: "open_base", parcelId: v.parcelId, label: `Show Plot #${v.plotId}` })}
                className="min-h-11 self-start rounded-md border border-cyan-300/25 bg-cyan-500/10 px-3 text-[11px] font-semibold uppercase tracking-wider text-cyan-100 hover:bg-cyan-500/20">
                Show Plot #{v.plotId}
              </button>
            </li>
          ))}
        </Section>
      )}
      {briefing.happened.length > 0 && (
        <Section icon={<Swords className="h-3.5 w-3.5" />} title="While you were away" testid="welcome-happened">
          {briefing.happened.map((h, i) => <li key={i}>{h}</li>)}
        </Section>
      )}
      {briefing.completed.length > 0 && (
        <Section icon={<Hammer className="h-3.5 w-3.5" />} title="Construction finished" testid="welcome-completed">
          {briefing.completed.map((c, i) => <li key={i}>{c}</li>)}
        </Section>
      )}
      {briefing.collect && (
        <Section icon={<Package className="h-3.5 w-3.5" />} title="Ready to collect" testid="welcome-collect">
          <li>{briefing.collect.summary}</li>
        </Section>
      )}
      {briefing.officerReports.length > 0 && (
        <Section icon={<Shield className="h-3.5 w-3.5" />} title="Officer reports" testid="welcome-officers">
          {briefing.officerReports.map((r, i) => <li key={i}>{r}</li>)}
        </Section>
      )}
      {briefing.remembered && (
        <p data-testid="welcome-memory" className="flex items-start gap-2 rounded-lg border border-violet-300/20 bg-violet-950/30 px-3 py-2 text-xs italic text-violet-100">
          <Brain className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>I remember: {briefing.remembered}.</span>
        </p>
      )}

      <div className="space-y-2 pt-1">
        {briefing.actions.length > 0 && (
          <p data-testid="welcome-best-action" className="text-[10px] font-mono uppercase tracking-[0.2em] text-amber-200">Best next action</p>
        )}
        {briefing.actions.map((a, i) => (
          <div key={`${a.kind}-${i}`} className="space-y-2">
          {i === 1 && <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-400">Also worth doing</p>}
          <button
            type="button"
            data-testid={`welcome-action-${i}`}
            onClick={() => onAction(a)}
            className={`flex min-h-11 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${i === 0 ? "border-amber-300/50 bg-amber-400/15 text-amber-50 hover:bg-amber-400/25" : "border-cyan-300/25 bg-cyan-500/10 text-cyan-50 hover:bg-cyan-500/20"}`}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cyan-400/20 font-mono text-xs">{i + 1}</span>
            {a.label}
          </button>
          </div>
        ))}
        <button type="button" data-testid="welcome-dismiss" onClick={onClose} className="min-h-11 w-full rounded-lg px-3 py-2 text-xs uppercase tracking-wider text-slate-400 hover:text-slate-200">
          To the planet
        </button>
      </div>
    </div>
  );
}

/** "KRONOS: 2 attacks, 1 held, 1 lost", from recorded battles only. */
export function describeAttacker(a: WelcomeBriefing["attackers"][number]): string {
  const parts = [`${a.attacks} attack${a.attacks === 1 ? "" : "s"}`];
  if (a.held) parts.push(`${a.held} held`);
  if (a.lost) parts.push(`${a.lost} lost`);
  if (a.running) parts.push(a.running === 1 ? "still running" : `${a.running} still running`);
  return `${a.opponent}: ${parts.join(", ")}`;
}

function Section({ icon, title, tone, testid, children }: { icon: React.ReactNode; title: string; tone?: "danger"; testid: string; children: React.ReactNode }) {
  return (
    <section data-testid={testid} className={tone === "danger" ? "rounded-lg border border-red-400/30 bg-red-950/30 p-2.5" : "rounded-lg border border-slate-600/30 bg-slate-900/50 p-2.5"}>
      <h3 className={`mb-1 flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.2em] ${tone === "danger" ? "text-red-300" : "text-slate-300"}`}>{icon}{title}</h3>
      <ul className="space-y-0.5 text-xs text-slate-100">{children}</ul>
    </section>
  );
}

/** Shown once per return (more than ten minutes away) to a player whose Commander is named. */
export function WelcomeBackBriefing({ playerId, onAction }: { playerId: string | undefined; onAction: (action: WelcomeAction) => void }) {
  const query = useWelcomeBriefing(playerId);
  const [open, setOpen] = useState(false);
  const marked = useRef(false);
  const data = query.data;

  useEffect(() => {
    if (!playerId || !data?.show || !data.briefing.commanderName) return;
    try { if (sessionStorage.getItem(seenKey(playerId, data.lastSeenAt))) return; } catch { /* private mode */ }
    setOpen(true);
  }, [playerId, data]);

  const close = () => {
    setOpen(false);
    if (!playerId || marked.current) return;
    marked.current = true;
    try { sessionStorage.setItem(seenKey(playerId, data?.lastSeenAt ?? null), "1"); } catch { /* private mode */ }
    void markWelcomeSeen(playerId).catch(() => undefined);
    // Reading the report acknowledges exactly the subplot events it listed; later ones stay unread.
    void acknowledgeWarNotices(playerId, (data?.briefing.subplotWar ?? []).map((v) => v.id))
      .then(() => queryClient.invalidateQueries({ queryKey: warNoticesKey(playerId) }))
      .catch(() => undefined);
  };

  if (!data) return null;
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto border-cyan-300/20 bg-slate-950/95 p-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 sm:p-5">
        <DialogTitle className="sr-only">{welcomeTitle(data.briefing)}</DialogTitle>
        <DialogDescription className="sr-only">Your Commander's report on what changed while you were away.</DialogDescription>
        <WelcomeBackView briefing={data.briefing} onClose={close} onAction={(a) => { close(); onAction(a); }} />
      </DialogContent>
    </Dialog>
  );
}
