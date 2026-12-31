# DIZASTEROID

**Fly. Discover. Survive.**

A single-player vector arcade game set in a vast, nebula-filled sector. Navigate with momentum, explore planets, collect powerups, and hunt the flagship patrolling the frontier.

## The mission

Build your score through combat, salvage, and exploration. Destroy the flagship’s escorts to expose it, then take it down to finish your run.

Victory locks your **final score and flight time**. Continue exploring afterward to complete all eleven objectives and unlock unlimited powerup charges.

- **Normal Mode:** Five lives. Dodge hazards and use shields to survive.
- **Passive Mode:** Keep flying without losing lives. Unshielded hits cost up to 50 points, at most once per second, with a floor of zero. Shield powerups protect your score.

Along the way, discover planets and moons, capture beacons and planetary cores, crack salvage containers, and fight within freighter escort zones for bonus points.

## Play locally

Requires **Node.js 20+**. No dependencies or build step.

```sh
git clone https://github.com/coryvia/DIZASTEROID.git
cd DIZASTEROID
npm start
```

Open **http://localhost:8080** in a modern desktop browser. Keyboard/mouse and standard-mapped controllers are supported; touch controls are not available.

## Controls

| Action | Keyboard / mouse | Controller |
| --- | --- | --- |
| Aim | Mouse | Either stick |
| Thrust | W / ↑ | LT / L2 or D-pad ↑ |
| Strafe | A / D | LB / RB or D-pad ← / → |
| Brake | S / ↓ / Shift | D-pad ↓ |
| Fire | Space / left-click | RT / R2 |
| Shield | 1 | X / Square |
| Rapid fire | 2 | A / Cross |
| Spread fire | 3 | B / Circle |
| Boost | 4 | Y / Triangle |
| Mine | 5 | Either stick click |
| Map | M | Back / Share |
| Pause / resume | Esc | Start / Options |

Press **O** for objectives or **H** for help. Use the toolbar to save or load. Press a controller button after connecting it so the browser can detect it.

## Save your flight

Saves stay in the browser and device where you play. Flight time carries across saves and excludes pauses and menus. Save from the victory screen to keep your result.

Starting a new world leaves your manual save intact. Clearing browser site data removes it. Completing all objectives also creates a separate completion save.

## Development

Built with JavaScript and HTML Canvas.

```sh
npm run check
npm test
```

## License

[GNU GPL v3.0](LICENSE)
