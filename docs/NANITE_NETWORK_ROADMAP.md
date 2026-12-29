# FRONTIER: The Nanite Network

Status: PROPOSED future roadmap. Owner approved recording this concept and opening a design PR on 2026-12-29. No gameplay implementation, balance values, migration, combat rule or financial operation is authorized by this document. Implementation remains a future scoped decision.

## Vision

Billions of microscopic machines appear collectively as coordinated shimmering swarms: a civilization's visible bloodstream. A central Nanite Core coordinates construction, extraction, restoration and distribution. Its silhouette and activity evolve with researched technology.

This document records an owner concept. Existing construction, mining, weather, officers and battle systems are integration targets whose actual event contracts must be verified before implementation; none of the nanite mechanics below is claimed to exist today.

## Eight specializations

| Swarm | Proposed function | Visual language |
|---|---|---|
| Architect | Construction and upgrades | Golden particles assembling foundations and structures |
| Guardian | Defensive reinforcement | Blue swarms flowing across armor |
| Extractor | Mining and processing | Amber clouds moving through excavations |
| Restoration | Infrastructure repair | Green particles reconstructing surfaces |
| Sentinel | Surveillance and reconnaissance | Cyan sweeps across territory |
| Terraformer | Environmental restoration | Emerald waves following terrain |
| Logistics | Resource distribution | Illuminated streams connecting buildings |
| Medical | Officer and troop recovery | White and turquoise swarms |

Use full labels such as “Sentinel swarm” and “Guardian swarm” to distinguish them from Commander archetype names. These are swarm roles, not new Commander archetypes.

## Living construction sequence

1. A holographic blueprint appears when a verified construction event begins.
2. A fabrication facility emits a swarm.
3. The swarm travels to the site along a surface-aware path.
4. Foundations and building sections assemble according to authoritative progress.
5. Energy flows through the completed structure only after completion is confirmed.
6. Surviving swarms return to their station.

Refresh, late joins and reconnects must reconstruct the correct stage from authoritative timestamps/state. Particle movement must never determine completion or issue an extra build request.

## Proposed research tree

Nanite Fabrication unlocks three branches:

| Industrial | Military | Environmental |
|---|---|---|
| Construction | Nano Armor | Soil Restoration |
| Extraction | Repair | Terraforming |
| Automation | Shields | Climate Control |

Swarm Intelligence is the proposed convergence milestone. Prerequisites, costs, durations, unlock limits and benefits are OPEN. Research cannot silently add climate control, shields or repair mechanics that the current game does not support.

## Officers and civilization development

Proposed specializations: Nanite Engineer (construction), Swarm Commander (coordination), Nano Architect (infrastructure), Environmental Scientist (restoration), and Defense Specialist (protection).

Rank, equipment, archetype and training could influence command capacity and efficiency. All such effects remain simulation-only until independently balanced. Use the existing equipped Officer/Commander identity; do not generate a competing identity or fabricated service history.

The Nanite Core should express settlement activity and technology through readable changes in shape, channels and motion. Weather protection, post-battle repairs, medical recovery and illuminated night logistics are proposed reactions that require authoritative triggering events and separately approved mechanics.

## Allocation decisions — simulation proposal

Example owner allocation: construction 35%, extraction 25%, defense 20%, repairs 15%, research 5%. This is an illustrative 100% budget, not shipped tuning.

Model three finite constraints: available swarm capacity, energy, and resource feedstock. Allocation must conserve capacity and have explicit idle, unavailable and reserved shares. Define reallocation timing, interrupted work, offline behavior and restart recovery before implementing effects. No free resources, instantaneous heal loops, double spending or unbounded compounded Officer bonuses.

Simulation must compare all five archetypes under identical starts and seeds, show costs alongside benefits, and identify both civilian opportunity costs and military tradeoffs. Economic tuning and combat effects require owner approval.

## Visual and performance direction

Preserve FRONTIER's dark restrained identity. Swarms are locally luminous with faction accents; avoid full-screen bloom. Near a building, individual apparent particles and coordinated formations become legible. At medium distance, use grouped trails. From orbit, show only major activity as subtle patterns, never thousands of independent objects.

Evaluate instanced GPU particles, shared materials, bounded pooled emitters, distance and visibility culling, and an adaptive quality budget. Do not create a server entity or draw call per nanobot. Respect reduced motion, provide a static fallback, and convey state through labels and shapes as well as color. Visual clouds must not obscure territory ownership, selection or battle warnings.

Performance acceptance is OPEN until measured in the game. Record frame time, draw calls, triangles, GPU/heap memory where measurable and load time on matched desktop/mobile camera positions at orbit, medium and closest zoom. A visual unit is incomplete if it regresses the accepted baseline.

## Future delivery queue

- [ ] NN-01 — Audit existing construction, mining, weather, damage and Officer event contracts; identify missing mechanics and ownership boundaries.
- [ ] NN-02 — Create the Nanite Core art direction and a cosmetic construction sequence using verified progress only. Default off for development; prove reload/reconnect correctness.
- [ ] NN-03 — Add cosmetic extraction and logistics activity driven by verified state; show no extraction swarm while idle.
- [ ] NN-04 — Prepare deterministic allocation, energy and resource conservation simulations with bounded diminishing returns. No game economy changes.
- [ ] NN-05 — Design research and Officer specialization progression using the shared identity; simulate all archetypes before proposing tuning.
- [ ] NN-06 — Submit separate restoration, defense, medical and environmental mechanic proposals with authoritative events, costs, failure modes and acceptance tests.
- [ ] NN-07 — Independently verify visual readability, accessibility, mobile interaction and matched performance; capture real gameplay screenshots and a complete construction recording.
- [ ] NN-08 — Owner reviews the evidence and selects any gameplay integration unit. No release date is promised.

Start with NN-01 and NN-02 when separately scheduled; this future queue does not displace current gameplay integrity work.

## Required acceptance evidence

Behavior changes require failing-first tests on the actual application path. Future stateful units need concurrency, duplicate-request, interrupted-work, reload and restart tests against disposable PostgreSQL. Visuals require real desktop/mobile evidence and matched measurements, not screenshots of a disconnected prototype.

AI civilization integration preserves slow bounded acquisition and the default-off flag. AI never owns, builds on or attacks subplots under the standing owner rule. Nanite visuals must not expose hidden enemy stores, surveillance information or unrevealed battle results.

## Boundaries and open decisions

This design PR changes documentation only. It does not activate modifiers, mint assets, spend funds, add dependencies, write databases or provision services.

OPEN: Core placement and prerequisite, ownership after territory loss, whether swarm capacity is local or network-wide, energy sources, recovery rules, research pacing, counterplay and readable limits on emergency automation. Existing gameplay formulas take precedence until an explicitly approved replacement is implemented and tested.
