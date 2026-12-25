# 2026-12-25: Continuum shadow mode, a synthetic territory you can play (local only)

`script/continuum-shadow.ts` starts a throwaway PostgreSQL, plays one synthetic territory on it with the game's own functions, and
gives the same history to the external engine after every action. The page `/lab/continuum?view=sandbox` shows both answers.

- **Frontier decides, the engine only watches.** The engine is a child process without a database address. Its answer is sent to
  the page and stored nowhere; plot, base and inventory are read before and after each engine run and must be identical.
- **Never part of the game.** Only the local script imports the routes. They answer 404 unless `CONTINUUM_SHADOW=true`,
  `CONTINUUM_LOCAL_LAB=true`, `APP_ENV=local`, and the request comes from this machine. The game server has no such route.
- **One clock.** In that process `Date.now()` starts at a fixed moment and moves only when the player waits, so the same actions
  give the same numbers, and `replay` can prove it.
- **Verdicts.** Differences are exact fractions. "Rounding" is only used below a bound worked out from the number of float64
  operations and the size of the numbers. Whole collected units have no allowance.
- **What it shows.** Upgrading yield, sabotage, its end, terraforming and orbital strikes make Frontier apply the new rate to time
  that has already passed. That is a known defect with its own separate, unmerged repair. Nothing is repaired here.
- The end of a sabotage runs at the first possible moment; in the game a periodic cleanup does it up to a minute later.
- Rare-drop draws are fixed so that nothing drops: rolls are counted, items are not compared.
