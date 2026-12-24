import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Check, ChevronRight, CircleHelp, Dna, LockKeyhole, Sparkles } from "lucide-react";
import { apiRequest, resolveApiUrl } from "@/lib/queryClient";
import type { CommanderRecord } from "@/lib/battle/combatRecordFormat";
import type { Archetype, CommanderDnaProfileV1, Trait } from "@shared/commanderGenesisCatalog";
import type { CommanderAvatar } from "@shared/schema";
import type { PersonalCommander } from "@shared/personalCommander";
import { personalCommanderQueryKey } from "@/lib/personalCommander";
import { CommanderPortrait, commanderGenesisQueryKey } from "./commander/CommanderIdentityMark";

interface GenesisResponse {
  status: "unseeded" | "seeded";
  profile: CommanderDnaProfileV1 | null;
}

interface DoctrineInfo {
  name: string;
  specialization: string;
  focus: string;
  accent: string;
  mark: string;
}

const DOCTRINES: Record<Archetype, DoctrineInfo> = {
  sentinel: {
    name: "Sentinel", specialization: "Bastion Ward", focus: "Defense · command · resilience",
    accent: "#64b5ff", mark: "I",
  },
  phantom: {
    name: "Phantom", specialization: "Veil Recon", focus: "Intelligence · adaptation · tactics",
    accent: "#bd8aff", mark: "II",
  },
  reaper: {
    name: "Reaper", specialization: "Spearpoint", focus: "Offense · tactics · resolve",
    accent: "#ff876c", mark: "III",
  },
  architect: {
    name: "Architect", specialization: "Worldshaper", focus: "Engineering · logistics · insight",
    accent: "#66dfc5", mark: "IV",
  },
  diplomat: {
    name: "Diplomat", specialization: "Meridian Accord", focus: "Diplomacy · leadership · loyalty",
    accent: "#e7c777", mark: "V",
  },
};

const TRAITS: ReadonlyArray<{ id: Trait; name: string; detail: string }> = [
  { id: "INT", name: "Strategic Insight", detail: "Pattern recognition, analysis, and long-range planning." },
  { id: "LDR", name: "Leadership", detail: "Coordination, morale, and the ability to align a team." },
  { id: "AGG", name: "Aggression", detail: "Initiative and willingness to commit under pressure." },
  { id: "LOY", name: "Loyalty", detail: "Commitment to allies, faction, and sworn objectives." },
  { id: "ADP", name: "Adaptability", detail: "Capacity to change course as conditions shift." },
  { id: "ENG", name: "Engineering", detail: "Systems thinking, construction, and technical ingenuity." },
  { id: "LOG", name: "Logistics", detail: "Resource planning, supply discipline, and operational reach." },
  { id: "DIP", name: "Diplomacy", detail: "Negotiation, coalition building, and conflict de-escalation." },
  { id: "TAC", name: "Tactics", detail: "Battlefield positioning, timing, and execution." },
  { id: "RES", name: "Resilience", detail: "Recovery, composure, and sustained performance." },
];

interface CommanderServiceStats extends CommanderRecord {
  recent?: Array<{ battleId: string; outcome: "attacker_wins" | "defender_wins"; resolveTs: number }>;
}

interface CommanderNftRecord {
  exists: boolean;
  status?: string;
  assetId?: number | null;
}

function serviceDate(timestamp: number | null | undefined): string {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp <= 0) return "Not recorded";
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(timestamp);
}

function CommanderServiceRecord({
  commander,
  playerId,
  factionId,
  archetype,
  createdAt,
}: {
  commander: CommanderAvatar;
  playerId?: string;
  factionId?: string | null;
  archetype: Archetype | null;
  createdAt?: number;
}) {
  const statsQuery = useQuery<CommanderServiceStats[]>({
    queryKey: ["/api/players", playerId, "commander-stats"],
    queryFn: async () => {
      if (!playerId) return [];
      const response = await fetch(resolveApiUrl(`/api/players/${encodeURIComponent(playerId)}/commander-stats`));
      if (!response.ok) throw new Error("Commander service record unavailable");
      return response.json();
    },
    enabled: Boolean(playerId),
    staleTime: 30_000,
    retry: false,
  });
  const nftQuery = useQuery<CommanderNftRecord>({
    queryKey: ["commander-service-record-nft", commander.id],
    queryFn: async () => {
      const response = await fetch(resolveApiUrl(`/api/nft/commander/${encodeURIComponent(commander.id)}`));
      if (response.status === 404) return { exists: false };
      if (!response.ok) throw new Error("Commander NFT status unavailable");
      return response.json();
    },
    staleTime: 30_000,
    retry: false,
  });

  const stats = statsQuery.data?.find((entry) => entry.commanderId === commander.id);
  const deploymentActive = typeof commander.lockedUntil === "number" && commander.lockedUntil > Date.now();
  const faction = factionId === undefined ? "Unavailable" : factionId ?? "Unaligned";
  const combatRecord = statsQuery.isError
    ? "Unavailable"
    : !playerId
      ? "Unavailable"
      : statsQuery.isPending
        ? "Loading"
        : stats
          ? `${stats.battles.wins}W–${stats.battles.losses}L · ${stats.battles.winRate}%`
          : "No resolved battles recorded";
  const battleCount = statsQuery.isError || !playerId
    ? "Unavailable"
    : statsQuery.isPending
      ? "Loading"
      : `${stats?.battles.total ?? 0} ${stats?.battles.total === 1 ? "battle" : "battles"} led`;
  const streak = stats?.currentStreak.kind === "win"
    ? `${stats.currentStreak.count}-win streak`
    : stats?.currentStreak.kind === "loss"
      ? `${stats.currentStreak.count}-loss streak`
      : statsQuery.data && !statsQuery.isError ? "No active streak" : "Unavailable";
  const victory = stats?.biggestVictory
    ? `+${Math.round(stats.biggestVictory.margin)} power`
    : statsQuery.data && !statsQuery.isError ? "No victory recorded" : "Unavailable";
  const nftStatus = nftQuery.isError
    ? "Unavailable"
    : nftQuery.isPending
      ? "Checking"
      : !nftQuery.data?.exists
        ? "No NFT record"
        : nftQuery.data.status === "minting"
          ? "Minting"
          : nftQuery.data.status === "minted"
            ? `In custody${nftQuery.data.assetId ? ` · ASA ${nftQuery.data.assetId}` : ""}`
            : nftQuery.data.status === "delivered"
              ? `Delivered${nftQuery.data.assetId ? ` · ASA ${nftQuery.data.assetId}` : ""}`
              : nftQuery.data.status === "failed"
                ? "Mint failed"
                : "Status not recorded";

  const fields: Array<[string, string]> = [
    ["Commissioned", serviceDate(commander.mintedAt)],
    ["Current faction", faction],
    ["Commander", commander.name],
    ["Doctrine", archetype ? DOCTRINES[archetype].name : "Not seeded"],
    ["Combat tier", commander.tier[0].toUpperCase() + commander.tier.slice(1)],
    ["Deployment status", deploymentActive ? `Deployed until ${serviceDate(commander.lockedUntil)}` : "Available"],
    ["Battles led", battleCount],
    ["Victories / defeats", combatRecord],
    ["Current streak", streak],
    ["Biggest victory", victory],
    ["Total kills", String(commander.totalKills)],
    ["NFT status", nftStatus],
    ["Genesis created", archetype ? serviceDate(createdAt) : "Not created"],
  ];

  return (
    <section aria-label="Commander service record" data-testid="commander-service-record" className="mx-3 mb-3 rounded-xl border border-white/10 bg-black/20 p-3 sm:mx-5 sm:mb-5 sm:p-4">
      <div className="flex items-center justify-between gap-3">
        <div><p className="text-[9px] uppercase tracking-[.18em] text-white/45">Verified service history</p><h3 className="mt-1 text-sm font-semibold">Service record</h3></div>
        <span className="rounded-full border border-white/10 px-2 py-1 text-[9px] text-white/50">Game records</span>
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(([label, value]) => <div key={label} className="min-w-0 border-t border-white/[.07] pt-2"><dt className="text-[9px] uppercase tracking-wide text-white/40">{label}</dt><dd className="mt-0.5 break-words text-[11px] font-medium text-white/80">{value}</dd></div>)}
      </dl>
      <div className="mt-3 border-t border-white/[.07] pt-2.5">
        <p className="text-[9px] uppercase tracking-wide text-white/40">Recent resolved battles</p>
        {statsQuery.isError || !playerId ? <p className="mt-1 text-[10px] text-white/55">Unavailable</p> : statsQuery.isPending ? <p className="mt-1 text-[10px] text-white/55">Loading</p> : stats?.recent?.length ? (
          <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
            {stats.recent.slice(0, 3).map((battle) => <li key={battle.battleId} className="text-[10px] text-white/70">{battle.outcome === "attacker_wins" ? "Victory" : "Defeat"} · {serviceDate(battle.resolveTs)}</li>)}
          </ul>
        ) : <p className="mt-1 text-[10px] text-white/55">No resolved battles recorded</p>}
      </div>
      <p className="mt-3 border-t border-white/[.07] pt-2.5 text-[9px] leading-relaxed text-white/45">Experience, mastery, achievements, and earned titles have no persisted records yet. Nothing is inferred or awarded here.</p>
    </section>
  );
}

function DnaRadar({ dna, accent }: { dna: CommanderDnaProfileV1["dna"]; accent: string }) {
  const center = 90;
  const radius = 61;
  const points = dna.map((score, index) => {
    const angle = -Math.PI / 2 + index * (Math.PI * 2 / dna.length);
    const pointRadius = radius * (score / 100);
    return `${center + Math.cos(angle) * pointRadius},${center + Math.sin(angle) * pointRadius}`;
  }).join(" ");
  const rings = [20, 40, 60].map(scale => dna.map((_, index) => {
    const angle = -Math.PI / 2 + index * (Math.PI * 2 / dna.length);
    return `${center + Math.cos(angle) * scale},${center + Math.sin(angle) * scale}`;
  }).join(" "));

  return (
    <svg viewBox="0 0 180 180" role="img" aria-label="Ten-trait Commander DNA radar chart" className="w-full max-w-[220px]">
      <defs>
        <linearGradient id="genesis-radar-fill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={accent} stopOpacity=".36" />
          <stop offset="100%" stopColor={accent} stopOpacity=".04" />
        </linearGradient>
      </defs>
      {rings.map((ring, index) => <polygon key={index} points={ring} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="1" />)}
      {dna.map((_, index) => {
        const angle = -Math.PI / 2 + index * (Math.PI * 2 / dna.length);
        return <line key={index} x1={center} y1={center} x2={center + Math.cos(angle) * radius} y2={center + Math.sin(angle) * radius} stroke="rgba(255,255,255,.12)" strokeWidth="1" />;
      })}
      <polygon points={points} fill="url(#genesis-radar-fill)" stroke={accent} strokeWidth="2" strokeLinejoin="round" />
      {dna.map((score, index) => {
        const angle = -Math.PI / 2 + index * (Math.PI * 2 / dna.length);
        const pointRadius = radius * (score / 100);
        return <circle key={index} cx={center + Math.cos(angle) * pointRadius} cy={center + Math.sin(angle) * pointRadius} r="2.5" fill={accent} />;
      })}
    </svg>
  );
}

/**
 * Genesis for either the player's free personal Commander or one of their Officers (Commander NFTs).
 * Same DNA engine and portraits; the server keeps the two kinds apart (personal DNA never transfers).
 */
export function CommanderGenesisProfile({ commander: officer, personal, playerId, factionId }: { commander?: CommanderAvatar; personal?: PersonalCommander; playerId?: string; factionId?: string | null }) {
  const queryClient = useQueryClient();
  const isPersonal = !!personal;
  const commander = personal ? { id: personal.id, name: personal.name, tier: "sentinel" as const } : officer!;
  const subjectLabel = isPersonal ? "Personal Commander" : "Officer";
  const [selected, setSelected] = useState<Archetype>("sentinel");
  const [reviewing, setReviewing] = useState(false);
  const [openTrait, setOpenTrait] = useState<Trait | null>(null);
  const queryKey = commanderGenesisQueryKey(commander.id);
  const { data, isPending, isError } = useQuery<GenesisResponse>({
    queryKey: commanderGenesisQueryKey(commander.id),
    queryFn: async () => (await apiRequest("GET", `/api/commanders/${commander.id}/genesis`)).json(),
    staleTime: 30_000,
    retry: false,
  });

  const beginGenesis = useMutation({
    mutationFn: async (archetype: Archetype) => await (await apiRequest("POST", `/api/commanders/${commander.id}/genesis`, { archetype })).json() as GenesisResponse,
    onSuccess: result => {
      queryClient.setQueryData(queryKey, result);
      // The personal Commander's summary carries its doctrine; refresh it so every surface agrees.
      if (isPersonal) void queryClient.invalidateQueries({ queryKey: personalCommanderQueryKey(null).slice(0, 1) });
      setReviewing(false);
    },
  });

  if (isPending) {
    return <section aria-label="Commander Genesis" className="rounded-xl border border-cyan-300/15 bg-slate-950/75 p-4 text-sm text-slate-300">Synchronizing private Commander profile…</section>;
  }
  if (isError || !data) {
    return <section aria-label="Commander Genesis" className="rounded-xl border border-rose-300/20 bg-slate-950/75 p-4 text-sm text-rose-100" role="status">Commander Genesis profile is temporarily unavailable. Try opening this panel again.</section>;
  }

  const profile = data.status === "seeded" ? data.profile : null;
  const activeArchetype = profile?.archetype ?? selected;
  const doctrine = DOCTRINES[activeArchetype];

  return (
    <section aria-label="Commander Genesis" className="overflow-hidden rounded-2xl border border-cyan-300/20 bg-[radial-gradient(ellipse_at_100%_0%,rgba(24,83,111,.25),transparent_48%),linear-gradient(145deg,rgba(4,12,24,.98),rgba(9,18,31,.95))] text-white shadow-[0_16px_48px_rgba(0,0,0,.34)]">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-cyan-200/25 bg-cyan-300/10 text-cyan-200"><Dna className="h-4 w-4" /></span>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[.22em] text-cyan-100/70">Commander Genesis</p>
            <p className="truncate text-sm font-semibold">{subjectLabel} · {commander.name}</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-white/10 px-2.5 py-1 text-[9px] uppercase tracking-wider text-white/55">{profile ? "DNA sealed" : "DNA not seeded"}</span>
      </div>

      <div className="grid gap-4 p-3 sm:p-5 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,.82fr)]">
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-[minmax(106px,.62fr)_minmax(0,1fr)] gap-3 sm:grid-cols-[minmax(150px,.7fr)_minmax(0,1fr)] sm:gap-4">
            <div className="relative min-h-[175px] overflow-hidden rounded-xl border border-white/10 bg-slate-950 sm:min-h-[245px]" style={{ boxShadow: `inset 0 0 30px ${doctrine.accent}18` }}>
              <CommanderPortrait commander={commander} archetype={activeArchetype} featured />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent px-2.5 pb-2.5 pt-10 sm:px-3.5 sm:pb-3.5">
                <p className="text-[9px] uppercase tracking-[.18em] text-white/55">Identity retained</p>
                <p className="mt-0.5 truncate text-sm font-semibold sm:text-base">{commander.name}</p>
              </div>
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,transparent_46%,rgba(5,12,24,.28)_47%,transparent_48%)] bg-[length:100%_9px] opacity-40 motion-reduce:hidden" />
            </div>

            <div className="flex min-w-0 flex-col justify-between py-1">
              <div>
                <p className="text-[9px] uppercase tracking-[.2em] text-white/45">Doctrine / {doctrine.mark}</p>
                <h2 className="mt-1 text-xl font-bold leading-tight sm:text-2xl" style={{ color: doctrine.accent }}>{doctrine.name}</h2>
                <p className="mt-1 text-xs font-semibold text-white/85 sm:text-sm">{doctrine.specialization}</p>
                <p className="mt-2 text-[11px] leading-relaxed text-white/60">{doctrine.focus}</p>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-2 gap-y-2 border-t border-white/10 pt-3 text-[10px]">
                <div><dt className="text-white/40">Rank / level</dt><dd className="mt-0.5 text-white/80">Not recorded</dd></div>
                <div><dt className="text-white/40">Experience</dt><dd className="mt-0.5 text-white/80">Not recorded</dd></div>
                <div><dt className="text-white/40">Current faction</dt><dd className="mt-0.5 text-white/80">{factionId === undefined ? "Unavailable" : factionId ?? "Unaligned"}</dd></div>
                <div><dt className="text-white/40">Gameplay effects</dt><dd className="mt-0.5 text-cyan-100/80">Inactive</dd></div>
              </dl>
            </div>
          </div>

          {!profile && !reviewing && (
            <div>
              <div className="mb-2 flex items-end justify-between gap-3">
                <div><h3 className="text-xs font-semibold uppercase tracking-[.14em]">Choose a doctrine</h3><p className="mt-1 text-[10px] text-white/50">{isPersonal ? "Your Commander's doctrine is chosen once and stays private to you." : "One private profile is created for this Officer."}</p></div>
                <span className="shrink-0 text-[10px] text-white/45">5 paths</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {(Object.keys(DOCTRINES) as Archetype[]).map(archetype => {
                  const item = DOCTRINES[archetype];
                  const isSelected = selected === archetype;
                  return (
                    <button
                      key={archetype}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelected(archetype)}
                      className={`group relative min-w-0 overflow-hidden rounded-lg border text-left motion-safe:transition-[transform,border-color,background-color] motion-safe:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 ${isSelected ? "border-white/50 bg-white/[.07]" : "border-white/10 bg-white/[.025] hover:border-white/25"}`}
                      style={isSelected ? { boxShadow: `0 0 0 1px ${item.accent}35, 0 8px 24px ${item.accent}12` } : undefined}
                    >
                      <div className="relative aspect-[4/3] overflow-hidden bg-slate-900"><CommanderPortrait commander={commander} archetype={archetype} />
                        <span className="absolute left-1.5 top-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[8px] tracking-widest text-white/75">{item.mark}</span>
                        {isSelected && <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-white text-slate-950"><Check className="h-3 w-3" /></span>}
                      </div>
                      <span className="block truncate px-2 pt-1.5 text-[10px] font-semibold" style={{ color: isSelected ? item.accent : "rgba(255,255,255,.88)" }}>{item.name}</span>
                      <span className="block truncate px-2 pb-2 pt-0.5 text-[8px] text-white/50">{item.specialization}</span>
                    </button>
                  );
                })}
              </div>
              <button type="button" data-testid="genesis-review" onClick={() => setReviewing(true)} className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-cyan-100/25 bg-cyan-200/10 px-4 text-xs font-semibold text-cyan-50 motion-safe:transition hover:bg-cyan-200/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-100">
                Review {DOCTRINES[selected].name} Genesis <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {!profile && reviewing && (
            <div className="rounded-xl border border-cyan-100/20 bg-cyan-100/[.045] p-3.5 sm:p-4" role="group" aria-label="Confirm Genesis doctrine">
              <div className="flex gap-3">
                <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-cyan-100" />
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold">Confirm {DOCTRINES[selected].name}</h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/65">This one-time Genesis choice is saved to <strong className="text-white">{commander.name}</strong>. {isPersonal ? "Their name is kept." : "The Officer's identity and combat tier are retained."} Your private seed stays on the server.</p>
                  <p className="mt-1.5 text-[10px] text-cyan-100/75">No battle, production, economy, or token modifiers will be activated.</p>
                </div>
              </div>
              {beginGenesis.isError && <p role="alert" className="mt-2 text-[11px] text-rose-200">Genesis could not be saved. Your choice was not confirmed; try again.</p>}
              <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button type="button" onClick={() => { setReviewing(false); beginGenesis.reset(); }} disabled={beginGenesis.isPending} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs text-white/75 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 disabled:opacity-50">Back to doctrines</button>
                <button type="button" data-testid="genesis-confirm" onClick={() => beginGenesis.mutate(selected)} disabled={beginGenesis.isPending} className="min-h-10 rounded-lg bg-cyan-100 px-4 text-xs font-bold text-slate-950 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-100 disabled:opacity-60">{beginGenesis.isPending ? "Sealing profile…" : "Confirm one-time Genesis"}</button>
              </div>
            </div>
          )}
        </div>

        <div className="min-w-0 rounded-xl border border-white/10 bg-black/20 p-3 sm:p-4">
          {profile ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <div><p className="text-[9px] uppercase tracking-[.18em] text-white/45">DNA signature</p><h3 className="mt-1 text-sm font-semibold">Genesis pattern</h3></div>
                <span className="rounded-full border border-emerald-200/20 bg-emerald-200/[.06] px-2 py-1 text-[9px] text-emerald-100/75">v{profile.generatorVersion} · verified</span>
              </div>
              <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
                <DnaRadar dna={profile.dna} accent={doctrine.accent} />
                <div className="grid w-full grid-cols-2 gap-x-3 gap-y-2">
                  {TRAITS.map((trait, index) => (
                    <div key={trait.id} className="min-w-0">
                      <button type="button" onClick={() => setOpenTrait(openTrait === trait.id ? null : trait.id)} aria-expanded={openTrait === trait.id} className="flex w-full items-center justify-between gap-1 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-100">
                        <span className="truncate text-[9px] text-white/65">{trait.name}</span><span className="font-mono text-[10px] font-semibold" style={{ color: doctrine.accent }}>{profile.dna[index]}</span>
                      </button>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full" style={{ width: `${profile.dna[index]}%`, background: `linear-gradient(90deg,${doctrine.accent}88,${doctrine.accent})` }} /></div>
                      {openTrait === trait.id && <p className="mt-1 text-[9px] leading-relaxed text-white/55">{trait.detail}</p>}
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-4 rounded-lg border border-white/10 bg-white/[.035] p-3">
                <div className="flex items-center justify-between text-[10px]"><span className="text-white/65">Genesis DNA budget</span><strong className="font-mono text-white">{profile.dna.reduce((sum, value) => sum + value, 0)} / 500</strong></div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full w-full rounded-full bg-gradient-to-r from-cyan-300/65 to-cyan-100" /></div>
                <p className="mt-2 flex items-center gap-1.5 text-[9px] text-cyan-100/65"><Activity className="h-3 w-3" /> DNA modifiers are inactive. This profile is identity data only.</p>
              </div>
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-white/10 px-3 py-2.5 text-[9px] leading-relaxed text-white/50"><CircleHelp className="mt-0.5 h-3 w-3 shrink-0 text-white/40" /><span>Trait explanations are descriptive. They do not change combat, construction, production, trading, or resource balances.</span></div>
              <p className="mt-3 truncate text-[8px] text-white/30">Profile fingerprint · {profile.dnaHash}</p>
            </>
          ) : (
            <div className="flex h-full min-h-[220px] flex-col justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-cyan-100/80"><Sparkles className="h-4 w-4" /><p className="text-[9px] font-semibold uppercase tracking-[.18em]">Genesis preview</p></div>
                <h3 className="mt-3 text-lg font-semibold">{isPersonal ? "Choose how your Commander thinks." : "A doctrine, not a new Officer."}</h3>
                <p className="mt-2 max-w-prose text-[11px] leading-relaxed text-white/55">{isPersonal ? "A doctrine describes your Commander's style of command." : "Choose how this existing Officer is profiled."} Genesis keeps the 500-point budget balanced across ten bounded traits.</p>
              </div>
              <div className="grid grid-cols-3 gap-2 border-y border-white/10 py-3 text-center">
                <div><strong className="block text-sm text-white">500</strong><span className="text-[8px] text-white/45">DNA points</span></div>
                <div><strong className="block text-sm text-white">10</strong><span className="text-[8px] text-white/45">traits</span></div>
                <div><strong className="block text-sm text-white">10–90</strong><span className="text-[8px] text-white/45">trait bounds</span></div>
              </div>
              <p className="flex items-center gap-2 text-[10px] text-white/50"><LockKeyhole className="h-3.5 w-3.5" /> Seed material is private and never sent to this screen.</p>
            </div>
          )}
        </div>
      </div>
      {officer && !isPersonal && <CommanderServiceRecord commander={officer} playerId={playerId} factionId={factionId} archetype={profile?.archetype ?? null} createdAt={profile?.createdAt} />}
    </section>
  );
}
