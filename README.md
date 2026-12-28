# 🏁 APEX RUSH — 3D Sunset Highway Racing

A complete Three.js arcade racer with single-player modes and a **LAN multiplayer** server, so a PC and phones on the same Wi-Fi race in one session.

> The source is checked in under **[`game/`](game)** — that is the source of truth.
> `multiplayer-3d-racing-game.zip` is a portable copy of the same tree (kept in sync) if you prefer to
> `unzip -q multiplayer-3d-racing-game.zip -d game` on a fresh machine.
>
> A full code/gameplay review — what was broken, what was fixed and what is still open — is in
> **[`ANALYSIS.md`](ANALYSIS.md)**.

![modes](https://img.shields.io/badge/modes-5%20solo%20%2B%20LAN-ff7a18) ![engine](https://img.shields.io/badge/engine-Three.js-1fa2ff) ![server](https://img.shields.io/badge/server-Node%20%2B%20Socket.IO-2ee59d)

---

## Requirements

- Node.js 18+ (20/22 recommended)
- A browser with **WebGL2 + import maps**: Chrome/Edge 90+, Firefox 108+, Safari 16.4+ (iOS 16.4+)
- PC and phones on the **same Wi-Fi** for multiplayer
- PostgreSQL — **optional**, only for the LAN leaderboard; the game is fully playable without it

## Play with no setup (single file)

`apex-rush-standalone.html` in the repo root is the whole game — CSS, Three.js, track data and
all game modules — inlined into one ~700 KB file. Double-click it (or drag it into a browser):
no Node, no `npm install`, no server, works offline.

- Solo modes, garage, upgrades, saves (`localStorage`) all work.
- LAN multiplayer is the only thing that needs the host below; in the single file the lobby says so
  instead of failing.
- Rebuild it any time after editing the game: `cd game && npm run standalone`

## Install & run (host PC)

```bash
cd game
npm install
npm run build
node server.js            # production host (recommended)
# or: npm run start      # multiplayer attaches automatically
# or: node server.js --dev
```

The console prints the real LAN addresses:

```
On this PC:  http://localhost:3000
On phones:   http://<your-LAN-IP>:3000
```

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP + Socket.IO port |
| `MAX_PLAYERS` | `8` (max 16) | Room cap |
| `DATABASE_URL` | – | Enables the LAN leaderboard |

### Leaderboard database (optional)

```bash
export DATABASE_URL=postgresql://user:pass@127.0.0.1:5432/apex
npx drizzle-kit push
```

Without `DATABASE_URL` the API answers `offline: true`, the Single Player screen says so instead of showing a broken table, and nothing else changes.

## Playing on LAN

1. **Host PC**: open the page → **LAN MULTIPLAYER** → **HOST A ROOM** → pick max players and laps → **CREATE ROOM**.
   The lobby shows the 4-letter room code, the detected LAN address and a QR code.
2. **Phone**: open that address (or scan the QR) → **LAN MULTIPLAYER → JOIN A ROOM** → enter the code.
3. Pick a car and colour, tap **READY UP**. The host presses **START RACE**.
4. If a phone drops Wi-Fi it reconnects automatically and keeps lap/checkpoint progress (60 s grace; a page reload also rejoins).

Windows firewall: allow Node.js on **Private networks** if phones cannot load the page.

## Controls

| PC | Mobile |
|---|---|
| `W` / `↑` accelerate | GAS pedal |
| `S` / `↓` brake / reverse | BRAKE pedal |
| `A` `D` / `←` `→` steer | ◀ ▶ buttons or steering wheel (Settings) |
| `Space` handbrake (drift) | HANDBRAKE |
| `C` camera · `R` reset car · `Esc` pause | 🎥 and ❚❚ buttons |

## Game modes

- **Free Drive** — endless, procedurally streamed highway with traffic.
- **Time Trial** — 3 laps of Sunset Ring; personal bests for best lap and total.
- **AI Race** — 5 opponents, with **Easy / Normal / Hard** difficulty in Settings. The AI now corners using the same turning model as the player instead of a hard-coded grip value, so difficulty actually means something.
- **Traffic Racing** — 120 s score attack; speed, near misses and combos. Near misses are scored by how tight the pass is (adjacent lane counts, neck-and-neck pays more).
- **Checkpoint Challenge** — the timer is paced by the distance between gates and the target tightens every gate, so a run ends on pace, never on an impossible schedule.
- **LAN Race** — real players; the server owns countdown, checkpoints, laps, positions and results.

Progress (coins, cars, upgrades, paint, personal bests, settings) is stored in `localStorage`.

## Architecture

| File | Purpose |
|---|---|
| `server.js` | LAN host launcher (Next.js + Socket.IO on one port, prints LAN IPs) |
| `src/server/realtime.ts` | Authoritative multiplayer: rooms, codes, countdown, checkpoint validation, standings, reconnect |
| `src/instrumentation.ts` | Attaches Socket.IO to the running HTTP server |
| `src/server/lan.ts` | LAN address detection |
| `src/app/api/*` | `health`, `lan-info`, `qr`, `scores` (leaderboard, optional DB) |
| `public/index.html`, `public/style.css` | UI, HUD, touch controls, settings |
| `public/js/game.js` | Main game: renderer, modes, camera, garage, settings |
| `public/js/multiplayer.js` | Socket.IO client, lobby, 30 Hz state, 100 ms interpolation |
| `public/js/track.js` | Sky shader, circuit + endless highway, scenery, spatial queries |
| `public/js/cars.js` | Procedural cars, traffic, name tags, model disposal |
| `public/js/vehicle.js` | Arcade drift physics, gears, suspension, collisions |
| `public/js/ai.js` | AI racers (difficulty profiles) and highway traffic |
| `public/js/trackdata.json` | Track + checkpoints, shared by client and server |
| `tools/headless-sim/` | Runs the game modules in Node to measure balance (see below) |

## Scripts

```bash
npm run dev        # Next dev server
npm run build      # production build
npm run start      # next start (multiplayer auto-attaches)
npm run lint       # eslint (vendored bundles ignored)
npm run typecheck  # tsc --noEmit
npm run standalone # bundle the game into ../apex-rush-standalone.html (offline, one file)
```

## Balance harness

The AI, physics and track modules are plain ES modules, so they can be run headlessly to measure the game without a browser:

```bash
node tools/headless-sim/sim.mjs
```

It prints track geometry, per-difficulty AI lap times, player pace, checkpoint survivability, near-miss payouts and coin income. Numbers in `ANALYSIS.md` are produced by this script.

## License

No license file is included yet — the archived README says *all rights reserved*. Pick one (MIT/Apache-2.0/GPL) before accepting outside contributions.
