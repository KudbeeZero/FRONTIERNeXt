# Sound of FRONTIER

## Where it comes from
Composed for this game and computed by [script/soundtrack](../script/soundtrack): `synth.mjs` is the orchestra (every instrument is calculated), `score.mjs` the music, `render.mjs` the export. There are no samples, no recordings, no downloads and no paid service, so nothing needs a licence.
Render again with `node script/soundtrack/render.mjs [id or kind …]`; it needs ffmpeg. The same source gives the same music.

## State
| Part | State |
| --- | --- |
| Music, 21 pieces | Complete arrangements with a beginning, development and end, played by synthesised instruments. **Not** recorded by an orchestra, not mixed or mastered by a person. |
| Surroundings, 9 beds | Procedural, 41 s each, overlapping by 5 s |
| Effects, 20 | Procedural |
| Missing | Longer versions (see the target column); live players for strings, horns and choir if wanted |

No piece is temporary. What could not be judged here is taste: the levels, notes and endings are measured, but only a listener can say whether a piece is good.

## Music
All pieces use one theme (`THEME_A`, `THEME_B`, `CALL` in the score). "Next" is the moment the following piece may come in while the last chord still rings.

| Title | Where | Length | Target | Next | Loudness (LUFS) |
| --- | --- | --- | --- | --- | --- |
| The Last Frontier | Main theme | 2:36 | 4:30 | 146.67 s | -19.2 |
| A World Awakens | Opening | 1:28 | 2:30 | 80 s | -19.4 |
| Beneath Alien Skies | The planet | 2:27 | 6:00 | 137.14 s | -21.8 |
| The Quiet Distance | The planet, second piece | 2:18 | extra piece | 128 s | -22.2 |
| First Settlement | Your base | 1:51 | 4:00 | 104.35 s | -19.8 |
| The Commander's Oath | Command Headquarters | 2:14 | 4:30 | 126.32 s | -18.9 |
| Architects of Tomorrow | Academy | 1:51 | 4:00 | 102.86 s | -20.5 |
| Forged in Steel | Armory | 1:44 | 3:30 | 98.18 s | -19.8 |
| The Living Economy | Marketplace | 1:47 | 4:00 | 100 s | -20.3 |
| Gathering Storm | War Room | 1:55 | 4:30 | 108 s | -19.3 |
| Worlds at War | Battle | 1:53 | 5:00 | 106.67 s | -17.1 |
| Hold the Line | Defending | 1:48 | 4:00 | 101.54 s | -18.5 |
| Against All Odds | Battle, second piece | 1:43 | 4:30 | 97.39 s | -17.5 |
| Rise of a Civilization | Victory | 0:43 | 3:00 | 35 s | -16.3 |
| What Remains | Defeat | 1:01 | 3:30 | 52 s | -20.9 |
| Beyond the Horizon | A chapter completed | 1:14 | 5:00 | 66 s | -18.7 |
| Choose Your Destiny: Sentinel | Doctrine | 1:00 | 3:00 for all five | 53.33 s | -18.3 |
| Choose Your Destiny: Phantom | Doctrine | 1:00 | 3:00 for all five | 53.33 s | -18.1 |
| Choose Your Destiny: Reaper | Doctrine | 1:00 | 3:00 for all five | 53.33 s | -18.1 |
| Choose Your Destiny: Architect | Doctrine | 1:00 | 3:00 for all five | 53.33 s | -18 |
| Choose Your Destiny: Diplomat | Doctrine | 1:00 | 3:00 for all five | 53.33 s | -17.8 |

## Format
WebM with Opus, 48 kHz stereo: 96 kbit/s for music, 64 for the rest. Together 27 MB, of which a visit loads only what it plays. Older Safari versions without WebM audio stay silent. Loudness is set per role: the planet about -22 LUFS, battles about -17, surroundings about -30. Peaks are measured from the finished sound and tested to stay below -0.5 dB. `client/public/audio/audio-manifest.json` holds all of this for the game.

## How the game uses it
- `client/src/audio/scenes.ts` decides, from what is on screen, which pieces and surroundings belong there. Pure and tested.
- `engine.ts` plays: music streams, short effects are decoded once. Pieces shared by two scenes simply go on; a piece left less than three minutes ago continues where it was. Fades: music 2.8 s, surroundings 4 s, the first sound of a visit 3.5 s.
- `director.ts` collects the facts and holds what may only sound once.
- `settings.ts` keeps the player's volumes in the browser (`frontier:audio`).

Rules:
- Nothing loads or sounds before the player's first click or key.
- Only facts the player can already see are used. An attack on the player sounds because the banner shows it; hidden movements never do. Battles between others are silent.
- The sound of an action is named in the action's `meta.sound` and plays when the server has confirmed it (`lib/queryClient.ts`). A refusal has its own sound.
- An alarm, a chapter and a result sound once per browser, not again after a reload.
- In a second tab, only the tab in use plays.
- A missing file is skipped. With none left it is quiet, and the game goes on.

Listen to everything at `/soundtrack`.

## Giving another copy of the game the voices

Recordings and voice examples are private and never committed, so a fresh checkout has none. Copy them from a
backup folder (made with `voices.mjs backup <folder>`) or from another checkout's `client/public/audio/voices`:

    node script/voices/voices.mjs import <folder>

No key and no network are needed, and only sound files and their lists are copied. Rebuild to include them in a
built game. An isolated dev or QA copy never needs the API key.
