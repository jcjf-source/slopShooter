# Development and verification

## Reproduce a build

The runtime is plain ES modules. The repository contains the prepared files, so editing gameplay or running the server requires no bundler. To change assets or run the development checks, install the pinned development dependencies with `npm ci` and make Playwright's Chromium available with `npx playwright install chromium`.

| Command | Purpose |
| --- | --- |
| `npm run vendor` | Rebuild the local Three.js module, loader, fonts and licence files after changing the Three.js imports or versions |
| `npm run sound` | Regenerate four mono PCM banks and the hashed cue table from the synthesis patches in `scripts/sound/` |
| `npm run portraits` | Render kit and enemy portraits from the game models. Use `node scripts/portraits.mjs --enemies` for the Codex alone |
| `npm run test:all` | Run logic, range, rendering budget, progression, audio and interaction checks |
| `npm run stress` | Measure the CPU time of a fixed 1,800-target encounter in Node |
| `node tests/tuning.mjs --report` | Compare measured damage for the six weapons with stock and modified behaviour across 126 range scenarios |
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

### Endless Horde checks

- `node tests/lanes.mjs` checks split-wave scheduling, movement around the divider, in-flight shots, gate ownership, front rewards and all six kits. At 20, 30, 60 and 120 updates per second it exercises the crossing in both directions, pause, boost timers and divider clearance. Extra cases cover gate spacing and timing on a fast clear with up to four outstanding rewards, late gate collection, lane orders during the crossing and cleanup of a knocked-back Brute.
- `node tests/specialists.mjs` checks the Custodian rally, Harrier jump, Leech tether and Bellkeeper pulse at multiple frame rates. It exercises burst resistance, vulnerability after stun or severing a tether, and expiry of the one-use landing armour.
- `node tests/pressure.mjs` checks delayed adaptation, recovery after losses, temporary boosts, supply limits, siege hull damage and warp support.
- `node tests/balance-sim.mjs --mode=meta --runs=5 --max-wave=24 --json` compares five spending strategies using the same series of seeds. This includes the actual career payouts and purchases. A result at the test cap indicates that the pilot reached the cap.
- Set `MID_ACCOUNT=1` or `MAX_ACCOUNT=1` for upgraded playthroughs. Leave both unset to run without permanent upgrades.

## Sound checks

The arsenal, events and electronic instruments use 44.1 kHz samples. The cathedral bank holds synthesized choir syllables and five organ stops, filtered and downsampled to 22.05 kHz. Each bank declares its sample rate in the generated cue table. Their content hashes are part of the URLs. Attack variations, mechanical follow-through, rotary and beam loops, hit textures, sector ambience and the adaptive score share a limited number of voices per bus. Combat, loot, music and visual randomness use separate streams.

`node tests/audio.mjs solo live tour overdrive --write` produces a stock comparison, a combat excerpt, a tour of the seven scores and a 36-second all-mod stress mix. The six-weapon order is Pulse Rifle, Gatling Storm, Scatter Cannon, Hyper Railgun, Cluster Pods and Prism Beam. The stock, phone and mod renders use three seconds per weapon. Overdrive uses two seconds per setup across three passes. Additional tests check silent intervals, cue cancellation during swaps, repeated impact requests, maximum voice counts and peak levels. The offline renders leave system playback and volume untouched.

Run `node tests/audio.mjs chapters --write` to hear the first seven Horde track changes at 30 updates per second with ambience, combat audio and boss entrances. For the soundtrack sampler run `node tests/audio.mjs sampler --write`. Use `node tests/audio.mjs crossing opening mobile --write` to hear both bridge movements and compare the opening on full-range and small-speaker settings. To hear complete game arrangements, run `node tests/audio.mjs track0 boss0 track4 --bars=128 --write`. Indices run from 0 to 6. The live controls and the offline renders use the same Web Audio graph. `node tests/score.mjs` also checks full arrangements under ordinary, Colossus, draft, boss and Overdrive conditions. It checks that each track keeps its own instruments, stays within the music voice budget and wraps without clock drift.

## Before sharing

Keep `version.json` and all three version strings in `index.html` aligned. Verify the static copy over HTTP with the browser network set to local assets only. Run the game from the same origin to continue an existing save, or transfer it with Export and Import. The development server is intended for local testing.
