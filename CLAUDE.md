# Slop Shooter — 3D Endless Horde Defense

Zero-build modular ES-module browser game designed for direct deployment on **GitHub Pages** (all asset paths use relative `./` prefixes, no bundler or external dependencies).

## File Structure

- `index.html` — Dual-canvas shell (`#glCanvas` for WebGL2 3D + `#uiCanvas` for 2D overlay), HUD, action bar, Level-Up Draft modal, Armory/Ascension/Achievements overlay, Menu/Pause/Game-Over overlays.
- `styles.css` — Cyberpunk glassmorphism UI, responsive HUD, rarity styling, draft cards, and modal grids.
- `src/utils.js` — `fmtNum` big-number formatter (`K`..`Dc` + scientific), multi-regime `waveScale(level)` for 10,000+ levels without `Infinity`, 7 shifting neon `BIOMES`, and minimal `mat4` library.
- `src/audio.js` — Procedural Web Audio synthesizer (weapon SFX, perk effects, pickups, rarity-scaled gate fanfares, achievement/game-over/warp stingers, draft and UI sounds, synth music). Music and SFX run through separate compressors into a peak limiter, big impacts duck the music, music is scheduled ahead on the audio clock, and high-rate SFX (`_can(key, cd, true)`) get a voice cap plus repetition attenuation.
- `src/data.js` — Data tables for 7 `RARITIES`, 6 `WEAPONS`, 8 `ENEMY_TYPES`, 6 `BOSS_TYPES` + `BOSS_AFFIXES`, 24 `LEVEL_PERKS`, 18 `UPGRADES`, 8 `ASCENSION_NODES`, and 20 `ACHIEVEMENTS`.
- `src/renderer.js` — `WebGLRenderer`: Instanced WebGL2 3D meshes (`box`, `diamond`, `prism`, `cylinder`, `trooper`), infinite scrolling neon corridor floor shader, instanced additive energy streaks/glows/rings, and 2-pass HDR Bloom + tone mapping + dynamic chromatic aberration post-processing.
- `src/overlay.js` — `UIOverlay`: 2D canvas synchronized to `renderer.project(...)` for floating damage numbers, shoot-to-upgrade gate frames & progress bars, ground telegraphs, elite/pylon HP bars, tactical radar, and touch joystick.
- `src/entities.js` — `Squad` (base-10 tier compression, Dash, regen), `Enemy`, `Boss` (multi-bar HP, 3 phases, shield pylons, sweeping lasers), `GatePair` (shoot-to-upgrade evolution), `Barrel`, and `Pickup`.
- `src/game.js` — Core simulation loop, spatial hash collisions, Super/Hyper-Crit math (`>100%` / `>200%` crit), Chain Lightning, Micro-Missiles, Singularity Vortexes, Sector Warp (restores the build saved in `save.warpSnaps` when a warp point was reached, else an enemy-HP-calibrated boost plus free drafts; every warp also guarantees a wave-scaled crowd-clear perk floor, full Overdrive, and a 10 s spawn ramp), Ascension, and `localStorage['squadSurgeV2']` persistence.
- `src/main.js` — Input manager, `UIController` modal/HUD bindings, save export/import, and `requestAnimationFrame` loop (`window.game` exposed).

## Controls

- **WASD / Arrows / Touch**: Move squad
- **Mouse / Auto-Aim `[T]`**: Aim (soldiers auto-fire)
- **Space / Right-Click**: Phase Dash (invulnerability + optional Dash Nova)
- **E**: Overdrive Surge (charged by kills)
- **F**: Recruit Soldiers with coins
- **G**: Toggle Manual vs. Auto-Draft on Level Up (`1`–`5` picks cards)
- **P / Esc**: Pause · **M**: Mute · **R**: Restart
