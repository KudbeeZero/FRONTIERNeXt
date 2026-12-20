import { HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { RAIL_TABS } from "@/lib/railTabs";

/** Body of the Help popup — separate so it can be rendered without the dialog. */
export function HelpContent() {
  return (
    <div className="space-y-4 text-sm">
      <section>
        <h3 className="font-display text-xs font-bold uppercase tracking-wide text-primary">The globe</h3>
        <ul className="mt-1 list-disc pl-4 text-muted-foreground">
          <li>Drag to rotate, scroll to zoom.</li>
          <li>Click a hex plot to see its details or buy it.</li>
        </ul>
      </section>
      <section>
        <h3 className="font-display text-xs font-bold uppercase tracking-wide text-primary">Side panel</h3>
        <dl className="mt-1 grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1">
          {RAIL_TABS.map((t) => (
            <div key={t.id} className="contents">
              <dt className="font-semibold">{t.label}</dt>
              <dd className="text-muted-foreground">{t.help}</dd>
            </div>
          ))}
        </dl>
      </section>
      <a href="/info/gameplay" target="_blank" rel="noreferrer" className="inline-block text-primary underline">
        Full gameplay guide
      </a>
      <a href="/admin" target="_blank" rel="noreferrer" className="block text-xs text-muted-foreground underline">
        Operator dashboard (needs the admin key)
      </a>
    </div>
  );
}

export function HelpDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" className="hidden sm:flex" aria-label="Help" title="Help" data-testid="button-help">
          <HelpCircle className="w-5 h-5" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto" data-testid="help-dialog">
        <DialogHeader>
          <DialogTitle>How to play</DialogTitle>
          <DialogDescription>The basics of the Frontier screen.</DialogDescription>
        </DialogHeader>
        <HelpContent />
      </DialogContent>
    </Dialog>
  );
}
