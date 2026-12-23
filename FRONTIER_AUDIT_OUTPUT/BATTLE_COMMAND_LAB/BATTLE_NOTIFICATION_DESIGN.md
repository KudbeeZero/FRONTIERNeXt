# BATTLE NOTIFICATION DESIGN — FRONTIER Phase 12

**Scope:** `FRONTIER_AUDIT_OUTPUT/BATTLE_COMMAND_LAB/`
**Classification:** SIMULATED prototype. No external messages or live notification services. No real push/Telegram/email.

---

## 1. Notification channels (SIMULATED preferences only)

| Channel | Simulated in prototype | Live service |
|---------|-----------------------|--------------|
| In-game alerts | Yes (notifications panel) | EXISTING toast |
| Mobile push | Preference toggle only | UNAVAILABLE |
| Telegram | Preference toggle only | UNAVAILABLE |
| Email | Preference toggle only | UNAVAILABLE |
| Companion application | Preference toggle only | UNAVAILABLE |

## 2. Notification types

| Type | Trigger | Deep link target | Priority |
|------|---------|------------------|----------|
| Incoming attack | Enemy fleet launched | Defense panel, threatened territory | High |
| Territory threatened | Attack inbound to owned plot | Defense panel, subplot grid | High |
| Reinforcements requested | Ally/own call for aid | Campaigns, reinforcement panel | Medium |
| Commander returned | Commander available after cooldown | Commanders panel | Medium |
| Battle completed | Battle resolved | After-action report, Replays | High |
| Territory liberated | Counter-battle won | Campaigns, territory history | High |
| Repair completed | Subplot/infrastructure repaired | Subplot grid, War Room | Low |

## 3. Preference controls (PROPOSED UI)

- Per-channel opt-in toggles (in-game on by default; push/Telegram/email/companion off by default)
- Per-type enable/disable
- Quiet hours: start time, end time, timezone (notifications suppressed or downgraded)
- Notification limits: max per hour, max per day per type
- Deep link: each notification opens the relevant battle / defense panel / AAR

## 4. Quiet hours & limits

| Control | Default | Purpose |
|---------|---------|---------|
| Quiet hours enabled | false | Suppress non-critical notifications |
| Quiet start | 22:00 | Local time |
| Quiet end | 08:00 | Local time |
| Max notifications/hour | 20 | Prevent spam |
| Max notifications/day per type | 50 | Prevent spam |
| Critical bypass quiet hours | incoming attack, territory threatened | Always deliver |

## 5. Returning player experience

On login, the prototype surfaces:
- Unread notifications sorted by recency
- Active incoming threats with countdown
- Battle results missed while offline (AAR list)
- Commander readiness/assignment status
- Recommended next action (rebuild, reinforce, plan next operation)

Offline defensive doctrines (PROPOSED): standing orders with bounded resource allowance execute automatically while offline so players are not automatically punished for sleeping or working. No autonomous wallet spending.

## 6. Classification

| Element | Classification |
|---------|----------------|
| In-game notifications panel | SIMULATED |
| Push/Telegram/email/companion channels | PROPOSED (preferences only) |
| Quiet hours, opt-in, limits, deep links | PROPOSED |
| Offline standing orders | PROPOSED |
| Live notification services | UNAVAILABLE |
