/**
 * The buttons that open the territory, commander and development windows, and
 * the one place a commander's suggested action turns into a game request.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Factory, MessageSquareText, Wrench, Zap } from "lucide-react";
import type { CommanderAction } from "@shared/commander";
import { errorText, refreshTerritory, useTerritory, useTerritoryActions } from "@/hooks/useTerritory";
import { useDevMode } from "@/lib/devMode";
import { serverNow } from "@/lib/serverClock";
import { collectSummary } from "@/lib/collectSummary";
import { territoryUi, useTerritoryUi } from "@/lib/territoryUi";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { TacticalTerminal } from "../TacticalTerminal";
import { QuickCommand } from "../commander/QuickCommand";
import { WelcomeBackBriefing } from "../commander/WelcomeBackBriefing";
import { DevPanel, useDevTools } from "../dev/DevPanel";
import { TerritoryPanel } from "./TerritoryPanel";

interface Props {
  playerId: string | undefined;
  selected: { id: string; plotId: number; ownerId: string | null } | null;
  onShowOnMap: (parcelId: string) => void;
  onPlanAttack: (parcelId: string) => void;
  /** A place is open over the planet: the buttons step aside. */
  quiet?: boolean;
}

export function TerritoryHud({ playerId, selected, onShowOnMap, onPlanAttack, quiet = false }: Props) {
  const ui = useTerritoryUi();
  const overview = useTerritory(playerId).data;

  // Escape closes the Commander terminal (it had no keyboard dismissal). Another handler that already
  // consumed Escape (a dialog, a menu) wins, so this never closes the terminal underneath an open dialog.
  useEffect(() => {
    if (!ui.terminal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) territoryUi.closeTerminal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ui.terminal]);
  const dev = useDevTools();
  const devMode = useDevMode();
  const { claimStarter, build, collect } = useTerritoryActions(playerId);
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const [quickOpen, setQuickOpen] = useState(false);

  // The moment a building is due, ask again: the planet and the guide then show it finished without waiting for the next poll.
  const due = Math.min(...(overview?.territories ?? []).map((t) => t.base.construction?.completesAt ?? Infinity));
  useEffect(() => {
    if (!Number.isFinite(due)) return;
    const timer = setTimeout(refreshTerritory, Math.max(250, due - serverNow() + 250));
    return () => clearTimeout(timer);
  }, [due]);

  if (!playerId) return null;

  const needsStart = !!overview && overview.territories.length === 0;

  const showOnMap = (parcelId: string) => {
    // A full-screen window would hide the plot being shown.
    if (isMobile) {
      territoryUi.closeBase();
      territoryUi.closeTerminal();
    }
    onShowOnMap(parcelId);
  };

  const onCommanderAction = async (action: Exclude<CommanderAction, { kind: "ask" }>) => {
    try {
      switch (action.kind) {
        case "claim_starter": {
          const claimed = await claimStarter.mutateAsync(action.parcelId);
          toast({ title: "Territory claimed", description: `Plot #${claimed.plotId} is yours.` });
          onShowOnMap(claimed.parcelId);
          break;
        }
        case "build":
          await build.mutateAsync({ parcelId: action.parcelId, building: action.building, targetLevel: action.level });
          toast({ title: "Construction started", description: action.label });
          break;
        case "collect": {
          const { moved, rewards } = await collect.mutateAsync(action.parcelId);
          toast(collectSummary(moved, rewards));
          break;
        }
        case "open_base":
          territoryUi.openBase(action.parcelId);
          break;
        case "view_defenses":
          // The territory's base, opened at its defences.
          territoryUi.openBase(action.parcelId, "defenses");
          break;
        case "review_resources":
          // The player's stores, in their first base.
          territoryUi.openBase(null, "resources");
          break;
        case "focus":
          showOnMap(action.parcelId);
          break;
        case "plan_attack":
          territoryUi.closeTerminal();
          onPlanAttack(action.parcelId);
          break;
      }
    } catch (error) {
      toast({ title: "Not done", description: errorText(error), variant: "destructive" });
    }
  };

  return (
    <>
      {createPortal(
        <nav
          className={cn(
            "fixed bottom-36 right-3 z-[49] flex flex-col items-end gap-2 md:bottom-4 md:left-1/2 md:right-auto md:-translate-x-1/2 md:flex-row md:gap-1.5 lg:-ml-4 xl:gap-2",
            // On a narrower or zoomed window the open base would cover "Quick": start beside it, as icons only.
            quiet && "hidden",
            (ui.base || ui.terminal) && "md:left-[28rem] md:translate-x-0 xl:left-1/2 xl:-translate-x-1/2 md:max-xl:[&_[data-label]]:sr-only",
          )}
          aria-label="Territory and command"
        >
          <HudButton label="Quick" active={quickOpen} onClick={() => setQuickOpen((o) => !o)} testid="hud-quick">
            <Zap className="h-4 w-4" />
          </HudButton>
          <HudButton
            label={needsStart ? "Start here" : "Base"}
            active={!!ui.base}
            attention={needsStart}
            onClick={() =>
              ui.base
                ? territoryUi.closeBase()
                : territoryUi.openBase(selected && selected.ownerId === playerId ? selected.id : null)
            }
            testid="hud-base"
          >
            <Factory className="h-4 w-4" />
          </HudButton>
          <HudButton
            label="Briefing"
            active={ui.terminal}
            onClick={() => (ui.terminal ? territoryUi.closeTerminal() : territoryUi.openTerminal())}
            testid="hud-commander"
          >
            <MessageSquareText className="h-4 w-4" />
          </HudButton>
          {dev.data && devMode && (
            <HudButton label="Dev" active={ui.dev} onClick={territoryUi.toggleDev} testid="hud-dev">
              <Wrench className="h-4 w-4" />
            </HudButton>
          )}
        </nav>,
        document.body,
      )}

      {ui.base && (
        <TerritoryPanel
          playerId={playerId}
          parcelId={ui.base.parcelId}
          section={ui.base.section}
          request={ui.base.request}
          selectedUnclaimed={selected && !selected.ownerId ? selected : null}
          onShowOnMap={showOnMap}
        />
      )}
      {ui.terminal && (
        <TacticalTerminal
          playerId={playerId}
          parcelId={selected?.id ?? null}
          plotId={selected?.plotId ?? null}
          ownerId={selected?.ownerId ?? null}
          onAction={onCommanderAction}
        />
      )}
      <QuickCommand
        playerId={playerId}
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        onRun={(run) => {
          setQuickOpen(false);
          if (run.kind === "open_commander") territoryUi.openTerminal();
          else void onCommanderAction(run.action);
        }}
      />
      <WelcomeBackBriefing playerId={playerId} onAction={(action) => void onCommanderAction(action)} />
      {ui.dev && dev.data && devMode && <DevPanel playerId={playerId} />}
    </>
  );
}

function HudButton({
  label,
  active,
  attention,
  onClick,
  testid,
  children,
}: {
  label: string;
  active: boolean;
  attention?: boolean;
  onClick: () => void;
  testid: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testid}
      aria-pressed={active}
      className={cn(
        "flex h-10 items-center gap-1.5 rounded-full border bg-card/95 px-3 font-display text-[11px] uppercase tracking-wide md:px-2.5 xl:px-3 xl:tracking-wider shadow-lg backdrop-blur",
        active ? "border-cyan-400 text-cyan-200" : "border-border text-foreground hover:border-cyan-500/60",
        attention && "animate-pulse border-amber-400 text-amber-300",
      )}
    >
      {children}
      <span data-label>{label}</span>
    </button>
  );
}
