# Officer careers (experimental)

Branch `feat/officer-evolution`, on top of `perf/velocity-2` (`5760ee0`). Local only: no push, no public pull request, no deployment.
Off by default. It exists only with `APP_ENV=local` and `OFFICER_EVOLUTION=true`; `OFFICER_EFFECTS=false` keeps the careers and
switches every effect off, for comparison.

## Scope

Officers the player already has gain a career: rank, attributes, a specialisation, qualifications, courses, a post on land or in a
subplot, and an issued weapon. The free Commander, Genesis doctrines, recruitment, prices, minting and payments are untouched.

## What existed before (audit)

| Part | State before | Now |
|---|---|---|
| Officer (`players.commanders`): name, tier, attack bonus, 12 h rest | Used in battles | Unchanged, and still the only officer record |
| Officer defence bonus | Shown to players, read by no rule | Not used here either. It is not shown in the new screens |
| Officer special ability | A label without a rule | Unchanged, not shown in the new screens |
| Genesis doctrine and its ten traits | Personality; players are told it gives no bonus | Unchanged and still true |
| Weapons (`players.weapon_profile`) | Belong to the player | An officer can carry one; it still belongs to the player |
| Academy | Lessons for the player | Unchanged. Officer courses are separate, inside the officer's own rooms |
| Rank, experience, training, assignment, officer equipment | Missing | New |
| Subplots | Produce nothing by any rule; they matter in defence | A garrison adds defence. No production was invented |

"Archetype" already means three things in the game (doctrine, weapon build, subplot type), so an officer's build is called a
**specialisation**.

## Architecture

- `shared/officers.ts`: every number and rule. Pure. The screens preview with it and the server decides with it.
- `server/officers/service.ts`: changes, one transaction each. `config.ts`: the two switches.
- `shared/territory.ts`: production, storage, power and construction accept an optional `crew`. Without one the result is identical.
- `client/src/components/game/officers/`: the rooms in the Headquarters, and the post board that also stands in a territory's window.

A client sends only choices. Ratings, effects, costs and eligibility are worked out again on the server.

## Data and migration

`0025_officer_careers.sql` only adds: `officer_records`, `officer_posts` (one row per post, so one officer per post),
`officer_log` (append-only), and a nullable `territory_bases.crew`. Two triggers end posts when `owner_id` changes on a plot or
subplot. No existing row is changed.

**The migration must be applied before this code runs, also with the feature off:** the base query selects the new column. Without it every
base fails to load.

**Rollback:** switch the feature off (the three tables are not read then). To remove it: drop the two triggers and their function, the three
tables and the `crew` column, after going back to code that does not select it.

## Ranks

Rank is separate from ratings. Experience comes only from time in a post (5 an hour), attacks led (40), attacks won (40 more) and
courses (each repeat teaches less). It cannot be bought.

| Rank | Experience | Qualifications (best level) | Leadership courses | Attributes to | Territories |
|---|---:|---|---:|---:|---:|
| Second Lieutenant | 0 | | | 60 | |
| First Lieutenant | 100 | | | 64 | |
| Captain | 300 | 1 (Qualified) | 1 | 70 | 1 |
| Major | 600 | 2 (Qualified) | 1 | 75 | 1 |
| Lieutenant Colonel | 1,000 | 2 (Specialist) | 2 | 80 | 2 |
| Colonel | 1,600 | 3 (Expert) | 2 | 84 | 3 |
| Brigadier General | 2,400 | 3 (Expert) | 3 | 88 | 4 |
| Major General | 3,400 | 4 (Master) | 3 | 91 | 5 |
| Lieutenant General | 4,600 | 4 (Master) | 4 | 93 | 6 |
| General | 6,000 | 5 (Legendary) | 4 | 95 | 8 |

### Can an officer advance without fighting?

Yes. No rank asks for an attack or a victory; a test takes one officer from Second Lieutenant to General with posts and courses alone.
A day in a post gives 120 experience. Two attacks in a day give 80 to 160.

**Open balance point.** Repeating Staff Studies always gives 10 experience for half an hour, which is 20 an hour and four times what a post
gives. Leadership and Gunnery behave alike with smaller amounts. An officer who only studies therefore rises fastest. Suggested: let
repeats fall to the hourly value of a post. Not changed, because it is a balance decision.

## Attributes and builds

Eleven attributes start at 40; each tier has 30 extra, spread over three of them. Points: 15, plus one per 25 experience, at most 160.
A step costs 1 point below 60, 2 below 75, 3 above. At most two attributes can pass 80. Confirmed points return only through the
Reassessment course. Loyalty is not an attribute, because no rule would use it.

## Effects (provisional; approved by the owner for the isolated experiment, 2026-12-29)

Aptitude is 70% main attribute and 30% supporting attribute: nothing at 40, all of it at 95.

| Post | Attributes | Adds | Most from attributes | With mastery |
|---|---|---|---:|---:|
| Territory Commander (Captain) | command, defense | all production | 3% | 5% |
| Construction Chief (First Lieutenant) | engineering, logistics | shorter construction | 8% | 10% |
| Mine Director | production, engineering | iron, crystal | 8% | 10% |
| Farm Director | production, research | food | 8% | 10% |
| Power Director (First Lieutenant) | engineering, production | fuel, power supply | 8% | 10% |
| Quartermaster | logistics, command | storage | 8% | 10% |
| Research Director (First Lieutenant) | research, intelligence | research | 8% | 10% |
| Garrison Officer | defense, tactics | one defence level at defense 60 | | |

- Limits: one officer per post; 15% per resource on one territory; one defence level per territory or subplot.
- Leading an attack: at most +10 power (one troop is worth 10) from attributes (5), a weapon they are trained for (3) and
  qualifications (4). Rest after an attack is at most 15% shorter.
- Weapons need proficiency 45, 55, 65 or 75 by tier. Defensive batteries cannot be carried into an attack.

### With and without officers

One base (Plains, richness 80, Headquarters 3, Mine 3, Power Plant 3, Farm 2, Warehouse 2, Research Facility 2), every post filled, worked
out with the game's own rules:

| Crew | Iron/h | Crystal/h | Fuel/h | Food/h | Research/h |
|---|---:|---:|---:|---:|---:|
| Nobody | 1,152 | 144 | 720 | 900 | 240 |
| All ratings 55 | 1,186 | 148 | 742 | 927 | 247 |
| All ratings 70, Specialist | 1,239 | 155 | 775 | 968 | 258 |
| Ceiling: all 95, Legendary (no officer can reach this) | 1,325 | 166 | 828 | 1,035 | 276 |

## Time

- Before a post, a rating or an awarded qualification changes anything, the base is settled to that moment under the old crew. The
  change counts from then on. Fractions, stored goods above the limit, a running construction and reward progress are kept.
- A construction keeps the end time it was started with.
- A battle takes the officers on both sides **once, at launch**. Whatever happens to them later, the battle does not change. The
  forecast reads the same figures, so it equals the launch.
- Switching `OFFICER_EFFECTS` with a restart applies to production since a base was last settled. It is meant for test games only.

## Assignments and land

| Event | Result |
|---|---|
| Plot sold, bought or captured | Every post on it ends in the same transaction; service stops at that moment; the new owner gets no officer |
| Subplot sold or lost in a strike | The garrison ends. Posts on the plot around it stay |
| Plot changes hands, subplot does not | The subplot garrison stays: it belongs to the subplot's owner |
| Building under construction | The post opens when it stands. The game has no demolition |
| Officer posted | Cannot lead an attack, train or take a second kind of post until relieved |
| Officer training or resting after an attack | Cannot be posted |
| Land under attack | No new officer can be posted there. Those already there stay |
| Reconnect or restart | Everything is stored; nothing is kept in memory |

## Security

- Every route requires the session's own player; the roster and the log are sent to their owner only.
- A target's defence forecast includes a posted officer's defence level, because the forecast must equal the launch. No name, rating or
  other detail of a rival's officer is sent.
- Locks are always taken in the order player, land, base, career rows. Two deadlocks were found and removed while testing this.
- Changes that spend something carry the version the player was looking at; a repeated confirmation spends nothing.

## Also changed

The notice about collectibles asked every 5 seconds, for every officer without one, for as long as the game was open. Eight officers used
up the player's request limit in under a minute. It now asks three times, then once a minute; a purchase or a retry still asks at once.

## Tests and performance

- 22 database tests (points, ownership, time, sales racing with assignments, battles, restart, feature off), 19 tests of the shared rules
  and 14 of the screens' logic. The `verify:full` stamp of the final commit is the record for everything else.
- The ten owner actions were done by clicks and keys on 1366x768 and 390x844, each step compared with the server; promotion, an awarded
  qualification and Escape on 1366x768.
- Demonstration game, one computer, one run of each: the officer desk opens in about 0.5 to 0.6 s, choosing an officer takes 0.15 s, one attribute
  step is drawn in 17 ms, also with 50 officers. The server lists 50 officers in 23 ms (26 kB) and gives a post and takes it back in 75 ms.
- The planet refresh carries nothing about officers, and the page asks for nothing about them until the desk or a territory is opened.

## Known limits

- Officers exist for players only. The computer players have none.
- Omitted because no rule would use them: loyalty, deep reconnaissance, combat medicine.
- The list of officers has no search. Up to 50 were tried.

## Owner decisions

Decided on 2026-12-29, for the experiment only: about 3% for a new and 8% for an experienced officer, a hard limit of 15%, one territory for a
Captain and three for a Colonel, ranks never for sale, and the feature in local main switched off. Its effects on the regular game wait for an
independent balance check.

Open: 1. The balance point about studying, above. 2. The other promotion requirements. 3. The limit of two attributes above 80, and points only returning through a course.
4. How many territories each rank can command. 5. Whether any of this is ever enabled in the regular game.
