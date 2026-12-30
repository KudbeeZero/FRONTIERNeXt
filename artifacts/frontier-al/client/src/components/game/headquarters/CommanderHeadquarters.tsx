/** The Command Headquarters on a desktop: overview, officers and doctrine. Academy and Armory are its other two rooms. */
import { useEffect, useState } from "react";
import { Shield } from "lucide-react";
import type { GuideFacts, GoalAction } from "@shared/onboarding";
import type { Archetype } from "@shared/commanderGenesisCatalog";
import { DOCTRINES, DOCTRINE_EFFECT, DOCTRINE_PERMANENT, doctrineLeanings } from "@shared/doctrines";
import type { PersonalCommander } from "@shared/personalCommander";
import type { LeaderboardEntry, Player } from "@shared/schema";
import type { HqSection } from "@/lib/destinations";
import { useOfficers } from "@/hooks/useOfficers";
import { requestCommanderNaming } from "@/lib/personalCommander";
import { serverNow } from "@/lib/serverClock";
import { CommanderGenesisProfile } from "../CommanderGenesisProfile";
import type { CommanderPanelProps } from "../CommanderPanel";
import { CommanderMemoryPanel } from "../commander/CommanderMemoryPanel";
import { CommanderPortrait } from "../commander/CommanderIdentityMark";
import { DoctrineEmblem } from "../commander/DoctrineEmblem";
import { RenameForm } from "../commander/CommandNetworkPanel";
import { Card, Empty, Failed, LINK, PRIMARY, SECONDARY } from "../destination/ui";
import { HqOverview } from "./HqOverview";
import { HqOfficers } from "./HqOfficers";

export interface CommanderHeadquartersProps {
  section: HqSection;
  onSection: (section: HqSection) => void;
  player: Player;
  /** undefined while loading, null when none is named yet. */
  personal: PersonalCommander | null | undefined;
  personalFailed: boolean;
  /** The request was refused for lack of a session: retrying cannot help, signing in can. */
  signedOut?: boolean;
  onRetryPersonal: () => void;
  facts: GuideFacts | null;
  leaderboard: readonly LeaderboardEntry[];
  /** The same handlers and state the phone's Commander screen uses. */
  panel: CommanderPanelProps;
  onGo: (action: GoalAction) => void;
  onOpenBase: (parcelId: string | null) => void;
  onArmory: () => void;
  /** Takes an officer to the War Table. */
  onLeadAttack: (officerId: string) => void;
}

/** The current server time, moving, so countdowns on this screen count. */
export function useServerSecond(): number {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => { const t = setInterval(() => setNow(serverNow()), 1000); return () => clearInterval(t); }, []);
  return now;
}

export function CommanderHeadquarters(props: CommanderHeadquartersProps) {
  const { section, personal } = props;
  const now = useServerSecond();
  // Where officers have careers, their list stands in the commander's place: one portrait column, not two.
  const roster = useOfficers(props.player.id, section === "officers").data, desk = section === "officers" && !!roster?.enabled && roster.officers.length > 0;
  return (
    <div className="flex min-h-0 flex-1 max-md:flex-col max-md:overflow-y-auto" data-testid="commander-headquarters">
      {!desk && <Identity {...props} />}
      <div className="min-w-0 flex-1 overflow-y-auto p-3 max-md:flex-none max-md:overflow-visible lg:p-4" key={section}>
        {props.personalFailed && <div className="mb-3"><Failed onRetry={props.signedOut ? () => window.location.reload() : props.onRetryPersonal}>{props.signedOut ? "Your session ended. Reload to sign in again; nothing is lost." : "Your commander could not be reached. Nothing is lost."}</Failed></div>}
        {section === "overview" && <HqOverview {...props} now={now} />}
        {section === "officers" && <HqOfficers player={props.player} panel={props.panel} now={now} onLeadAttack={props.onLeadAttack} onArmory={props.onArmory} />}
        {section === "doctrine" && <Doctrine player={props.player} personal={personal} />}
      </div>
    </div>
  );
}

/** Always on the left, in every part of the Headquarters: who is in command. */
function Identity({ personal, personalFailed, player, onSection }: CommanderHeadquartersProps) {
  const [renaming, setRenaming] = useState(false);
  const doctrine = personal?.archetype ? DOCTRINES[personal.archetype] : null;
  return (
    <aside aria-label="Commander" data-testid="hq-identity" className="hq-portrait relative w-52 shrink-0 overflow-hidden border-r border-white/10 max-md:h-52 max-md:w-full max-md:border-b max-md:border-r-0 lg:w-60 xl:w-80 2xl:w-[26rem]">
      {personal && (
        <div className="absolute inset-0 [mask-image:linear-gradient(180deg,#000_55%,transparent_92%)]">
          <CommanderPortrait commander={{ id: personal.id, name: personal.name, tier: "sentinel" }} archetype={personal.archetype} featured className="object-[62%_top]" />
        </div>
      )}
      {!personal && <Shield aria-hidden className="absolute left-1/2 top-[22%] h-36 w-36 -translate-x-1/2 text-[color:var(--dest)] opacity-25" strokeWidth={0.75} />}
      <div className="absolute inset-x-0 bottom-0 max-h-full overflow-y-auto bg-gradient-to-t from-slate-950 via-slate-950/95 to-transparent px-4 pb-4 pt-20 max-md:from-slate-950/90 max-md:via-slate-950/60 max-md:pb-2 max-md:pr-[35%] max-md:pt-3 lg:px-5">
        {personal === undefined ? (
          personalFailed ? <p className="text-sm text-white/75">Commander not available right now.</p> : (
            // Stands where the name and doctrine will, so nothing jumps when they arrive.
            <div role="status" aria-busy="true" data-testid="commander-loading" className="space-y-2">
              <p className="text-xs text-white/70">Reaching your commander…</p>
              <div aria-hidden className="h-6 w-4/5 rounded bg-white/10 motion-safe:animate-pulse" />
              <div aria-hidden className="h-4 w-3/5 rounded bg-white/10 motion-safe:animate-pulse" />
              <div aria-hidden className="h-4 w-full rounded bg-white/10 motion-safe:animate-pulse" />
            </div>
          )
        ) : personal === null ? (
          <div className="space-y-3">
            <p className="font-display text-lg font-bold leading-tight">Your commander is waiting for a name</p>
            <p className="text-[13px] leading-relaxed text-white/75">It is free, needs no wallet, and you need one to launch an attack.</p>
            <button type="button" onClick={requestCommanderNaming} className={PRIMARY} data-testid="command-network-name">Name them</button>
          </div>
        ) : (
          <div data-testid="personal-commander-card">
            {doctrine && <DoctrineEmblem id={doctrine.id} className="hq-emblem mb-2 h-12 w-12 xl:h-16 xl:w-16" />}
            <p className="text-xs text-white/70">Commander</p>
            <p className="break-words font-display text-xl font-bold leading-tight xl:text-2xl" data-testid="personal-commander-name">{personal.name}</p>
            {doctrine ? (
              <>
                <p className="mt-1 text-sm font-semibold" style={{ color: doctrine.accent }}>{doctrine.name} · {doctrine.specialization}</p>
                <p className="mt-2 text-[13px] italic leading-snug text-white/85">&ldquo;{doctrine.voice}&rdquo;</p>
              </>
            ) : (
              <button type="button" onClick={() => onSection("doctrine")} className={`${SECONDARY} mr-4 mt-2`} data-testid="hq-choose-doctrine">Choose a doctrine</button>
            )}
            {renaming
              ? <RenameForm playerId={player.id} commander={personal} onDone={() => setRenaming(false)} />
              : <button type="button" onClick={() => setRenaming(true)} className={`${LINK} mt-2 block`}>Rename</button>}
          </div>
        )}
      </div>
    </aside>
  );
}

function Doctrine({ player, personal }: { player: Player; personal: PersonalCommander | null | undefined }) {
  if (personal === undefined) return <p role="status" className="text-[13px] text-white/75">Reaching your commander…</p>;
  if (!personal) return <Empty action={<button type="button" onClick={requestCommanderNaming} className={PRIMARY}>Name them</button>}>A doctrine belongs to a commander. Name yours first.</Empty>;
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]">
      <div className="space-y-3">
        {personal.archetype && <DoctrineStatement id={personal.archetype} />}
        <CommanderMemoryPanel playerId={player.id} />
      </div>
      <CommanderGenesisProfile personal={personal} playerId={player.id} factionId={player.playerFactionId} />
    </div>
  );
}

function DoctrineStatement({ id }: { id: Archetype }) {
  const d = DOCTRINES[id];
  const { strong, weak } = doctrineLeanings(id);
  return (
    <Card testId="hq-doctrine">
      <div className="flex items-center gap-4">
        <DoctrineEmblem id={id} className="h-20 w-20" />
        <div className="min-w-0">
          <h3 className="font-display text-2xl font-bold" style={{ color: d.accent }}>{d.name}</h3>
          <p className="text-sm text-white/85">{d.specialization}</p>
        </div>
      </div>
      <p className="mt-4 text-base leading-relaxed">{d.summary}</p>
      <dl className="mt-4 grid gap-4 text-[13px] sm:grid-cols-2">
        <div><dt className="text-xs text-white/65">Strong character traits</dt><dd className="mt-0.5 text-emerald-200">{strong.map((t) => t.name).join(", ")}</dd></div>
        <div><dt className="text-xs text-white/65">Weaker traits</dt><dd className="mt-0.5 text-rose-200">{weak.map((t) => t.name).join(", ")}</dd></div>
      </dl>
      <p className="mt-4 border-t border-white/10 pt-3 text-[13px] leading-relaxed text-white/75">{DOCTRINE_EFFECT} {DOCTRINE_PERMANENT}</p>
    </Card>
  );
}
