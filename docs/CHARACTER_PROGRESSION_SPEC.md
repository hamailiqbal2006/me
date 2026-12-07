# ME. — Character Progression Universe Specification (`Phase 02.2A`)

**Document Status:** Authoritative Specification *(Phase 02.2A Complete — Pending User Visual & Creative Approval)*  
**Core Engine Integration:** Consumes `@me/progression` (`ProgressionStandingSnapshot` + `ProgressionDomainEvent[]`) and `@me/contracts` (`packages/contracts/src/characters.ts`) as a pure projection layer without mutating XP curves, anti-farming caps, or rank rules.  
**Commercial IP Notice:** Internal personal prototype only (`isCommercialDistributionAuthorized: false`). Commercial distribution requires formal IP licensing or pack swap via the modular `CharacterDefinition` theme adapter.

---

## 1. Overview & Separation of Concerns

Phase `02.2A` replaces the earlier abstract sculptural rank artwork concept with a character-driven collectible progression universe inspired by the Marvel hierarchy—spanning grounded street-level operatives at Level `1` through cosmic entities at Level `100`.

Four strict architectural boundaries govern this layer:

1. **Zero Progression Math Mutation:** `@me/characters` does not compute XP formulas (`T(L) = 100(L-1) + 20(L-1)^2`), daily caps (`250 XP/day`), penalty immunities, or anti-farming logic. It acts purely as a deterministic presentation projection (`resolveCharacterProgressionState`, `resolveCharacterTransitionDirective`) driven by `@me/progression`.
2. **Modular Replaceable Theme Pack:** Character lore, colors, animations, and 3D renderers are isolated behind `CharacterDefinition` and `CharacterThemePackManifest` in `packages/contracts/src/characters.ts` and `packages/characters/`. Swapping in an alternative original or licensed theme pack requires zero core engine edits.
3. **Locked Rank Colour Preservation:** All six approved Vibrant Rank Identity tier palettes (`Origin`, `Motion`, `Discipline`, `Ascent`, `Mastery`, `Legacy`) remain isolated inside `apps/desktop/src/tokens/rankIdentity.ts` and never bleed onto ordinary `Today` workspace or Mineral Green XP bars.
4. **Zero `Today` Workspace Impact:** Interactive 3D rendering (`three@0.187.0` + `CharacterLabPanel.tsx`) is code-split behind `React.lazy()` and restricted strictly to the developer-only `DesignSystemPreview` tab (`?view=ds&section=characters`). Cold `Today` boot loads **0 bytes** of Three.js or character rig code.

---

## 2. Lifecycle State Model & Progression Edge Cases

`resolveCharacterProgressionState` and `resolveCharacterTransitionDirective` deterministically govern every progression state transition:

| State / Event | Behavior | Visual & Audio / Motion Rule |
|---|---|---|
| **Locked (`level > highestHistoricalLevel`)** | Character cannot be activated; preview displays a dimmed obsidian silhouette veil without revealing full color detail. | Dark matte silhouette material (`emissiveIntensity: 0`); zero fanfare. |
| **First-Time Unlock (`LEVEL_PROMOTED` / `TIER_PROMOTED` / `MAX_LEVEL_REACHED`)** | Triggered once per newly achieved highest standing (`isFirstTimeStanding`); recorded permanently in `unlockHistory` (`firstUnlockedAtUtc`, `unlockCount`). | Skippable bespoke ability entrance (`level_ordinary`, `tier_major` at L10/20/35/50, `milestone_rare` at L75/100). |
| **Multi-Level / Multi-Tier Skip** | Earning large batch XP (e.g., L19 -> L32) credits all intervening unlocks in `unlockHistory`, while `resolveCharacterTransitionDirective` coalesces the animation strictly onto the final destination hero. | Plays single entrance ceremony for destination level; never queues 10+ chained entrances. |
| **Demotion (`LEVEL_DEMOTED` / `TIER_DEMOTED`)** | Active spotlight steps down to the restored level via a dignified `demotion_transition` fade; **previously earned `unlockHistory` records up to `highestHistoricalLevel` are never deleted**. | Grounded, calm transition (`1.1s`, zero harsh sound or punitive flash). |
| **Reclaim Recovery (`LEVEL_RECLAIMED` / `TIER_RECLAIMED`)** | Ascending back to a previously achieved level emits `kind: 'reclaim'` and increments `unlockCount` + `lastReclaimedAtUtc`, distinguishing returning strength from a virgin first unlock. | Plays character `recoveryKey` surge without spoofing first-time unlock logs. |
| **Apex Max Level (`Level 100`)** | `isAtLegacyApex: true`, `nextLockedCharacter: null`; anchored on **The One Above All (`one_above_all`)**. | Milestone-rare prestige idle without phantom Level `101` target. |
| **Missing Asset Fallback** | Verified via `resolveRenderAssetMode` and `createCharacterController(..., forceFallback)`: smoothly renders an interactive 3D sculpted tier emblem tinted to the character's palette rather than failing or blanking. | Interactive rotating polygon totem matching `tierIndex` + energy ring. |

---

## 3. Complete 100-Level Character Progression Roster (`Level 1–100`)

Aligned strictly to the locked six-tier boundaries (`Origin` `1–9`, `Motion` `10–19`, `Discipline` `20–34`, `Ascent` `35–49`, `Mastery` `50–74`, `Legacy` `75–100`) using primary canonical Earth-616 / MCU baselines in `packages/characters/src/catalogue.ts`:

| Lvl | Tier | Character | Canonical Incarnation | Animation Family | Phase 02.2A Asset Mode |
|---:|---|---|---|---|---|
|   1 | ORIGIN | **Jimmy Woo** | FBI & Agents of Atlas Field Director (Standard Baseline) | `acrobatics` | Tier Sculpt Fallback |
|   2 | ORIGIN | **Sharon Carter (Agent 13)** | Senior S.H.I.E.L.D. Espionage Operative (Standard) | `acrobatics` | Tier Sculpt Fallback |
|   3 | ORIGIN | **Misty Knight** | Daughters of the Dragon / Stark-Engineered Bionic Arm | `mechanical_assembly` | Tier Sculpt Fallback |
|   4 | ORIGIN | **Colleen Wing** | Master Swordsman & Chikara Ch’i Focus (Earth-616) | `acrobatics` | Tier Sculpt Fallback |
|   5 | ORIGIN | **Kate Bishop (Hawkeye)** | Young Avengers & West Coast Investigator | `propulsion` | Tier Sculpt Fallback |
|   6 | ORIGIN | **Clint Barton (Hawkeye)** | Classic Avengers Veteran Marksman (Earth-616) | `propulsion` | Tier Sculpt Fallback |
|   7 | ORIGIN | **Natasha Romanoff (Black Widow)** | Red Room Variant Super-Conditioned Master Assassin (616) | `acrobatics` | Tier Sculpt Fallback |
|   8 | ORIGIN | **Frank Castle (The Punisher)** | Classic Marine Force Recon One-Man Arsenal (Earth-616) | `acrobatics` | Tier Sculpt Fallback |
|   9 | ORIGIN | **Matt Murdock (Daredevil)** | Man Without Fear — Classic Red Suit & Twin Billy Clubs (Earth-616) | `acrobatics` | Interactive 3D Prototype |
|  10 | MOTION | **Wilson Fisk (Kingpin)** | Crime Sovereign of New York — Peak Muscle Mass (Earth-616) | `superhuman_strength` | Tier Sculpt Fallback |
|  11 | MOTION | **Elektra Natchios** | Chaste & Hand Grandmaster Assassin (Earth-616) | `acrobatics` | Tier Sculpt Fallback |
|  12 | MOTION | **Sam Wilson (Captain America — Winged)** | EXO-7 Falcon Vibranium Wings & Shield (Earth-616) | `propulsion` | Tier Sculpt Fallback |
|  13 | MOTION | **Yelena Belova (White Widow)** | Autonomous Red Room & Thunderbolts Operative (616) | `acrobatics` | Tier Sculpt Fallback |
|  14 | MOTION | **Bucky Barnes (Winter Soldier)** | Infinity Formula & Cybernetic Left Arm (Earth-616) | `mechanical_assembly` | Tier Sculpt Fallback |
|  15 | MOTION | **Steve Rogers (Captain America)** | Golden-Standard Super-Soldier & Proto-Adamantium/Vibranium Shield (616) | `acrobatics` | Tier Sculpt Fallback |
|  16 | MOTION | **Shang-Chi** | Supreme Grandmaster of Kung Fu & Ch’i Duplication Mastery (616) | `acrobatics` | Tier Sculpt Fallback |
|  17 | MOTION | **Jessica Jones** | Alias Investigations — Unpolished Super-Strength & Flight (616) | `superhuman_strength` | Tier Sculpt Fallback |
|  18 | MOTION | **Scott Lang (Ant-Man)** | Modern Pym Particle Suit & Electronic Helmet (Earth-616) | `dimensional_transformation` | Tier Sculpt Fallback |
|  19 | MOTION | **Janet van Dyne (Wasp)** | Founding Avenger — Bio-Synthetic Wings & Wasp Sting (616) | `propulsion` | Tier Sculpt Fallback |
|  20 | DISCIPLINE | **T’Challa (Black Panther)** | King of the Dead / Vibranium Microweave & Kimoyo Tech (616) | `acrobatics` | Tier Sculpt Fallback |
|  21 | DISCIPLINE | **Luke Cage** | New Avengers Leader — Steel-Hard Skin & 25-Ton Tier (616) | `superhuman_strength` | Tier Sculpt Fallback |
|  22 | DISCIPLINE | **Danny Rand (Iron Fist)** | Immortal Weapon of K’un-Lun (Earth-616) | `superhuman_strength` | Tier Sculpt Fallback |
|  23 | DISCIPLINE | **Marc Spector (Moon Knight)** | Fist of Khonshu / Carbonadium Armor & Crescent Arsenal (616) | `acrobatics` | Tier Sculpt Fallback |
|  24 | DISCIPLINE | **Eric Brooks (Blade)** | Dhampir Vampire Sovereign Hunter (Earth-616) | `acrobatics` | Tier Sculpt Fallback |
|  25 | DISCIPLINE | **Rocket Raccoon** | Halfworld Cybernetic Weapons Genius (Earth-616) | `mechanical_assembly` | Tier Sculpt Fallback |
|  26 | DISCIPLINE | **Groot** | Adult Flora Colossus of Planet X (Earth-616) | `regeneration` | Tier Sculpt Fallback |
|  27 | DISCIPLINE | **Drax the Destroyer** | Post-Annihilation Sleek Hunter Incarnation (Earth-616) | `superhuman_strength` | Tier Sculpt Fallback |
|  28 | DISCIPLINE | **Gamora** | Cybernetically Augmented Deadliest Woman in the Galaxy (616) | `acrobatics` | Tier Sculpt Fallback |
|  29 | DISCIPLINE | **Kurt Wagner (Nightcrawler)** | X-Men Brimstone Dimension Teleporter (Earth-616) | `teleportation` | Tier Sculpt Fallback |
|  30 | DISCIPLINE | **Scott Summers (Cyclops)** | X-Men Field Commander — Ruby Quartz Visor (Earth-616) | `cosmic_energy` | Tier Sculpt Fallback |
|  31 | DISCIPLINE | **Hank McCoy (Beast)** | Blue Feline-Mutated X-Men Polymath (Earth-616) | `acrobatics` | Tier Sculpt Fallback |
|  32 | DISCIPLINE | **Peter Parker (Spider-Man)** | Classic Earth-616 Amazing Spider-Man (10-Ton+ Agile Icon) | `web_movement` | Interactive 3D Prototype |
|  33 | DISCIPLINE | **James Howlett (Wolverine)** | Adamantium-Bonded Mutant Berserker (Earth-616) | `regeneration` | Tier Sculpt Fallback |
|  34 | DISCIPLINE | **Wade Wilson (Deadpool)** | Weapon X Hyper-Healing Mercenary (Earth-616) | `regeneration` | Tier Sculpt Fallback |
|  35 | ASCENT | **Pietro Maximoff (Quicksilver)** | Terrigen/Mutant Supersonic Speedster (Earth-616) | `propulsion` | Tier Sculpt Fallback |
|  36 | ASCENT | **Remy LeBeau (Gambit)** | Guild Thief Kinetic Energy Master (Earth-616) | `cosmic_energy` | Tier Sculpt Fallback |
|  37 | ASCENT | **James Rhodes (War Machine)** | Heavy Stark Variable Threat Response Battle Suit (616) | `mechanical_assembly` | Tier Sculpt Fallback |
|  38 | ASCENT | **Otto Octavius (Doctor Octopus)** | Superior / Carbonadium Tentacle Mastermind (Earth-616) | `mechanical_assembly` | Tier Sculpt Fallback |
|  39 | ASCENT | **Norman Osborn (Green Goblin)** | Goblin Formula & Oscorp Glider Arsenal (Earth-616) | `propulsion` | Tier Sculpt Fallback |
|  40 | ASCENT | **Eddie Brock (Venom)** | Lethal Protector Symbiote — Classic Earth-616 Bond | `dimensional_transformation` | Tier Sculpt Fallback |
|  41 | ASCENT | **Reed Richards (Mister Fantastic)** | Earth-616 Supreme Polymath & Elastic Genius | `dimensional_transformation` | Tier Sculpt Fallback |
|  42 | ASCENT | **Ben Grimm (The Thing)** | Rocky Cosmic-Ray Brawler — Classic Earth-616 | `superhuman_strength` | Tier Sculpt Fallback |
|  43 | ASCENT | **Johnny Storm (Human Torch)** | Nova Flame Supernova Incarnation (Earth-616) | `propulsion` | Tier Sculpt Fallback |
|  44 | ASCENT | **Sue Storm (Invisible Woman)** | Hyperspace Psionic Shield Sovereign (Earth-616) | `psychic_energy` | Tier Sculpt Fallback |
|  45 | ASCENT | **Tony Stark (Iron Man — Bleeding Edge)** | Extremis / Model 37 Bleeding Edge Liquid Nanotech (616) | `mechanical_assembly` | Interactive 3D Prototype |
|  46 | ASCENT | **Piotr Rasputin (Colossus)** | Organic Osmium-Steel X-Men Juggernaut (Earth-616) | `superhuman_strength` | Tier Sculpt Fallback |
|  47 | ASCENT | **Rogue (Anna Marie)** | Wonder Man Ionic Baseline Absorption Era (Earth-616) | `superhuman_strength` | Tier Sculpt Fallback |
|  48 | ASCENT | **Emma Frost (The White Queen)** | Astonishing / Quiet Council Omega Telepath & Diamond Form (616) | `psychic_energy` | Tier Sculpt Fallback |
|  49 | ASCENT | **Charles Xavier (Professor X)** | Krakoan Mobile Cerebro Sovereign (Earth-616) | `psychic_energy` | Tier Sculpt Fallback |
|  50 | MASTERY | **The Vision** | Solar-Gem Synthezoid Avenger (Earth-616) | `dimensional_transformation` | Tier Sculpt Fallback |
|  51 | MASTERY | **Namor McKenzie (Sub-Mariner)** | Imperius Rex — Hydro-Empowered Atlantean Monarch (616) | `superhuman_strength` | Tier Sculpt Fallback |
|  52 | MASTERY | **Jennifer Walters (She-Hulk)** | Avengers Class-100 Tactical Gamma Titan (Earth-616) | `superhuman_strength` | Tier Sculpt Fallback |
|  53 | MASTERY | **Ororo Munroe (Storm)** | Regent of Arakko / Omega Atmokinetic Goddess (616) | `lightning` | Tier Sculpt Fallback |
|  54 | MASTERY | **Erik Lehnsherr (Magneto)** | Master of Magnetism — Earth-616 Omega Sovereign | `cosmic_energy` | Tier Sculpt Fallback |
|  55 | MASTERY | **Bobby Drake (Iceman — Omega Form)** | Thermodynamic Moisture-Immortality Omega Mutant (616) | `cosmic_energy` | Tier Sculpt Fallback |
|  56 | MASTERY | **Wong (Sorcerer Supreme — Sanctum)** | Grandmaster of Kamar-Taj & Sanctum Defender (MCU/616 Hybrid) | `magical_portals` | Tier Sculpt Fallback |
|  57 | MASTERY | **En Sabah Nur (Apocalypse)** | Celestial-Ship Augmented First Mutant Sovereign (616) | `dimensional_transformation` | Tier Sculpt Fallback |
|  58 | MASTERY | **Ultron (Primary Adamantium Era)** | Conquest / Annihilation Prime Adamantium AI Sovereign (616) | `mechanical_assembly` | Tier Sculpt Fallback |
|  59 | MASTERY | **Cletus Kasady (Carnage)** | Darkhold / Classic Crimson Symbiote Escalation (616) | `dimensional_transformation` | Tier Sculpt Fallback |
|  60 | MASTERY | **Emil Blonsky (Abomination)** | Stable Double-Dose Gamma Titan (Earth-616) | `superhuman_strength` | Tier Sculpt Fallback |
|  61 | MASTERY | **Thaddeus Ross (Red Hulk)** | Tactical Energy-Siphoning Gamma General (Earth-616) | `superhuman_strength` | Tier Sculpt Fallback |
|  62 | MASTERY | **Bruce Banner (The Hulk — Savage / Green Scar)** | Limitless Rage Gamma Titan (Earth-616) | `superhuman_strength` | Tier Sculpt Fallback |
|  63 | MASTERY | **Richard Rider (Nova Prime)** | Annihilation Era — Full Xandarian Worldmind Host (616) | `cosmic_energy` | Tier Sculpt Fallback |
|  64 | MASTERY | **Carol Danvers (Captain Marvel — Binary Mode)** | Binary White-Hole Energy Empowerment (Earth-616) | `cosmic_energy` | Tier Sculpt Fallback |
|  65 | MASTERY | **Johnny Blaze / Zarathos (Ghost Rider)** | Unchained Spirit of Vengeance — Hellfire Sovereign (616) | `reality_manipulation` | Tier Sculpt Fallback |
|  66 | MASTERY | **Victor von Doom (Doctor Doom)** | Latverian Armored Techno-Sorcerer Sovereign (Earth-616) | `mechanical_assembly` | Tier Sculpt Fallback |
|  67 | MASTERY | **Ancient One (Yao — Sanctum Sovereign)** | 500-Year Himalayan Sorcerer Supreme Mentor (Earth-616) | `magical_portals` | Tier Sculpt Fallback |
|  68 | MASTERY | **Stephen Strange (Doctor Strange — Classic)** | Earth-616 Sorcerer Supreme — Eye of Agamotto & Cloak of Levitation | `magical_portals` | Tier Sculpt Fallback |
|  69 | MASTERY | **Loki Laufeyson (God of Stories)** | Multiversal Narrative Sovereign (Earth-616 / Al Ewing) | `reality_manipulation` | Tier Sculpt Fallback |
|  70 | MASTERY | **Hela Odinsdottir** | Asgardian Goddess of Death & Queen of Hel (Earth-616) | `reality_manipulation` | Tier Sculpt Fallback |
|  71 | MASTERY | **Beta Ray Bill (Stormbreaker)** | Korbinite Cyber-God Worthy of Thor’s Enchantment (616) | `lightning` | Tier Sculpt Fallback |
|  72 | MASTERY | **Thor Odinson (God of Thunder)** | All-Father / Mjölnir & Stormbreaker Sovereign (Earth-616) | `lightning` | Interactive 3D Prototype |
|  73 | MASTERY | **Adam Brashear (Blue Marvel)** | Antimatter Reactor Living Stabilizer (Earth-616) | `cosmic_energy` | Tier Sculpt Fallback |
|  74 | MASTERY | **Robert Reynolds (The Sentry)** | Golden Guardian — Million Exploding Suns (Earth-616) | `cosmic_energy` | Tier Sculpt Fallback |
|  75 | LEGACY | **Adam Warlock** | Soul Gem Avatar & Quantum Magic Sovereign (Earth-616) | `cosmic_energy` | Tier Sculpt Fallback |
|  76 | LEGACY | **Norrin Radd (Silver Surfer)** | Herald of Galactus — Unchained Power Cosmic (616) | `cosmic_energy` | Tier Sculpt Fallback |
|  77 | LEGACY | **Bruce Banner (World Breaker Hulk)** | Sakaar-Grief Omega Gamma Saturation (World War Hulk, 616) | `superhuman_strength` | Tier Sculpt Fallback |
|  78 | LEGACY | **Nathaniel Richards (Kang the Conqueror)** | Damocles Base 40th-Century Temporal Warlord (Earth-6311) | `time_manipulation` | Tier Sculpt Fallback |
|  79 | LEGACY | **Annihilus** | Cosmic Control Rod Annihilation Wave Overlord (616) | `cosmic_energy` | Tier Sculpt Fallback |
|  80 | LEGACY | **Gorr the God Butcher** | All-Black the Necrosword Prime Incarnation (616) | `dimensional_transformation` | Tier Sculpt Fallback |
|  81 | LEGACY | **Thor Odinson (Rune King Thor)** | Dual-Eye Sacrifice / Yggdrasil Runic Omniscience (Ragnarok, 616) | `lightning` | Tier Sculpt Fallback |
|  82 | LEGACY | **Odin Borson** | Asgardian All-Father — Full Odinforce (Earth-616) | `cosmic_energy` | Tier Sculpt Fallback |
|  83 | LEGACY | **Zeus Panhellenios** | Olympian Skyfather Monarch (Earth-616) | `lightning` | Tier Sculpt Fallback |
|  84 | LEGACY | **Surtur (Twilight Sword)** | Muspelheim Eternal Flame Ragnarok Demon (616) | `cosmic_energy` | Tier Sculpt Fallback |
|  85 | LEGACY | **Mephisto** | Realm Sovereign of the Pocket Hell-Plane (Earth-616) | `reality_manipulation` | Tier Sculpt Fallback |
|  86 | LEGACY | **Thanos of Titan** | Classic Infinity-Era Titan Warlord (Base Physical + Cosmic) | `cosmic_energy` | Tier Sculpt Fallback |
|  87 | LEGACY | **Dormammu** | Dread Lord of the Dark Dimension (Faltine Entity, 616) | `reality_manipulation` | Tier Sculpt Fallback |
|  88 | LEGACY | **Wanda Maximoff (Scarlet Witch)** | True Chaos Magic & Darkhold Nexus Being (Earth-616) | `reality_manipulation` | Interactive 3D Prototype |
|  89 | LEGACY | **David Haller (Legion)** | Altered Minds Unified / Weaver-Era Omega Reality Shaper (616) | `psychic_energy` | Tier Sculpt Fallback |
|  90 | LEGACY | **Jean Grey (White Phoenix of the Crown)** | Complete Multiversal Phoenix Host (White Hot Room, 616) | `cosmic_energy` | Tier Sculpt Fallback |
|  91 | LEGACY | **Knull (King in Black)** | Primordial Void Symbiote God — Earth-616 | `dimensional_transformation` | Tier Sculpt Fallback |
|  92 | LEGACY | **Galan (Galactus — Well-Fed)** | Devourer of Worlds / Lifebringer-Calibrated Seventh Cosmos Balance (616) | `cosmic_energy` | Interactive 3D Prototype |
|  93 | LEGACY | **Arishem the Judge** | Prime Celestial Arbiter of Worlds (Earth-616) | `cosmic_energy` | Tier Sculpt Fallback |
|  94 | LEGACY | **Exitar the Exterminator** | 20,000-Foot Executioner Celestial (Earth-616) | `cosmic_energy` | Tier Sculpt Fallback |
|  95 | LEGACY | **Franklin Richards (Adult / Power-Primed)** | Adult Shaper of Universes — Future Foundation Zenith (616) | `reality_manipulation` | Tier Sculpt Fallback |
|  96 | LEGACY | **Owen Reece (Molecule Man)** | Secret Wars / Post-Omniversal Anchor (Earth-616) | `reality_manipulation` | Tier Sculpt Fallback |
|  97 | LEGACY | **Death (Mistress Death)** | Abstract Embodiment of Cosmic Mortality (Earth-616) | `dimensional_transformation` | Tier Sculpt Fallback |
|  98 | LEGACY | **Eternity (Multi-Eternity)** | Living Embodiment of the Cosmos & Time (Seventh/Eighth Cosmos) | `cosmic_energy` | Tier Sculpt Fallback |
|  99 | LEGACY | **The Living Tribunal** | Three-Faced Multiversal Cosmic Arbitrator (Equity, Vengeance, Necessity) | `cosmic_energy` | Tier Sculpt Fallback |
| 100 | LEGACY | **The One Above All (TOAA)** | Supreme Conceptual Creator of the Marvel Multiverse | `cosmic_energy` | Tier Sculpt Fallback |

---

## 4. Rendering Architecture Decision & Empirical WebView2 Spike

Three rendering options were evaluated empirically inside `me-desktop.exe` (`apps/desktop/src/characters/renderingSpike.ts`):

| Approach | Summary | Tradeoff vs Requirements |
|---|---|---|
| **Approach A — Full Raw 3D GLTF Pipeline** | Pre-authored external Draco GLTF models + skeletal clips loaded at runtime. | Superior organic anatomy for final production, but zero external licensed assets or local Blender tooling exist in Phase `02.2A`. |
| **Approach B — Layered 2.5D / Pre-rendered Sprite Stack** | Stacked parallax SVG/Canvas/PNG layers without true 3D orbital depth. | Lightweight, but fails genuine 3D orbital inspection, shadow casting, and articulated collectible toy/statue depth. |
| **Approach C — Hybrid Real-Time Three.js PBR Stylized Rigs *(Selected for Phase 02.2A, upgradable to Approach A GLB in 02.2B)*** | Real-time `Three.js` (`three@0.187.0`) WebGL2 renderer with `RoomEnvironment` PMREM lighting, `PCFSoftShadowMap`, Bezier `LatheGeometry` + extruded crest anatomy, vertex-animated capes, `CanvasTexture` expressive masks/emblems, strict resource disposal, lazy Vite bundle splitting, and 3D Tier Sculpt fallback. | Delivers genuine interactive 3D collectibles offline at `60 FPS` inside WebView2 with **0 KB** impact on initial `Today` boot (`503.58 kB` main bundle; `743.61 kB` lazy `CharacterLabPanel` chunk). |

### Measured Live `me-desktop.exe` WebView2 Telemetry (`2026-12-07`)

- **GPU Adapter:** `ANGLE (Intel, Intel(R) UHD Graphics (0x00009BC4) Direct3D11 vs_5_0 ps_5_0, D3D11)` (`maxTextureSize: 16384`)
- **Spike Benchmark (`runWebGl2RenderingSpike`):** `0 ms` p50 frame time / `0.1 ms` p95 (`~240 FPS` peak draw overhead); JS Heap `25.7 MB -> 36.51 MB` across initialization and full `dispose()`
- **Live Stage Viewport across all 6 Prototypes:**
  - `Daredevil` (Lvl 9): `60 FPS`, `16.7 ms`, `36,672` triangles
  - `Spider-Man` (Lvl 32): `60 FPS`, `16.7 ms`, `33,800` triangles
  - `Iron Man` (Lvl 45): `60 FPS`, `16.7 ms`, `36,156` triangles
  - `Thor` (Lvl 72): `60 FPS`, `16.7 ms`, `38,164` triangles
  - `Scarlet Witch` (Lvl 88): `60 FPS`, `16.8 ms`, `55,720` triangles
  - `Galactus` (Lvl 92): `60 FPS`, `16.8 ms`, `41,700` triangles
- **Console / Page Errors:** `0` across Carbon, Warm Ivory, Reduced Motion, Diagnostics/Spike, and Fallback asset switches.

---

## 5. Six Stylized Animated 3D-Cartoon Collectible Prototypes

| Prototype | Signature Silhouette & Materiality | Entrance Choreography | Idle & Secondary Motion |
|---|---|---|---|
| **1. Daredevil** *(L9 Origin)* | Matte-sheen crimson suit (`clearcoat: 0.06`), sculpted twin cowl horns, stern jaw reveal, tactical harness + raised `DD` chest emblem, twin telescoping billy clubs | Darkness emergence -> aerial somersault flip -> impact rebound -> expanding cyan-red concentric radar waves + baton spin | Coiled boxer bounce, subtle guard sway, periodic floor sonar echo wave |
| **2. Spider-Man** *(L32 Discipline)* | Matte webbed knit suit (`CanvasTexture` radiating web weave + chest spider emblem), expressive white-framed comic eye lenses, wrist web-shooters | High overhead silk pendulum arc (`CatmullRom` dynamic line) -> release flip -> 3-point crouched landing rebound | Fluid crouched spring breath, alert head turn, periodic wrist `thwip` micro-lift & Spider-Sense arc shimmer |
| **3. Iron Man** *(L45 Ascent)* | Sleek titanium undersuit + metallic crimson/brushed-gold sequential armor plates, radiant triangular cyan Arc Reactor & visor, forearm HUD holo rings | Sequential magnetic plate lock onto undersuit -> cyan Arc Reactor & visor ignition -> dual palm/boot repulsor levitation lift | Stabilized thruster hover, harmonic Arc Reactor pulse, counter-rotating holographic rings |
| **4. Thor** *(L72 Mastery)* | Asgardian battle armor with 6 glowing silver chest discs, silver brow circlet, sculpted layered golden hair, Uru warhammer Mjölnir, vertex-deformed crimson cape | Overhead Bifrost vortex swirl -> smooth non-strobing branched 3D lightning arcs -> thunderous dive slam -> expanding cyan shockwave ring | Proud warrior breathing, traveling sine-wave cape billow, periodic Uru rune shimmer |
| **5. Scarlet Witch** *(L88 Legacy)* | Extruded ruby-metallic horned tiara crown, sculpted wavy auburn hair, burgundy bodice + sheer vertex-deformed crimson Chaos coat tails, wrist Hex Mandalas | Twin helical Chaos Magic ribbons coiling upward -> orbiting translucent iridescent hex prism shards -> dual front-cast Hex Mandala reveal | Serene mystic float, counter-rotating mandala spells & orbital prisms, undulating coat tails |
| **6. Galactus** *(L92 Legacy)* | Deep violet & cobalt metallic armor, colossal twin tuning-fork horns, cosmic circuitry chest, tasset skirt, **orbiting painted Earth planetoid + Moonlet** for immediate planetary scale cue | Slow low-angle upward horizon camera sweep past miniature Earth -> colossal stardust coalescence -> Power Cosmic palm gyroscope ignition | Slow sovereign cosmic breath, rotating orbital Earth + moonlet, swirling cosmic stardust points & pulsing plasma sphere |

**Honest Prototype Assessment & Known Visual Limitations:**  
All six characters achieve strong instant silhouette recognition and responsive 60 FPS WebView2 animation without external asset pipelines, yet because they are constructed procedurally from Three.js `LatheGeometry` and `ExtrudeGeometry` segments without custom `SkinnedMesh` blend-shapes or hand-sculpted GLB meshes, close inspection reveals simplified ball-joint seams at hips/shoulders, stylized capsule fists rather than articulated individual fingers, and Canvas-painted facial contours rather than sculpted eyelid/mouth geometry. Phase `02.2B` / `03` can smoothly upgrade any or all `CharacterDefinition` slots to pre-authored Blender/Draco `.glb` assets behind the exact same controller/manifest contract without architectural rewrite.

---

## 6. Asset Provenance, IP Legal Notice & Offline Storage Budget

- **Provenance Registry (`ASSET_PROVENANCE_REGISTRY`):** Maps all `100` character IDs via `verifyCharacterAssetIntegrity` (`licenseOrPermissionStatus: 'procedural_prototype_only_unlicensed_ip'`, creator metadata, file format, animation key bindings).
- **Commercial IP Boundary:** `CHARACTER_THEME_PACK_MANIFEST.isCommercialDistributionAuthorized === false`. No scrapped stills, third-party model downloads, or external CDN textures are included. Public or commercial release requires either formal Marvel licensing or plugging in an original ME-owned hero/archetype pack via `@me/contracts`.
- **Projected Offline Cache Budget:** For Phase `02.2B` desktop distribution of all 100 compressed Draco `.glb` + KTX2/WebP characters (`lightweight ~420 KB`, `standard ~780 KB`, `cinematic_heavy ~1,450 KB`), projected total storage ranges cleanly between **`37.2 MB` and `54.8 MB`** inside a **`120 MB`** desktop cache budget cap—strictly distinct from Phase `02.2A`'s measured runtime chunk size (`743.61 kB` compiled lazy JS chunk, `0 B` in `Today`).

---

## 7. Phase 02.2A.1 — Chibi Collectible Benchmark Correction (`Iron Man` Only)

### 7.1 Rejected Procedural Mannequin Approach

Phase `02.2A`'s tall humanoid Three.js primitive rigs (`LatheGeometry`/`SphereGeometry`/`CapsuleGeometry`) were visually rejected: undersized capsules for heads, exposed ball joints, long narrow limbs, thin waists, sphere hands, and overly reflective surfaces looked like robotic mannequins rather than premium collectibles. Visual effects alone were explicitly barred from masking anatomy flaws.

### 7.2 Evaluated Modelling Toolchain & Selected Offline GLB Compiler

- **Tool Availability Audit:** `where.exe blender` and `C:\Program Files\Blender Foundation` are absent on the local Windows host (`meshlab` also absent). Paid asset generation or third-party model ripping is strictly prohibited.
- **Selected Pipeline:** Built an offline deterministic **Semi-Sharp Catmull-Clark Subdivision Surface + 19-Bone Rigged Binary glTF 2.0 (`.glb`) Compiler** (`tools/build_iron_man_chibi_glb.py`) using verified local `Python 3.14.5 + NumPy 2.5.2`, compiling continuous subdivided quad-cage armor shells (`26,356` vertices, `52,452` triangles across `65` primitives, `19` skeletal bones with smooth torso blending weights, `1,957,156` bytes uncompressed `.glb` -> `1.96 MB`) into `apps/desktop/src/characters/assets/iron_man_chibi.glb`, played back via `THREE.GLTFLoader` + `SkinnedMesh` articulation in `apps/desktop/src/characters/prototypes/ironMan.ts`.
- **Linear Color Calibration:** Converted target satin-cartoon colors from sRGB into true glTF 2.0 linear PBR (`CrimsonArmorSatin`: `[0.39, 0.007, 0.012]`, roughness `0.34`, metalness `0.42`; `WarmGoldPlate`: `[0.89, 0.46, 0.028]`, roughness `0.28`, metalness `0.62`; `CyanRepulsorCore`: `[0.12, 0.72, 0.96]` + controlled emissive `[0.06, 0.62, 0.95]`).

### 7.3 Corrected Proportions & Collectible Presentation

- **Chibi Hero Ratio (`~2.35` heads height, `H = 2.00` units excluding pedestal):**
  - **Oversized Sculpted Helmet (`44%`):** Flush nested Warm Gold faceplate with brow notch, dark eye socket bezels framing crisp cyan lenses, crown crest ridge, circular ear hubs, strong chin & mouth slit.
  - **Compact Broad Torso (`32%`):** Broad barrel chest carapace, proud circular multi-ring beveled cyan Arc Reactor, gold abdominal armor bands, dorsal spine airbrake pack, compact hip armor.
  - **Arms, Pauldrons & Oversized 5-Finger Hands:** Overlapping crimson/gold pauldrons concealing shoulder articulation, flared gauntlets, clenched left fist & splayed open 5-finger right palm aiming a glowing cyan palm repulsor.
  - **Compact Grounded Legs (`25%`):** Thick thighs, beveled knee armor shields seamlessly covering joints, flared armored sabaton boots planted squarely in a wide bent-knee action squat on a red/gold/cyan-rimmed circular collectible plinth.
- **Animations (`4.4s` 5-stage Entrance + Idle):** Grounded arrival -> armor/Arc Reactor/eye ignition -> repulsor flight hover -> compressed hero landing -> palm repulsor charge reveal -> restrained idle weight shift & reactor pulse. Reduced Motion renders the settled heroic pose with zero continuous spatial loops; visibility/offscreen listeners pause RAF completely.
- **Measured Native WebView2 Performance (`docs/qa/phase-02.2a.1/`):** `60 FPS · 16.5–16.8 ms` (`107,192` rendered scene tris including plinth), `2.2 ms` cached GLB load, `28.8 MB` JS heap (`27.62 -> 37.56 MB` across spike), `0` console/page errors, `0 KB` loaded on default `Today` launch (`index` `503.74 kB`, lazy `CharacterLabPanel` `815.94 kB`).

### 7.4 Pipeline Limitations & Production Recommendations

- While semi-sharp Catmull-Clark quad cages produce dramatically tighter cartoon silhouette and seamless solid plates than raw primitives, the Python compiler lacks interactive freeform ZBrush/Blender brush sculpting, baked ambient-occlusion/curvature maps, UV-unwrapped micro-seam normal maps, and Draco mesh compression (`1.96 MB` uncompressed `.glb`; `~196–295 MB` if naive linear scaling were used for 100 uncompressed models without Draco).
- Before expanding the remaining 5 prototypes or 94 roster slots in Phase `02.2B`, install Blender (`Draco glTF export`) or apply `gltfpack` compression targeting `~350–650 KB` per rigged chibi GLB so a 100-character pack stays comfortably inside the `120 MB` desktop budget.
