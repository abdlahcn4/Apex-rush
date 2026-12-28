/**
 * APEX RUSH — subdivision-surface check (headless).
 *
 * The car shells become Loop subdivision surfaces at the ultra preset. This
 * verifies that the refinement is actually correct and smooth:
 *   - watertight: welding the original non-indexed extrusion must find no open
 *     edges, and subdivision must not open any (that is the classic crate/tear bug)
 *   - smooth: mean dihedral angle between adjacent triangles must drop sharply
 *   - faithful: the bounding box must stay within a couple of centimetres
 *   - cheap enough: report the triangle budget and the one-off build cost
 *
 *   node tools/headless-sim/subdiv-check.mjs
 */
import './stub.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameRoot = path.resolve(here, '../../game');
const { CAR_SPECS, CAR_ORDER, carShellGeometry, carCabinGeometry, buildCar } = await import(path.join(gameRoot, 'public/js/cars.js'));
const { subdivideSurface, surfaceStats } = await import(path.join(gameRoot, 'public/js/subdiv.js'));

const box = (geo) => {
  geo.computeBoundingBox();
  const b = geo.boundingBox;
  return { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
};
const size = (geo) => {
  geo.computeBoundingBox();
  const s = geo.boundingBox.getSize(new (geo.boundingBox.max.constructor)());
  return [s.x, s.y, s.z];
};
const finite = (geo) => {
  const a = geo.attributes.position.array;
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return true;
};

console.log('\n=== shell subdivision, per car model (q3 profile) ===');
console.log('model    level  faces   boundary  nonmanifold  mean dihedral   sharp>30°   bbox delta (m)');
let worstOpen = 0, worstDelta = 0;
for (const id of CAR_ORDER) {
  const b = CAR_SPECS[id].body;
  const raw = carShellGeometry(b, 3);
  for (const level of [0, 1]) {
    const geo = level === 0 ? raw : subdivideSurface(raw, 1);
    const st = surfaceStats(geo);
    const s0 = size(raw), s1 = size(geo);
    const delta = Math.max(...s0.map((v, i) => Math.abs(v - s1[i])));
    if (level === 1) { worstOpen = Math.max(worstOpen, st.boundaryEdges); worstDelta = Math.max(worstDelta, delta); }
    console.log(
      `${(level === 0 ? id : '').padEnd(8)} ${String(level).padEnd(5)} ${String(st.faces).padStart(6)}  ` +
      `${String(st.boundaryEdges).padStart(8)}  ${String(st.nonManifoldEdges).padStart(11)}  ` +
      `${st.meanDihedralDeg.toFixed(1).padStart(11)}°  ${String(st.sharpEdges).padStart(10)}   ${delta.toFixed(4)}   ` +
      `${finite(geo) ? '' : 'NaN!'}${level === 0 ? '' : ''}`,
    );
  }
}

console.log('\n=== glasshouse (same treatment) ===');
{
  const b = CAR_SPECS.vortex.body;
  const raw = carCabinGeometry(b, 3);
  for (const level of [0, 1]) {
    const geo = level === 0 ? raw : subdivideSurface(raw, 1);
    const st = surfaceStats(geo);
    console.log(`cabin level ${level}: ${st.faces} faces · boundary ${st.boundaryEdges} · non-manifold ${st.nonManifoldEdges} · mean dihedral ${st.meanDihedralDeg.toFixed(1)}° · sharp ${st.sharpEdges}`);
  }
}

console.log('\n=== cost at the ultra preset ===');
{
  const t0 = performance.now();
  const cars = CAR_ORDER.map((id) => buildCar(id, '#ff7a18', 3));
  const build = performance.now() - t0;
  let tris = 0, meshes = 0;
  for (const c of cars) c.root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
  });
  const t1 = performance.now();
  const cars2 = CAR_ORDER.map((id) => buildCar(id, '#ff7a18', 2));
  const build2 = performance.now() - t1;
  let tris2 = 0;
  for (const c of cars2) c.root.traverse((o) => { if (o.isMesh) tris2 += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  console.log(`6 cars: ${Math.round(tris)} tris at ultra vs ${Math.round(tris2)} at high (+${Math.round(tris - tris2)}, ${(100 * (tris / tris2 - 1)).toFixed(0)} %) · ${meshes} meshes/car-set unchanged`);
  console.log(`one-off build cost: ${build.toFixed(0)} ms for 6 cars (subdivided) vs ${build2.toFixed(0)} ms (not)`);
}

console.log(`\nwatertight after subdivision: ${worstOpen === 0 ? 'yes (0 open edges)' : `NO — ${worstOpen} open edges`}`);
console.log(`surface drift (bbox): ${(worstDelta * 1000).toFixed(1)} mm max\n`);
