# Slop Shooter

A Three.js horde shooter for desktop and touchscreens. All runtime art, audio, fonts and code are included. Serve the files over HTTP in a browser with WebGL 2 and Web Audio.

## Start playing

With Node installed, run `node server.mjs` in this folder and open [localhost on port 8080](http://localhost:8080/). The server also accepts a `PORT` environment variable. A static host can serve `index.html`, `styles.css`, `version.json`, `src/` and `assets/` together under the same path. No build or account is required to play.

Start with **Vanguard** and keep **Scatter Cannon** in reserve. The squad fires automatically. On the left, clear the horde. On the right, shoot a gate to improve its reward, then cross it. Look for the weapon model or stat symbol inside the gate. When the wave clears, the belt speeds up to deliver the remaining rewards in order. If an enemy breaks through, defend the front of the formation. Stand inside a relay until the ring fills for another reward.

On **Twin Rifts**, the conveyor moves to the centre. Watch the next-wave hint as the last enemies fall. You can still collect a late gate before the bridge moves. Once it starts moving you have 1.4 seconds to pick a lane before the horde returns. Tap **Left**, **Gates** or **Right** above the bridge, or press J, K or L. The squad travels at normal speed. You can steer manually at any time. The striped line marks where the two sides meet. Enemies past that line can be hit from either side. Earn five extra medals per side by letting fewer than 12 troops cross. The first split waves are 4 and 8. Later sectors have three each, with positions chosen from the run seed.

On wave 6, watch for the orange flank warning. A group breaks through closer to you. Clear the marked group within four seconds to earn two weapon marks. A new weapon gate puts the previous weapon in reserve. Both slots keep the current mark and rarity.

## Controls

| Action | Keyboard and mouse | Touch |
| --- | --- | --- |
| Move | WASD or arrows | Drag on the field |
| Aim | T toggles auto-aim and mouse aim | With auto-aim, a second drag takes over until you lift. In manual mode use the left half for movement and the right for aim. |
| Select a lane on Twin Rifts | J, K or L | Tap Left, Gates or Right |
| Dash | Space or right click | Dash |
| Swap | Q | Swap |
| Overdrive | E | Overdrive |
| Recruit | F | Recruit |
| Auto-recruit or auto-perks | R or G | Bottom toggles |
| Perk choice or reroll | 1–5 or R during a draft | Choose a card or Reroll |
| Sector route | 1 or 2 | Select a route |
| Pause | P or Escape | Pause |
| Mute | M | Sound button or pause settings |

Time a **perfect dash** as a shot or marked strike is about to reach you. Swap within 1.65 seconds for **Quickdraw**, which adds 50% damage and skips spin-up, focus buildup or the first rail charge. A perfect dash in the boss lane can also break a shield or counter the boss. The charge meter unlocks **Overdrive**. Save it for waves of incoming fire or a boss opening.

## Find a favourite

| Weapon | Strongest moment | Tradeoff | Mastery mods |
| --- | --- | --- | --- |
| Pulse Rifle | Third pulse has extra critical chance and pierce | Ordinary hits struggle against armour | Duet, Echo |
| Gatling Storm | Hold a lane and build up to full speed | Dashing and changing lanes cost spin | Gyro, Furnace |
| Scatter Cannon | Close-range bursts can interrupt Brutes | The wide fan loses power over distance | Lance, Quake |
| Hyper Railgun | Pierce armoured columns in one line | Charging makes a miss costly | Snap, Nova |
| Cluster Pods | Twin arcing launches hit tightly packed groups | Travel time and shields | Comet, Meteor |
| Prism Beam | Hold a steady line through shields and earn 70% more gate charge | Turning costs focus and heavy armour resists the beam | Fork, Iris |

In **Firing Range**, test any stock weapon or mod regardless of unlocks. Try **Solo** to isolate the weapon audio. The range measures actual damage over a rolling four-second window, excluding overkill. Range sessions do not grant career progress.

| Key | Range function |
| --- | --- |
| 1–6 | Select a weapon in the order above |
| Q | Cycle Swarm, Armour, Shields, Column, Siege and Twin Rifts |
| C | Change distance |
| V | Change rarity |
| F | Change squad size |
| B | Cycle stock and both mods |

## Read the horde

**Codex → Enemies** shows the new threats and opens Twin Rifts practice. These encounters and the threat meter apply to Endless Horde. Operations and Daily Breach keep their own wave plans.

| Enemy | First encounter | Counter |
| --- | --- | --- |
| Siege Colossus | Wave 2 | Break a plate to interrupt a salvo. Focus fire on the exposed core. Overlapping blasts have diminishing returns. |
| Custodian | Wave 3 | Kill the green standard bearer to stop the rally or strip the speed boost from its escort. |
| Harrier | Wave 7 | Step out of the orange landing zone, or stun it before impact. |
| Leech | Wave 8 | Dash to sever the purple tether before it drains charge or active Overdrive. |
| Bellkeeper | Wave 11 onward | Interrupt the chime. If the gold ring escapes, dash through it or move beyond its reach. |

The four specialists arrive with **landing armour**. Their segmented health bars turn white when it breaks. Stuns and severing a Leech tether strip this protection early. The armour only works once, so it stays off even if the enemy attacks again.

Every three waves, the horde reviews your sustained damage and recent losses. Clean waves and rapid squad growth raise threat. Heavy losses that weaken the squad bring relief. A new upgrade gives you an advantage before the next review. Overdrive and temporary fire-rate boosts are excluded. At threat 5, each **+** signals another layer of resistance earned through a near-flawless streak. Pause to see the next review wave.

## Build a career

- **Endless Horde** offers seven optional difficulty modifiers, six perk duos with further evolutions, bosses every five waves and a route choice every ten. Auto-perks takes the standard route. High-risk sectors have their own attack patterns and can earn a core. Beat wave 100 to bank rewards or enter Overrun.
- **Operations** have 12 scenarios in Standard, Veteran and Nightmare. Each supplies its own kit and rules. Clear the mission, complete the field goal and beat par to earn all three stars. Only new stars pay the bonus. Select **Next op** to preview the following mission.
- **Daily Breach** rotates at midnight UTC. The date sets the starting weapons, rules, objectives, wave plan, gates and drafts. Records stay on the device.
- **Mastery** follows the starting kit for the whole run. At 2,000, 15,000 and 75,000 kills, earn medals and improve swap recovery and Quickdraw duration for Horde. The first two ranks unlock mods. Operations and Daily Breach use supplied stock weapons.
- **Armoury** spends medals on upgrades. Ascension becomes available after reaching wave 50 and trades the current medals and standard upgrades for permanent cores. Sector Warp restores checkpoint builds. Check the confirmation panel before ascending.

Progress lives in browser storage under `squadSurgeV2`. Use the Armoury export and import controls to move saves across browsers, ports or devices. Display, audio and automation preferences live separately under `slopDisplay`.

## Performance and audio

**Auto** starts touch devices on Balanced and desktop on Ultra. It reduces resolution and effects under sustained pressure, then recovers after a stable interval. **Eco** skips the volumetric and bloom passes. **Balanced** uses six depth-aware scattering steps. **Ultra** uses twelve, edge smoothing and dynamic shadows. All three use the same combat rules. Reduced motion suppresses recoil and camera shake.

Open **Settings → Soundtrack** to hear each piece, try its **Boss mix** or **Pin in game**. Tap **Pinned** again to restore automatic changes. Endless Horde opens each sector with a synth track and changes ensemble on the fifth and eighth waves. The first sector goes from **Black Current** to **Furnace Rite** to **Vespers**.

| Ensemble | Tracks | What to listen for |
| --- | --- | --- |
| Darksynth | Black Current · 94 BPM, Night Ferry · 82 BPM, Caustic · 102 BPM | A distorted bass chase, a half-time nocturne and a broken industrial groove |
| Pipe organ | Furnace Rite · 92 BPM, Red Procession · 72 BPM | Running passages over a pedal bass, then a broad chorale with rising descants |
| Choir | Vespers · 64 BPM, Tenebrae · 68 BPM | Low unaccompanied chant and two answering choirs |

The audio engine starts on interaction. It has separate master, weapon, effects and score levels and a small-speaker mix. Each track has a 128-bar arrangement and responds to bosses, perk drafts and Overdrive. Synthesized voices and organ pipes play through a stereo hall. Cue timing uses the Web Audio clock. The art and recording notes are in [Art](docs/ART.md) and [Developer checks](docs/TESTING.md).

The local Three.js and Barlow Condensed distributions retain their [Three.js licence](assets/vendor/three-LICENSE.txt) and [font licence](assets/vendor/barlow-LICENSE.txt).
