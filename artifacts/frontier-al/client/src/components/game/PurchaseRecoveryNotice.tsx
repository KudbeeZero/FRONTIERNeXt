import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { dismissRecovery, officerTierOf, recoveryEntries, runPaidPurchase, type RecoveryEntry, type ReviewItem } from "@/lib/purchaseRecovery";

const TEXT: Record<RecoveryEntry["status"], { title: string; body: string }> = {
  unfinished: { title: "Land not claimed yet", body: "Your payment is saved on this device. Finishing does not charge you again." },
  review: { title: "Paid, under manual review", body: "This plot could not be granted. Do not pay again. Give support this reference." },
  refunded: { title: "Payment refunded", body: "The refund is confirmed on the chain." },
  closed: { title: "Review closed", body: "No refund was recorded. Contact support with this reference if you disagree." },
};

interface RecoveryListProps {
  entries: RecoveryEntry[];
  onFinish: (entry: RecoveryEntry) => void;
  onDismiss: (entry: RecoveryEntry) => void;
  onCopy: (entry: RecoveryEntry) => void;
}

export function RecoveryList({ entries, onFinish, onDismiss, onCopy }: RecoveryListProps) {
  if (!entries.length) return null;
  return (
    <div role="status" className="fixed left-1/2 top-[var(--top-h)] z-[60] max-h-[40vh] w-[min(26rem,calc(100vw-1rem))] -translate-x-1/2 space-y-2 overflow-y-auto">
      {entries.map((entry) => (
        <div key={entry.txId} className="rounded-md border border-amber-500/60 bg-background/95 p-3 text-sm shadow-lg">
          <div className="font-semibold text-amber-400">
            {entry.status === "unfinished" && officerTierOf(entry.parcelId) ? "Officer not minted yet" : TEXT[entry.status].title} · {entry.amount} ALGO
          </div>
          <p className="text-muted-foreground">{TEXT[entry.status].body}</p>
          <p className="mt-1 break-all font-mono text-xs select-all">{entry.txId}</p>
          {entry.status === "refunded" && entry.refundTxId && <p className="break-all font-mono text-xs select-all">Refund: {entry.refundTxId}</p>}
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="outline" onClick={() => onCopy(entry)}>Copy reference</Button>
            {entry.status === "unfinished" && <Button size="sm" onClick={() => onFinish(entry)}>Finish without paying</Button>}
            {(entry.status === "refunded" || entry.status === "closed") && <Button size="sm" variant="ghost" onClick={() => onDismiss(entry)}>Dismiss</Button>}
          </div>
        </div>
      ))}
    </div>
  );
}

export const recoveryQueryKey = (playerId: string) => [`/api/purchase-recovery?playerId=${encodeURIComponent(playerId)}`] as const;

/** Payments that are confirmed or may be, with no plot yet. Survives a reload: the device keeps one list, the server another. */
export function PurchaseRecoveryNotice({ playerId, busy, onGranted }: { playerId: string; busy: boolean; onGranted: () => void }) {
  const { toast } = useToast();
  const [, setDismissals] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const { data } = useQuery<{ items: ReviewItem[] }>({
    queryKey: recoveryQueryKey(playerId),
    refetchInterval: (query) => (query.state.data?.items.some((i) => i.state === "recovery_required") ? 60_000 : false),
  });
  // While a purchase is running, its payment is not "unfinished".
  const entries = recoveryEntries(playerId, data?.items ?? []).filter((e) => !(e.status === "unfinished" && (busy || finishing)));

  const finish = async ({ pending }: RecoveryEntry) => {
    if (!pending) return;
    setFinishing(true);
    try {
      const outcome = await runPaidPurchase({
        ...pending,
        pay: async () => null,
        claim: (algoPaymentTxId) => {
          const tier = officerTierOf(pending.parcelId);
          return tier
            ? apiRequest("POST", "/api/actions/mint-avatar", { playerId, tier, algoPaymentTxId })
            : apiRequest("POST", "/api/actions/purchase", { playerId, parcelId: pending.parcelId, algoPaymentTxId });
        },
        confirmDiscard: (p) => window.confirm(`An earlier payment (TX ${p.txId}) was never confirmed. Clear it only if your wallet shows it did not go through. Clear it?`),
      });
      if (outcome) toast({ title: outcome.title, description: outcome.description, variant: outcome.phase === "owned" ? "default" : "destructive" });
      if (outcome?.phase === "owned") onGranted();
    } finally {
      setFinishing(false);
      queryClient.invalidateQueries({ queryKey: recoveryQueryKey(playerId) });
    }
  };

  return (
    <RecoveryList
      entries={entries}
      onFinish={finish}
      onDismiss={(entry) => { dismissRecovery(playerId, entry); setDismissals((n) => n + 1); }}
      onCopy={(entry) => navigator.clipboard.writeText(entry.txId).then(
        () => toast({ title: "Reference copied" }),
        () => toast({ title: "Could not copy", description: "Select the reference and copy it by hand.", variant: "destructive" }),
      )}
    />
  );
}
