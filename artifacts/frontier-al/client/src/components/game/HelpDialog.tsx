import { HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ALPHA_MODE } from "@/lib/devSession";
import { openCampaign, openGuide } from "@/lib/guide";
import { RAIL_GROUPS, RAIL_TABS } from "@/lib/railTabs";

/** Body of the Help popup — separate so it can be rendered without the dialog. */
export function HelpContent() {
  return (
    <div className="space-y-4 text-sm">
      <section>
        <h3 className="font-display text-xs font-bold uppercase tracking-wide text-primary">The globe</h3>
        <ul className="mt-1 list-disc pl-4 text-muted-foreground">
          <li>Drag to rotate, scroll to zoom.</li>
          <li>Click a hex plot to see its details. Your first plot is free.</li>
        </ul>
      </section>
      <section>
        <h3 className="font-display text-xs font-bold uppercase tracking-wide text-primary">Menu on the right</h3>
        <dl className="mt-1 grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1">
          {RAIL_GROUPS.map((g) => (
            <div key={g.id} className="contents">
              <dt className="font-semibold">{g.label}</dt>
              <dd className="text-muted-foreground">
                {g.help}
                {g.tabs.length > 1 && ` Inside: ${g.tabs.map((id) => RAIL_TABS.find((t) => t.id === id)?.label).join(", ")}.`}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      {!ALPHA_MODE && <a href="/info/gameplay" target="_blank" rel="noreferrer" className="inline-block text-primary underline">
        Full gameplay guide
      </a>}
      {!ALPHA_MODE && <a href="/admin" target="_blank" rel="noreferrer" className="block text-xs text-muted-foreground underline">
        Operator dashboard (needs the admin key)
      </a>}
    </div>
  );
}

export function HelpDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Help" title="Help" data-testid="button-help">
          <HelpCircle className="w-5 h-5" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto" data-testid="help-dialog">
        <DialogHeader>
          <DialogTitle>How to play</DialogTitle>
          <DialogDescription>The basics of the Frontier screen.</DialogDescription>
        </DialogHeader>
        <section className="space-y-2 rounded-lg border border-amber-300/40 bg-amber-300/5 p-3 text-sm">
          <h3 className="font-semibold">First campaign guide</h3>
          <p className="text-muted-foreground">One objective at a time, from your first plot to your next plan.</p>
          <div className="flex flex-wrap gap-2">
            <DialogClose asChild><Button size="sm" onClick={() => openGuide()} data-testid="help-guide-open">Continue the guide</Button></DialogClose>
            <DialogClose asChild><Button size="sm" variant="outline" onClick={() => openGuide(true)} data-testid="help-guide-restart">Read it from the start</Button></DialogClose>
            <DialogClose asChild><Button size="sm" variant="outline" onClick={openCampaign} data-testid="help-campaign-open">Campaign objectives</Button></DialogClose>
          </div>
        </section>
        <HelpContent />
      </DialogContent>
    </Dialog>
  );
}
