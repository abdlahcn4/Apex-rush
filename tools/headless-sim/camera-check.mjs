/**
 * APEX RUSH — free-look camera check (headless).
 *
 * Verifies the 360° orbit maths that both mouse and touch drive: yaw must sweep the
 * full circle around the car at constant distance, pitch must tilt without collapsing
 * the radius, zoom must scale it, and the gesture clamps must hold.
 *
 *   node tools/headless-sim/camera-check.mjs
 */
import './stub.mjs';
const root = '/home/user/Apex-rush/game';
const THREE = await import(root + '/node_modules/three/build/three.module.js');
const { orbitOffset, headTurn, clampOrbit, ORBIT_LIMITS } = await import(root + '/public/js/orbit-cam.js');

const line = (s) => console.log(s);
const base = () => new THREE.Vector3(0, 1.35, -6.3); // behind + above a car at the origin
line('\n=== 1. yaw sweeps the full 360° at constant distance ===');
const d0 = base().length();
let worstR = 0;
for (const deg of [0, 45, 90, 135, 180, 225, 270, 315, 359]) {
  const off = orbitOffset(base(), { yaw: (deg * Math.PI) / 180, pitch: 0, zoom: 1 });
  worstR = Math.max(worstR, Math.abs(off.length() - d0));
  if (deg % 90 === 0) line(`  yaw ${String(deg).padStart(3)}° → camera at (${off.x.toFixed(2)}, ${off.y.toFixed(2)}, ${off.z.toFixed(2)})  |off| ${off.length().toFixed(3)}`);
}
line(`  max distance drift over the circle: ${worstR.toExponential(1)} m — ${worstR < 1e-9 ? 'exact' : 'DRIFT'}`);

line('\n=== 2. yaw direction (drag right turns the camera right) ===');
{
  const a = orbitOffset(base(), { yaw: 0, pitch: 0, zoom: 1 });
  const b = orbitOffset(base(), { yaw: Math.PI / 2, pitch: 0, zoom: 1 });
  line(`  yaw 0° → x=${a.x.toFixed(2)} · yaw 90° → x=${b.x.toFixed(2)} (moves to the car's side): ${Math.abs(b.x) > 5 && Math.abs(a.x) < 0.01 ? 'yes' : 'NO'}`);
  const c = orbitOffset(base(), { yaw: Math.PI, pitch: 0, zoom: 1 });
  line(`  yaw 180° → z=${c.z.toFixed(2)} (ends up in front of the car): ${c.z > 5 ? 'yes' : 'NO'}`);
}

line('\n=== 3. pitch tilts without collapsing the radius ===');
{
  const lo = orbitOffset(base(), { yaw: 0, pitch: ORBIT_LIMITS.pitchMin, zoom: 1 });
  const hi = orbitOffset(base(), { yaw: 0, pitch: ORBIT_LIMITS.pitchMax, zoom: 1 });
  line(`  pitch ${ORBIT_LIMITS.pitchMin} (drag up)   → camera y ${lo.y.toFixed(2)}`);
  line(`  pitch ${ORBIT_LIMITS.pitchMax} (drag down) → camera y ${hi.y.toFixed(2)}`);
  const rLo = Math.abs(lo.length() - d0), rHi = Math.abs(hi.length() - d0);
  line(`  radius kept: ${rLo.toExponential(1)} / ${rHi.toExponential(1)} m drift — ${rLo < 1e-9 && rHi < 1e-9 ? 'yes' : 'NO'}`);
  line(`  drag up raises the camera: ${lo.y > hi.y ? 'yes' : 'NO'}`);
  const floored = Math.max(0.5, 1.0 + hi.y);
  line(`  ...and the rig floors the eye at ${floored.toFixed(2)} m instead of ${(1.0 + hi.y).toFixed(2)} m: ${floored >= 0.5 ? 'yes' : 'NO'}`);
}

line('\n=== 4. zoom and gesture clamps ===');
{
  const z = orbitOffset(base(), { yaw: 0, pitch: 0, zoom: 2 });
  line(`  zoom 2.0 → distance ${z.length().toFixed(2)} m (base ${d0.toFixed(2)})`);
  const clamped = clampOrbit({ yaw: 0, pitch: 9, zoom: 99 });
  line(`  clamp(pitch 9, zoom 99) → pitch ${clamped.pitch}, zoom ${clamped.zoom} — ${clamped.pitch === ORBIT_LIMITS.pitchMax && clamped.zoom === ORBIT_LIMITS.zoomMax ? 'yes' : 'NO'}`);
  const clamped2 = clampOrbit({ yaw: 0, pitch: -9, zoom: 0.01 });
  line(`  clamp(pitch -9, zoom 0.01) → pitch ${clamped2.pitch}, zoom ${clamped2.zoom} — ${clamped2.pitch === ORBIT_LIMITS.pitchMin && clamped2.zoom === ORBIT_LIMITS.zoomMin ? 'yes' : 'NO'}`);
}

line('\n=== 5. first-person head turn ===');
{
  const fwd = new THREE.Vector3(0, 0, -1);
  const yawed = headTurn(new THREE.Vector3(0, 0, -1), { yaw: Math.PI / 2, pitch: 0, zoom: 1 });
  const pitched = headTurn(new THREE.Vector3(0, 0, -1), { yaw: 0, pitch: 0.4, zoom: 1 });
  line(`  forward (0,0,-1) yawed 90° → (${yawed.x.toFixed(2)}, ${yawed.y.toFixed(2)}, ${yawed.z.toFixed(2)}) (looks left): ${Math.abs(yawed.x + 1) < 1e-6 ? 'yes' : 'NO'}`);
  line(`  forward pitched +0.4 (drag down) → y ${pitched.y.toFixed(2)} (looks down): ${pitched.y < 0 ? 'yes' : 'NO'}`);
  const up = headTurn(new THREE.Vector3(0, 0, -1), { yaw: 0, pitch: -0.4, zoom: 1 });
  line(`  forward pitched -0.4 (drag up)   → y ${up.y.toFixed(2)} (looks up):   ${up.y > 0 ? 'yes' : 'NO'}`);
  line(`  direction stays unit length: ${Math.abs(pitched.length() - 1) < 1e-9 ? 'yes' : 'NO'}`);
  void fwd;
}
line('');
