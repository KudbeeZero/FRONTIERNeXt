# AI PROTECTION RECOMMENDATIONS — FRONTIER

## Context
NEXUS-7 (expansionist) won 80/80 attacks against OwnerTest on a single parcel, capturing 935 territories. SPECTRE captured 1026 territories with 0 wins (territory inflation). Free players start with 200 iron / 150 fuel / 50 crystal vs AI factions' 10k+ resources. No protection windows exist.

## Recommended protections (prioritized)

### 1. AI target diversification (highest impact, lowest risk)
- NEXUS-7 should not target the same parcel/player repeatedly. Implement a per-attacker target exclusion: cannot re-attack the same parcel within 24h; must target a different parcel or player.
- **Abuse risk:** AI could rotate among many weak players. Mitigate with global new-player protection.
- **Effort:** S.

### 2. New-player protection window (7 days)
- New players (<7 days since starter claim) cannot be attacked by AI or other players. Soft ramp: after 7 days, attacks allowed but with reduced power (50%) for 7 more days.
- **Abuse risk:** Alts farming. Mitigate: one starter per wallet/address; starter territory non-transferable.
- **Effort:** M.

### 3. Per-territory attack cooldown (24h)
- After a parcel is attacked, no further attacks on it for 24h. Prevents single-parcel pile-on.
- **Abuse risk:** Low. May slow legitimate conflict; tune per territory tier.
- **Effort:** S.

### 4. Repeat-attacker penalty
- Escalating power penalty for the same attacker hitting the same defender: -10% power per repeat within 7 days, capped at -50%.
- **Abuse risk:** Could be gamed by switching accounts; combine with per-player limits.
- **Effort:** M.

### 5. Per-player attack limits
- Max 5 attacks/day per attacker against the same defender. Max 10 attacks/day total per attacker.
- **Abuse risk:** Account rotation. Needs identity verification (wallet-based).
- **Effort:** M.

### 6. Recovery protection after defeat
- 24h shield after a defeat: no attacks on that player's territories for 24h. Auto-renew if still under attack after shield expires.
- **Abuse risk:** Could be used to stall; limit to 3 consecutive shields.
- **Effort:** M.

### 7. Maximum simultaneous incoming attacks
- Cap at 3 concurrent incoming attacks per player. Queue excess.
- **Abuse risk:** Low. May delay legitimate attacks; acceptable.
- **Effort:** S.

### 8. Standing defensive orders
- Allow players to set "auto-defend" rules (e.g., deploy drone if power < X). Reduces response burden for offline players.
- **Abuse risk:** Could be exploited; requires cooldown on order changes.
- **Effort:** M.

### 9. Coordinated pile-on protection
- If >2 attackers from the same faction hit one player within 1h, block further attacks from that faction for 24h.
- **Abuse risk:** Complex detection; may have false positives.
- **Effort:** L.

## What NOT to do
- Do not remove AI aggression entirely (it drives engagement).
- Do not make free players invincible (removes risk/reward).
- Do not add pay-to-win advantages (NFT Officers are identity-only by design).

## Recommended first step
Implement #1 (AI target diversification) + #3 (per-territory cooldown) as the smallest high-impact change. These directly address the observed OwnerTest pile-on (81 attacks on 1 parcel).
