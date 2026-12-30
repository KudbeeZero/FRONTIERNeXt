/** Officers: who serves, who is free, and what each one changes. Every number here is one the server uses in a battle. */
import { ALPHA_MODE } from "@/lib/devSession";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lock, UserPlus } from "lucide-react";
import { COMMANDER_INFO, type CommanderTier, type Player } from "@shared/schema";
import { formatCommanderRecord, type CommanderRecord } from "@/lib/battle/combatRecordFormat";
import { devSessionActive } from "@/lib/devSession";
import { officerViews, type OfficerView } from "@/lib/headquarters";
import { resolveApiUrl } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { CommanderGenesisProfile } from "../CommanderGenesisProfile";
import type { CommanderPanelProps } from "../CommanderPanel";
import { CommanderNftStatus } from "../commander/CommanderNftStatus";
import { COMMANDER_IMAGES } from "../commander/shared";
import { Card, PRIMARY, SECONDARY, Stat } from "../destination/ui";
import { OfficerDesk } from "../officers/OfficerDesk";
import { useOfficers } from "@/hooks/useOfficers";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";
/** The artwork has a white sticker outline; the frame shows only what is inside it. */
const ART = "h-full w-full origin-[50%_30%] scale-[1.75] object-cover object-top";
const ART_FRAME = "block overflow-hidden [mask-image:radial-gradient(ellipse_56%_76%_at_50%_62%,#000_64%,transparent)]";
const TIERS = Object.keys(COMMANDER_INFO) as CommanderTier[];

export function HqOfficers({ player, panel, now, onLeadAttack, onArmory }: { player: Player; panel: CommanderPanelProps; now: number; onLeadAttack: (officerId: string) => void; onArmory: () => void }) {
  const officers = officerViews(player.commanders ?? [], player.commander?.id, now);
  const [picked, setPicked] = useState<string | null>(null);
  const [recruiting, setRecruiting] = useState(officers.length === 0);
  const chosen = officers.find((o) => o.id === picked) ?? officers.find((o) => o.leading) ?? officers[0] ?? null;
  const careers = useOfficers(player.id).data;
  const records = useQuery<CommanderRecord[]>({
    queryKey: ["/api/players", player.id, "commander-stats"],
    queryFn: async () => {
      const r = await fetch(resolveApiUrl(`/api/players/${encodeURIComponent(player.id)}/commander-stats`));
      if (!r.ok) throw new Error("Service records unavailable");
      return r.json();
    },
    staleTime: 30_000, retry: false,
  });

  if (!chosen || recruiting) return <Recruit player={player} panel={panel} onBack={chosen ? () => setRecruiting(false) : undefined} />;
  if (careers?.enabled && careers.officers.length > 0) return <OfficerDesk player={player} roster={careers} panel={panel} now={now} onLeadAttack={onLeadAttack} onRecruit={() => setRecruiting(true)} onArmory={onArmory} />;
  const avatar = player.commanders.find((c) => c.id === chosen.id)!;
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" data-testid="hq-officers">
      <div>
        <ul className="grid grid-cols-3 gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {officers.map((o) => <li key={o.id}><OfficerCard officer={o} selected={o.id === chosen.id} onPick={() => setPicked(o.id)} /></li>)}
          <li>
            <button type="button" onClick={() => setRecruiting(true)} data-testid="hq-recruit" className={cn("grid h-full min-h-40 w-full place-items-center rounded-xl border border-dashed border-white/25 p-4 text-center text-[13px] text-white/75 hover:border-white/60 hover:text-white", FOCUS)}>
              <span><UserPlus className="mx-auto mb-2 h-6 w-6" aria-hidden />Recruit an officer</span>
            </button>
          </li>
        </ul>
        {officers.length > 1 && <OfficerTable officers={officers} chosen={chosen.id} onPick={setPicked} />}
      </div>
      <div className="space-y-3">
        <OfficerDetail officer={chosen} record={records.data?.find((r) => r.commanderId === chosen.id)} recordFailed={records.isError} panel={panel} onLeadAttack={onLeadAttack} />
        <CommanderGenesisProfile key={chosen.id} commander={avatar} playerId={player.id} factionId={player.playerFactionId} />
      </div>
    </div>
  );
}

/** The officers side by side: only what the server uses in a battle. The best figure in a row stands out. */
function OfficerTable({ officers, chosen, onPick }: { officers: OfficerView[]; chosen: string; onPick: (id: string) => void }) {
  const rows: [string, (o: OfficerView) => number][] = [["Attack", (o) => o.attack], ["Defence", (o) => o.defense], ["Attacks at once", (o) => o.attacksAtOnce], ["Kills", (o) => o.kills]];
  return (
    <Card title="Compare" className="mt-3 overflow-x-auto" testId="hq-compare">
      <table className="w-full text-left text-[13px]">
        <thead><tr><td />{officers.map((o) => <th key={o.id} scope="col" className={cn("max-w-36 pb-2 pr-3 align-bottom font-semibold", o.id === chosen && "text-[color:var(--dest)]")}><button type="button" onClick={() => onPick(o.id)} className={cn("rounded text-left hover:underline", FOCUS)}>{o.name}</button></th>)}</tr></thead>
        <tbody>
          {rows.map(([label, of]) => {
            const best = Math.max(...officers.map(of)), differ = officers.some((o) => of(o) !== best);
            return <tr key={label} className="border-t border-white/10"><th scope="row" className="py-1.5 pr-3 font-normal text-white/70">{label}</th>{officers.map((o) => <td key={o.id} className={cn("pr-3 tabular-nums", differ && of(o) === best ? "font-bold text-emerald-200" : "text-white/85")}>{label === "Attack" || label === "Defence" ? "+" : ""}{of(o)}</td>)}</tr>;
          })}
          <tr className="border-t border-white/10"><th scope="row" className="py-1.5 pr-3 font-normal text-white/70">Ability</th>{officers.map((o) => <td key={o.id} className="pr-3 align-top text-white/85">{o.ability || "None"}</td>)}</tr>
          <tr className="border-t border-white/10"><th scope="row" className="py-1.5 pr-3 font-normal text-white/70">Now</th>{officers.map((o) => <td key={o.id} className={cn("pr-3 align-top", o.state === "away" ? "text-amber-200" : "text-emerald-200")}>{o.stateLabel}</td>)}</tr>
        </tbody>
      </table>
    </Card>
  );
}

function OfficerCard({ officer: o, selected, onPick }: { officer: OfficerView; selected: boolean; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} aria-pressed={selected} data-testid={`officer-card-${o.id}`} data-state={o.state} className={cn("group relative block w-full overflow-hidden rounded-xl border bg-slate-950 text-left", FOCUS, selected ? "border-[color:var(--dest)]" : "border-white/15 hover:border-white/45")}>
      <span className={cn(ART_FRAME, "aspect-[4/5]")}><img src={COMMANDER_IMAGES[o.tier]} alt="" className={cn(ART, o.state === "away" && "opacity-45 grayscale")} /></span>
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950 via-slate-950/90 to-transparent px-3 pb-3 pt-12">
        <span className="block truncate text-sm font-bold">{o.name}</span>
        <span className="block text-xs text-white/75">{o.tierName}</span>
        <span className={cn("mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold", o.state === "away" ? "text-amber-200" : "text-emerald-200")}>
          {o.state === "away" ? <Lock className="h-3 w-3" aria-hidden /> : <span className="h-2 w-2 rounded-full bg-current" aria-hidden />}{o.stateLabel}
        </span>
      </span>
    </button>
  );
}

function OfficerDetail({ officer: o, record, recordFailed, panel, onLeadAttack }: { officer: OfficerView; record?: CommanderRecord; recordFailed: boolean; panel: CommanderPanelProps; onLeadAttack: (officerId: string) => void }) {
  return (
    <Card testId="hq-officer-detail">
      <h3 className="font-display text-xl font-bold leading-tight">{o.name}</h3>
      <p className="text-[13px] text-white/75">{o.tierName} officer · {o.stateLabel}</p>
      <dl className="mt-4 grid grid-cols-3 gap-3">
        <Stat label="Attack" value={`+${o.attack}`} />
        <Stat label="Defence" value={`+${o.defense}`} />
        <Stat label="Attacks at once" value={o.attacksAtOnce} />
        <Stat label="Special ability" value={<span className="text-sm">{o.ability || "None"}</span>} />
        <Stat label="Battles led" value={recordFailed ? "Unknown" : record?.battles.total ?? 0} note={record?.battles.total ? formatCommanderRecord(record).record : undefined} />
        <Stat label="Kills" value={o.kills} />
      </dl>
      <div className="mt-4 border-t border-white/10 pt-3">
        {o.leading ? <p className="text-[13px] text-emerald-200">{o.name} leads your attacks.</p> : (
          <button type="button" className={PRIMARY} disabled={!!o.blocked || !panel.onSwitchCommander} onClick={() => panel.onSwitchCommander?.(o.index)} data-testid="hq-put-in-command">Put in command</button>
        )}
        {o.state !== "away" && <button type="button" className={cn(SECONDARY, "mt-2")} onClick={() => onLeadAttack(o.id)} data-testid="hq-lead-attack">Plan an attack with {o.name.split(" ")[0]}</button>}
        {o.blocked && <p className="mt-2 text-[13px] text-amber-200">{o.blocked}</p>}
        <CommanderNftStatus commanderId={o.id} onClaim={panel.onClaimCommanderNft} isClaiming={panel.isClaimingCommanderNft} walletConnected={!!panel.wallet?.isConnected && !!panel.wallet.address} />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-white/65">Officers have no training or equipment of their own. Lessons are for you, and weapons belong to you whoever is in command.</p>
    </Card>
  );
}

function Recruit({ player, panel, onBack }: { player: Player; panel: CommanderPanelProps; onBack?: () => void }) {
  const [tier, setTier] = useState<CommanderTier>("sentinel");
  const price = useQuery<{ ascendCost: number; algoNetworkFee: number }>({
    queryKey: ["/api/nft/commander-price", tier],
    queryFn: async () => { const r = await fetch(resolveApiUrl(`/api/nft/commander-price/${tier}`)); if (!r.ok) throw new Error("Price unavailable"); return r.json(); },
    staleTime: 60_000, retry: false,
  });
  const info = COMMANDER_INFO[tier];
  const testSession = devSessionActive() && !ALPHA_MODE; // an invited tester recruits with earned ASCEND
  const short = Math.ceil(info.mintCostAscend - player.ascend);
  return (
    <div data-testid="hq-officers">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <h3 className="font-display text-xl font-bold">{onBack ? "Recruit an officer" : "You have no officers yet"}</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-white/80">Officers are optional. One leads your attacks in your commander&rsquo;s place, adds strength to them and lets you run more at once. You can play, build and attack without any.</p>
        </div>
        {onBack && <button type="button" onClick={onBack} className="text-[13px] font-semibold text-white/80 underline-offset-4 hover:underline">Back to your officers</button>}
      </div>
      <div role="radiogroup" aria-label="Officer type" className="grid grid-cols-3 gap-3">
        {TIERS.map((t) => {
          const i = COMMANDER_INFO[t];
          return (
            <button key={t} type="button" role="radio" aria-checked={t === tier} onClick={() => setTier(t)} data-testid={`hq-tier-${t}`} className={cn("relative overflow-hidden rounded-xl border bg-slate-950 text-left", FOCUS, t === tier ? "border-[color:var(--dest)]" : "border-white/15 hover:border-white/45")}>
              <span className={cn(ART_FRAME, "h-44 xl:h-60")}><img src={COMMANDER_IMAGES[t]} alt="" className={ART} /></span>
              <span className="block p-3">
                <span className="flex flex-wrap items-baseline justify-between gap-x-2"><span className="text-base font-bold">{i.name}</span><span className="text-[13px] font-semibold text-amber-100">{i.mintCostAscend} ASCEND</span></span>
                <span className="mt-1 block text-[13px] leading-snug text-white/75">{i.description}</span>
                <span className="mt-2 block text-xs text-white/85">+{i.baseAttackBonus} attack · +{i.baseDefenseBonus} defence · {i.maxConcurrentAttacks} at once</span>
              </span>
            </button>
          );
        })}
      </div>
      <Card className="mt-3" testId="mint-section">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-white/85">
            <strong className="text-white">{info.name}</strong>: {info.mintCostAscend} ASCEND{price.data && !ALPHA_MODE ? `, and a network fee of about ${price.data.algoNetworkFee} ALGO` : ""}. You have {Math.floor(player.ascend).toLocaleString()} ASCEND.
            {testSession ? <span className="mt-1 block text-amber-200">This is a local test account, and those cannot recruit officers.</span>
              : short > 0 ? <span className="mt-1 block text-amber-200">You need {short.toLocaleString()} more ASCEND.</span>
                : price.isError ? <span className="mt-1 block text-amber-200">The network fee could not be checked just now.</span> : null}
          </p>
          <button type="button" className={PRIMARY} disabled={testSession || panel.isMinting || short > 0} onClick={() => panel.onMintAvatar(tier)} data-testid="button-mint-avatar">{panel.isMinting ? "Recruiting…" : `Recruit ${info.name}`}</button>
        </div>
      </Card>
    </div>
  );
}
