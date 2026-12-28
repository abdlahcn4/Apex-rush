# Headless simulation harness

Runs the game's **own** browser modules in Node (with a stubbed DOM) so gameplay
balance can be measured without a browser. No dependencies, no build step.

```bash
# from the repo root, with the game extracted to ./game
unzip -q multiplayer-3d-racing-game.zip -d game
node tools/headless-sim/sim.mjs
```

It requires `game/node_modules/three` to exist for module resolution
(`cd game && npm install`); Three's geometry/math classes run fine headless.

What it measures:

1. **Track geometry** — length, sample spacing, tightest corner radius, closest
   self-approach (anti-shortcut check), full-lock turning radius per speed.
2. **AI pace** — 3-lap times per skill value, straight from `ai.js`.
3. **Player pace** — a full-throttle pure-pursuit bot through `vehicle.js`,
   using the same checkpoint logic as `game.js`, so the number is directly
   comparable to the AI.
4. **Checkpoint Challenge timer** — faithful re-implementation of
   `game.js:645–653`, showing how many gates a given top speed can survive.
5. **Endless highway** — 30 s bot run to prove the lateral wall clamp and the
   procedural-road normals behave.
6. **Near-miss geometry** — lane spacing vs the scoring threshold.
7. **Coin economy** — coins per minute for each mode.
8. **Collision sanity** — `collideCars` against a static object.

Results and interpretation: see `ANALYSIS.md` at the repo root.
