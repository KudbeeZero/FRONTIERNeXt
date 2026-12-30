import { HelpDialog } from "./HelpDialog";
import { Menu, FlaskConical, Zap, Flag, LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetTrigger, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { WalletConnect } from "./WalletConnect";
import { DisplayMenu } from "./DisplayMenu";
import { SoundSettings } from "./SoundSettings";
import { useDevMode } from "@/lib/devMode";
import { cn } from "@/lib/utils";
import { APP_VERSION } from "@/lib/version";
import { useNetworkName } from "@/hooks/useNetworkName";
import { ALPHA_MODE } from "@/lib/devSession";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { Link } from "wouter";

const FACTION_BADGE_COLORS: Record<string, string> = {
  "NEXUS-7":  "border-blue-500/40 text-blue-400 bg-blue-500/10",
  "KRONOS":   "border-green-500/40 text-green-400 bg-green-500/10",
  "VANGUARD": "border-red-500/40 text-red-400 bg-red-500/10",
  "SPECTRE":  "border-yellow-500/40 text-yellow-400 bg-yellow-500/10",
};

/** Where the activity log puts its button. */
export const ACTIVITY_SLOT = "topbar-activity";

interface TopBarProps {
  isConnected: boolean;
  className?: string;
  mobileMenuContent?: React.ReactNode;
  playerFactionId?: string | null;
  /** The resource numbers, in the middle of the bar. */
  resources?: React.ReactNode;
  /** Desktop dashboard toggle — when provided, shows a grid button in the bar. */
  dashboardOn?: boolean;
  onToggleDashboard?: () => void;
  /** Total unclaimed ASCEND across owned land; when > 0 a Claim button appears. */
  claimableAscend?: number;
  onClaimAscend?: () => void;
  isClaimingAscend?: boolean;
}

export function TopBar({ isConnected, className, mobileMenuContent, resources, playerFactionId, dashboardOn, onToggleDashboard, claimableAscend, onClaimAscend, isClaimingAscend }: TopBarProps) {
  const networkLabel = useNetworkName().toUpperCase();
  const devMode = useDevMode();

  return (
    <header
      className={cn(
        "sticky top-0 z-40 flex items-center justify-between gap-2 px-3 py-2 xl:gap-4 xl:px-4",
        // A phone puts the resources on a row of their own, so no number ever runs into another.
        "max-md:flex-wrap max-md:gap-y-1 max-md:px-2 max-md:pb-1 max-md:pt-[calc(0.25rem+env(safe-area-inset-top,0px))]",
        "bg-slate-950/85 backdrop-blur-lg",
        "border-b border-blue-500/20 shadow-lg shadow-blue-500/5",
        className
      )}
      data-testid="top-bar"
      style={{
        backgroundImage: "radial-gradient(circle at 20% 50%, rgba(30, 80, 180, 0.05) 0%, transparent 50%)",
        backgroundAttachment: "fixed"
      }}
    >
      <div className="flex items-center gap-4 max-md:gap-0">
        {mobileMenuContent && (
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden" data-testid="button-mobile-menu">
                <Menu className="w-5 h-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-80 p-0">
              <VisuallyHidden>
                <SheetTitle>Game Menu</SheetTitle>
                <SheetDescription>Base information and game controls</SheetDescription>
              </VisuallyHidden>
              {mobileMenuContent}
            </SheetContent>
          </Sheet>
        )}

        <div className="flex items-center gap-3">
          {/* A phone needs the room for the resources. */}
          <div className="relative max-sm:hidden">
            <div className="absolute -inset-1 bg-gradient-to-r from-blue-500/20 to-purple-500/20 rounded-md blur-sm opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
            <div className="relative w-10 h-10 rounded-md bg-gradient-to-br from-blue-500/30 to-primary/20 flex items-center justify-center border border-blue-400/40 shadow-lg shadow-blue-500/20">
              <span className="font-display text-xl font-bold bg-gradient-to-br from-blue-300 to-purple-300 bg-clip-text text-transparent">⬡</span>
            </div>
            <div className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-success border-2 border-background animate-pulse" />
          </div>
          <div className="hidden lg:block">
            <h1 className="font-display text-xl font-bold uppercase tracking-wider bg-gradient-to-r from-blue-300 to-purple-300 bg-clip-text text-transparent">FRONTIER</h1>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[10px] py-0 px-1 font-mono border-blue-400/40 text-blue-300/80">
                {networkLabel}
              </Badge>
              <span className="text-[10px] text-blue-200/80 uppercase tracking-wide">V{APP_VERSION}</span>
            </div>
          </div>
        </div>
      </div>

      {resources && <div className="flex min-w-0 justify-center max-md:order-last max-md:w-full">{resources}</div>}

      <div className="flex items-center gap-1 sm:gap-2">
        {onClaimAscend && (claimableAscend ?? 0) > 0 && (
          <Button
            onClick={onClaimAscend}
            disabled={isClaimingAscend}
            size="sm"
            className="h-8 gap-1 bg-primary/20 hover:bg-primary/30 border border-primary/50 text-primary font-mono text-xs font-semibold shadow shadow-primary/20 animate-pulse"
            title="Claim accumulated ASCEND from your land"
            aria-label={`Claim ${claimableAscend} ASCEND`}
            data-testid="button-claim-ascend"
          >
            <Zap className="w-3.5 h-3.5" />
            <span className="min-[1536px]:hidden" aria-hidden>{isClaimingAscend ? "…" : claimableAscend}</span>
            <span className="max-[1535px]:hidden">{isClaimingAscend ? "Claiming…" : `Claim ${claimableAscend} ASCEND`}</span>
          </Button>
        )}

        <SoundSettings />
        <DisplayMenu />
        <div id={ACTIVITY_SLOT} />

        {onToggleDashboard && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleDashboard}
            className={cn("hidden lg:flex", dashboardOn && "text-primary bg-primary/15")}
            title={dashboardOn ? "Switch to classic layout" : "Switch to widget dashboard"}
            aria-pressed={dashboardOn}
            data-testid="button-dashboard-toggle"
          >
            <LayoutGrid className="w-5 h-5" />
          </Button>
        )}

        {!ALPHA_MODE && (devMode || networkLabel !== "LOCALNET") && <Link href="/testnet">
          <div
            className="hidden sm:inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 hover:bg-accent hover:text-accent-foreground h-10 w-10 relative cursor-pointer"
            title="Testnet Guide"
            data-testid="button-testnet-guide"
          >
            <FlaskConical className="w-5 h-5" />
            <span className={cn(
              "absolute top-1 right-1 w-2 h-2 rounded-full",
              isConnected ? "bg-green-400 animate-pulse" : "bg-red-400",
            )} />
          </div>
        </Link>}
        <HelpDialog />

        {playerFactionId && (
          <Badge
            variant="outline"
            className={cn(
              "hidden xl:flex items-center gap-1 text-[10px] font-mono uppercase tracking-wide border",
              FACTION_BADGE_COLORS[playerFactionId] ?? "border-border text-muted-foreground"
            )}
            data-testid="faction-badge"
          >
            <Flag className="w-2.5 h-2.5" />
            {playerFactionId}
          </Badge>
        )}

        <WalletConnect />
      </div>
    </header>
  );
}
