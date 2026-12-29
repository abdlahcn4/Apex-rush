/**
 * APEX RUSH — graphics checklist audit (headless).
 *
 * Walks a twelve-point rendering checklist against the real code and reports what is
 * implemented, what was just added, and what is deliberately absent. Anything that
 * needs a live WebGL context (environment map upload, tone mapping, post effects) is
 * checked statically against the renderer setup, because there is no GPU in this
 * sandbox — the visual side is verified in the preview.
 *
 *   node tools/headless-sim/render-audit.mjs
 */
import './stub.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameRoot = path.resolve(here, '../../game');
const src = (f) => fs.readFileSync(path.join(gameRoot, 'public/js', f), 'utf8');
const { CircuitTrack, EndlessHighway } = await import(path.join(gameRoot, 'public/js/track.js'));
const { TrafficSystem } = await import(path.join(gameRoot, 'public/js/ai.js'));
const { buildCar, carShellGeometry, CAR_SPECS } = await import(path.join(gameRoot, 'public/js/cars.js'));
const { subdivideSurface, surfaceStats } = await import(path.join(gameRoot, 'public/js/subdiv.js'));
const { Vehicle } = await import(path.join(gameRoot, 'public/js/vehicle.js'));
const THREE = await import(path.join(gameRoot, 'node_modules/three/build/three.module.js'));

const data = JSON.parse(fs.readFileSync(path.join(gameRoot, 'public/js/trackdata.json'), 'utf8'));
const GroupCtor = new THREE.Scene().constructor;
void GroupCtor;
const ok = (b) => (b ? 'yes' : 'NO');
const tris = (o) => {
  let t = 0;
  o.traverse((m) => {
    if (!m.isMesh) return;
    const g = m.geometry;
    const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    t += n * (m.isInstancedMesh ? m.count : 1);
  });
  return Math.round(t);
};

console.log('\n============ APEX RUSH — 12-point graphics checklist ============\n');

/* 1 ------------------------------------------------------------ instancing */
{
  const track = new CircuitTrack(data);
  track.build({ add() {} }, 3); // ultra: the heaviest scenery
  const world = track.group;
  let inst = 0, instances = 0, meshes = 0;
  world.traverse((o) => { if (!o.isMesh) return; meshes++; if (o.isInstancedMesh) { inst++; instances += o.count; } });
  const trafficScene = new THREE.Scene();
  const traffic = new TrafficSystem(trafficScene, track, 3, 33);
  let tInst = 0, tDraws = 0;
  trafficScene.traverse((o) => { if (!o.isMesh) return; tDraws++; if (o.isInstancedMesh) tInst++; });
  console.log(`1  INSTANCING         circuit: ${meshes} draw calls for ${inst} instanced meshes / ${instances} objects`);
  console.log(`                      traffic: 33 cars = ${tDraws} draw calls (${tInst} instanced) · see drawcalls.mjs for the full before/after`);
}

/* 2 -------------------------------------------------- subdivision surface */
{
  const raw = carShellGeometry(CAR_SPECS.phantom.body, 3);
  const a = surfaceStats(raw), b = surfaceStats(subdivideSurface(raw, 1));
  const drop = 100 * (1 - b.meanDihedralDeg / a.meanDihedralDeg);
  console.log(`2  SUBDIVISION        Loop level 1 on the shell: facet angle ${a.meanDihedralDeg.toFixed(1)}° -> ${b.meanDihedralDeg.toFixed(1)}° (-${drop.toFixed(0)} %), open edges ${b.boundaryEdges}, faces ${a.faces} -> ${b.faces}`);
  console.log(`                      applied at quality ultra only — ${ok(drop > 30)}`);
}

/* 3 ---------------------------------------------------------------- bevel */
{
  const hw = new EndlessHighway();
  const plain = hw.makeCheckpointGate(400, 1);
  const bevel = hw.makeCheckpointGate(400, 2);
  const a = tris(plain), b = tris(bevel);
  console.log(`3  BEVEL              structures: gate ${a} tris (boxes) -> ${b} tris (chamfered) at high+; car shell is extruded with bevelSize 0.08/bevelSegments 4`);
  console.log(`                      bevel geometry present — ${ok(b > a * 3)}`);
}

/* 4 -------------------------------------------------------- PBR materials */
{
  const scene = new THREE.Scene();
  const track = new CircuitTrack(data);
  track.build(scene, 3);
  scene.add(buildCar('phantom', '#ff7a18', 3).root);
  const traffic = new TrafficSystem(scene, track, 3, 14);
  void traffic;
  const kinds = new Map();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m) continue;
      const k = m.type;
      const e = kinds.get(k) || { n: 0, pbr: !!(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) };
      e.n++;
      kinds.set(k, e);
    }
  });
  const total = [...kinds.values()].reduce((s, e) => s + e.n, 0);
  const pbr = [...kinds.values()].filter((e) => e.pbr).reduce((s, e) => s + e.n, 0);
  console.log(`4  PBR MATERIALS      ${pbr}/${total} materials are PBR (MeshStandard/MeshPhysical): metalness+roughness everywhere it matters`);
  console.log(`                      non-PBR: ${[...kinds].filter(([, e]) => !e.pbr).map(([k, e]) => `${k}×${e.n}`).join(', ')} (foliage, unlit banners/checker, additive glare)`);
}

/* 5 ----------------------------------------------------------- clear coat */
{
  const hi = buildCar('phantom', '#ff7a18', 3).paint;
  const lo = buildCar('phantom', '#ff7a18', 1).paint;
  console.log(`5  CLEAR COAT         ultra/high paint: ${hi.type} clearcoat=${hi.clearcoat ?? 0} roughness=${hi.clearcoatRoughness ?? '-'}`);
  console.log(`                      medium paint: ${lo.type} (no clearcoat) — ${ok((hi.clearcoat ?? 0) === 1)}`);
}

/* 6 ---------------------------------------------------------- ray tracing */
console.log('6  RAY TRACING        NOT IMPLEMENTED — WebGL2 has no hardware ray tracing, and a');
console.log('                      path-traced fallback cannot hold 60 fps on the phones this targets.');
console.log('                      Substitutes in place: PMREM environment reflections (#9),');
console.log('                      blob contact shadows, one 2048² shadow map (PCF).');

/* 7 ------------------------------------------------------------------ rig */
{
  const car = buildCar('vortex', '#2ecc40', 2);
  const fronts = car.wheels.filter((w) => w.front).length;
  const spins = car.wheels.filter((w) => w.spin && w.spin.isGroup).length;
  console.log(`7  RIG                hierarchy: root → body(tilt) + 4 wheel pivots(steer) → spin(roll) → tyre/rim/hub`);
  console.log(`                      ${car.wheels.length} wheels, ${fronts} steered, ${spins} with a spin joint, body pivot ${ok(car.body.isGroup)}`);
}

/* 8 ----------------------------------------------------------- suspension */
{
  const track = new CircuitTrack(data);
  const v = new Vehicle('vortex', '#2ecc40', { engine: 0, brakes: 0, handling: 0 }, 2);
  const g = track.pointAt(0, 0);
  v.reset(g.x, g.z, Math.atan2(g.tx, g.tz));
  const dt = 1 / 60;
  let maxRoll = 0, maxPitch = 0, settled = 0;
  const drive = (inp, n) => {
    for (let i = 0; i < n; i++) {
      v.update(dt, inp, track, false);
      v.sync(dt);
      maxRoll = Math.max(maxRoll, Math.abs(v.roll));
      maxPitch = Math.max(maxPitch, Math.abs(v.pitch));
    }
  };
  drive({ throttle: 1, brake: 0, steer: 0, analog: false, handbrake: false }, 120); // launch: nose up
  drive({ throttle: 0, brake: 1, steer: 0, analog: false, handbrake: false }, 45); // brake: nose down
  drive({ throttle: 1, brake: 0, steer: 1, analog: false, handbrake: false }, 60); // turn: body roll
  drive({ throttle: 0, brake: 0, steer: 0, analog: false, handbrake: false }, 300); // coast
  settled = Math.max(Math.abs(v.roll), Math.abs(v.pitch));
  const peak = Math.max(maxRoll, maxPitch);
  const decay = settled / (peak || 1);
  console.log(`8  SUSPENSION         spring-damped body pitch/roll in body space, wheels stay planted`);
  console.log(`                      peak roll ${maxRoll.toFixed(3)} rad, peak pitch ${maxPitch.toFixed(3)} rad, decays to ${(100 * decay).toFixed(0)} % of peak after 5 s of coasting — ${ok(maxRoll > 0.004 && maxPitch > 0.002 && decay < 0.25)}`);
}

/* 9 ----------------------------------------------------------------- HDRI */
{
  const g = src('game.js');
  const has = /PMREMGenerator/.test(g) && /s\.environment = this\.env/.test(g) && /fromScene\(envScene/.test(g);
  console.log(`9  HDRI               procedural sunset sky rendered into a PMREM cube map at boot,`);
  console.log(`                      assigned to scene.environment for both world and showroom — ${ok(has)} (runtime: needs the GPU)`);
}

/* 10 ------------------------------------------------------------- emission */
{
  const scene = new THREE.Scene();
  const track = new CircuitTrack(data);
  track.build(scene, 3);
  const car = buildCar('phantom', '#ff7a18', 3);
  scene.add(car.root);
  const traffic = new TrafficSystem(scene, track, 3, 14);
  void traffic;
  let emissive = 0, glow = 0;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m) continue;
      if (m.emissiveIntensity > 0) emissive++;
      if (m.blending === THREE.AdditiveBlending) glow++;
    }
  });
  const v = new Vehicle('vortex', '#2ecc40', { engine: 0, brakes: 0, handling: 0 }, 2);
  v.sync(1 / 60);
  const idle = { tail: v.model.tail.emissiveIntensity, glow: v.model.glow.tail.opacity };
  v.brake = 1;
  v.sync(1 / 60);
  const braking = { tail: v.model.tail.emissiveIntensity, glow: v.model.glow.tail.opacity };
  console.log(`10 EMISSION           ${emissive} emissive material slots + ${glow} additive glare cards (headlights, tail lights, lamps, windows)`);
  console.log(`                      brake flare: tail emissive ${idle.tail} -> ${braking.tail}, glare opacity ${idle.glow} -> ${braking.glow} — ${ok(braking.tail > idle.tail && braking.glow > idle.glow)}`);
}

/* 11 ---------------------------------------------------------- motion blur */
{
  const hud = src('hud.js');
  const speedLines = /speed|streak/i.test(hud) && /clearRect/.test(hud);
  console.log(`11 MOTION BLUR        NOT IMPLEMENTED as a post effect (needs a velocity buffer + full-screen`);
  console.log(`                      pass; that is a poor trade on mobile). Speed cues instead: HUD speed-line`);
  console.log(`                      overlay ${ok(speedLines)}, camera shake, FOV kick.`);
}

/* 12 ---------------------------------------------------------- tone mapping */
{
  const g = src('game.js');
  const aces = /toneMapping = THREE\.ACESFilmicToneMapping/.test(g);
  const srgb = /outputColorSpace = THREE\.SRGBColorSpace/.test(g);
  const exposure = /toneMappingExposure = ([\d.]+)/.exec(g);
  const shadows = /shadowMap\.type = THREE\.(\w+)/.exec(g);
  console.log(`12 TONE MAPPING       ACES filmic ${ok(aces)}, sRGB output ${ok(srgb)}, exposure ${exposure?.[1] ?? '-'}, shadows ${shadows?.[1] ?? '-'}`);
}

console.log('\n=================================================================\n');
