/** Around the trading screens on a desktop: what you hold stays in view while you trade. Read only; it changes nothing. */
import type { ReactNode } from "react";
import { TERRITORY_RESOURCES, type Stock } from "@shared/territory";
import { Card, Stat } from "./ui";

export function MarketHall({ stores, ascend, note, children }: { stores: Stock | null; ascend?: number; note: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[14rem_minmax(0,1fr)] text-white max-md:flex max-md:flex-col xl:grid-cols-[19rem_minmax(0,1fr)]" data-testid="market-hall">
      <aside aria-label="What you hold" className="space-y-3 overflow-y-auto border-r border-white/10 p-3 max-md:hidden xl:p-4">
        <Card title="You hold">
          <dl className="space-y-3">
            <Stat label="ASCEND" value={<span className="text-2xl text-amber-100">{ascend === undefined ? "Not known" : ascend.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>} />
            <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-3">
              {TERRITORY_RESOURCES.map((r) => <Stat key={r} label={r[0].toUpperCase() + r.slice(1)} value={stores ? Math.floor(stores[r]).toLocaleString("en-US") : "…"} />)}
            </div>
          </dl>
        </Card>
        <div className="px-1 text-[13px] leading-relaxed text-white/75">{note}</div>
      </aside>
      <p className="border-b border-white/10 px-3 py-1.5 text-xs text-white/75 md:hidden">{note}</p>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
