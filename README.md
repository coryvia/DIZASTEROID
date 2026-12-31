# DIZASTEROID

A browser remake of the Pygame prototype in `main.py`. Simple vector outlines, a bounded 80,000 × 60,000 world, and momentum-based flight. The Python original and supplied WAV assets are preserved.

Faint teal-and-violet nebulas sit behind the stars at fixed locations, with slightly stronger visibility toward the left/right frontier. They are decorative only and do not affect flight, combat, or saves. The renderer reuses one image and skips offscreen formations.

## Run

Requires Node.js 20 or newer. No dependencies or build step.

```sh
npm start
```

Open http://localhost:8080 and select **Normal Mode**, or choose **Passive Mode** to survive every hit while losing up to 50 points per unshielded hit (score never drops below zero), at most once per second. Its faint dashed blue ring uses the same radius as the normal starting shield and flashes red when hit. Shield powerups provide eight seconds of score protection, shown as a bright solid ring with a countdown. Passive Mode and the hit cooldown persist in saved flights; older passive saves migrate automatically. The new-world chooser and Game Over screen offer the same Normal/Passive and load choices as the initial screen. Use `PORT=8081 npm start` to choose another port. The development server listens on the local machine only. Serve the directory over HTTP; opening `index.html` as a file will not load its JavaScript modules reliably.

## Controls

| Action | Keyboard | Standard-mapped controller |
| --- | --- | --- |
| Thrust | W / Up | LT / L2 or D-pad up |
| Aim | Mouse pointer | Either analog stick |
| Strafe | A, D | D-pad left/right or LB, RB / L1, R1 |
| Brake | S / Down / Shift | D-pad down |
| Fire | Space or left-click | RT / R2 |
| Shield | 1 | X / Square |
| Rapid fire | 2 | Bottom face button |
| Spread | 3 | B / Circle |
| Boost | 4 | Y / Triangle |
| Drop mine | 5 | Either stick click |
| Map (pauses flight) | M | Back / Share |
| Objectives (pauses flight) | O | — |
| Pause / resume | Escape | Start / Options |
| Help | H | — |
| New world prompt | N | — |
| Save / load | Toolbar; F5 / F6 when captured by page | — |
| Performance details | F1 / bottom-left status button | — |
| Debug shield and +4 supplies | F2 | — |
| Test explosion sound | F3 | — |

Aim with the mouse pointer or either controller stick. Stick aiming has a dead zone and holds your heading when released; moving the mouse resumes mouse aiming. A/D strafe, W thrusts, S or Shift brakes, and Space or holding left-click on the game canvas fires. Controller buttons handle thrust, braking, firing, strafing, and all five powerups.

Use the toolbar for save/load if your browser reserves function keys. Choose a mode once to enable sound. Controllers must expose the browser's `standard` mapping; press a button to let the browser detect one. Physical controller behavior and audio volume still need a hands-on check. Touch controls are not implemented.

## Gameplay

- Five lives; losing a life pauses the world and shows the cause of death and remaining lives. Click **Respawn**, press Enter, or press controller Start when ready. The full ten seconds of shield protection begins on respawn; the last life still ends with Game Over. Planets, moons, asteroids, enemy ships, the flagship, and hostile shots can kill an unshielded ship.
- Shots hit the first object along their path, including moving targets; asteroids can block both player and enemy shots.
- Four asteroid sizes split into progressively smaller pieces. Enemies have shields, pursue nearby players, and shoot. Elite enemies are more common in the left/right outer bands.
- A flagship patrols the perimeter with ten escorts. Attacking escorts alerts the formation. Destroy all escorts to expose the flagship; it then pursues and fires. Its defeat awards an objective and score bonus.
- Collectible shields, spread shots, mines, boosts, and rapid fire add one charge. Each type has a 20% chance per pickup placement. New worlds contain 2,209 pickups, with placement cells spaced 20% farther apart in each direction than the original browser version. Existing saves keep their pickup locations and inventory. Purple canisters require four shots to release a boost. Timed powerups last eight seconds; mines last sixty seconds. Rapid fire appears as an orange pickup and activates with 2.
- Twelve amber hexagonal salvage containers are spread across the sector. Each takes 50 player-shot hits (500 armor): the first 49 hits show +2 points, and the final hit awards +152 with an explosion, for 250 total. Escort multipliers do not apply. Containers are harmless to fly through, never respawn, and retain damage/opened state in saves. Older saves receive the new containers on loading.
- Cargo ships have an automatic escort zone extending 500 WU beyond their hull radius. A dashed circle brightens while you are inside, and **ESCORT ×3** appears beneath Score. Player-shot points are tripled only when both the player and target centers are inside the same zone at impact. Overlapping zones do not stack; mines receive normal points. Cargo ships remain invulnerable.
- Pickups inside planets and moons are intentional hazards: use shields to reach them.
- Blue planetary beacons have a faded dashed scan zone of 200 WU. Spend 15 seconds inside to capture one for 250 points. A ring fills around the beacon; leaving pauses progress. Captured beacons turn gold and retain a faint gold dashed sanctuary boundary. Inside, ordinary enemies stop pursuing/firing unless you have knocked their shield down; those enemies retaliate normally within 600 WU. Shooting and dropping mines do not disable sanctuary. The flagship and escorts ignore it, and existing bullets and collision hazards remain dangerous. Progress and completion persist in saves, and each beacon pays out once (without escort multipliers).
- Seeded planets and moons, travelling freighters, discovery beacons, nearest-discovered-planet direction arrows, a sector map, and eleven objectives.
- Forward thrust loops `thrusters-default.mp3` at 30% volume; releasing thrust, pausing, losing focus, dying, or muting stops it.
- All five supplied WAV files are wired up. Shield and asteroid sounds are enabled here (their Python playback functions were no-ops).

## Saves and browser adaptations

**Save** stores one full flight in this browser's local storage. **Load** resumes it, including enemies, flagship, shots, supplies, discoveries, objectives, and random generator state. Starting a new world does not overwrite that save. Clearing site data removes it; private browsing or storage restrictions may prevent saving. Snapshots are fully validated before replacing the current flight; malformed saves leave it intact. Saving while waiting to respawn preserves the death screen and paused world. Older version-one browser saves remain supported. Python `save.json` files are not imported, and JavaScript seeds generate different layouts from Python's RNG.

The simulation runs at a fixed 60 Hz, pauses on lost focus, and caps catch-up after stalls. The viewport resizes without changing the world dimensions. Rendering skips offscreen objects; spatial grids accelerate pickup and combat queries. Distant ordinary enemies and asteroids are discarded and locally replenished, while planets, pickups, freighters, and the flagship persist. Starting planets are kept clear of the respawn point.

The map renders directly, without first drawing the world underneath it. Map and paused screens retain their canvas until a mode change, resize requires a redraw. Controller input continues to be polled while paused.

Spawn counting and retention distances expand together with the viewport. Regular enemies are capped at 24, in addition to the flagship's escorts. New asteroid spawning reserves a budget of 256 eventual smallest fragments, so rocks can split fully without exceeding that budget. Larger populations in older saves are retained until normal despawning/destruction reduces them; they prevent further spawning while over budget.

The world is not enlarged yet. A short headless Firefox smoke test reported roughly 60 FPS at 1280 × 900; that is not a hardware-wide performance guarantee. Click the bottom-left indicator or press F1 for performance details. It reports frame rate, average frame interval, game update/draw work, and counts of asteroids, enemies, shots, particles, and mines. Readings refresh twice per second. Status targets 60 FPS: the indicator uses normal UI gray, turning red below 30 FPS; paused screens show “Paused.” Frame intervals include stalls rather than using the simulation's capped catch-up time.

Memory appears as an approximate JavaScript heap reading only when the browser exposes it. It is not total process RAM or GPU memory; unsupported browsers show “Unavailable.” This optional reading uses the limited, non-standard [`performance.memory` API](https://developer.mozilla.org/en-US/docs/Web/API/Performance/memory). The performance panel updates independently of the canvas, so paused/map screens still avoid redraws.

## Development

- `src/game.js`: seeded world generation, fixed-step simulation, swept collisions, spatial lookup, saves.
- `src/save.js`: snapshot validation and compatibility checks.
- `src/app.js`: Canvas rendering, browser/gamepad input, menus, audio, local storage.
- `style.css`, `index.html`: minimal interface.
- `server.js`: local static development server.

```sh
npm run check
npm test
```

Simulation tests cover seeded generation, safe spawning, movement and boundaries, moving-object collisions, splitting, canisters and collection, escort shields and boss defeat, mines, respawn protection, deterministic save/load, discovery, and three-minute population stress runs. Regression checks cover first-contact bullet ordering, viewport changes at 720p/4K, fragment budgets, intentional hazard pickups, malformed saves, and older save compatibility. Browser smoke testing also exercised launch, thrust/fire, map, objectives, save/load, and focus-loss pause; instrumented draw counts verified zero idle map/pause redraws and no world rendering behind the map. A malformed-save browser check verified the active flight survives and can resume.

Planet centers contain a core with a 180 WU capture radius: accumulate five seconds there for 500 points once per planet. Progress survives interrupted attempts and saves. Inside the 180 WU core zone, that planet cannot damage you, even after capture. The outer planet remains lethal without shields. Capture does not refill shields: bring separate charges for entry and exit, and consider boost to shorten the trip. Enemy fire and other collision hazards remain dangerous; cores do not grant aggro sanctuary.

Usage objectives track 20 successful activations each of boost, shield, rapid fire, and spread; the mine objective tracks 20 kills, not drops. The cargo objective tracks all 12 opened containers; partial damage does not count. The flagship objective appears last. New counters start at zero for older saves; existing boost progress is retained. Asteroid explosion playback has an additional 30% reduction after the earlier 20% reduction. Distance bands from the player use 100% of that reduced volume through 600 WU, 50% beyond 600 through 1,400 WU, and 20% beyond 1,400 until 2,400 WU; at 2,400 WU and beyond they are silent.

Completing all eleven objectives pauses once on a **Sector complete** screen and unlocks unlimited powerup charges (∞), while keeping normal durations and cooldowns. Choose **Continue exploring** to resume. The completion reward is autosaved separately from manual saves; use **Load completion save** on the start, help, pause, or game-over screen to restore it. The autosave preserves the completion moment, not later exploration. Save later progress manually. A saved completion will not replay the celebration. Failed autosaves show a retry button.

Player bullet hits on any flagship escort or the flagship, and mine blasts that destroy escorts or damage the flagship, permanently alert the group regardless of distance. Alerted escorts and the flagship pursue the player; the flagship can fire while its escorts are alive. Escorts still make the flagship invulnerable until they are destroyed. The alert persists in saves.

Sector boundaries are marked by amber navigation buoys every 800 WU linked by a blue force field. The existing hard stop remains. Only visible edge segments and buoys are drawn; the markers add no simulation entities or collision checks.

Defeating the flagship finishes the scored run. Its final hit and destruction bonus count before the score and accumulated active flight time are locked. A results screen records Normal/Passive Mode and objectives completed at victory; choose **Continue exploring** to finish other objectives and unlock the existing sector-completion reward. Later combat, captures, and passive hits no longer change the final score. Flight time advances with the simulation, excluding pauses, menus, respawn screens, and time away; saves preserve accumulated time. Save the flight from the results screen to retain the result, and revisit it from the pause menu. Loading a finished flight does not replay the victory screen. Older saves with an already-defeated flagship keep their current score but show no finish time, because the original victory time was not recorded.
