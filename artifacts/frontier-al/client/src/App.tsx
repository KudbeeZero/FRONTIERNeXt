import type { ReactNode } from "react";
import { AlphaGate } from "@/components/alpha/AlphaGate";
import { ALPHA_MODE } from "@/lib/devSession";
import { closedInAlpha } from "@/lib/alpha";
import { Suspense, useMemo } from "react";
import { lazyPart } from "@/lib/missingPart";
import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import { WalletProvider as UseWalletProvider } from "@txnlab/use-wallet-react";
import { WalletProvider, shouldAutoAuthenticateForPath } from "@/contexts/WalletContext";
import { createWalletManager } from "@/lib/walletManager";
import { VoiceSubtitles } from "@/components/game/VoiceSubtitles";
import NotFound from "@/pages/not-found";
import GamePage from "@/pages/game";
import TestnetPage from "@/pages/testnet";
// "/" now mounts the game directly (owner directive 2026-07-07: skip the
// marketing landing page, drop straight into the globe). The old landing page
// is kept, just moved to "/landing" rather than deleted — not linked from the
// primary nav for now, easy to restore as the default later if wanted.
import LandingPage from "@/pages/landing";
import LandingGameplay from "@/pages/landing-gameplay";
import LandingFeatures from "@/pages/landing-features";
import LandingUpdates from "@/pages/landing-updates";
import PrivacyPolicy from "@/pages/privacy-policy";
import BattlesPage from "@/pages/battles";
import ArmoryPage from "@/pages/armory";
import UniversityPage from "@/pages/university";
import BattlePlannerPage from "@/pages/battle-planner";
// Lazy-loaded so the dashboard's chart library (recharts) is code-split out of
// the main bundle and only fetched when an operator opens /admin.
const AdminDashboard = lazyPart(() => import("@/pages/admin"));
const LandingEconomics = lazyPart(() => import("@/pages/landing-economics"));
// Every piece and effect of the game to listen to. No account, no wallet, no game data.
// The pages below are not part of the private alpha: its build leaves their code out as well.
const IN_ALPHA = import.meta.env.VITE_ALPHA_MODE === "true";
const VoicesPage = IN_ALPHA ? NotFound : lazyPart(() => import("@/pages/voices"));
const SoundtrackPage = lazyPart(() => import("@/pages/soundtrack"));
// Internal Mission Control dashboard — informational only, no wallet/chain.
const MissionControl = IN_ALPHA ? NotFound : lazyPart(() => import("@/pages/MissionControl"));
// Continuum Lab (local developer page, off unless the server enables it). No wallet, no HUD.
const ContinuumLab = IN_ALPHA ? NotFound : lazyPart(() => import("@/components/lab/continuum/TerritoryLabPage"));

/** In the private alpha nothing but the administration page loads before a tester is signed in. */
function Door({ open, children }: { open: boolean; children: ReactNode }) { return open ? <>{children}</> : <AlphaGate>{children}</AlphaGate>; }

function App() {
  const [location] = useLocation();
  // Constructed here (during render) rather than at module scope so a
  // connector-init failure on some mobile browser/webview is a normal React
  // render error the root <ErrorBoundary> in main.tsx can catch and show a
  // real message for, instead of a module-evaluation throw that blanks the
  // whole app before React even mounts. See createWalletManager's doc comment.
  const walletManager = useMemo(() => createWalletManager(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider>
          <Toaster />
          <VoiceSubtitles />
          <Door open={!ALPHA_MODE || location === "/admin"}>
          <UseWalletProvider manager={walletManager}>
            <Switch>
              {ALPHA_MODE && closedInAlpha(location) && <Route><NotFound /></Route>}
              {/* /university and /admin deliberately mount with NO wallet
                  context — neither touches chain/funds (see roadmap M2-3 /
                  U1 audit note). Kept outside the shared provider below. */}
              <Route path="/university">
                <UniversityPage />
              </Route>
              <Route path="/mission-control">
                <Suspense fallback={null}>
                  <MissionControl />
                </Suspense>
              </Route>
              <Route path="/soundtrack">
                <Suspense fallback={null}>
                  <SoundtrackPage />
                </Suspense>
              </Route>
              <Route path="/voices">
                <Suspense fallback={null}>
                  <VoicesPage />
                </Suspense>
              </Route>
              <Route path="/lab/continuum">
                <Suspense fallback={null}>
                  <ContinuumLab />
                </Suspense>
              </Route>
              <Route path="/admin">
                <Suspense fallback={null}>
                  <AdminDashboard />
                </Suspense>
              </Route>
              <Route>
                {/* ONE shared WalletProvider instance for every other route.
                    Previously each <Route> mounted its own <WalletProvider>,
                    so a client-side nav between routes (no full page reload)
                    unmounted and remounted it — resetting its per-instance
                    auto-auth tracking and re-arming a duplicate signature
                    prompt for an address already authenticated on the
                    previous mount (audit finding P1). One persistent instance
                    here means navigating between these routes never remounts
                    it; autoAuth is derived from the current path instead of
                    being a static per-route prop. */}
                <WalletProvider autoAuth={shouldAutoAuthenticateForPath(location)}>
                  <Switch>
                    <Route path="/game">
                      <GamePage />
                    </Route>
                    <Route path="/">
                      <GamePage />
                    </Route>
                    <Route path="/landing">
                      <LandingPage />
                    </Route>
                    <Route path="/info/economics">
                      <Suspense fallback={null}><LandingEconomics /></Suspense>
                    </Route>
                    <Route path="/info/gameplay">
                      <LandingGameplay />
                    </Route>
                    <Route path="/info/features">
                      <LandingFeatures />
                    </Route>
                    <Route path="/info/updates">
                      <LandingUpdates />
                    </Route>
                    <Route path="/testnet">
                      <TestnetPage />
                    </Route>
                    <Route path="/battles">
                      <BattlesPage />
                    </Route>
                    <Route path="/battle-planner">
                      <BattlePlannerPage />
                    </Route>
                    <Route path="/armory">
                      <ArmoryPage />
                    </Route>
                    <Route path="/privacy-policy">
                      <PrivacyPolicy />
                    </Route>
                    <Route>
                      <NotFound />
                    </Route>
                  </Switch>
                </WalletProvider>
              </Route>
            </Switch>
          </UseWalletProvider>
          </Door>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
