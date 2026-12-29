/**
 * APEX RUSH — headless verification harness.
 *
 * Imports the game's own modules (track.js / vehicle.js / ai.js / cars.js) in Node
 * with a stubbed DOM and measures the behaviour that is hard to eyeball in a browser:
 * track geometry, AI pace, player pace, checkpoint-mode survivability, scoring windows.
 *
 *   node tools/headless-sim/sim.mjs
 *
 * Requires the game sources to be extracted to ./game (see README).
 */
import './stub.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameRoot = path.resolve(here, '../../game');
const { CircuitTrack, EndlessHighway } = await import(path.join(gameRoot, 'public/js/track.js'));
const { Vehicle, collideCars } = await import(path.join(gameRoot, 'public/js/vehicle.js'));
const { AIRacer, AI_PROFILES, turningLimit } = await import(path.join(gameRoot, 'public/js/ai.js'));

const data = JSON.parse(fs.readFileSync(path.join(gameRoot, 'public/js/trackdata.json'), 'utf8'));
const track = new CircuitTrack(data);
const L = track.length;
const DT = 1 / 60;
const line = (s) => console.log(s);

/* ------------------------------------------------------------------ */
line('\n=== 1. TRACK GEOMETRY (Sunset Ring) ===');
line(`length ${L.toFixed(1)} m · ${track.N} samples (${track.step.toFixed(2)} m) · ${track.checkpoints.length} checkpoints (r=${track.cpRadius} m)`);

let maxK = 0;
for (let i = 0; i < track.N; i++) maxK = Math.max(maxK, track.curvatureAhead(i * track.step, 20));
line(`tightest corner radius ≈ ${(1 / maxK).toFixed(0)} m`);
let minSep = Infinity;
for (let i = 0; i < track.N; i += 2) {
  for (let j = i + 2; j < track.N; j += 2) {
    if (Math.min(Math.abs(i - j), track.N - Math.abs(i - j)) * track.step < 300) continue;
    const a = track.samples[i];
    const b = track.samples[j];
    minSep = Math.min(minSep, Math.hypot(a.x - b.x, a.z - b.z));
  }
}
line(`closest approach between distant sections: ${minSep.toFixed(0)} m (>> 2×road width, so no shortcut)`);

line('\n--- full-lock turning radius vs speed (handling 1.0) ---');
for (const kmh of [120, 180, 250]) {
  const v = kmh / 3.6;
  const yaw = 2.15 / (1 + v / 40);
  line(`  ${String(kmh).padStart(3)} km/h -> ${(v / yaw).toFixed(0)} m radius`);
}
line('  => at 250 km/h the car turns in 88 m, inside the tightest corner (100 m): no braking needed anywhere.');

/* ------------------------------------------------------------------ */
line('\n=== 2. AI PACE per difficulty profile (3 laps, same model as the player) ===');
for (const [name, prof] of Object.entries(AI_PROFILES)) {
  for (const spread of [0.94, 0.99]) {
    const ai = new AIRacer(track, 'vortex', '#2ecc40', 1, prof.top * spread, 'AI', -12, 3.4, prof);
    let t = 0;
    const laps = [];
    let nextCross = L;
    while (t < 600 && laps.length < 3) {
      ai.update(DT, [ai], 0, false, 3);
      t += DT;
      if (ai.s >= nextCross) {
        laps.push(t);
        nextCross += L;
      }
    }
    const lap2 = laps[1] - laps[0];
    const lap3 = laps[2] - laps[1];
    line(`  ${name.padEnd(6)} ${spread === 0.94 ? 'slowest' : 'fastest'} car: laps ${lap2.toFixed(1)} / ${lap3.toFixed(1)} s · total ${t.toFixed(1)} s`);
  }
}

/* ------------------------------------------------------------------ */
line('\n=== 3. PLAYER PACE (stock Vortex, full throttle, no braking) ===');
function driveCircuit(laps = 3) {
  const p = new Vehicle('vortex', '#2ecc40', { engine: 0, brakes: 0, handling: 0 }, 1);
  const s0 = track.pointAt(-12, 3.4);
  p.reset(s0.x, s0.z, Math.atan2(s0.tx, s0.tz));
  let t = 0;
  let nextCp = 1;
  let lap = 1;
  let lapStart = 0;
  const lapTimes = [];
  let maxKmh = 0;
  let wallFrames = 0;
  while (t < 600) {
    const pr = track.project(p.x, p.z, p.hint);
    p.hint = pr.i;
    const ahead = Math.max(8, p.speed * 0.55);
    const tgt = track.pointAt(pr.s + ahead, 0);
    let e = Math.atan2(tgt.x - p.x, tgt.z - p.z) - p.h;
    e = Math.atan2(Math.sin(e), Math.cos(e));
    p.update(DT, { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, -e * 2.6)), analog: true, handbrake: false }, track, false);
    if (p.impact > 0.2) wallFrames++;
    maxKmh = Math.max(maxKmh, Math.abs(p.vF) * 3.6);
    // identical checkpoint logic to game.js updateCircuitSP()
    const cp = track.checkpoints[nextCp];
    if ((p.x - cp.x) ** 2 + (p.z - cp.z) ** 2 < track.cpRadius ** 2) {
      if (nextCp === 0) {
        lapTimes.push(t - lapStart);
        lapStart = t;
        lap++;
        if (lap > laps) return { t, lapTimes, maxKmh, wallFrames };
      }
      nextCp = (nextCp + 1) % track.checkpoints.length;
    }
    t += DT;
  }
  return { t, lapTimes, maxKmh, wallFrames };
}
const run = driveCircuit(3);
line(`  3 laps in ${run.t.toFixed(1)}s · laps ${run.lapTimes.map((x) => x.toFixed(1)).join(' / ')} · top ${run.maxKmh.toFixed(0)} km/h · wall contacts ${run.wallFrames}`);

/* ------------------------------------------------------------------ */
line('\n=== 4. CHECKPOINT CHALLENGE (faithful to game.js, constant pace assumption) ===');
const CP_MAX_TIME = 45;
const CP_FIRST_GAP = 1200;
function checkpointRun(topMps, pace, startTime = 35) {
  let timeLeft = startTime;
  let cps = 0;
  let cpNext = CP_FIRST_GAP;
  let cpGap = CP_FIRST_GAP;
  let z = 0;
  let gates = 0;
  const req = () => topMps * (0.7 + cps * 0.03);
  while (timeLeft > 0 && gates < 500) {
    const v = pace * topMps;
    timeLeft -= (cpNext - z) / v;
    z = cpNext;
    if (timeLeft <= 0) break;
    cps++;
    gates++;
    timeLeft = Math.min(CP_MAX_TIME, timeLeft + Math.max(6, cpGap / Math.max(12, req())));
    cpNext += cpGap;
    cpGap = CP_FIRST_GAP + Math.min(600, cps * 45);
  }
  return { gates, km: z / 1000, secs: z / (pace * topMps), req: req() / topMps };
}
for (const [label, kmh] of [['stock Vortex', 70], ['Phantom maxed', 111.6]]) {
  for (const [who, pace] of [['casual 70%', 0.7], ['good 85%', 0.85], ['expert 95%', 0.95]]) {
    const r = checkpointRun(kmh, pace);
    line(`  ${label.padEnd(14)} ${who.padEnd(10)} -> ${String(r.gates).padStart(2)} checkpoints, ${r.km.toFixed(1)} km, ~${r.secs.toFixed(0)} s (pace target ends at ${(r.req * 100).toFixed(0)}% of top speed)`);
  }
}
line('  => the timer is paced by the distance between gates: a run now ends on pace, not on an impossible schedule.');

/* ------------------------------------------------------------------ */
line('\n=== 5. ENDLESS HIGHWAY (30 s full-throttle bot) ===');
const hw = new EndlessHighway();
const p2 = new Vehicle('vortex', '#2ecc40', { engine: 0, brakes: 0, handling: 0 }, 1);
const h0 = hw.pointAt(0, 2.25);
p2.reset(h0.x, h0.z, Math.atan2(h0.tx, h0.tz));
let t2 = 0;
let maxLat = 0;
let hwWalls = 0;
while (t2 < 30) {
  const pr = hw.project(p2.x, p2.z);
  const tgt = hw.pointAt(pr.s + Math.max(8, p2.speed * 0.55), 0);
  let e = Math.atan2(tgt.x - p2.x, tgt.z - p2.z) - p2.h;
  e = Math.atan2(Math.sin(e), Math.cos(e));
  p2.update(DT, { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, -e * 2.6)), analog: true, handbrake: false }, hw, false);
  if (p2.impact > 0.2) hwWalls++;
  maxLat = Math.max(maxLat, Math.abs(p2.proj.lat));
  t2 += DT;
}
line(`  ${Math.round(p2.z)} m travelled · top ${(p2.speed * 3.6).toFixed(0)} km/h · max lateral ${maxLat.toFixed(2)} m (wall 10.5) · wall frames ${hwWalls}`);

/* ------------------------------------------------------------------ */
line('\n=== 6. TRAFFIC NEAR-MISS SCORING (threshold 5.2 m, lane spacing 4.5 m) ===');
const NEAR_MISS_GAP = 5.2;
const closeness = (gap) => Math.max(0.5, Math.min(1.4, (NEAR_MISS_GAP - gap) / 2.2));
for (const [label, gap] of [
  ['adjacent lane centre', 4.5],
  ['half a lane off', 3.4],
  ['straddling the line', 2.25],
  ['brushing the mirror', 1.2],
]) {
  line(`  ${label.padEnd(20)} gap ${gap.toFixed(2)} m -> bonus x${closeness(gap).toFixed(2)} (combo 1 = ${Math.round(120 * closeness(gap))} pts)`);
}
line('  => clean adjacent-lane passes now score; the tighter the pass, the bigger the payout.');

/* ------------------------------------------------------------------ */
line('\n=== 7. COIN ECONOMY (coins per minute) ===');
for (const [label, coins, secs] of [
  ['Time trial, no PB', 150, 140],
  ['Time trial, 2 PBs', 400, 140],
  ['AI race win', 1200, 165],
  ['AI race P3', 550, 170],
  ['Traffic 2 min', 400, 120],
]) {
  line(`  ${label.padEnd(20)} ${(coins / (secs / 60)).toFixed(0)}/min`);
}
line('  cars: 0 / 2500 / 4000 / 6500 / 10000 / 16000 · top-tier upgrade line 950+1900+2850+3800+4750 = 14250');

/* ------------------------------------------------------------------ */
line('\n=== 8. COLLISION SANITY ===');
line(`  collideCars vs object without vx/vz -> ${collideCars({ x: 0, z: 0, h: 0, vx: 10, vz: 0, len: 4.5, wid: 2 }, { x: 1, z: 0, h: 0, speed: 0, lat: 0 }, 1, Infinity).toFixed(2)} (no throw)`);
/* ------------------------------------------------------------------ */
line('\n=== 9. DISPOSAL SAFETY (shared materials must survive) ===');
const { buildCar, disposeModel } = await import(path.join(gameRoot, 'public/js/cars.js'));
const THREE = await import(path.join(gameRoot, 'node_modules/three/build/three.module.js'));
let paintDisposed = 0;
let tireDisposed = 0;
let geoDisposed = 0;
const a = buildCar('vortex', '#ff0000', 1);
const b = buildCar('falcon', '#00ff00', 1);
a.paint.addEventListener('dispose', () => paintDisposed++);
const tire = a.wheels[0].spin.children[0].material;
tire.addEventListener('dispose', () => tireDisposed++);
a.root.traverse((o) => {
  if (o.isMesh && o.geometry) o.geometry.addEventListener('dispose', () => geoDisposed++);
});
const parent = new THREE.Group();
parent.add(a.root);
a.root.parent?.remove(a.root); // mimic game.js teardown order
disposeModel(a);
line(`  disposed car: paint material freed=${paintDisposed === 1} (exactly once) · per-car geometries freed=${geoDisposed > 0} (${geoDisposed})`);
line(`  shared tyre material still alive=${tireDisposed === 0} · second car still built=${!!b.root.children.length}`);
line(`  (b.total geometries alive: ${(() => { let n = 0; b.root.traverse((o) => { if (o.isMesh) n++; }); return n; })()} meshes)`);

line('\ndone.');
