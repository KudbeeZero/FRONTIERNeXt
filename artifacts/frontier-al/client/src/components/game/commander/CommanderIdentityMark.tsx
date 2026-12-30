import { useQuery } from "@tanstack/react-query";
import type { Archetype } from "@shared/commanderGenesisCatalog";
import { ARCHETYPE_SPECIALIZATIONS } from "@shared/commanderGenesisCatalog";
import type { CommanderAvatar } from "@shared/schema";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { COMMANDER_IMAGES } from "./shared";

import sentinel384 from "@assets/commander-genesis/responsive/commander-sentinel-384.webp";
import sentinel768 from "@assets/commander-genesis/responsive/commander-sentinel-768.webp";
import sentinel1080 from "@assets/commander-genesis/responsive/commander-sentinel-1080.webp";
import phantom384 from "@assets/commander-genesis/responsive/commander-phantom-384.webp";
import phantom768 from "@assets/commander-genesis/responsive/commander-phantom-768.webp";
import phantom1080 from "@assets/commander-genesis/responsive/commander-phantom-1080.webp";
import reaper384 from "@assets/commander-genesis/responsive/commander-reaper-384.webp";
import reaper768 from "@assets/commander-genesis/responsive/commander-reaper-768.webp";
import reaper1080 from "@assets/commander-genesis/responsive/commander-reaper-1080.webp";
import architect384 from "@assets/commander-genesis/responsive/commander-architect-384.webp";
import architect768 from "@assets/commander-genesis/responsive/commander-architect-768.webp";
import architect1080 from "@assets/commander-genesis/responsive/commander-architect-1080.webp";
import diplomat384 from "@assets/commander-genesis/responsive/commander-diplomat-384.webp";
import diplomat768 from "@assets/commander-genesis/responsive/commander-diplomat-768.webp";
import diplomat1080 from "@assets/commander-genesis/responsive/commander-diplomat-1080.webp";

const ARCHETYPE_NAMES: Readonly<Record<Archetype, string>> = {
  sentinel: "Sentinel",
  phantom: "Phantom",
  reaper: "Reaper",
  architect: "Architect",
  diplomat: "Diplomat",
};

const PORTRAITS: Readonly<Record<Archetype, { small: string; medium: string; large: string }>> = {
  sentinel: { small: sentinel384, medium: sentinel768, large: sentinel1080 },
  phantom: { small: phantom384, medium: phantom768, large: phantom1080 },
  reaper: { small: reaper384, medium: reaper768, large: reaper1080 },
  architect: { small: architect384, medium: architect768, large: architect1080 },
  diplomat: { small: diplomat384, medium: diplomat768, large: diplomat1080 },
};

interface GenesisResponse {
  status: "unseeded" | "seeded";
  profile: { archetype: Archetype } | null;
}

export const commanderGenesisQueryKey = (commanderId: string) => ["commander-genesis", commanderId] as const;

export function CommanderPortrait({
  commander,
  archetype,
  featured = false,
  className,
}: {
  commander: Pick<CommanderAvatar, "id" | "name" | "tier">;
  archetype: Archetype | null;
  featured?: boolean;
  className?: string;
}) {
  if (!archetype) {
    // The picture has a white badge edge; drawn a little larger inside its frame, only the figure shows.
    return <span className="block h-full w-full overflow-hidden"><img src={COMMANDER_IMAGES[commander.tier]} alt={`${commander.name} Commander portrait`} loading={featured ? "eager" : "lazy"} decoding="async" className={cn("h-full w-full origin-[50%_24%] scale-[1.6] object-cover object-top", className)} /></span>;
  }
  const portrait = PORTRAITS[archetype];
  return (
    <img
      src={featured ? portrait.medium : portrait.small}
      srcSet={`${portrait.small} 384w, ${portrait.medium} 768w, ${portrait.large} 1080w`}
      sizes={featured ? "(min-width: 1024px) 31vw, (min-width: 640px) 40vw, 45vw" : "(min-width: 1024px) 15vw, (min-width: 640px) 18vw, 25vw"}
      alt={`${ARCHETYPE_NAMES[archetype]} Commander portrait`}
      loading={featured ? "eager" : "lazy"}
      decoding="async"
      className={cn("h-full w-full object-cover object-top", className)}
    />
  );
}

export function CommanderIdentityMark({ commander, equipped = false }: { commander: CommanderAvatar; equipped?: boolean }) {
  const { data } = useQuery<GenesisResponse>({
    queryKey: commanderGenesisQueryKey(commander.id),
    queryFn: async () => (await apiRequest("GET", `/api/commanders/${commander.id}/genesis`)).json(),
    staleTime: 30_000,
    retry: false,
  });
  const archetype = data?.profile?.archetype ?? null;
  const doctrineName = archetype ? ARCHETYPE_NAMES[archetype] : null;
  const specialization = archetype ? ARCHETYPE_SPECIALIZATIONS[archetype] : null;

  return (
    <div className="flex min-w-0 items-center gap-2" data-testid={equipped ? "equipped-commander-identity" : "commander-identity"}>
      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-cyan-300/20 bg-slate-950">
        <CommanderPortrait commander={commander} archetype={archetype} />
      </div>
      <div className="min-w-0">
        <p className="truncate text-[10px] font-semibold text-white/90">{commander.name}</p>
        <p className="truncate text-[9px] text-cyan-100/65">
          {equipped && "Lead Officer · "}
          {doctrineName ? `${doctrineName} · ${specialization}` : `Officer · ${commander.tier}`}
        </p>
      </div>
    </div>
  );
}
