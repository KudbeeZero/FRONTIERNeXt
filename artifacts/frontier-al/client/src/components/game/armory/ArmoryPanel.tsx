/**
 * client/src/components/game/armory/ArmoryPanel.tsx
 *
 * The Armory — the player-facing front end for the weapon system. Drives the
 * 2K-style loop against the live /api/weapons/* API:
 *   • allocate attribute points (with the tradeoff preview)
 *   • see your derived archetype + badge wall
 *   • browse the catalog (unlock-gated), acquire, upgrade, and equip weapons
 *
 * Pure data flows through TanStack Query; no globe/three dependencies.
 */

import { useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { errorText } from "@/hooks/useTerritory";
import { ARCHETYPE_IMAGES } from "./archetypeImages";
import { WeaponArt } from "./WeaponArt";
import { BADGE_TIER_IMAGES } from "./badgeImages";
import { ArmoryBench } from "./ArmoryBench";
import { weaponCatalogQuery } from "@/lib/weaponCatalogQuery";
import {
  ATTRIBUTE_KEYS,
  ATTRIBUTE_BUDGET,
  ATTRIBUTE_MAX,
  ATTRIBUTE_SOFT_CAP,
  ZERO_ATTRIBUTES,
  effectiveAttributes,
  totalSpent,
  ARCHETYPES,
  BADGE_KEYS,
  BADGE_DEFS,
  MAX_WEAPON_UPGRADE_TIER,
  type AttributeBuild,
  type AttributeKey,
  type BadgeKey,
  type BadgeTier,
  type WeaponSpec,
  type PlayerWeaponProfile,
} from "@shared/weapons";
import { upgradeCostAscend } from "@shared/weapon-economy";

export interface CatalogEntry {
  spec: WeaponSpec;
  unlocked: boolean;
  owned: boolean;
  fireCost: number;
  unlockCost: number;
}
interface CatalogResponse {
  profile: PlayerWeaponProfile;
  entries: CatalogEntry[];
}

const ATTR_LABEL: Record<AttributeKey, string> = {
  firepower: "Firepower",
  range: "Range",
  guidance: "Guidance",
  interception: "Interception",
  logistics: "Logistics",
};

export const CATEGORY_LABEL: Record<string, string> = {
  ballistic: "Ballistic Missiles",
  cruise: "Cruise Missiles",
  hypersonic: "Hypersonic Missiles",
  artillery: "Artillery",
  rocket_artillery: "Rocket Artillery",
  loitering: "Loitering Munitions",
  anti_air: "Anti-Aircraft",
  missile_defense: "Missile Defense",
};

const RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300";
const ACTION = `min-h-8 rounded-md bg-[color:var(--dest,#06b6d4)] px-3 text-xs font-semibold text-slate-950 hover:brightness-125 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-300 ${RING}`;
const QUIET = `min-h-8 rounded-md border border-slate-500 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-700/60 disabled:cursor-not-allowed disabled:border-slate-700 disabled:text-slate-400 ${RING}`;
const STEP = `h-8 w-8 shrink-0 rounded bg-slate-700 text-base text-slate-100 hover:bg-slate-600 disabled:opacity-40 ${RING}`;

const tierName = (tier: BadgeTier) => (tier === "none" ? "no tier" : tier === "hall_of_fame" ? "Hall of Fame" : tier[0].toUpperCase() + tier.slice(1));

type Filter = "all" | "open" | "owned" | "locked";
const FILTERS: Record<Filter, { label: string; test: (e: CatalogEntry) => boolean; empty: string }> = {
  all: { label: "All", test: () => true, empty: "No weapons are listed right now." },
  open: { label: "Can unlock", test: (e) => e.unlocked && !e.owned, empty: "Nothing to unlock right now. Raise a badge with your build to open more." },
  owned: { label: "Owned", test: (e) => e.owned, empty: "You own no weapons yet. See Can unlock." },
  locked: { label: "Locked", test: (e) => !e.unlocked && !e.owned, empty: "Nothing is locked for you any more." },
};

const TIER_COLOR: Record<BadgeTier, string> = {
  none: "#94a3b8",
  bronze: "#cd7f32",
  silver: "#c0c0c0",
  gold: "#ffd700",
  hall_of_fame: "#6ad1ff",
};

export function ArmoryPanel({ playerId, ascend, wide = false }: { playerId: string; /** The player's balance; undefined while unknown. */ ascend?: number; /** Inside the large Armory window: rack, catalogue and inspection side by side. */ wide?: boolean }) {
  const query = useQuery<CatalogResponse>({
    ...weaponCatalogQuery(playerId),
    queryFn: async () =>
      (await apiRequest("GET", `/api/weapons/catalog?playerId=${encodeURIComponent(playerId)}`)).json(),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["weapons-catalog", playerId] });

  if (query.isLoading) return <Shell><p role="status" className="text-slate-300">Loading armory…</p></Shell>;
  if (query.isError || !query.data) return <Shell><div role="alert" className="space-y-3 text-sm"><p className="text-rose-300">The Armory could not be loaded. Your weapons are safe.</p><button type="button" onClick={() => void query.refetch()} disabled={query.isFetching} className={ACTION}>{query.isFetching ? "Trying…" : "Try again"}</button></div></Shell>;

  return <ArmoryInner key={playerId} wide={wide} playerId={playerId} ascend={ascend} data={query.data} onChanged={invalidate} />;
}

function ArmoryInner({
  playerId, ascend, data, onChanged, wide,
}: { wide: boolean; playerId: string; ascend?: number; data: CatalogResponse; onChanged: () => void }) {
  const { profile, entries } = data;
  const [draft, setDraft] = useState<AttributeBuild>({ ...ZERO_ATTRIBUTES, ...profile.attributes });

  const spent = totalSpent(draft);
  const remaining = ATTRIBUTE_BUDGET - spent;
  const eff = useMemo(() => effectiveAttributes(draft), [draft]);
  const dirty = ATTRIBUTE_KEYS.some((k) => draft[k] !== profile.attributes[k]);

  const [show, setShow] = useState<Filter>("all");
  /** The last answer from the server, beside the weapon it was about. A refusal must never look like nothing happened. */
  const [notice, setNotice] = useState<{ about: string; text: string; bad: boolean } | null>(null);
  const said = (about: string, text: string) => { setNotice({ about, text, bad: false }); onChanged(); void queryClient.invalidateQueries({ queryKey: ["/api/game/state"] }); };
  const refused = (about: string, error: unknown) => setNotice({ about, text: errorText(error), bad: true });

  const buildMut = useMutation({
    meta: { sound: "construction" },
    mutationFn: async (attributes: AttributeBuild) =>
      (await apiRequest("POST", "/api/weapons/build", { playerId, attributes })).json(),
    onSuccess: () => said("build", "Build saved."),
    onError: (error) => refused("build", error),
  });
  const unlockMut = useMutation({
    meta: { sound: "equip" },
    mutationFn: async (specId: string) =>
      (await apiRequest("POST", "/api/weapons/unlock", { playerId, specId })).json(),
    onSuccess: (_r, specId) => said(specId, "Unlocked. It is yours: equip it to choose what you fire."),
    onError: (error, specId) => refused(specId, error),
  });
  const upgradeMut = useMutation({
    meta: { sound: "equip" },
    mutationFn: async ({ ownedWeaponId }: { ownedWeaponId: string; specId: string }) =>
      (await apiRequest("POST", "/api/weapons/upgrade", { playerId, ownedWeaponId })).json(),
    onSuccess: (_r, { specId }) => said(specId, "Upgraded."),
    onError: (error, { specId }) => refused(specId, error),
  });
  const loadoutMut = useMutation({
    meta: { sound: "equip" },
    mutationFn: async ({ loadout }: { loadout: string[]; specId: string }) =>
      (await apiRequest("POST", "/api/weapons/loadout", { playerId, loadout })).json(),
    onSuccess: (_r, { loadout, specId }) => said(specId, loadout.includes(specId) ? "Equipped." : "Unequipped."),
    onError: (error, { specId }) => refused(specId, error),
  });

  const ownedBySpec = useMemo(() => {
    const m = new Map<string, { id: string; upgradeTier: number }>();
    for (const w of profile.ownedWeapons) m.set(w.specId, { id: w.id, upgradeTier: w.upgradeTier });
    return m;
  }, [profile.ownedWeapons]);

  const loadoutSet = new Set(profile.loadout);
  const archetype = profile.archetypeId ? ARCHETYPES[profile.archetypeId] : null;

  const step = (k: AttributeKey, delta: number) => {
    setDraft((d) => {
      const next = d[k] + delta;
      if (next < 0 || next > ATTRIBUTE_MAX) return d;
      if (delta > 0 && remaining <= 0) return d;
      return { ...d, [k]: next };
    });
  };

  const toggleEquip = (specId: string) => {
    const next = loadoutSet.has(specId)
      ? profile.loadout.filter((s) => s !== specId)
      : [...profile.loadout, specId];
    loadoutMut.mutate({ loadout: next, specId });
  };

  const grouped = useMemo(() => {
    const g: Record<string, CatalogEntry[]> = {};
    for (const e of entries) if (FILTERS[show].test(e)) (g[e.spec.category] ??= []).push(e);
    for (const k of Object.keys(g)) g[k].sort((a, b) => a.spec.tier - b.spec.tier);
    return g;
  }, [entries, show]);
  const equippedNames = entries.filter((e) => loadoutSet.has(e.spec.id)).map((e) => e.spec.name);
  const busy = unlockMut.isPending || upgradeMut.isPending || loadoutMut.isPending;
  const missing = (cost: number) => (ascend !== undefined && ascend < cost ? Math.ceil(cost - ascend) : 0);
  const noticeFor = (about: string) => notice?.about === about
    ? <p role={notice.bad ? "alert" : "status"} className={`mt-2 text-xs ${notice.bad ? "text-rose-300" : "text-emerald-300"}`} data-testid="armory-notice">{notice.text}</p>
    : null;

  /** What a weapon still needs, and what can be done with it now. The same words and rules in both layouts. */
  const weaponActions = (e: CatalogEntry) => {
    const owned = ownedBySpec.get(e.spec.id);
    const equipped = loadoutSet.has(e.spec.id);
    const upgradeCost = owned && owned.upgradeTier < MAX_WEAPON_UPGRADE_TIER ? upgradeCostAscend(e.spec, owned.upgradeTier + 1) : null;
    const badge = BADGE_DEFS[e.spec.unlock.badge];
    const short = owned ? (upgradeCost === null ? 0 : missing(upgradeCost)) : e.unlocked ? missing(e.unlockCost) : 0;
    return (
      <>
                    {!e.unlocked && !owned && (
                      <p className="mt-2 leading-relaxed text-amber-200">
                        Needs {badge.name} at {tierName(e.spec.unlock.tier)}. You are at {tierName(profile.badges[e.spec.unlock.badge] ?? "none")}. Put points into {ATTR_LABEL[badge.attribute]} to raise it.
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {e.unlocked && !owned && (
                        <button type="button" disabled={busy || short > 0} onClick={() => unlockMut.mutate(e.spec.id)} className={ACTION}>
                          {unlockMut.isPending && unlockMut.variables === e.spec.id ? "Unlocking…" : `Unlock for ${e.unlockCost} ASCEND`}
                        </button>
                      )}
                      {owned && (
                        <button type="button" disabled={busy} aria-pressed={equipped} onClick={() => toggleEquip(e.spec.id)} className={equipped ? QUIET : ACTION}>
                          {equipped ? "Unequip" : "Equip"}
                        </button>
                      )}
                      {owned && upgradeCost !== null && (
                        <button type="button" disabled={busy || short > 0} onClick={() => upgradeMut.mutate({ ownedWeaponId: owned.id, specId: e.spec.id })} className={QUIET}>
                          Upgrade for {upgradeCost} ASCEND
                        </button>
                      )}
                      {owned && upgradeCost === null && <span className="text-slate-300">Fully upgraded</span>}
                    </div>
                    {short > 0 && <p className="mt-1.5 text-amber-200">You need {short.toLocaleString()} more ASCEND.</p>}
                    {noticeFor(e.spec.id)}
      </>
    );
  };
  const badgeWall = (
    <>
          {BADGE_KEYS.map((k: BadgeKey) => {
            const tier = profile.badges[k] ?? "none";
            const medallion = BADGE_TIER_IMAGES[tier];
            return (
              <span key={k} className="flex items-center gap-1.5 rounded px-2 py-1 text-xs font-semibold"
                style={{ background: "#11182b", color: TIER_COLOR[tier], border: `1px solid ${TIER_COLOR[tier]}55` }}>
                {medallion && <img src={medallion} alt={tier} className="h-4 w-4 rounded-full object-cover" />}
                {BADGE_DEFS[k].name}: {tierName(tier)}
              </span>
            );
          })}
    </>
  );
  const buildEditor = (
    <>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-200">Your build</h2>
          <span className={`text-xs ${remaining < 0 ? "text-rose-300" : "text-slate-300"}`}>
            {remaining} / {ATTRIBUTE_BUDGET} points left
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-slate-300">Points earn badges, and badges open weapons. It is free, and you can change it any time. Above {ATTRIBUTE_SOFT_CAP} points, an attribute starts to weaken its opposite.</p>
        <div className="mt-2 space-y-2">
          {ATTRIBUTE_KEYS.map((k) => {
            const penalty = eff[k] < draft[k];
            return (
              <div key={k} className="flex items-center gap-2">
                <span className="w-20 shrink-0 text-xs text-slate-200">{ATTR_LABEL[k]}</span>
                <button type="button" aria-label={`Less ${ATTR_LABEL[k]}`} disabled={draft[k] <= 0} className={STEP} onClick={() => step(k, -1)}>−</button>
                <span className="w-8 text-center text-sm text-slate-100">{draft[k]}</span>
                <button type="button" aria-label={`More ${ATTR_LABEL[k]}`} disabled={draft[k] >= ATTRIBUTE_MAX || remaining <= 0} className={STEP} onClick={() => step(k, +1)}>+</button>
                <div className="h-2 min-w-4 flex-1 rounded bg-slate-800">
                  <div className="h-2 rounded bg-[color:var(--dest,#06b6d4)]" style={{ width: `${(draft[k] / ATTRIBUTE_MAX) * 100}%` }} />
                </div>
                {penalty && <span className="shrink-0 text-right text-xs text-amber-300" title={`Weakened by another attribute: counts as ${eff[k]}`}>counts {eff[k]}</span>}
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={!dirty || remaining < 0 || buildMut.isPending} onClick={() => buildMut.mutate(draft)} className={ACTION} data-testid="armory-save-build">
            {buildMut.isPending ? "Saving…" : "Save build"}
          </button>
          <span className="text-xs text-slate-300">{dirty ? "Not saved yet." : "Change a value to save a new build."}</span>
        </div>
        {noticeFor("build")}
    </>
  );

  if (wide) {
    return (
      <ArmoryBench
        entries={entries} profile={profile} ascend={ascend} archetype={archetype}
        stateOf={(e) => (loadoutSet.has(e.spec.id) ? "equipped" : ownedBySpec.has(e.spec.id) ? "owned" : e.unlocked ? "open" : "locked")}
        buildEditor={buildEditor} badgeWall={badgeWall} actions={weaponActions}
      />
    );
  }

  return (
    <Shell>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-base font-bold uppercase tracking-wide text-slate-100">Weapons</h1>
        {ascend !== undefined && <p className="text-xs text-slate-300">You have <strong className="font-mono text-amber-200">{Math.floor(ascend).toLocaleString()}</strong> ASCEND</p>}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-slate-300">Weapons are yours, not an Officer&rsquo;s: they stay with you whoever is in command. You do not need any to hold and grow your land.</p>

      {/* What is ready to use, first. */}
      <section className="mt-3 rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-3" data-testid="armory-equipped">
        <h2 className="text-sm font-semibold text-slate-100">Equipped</h2>
        {ownedBySpec.size === 0 ? (
          <p className="mt-1 text-xs leading-relaxed text-slate-300">You own no weapons yet. Save a build below to earn badges, then unlock the weapons those badges open.</p>
        ) : equippedNames.length ? (
          <p className="mt-1 text-xs leading-relaxed text-slate-200">{equippedNames.join(", ")}. Only these can be fired.</p>
        ) : (
          <p className="mt-1 text-xs leading-relaxed text-slate-300">Nothing equipped, so every weapon you own can be fired. Equip some to limit it to those.</p>
        )}
        {ownedBySpec.size > 0 && <p className="mt-1 text-xs leading-relaxed text-slate-300">To fire: select a rival plot on the map and choose Weapon Strike.</p>}
      </section>

      {/* Archetype + badges */}
      <section className="mt-3 rounded-lg border border-slate-700/60 bg-slate-900/50 p-3">
        <div className="flex gap-3">
          {archetype && (
            <img
              src={ARCHETYPE_IMAGES[archetype.id]}
              alt={archetype.name}
              className="h-20 w-20 shrink-0 rounded-md border border-cyan-500/30 object-cover"
            />
          )}
          <div className="text-sm text-slate-300">
            Your style: <span className="font-semibold text-cyan-300">{archetype?.name ?? "not set yet"}</span>
            <div className="mt-1 text-xs text-slate-300">{archetype ? archetype.description : "Set by your build. Save one below to find yours."}</div>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {badgeWall}
        </div>
      </section>

      {/* Attribute build */}
      <section className="mt-3 rounded-lg border border-slate-700/60 bg-slate-900/50 p-3">
        {buildEditor}
      </section>

      {/* Catalog */}
      <section className="mt-4 space-y-4" aria-label="All weapons">
        <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
          {(Object.keys(FILTERS) as Filter[]).map((f) => (
            <button key={f} type="button" aria-pressed={show === f} onClick={() => setShow(f)} data-testid={`armory-filter-${f}`}
              className={`min-h-8 rounded-full border px-3 text-xs ${RING} ${show === f ? "border-cyan-400 bg-cyan-500/15 text-cyan-100" : "border-slate-600 text-slate-200 hover:border-slate-400"}`}>
              {FILTERS[f].label} ({entries.filter(FILTERS[f].test).length})
            </button>
          ))}
        </div>
        {Object.keys(grouped).length === 0 && <p className="rounded-lg border border-dashed border-slate-600 p-4 text-center text-xs text-slate-300">{FILTERS[show].empty}</p>}
        {Object.keys(grouped).map((cat) => (
          <div key={cat}>
            <h2 className="mb-1.5 text-sm font-semibold text-slate-200">{CATEGORY_LABEL[cat] ?? cat}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2">
              {grouped[cat].map((e) => {
                const owned = ownedBySpec.get(e.spec.id);
                const equipped = loadoutSet.has(e.spec.id);
                return (
                  <article key={e.spec.id} data-testid={`weapon-${e.spec.id}`}
                    className={`rounded-lg border p-3 text-xs ${equipped ? "border-cyan-400/70 bg-cyan-500/5" : owned ? "border-slate-500 bg-slate-900/60" : "border-slate-700 bg-slate-900/40"}`}>
                    <WeaponArt id={e.spec.id} category={e.spec.category} dim={!owned && !e.unlocked} className="-mx-3 -mt-3 mb-2.5 aspect-[2/1] rounded-b-none" />
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="min-w-0 break-words text-sm font-semibold leading-snug text-slate-100">{e.spec.name}</h3>
                      <span className={`shrink-0 rounded px-1.5 py-0.5 font-semibold ${equipped ? "bg-cyan-400 text-slate-950" : owned ? "bg-slate-600 text-white" : e.unlocked ? "bg-emerald-500/20 text-emerald-200" : "bg-slate-800 text-slate-300"}`}>
                        {equipped ? "Equipped" : owned ? "Owned" : e.unlocked ? "Can unlock" : "Locked"}
                      </span>
                    </div>
                    <dl className="mt-2 grid grid-cols-3 gap-2 text-slate-300">
                      <div><dt>Damage</dt><dd className="font-mono text-slate-100">{e.spec.damage}</dd></div>
                      <div><dt>Range</dt><dd className="font-mono text-slate-100">{e.spec.rangeKm.toLocaleString()} km</dd></div>
                      <div><dt>Per shot</dt><dd className="font-mono text-slate-100">{e.fireCost} ASC</dd></div>
                    </dl>
                    <p className="mt-1.5 text-slate-300">Tier {e.spec.tier}{owned ? ` · upgrade ${owned.upgradeTier} of ${MAX_WEAPON_UPGRADE_TIER}` : ""}</p>
                    {weaponActions(e)}
                  </article>
                );
              })}
            </div>
          </div>
        ))}
      </section>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col overflow-y-auto backdrop-blur-md bg-card/80 border border-card-border rounded-md">
      <div className="mx-auto w-full max-w-3xl p-4 text-slate-100">
        {children}
      </div>
    </div>
  );
}
