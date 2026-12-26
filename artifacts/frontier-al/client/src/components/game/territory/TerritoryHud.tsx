/**
 * The buttons that open the territory, commander and development windows, and
 * the one place a commander's suggested action turns into a game request.
 */
import { useEffect, useState, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import { Factory, TerminalSquare, Wrench, Zap } from "lucide-react";
import type { CommanderAction } from "@shared/commander";
import { errorText, useTerritory, useTerritoryActions } from "@/hooks/useTerritory";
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

// Developer inspector: only in a build made with the flag. A server without the observer answers 404 and it stays hidden.
const ContinuumInspector = import.meta.env.VITE_CONTINUUM_INSPECTOR === "true" ? lazy(() => import("../inspector/ContinuumInspector")) : null;

interface Props {
  playerId: string | undefined;
  selected: { id: string; plotId: number; ownerId: string | null } | null;
  onShowOnMap: (parcelId: string) => void;
  onPlanAttack: (parcelId: string) => void;
}

export function TerritoryHud({ playerId, selected, onShowOnMap, onPlanAttack }: Props) {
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
  const { claimStarter, build, collect } = useTerritoryActions(playerId);
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const [quickOpen, setQuickOpen] = useState(false);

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
          className="fixed bottom-36 right-3 z-[49] flex flex-col items-end gap-2 md:bottom-4 md:left-1/2 md:right-auto md:-translate-x-1/2 md:flex-row"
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
            label="Commander"
            active={ui.terminal}
            onClick={() => (ui.terminal ? territoryUi.closeTerminal() : territoryUi.openTerminal())}
            testid="hud-commander"
          >
            <TerminalSquare className="h-4 w-4" />
          </HudButton>
          {dev.data && (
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
      {ui.dev && dev.data && <DevPanel playerId={playerId} />}
      {ContinuumInspector && (
        <Suspense fallback={null}>
          <ContinuumInspector overview={overview} selectedParcelId={ui.base?.parcelId ?? selected?.id ?? null} />
        </Suspense>
      )}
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
        "flex h-10 items-center gap-1.5 rounded-full border bg-card/95 px-3 font-display text-[11px] uppercase tracking-wider shadow-lg backdrop-blur",
        active ? "border-cyan-400 text-cyan-200" : "border-border text-foreground hover:border-cyan-500/60",
        attention && "animate-pulse border-amber-400 text-amber-300",
      )}
    >
      {children}
      {label}
    </button>
  );
}
