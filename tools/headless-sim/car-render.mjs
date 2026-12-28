/**
 * APEX RUSH — headless car contact sheet.
 *
 * No browser is available in this sandbox, so this renders the procedural cars with a
 * tiny software rasteriser (z-buffer, flat Lambert + rim light) and writes a PNG.
 * Use it to actually look at the models instead of trusting numbers.
 *
 *   node tools/headless-sim/car-render.mjs [outfile.png]
 */
import './stub.mjs';
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const root = '/home/user/Apex-rush/game';
const THREE = await import(root + '/node_modules/three/build/three.module.js');
const { buildCar, CAR_ORDER, CAR_SPECS } = await import(root + '/public/js/cars.js');

const VIEWS = [
  { name: 'front 3/4', yaw: 2.45, pitch: 0.22 },
  { name: 'side', yaw: Math.PI / 2, pitch: 0.1 },
  { name: 'rear 3/4', yaw: 0.75, pitch: 0.22 },
];
const PAINTS = ['#d62828', '#f4a261', '#2a9d8f', '#457b9d', '#8d99ae', '#e9c46a'];
const TW = 300, TH = 200, COLS = 3, ROWS = CAR_ORDER.length;

// ---------- gather triangles ----------
function tris(car) {
  car.root.updateMatrixWorld(true);
  const out = [];
  car.root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.geometry.type === 'PlaneGeometry') return; // shadow / glare cards
    const m = o.material;
    const col = m.color ? m.color.clone() : new THREE.Color(0x888888);
    if (m.transparent && m.opacity < 1) col.lerp(new THREE.Color(0x9fb6c8), 0.45);
    const metal = m.metalness ?? 0, rough = m.roughness ?? 0.5;
    const emissive = m.emissive && m.emissiveIntensity > 0.2 ? m.emissive.clone().multiplyScalar(Math.min(1, m.emissiveIntensity / 2)) : null;
    const geo = o.geometry;
    const pos = geo.attributes.position;
    const idx = geo.index;
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      for (let k = 0; k < 3; k++) {
        v[k].fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(o.matrixWorld);
      }
      const ax = v[1].x - v[0].x, ay = v[1].y - v[0].y, az = v[1].z - v[0].z;
      const bx = v[2].x - v[0].x, by = v[2].y - v[0].y, bz = v[2].z - v[0].z;
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const len = Math.hypot(nx, ny, nz) || 1;
      out.push({ v: v.map((p) => p.clone()), n: [nx / len, ny / len, nz / len], col, metal, rough, emissive });
    }
  });
  return out;
}

// ---------- rasterise one view ----------
function render(list, yaw, pitch, W, H) {
  const buf = new Float32Array(W * H * 3).fill(0);
  const zb = new Float32Array(W * H).fill(Infinity);
  // sky/ground gradient
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = y / H;
      const i = (y * W + x) * 3;
      const g = 0.78 - t * 0.12, gg = 0.80 - t * 0.1, b = 0.84 - t * 0.06;
      buf[i] = g; buf[i + 1] = gg; buf[i + 2] = b;
    }
  }
  const dist = 7.6, cy = 0.75;
  const ex = Math.sin(yaw) * Math.cos(pitch) * dist, ey = Math.sin(pitch) * dist + cy, ez = Math.cos(yaw) * Math.cos(pitch) * dist;
  const eye = new THREE.Vector3(ex, ey, ez);
  const fwd = new THREE.Vector3(0, cy, 0).sub(eye).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  const f = H * 1.55;
  const L = new THREE.Vector3(0.45, 0.85, 0.28).normalize();
  const proj = (p) => {
    const d = p.clone().sub(eye);
    const z = d.dot(fwd);
    if (z < 0.05) return null;
    return [W / 2 + (d.dot(right) / z) * f, H / 2 - (d.dot(up) / z) * f, z];
  };
  for (const t of list) {
    const [a, b, c] = t.v;
    const pa = proj(a), pb = proj(b), pc = proj(c);
    if (!pa || !pb || !pc) continue;
    // backface cull against view direction (keep double-sided panels)
    const vd = t.v[0].clone().sub(eye);
    if (t.n[0] * vd.x + t.n[1] * vd.y + t.n[2] * vd.z > 0) {
      // flip normal for double-sided shading rather than dropping the face
    }
    const nn = t.n[0] * vd.x + t.n[1] * vd.y + t.n[2] * vd.z > 0 ? [-t.n[0], -t.n[1], -t.n[2]] : t.n;
    const nd = Math.max(0, nn[0] * L.x + nn[1] * L.y + nn[2] * L.z);
    const rim = Math.pow(1 - Math.abs(nn[1]), 3) * 0.14;
    // stand-in for the game's PMREM sky: metals reflect the surroundings instead of going black
    const ry = Math.min(1, Math.max(0, 0.5 - nn[1] * 0.5));
    const envR = 0.62 + ry * 0.3, envG = 0.66 + ry * 0.28, envB = 0.74 + ry * 0.2;
    const diff = (1 - t.metal) * (0.26 + 0.72 * nd + rim);
    const refl = t.metal * (1 - t.rough) * 1.15;
    const hx = L.x + 0, hy = L.y, hz = L.z;
    const hl2 = Math.hypot(hx, hy, hz) || 1;
    const spec = Math.pow(Math.max(0, (nn[0] * hx + nn[1] * hy + nn[2] * hz) / hl2), 14 + 60 * (1 - t.rough)) * (1 - t.rough) * 0.9;
    const cr = Math.min(1, t.col.r * diff + envR * refl * t.col.r + spec);
    const cg = Math.min(1, t.col.g * diff + envG * refl * t.col.g + spec);
    const cb = Math.min(1, t.col.b * diff + envB * refl * t.col.b + spec);
    const er = t.emissive ? t.emissive.r : 0, eg = t.emissive ? t.emissive.g : 0, eb = t.emissive ? t.emissive.b : 0;
    const minX = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0])));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])));
    const minY = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1])));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])));
    const area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pc[0] - pa[0]) * (pb[1] - pa[1]);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((pb[0] - px) * (pc[1] - py) - (pc[0] - px) * (pb[1] - py)) / area;
        const w1 = ((pc[0] - px) * (pa[1] - py) - (pa[0] - px) * (pc[1] - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * pa[2] + w1 * pb[2] + w2 * pc[2];
        const o = y * W + x;
        if (z >= zb[o]) continue;
        zb[o] = z;
        buf[o * 3] = Math.min(1, cr + er); buf[o * 3 + 1] = Math.min(1, cg + eg); buf[o * 3 + 2] = Math.min(1, cb + eb);
      }
    }
  }
  return buf;
}

// ---------- PNG ----------
const crcTable = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
const crc = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, c]);
}
function png(w, h, rgb) {
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 3, d = y * (w * 3 + 1) + 1 + x * 3;
      for (let k = 0; k < 3; k++) raw[d + k] = Math.max(0, Math.min(255, Math.round(rgb[s + k] * 255)));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- traffic fleet sheet (parts -> meshes, mirroring the InstancedMesh layout) ----------
async function trafficSheet(out) {
  const { trafficLayout, TRAFFIC_LIST } = await import('/home/user/Apex-rush/game/public/js/cars.js');
  const types = [...new Set(TRAFFIC_LIST)];
  const TWt = 300, THt = 200, Wt = TWt * 3, Ht = THt * types.length;
  const buf = new Float32Array(Wt * Ht * 3).fill(1);
  types.forEach((type, row) => {
    const layout = trafficLayout(type);
    const g = new THREE.Group();
    for (const part of layout.parts) {
      if (part.renderOrder > 0) continue; // skip shadow + glare cards
      const mesh = new THREE.Mesh(part.geo, part.mat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(part.matrix);
      mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
      g.add(mesh);
    }
    const list = tris({ root: g });
    VIEWS.forEach((v, col) => {
      const tile = render(list, v.yaw, v.pitch, TWt, THt);
      for (let y = 0; y < THt; y++) {
        for (let x = 0; x < TWt; x++) {
          const s2 = (y * TWt + x) * 3, d = ((row * THt + y) * Wt + col * TWt + x) * 3;
          buf[d] = tile[s2]; buf[d + 1] = tile[s2 + 1]; buf[d + 2] = tile[s2 + 2];
        }
      }
    });
  });
  writeFileSync(out, png(Wt, Ht, buf));
  console.log(`wrote ${out}  (${types.join(' · ')})`);
}

// ---------- sheet ----------
const W = TW * COLS, H = TH * ROWS;
const sheet = new Float32Array(W * H * 3).fill(1);
const stats = [];
CAR_ORDER.forEach((id, row) => {
  const car = buildCar(id, PAINTS[row % PAINTS.length], 3);
  const list = tris(car);
  stats.push(`${id.padEnd(8)} ${String(list.length).padStart(6)} tris   paint ${PAINTS[row % PAINTS.length]}   L ${CAR_SPECS[id].body.L} m`);
  VIEWS.forEach((v, col) => {
    const tile = render(list, v.yaw, v.pitch, TW, TH);
    for (let y = 0; y < TH; y++) {
      for (let x = 0; x < TW; x++) {
        const s = (y * TW + x) * 3, d = ((row * TH + y) * W + col * TW + x) * 3;
        sheet[d] = tile[s]; sheet[d + 1] = tile[s + 1]; sheet[d + 2] = tile[s + 2];
      }
    }
    // 1px separator
    for (let y = 0; y < TH; y++) { const d = ((row * TH + y) * W + col * TW) * 3; sheet[d] = sheet[d + 1] = sheet[d + 2] = 0.35; }
  });
  for (let x = 0; x < W; x++) { const d = (row * TH * W + x) * 3; sheet[d] = sheet[d + 1] = sheet[d + 2] = 0.35; }
});
if (process.argv[2] === '--traffic') {
  await trafficSheet('/home/user/Apex-rush/traffic-contact-sheet.png');
  process.exit(0);
}
const out = process.argv[2] || '/home/user/Apex-rush/cars-contact-sheet.png';
writeFileSync(out, png(W, H, sheet));
console.log(`\nwrote ${out}  (${W}×${H}, ${VIEWS.map((v) => v.name).join(' · ')})\n`);
for (const s of stats) console.log('  ' + s);
console.log('');
