/**
 * APEX RUSH — draw-call / instancing audit (headless, no browser).
 *
 * Builds the real scene graphs the game builds, then counts how the GPU sees them:
 * one draw call per Mesh, one per InstancedMesh regardless of instance count.
 *
 *   node tools/headless-sim/drawcalls.mjs
 */
import './stub.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameRoot = path.resolve(here, '../../game');
const { CircuitTrack, EndlessHighway } = await import(path.join(gameRoot, 'public/js/track.js'));
const { TrafficSystem } = await import(path.join(gameRoot, 'public/js/ai.js'));
const { buildCar } = await import(path.join(gameRoot, 'public/js/cars.js'));

const data = JSON.parse(fs.readFileSync(path.join(gameRoot, 'public/js/trackdata.json'), 'utf8'));

// Reuse the game's own Three.js instance (importing 'three' again would warn about a second copy):
// any Object3D gives us the Group constructor, which is enough to act as a scene holder.
const GroupCtor = new CircuitTrack(data).build({ add() {} }, 0).constructor;
const holder = () => new GroupCtor();

function audit(root, label) {
  const seenGeo = new Set(), seenMat = new Set();
  let meshes = 0, instanced = 0, instances = 0, tris = 0, maxPerMesh = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    const tri = g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
    const n = o.isInstancedMesh ? o.count : 1;
    meshes++;
    if (o.isInstancedMesh) { instanced++; instances += o.count; maxPerMesh = Math.max(maxPerMesh, o.count); }
    tris += tri * n;
    if (g) seenGeo.add(g.uuid);
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => m && seenMat.add(m.uuid));
  });
  return { label, drawCalls: meshes, instanced, instances, tris: Math.round(tris), geos: seenGeo.size, mats: seenMat.size, maxPerMesh };
}

const rows = [];
const show = (r) => {
  rows.push(r);
  console.log(
    `${r.label.padEnd(34)} ${String(r.drawCalls).padStart(6)} draws · ` +
    `${String(r.instanced).padStart(3)} instanced (${r.instances} instances, max ${r.maxPerMesh}) · ` +
    `${(r.tris / 1000).toFixed(0).padStart(5)}k tris · ${r.geos} geos / ${r.mats} mats`,
  );
};

console.log('\n=== circuit track (quality 0-3) ===');
for (const q of [0, 1, 2, 3]) {
  const t = new CircuitTrack(data);
  const scene = holder();
  scene.add(t.build({ add() {} }, q));
  show(audit(scene, `circuit q${q}`));
}

console.log('\n=== endless highway (q3, 8 chunks live) ===');
{
  const h = new EndlessHighway();
  const scene = holder();
  h.build(scene, 3);
  h.update(1200);
  show(audit(scene, `endless q3 (${h.chunks.size} chunks)`));
}

console.log('\n=== vehicles ===');
{
  const scene = holder();
  const car = buildCar('vortex', '#ff7a18', 3);
  scene.add(car.root);
  show(audit(scene, '1 player car (q3)'));
}
{
  const scene = holder();
  for (let i = 0; i < 6; i++) scene.add(buildCar('vortex', '#ff7a18', 3).root);
  show(audit(scene, '6 player/AI cars (q3)'));
}
for (const [q, n] of [[1, 14], [3, 33]]) {
  const track = new CircuitTrack(data);
  track.build({ add() {} }, q);
  const scene = holder();
  const tr = new TrafficSystem(scene, track, q, n);
  tr.reset(0);
  tr.update(1 / 60, 0, 0);
  show(audit(scene, `traffic ${n} cars (q${q})`));
}

console.log('\n=== worst case: traffic mode q3 ===');
{
  const track = new CircuitTrack(data);
  const scene = holder();
  scene.add(track.build({ add() {} }, 3));
  const tr = new TrafficSystem(scene, track, 3, 33);
  tr.reset(0);
  for (let i = 0; i < 6; i++) scene.add(buildCar('vortex', '#ff7a18', 3).root);
  show(audit(scene, 'world + 33 traffic + 6 cars'));
}

console.log('\nblocking draw calls (drawCalls) are what the CPU submits per frame;');
console.log('instanced meshes collapse many copies into one call.\n');
void rows;
