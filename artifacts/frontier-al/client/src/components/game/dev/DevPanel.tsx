/**
 * Development control panel. It only appears when the server has registered the
 * development endpoints, which it does for a local database and local chain and
 * never in production.
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Wrench, X } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { setAuthToken } from "@/lib/authToken";
import { ALPHA_MODE, startDevSession } from "@/lib/devSession";
import { clearFaction } from "@/lib/factions";
import { errorText } from "@/hooks/useTerritory";
import { territoryUi } from "@/lib/territoryUi";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface DevState {
  accounts: { key: string; name: string; address: string; playerId: string; algo: number | null; plots: number; faction: string | null }[];
  adminAddress: string;
}

export function useDevTools() {
  return useQuery<DevState>({
    queryKey: ["dev-tools"],
    queryFn: async () => (await apiRequest("GET", "/api/dev/tools/state")).json(),
    // The alpha server never has these endpoints.
    enabled: !ALPHA_MODE,
    staleTime: 10_000,
  });
}

const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-4)}`;

export function DevPanel({ playerId }: { playerId: string | undefined }) {
  const state = useDevTools();
  const [result, setResult] = useState("");
  const [confirm, setConfirm] = useState("");

  const run = useMutation({
    mutationFn: async ({ method = "POST", path, body }: { method?: string; path: string; body?: unknown }) =>
      (await apiRequest(method, `/api/dev/tools/${path}`, body)).json(),
    onSuccess: (data, { path }) => {
      setResult(`${path}: ${JSON.stringify(data, null, 2)}`);
      void queryClient.invalidateQueries();
    },
    onError: (error) => setResult(errorText(error)),
  });

  const switchTo = async (account: string) => {
    try {
      const { token, address } = await (await apiRequest("POST", "/api/dev/tools/login", { account })).json();
      setAuthToken(token);
      startDevSession(address);
      // The faction belongs to the player being switched to, not to this browser.
      clearFaction();
      window.location.reload();
    } catch (error) {
      setResult(errorText(error));
    }
  };

  const action = (label: string, path: string, body?: unknown, method?: string) => (
    <Button
      size="sm"
      variant="outline"
      className="h-8 text-[11px]"
      disabled={run.isPending}
      onClick={() => run.mutate({ path, body, method })}
      data-testid={`dev-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
    >
      {label}
    </Button>
  );

  return createPortal(
    <section
      className="fixed inset-x-0 bottom-[var(--nav-h)] top-[var(--top-h)] z-[59] flex flex-col border border-amber-500/40 bg-card/95 backdrop-blur-md md:inset-x-auto md:bottom-4 md:right-4 md:top-16 md:w-[24rem] md:rounded-2xl md:shadow-2xl"
      data-testid="dev-panel"
      aria-label="Development controls"
    >
      <header className="flex items-center gap-2 border-b border-amber-500/30 px-4 py-3">
        <Wrench className="h-4 w-4 text-amber-400" />
        <h2 className="flex-1 font-display text-sm font-semibold uppercase tracking-wider text-amber-300">
          Local development
        </h2>
        <button onClick={territoryUi.closeDev} aria-label="Close development controls" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/50">
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs">
        <p className="text-[11px] text-muted-foreground">Local chain and database only. Nothing here has any real value.</p>

        <div className="space-y-1.5">
          <p className="font-display text-[10px] uppercase tracking-wider text-muted-foreground">Test players</p>
          {state.data?.accounts.map((a) => (
            <div key={a.key} className={cn("flex items-center gap-2 rounded-md border p-2", a.playerId === playerId ? "border-amber-400/70" : "border-border/60")}>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {a.name} {a.playerId === playerId && <span className="text-amber-300">(you)</span>}
                </p>
                <p className="font-mono text-[10px] text-muted-foreground">
                  {short(a.address)} · {a.algo?.toFixed(2) ?? "?"} local ALGO · {a.plots} plots
                </p>
              </div>
              {a.playerId !== playerId && (
                <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => switchTo(a.key)} data-testid={`dev-switch-${a.key}`}>
                  Switch
                </Button>
              )}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {action("Grant 500 resources", "grant", { playerId, amount: 500 })}
          {action("Advance 10 min", "advance", { minutes: 10 })}
          {action("Advance 2 hours", "advance", { minutes: 120 })}
          {action("Finish construction", "finish-construction", { playerId })}
          {action("Enemy moves nearby", "enemy", { playerId })}
          {action("Enemy attacks me", "enemy", { playerId, attack: true })}
          {action("Check my NFTs on-chain", `nfts?playerId=${playerId}`, undefined, "GET")}
          {action("Show transactions", "transactions", undefined, "GET")}
          {action("Reconcile purchases", "reconcile")}
        </div>

        {result && (
          <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md border border-border/60 bg-black/40 p-2 font-mono text-[10px]" data-testid="dev-result">
            {result}
          </pre>
        )}

        <div className="rounded-md border border-destructive/50 p-2">
          <p className="font-semibold text-destructive">Reset the test world</p>
          <p className="mb-1.5 text-[11px] text-muted-foreground">
            Deletes every player, territory, building and message in the local database. Type RESET to confirm.
          </p>
          <div className="flex gap-1.5">
            <input
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="min-w-0 flex-1 rounded border border-border bg-transparent px-2 font-mono text-[11px]"
              aria-label="Type RESET to confirm"
              data-testid="dev-reset-confirm"
            />
            <Button
              size="sm"
              variant="destructive"
              className="h-8 text-[11px]"
              disabled={confirm !== "RESET" || run.isPending}
              onClick={() => {
                run.mutate({ path: "reset", body: { confirm } });
                setConfirm("");
              }}
              data-testid="dev-reset"
            >
              Reset world
            </Button>
          </div>
        </div>
      </div>
    </section>,
    document.body,
  );
}
