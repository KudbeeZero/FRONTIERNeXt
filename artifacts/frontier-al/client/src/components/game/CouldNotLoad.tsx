import { RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";

/** A list that could not be read: says so instead of claiming it is empty, and lets the player try again. */
export function CouldNotLoad({ what, busy, onRetry }: { what: string; busy: boolean; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center" data-testid="could-not-load">
      <WifiOff className="h-8 w-8 text-amber-400" aria-hidden />
      <p className="text-sm font-semibold">Could not load {what}</p>
      <p className="max-w-[16rem] text-xs leading-relaxed text-muted-foreground">The server did not answer properly. Nothing of yours has changed.</p>
      <Button variant="outline" size="sm" className="gap-1.5" disabled={busy} onClick={onRetry}>
        <RefreshCw className={busy ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} aria-hidden />{busy ? "Trying…" : "Try again"}
      </Button>
    </div>
  );
}
