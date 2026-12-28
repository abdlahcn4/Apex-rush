import * as THREE from 'three';
import { subdivideSurface } from './subdiv.js';

/* Car catalogue. top = m/s, accel = m/s², brake = m/s², handling = multiplier */
export const CAR_SPECS = {
  vortex: { id: 'vortex', name: 'Vortex GT', tag: 'STARTER SUPERCAR', tier: 1, price: 0, top: 70, accel: 12, brake: 26, handling: 1.0, color: '#2ecc40',
    body: { L: 4.5, W: 2.0, wb: 1.35, wr: 0.36, noseY: 0.52, hoodY: 0.74, beltY: 0.86, tailY: 0.96, cabF: 0.75, roofF: -0.05, roofB: -0.85, cabB: -1.55, cabTop: 1.18, wing: 1 } },
  falcon: { id: 'falcon', name: 'Falcon RS', tag: 'TRACK COUPE', tier: 2, price: 2500, top: 75, accel: 13, brake: 28, handling: 1.06, color: '#e63946',
    body: { L: 4.55, W: 1.95, wb: 1.38, wr: 0.36, noseY: 0.56, hoodY: 0.8, beltY: 0.9, tailY: 1.0, cabF: 0.6, roofF: -0.15, roofB: -1.0, cabB: -1.65, cabTop: 1.3, wing: 2 } },
  titan: { id: 'titan', name: 'Titan V8', tag: 'MUSCLE', tier: 2, price: 4000, top: 79, accel: 14.5, brake: 25, handling: 0.94, color: '#f4a261',
    body: { L: 4.8, W: 2.02, wb: 1.45, wr: 0.38, noseY: 0.72, hoodY: 0.92, beltY: 0.96, tailY: 0.97, cabF: 0.3, roofF: -0.3, roofB: -1.15, cabB: -1.65, cabTop: 1.36, wing: 1, scoop: true } },
  nimbus: { id: 'nimbus', name: 'Nimbus E-GT', tag: 'ELECTRIC GT', tier: 3, price: 6500, top: 81, accel: 17, brake: 29, handling: 1.08, color: '#f1faee',
    body: { L: 4.7, W: 1.98, wb: 1.42, wr: 0.37, noseY: 0.56, hoodY: 0.78, beltY: 0.88, tailY: 0.98, cabF: 0.9, roofF: 0.0, roofB: -1.2, cabB: -2.0, cabTop: 1.3, wing: 0 } },
  raptor: { id: 'raptor', name: 'Raptor X', tag: 'HYPERCAR', tier: 4, price: 10000, top: 88, accel: 17.5, brake: 31, handling: 1.12, color: '#ffbe0b',
    body: { L: 4.6, W: 2.05, wb: 1.38, wr: 0.36, noseY: 0.42, hoodY: 0.66, beltY: 0.8, tailY: 0.92, cabF: 0.85, roofF: 0.15, roofB: -0.6, cabB: -1.4, cabTop: 1.1, wing: 2 } },
  phantom: { id: 'phantom', name: 'Phantom LM', tag: 'LE MANS PROTOTYPE', tier: 5, price: 16000, top: 95, accel: 19, brake: 34, handling: 1.18, color: '#7b2ff7',
    body: { L: 4.9, W: 2.05, wb: 1.5, wr: 0.36, noseY: 0.38, hoodY: 0.6, beltY: 0.78, tailY: 0.96, cabF: 0.7, roofF: 0.1, roofB: -0.5, cabB: -1.0, cabTop: 1.08, wing: 2, fin: true } },
};
export const CAR_ORDER = ['vortex', 'falcon', 'titan', 'nimbus', 'raptor', 'phantom'];
export const PAINTS = ['#2ecc40', '#e63946', '#1fa2ff', '#ffbe0b', '#f4a261', '#7b2ff7', '#f1faee', '#111318', '#ff5fa2', '#00d1b2', '#8d99ae', '#c0392b'];
export const MAX_UPGRADE = 5;

export function carStats(id, up = { engine: 0, brakes: 0, handling: 0 }) {
  const s = CAR_SPECS[id] || CAR_SPECS.vortex;
  return {
    top: s.top * (1 + 0.035 * up.engine),
    accel: s.accel * (1 + 0.07 * up.engine),
    brake: s.brake * (1 + 0.1 * up.brakes),
    handling: s.handling * (1 + 0.045 * up.handling),
  };
}
export function upgradeCost(id, level) {
  const s = CAR_SPECS[id];
  return Math.round((200 + 150 * s.tier) * (level + 1));
}

export const QUALITY = { low: 0, medium: 1, high: 2, ultra: 3 };

/* ---------------- shared materials ---------------- */
const shared = {};
function mats() {
  if (shared.glass) return shared;
  shared.glass = new THREE.MeshStandardMaterial({ color: 0x1b2733, metalness: 0.85, roughness: 0.06, envMapIntensity: 2.1 });
  shared.tail = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1020, emissiveIntensity: 0.9 });
  shared.stripe = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4, metalness: 0.3 });
  shared.tire = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 });
  shared.rim = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 1, roughness: 0.22 });
  shared.darkRim = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.9, roughness: 0.3 });
  shared.black = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.55, metalness: 0.2 });
  shared.carbon = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.35, metalness: 0.6 });
  shared.chrome = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 1, roughness: 0.1 });
  shared.head = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e0, emissiveIntensity: 2.2 });
  shared.caliper = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.4, metalness: 0.3 });
  shared.disc = new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.8, roughness: 0.35 });
  // shared materials survive model disposal (disposeModel skips them)
  for (const m of Object.values(shared)) m.userData.shared = true;
  return shared;
}

export function makePaint(color, q) {
  if (q >= 2) return new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.2 });
  return new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.34, envMapIntensity: 1.1 });
}

let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 10, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.75)');
  gr.addColorStop(0.6, 'rgba(0,0,0,0.4)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}
let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,244,220,0.5)');
  gr.addColorStop(1, 'rgba(255,226,180,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/**
 * Emission as light bloom instead of just a bright material: an additive card that
 * reads as lamp glare. The renderer is ACES-tone-mapped with no post chain, so a
 * bloom pass is off the table; an additive quad gives the same read for one draw call.
 */
export function glowMaterial(color, opacity = 1) {
  const m = new THREE.MeshBasicMaterial({
    map: glowTexture(), color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  return m; // not shared by default: disposeModel() must free per-car glare cards
}
const glowPlane = new THREE.PlaneGeometry(1, 1);
glowPlane.userData.shared = true;

export function makeBlobShadow(w, l) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.04;
  m.renderOrder = 1;
  return m;
}

/**
 * Frees a model built by buildCar()/buildTraffic(): per-car geometries and
 * materials are disposed, everything cached or shared (rims, glass, traffic
 * colours, blob-shadow texture) is left alone. Without this every race leaked
 * ~40 GPU buffers per car because removed objects are never disposed by three.
 */
export function disposeModel(model) {
  const root = model?.root;
  if (!root) return;
  const done = new Set(); // materials are shared across meshes: dispose once
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
    for (const m of [].concat(o.material || [])) {
      if (!m || m.userData?.shared || done.has(m)) continue;
      done.add(m);
      m.dispose();
    }
  });
}

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

/** Concatenate geometries (index-free) — used to bake spokes into the rim, and to batch panels. */
function mergeGeos(list) {
  const pos = [], nor = [], uv = [];
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    if (g.attributes.uv) uv.push(...g.attributes.uv.array);
    else for (let i = 0; i < g.attributes.position.count; i++) uv.push(0, 0);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
}

/**
 * Collapses a group's static child meshes into one mesh per material.
 *
 * A car body is ~24 boxes and extrusions that never move relative to each other,
 * so it cost 24 draw calls for nothing. Baking each child's transform into its
 * geometry and merging per material gives the identical surface in ~8 calls.
 */
function mergeByMaterial(group) {
  const byMat = new Map();
  for (const child of [...group.children]) {
    if (!child.isMesh || child.isInstancedMesh || child.children.length) continue;
    child.updateMatrix();
    const geo = child.geometry.clone().applyMatrix4(child.matrix);
    let e = byMat.get(child.material);
    if (!e) { e = { geos: [], cast: false, receive: false }; byMat.set(child.material, e); }
    e.geos.push(geo);
    e.cast = e.cast || child.castShadow;
    e.receive = e.receive || child.receiveShadow;
    group.remove(child);
  }
  for (const [mat, e] of byMat) {
    const mesh = new THREE.Mesh(e.geos.length === 1 ? e.geos[0] : mergeGeos(e.geos), mat);
    mesh.castShadow = e.cast;
    mesh.receiveShadow = e.receive;
    group.add(mesh);
  }
}

const wheelGeoCache = new Map();
/** Every wheel of a model is identical: build tyre/rim/hub/caliper geometries once. */
function wheelGeos(wr, q, dark) {
  const key = `${wr}|${q}|${dark ? 1 : 0}`;
  const hit = wheelGeoCache.get(key);
  if (hit) return hit;
  const seg = q >= 2 ? 26 : 14;
  const rimParts = [new THREE.CylinderGeometry(wr * 0.68, wr * 0.68, 0.31, seg).rotateZ(Math.PI / 2)];
  const out = {
    tire: new THREE.CylinderGeometry(wr, wr, 0.3, seg).rotateZ(Math.PI / 2),
    // the 5 spokes share the rim's material and never move relative to it: bake them in
    rim: null,
    hub: null,
    caliper: null,
  };
  if (q >= 1) {
    for (let i = 0; i < 5; i++) rimParts.push(new THREE.BoxGeometry(0.33, wr * 1.22, 0.07).rotateX((i / 5) * Math.PI));
    out.hub = new THREE.CylinderGeometry(wr * 0.62, wr * 0.62, 0.315, seg).rotateZ(Math.PI / 2);
    out.caliper = new THREE.BoxGeometry(0.12, 0.18, 0.2);
  }
  out.rim = mergeGeos(rimParts);
  for (const g of Object.values(out)) if (g) g.userData.shared = true;
  wheelGeoCache.set(key, out);
  return out;
}

function makeWheel(wr, q, dark) {
  const M = mats();
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  pivot.add(spin);
  const G = wheelGeos(wr, q, dark);
  spin.add(new THREE.Mesh(G.tire, M.tire));
  spin.add(new THREE.Mesh(G.rim, dark ? M.darkRim : M.rim));
  if (G.hub) {
    spin.add(new THREE.Mesh(G.hub, M.black));
    const cal = new THREE.Mesh(G.caliper, M.caliper);
    cal.position.set(0, wr * 0.32, -0.1);
    pivot.add(cal);
  }
  return { pivot, spin };
}

/**
 * Level-1 subdivision quadruples the triangle count, so it is reserved for the
 * ultra preset — and only for geometry that is not instanced (see ANALYSIS.md §5.3).
 */
const SUBDIV_QUALITY = 3;
function smoothSurface(geo, q) {
  return q >= SUBDIV_QUALITY ? subdivideSurface(geo, 1) : geo;
}

/** The shell's side profile, extruded across the width (before subdivision). */
export function carShellGeometry(b, q) {
  const hl = b.L / 2, W = b.W, wb = b.wb, wr = b.wr, ar = wr + 0.1, y0 = 0.3;
  const s = new THREE.Shape();
  s.moveTo(-hl, y0 + 0.06);
  s.lineTo(-wb - ar, y0);
  s.absarc(-wb, wr, ar, Math.PI, 0, true);
  s.lineTo(wb - ar, y0);
  s.absarc(wb, wr, ar, Math.PI, 0, true);
  s.lineTo(hl, y0 + 0.03);
  s.quadraticCurveTo(hl + 0.1, b.noseY * 0.7, hl, b.noseY);
  s.quadraticCurveTo(hl - 0.6, b.hoodY, b.cabF, b.beltY);
  s.lineTo(b.cabB, b.beltY + 0.03);
  s.quadraticCurveTo(-hl + 0.3, b.tailY + 0.02, -hl, b.tailY - 0.06);
  s.lineTo(-hl - 0.03, y0 + 0.06);
  const depth = W - 0.24;
  const lp = b.lowPoly; // traffic is only ever seen at distance
  const geo = new THREE.ExtrudeGeometry(s, {
    depth, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.08,
    bevelSegments: lp ? 1 : q >= 2 ? 4 : 2, curveSegments: lp ? 4 : q >= 2 ? 14 : 7,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/** Half width of the glasshouse *after* the bevel — the roof cap and pillars key off this. */
export const cabinHalfWidth = (b) => (b.W * 0.7 - 0.14) / 2 + 0.09;

/** The glasshouse, extruded the same way (before subdivision). */
export function carCabinGeometry(b, q) {
  const W = b.W;
  const cs = new THREE.Shape();
  cs.moveTo(b.cabF + 0.05, b.beltY - 0.02);
  cs.quadraticCurveTo(b.roofF + 0.3, b.cabTop - 0.02, b.roofF, b.cabTop);
  cs.lineTo(b.roofB, b.cabTop);
  cs.quadraticCurveTo(b.cabB + 0.2, b.cabTop - 0.06, b.cabB - 0.05, b.beltY + 0.02);
  cs.lineTo(b.cabF + 0.05, b.beltY - 0.02);
  const cabD = W * 0.7 - 0.14;
  const lp = b.lowPoly;
  const geo = new THREE.ExtrudeGeometry(cs, {
    depth: cabD, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.05,
    bevelSegments: lp ? 1 : 2, curveSegments: lp ? 4 : 8,
  });
  geo.translate(0, 0, -cabD / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/**
 * An extrusion is a constant-width slab. Real bodywork narrows toward the nose and tail and
 * pulls in above the shoulder, so nudge each shell vertex in X: this is what turns the boxy
 * slab into something with flanks and haunches.
 */
function sculptShell(geo, b, y0) {
  const hl = b.L / 2;
  const z0 = b.wb + 0.2;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), z = pos.getZ(i);
    // nose/tail taper: full width across the axles, pulled in beyond them
    const t = Math.min(1, Math.max(0, (Math.abs(z) - z0) / Math.max(0.01, hl - z0)));
    const taperZ = 1 - 0.13 * t * t;
    // tumblehome above the shoulder line
    const ry = Math.min(1, Math.max(0, (y - (y0 + 0.2)) / Math.max(0.01, b.beltY - y0)));
    const taperY = 1 - 0.12 * ry * ry;
    pos.setX(i, pos.getX(i) * taperZ * taperY);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

/** Builds a detailed procedural sports car. Forward = +Z, ground at y=0. */
export function buildCar(id, color, q = 2) {
  const spec = CAR_SPECS[id] || CAR_SPECS.vortex;
  const b = spec.body;
  const M = mats();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const paint = makePaint(color, q);
  const hl = b.L / 2, W = b.W, wb = b.wb, wr = b.wr, ar = wr + 0.1, y0 = 0.3;

  // --- main shell (side profile extruded across the width)
  const shellGeo = smoothSurface(carShellGeometry(b, q), q);
  sculptShell(shellGeo, b, y0);
  const shell = new THREE.Mesh(shellGeo, paint);
  body.add(shell);

  // --- cabin glass
  body.add(new THREE.Mesh(smoothSurface(carCabinGeometry(b, q), q), M.glass));
  // painted roof panel
  const roofLen = Math.max(0.3, b.roofF - b.roofB);
  const cabHalf = cabinHalfWidth(b);
  const roof = box(cabHalf * 2 - 0.01, 0.05, roofLen + 0.04, paint, 0, b.cabTop + 0.072, (b.roofF + b.roofB) / 2);
  body.add(roof);

  // --- lights
  const head = M.head;
  for (const sx of [-1, 1]) {
    const hlm = box(0.46, 0.09, 0.22, head, sx * W * 0.32, b.noseY - 0.03, hl - 0.01);
    hlm.rotation.x = -0.25;
    body.add(hlm);
    body.add(box(0.12, 0.05, 0.3, M.black, sx * (W / 2 + 0.02), b.beltY + 0.12, b.cabF - 0.15)); // mirror arm
    body.add(box(0.2, 0.12, 0.08, paint, sx * (W / 2 + 0.1), b.beltY + 0.16, b.cabF - 0.15)); // mirror
    body.add(box(0.08, 0.14, b.L * 0.5, M.carbon, sx * (W / 2 + 0.02), y0 + 0.07, 0)); // side skirt
  }
  const tail = M.tail;
  body.add(box(W * 0.86, 0.08, 0.06, tail, 0, b.tailY - 0.17, -hl - 0.12));
  for (const sx of [-1, 1]) body.add(box(0.4, 0.13, 0.06, tail, sx * W * 0.34, b.tailY - 0.2, -hl - 0.13));
  body.add(box(W * 0.62, 0.16, 0.1, M.black, 0, 0.42, hl + 0.1)); // grille
  body.add(box(W * 0.8, 0.14, 0.2, M.carbon, 0, 0.36, -hl - 0.06)); // diffuser
  for (const sx of [-1, 1]) {
    for (const off of [0.3, 0.47]) {
      const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.15, 10), M.chrome);
      ex.rotation.x = Math.PI / 2;
      ex.position.set(sx * off, 0.44, -hl - 0.02); // flush with the rear fascia
      body.add(ex);
    }
  }
  // --- aero
  if (b.wing === 1) body.add(box(W * 0.84, 0.05, 0.22, M.carbon, 0, b.tailY + 0.03, -hl + 0.15));
  if (b.wing === 2) {
    const wy = b.tailY + 0.24;
    body.add(box(W * 0.98, 0.05, 0.42, M.carbon, 0, wy, -hl + 0.32));
    for (const sx of [-1, 1]) {
      body.add(box(0.05, 0.26, 0.1, M.carbon, sx * W * 0.28, wy - 0.13, -hl + 0.32));
      body.add(box(0.04, 0.15, 0.46, M.carbon, sx * W * 0.49, wy + 0.01, -hl + 0.32));
    }
  }
  if (b.scoop) {
    body.add(box(0.46, 0.1, 0.6, M.black, 0, b.hoodY + 0.06, hl - 1.0));
    body.add(box(0.5, 0.03, 0.07, paint, 0, b.hoodY + 0.1, hl - 0.72)); // scoop lip
  }
  if (b.fin) body.add(box(0.04, 0.34, 1.4, paint, 0, b.tailY + 0.1, -hl + 0.95));
  if (q >= 1) {
    // racing stripe on lighter cars
    body.add(box(0.26, 0.012, roofLen + 0.02, M.stripe, 0, b.cabTop + 0.099, (b.roofF + b.roofB) / 2));
  }


  // ---- wheel arches: a painted flare over each wheel plus a dark arch lip. Without these
  // the wheels appear to intersect a smooth flank, which is the main "not a real car" tell.
  const cabX = cabinHalfWidth(b) + 0.02;
  const flareR = wr + 0.13;
  const flareGeo = new THREE.TorusGeometry(flareR, 0.05, 6, 18, Math.PI);
  const lipGeo = new THREE.TorusGeometry(flareR + 0.02, 0.018, 4, 18, Math.PI);
  for (const sx of [-1, 1]) {
    for (const sz of [1, -1]) {
      const f = new THREE.Mesh(flareGeo, paint);
      f.position.set(sx * (W / 2 - 0.03), wr, sz * wb);
      f.rotation.y = Math.PI / 2;
      body.add(f);
      const lip = new THREE.Mesh(lipGeo, M.black);
      lip.position.set(sx * (W / 2 - 0.015), wr, sz * wb);
      lip.rotation.y = Math.PI / 2;
      body.add(lip);
    }
  }

  // ---- greenhouse: body-coloured A/B/C pillars and a beltline trim turn the extruded
  // glass block into a window frame, which is what the silhouette reads first.
  const pillarAngle = (y0p, z0p, y1p, z1p) => Math.atan2(z1p - z0p, y1p - y0p);
  const pillar = (len, thick, y, z, ang, mat = paint) => {
    const p = box(thick, len, thick * 1.3, mat, 0, y, z);
    p.rotation.x = ang;
    return p;
  };
  const aLen = Math.hypot(b.cabTop - b.beltY, b.roofF - b.cabF);
  const cLen = Math.hypot(b.cabTop - b.beltY, b.cabB - b.roofB);
  const aAng = pillarAngle(b.beltY, b.cabF, b.cabTop, b.roofF);
  const cAng = pillarAngle(b.cabTop, b.roofB, b.beltY, b.cabB);
  const pillarY = (b.beltY + b.cabTop) / 2;
  for (const sx of [-1, 1]) {
    body.add(pillar(aLen, 0.1, pillarY, (b.cabF + b.roofF) / 2, aAng));
    body.add(pillar(cLen, 0.11, pillarY, (b.roofB + b.cabB) / 2, cAng));
    body.add(box(0.09, b.cabTop - b.beltY, 0.1, paint, sx * cabX, pillarY, (b.cabF + b.cabB) / 2 + 0.15));
    // door shut line + handle
    body.add(box(0.008, 0.42, 0.02, M.black, sx * (W / 2 + 0.004), b.beltY - 0.3, b.cabF - 0.28));
    body.add(box(0.008, 0.34, 0.02, M.black, sx * (W / 2 + 0.004), b.beltY - 0.34, b.cabB + 0.18));
    body.add(box(0.13, 0.032, 0.035, M.chrome, sx * (W / 2 + 0.03), b.beltY - 0.14, b.cabB + 0.42));
  }
  // front fender vent + bonnet louvres (the rocker skirt and diffuser already exist above)
  for (const sx of [-1, 1]) {
    body.add(box(0.05, 0.11, 0.3, M.black, sx * (W / 2 + 0.004), b.beltY - 0.42, wb + flareR + 0.18));
    // power-dome louvres on the bonnet
    for (let i = 0; i < 3; i++) body.add(box(0.3, 0.022, 0.05, M.black, sx * W * 0.2, b.hoodY + 0.012, hl - 0.6 - i * 0.13));
  }

  // beltline trim
  body.add(box(W * 0.99, 0.026, Math.abs(b.cabF - b.cabB), M.black, 0, b.beltY + 0.015, (b.cabF + b.cabB) / 2));

  // ---- front end: splitter, grille with slats, side intakes, LED signature
  body.add(box(W * 0.98, 0.045, 0.3, M.carbon, 0, 0.2, hl - 0.1)); // splitter
  body.add(box(W * 0.46, 0.26, 0.07, M.black, 0, 0.62, hl + 0.05)); // grille recess
  for (let i = 0; i < 3; i++) body.add(box(W * 0.42, 0.02, 0.03, M.carbon, 0, 0.54 + i * 0.075, hl + 0.09));
  for (const sx of [-1, 1]) {
    body.add(box(0.32, 0.2, 0.07, M.black, sx * W * 0.34, 0.56, hl + 0.03)); // brake duct
    body.add(box(0.34, 0.03, 0.03, M.head, sx * W * 0.3, b.noseY + 0.05, hl + 0.005)); // LED signature
  }

  // ---- rear end: diffuser with vanes, quad exhausts, tail-light clusters
  for (let i = -2; i <= 2; i++) body.add(box(0.022, 0.15, 0.26, M.carbon, i * W * 0.09, 0.33, -hl - 0.03)); // diffuser vanes
  const lip3 = new THREE.Mesh(flareGeo, paint); // roof-level rear lip used by wingless models
  lip3.visible = b.wing === 0;
  lip3.position.set(0, b.tailY + 0.02, -hl + 0.06);
  lip3.rotation.set(0, 0, 0);
  lip3.scale.set(1, 0.25, 1);
  body.add(lip3);

  // one mesh per material instead of ~24 individual panels
  mergeByMaterial(body);

  // --- wheels (front = +Z)
  const wheels = [];
  const dark = spec.tier % 2 === 0;
  for (const [sx, sz, front] of [[-1, 1, true], [1, 1, true], [-1, -1, false], [1, -1, false]]) {
    const w = makeWheel(wr, q, dark);
    w.pivot.position.set(sx * (W / 2 - 0.13), wr, sz * wb);
    w.front = front;
    root.add(w.pivot);
    wheels.push(w);
  }
  // lamp glare (emission bloom substitute): one card per end, merged with the body below
  const glowHead = glowMaterial(0xfff2d8, 0.9);
  const glowTail = glowMaterial(0xff3a2a, 0.55);
  const gh = new THREE.Mesh(glowPlane, glowHead);
  gh.position.set(0, b.noseY + 0.02, hl + 0.07);
  gh.scale.set(W * 1.02, 0.6, 1);
  const gt = new THREE.Mesh(glowPlane, glowTail);
  gt.position.set(0, b.tailY - 0.2, -hl - 0.16);
  gt.scale.set(W * 0.92, 0.46, 1);
  body.add(gh, gt);
  const glowMeshes = new Set([gh, gt]);

  const shadow = makeBlobShadow(W * 1.35, b.L * 1.15);
  root.add(shadow);

  root.traverse((o) => {
    if (o.isMesh && o !== shadow && !glowMeshes.has(o)) {
      o.castShadow = q >= 2;
      o.receiveShadow = false;
    }
  });
  return {
    root, body, wheels, paint, tail, spec, wr,
    glow: { head: glowHead, tail: glowTail },
    setColor: (c) => paint.color.set(c),
  };
}

/* ---------------- traffic vehicles ---------------- */
const TRAFFIC_TYPES = {
  // profile = the same side-profile fields buildCar() uses, so traffic gets a lofted
  // car body (tapered nose/tail, raked screens) rather than a stack of boxes
  sedan: { L: 4.4, W: 1.85, H: 0.75, cabH: 0.55, cabL: 2.2, cabZ: -0.2,
    profile: { L: 4.4, W: 1.85, wb: 1.42, wr: 0.34, noseY: 0.5, hoodY: 0.8, beltY: 0.88, tailY: 0.92,
      cabF: 0.55, roofF: -0.25, roofB: -1.05, cabB: -1.6, cabTop: 1.32, wing: 0, lowPoly: true } },
  suv: { L: 4.7, W: 1.95, H: 0.95, cabH: 0.65, cabL: 2.8, cabZ: -0.4,
    profile: { L: 4.7, W: 1.95, wb: 1.5, wr: 0.34, noseY: 0.62, hoodY: 1.0, beltY: 1.06, tailY: 1.1,
      cabF: 0.5, roofF: -0.4, roofB: -1.75, cabB: -2.3, cabTop: 1.78, wing: 0, lowPoly: true } },
  van: { L: 5.2, W: 2.0, H: 1.5, cabH: 0.6, cabL: 1.2, cabZ: 1.6,
    profile: { L: 5.2, W: 2.0, wb: 1.75, wr: 0.34, noseY: 0.7, hoodY: 1.05, beltY: 1.1, tailY: 1.12,
      cabF: 1.15, roofF: 0.75, roofB: -2.3, cabB: -2.55, cabTop: 2.05, wing: 0, lowPoly: true } },
  truck: { L: 9.5, W: 2.4, H: 2.9, cabH: 0, cabL: 0, cabZ: 0 },
};
export const TRAFFIC_COLORS = ['#d9d9d9', '#3b3f48', '#8a1c1c', '#1d3557', '#f1f1f1', '#6c757d', '#2a9d8f', '#e9c46a', '#264653', '#b5838d'];
const geoCache = {};

let trafficMats = null;
function trafficMaterials() {
  if (trafficMats) return trafficMats;
  const M = mats();
  trafficMats = {
    body: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.4, roughness: 0.45 }),
    trailer: new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 0.3, roughness: 0.5 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x440000, emissive: 0xff2020, emissiveIntensity: 1.2 }),
    glass: M.glass,
    head: M.head,
    tire: M.tire,
    shadow: new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }),
  };
  for (const m of Object.values(trafficMats)) m.userData.shared = true;
  return trafficMats;
}

function trafficGeos(type) {
  const t = TRAFFIC_TYPES[type];
  const c = (geoCache[type] ??= {});
  if (t.profile) {
    // lofted body + glasshouse, low-poly so a 33-car fleet still fits the budget
    if (!c.body) {
      c.body = carShellGeometry(t.profile, 0);
      sculptShell(c.body, t.profile, 0.22);
      c.cab = carCabinGeometry(t.profile, 0);
      const p2 = t.profile;
      c.roof = new THREE.BoxGeometry(cabinHalfWidth(p2) * 2 - 0.01, 0.05, p2.roofF - p2.roofB + 0.04);
    }
  } else {
    c.body ??= new THREE.BoxGeometry(t.W, t.H, t.L);
  }
  const wr = type === 'truck' ? 0.5 : 0.34;
  c.wheel ??= new THREE.CylinderGeometry(wr, wr, 0.28, 12).rotateZ(Math.PI / 2);
  c.light ??= new THREE.BoxGeometry(0.4, 0.14, 0.05);
  if (type === 'truck') {
    c.trailer ??= new THREE.BoxGeometry(t.W, 2.6, 7.0);
    c.cabBox ??= new THREE.BoxGeometry(t.W, 2.2, 2.2);
    c.windshield ??= new THREE.BoxGeometry(t.W * 0.9, 0.9, 0.05);
  }
  for (const g of Object.values(c)) g.userData.shared = true;
  return c;
}

const shadowPlane = new THREE.PlaneGeometry(1, 1);
shadowPlane.userData.shared = true;

let trafficGlowMats = null;
function trafficGlow() {
  if (!trafficGlowMats) {
    trafficGlowMats = { head: glowMaterial(0xfff2d8, 0.55), tail: glowMaterial(0xff3a2a, 0.4) };
    // one pair of materials serves every traffic instance, so it must outlive disposal
    for (const m of Object.values(trafficGlowMats)) m.userData.shared = true;
  }
  return trafficGlowMats;
}

function trafficPart(geo, mat, pos, { rotX = 0, scale = null, colored = false, renderOrder = 0 } = {}) {
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    rotX ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX) : new THREE.Quaternion(),
    scale ? new THREE.Vector3(scale[0], scale[1], scale[2]) : new THREE.Vector3(1, 1, 1),
  );
  return { geo, mat, matrix: m, colored, renderOrder, noShadow: renderOrder > 0 };
}

const trafficLayouts = new Map();

/**
 * Describes a traffic vehicle as a list of rigid parts (geometry + material +
 * local transform) instead of a tree of meshes, so a whole fleet can be drawn
 * with one InstancedMesh per part. Cars never steer or spin their wheels, so
 * nothing about them needs an individual Object3D.
 */
export function trafficLayout(type) {
  const hit = trafficLayouts.get(type);
  if (hit) return hit;
  const t = TRAFFIC_TYPES[type];
  const M = trafficMaterials();
  const G = trafficGeos(type);
  const wr = type === 'truck' ? 0.5 : 0.34;
  const hz = t.L / 2;
  const parts = [];

  if (type === 'truck') {
    parts.push(trafficPart(G.trailer, M.trailer, [0, wr + 1.45, -1.2]));
    parts.push(trafficPart(G.cabBox, M.body, [0, wr + 1.2, 3.55], { colored: true }));
    parts.push(trafficPart(G.windshield, M.glass, [0, wr + 1.75, 4.66]));
  } else if (t.profile) {
    parts.push(trafficPart(G.body, M.body, [0, 0, 0], { colored: true })); // profile is built on the ground plane
    parts.push(trafficPart(G.cab, M.glass, [0, 0, 0]));
    parts.push(trafficPart(G.roof, M.body, [0, t.profile.cabTop + 0.072, (t.profile.roofF + t.profile.roofB) / 2], { colored: true }));
  } else {
    parts.push(trafficPart(G.body, M.body, [0, wr + t.H / 2 - 0.05, 0], { colored: true }));
    if (G.cab) parts.push(trafficPart(G.cab, M.glass, [0, wr + t.H + t.cabH / 2 - 0.06, t.cabZ]));
  }
  for (const sx of [-1, 1]) {
    parts.push(trafficPart(G.light, M.tail, [sx * (t.W / 2 - 0.3), wr + 0.55, -hz - 0.03]));
    parts.push(trafficPart(G.light, M.head, [sx * (t.W / 2 - 0.3), wr + 0.45, hz + 0.03]));
    for (const z of type === 'truck' ? [3.6, -2.5, -4.0] : [hz - 0.95, -hz + 0.95]) {
      parts.push(trafficPart(G.wheel, M.tire, [sx * (t.W / 2 - 0.12), wr, z]));
    }
  }
  // lamp glare, shared by every instance: +2 draw calls for the entire fleet
  const glow = trafficGlow();
  parts.push(trafficPart(shadowPlane, glow.head, [0, wr + 0.45, hz + 0.1], { scale: [t.W * 0.9, 0.5, 1], renderOrder: 2 }));
  parts.push(trafficPart(shadowPlane, glow.tail, [0, wr + 0.5, -hz - 0.1], { scale: [t.W * 0.9, 0.42, 1], renderOrder: 2 }));

  // contact shadow, same footprint/height as makeBlobShadow()
  parts.push(trafficPart(shadowPlane, M.shadow, [0, 0.04, 0], {
    rotX: -Math.PI / 2, scale: [t.W * 1.3, t.L * 1.1, 1], renderOrder: 1,
  }));

  const out = { L: t.L, W: t.W, type, parts };
  trafficLayouts.set(type, out);
  return out;
}

export const TRAFFIC_LIST = ['sedan', 'sedan', 'sedan', 'suv', 'suv', 'van', 'truck'];

/* ---------------- name tags ---------------- */
export function makeNameTag(name, color = '#ff7a18', sub = '') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');
  const draw = (n, s) => {
    g.clearRect(0, 0, 512, 128);
    g.font = 'italic 900 46px Segoe UI, Roboto, Arial';
    const w = Math.min(470, g.measureText(n).width + 70);
    const x = 256 - w / 2;
    g.fillStyle = 'rgba(10,14,26,0.82)';
    g.beginPath();
    if (g.roundRect) g.roundRect(x, 24, w, 64, 14); else g.rect(x, 24, w, 64);
    g.fill();
    g.fillStyle = color;
    g.fillRect(x, 24, 12, 64);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(n, 256 + 6, 57, 420);
    if (s) {
      g.font = '700 26px Segoe UI, Roboto, Arial';
      g.fillStyle = '#ffd23f';
      g.fillText(s, 256, 108);
    }
  };
  draw(name, sub);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true, fog: false, sizeAttenuation: false }));
  sp.scale.set(0.2, 0.05, 1);
  sp.position.y = 2.3;
  sp.renderOrder = 5;
  sp.userData.update = (n, s) => { draw(n, s); tex.needsUpdate = true; };
  return sp;
}
