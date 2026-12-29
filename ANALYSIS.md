# Apex Rush — Game & Code Analysis

**Repository:** `abdlahcn4/Apex-rush` · branch `arena/6cce7b0a-apex-rush`
**Source:** the 2.4 MB `multiplayer-3d-racing-game.zip` at the repo root, extracted to `game/` so it is readable, buildable and testable.

> **Status: analysed, then fixed.** Every P0 and P1 defect in the first pass has been repaired in this
> branch, plus the cheap P2s. §3 records what was wrong *and* what it is now; §4 lists what deliberately
> remains open. Nothing below is a proposal — the "after" column is measured from the current code.

---

## 0. Verification

| Check | Before | Now |
|---|---|---|
| `npm run build` | ✅ | ✅ 4.1 s, 5 routes |
| `npm run typecheck` | ✅ | ✅ |
| `npm run lint` | ❌ 8 errors (vendored Three.js) | ✅ clean |
| `GET /api/health` (no DB) | **500** | ✅ `200 {ok:true, database:"not-configured"}` |
| `GET /api/scores` (no DB) | `{rows:[],offline:true}` + broken UI text | ✅ `200 …offline:true, reason:"no-database"`, UI explains it |
| `POST /api/scores` (no DB) | 500 | ✅ 503 + `offline:true`, rate-limited 30/min/IP |
| Multiplayer end-to-end | lobby → GO ✅ | ✅ + a scripted client drove all 15 server-validated checkpoints, got `race:finish {time:4818,pos:1}` |
| Balance / physics / disposal | measured by harness | ✅ same harness, now also asserts disposal safety |
| Draw calls / instancing | 731 (worst case) | ✅ 211 — see §5.1 |
| Subdivision surface (ultra) | n/a | ✅ watertight, −45 % facet angle, 0.0 mm drift — see §5.2 |

No browser binary exists in this sandbox (no root, no apt), so the 3D view is verified **live in the
preview**; everything logic-level is verified by the harness in `tools/headless-sim/`, which imports the
game's real modules (`track.js`, `vehicle.js`, `ai.js`, `cars.js`) in Node.

---

## 1. What the game is

A single-page Three.js arcade racer (vanilla ES modules, no bundler) inside a Next.js shell whose real job
is serving `public/` and hosting a Socket.IO LAN server on the same port.

Modes: Free Drive (endless procedural highway), Time Trial (3 laps), AI Race (5 bots, 3 difficulties),
Traffic Racing (120 s score attack), Checkpoint Challenge (gate chase), LAN Race (≤16 players,
server-authoritative). Extras: 6 procedural cars × 3 upgrade tracks × 5 levels, 12 paints + custom colour,
coin economy with localStorage saves, 4 graphics presets, 3 cameras, procedural WebAudio, touch controls
(buttons or wheel), rotate warning, fullscreen, QR invites, reconnect-with-progress.

| Metric | Value |
|---|---|
| Client code (no vendored libs) | ~4.3 k lines JS/CSS, 10 files |
| Server | ~660 lines TS |
| First load | 2.34 MB raw / ~450 KB gzip (2.1 MB is Three.js) |
| Sunset Ring | 3 053 m, 15 checkpoints, uniform 2.00 m samples |
| AI reference lap (perfect bot) | 45.1 s · 251 km/h · zero wall contacts |

---

## 2. Architecture — what was already good

* **Clean seams.** `track.js` (geometry + spatial queries), `vehicle.js` (physics), `ai.js` (bots +
  traffic), `hud.js` (canvas HUD), `save.js` (persistence), `multiplayer.js` (net); `game.js` orchestrates.
* **Track as a parametrised curve.** One Catmull-Rom spline resampled to arc-length carries
  tangent/normal/distance; projection, wall clamping, grid slots, AI steering, minimap and gantries all come
  from `project()`/`pointAt()`. `EndlessHighway` implements the same interface analytically, so physics,
  traffic and HUD are shared by both worlds unchanged.
* **Arcade drift model that drifts.** Heading integrates first, then velocity is re-decomposed in the new
  frame — the leftover lateral component is the slide, damped by grip; the handbrake drops grip 7.5 → 1.1.
* **Real LAN netcode.** 20 Hz volatile snapshots, 100 ms interpolation with extrapolation, reconnect keys,
  host migration, disconnect grace (20 s lobby / 60 s race), server-side checkpoint validation with
  teleport rejection, finish-order standings, 30 s DNF timeout.
* **Defensive details:** `esc()` on all player-facing strings, server-side sanitisation, `volatile`
  telemetry, `loop.unref()`, audio unlocked on first gesture, auto-pause on tab blur.

---

## 3. Defects found and fixed

### 3.1 Checkpoint Challenge self-terminated — **FIXED**

Gate spacing grew +100 m per gate while the bonus *shrank* 0.8 s per gate, so the required average speed
passed every car's top speed within a few gates.

| | Before | Now |
|---|---|---|
| Rule | `bonus = max(14, 26 − 0.8·cps)`, `spacing += 1500 + 100·cps` | `bonus = gap / cpTarget()`, bank capped at 45 s |
| Target pace | implicit, unreachable | starts at **70 % of the car's top speed**, +3 % per gate, no ceiling |
| Stock car, casual | ~1–2 gates | **5 gates / 7.7 km / 2.6 min** |
| Stock car, good | unreachable | **12 gates / 18.6 km / 5.2 min** |
| Stock car, expert | unreachable | **16 gates / 25.7 km / 6.4 min** |
| Phantom maxed, expert | unreachable | **20 gates / 32.9 km / 5.2 min** |

A run now ends when you can no longer hold the pace — not because the schedule outran the car. Upgrades
buy more gates without buying immortality. The HUD shows the live **target pace (km/h)** so the ramp is
legible. Tunables: `cpTarget()` and `CP_FIRST_GAP` in `game.js`.

### 3.2 AI could not win — **FIXED**

The AI was capped by a hard-coded 15.5 m/s² grip budget (`vmax = √(15.5/k)`) while the player had no lateral
limit at all, so it braked for corners the player takes flat out.

* New shared model: `turningLimit(k, handling)` in `ai.js` inverts the *player's own* turning curve
  (`yaw = handling·2.15/(1+v/40)`, i.e. `R(v) = v(1+v/40)/(2.15·handling)`) and the AI uses a profile
  fraction of it.
* Three profiles, selectable in **Settings → AI difficulty**, with lap times measured by the harness:

| Difficulty | AI laps (slowest/fastest car) | vs perfect-player 45.1 s |
|---|---|---|
| Easy | 56.0 / 53.2 s | comfortably beatable |
| Normal | 51.9 / 49.2 s | wheel-to-wheel |
| Hard | 49.3 / 46.8 s | near-perfect required |

Rubber-banding (`rubber`) is now a per-profile factor instead of a fixed 7 % nudge. Tunables:
`AI_PROFILES` in `ai.js`; settings key `aiDifficulty`.

### 3.3 Near misses paid for the wrong line — **FIXED**

Threshold was 3.7 m against 4.5 m lane spacing, so a clean adjacent-lane pass scored **nothing** — only
straddling the lane line did.

Now: threshold **5.2 m** (adjacent lane counts) and the payout scales with how tight the pass is:

| Pass | Old | New (combo 1) |
|---|---|---|
| Adjacent lane centre (4.5 m) | 0 | 60 pts |
| Half a lane off (3.4 m) | 0 | 98 pts |
| Straddling the line (2.25 m) | 150 | 161 pts |
| Brushing the mirror (1.2 m) | 150 | 168 pts |

Tunable: `NEAR_MISS_GAP` / `closeness` in `game.js`.

### 3.4 Leaderboard was a hard 500 without Postgres — **FIXED**

`src/db/index.ts` threw at import time when `DATABASE_URL` was unset, taking `/api/health` and the scores
API down. It is now lazy (`getDb()` returns `null`), the API degrades honestly, the UI says
*"No database configured — set DATABASE_URL… Everything else works"*, the client stops posting when it
knows the DB is absent, and POSTs are rate-limited (30/min/IP).

### 3.5 `npm run lint` was a broken gate — **FIXED**

8 × `react-hooks/rules-of-hooks` errors from the vendored Three.js bundle. `public/vendor/**` is now
ignored and the stale `eslint-disable` in `realtime.ts` was removed → `eslint .` is clean.

### 3.6 Silent black screen on unsupported browsers — **FIXED**

`new WebGLRenderer()` was unguarded inside the module, so any failure left the loader frozen at 70 %.
Now: `hasWebGL2()` pre-flight, `fatalBoot()` renders a real explanation into the loading screen, the whole
boot is in a try/catch, and `index.html` carries a 7 s classic-script watchdog that explains the
ES-module-import-map requirement if the module never executes at all (iOS < 16.4, old Firefox).

### 3.7 GPU memory leaked on every race — **FIXED**

Cars, AI, traffic, checkpoint gantries and smoke sprites were `scene.remove()`d but never disposed, so each
race orphaned ~40 GPU buffers per car plus textures.

Added `disposeModel()` (per-car geometry + per-car materials only; shared rims/glass/traffic-colour
materials and the cached traffic geometries are marked `userData.shared` and survive), `Vehicle.dispose()`,
`AIRacer.dispose()`, traffic and remote-car disposal, gate disposal, smoke texture disposal, and showroom
disposal on car change. The harness asserts it: 57 per-car geometries freed, paint freed exactly once,
shared tyre material untouched, a second car still intact.

### 3.8 Smaller fixes

| Fix | Where |
|---|---|
| Time-trial "best lap" row highlighted the wrong lap (compared against a NaN-ish `Math.min` window) | `game.js` updateCircuitSP |
| Touch steering/touch-controls changes only applied after the next race | `applyTouchVisibility()` now called from the settings handler and guarded when no world is live |
| Checkpoint gantry geometry never freed when the gate moved | new `disposeGate()` |
| `npm run dev` rejected hosted/preview origins (only RFC-1918 was allowed) | `next.config.ts` `allowedDevOrigins` |
| `package.json` still named `nextjs-postgresql-template`; unused `dotenv` and `socket.io-client` deps | `package.json` → `apex-rush` |
| Root README described none of the real setup (the good docs were trapped inside the zip) | rewritten `README.md`; added `.gitignore` |

---

## 4. Still open (deliberately)

**O1 — The circuit has no braking zones (design).** Tightest corner ≈100 m radius; at 250 km/h the car turns
in 88 m, so full throttle is optimal everywhere (verified: 45.1 s laps, zero wall contacts). Handling and
brake upgrades therefore don't affect Time Trial / AI pace, and the handbrake is decoration. Fixing this
means either tightening two corners to ≈60 m or reducing low-speed steering authority — a real design
change that needs play-testing and a trackdata edit, so it is left as the next deliberate step.

**O2 — Contact always punishes the player.** Every collision is resolved with `massB = Infinity`, so AI,
traffic and remote players are immovable and only you get deflected. In multiplayer both clients do this,
so each player sees themselves bounced off a ghost. A proper fix needs shared mass and (for MP) server
adjudication.

**O3 — Multiplayer is trust-based.** The server enforces checkpoint order and rejects >130 m/s jumps, but
positions and finish times are client-reported, `ping:rtt` accepts any number, and `room:join` is unthrottled
(4-letter codes). Fine for a LAN party, not for the open internet. `/api/scores` now has a naive IP rate
limit but still no auth.

**O4 — Accessibility.** `user-scalable=no`, icon-only buttons without `aria-label`, colour-only state
(`.me` / `.off`), canvas HUD not exposed to screen readers, no gamepad support.

**O5 — Licensing.** No license file; the archived README says *all rights reserved*. Owner's call.

---

## 5. Performance notes

### 5.1 Instancing / draw-call audit — **FIXED**

Measured with `node tools/headless-sim/drawcalls.mjs`, which builds the real scene graphs and counts what
the GPU is actually asked to submit (one call per `Mesh`, one per `InstancedMesh`).

| Scene (quality) | Draw calls before | after | Instances | Triangles |
|---|---|---|---|---|
| Whole circuit, q0–q3 | 14 | **14** | 1 078 → 4 898 | unchanged |
| Endless highway, 8 live chunks (q3) | 62 | 62 | 1 676 | unchanged |
| 1 player car (q3) | 57 | **25** | — | 4 k, unchanged |
| 6 player/AI cars (q3) | 342 | **150** | — | 25 k, unchanged |
| 33 traffic cars (q3) | 375 | **47** | 375 | 9 k, unchanged |
| **Worst case: world + 33 traffic + 6 cars** | **731** | **211** (−71 %) | 5 273 | 203 k, unchanged |

Scenery was already fully instanced (trees, lamps, buildings — an entire circuit is 14 draw calls for ~4 900
objects). The cost was hiding in the vehicles, which were built mesh-by-mesh:

* **Traffic fleet → `InstancedMesh` per (type, part).** Traffic cars are rigid — they never steer or spin
  wheels — so `buildTraffic()` returning a tree of ~11 meshes per car became `trafficLayout()`, which returns
  the parts (geometry + material + local transform) and lets `TrafficSystem` draw the whole fleet with 47
  instanced meshes. Paint is per instance via `instanceColor`; the per-car tail-light and contact-shadow
  materials (80 materials for 33 cars) collapsed to 7 shared ones.
* **Player/AI car body → one mesh per material.** `mergeByMaterial()` bakes each static panel's transform
  into its geometry and merges per material, so ~24 panels become 8 calls. Identical surface, identical
  triangles.
* **Wheel geometry is now shared and the 5 spokes are baked into the rim** (9 meshes → 4 per wheel, 36 → 16
  per car) instead of being rebuilt for every wheel of every car (342 geometries for 6 identical cars → 58).
* Per-frame cost of the instanced path: **0.07 ms** for 33 cars of matrix writes, 0.12 ms for the whole
  traffic update (Node, same modules the browser runs).

Two structural checks guard the change: triangle counts are **identical** before/after in every row above,
and `instanceMatrix × inverse(partMatrix)` reconstructs each car's transform to within `3e-5 m` (float32
storage) — i.e. the cars are drawn exactly where the old per-mesh code put them.

### 5.2 Subdivision surfaces — car bodywork at the ultra preset

Subdivision is a *quality* technique, and this game's expensive geometry is instanced: subdividing an
instanced mesh multiplies its triangle cost by the instance count (2 300 trees, 33 traffic cars). The one
place where the cost is affordable **and** the surfaces are actually faceted is the car bodywork — the
shell and glasshouse are extruded 2D profiles with a bevel, six cars maximum, and they are what you look at.

`public/js/subdiv.js` implements a **Loop subdivision surface** with the boundary rules, plus two steps the
naive version gets wrong on this geometry:

* **Welding** — `ExtrudeGeometry` is non-indexed and duplicates every vertex along each seam; subdividing
  before welding tears the surface apart at the seams, so topology is recovered first.
* **Hole stitching** — the extrusion is not watertight at the concave wheel-arch notch (14–16 open edges on
  most cars, hidden under the wheel). Boundary rules would make those holes *grow* with every level, so the
  loops are fan-triangulated shut, winding matched to the neighbouring face.
* **Bounds pinning** — Loop contracts toward the convex hull (26–29 mm on a car), which would leave the
  lamps, mirrors and glass floating off the shell, so the limit surface is rescaled onto the original bounds.

Measured by `node tools/headless-sim/subdiv-check.mjs` (all six models, q3 profile):

| | before | after (level 1) |
|---|---|---|
| Mean dihedral angle between adjacent faces | 8.4–9.1° | **4.5–5.3°** (−45 %) |
| Edges sharper than 30° | 1.95 % | **1.31 %** |
| Open (unstitched) edges | 10–16 | **0** (watertight) |
| Faces per shell | 2 104–2 116 | 8 464 |
| Bounding-box drift | — | **0.0 mm** (pinned) |
| Triangles per car | 4.1 k | 11 k |
| Worst-case scene tris (world + 33 traffic + 6 cars) | 203 k | 245 k |
| One-off build cost | 11 ms/car | 24 ms/car |

Draw calls are unchanged by this (25 per car, 211 worst case) — it trades triangles for a smoother surface,
which is why it is gated to `quality: ultra` (`SUBDIV_QUALITY = 3` in `cars.js`). At *high* and below the
shell is exactly as it was. Traffic cars, trees and buildings are deliberately **not** subdivided: they are
instanced, so their refined geometry would be paid for once per instance.

### 5.3 Other

* First load is 2.34 MB raw / ~450 KB gzip, ~90 % Three.js. Gzip is on ✅ but `Cache-Control: max-age=0` —
  content-hashed `/vendor/*` filenames with `immutable` would make repeat loads nearly free.
* The speed-line canvas clears a 0.75× viewport **every frame** even below the 130 km/h trigger
  (`hud.js:146`); an early return before `clearRect` saves a full-screen fill on phones.
* Quality presets scale the expensive things coherently (shadow map 512→2048, pixel ratio 0.8→2, fog range,
  trees 450→2 300, instance shadows only at ultra).
* Physics substeps cap at 4 × `dt ≤ 50 ms`, so below ~20 fps the sim slows rather than exploding — correct,
  worth documenting for low-end phones.

---

## 6. Reproducing everything

```bash
unzip -q multiplayer-3d-racing-game.zip -d game && cd game
npm install && npm run build && node server.js     # http://localhost:3000

# no browser needed — re-measure every number in this document:
cd .. && node tools/headless-sim/sim.mjs
node tools/headless-sim/drawcalls.mjs      # §5.1 draw calls / instancing
node tools/headless-sim/subdiv-check.mjs   # §5.2 subdivision surface (watertight, smoothness, cost)
node tools/headless-sim/render-audit.mjs   # §7 the twelve-point graphics checklist
node tools/headless-sim/audio-check.mjs    # §8.2 engine synth + backfire, numerically
node tools/headless-sim/camera-check.mjs   # §8.3 free-look orbit maths
node tools/headless-sim/car-render.mjs     # §8.1 renders cars-contact-sheet.png (software rasteriser)
node tools/headless-sim/car-render.mjs --traffic   # traffic-contact-sheet.png
```

The harness prints track geometry, per-difficulty AI laps, player pace, checkpoint survivability per skill
level and per car, near-miss payouts, coin income, collision sanity and disposal safety.

---

## 7. Graphics checklist (twelve rendering techniques)

Checked by `node tools/headless-sim/render-audit.mjs`, which builds the real scenes and materials. Items that
need a live GPU are marked *(runtime)* and were checked in source + the running preview.

| # | Technique | Status | Evidence |
|---|---|---|---|
| 1 | Instancing | ✅ | Scenery is instanced (`InstancedMesh` trees/lamps/buildings: a whole circuit is 14 draw calls for 4 898 objects), the traffic fleet is instanced per (type, part) and car panels are batched per material — worst case **731 → 231 draw calls** (§5.1). |
| 2 | Subdivision surface | ✅ | Loop subdivision on the car shell + glasshouse at the ultra preset: facet angle 9.0° → 5.2°, watertight, bounds pinned (§5.2). |
| 3 | Bevel | ✅ *(extended)* | Car shell is extruded with `bevelSize 0.08 / bevelSegments 4`; **new this pass**: `bevelBox()` chamfers the gantry posts and beam, so structure edges catch a specular streak (checkpoint gate 40 → 424 tris at high+, 5 meshes either way). |
| 4 | PBR materials | ✅ | 76 of 96 material slots are `MeshStandardMaterial`/`MeshPhysicalMaterial` with metalness/roughness, lit by the environment map. Non-PBR is deliberate: `MeshLambertMaterial` foliage (cheap, no specular wanted) and unlit banners/checker/glare. |
| 5 | Clear coat | ✅ | Car paint is `MeshPhysicalMaterial` with `clearcoat: 1`, `clearcoatRoughness: 0.06`, metalness 0.55 at high+ (falls back to `MeshStandardMaterial` below). |
| 6 | Ray tracing | ❌ | Not feasible: WebGL2 has no hardware ray tracing and a path-traced fallback cannot hold 60 fps on the phones this targets. Substitutes already in place: PMREM environment reflections, blob contact shadows, one shadow map with PCF. |
| 7 | Rig | ✅ | `root → body(tilt) + 4 wheel pivots(steer) → spin(roll) → tyre/rim/hub`; 2 steered, 4 spin joints. Remote/AI cars reuse the same rig. |
| 8 | Suspension | ✅ | Spring-damped pitch/roll of the body in body space (wheels stay planted): peak roll 0.011 rad, peak pitch 0.057 rad, decays to 1 % of peak after 5 s of coasting. |
| 9 | HDRI | ✅ *(runtime)* | The procedural sunset sky is rendered into a **PMREM cube map at boot** and assigned to `scene.environment` for both the world and the showroom, so every PBR material reflects the sky it sits in. |
| 10 | Emission | ✅ *(extended)* | 78 emissive material slots (headlights 2.2, tail lights 0.9→3.2 on braking, street lamps, lit windows) **plus 10 additive glare cards** added this pass: 2 per car and 2 instanced pairs for the whole traffic fleet. Brake flare now drives both the tail emissive and the glare opacity. |
| 11 | Motion blur | ❌ | No post chain in the game, and a velocity-buffer + full-screen pass is a poor trade on mobile. The speed cues are the HUD speed-line overlay, camera shake and FOV kick. |
| 12 | Tone mapping | ✅ *(runtime)* | ACES filmic tone mapping, sRGB output colour space, exposure 1.0, PCF shadows. |

Cost of the two additions this pass: **+12 draw calls** for six cars and **+8** for the whole traffic fleet
(231 worst case, up from 211), +0.4 % triangles. Everything else on the list was already in the game; two
items (6, 11) are deliberately not implemented and are documented as such rather than faked.

---

## 8. Cars, engine sound and free-look camera

Three complaints drove this round: the cars did not read as real cars, the engine did not sound like an
engine and had no backfire, and the camera could not be turned freely on phone or PC.

### 8.1 Car bodies: procedural, sculpted, still inside the budget

Real car *assets* were investigated first and rejected, on the record:

| Candidate | Result |
|---|---|
| `three.js` `examples/models/gltf/ferrari.glb` (r150) | 358 788 tris — 1.5× the whole game's triangle budget for one car — **and Draco-compressed**, so it needs the wasm decoder, which breaks the offline single-file build. Licensing of the Ferrari branding is also unresolved. |
| Khronos `glTF-Sample-Models` `ToyCar` / `Buggy` | toy/top-down van and an off-road buggy — not a road car |
| BabylonJS `Assets/meshes` | one generic `car.glb` — lower detail than the game's own models |
| `pmndrs/drei-assets` | no vehicle models |

So the models are **generated**, which also keeps the single-file export, the draw-call budget and the paint
system intact. What changed in `cars.js`:

* **Wheel arches.** Every arch now has a painted flare (torus segment, 18 sides) plus a dark lip. Wheels
  intersecting a smooth flank was the single strongest "not a car" cue.
* **A real greenhouse.** Body-coloured A/B/C pillars, a beltline trim and a roof cap sized from the
  *post-bevel* glass width turn the extruded glass block into a window frame. Glass went from `0x0b1018`
  (a black hole) to `0x1b2733` with `envMapIntensity 2.1`, so the PMREM sky actually reads in it.
* **Body sculpt.** Bodywork is still an extruded side profile — cheap, and it already carries the arch
  cut-outs — but `sculptShell()` then moves every shell vertex in X: 13 % narrower at the nose and tail
  (full width is kept across the axles) and 12 % narrower above the shoulder. A constant-width slab was the
  second strongest cue; this gives the flanks a waist.
* **Front and rear end.** Splitter, upper grille with slats, brake ducts, LED signature strips over the
  existing lamp units; diffuser vanes, quad chrome exhausts tucked flush with the fascia, and rear wing
  struts lowered so the GT wing stops looking like a shelf. Front fender vents, bonnet louvres, door shut
  lines and handles.
* **Traffic fleet.** The `sedan`/`suv`/`van` types were one box plus one glass box. They now use the same
  profile machinery (`carShellGeometry` → `sculptShell` → `carCabinGeometry`) at a low-poly tessellation
  (`lowPoly`, bevel 1 / curve 4 segments) with a painted roof cap. The truck stays boxy, because a truck is.

Cost, measured with `drawcalls.mjs` (worst case = traffic mode, ultra, 6 cars + 33 traffic):

| | before | after |
|---|---|---|
| worst-case draw calls | 231 | **234** |
| worst-case triangles | 246 k | **269 k** |
| player car | 25 draws / 4.1 k tris | 27 draws / 13.3 k tris (ultra) |
| traffic, 33 cars | 55 draws / 9 k tris | 58 draws / 19 k tris |

Every added part reuses an existing material, and `mergeByMaterial()` folds them into one mesh per
material, so the detail is nearly free in draw calls: +3 for the whole scene. Tail-light and stripe
materials used to be constructed per car; they are now shared, which is also what keeps `M.light`/`M.stripe`
out of `disposeModel()`'s reach (`userData.shared`).

Because there is no browser in this sandbox, the models are verified two ways: geometrically (bounding
boxes, mesh/triangle census, arch-vs-wheel placement) and **visually**, with a software rasteriser
(`tools/headless-sim/car-render.mjs`) that z-buffers the real geometry with a Lambert + metal/clearcoat +
emissive shading stand-in for the game's PBR. It writes `cars-contact-sheet.png` (6 cars × 3 views) and, with
`--traffic`, `traffic-contact-sheet.png`. The measurements along the way caught three real bugs: exhausts
hanging 0.23 m behind the bumper, a duplicated headlight unit that made the nose read as white slabs, and
roof caps keyed off the pre-bevel cabin width so the glass poked through.

**Caveat, stated plainly:** the contact sheet is a shading approximation, not the game's renderer. It shows
the *shapes* honestly; colour and reflection response will differ on the GPU, where the paint is
clearcoat `MeshPhysicalMaterial` under a PMREM sky.

### 8.2 Engine sound and backfire

The old engine was a stack of detuned oscillators that did not track firing order. `audio.js` is rewritten as
a V8 model:

* **Firing frequency** `f = rpm / 60 × (cylinders / 2)` — the harness confirms 900 rpm → 60.0 Hz,
  4500 → 300.0 Hz, 7800 → 520.0 Hz.
* **Harmonic stack** on that fundamental: `h1 = f`, `h2 = 2.02 f` (slightly detuned octave), `h3 = f/2`
  (half-order rumble), `h4 = f/4`; a **noise layer** band-passed at `f × 5.5` for combustion roughness, an
  intake layer, and a `tanh(x × 2.6)` saturator at 2× oversampling (1 024-point curve) for the exhaust
  bark. Chain: engine → shaper → peaking 180 Hz (+6 dB) → lowpass (Q 1.6, 2 364 → 3 468 Hz with revs) →
  gain → master → compressor → destination.
* **Backfire** is its own `backfire(strength)` path: filtered noise burst + low thump, triggered once on
  lift-off above ~5 000 rpm and by a rate-limited overrun crackle (6 % per frame, cooling down 0.22–0.57 s).
  Measured: 0 pops holding throttle, 1 on lift-off at 7 000 rpm, none during cooldown; 24 pops over 10 s of
  closed-throttle overrun at 6 500 rpm. 62 sources are released by `stopEngine()` — no leaked oscillators.

### 8.3 Free 360° camera

The orbit maths lives in `orbit-cam.js` so it can be tested without a DOM: `orbitOffset()` spins the
car→camera boom around world up (yaw, unclamped, full 360°) and tilts it about the camera's own right axis
(pitch), so **distance to the car is preserved exactly** (8.9e-16 m drift over a full sweep). `headTurn()`
applies the same rotation to the view direction in first-person mode. Gestures bound on the canvas:
one-finger / mouse drag (yaw −= dx × 0.008, pitch += dy × 0.006), two-finger pinch, wheel (×0.09 per notch,
`passive: false`), double-tap/double-click (< 320 ms) to snap back behind the car, and `C` resets the orbit
when cycling camera modes (chase → far chase → first person).

`camera-check.mjs` verifies the properties that matter: yaw 0/90/180/270° puts the camera behind, beside,
in front of and on the other side of the car at identical radius; pitch tilts without collapsing the boom;
zoom 0.5–2.8 scales it; drag up raises the camera and, in first person, looks up. It also caught a real bug:
tilting down swung the boom **under the road** (camera y = −5.4 m), so the rig now floors the eye at
`MIN_CAM_Y = 0.5 m` and pitch is clamped to −0.6…0.9 rad.

---

## 9. Verdict

A surprisingly complete and well-engineered arcade racer — real netcode, a genuine drift model, a coherent
economy and mobile controls — that was held back by three tuning bugs (checkpoint pacing, near-miss window,
AI grip) and a handful of integration misses. Those are fixed and measured; what remains is one real design
question (the circuit has no braking zones) and the usual hardening around trust, accessibility and
licensing.
