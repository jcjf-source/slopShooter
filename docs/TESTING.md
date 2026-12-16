# Development and verification

## Reproduce a build

The runtime is plain ES modules. The repository contains the prepared files, so editing gameplay or running the server requires no bundler. To change assets or run the development checks, install the pinned development dependencies with `npm ci` and make Playwright's Chromium available with `npx playwright install chromium`.

| Command | Purpose |
| --- | --- |
| `npm run vendor` | Rebuild the local Three.js module, loader, fonts and licence files after changing the Three.js imports or versions |
| `npm run sound` | Regenerate three mono PCM banks and the hashed cue table from the synthesis patches in `scripts/sound/` |
| `npm run portraits` | Render transparent kit previews from the models used by the squad |
| `npm run test:all` | Run logic, range, rendering budget, progression, audio and interaction checks |
| `npm run stress` | Measure the CPU time of a fixed 1,800-target encounter in Node |
| `node tests/tuning.mjs --report` | Compare measured damage for the six weapons with stock and modified behaviour across 108 range scenarios |
| `node tests/audio.mjs --write` | Render stereo WAV comparisons to `.qa/` using the real Web Audio graph in Chromium |
| `node tests/browser.mjs 390` | Focus the browser suite on the 390-pixel portrait layout |
| `node tests/browser.mjs live` | Exercise the normal animation clock, pause and resume |

The interaction tests create a separate profile and local origin for each size. They exercise keyboard and two-finger controls, pause on focus loss, the firing range, mod and loadout selection, routes, operation results, daily play, the shop and persisted settings. The scripted checks step the animation clock explicitly. The live smoke test uses normal browser timing. Chromium uses software WebGL, so a phone layout passing is evidence about the controls and UI. Measure GPU speed, thermals and real speaker output on physical phones separately.

## Playthroughs

Use `node tests/playthrough.mjs op 1` to exercise all operations on Standard. The simulation runs the same combat update at 30 Hz and acts on visible targets, relays, gates, nearby attacks, upgrades and Overdrive. The test player moves, recruits and uses abilities. Its choices are one reproducible strategy. They do not approximate a first-time player's success rate.

| Variable | Effect |
| --- | --- |
| `TIER=0`, `1` or `2` | Standard, Veteran or Nightmare |
| `TARGET_GATES=1` | Move right earlier to charge more gates |
| `RESERVE=1` | Swap to the supplied reserve at deployment |
| `SWAP=1` | Use Quickdraw after every perfect dash |
| `HIGH_RISK=1` | Pick the dangerous sector every time |
| `HZ=60` | Change the combat update rate |

PowerShell examples for fresh shells

```powershell
$env:TIER = '2'
$env:SWAP = '1'
node tests/playthrough.mjs op 1 gauntlet
```

```powershell
$env:HIGH_RISK = '1'
node tests/playthrough.mjs horde 1 rifle,shotgun,laser,machinegun,sniper,rocket 100
```

The Horde test unlocks the starting kits and allows weapon gates. For a separate comparison that fixes the weapon throughout, use `node tests/balance-sim.mjs --mode=weapons --runs=5 --max-wave=15 --fast`. Use `node tests/idle.mjs 16 60` to sample unattended play. `npm run sim:overflow` accelerates progression through wave 1,000 with an abstract model and an immortal squad. It checks numerical limits separately from the real combat loop.

## Sound checks

The banks contain original 44.1 kHz patches. Their content hashes are part of the URLs. Attack variations, mechanical follow-through, rotary and beam loops, hit textures, sector ambience and the adaptive score share a limited number of voices per bus. Combat, loot, music and visual randomness use separate streams.

`node tests/audio.mjs solo live tour overdrive --write` produces a stock comparison, a combat excerpt, a tour of the seven scores and a 36-second all-mod stress mix. The six-weapon order is Pulse Rifle, Gatling Storm, Scatter Cannon, Hyper Railgun, Cluster Pods and Prism Beam. The stock, phone and mod renders use three seconds per weapon. Overdrive uses two seconds per setup across three passes. Additional tests check silent intervals, cue cancellation during swaps, repeated impact requests, maximum voice counts and peak levels. The offline renders leave system playback and volume untouched.

## Before sharing

Keep `version.json` and all three version strings in `index.html` aligned. Verify the static copy over HTTP with the browser network set to local assets only. Run the game from the same origin to continue an existing save, or transfer it with Export and Import. The development server is intended for local testing.
