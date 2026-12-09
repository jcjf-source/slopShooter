# Endgame Ideas: Research & Vote (2026-12-09)

**Problem:** once a player is smashing through levels, Slop Shooter is just number-go-up. There's no end game, and progress doesn't feel meaningful.

**Method:**
- Five research agents each studied one family of games:
  - survivor-likes
  - roguelite meta-progression
  - idle/incremental prestige
  - ARPG/looter endgames
  - gate-runner and horde games
- Their ~30 ideas were merged into the 17 below.
- Three voters ranked them, each spreading 10 points (max 4 per idea) and vetoing one idea:
  - a hardcore min-maxer
  - a casual short-session player
  - a pragmatic designer who checked costs against the code

## Results

| Rank | Idea | Min-maxer | Casual | Designer | **Total** |
|---|---|---|---|---|---|
| 1 | **F. Perk Evolutions + Limit Break** | 3 | 4 | 3 | **10** |
| 2 | **A. Heat (opt-in stacking difficulty)** | 3 | – | 4 | **7** |
| 3 | **J. A real finale / win condition** | – | 2 | 2 | **4** |
| 4 | E. Relic / Glyph chase | 2 | 1 | – | 3 |
| 5 | H. Codex + Hidden Synergies | – | 2 | – | 2 |
| 5 | D. Directive challenge runs | 2 | – | – | 2 |
| 7 | B. Daily Breach (seeded daily run) | – | 1 | – | 1 |
| 7 | C. Arcanas / Artifacts | – | – | 1 | 1 |

**Vetoes:**
- **N. Singularity** (2 vetoes): it's the largest build, and it adds more number-go-up.
- **L. Boss Rush Week** (1 veto): a preset build skips the drafting that players enjoy.

**Recommended build order (designer):**
1. Limit Break (about an evening's work)
2. Heat
3. Finale

**Best pairings:**
- **Heat + Finale** (designer, roguelite research): Hades' Pact structure, where Heat raises the bar on a real win.
- **Heat + Evolutions** (min-maxer): harder constraints force sharper builds.
- **Evolutions + Codex** (casual): surprise in a run turns into collection progress.

### Code notes from the designer review
- **Dead drafts:** when every perk is maxed, `openDraft` sets `pendingDrafts = 0` and level-ups stop paying out (`src/game.js` ~758-762). Limit cards would slot into that branch. Evolutions can extend the duo check in `_applyPerk` (~803).
- **Heat reward hooks:** `medalsEarned` (~2187) and `ascensionCoresAt` (~2207).
- **Heat modifier knobs:**
  - `rollRarity` minIdx/luck (`src/data.js` ~24)
  - boss affix picks (`src/entities.js` ~513)
  - `_resetRuntime` (`src/game.js` ~258)
- **Size corrections:**
  - **B (Daily Breach)** is S/M. A seeded stream for drafts, gates, affixes and biome order is enough. Full determinism isn't achievable anyway: the frame timestep varies and combat rolls use `Math.random`.
  - **E (Relics)** is L: it needs an item system, save schema changes, slot UI, and hooks into the hot combat loops.
  - **D (Directives)** largely overlaps A + C.

## The 17 ideas

**A. Heat / Breach Protocols** (proposed by 5/5 agents) — S/M
- **What:** opt-in stackable modifiers chosen before a run. Examples: extra boss affixes, gates one rarity lower, no Recruit, Dash cooldown ×2, a 4th Mega-Boss phase.
- **Rewards:** total Heat multiplies Medals and Cores. The best Heat cleared is recorded per weapon. Some cosmetics are Heat-gated.
- **Inspired by:** Hades Pact of Punishment, Slay the Spire Ascension, 20 Minutes Till Dawn Darkness, Last Epoch Corruption, BTD6 CHIMPS.
- **Pitfall:** Dead Cells' Boss Cells were one big difficulty cliff. Keep steps small and player-chosen.

**B. Daily Breach (seeded daily run)** (4/5) — S/M
- **What:** a date-seeded run with fixed biome order, gate rolls, draft offers and boss affixes, plus 2–3 fixed modifiers. No meta upgrades apply.
- **Tracking:** local best score and a streak counter. Players share a seed+score code string.
- **Inspired by:** Slay the Spire Daily Climb, Nova Drift dailies, DRG: Survivor Anomaly Dives.

**C. Arcanas / Artifacts** (3/5) — S/M
- **What:** pick one rule-changer at the start of a run. Examples:
  - "squad capped at 100, but each soldier ×100"
  - "crit can't exceed 100%, but every crit spawns a Vortex"
  - "no XP: perks only from gates"
  - "boss every level"
  - "every enemy is a Mitosis Pod"
- **Unlocks:** hidden in-run secrets with cryptic hints.
- **Inspired by:** Vampire Survivors Arcanas, Risk of Rain 2 Artifacts, Balatro decks.

**D. Directive challenge runs** (2/5) — M
- **What:** fixed challenge runs with a broken rule and a target level ("2-card drafts", "no gates", "Burn/Cryo/Tesla only").
- **Reward:** clearing one grants a permanent rule-bending reward instead of stats ("Gates keep 1 tier across levels", "Duos need 1 fewer perk").
- **Inspired by:** Antimatter Dimensions challenges, BTD6 CHIMPS.

**E. Relic / Glyph chase** (2/5) — L
- **What:** Mega-Bosses drop build-changing Relics ("Dash leaves a Vortex", "Chain Lightning can Hyper-Crit", "Tier-4+ soldiers merge into a Titan").
- **Structure:** each boss type has its own loot table, so players can farm a specific drop. One slot to start, with more unlocked via Ascension.
- **Inspired by:** Destiny exotics, Diablo 3 legendary powers, Antimatter Dimensions glyphs.

**F. Perk Evolutions + Limit Break** (3/5) — M (Limit Break alone: S)
- **Evolutions:** a maxed duo pair offers an Evolution card that changes how the pair plays (Tesla Arc + Rail Penetration → "Storm Lance").
- **Mastery:** per-perk mastery unlocks evolved cards.
- **Limit Break:** once everything is maxed, drafts offer open-ended Limit cards instead of nothing.
- **Inspired by:** Vampire Survivors evolutions and Limit Break, BTD6 Paragons.

**G. Weapon Aspects** (1/5) — M
- **What:** each weapon gets 2–3 rule-changing Aspects, unlocked at Heat milestones on that weapon.
  - Railgun "Gatebreaker": shots pierce and upgrade gates.
  - Pulse Rifle "Purist": no drafts, but every gate rolls Fabled+.
- **Inspired by:** Hades Aspects, Balatro decks. Pairs with A.

**H. Codex + Hidden Synergies** (2/5) — S/M
- **What:** a collection grid: perk × weapon pairings, duos found, boss+affix kills, and a bronze/silver/gold best level for each.
- **Discovery:** 6+ hidden duo/triple synergies, shown as "??" until revealed with a fanfare on first trigger.
- **Inspired by:** Binding of Isaac unlocks, Hades Duo boons, Survivor.io collections.

**I. Feat Board / Sector Contracts** (1/5) — S/M
- **What:** 50+ specific quests ("kill Dread Knight without dashing", "L200 with Scatter Cannon only", "trigger Thermal Shatter 500×").
- **Reward:** unlocks content, not flat stats.
- **Inspired by:** Halls of Torment quests, DRG: Survivor hazard goals.

**J. A real finale / win condition** (2/5) — M/L
- **What:**
  - a scripted climax at L100: "Core Breach" against the Overlord's true form, with all boss kits rotating, then a victory screen. Endless continues as an optional Overrun.
  - and/or a L1000 "Void Reaper" arena scored on damage dealt or time survived.
- **Inspired by:** Hades, Slay the Spire and Balatro (a real win that Heat raises), the Vampire Survivors Reaper and its "DPS singularity" moment.

**K. Breach Rifts (timed push mode)** (1/5) — S/M
- **What:** pick a Rift Tier, clear a kill quota against a timer, then kill a guardian.
- **Score:** best tier is the headline number.
- **Inspired by:** Diablo 3 Greater Rifts.

**L. Boss Rush Week** (1/5) — S/M
- **What:** a single Mega-Boss with stacked affixes and a preset build.
- **Score:** time-to-kill per boss/affix combination, with Normal and Elite tiers.
- **Rotation:** the featured boss changes weekly by date.
- **Inspired by:** BTD6 Boss Events.

**M. Ascension Tree with exclusive paths** (1/5) — M
- **What:** a branching tree replaces the 8 flat nodes, with exclusive paths:
  - Horde: soldier count
  - Elite: few soldiers, huge crit
  - Arcane: Tesla, Vortex, Drones and Missiles
- **Respec:** costs Cores.
- **Inspired by:** Antimatter Dimensions Time Studies, Realm Grinder factions.

**N. Singularity: second prestige layer + automation** (1/5) — L
- **What:** at ~L1000, a reset that also wipes Ascension.
- **Reward:** unlocks systems, not stats: a 7th weapon, a new Overdrive mode, new biomes, and automation.
- **Inspired by:** Clicker Heroes Transcendence, Antimatter Dimensions Eternity.

**O. Sector Atlas** (1/5) — L
- **What:** a branching node map replaces linear Sector Warp. Nodes are themed, and Atlas points buy passives.
- **Goal:** a pinnacle boss that carries every affix.
- **Inspired by:** Path of Exile Atlas, Last Epoch Echoes.

**P. Odyssey Gauntlet** (1/5) — M
- **What:** a weekly chain of 4–5 short legs. Squad, MK and perks carry over between legs, and losses persist.
- **Inspired by:** BTD6 Odysseys.

**Q. Seasonal Weekly Mechanic** (1/5) — S/M
- **What:** a date-seeded weekly twist plus 5 challenges that award cosmetics.
- **Inspired by:** Diablo 3 seasons, Path of Exile leagues.

## Research themes
- **Players pick the challenge.** Opt-in difficulty (Hades, Slay the Spire, 20 Minutes Till Dawn, Brotato) is the most widely praised way to keep an endless game alive.
- **Rewards should change rules, not add flat stats.** Critics call slow stat drip "grindy" (DRG: Survivor, Halls of Torment), and players dismiss Diablo 4's Paragon boards as "mobile game" filler.
- **The power curve needs a climax.** Soulstone Survivors' endless mode was faulted for never building to a showdown. Vampire Survivors' Reaper fight is the counterexample.
- **Maxed builds must still have choices.** This is why Vampire Survivors added Limit Break. Brotato's endless mode is faulted for the build stopping growing around wave 12.
