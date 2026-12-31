# Arm the globe with jets and bombs

**Bottom line.** Air power would let players watch jets cross the planet on curved routes and see bombs and missiles land on plots, with every sortie shaped by commanders and factions. The safe design treats air as pressure on a plot (short-term suppression and damage), never as a way to take land, so the rule that land is never confiscated still holds. The design builds on the game's existing weapon and globe layers. Its hardest part is money. Any air cost paid in ASCEND, the game's token, changes the economy, so it needs a financial review and should wait for the token redesign. The visual layer looks feasible with one instanced batch per aircraft type, but no performance figure has been measured, so every target here is a goal to test. Nothing in this document has been simulated or balanced, and every number is untested.

## 1. Summary: what players would see, and three decisions first

A player would open the armory and find aircraft beside missiles: fighters grouped by generation, bombers, attack aircraft, helicopters, drones and defence systems. A **sortie** is one mission flown by one aircraft or a small group. It would take off from a base, follow a curved route over the globe, and strike or be intercepted at a target plot. Before a bomb lands, the globe would show a target reticle and a countdown, as it already does for incoming battles. A hit would **suppress** the plot, meaning its output and defence drop for a fixed window, and would cause damage that costs ASCEND to repair. Reach would depend on **base capacity** (how many aircraft a base can hold and launch), so buying aircraft alone would not extend an empire. Commanders would change how well each aircraft type performs, and each faction would receive a **doctrine** bonus on one air class. A doctrine is a standing bonus that a faction chooses for one kind of unit ([Guild Order, HOI4 doctrine](https://guildorder.com/games/hoi4/wiki/air-force-doctrine), fetched).

The owner must make three decisions before any code is written.

**Decision 1: what air does to a plot.** The recommendation is suppression and damage only, never a change of ownership. This matches the project's rule that existing land is never confiscated (owner rule of 2026-12-25). It also means a large air force cannot buy territory in one stroke.

**Decision 2: which resource pays for air, and when.** The recommendation is to write every air cost as a multiple of the existing reference drone cost, so the economy mode scales it, and to hold any change to ASCEND earning or spending until the token redesign and a financial review are complete. The options are ASCEND only, a new non-tradeable in-game resource, or no cost in the first version. The last option tests how the air layer feels without touching money at all, and it is the cheapest first step.

**Decision 3: realism, names and first-release scope.** The recommendation is generic game classes modelled on public aircraft families, not real named aircraft, with the first release limited to a visual prototype behind a flag that defaults off. Real names raise licence, accuracy and brand questions that this research did not answer.

## 2. Current state

The current implementation is summarised privately by the owner; this document describes the design needed.

## 3. Aircraft and weapons catalogue (public-reference level)

This catalogue names classes and their public roles only. It gives no guidance, targeting or manufacturing detail. Where a figure is unverified, it is marked. Where no source was reviewed, the class is marked as a gap.

**Fighters, by generation.** Public sources use five generations, with a sixth in development, but their date bands disagree. One encyclopedia gives first generation from the 1940s to the 1950s and fifth from the 2000s to the 2020s ([Fighter aircraft](https://en.wikipedia.org/wiki/Fighter_aircraft)). Another gives fourth from 1975 to 2005 and fifth from 2005 onward ([Jet fighter generations](https://en.wikipedia.org/wiki/Jet_fighter_generations)). A trade article gives different early dates again ([ClearanceJobs, 2026](https://news.clearancejobs.com/2026/05/26/from-the-f-22-to-the-f-47-how-fighter-jets-evolved-across-six-generations/)). The term "fifth generation" is said to be a manufacturer's marketing label, but the sources disagree on who coined it, so this is unresolved. The game should pin one scheme in its data.

| Class | Public-reference role and features | Source |
|---|---|---|
| Gen 1 jet | Early jet with straight or unswept wings and guns as the main weapon | [Jet fighter generations](https://en.wikipedia.org/wiki/Jet_fighter_generations) |
| Gen 2 | Afterburning jet reaching about Mach 2, with swept wings and early radar or infrared missiles | [Jet fighter generations](https://en.wikipedia.org/wiki/Jet_fighter_generations); [ClearanceJobs, 2026](https://news.clearancejobs.com/2026/05/26/from-the-f-22-to-the-f-47-how-fighter-jets-evolved-across-six-generations/) |
| Gen 3 | Turbofan with pulse-Doppler radar, often built as multirole from the start | [Jet fighter generations](https://en.wikipedia.org/wiki/Jet_fighter_generations) |
| Gen 4 | Fly-by-wire controls, digital avionics, infrared search, a fighter-first role; the F-16 is the example for blended wing-body shapes | [Jet fighter generations](https://en.wikipedia.org/wiki/Jet_fighter_generations) |
| Gen 4.5 (label) | Gen 4 with active electronically scanned radar and better sensors; the label is an intermediate one | [Jet fighter generations](https://en.wikipedia.org/wiki/Jet_fighter_generations) |
| Gen 5 | Stealth shaping, sensor fusion, fighter and ground-attack roles in one airframe; some have supercruise (sustained flight above the speed of sound without afterburner) | [Jet fighter generations](https://en.wikipedia.org/wiki/Jet_fighter_generations); [ClearanceJobs, 2026](https://news.clearancejobs.com/2026/05/26/from-the-f-22-to-the-f-47-how-fighter-jets-evolved-across-six-generations/) |
| Gen 6 (proposed) | Crewed fighter teamed with uncrewed "loyal wingman" aircraft; the first flights are expected in the early 2030s | [ClearanceJobs, 2026](https://news.clearancejobs.com/2026/05/26/from-the-f-22-to-the-f-47-how-fighter-jets-evolved-across-six-generations/) |

A claimed combat radius above 1,000 nautical miles for the sixth-generation fighter appeared only in a search summary. It is **unverified** and has been left out of the design.

**Bombers.** Bombers are long-range aircraft built to carry large payloads, usually against bases, factories and cities. Strategic bombers are the long-range class, and tactical bombers are smaller and shorter-range, overlapping with attack roles. Size labels (heavy, medium, light) are subjective ([Bomber](https://en.wikipedia.org/wiki/Bomber)). Later bombers flew low to evade radar, and strategic bombers have moved toward stealth ([Bomber](https://en.wikipedia.org/wiki/Bomber)).

**Attack aircraft.** Attack aircraft are built for close air support and for strikes that must survive strong low-level defences. Strike fighters have largely replaced older fighter-bomber concepts ([Attack aircraft](https://en.wikipedia.org/wiki/Attack_aircraft)).

**Helicopters.** Attack helicopters are armed helicopters whose main job is to strike ground targets, including vehicles grouped together. Their tandem cockpit (crew one behind the other) presents a narrow front ([Attack helicopter](https://en.wikipedia.org/wiki/Attack_helicopter)). Utility and transport helicopters have not yet been reviewed, so they are a **gap**.

**Drones.** Uncrewed aircraft are grouped by size and altitude. The US defence scheme runs from Group 1 to Group 5. Industry labels separate medium-altitude long-endurance aircraft (roughly up to 30,000 ft) from high-altitude long-endurance aircraft ([Unmanned aerial vehicle](https://en.wikipedia.org/wiki/Unmanned_aerial_vehicle)). Loitering munitions are classed separately in the same article. Surveillance drones fit the long-endurance class.

**Transports.** Military transport aircraft have not yet been reviewed. This is a **gap**, and transports should be left out of the first release until they are sourced.

**Air-launched and bomb weapons.** Bombs divide into unguided and guided. Most air-dropped munitions in the 1991 Gulf War were unguided ([Guided bomb](https://en.wikipedia.org/wiki/Guided_bomb)). Guided bombs are defined by a smaller circular error probable than unguided bombs, meaning the radius within which about half of shots land ([Guided bomb](https://en.wikipedia.org/wiki/Guided_bomb)). Cluster munitions are unguided weapons that release many smaller submunitions. They were used in the 1991 and 1999 conflicts ([Guided bomb](https://en.wikipedia.org/wiki/Guided_bomb)), and they carry humanitarian controversy that this research did not cover, so whether to include them at all is an owner decision. Glide bombs are unpowered guided weapons and are excluded from the missile class ([Air-to-surface missile](https://en.wikipedia.org/wiki/Air-to-surface_missile)). A satellite-guided bomb kit appears in a search summary only, so its performance figures are **unverified** and are not used.

Missiles divide by role. Air-to-air missiles split into short-range, visual-range weapons and beyond-visual-range weapons that use radar ([Air-to-air missile](https://en.wikipedia.org/wiki/Air-to-air_missile)). Air-to-surface missiles include anti-ship, anti-radiation, anti-tank and land-attack or cruise types, and most are standoff weapons, meaning they are launched well away from their target ([Air-to-surface missile](https://en.wikipedia.org/wiki/Air-to-surface_missile)). Cruise missiles are uncrewed, fly on aerodynamic lift and come in subsonic, supersonic and hypersonic speed bands ([Cruise missile](https://en.wikipedia.org/wiki/Cruise_missile)). The game should use these as abstract tiers rather than copy real performance figures.

**Defence systems.** Air defence is layered. Long-range surface-to-air missile systems cover wide areas and are heavy and fixed or semi-mobile. Medium-range vehicle-mounted systems keep pace with ground forces. Short-range systems and portable missile launchers cover low-level threats and points such as airfields and ships ([Surface-to-air missile](https://en.wikipedia.org/wiki/Surface-to-air_missile)). Anti-aircraft guns were the standard weapon until the 1950s, when guided missiles became dominant ([Anti-aircraft warfare](https://en.wikipedia.org/wiki/Anti-aircraft_warfare)). Close-in weapon systems are the last-ditch point defence for ships and key sites. They are gun, missile or hybrid types, and some add short-range missiles because a gun alone may not stop a fast missile in time ([Close-in weapon system](https://en.wikipedia.org/wiki/Close-in_weapon_system)). Radar, electronic warfare and the cost and reload trade-offs of these systems have not yet been reviewed, so those are **gaps**.

**Visual traits that can be sourced.** A few traits are documented. Attack helicopters have a tandem cockpit and stub wings. Early fighters had straight wings and second-generation fighters had swept wings. Some attack aircraft are twin-engined and heavily armoured ([Attack aircraft](https://en.wikipedia.org/wiki/Attack_aircraft)). Engine count separates single-engine, twin-engine and four-engine aircraft, which is useful for silhouettes. Contrails, launch flashes, smoke and bomb-drop trails have no source yet. Any such effect in the game is a design choice, not a real-world fact.

## 4. Game design (proposal, untested)

Every value in this section is a proposal. No value has been simulated, and no balance result exists. Every number must pass the project's battle simulator, and later the full verification run, before it is trusted.

**Tiers and costs.** Each class is priced as a multiple of the reference drone cost, so the price moves with the economy mode. The table gives multiples only. The absolute ASCEND value comes from the economy configuration when the game is built.

| Tier | Class | Game role | Cost (multiple of drone cost) |
|---|---|---|---|
| 1 | Interceptor | Fast air-to-air, defends one region | 3x |
| 2 | Fighter | Contests air superiority in a region | 6x |
| 3 | Gunship or attack aircraft | Strikes ground units and plot defences | 10x |
| 4 | Strategic bomber | Suppresses or damages structures on a plot | 25x |
| 5 | Drone (surveillance or armed) | Long-endurance watch and light strikes | 4x (proposal, no source for the value) |
| Missile | Cruise and loitering munitions | Single-shot strike, using existing catalogue entries | Per existing spec |

Each sortie would cost 5 percent of the unit's cost, plus a repair cost to clear suppression. That repair cost is also set as a multiple of the drone cost. Helicopters would sit in the gunship tier, and transports are excluded until they are sourced.

**Roles and what each class does well.** Interceptors are short-range and agile, so they suit defence against nearby threats. Fighters hold a region's air superiority. Gunships and attack aircraft are the close-support class, built to survive low-level defences, so the counter must be dense at low altitude ([Attack aircraft](https://en.wikipedia.org/wiki/Attack_aircraft)). Strategic bombers carry the largest payloads and are the most expensive class. Drones give cheap reconnaissance and can reveal plot defences before a strike.

**Soft counter matrix (illustrative, untested).** Each cell multiplies damage dealt. Apart from two zeros, values stay between 0.25 and 2.0, and every class keeps a non-counter route so no class is helpless.

| Attacker \ Defender | Fighter | Interceptor | Gunship | Bomber | Structures and ground |
|---|---|---|---|---|---|
| Fighter | 1.0 | 1.25 | 1.25 | 1.0 | 0.25 |
| Interceptor | 0.75 | 1.0 | 0.5 | 1.75 | 0 |
| Gunship | 0.5 | 0.5 | 1.0 | 0.5 | 1.5 |
| Bomber | 0.25 | 0.25 | 0.5 | 0.5 | 2.0 |
| Surface-to-air battery | 1.0 | 0.5 | 1.5 | 1.75 | 0 |

The matrix contains two zeros, which act as hard limits: interceptors and batteries deal no damage to structures. A zero removes a player's choice, so both should be tested first. Each cell needs a one-line reason shown in the interface, so the counter is named when it happens. Reference designs argue for clear counters, since Eve Online's capital-ship rework sets "clear counter-gameplay" as a goal for each superweapon ([Eve Online, capital rework](https://www.eveonline.com/article/reworking-capital-ships-and-thus-it-begins), fetched).

**Commander and faction modifiers.** The game's existing attribute system already has a point budget, a per-stat cap, a soft cap and tradeoffs, which limit how far any build can go. Its tension pairs suggest a natural mapping for air. **Range against guidance** suits standoff missiles, because reach costs precision. **Interception against firepower** suits anti-air builds, because defence costs raw offence. **Firepower against logistics** could govern how hard a strike hits and how quickly the base reloads. A faction doctrine should touch one air class only, following the doctrine model in [Guild Order's HOI4 notes](https://guildorder.com/games/hoi4/wiki/air-force-doctrine). A doctrine that rewards bomber play gives little to a faction that never builds bombers, and that is the intended choice. Total modifiers per stat should be capped at about plus or minus 25 percent, and no modifier should push a cost below the tier's floor. Every bonus needs a visible counter that stays available at full strength. Strategy essays argue that uncounterable endgame units are a balance risk even when rarely reached, and that asymmetric strengths are fair only when players can respond ([Wayward Strategy, 2021](https://waywardstrategy.com/2021/07/21/is-rts-balance-overrated/), fetched).

**Sortie caps and reach.** Each faction gets a daily sortie cap. The starting proposal is six sorties per faction per day, chosen to match the owner's six-plots-per-day limit for AI land purchases. This is a placeholder with no source, and it must be tuned by simulation. The cap applies to human and artificial players alike, and artificial players get no exemption. Reach follows base capacity. An airbase is a building with an ASCEND cost, and its tier sets range in plot-hops. Buying aircraft grants no reach by itself, which blocks the snowball where an air purchase also buys territory.

**How air changes a plot.** Air operations set a plot to suppressed for a fixed window, which reduces its output and defence and raises its repair cost. The window length is untested, and a placeholder of a few hours should be tested. Damage lowers the plot's defence and output until repaired. Only ground presence or ordinary purchase changes ownership.

**Regional air superiority.** Air superiority is held, not stockpiled. A region's air state is recomputed from the fighters and interceptors that remain there, and it decays as sorties are flown. This follows the regional-contest model in the HOI4 doctrine notes ([Guild Order](https://guildorder.com/games/hoi4/wiki/air-force-doctrine), fetched).

**Refit delay and anti-air floor.** Switching a unit's loadout should take time, so players cannot swap counters faster than the design can respond. Eve Online's capital rework names instant refitting as a balance breaker, since anything brought to a fight "can be countered in seconds" ([Eve Online](https://www.eveonline.com/article/reworking-capital-ships-and-thus-it-begins), fetched). No air class should reach zero damage against every defender, and every air class needs at least one cheap ground counter. Reference games show always-hit anti-air and unanswerable air as the main failure mode ([Supreme Commander, TV Tropes](https://tvtropes.org/pmwiki/pmwiki.php/Videogame/SupremeCommander), search summary only).

**Human-only subplots.** Air must not target, build on or strike subplots as an artificial player's action. Human subplot strikes are a separate design question and are out of scope here (owner rule of 2026-12-25).

**What the simulation must show before trust.** The project's battle simulator should run each tier against each counter cell across a range of commander builds and faction doctrines. It should report the minimum damage each class takes from its cheapest counter. It should report cost per kill for each defence against each air tier, because reference games show anti-air can be too cheap. It should test whether the sortie and reach caps stop a leading faction from turning an early air lead into territory-free dominance. It should test airbase throughput under the production economy values. No result from these runs exists yet.

## 5. Visual plan

**What the player sees.** The sequence for one bombing sortie is as follows. The target plot shows a reticle and a countdown, reusing the existing pre-resolution reticle. An aircraft takes off from a base and climbs along a precomputed curved route. A great-circle arc, the shortest path over a sphere, is the standard look for flights over a globe ([Google Maps deck.gl ArcLayer example](https://developers.google.com/maps/documentation/javascript/examples/deckgl-arclayer), search snippet). The aircraft releases a bomb, which falls on a short arc, and the impact produces a burst and a brief suppression marker on the plot. A missile leaves a trail of dashes along its route. Defenders fire tracers from the ground toward the attacker, and an interception produces a smaller burst. The player should always be able to read who attacked, what was hit, and why it was stopped.

**Camera and readability.** The camera should not follow every sortie by default, because a fast-moving plane can confuse a player at globe scale. An optional follow mode can be offered for a single sortie. At long range, aircraft should draw as points or silhouettes rather than full models, since most will be under a pixel wide ([three.js LOD](https://threejs.org/docs/pages/LOD.html), fetched; the sizing point is inference). The existing weapon layer already hides itself when the camera is close, and the air layer should follow the same pattern. A time-scale control should let players slow or pause a sortie. Each faction should be colour-coded, and labels should appear for the selected sortie only. Colour contrast of icons against terrain has not been researched, so it is **unverified**.

**Reduced motion.** Under reduced motion, a flight should jump or fade rather than travel its arc, and a bomb should show its impact marker without a falling animation or screen shake. The interface should offer a setting for players whose system preference is not set. This follows the accessibility guidance: WCAG 2.3.3 (a Level AAA criterion) allows interaction-triggered motion to be disabled unless it is essential ([W3C, Understanding 2.3.3](https://w3.org/WAI/WCAG21/Understanding/animation-from-interactions), fetched). The CSS query for the preference is `prefers-reduced-motion` ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion), search snippet), and scripts read it through `window.matchMedia` ([Primer](https://primer.style/accessibility/design-guidance/motion-and-animation), search snippet). Sound can still carry an event, but audio accessibility has not been researched.

**Performance budget (targets to measure, not measured results).** The targets below are goals for a test on a named laptop and a named phone. They are not results.

| Measure | Laptop target | Phone target |
|---|---|---|
| Frame rate | 60 fps | 30 fps floor |
| Live aircraft drawn at once | 250 | 100 |
| Simultaneous impact effects | 24 | 8 |
| Draw calls for the whole air layer | 20 or fewer | 20 or fewer |

The 60 Hz frame time of about 16.7 ms is general knowledge, not a sourced figure. No measured frame-time data on any device exists yet, so these numbers must be measured before they are treated as limits.

**Instancing approach.** Each aircraft type should use one instanced mesh, which is one shared shape drawn many times with a different transform for each copy ([three.js InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html), fetched). The documentation says this "will help you to reduce the number of draw calls." Each aircraft's position comes from a precomputed route, so the per-frame cost is one matrix write per live aircraft, and the cost scales with live aircraft, not with plots. The instance matrix must be flagged for update after writes, and the bounding sphere must be recomputed after instances move, or aircraft can be culled while visible ([three.js InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html), fetched). Level of detail should switch by camera distance, with a small hysteresis value to stop flicker at the boundary ([three.js LOD](https://threejs.org/docs/pages/LOD.html), fetched). Impact effects should come from a fixed, pooled set, not one object per plot. A third-party instancing library advertises culling and level of detail, but its licence has not been checked, so it is not recommended until checked ([npm, @three.ez/instanced-mesh](https://www.npmjs.com/package/%40three.ez%2Finstanced-mesh), licence unverified).

**Known platform risks.** An old WebKit bug reported very slow instanced draw calls on one iPhone model, and a later comment says a Metal-backed path fixed it. The bug is marked resolved, but no current benchmark was found, so phone performance must be measured on real devices ([WebKit Bugzilla 218949](https://bugs.webkit.org/show_bug.cgi?id=218949)). Mobile guidance advises offering quality settings and budgeting memory conservatively ([MDN, WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices), fetched). The WebGPU renderer is still described as experimental, with a WebGL 2 fallback that may lack some features ([three.js WebGPU renderer manual](https://threejs.org/manual/en/webgpurenderer), fetched). The first version should avoid WebGPU compute and use CPU-side instancing.

**Audio timing.** Impact sounds should be scheduled on the audio clock, with a short lookahead, so visuals and sounds line up ([web.dev, audio scheduling](https://web.dev/articles/audio-scheduling), fetched). The lookahead should be raised on high-latency machines.

## 6. Roadmap in phases

Each phase ends at a gate, and no phase starts until the previous gate passes. The owner approves each phase.

| Phase | What happens | Gate that must pass | Owner approval |
|---|---|---|---|
| 1. Design lock | Owner answers the three decisions and the scope questions in section 9. Numbers stay as named parameters. | Written answers recorded in the project handoff note | Yes, owner answers each |
| 2. Data model and pure tests | Aircraft, weapon, tier and cap types as pure functions, tests written first | Every new test fails before the change and passes after; full verification passes on the exact head; no change to ASCEND configuration | Routine if no money changes; yes for any economy file |
| 3. Faction and commander modifiers | Pure functions for doctrines and commander builds | Simulation sweep shows no class without a visible counter; no modifier exceeds the cap | Yes, to accept the caps |
| 4. Server settlement | Sorties and impacts settled through the existing damage path, idempotent, behind a flag that defaults off | Reconciliation tests; no double-application on retry; full verification pass | Yes, and financial review if any ASCEND is spent or earned |
| 5. Visual prototype behind a flag | Client layers for flights, drops, trails and impacts, flag off by default | Screenshot evidence on the local stack; reduced-motion check; no mock data on plot or HUD surfaces | Yes, to show the prototype |
| 6. Performance measurement | Frame time, live-aircraft count and draw calls on a named laptop and a named phone | Numbers recorded with device and browser; targets met or revised with the owner | Yes, owner provides the phone |
| 7. Playtest | Owner plays the flagged build on the local stack | Playtest notes with a clear pass or fail per feature; no deployment | Yes, owner plays |
| 8. Owner review and enable decision | Decision whether to turn the flag on for players | Full verification pass; independent review where money is involved; per-merge approval | Yes, always |

*Section 7, the internal delivery plan, is kept in the private version.*

## 8. Risks

| Risk | What could go wrong | Mitigation | Source |
|---|---|---|---|
| Balance snowballing | A leading faction converts air into territory and wins by stacking | Reach by base capacity, daily sortie caps, held regional superiority | [Wayward Strategy, 2021](https://waywardstrategy.com/2021/07/21/is-rts-balance-overrated/), fetched |
| Unanswerable air | An air class has no cheap counter, or a counter is always-hit | Minimum damage floor, a cheap ground counter for every class, simulation of the minimum | [Supreme Commander, TV Tropes](https://tvtropes.org/pmwiki/pmwiki.php/Videogame/SupremeCommander), search summary |
| Cheap anti-air | Defences are so cost-efficient that air becomes meaningless | Cost-per-kill test for each defence, tuned before any release | [Ashes design guide](https://www.stardock.com/games/article/503850/the-official-design-guide-for-ashes-of-the-singularity-escalation-v30), fetched; the specific cost claim in a search summary is unverified |
| Performance on phones | Frame drops with many aircraft on older devices | Live-aircraft cap, level of detail, measured phone target | [WebKit Bugzilla 218949](https://bugs.webkit.org/show_bug.cgi?id=218949); [MDN](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) |
| Readability | Players cannot tell who attacked or why | One-line counter reason, target reticle, selected-sortie labels | [Eve Online](https://www.eveonline.com/article/reworking-capital-ships-and-thus-it-begins), fetched; design inference |
| Licences | Borrowed models, libraries or names carry terms that block release | Generic classes; check licences before any copy; no real names without legal review | Not checked; licence of a third-party instancing library unverified |
| Economy change | Air costs in ASCEND alter the token economy and need review | Multiples of the reference drone cost; no ASCEND flow change until the token redesign and financial review | Owner rule for financial changes |
| Mixed AI rules | Air becomes a way to bypass the AI land limits | Sortie cap applies to AI; air never transfers ownership | Owner rule of 2026-12-25 |

Two smaller points need checking. How suppression interacts with existing production rules has not been checked. Adding commander and faction inputs to weapon launches would be a data change to the player profile, so it should be a separate, reviewed step.

## 9. Owner questions

1. Should air only suppress and damage plots, never change ownership? (Recommended: yes.)
2. Should the first version cost nothing, cost ASCEND as multiples of the reference drone cost, or use a new non-tradeable resource?
3. Should any air cost wait until the token redesign and a financial review are complete? (Recommended: yes.)
4. Should the aircraft be generic game classes or real named types? Real names raise licence and accuracy questions.
5. Is the first release a cosmetic prototype, a prototype with game effects, or both behind a flag?
6. Should cluster-type munitions be included at all, given their humanitarian controversy?
7. Which faction doctrines should exist, one per air class?
8. What daily sortie cap should each faction start with? The placeholder is six.
9. How long should suppression last? The placeholder is a few hours.
10. Should a player be able to follow one sortie with the camera, or should camera movement stay off by default?
11. Which device set defines the phone target: a named model, or a range of models?
12. Who will run the independent financial review, and when in the schedule will it happen?

## 10. Limits

**What was not verified.** Every figure marked unverified is unverified. These include the sixth-generation combat radius, the satellite-guided bomb figures, the anti-air cost ratio reported for one reference game, and the Civilization interception numbers, which come from an older patch context. Several reference-game claims rest on forum posts, fan wikis and search snippets. Wikipedia pages were read through summaries, some of them truncated, so later sections of several articles were not read. Transport aircraft, utility helicopters, airborne early warning aircraft, radar and electronic-warfare detail have not been reviewed. Some primary developer sources could not be opened at all.

**Missing postmortems and performance data.** No game postmortem on air strikes has been read. No measured frame time, instance count or phone benchmark exists for this game or for any comparable one. The three.js version used by the build has not been checked against the version discussed in the sources.

**Licence checks not done.** The licences of the three.js ecosystem libraries, the globe library's dependencies, the deck.gl library and the third-party instancing library have not been checked. No code was copied from any source.

**Nothing was run, changed or pushed.** This public version summarises private research notes. No test, build, simulation or server was run, and no repository file was changed, committed or pushed. No web page was opened in this session; every web claim comes from the research and is marked with its source. No key, secret or environment file was opened.

## Conclusion

The most useful finding is structural. The design fits the game's existing layers: a weapon catalogue, a damage path for plots, a globe with telegraph, impact and projectile layers, and a player attribute system with tension pairs. The design adds three things: an aircraft class, commander and faction inputs to weapon launches, and a money decision. The design that fits the project's rules is one where air pressures plots without taking them, where reach follows base capacity, and where a faction or commander changes how a sortie fights rather than how many it can fly. Every number above still needs a simulation and a measured frame budget before anyone trusts it.
