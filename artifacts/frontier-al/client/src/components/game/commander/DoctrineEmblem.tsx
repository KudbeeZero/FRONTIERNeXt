/** Each doctrine's own mark: a hexagonal seal in its colour. */
import { DraftingCompass, Eye, Handshake, Shield, Swords, type LucideIcon } from "lucide-react";
import type { Archetype } from "@shared/commanderGenesisCatalog";
import { DOCTRINES } from "@shared/doctrines";
import { cn } from "@/lib/utils";

const ICON: Record<Archetype, LucideIcon> = { sentinel: Shield, phantom: Eye, reaper: Swords, architect: DraftingCompass, diplomat: Handshake };

export function DoctrineEmblem({ id, className }: { id: Archetype; className?: string }) {
  const Icon = ICON[id];
  const { accent } = DOCTRINES[id];
  return (
    <span aria-hidden className={cn("relative inline-grid h-10 w-10 shrink-0 place-items-center", className)} style={{ color: accent }}>
      <svg viewBox="0 0 48 48" className="absolute inset-0 h-full w-full">
        <polygon points="24,2 43,13 43,35 24,46 5,35 5,13" fill="#020617" fillOpacity="0.85" stroke="currentColor" strokeWidth="2" />
        <polygon points="24,7 38.5,15.5 38.5,32.5 24,41 9.5,32.5 9.5,15.5" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeOpacity="0.4" />
      </svg>
      <Icon className="relative h-[46%] w-[46%]" strokeWidth={2.2} />
    </span>
  );
}
