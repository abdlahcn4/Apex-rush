import * as THREE from 'three';

/**
 * Loop subdivision surface for triangle meshes.
 *
 * The car shells are built procedurally (a 2D profile extruded across the width
 * with a bevel), which leaves visible facets on the fender/nose arcs and hard
 * creases where the bevel meets the side panel. Subdividing the shell once turns
 * it into a proper subdivision surface: every triangle splits into four and the
 * new points are placed by the Loop masks, so the silhouette converges to a
 * smooth limit surface.
 *
 * Two properties matter for correctness here:
 *  - ExtrudeGeometry is non-indexed and duplicates vertices along every seam, so
 *    the topology has to be recovered by welding first; subdividing un-welded
 *    geometry would split the surface apart at each seam.
 *  - Open (boundary) edges must not use the interior masks, or the shell's rims
 *    shrink towards the surface interior on each level; they get the 1/2 midpoint
 *    and 3/4-1/8-1/8 boundary rules instead.
 */

const KEY = (x, y, z, eps) => `${Math.round(x / eps)},${Math.round(y / eps)},${Math.round(z / eps)}`;

/** Merge coincident vertices so the triangle soup becomes a connected surface. */
export function weldTriangles(geo, eps = 1e-4) {
  const pos = geo.attributes.position;
  const uvA = geo.attributes.uv;
  const idx = geo.index ? geo.index.array : null;
  const map = new Map();
  const px = [];
  const ux = [];
  const remap = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = KEY(x, y, z, eps);
    let at = map.get(k);
    if (at === undefined) {
      at = px.length / 3;
      map.set(k, at);
      px.push(x, y, z);
      ux.push(uvA ? uvA.getX(i) : 0, uvA ? uvA.getY(i) : 0);
    }
    remap[i] = at;
  }
  const src = idx || null;
  const count = src ? src.length : pos.count;
  const faces = [];
  for (let i = 0; i < count; i += 3) {
    const a = remap[src ? src[i] : i];
    const b = remap[src ? src[i + 1] : i + 1];
    const c = remap[src ? src[i + 2] : i + 2];
    if (a === b || b === c || a === c) continue; // collapsed by welding
    faces.push(a, b, c);
  }
  return { position: new Float32Array(px), uv: new Float32Array(ux), index: faces };
}

/**
 * Stitches open boundary loops shut.
 *
 * ExtrudeGeometry is not watertight for a concave profile: at the wheel-arch
 * notch the cap triangulation and the side wall do not share their vertices, so
 * the shell has a ring of open edges (14-16 on most cars) hiding under the wheel.
 * A subdivision surface needs closed topology — otherwise the boundary rules make
 * the hole grow on every level instead of smoothing it — so the loops are fan
 * triangulated here, with the winding matched to the neighbouring face.
 */
export function closeHoles({ position, uv, index }) {
  const edgeCount = new Map();
  const adjacency = new Map();
  const dir = new Map(); // "u_v" -> true when that directed edge exists
  for (let f = 0; f < index.length; f += 3) {
    const t = [index[f], index[f + 1], index[f + 2]];
    for (let k = 0; k < 3; k++) {
      const u = t[k], v = t[(k + 1) % 3];
      if (u === v) continue;
      const key = u < v ? `${u}_${v}` : `${v}_${u}`;
      edgeCount.set(key, (edgeCount.get(key) || 0) + 1);
      dir.set(`${u}_${v}`, f);
    }
  }
  const open = [];
  for (const [key, n] of edgeCount) {
    if (n !== 1) continue;
    const [u, v] = key.split('_').map(Number);
    open.push([u, v]);
    for (const [a, b] of [[u, v], [v, u]]) {
      if (!adjacency.has(a)) adjacency.set(a, new Set());
      adjacency.get(a).add(b);
    }
  }
  if (!open.length) return { position, uv, index, filled: 0 };

  const seen = new Set();
  const extra = [];
  let filled = 0;
  for (const [start] of open) {
    if (seen.has(start)) continue;
    // walk the loop
    const loop = [start];
    seen.add(start);
    let prev = start;
    let cur = [...adjacency.get(start)][0];
    let guard = 0;
    while (cur !== start && guard++ < 512) {
      loop.push(cur);
      seen.add(cur);
      const nexts = [...adjacency.get(cur)].filter((v) => v !== prev);
      if (!nexts.length) break;
      prev = cur;
      cur = nexts[0];
    }
    if (cur !== start || loop.length < 3) continue;
    // Newell normal of the loop, flipped to agree with the face that owns the first edge
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      const ax = position[a * 3], ay = position[a * 3 + 1], az = position[a * 3 + 2];
      const bx = position[b * 3], by = position[b * 3 + 1], bz = position[b * 3 + 2];
      nx += (ay - by) * (az + bz);
      ny += (az - bz) * (ax + bx);
      nz += (ax - bx) * (ay + by);
    }
    const ownFace = dir.get(`${loop[0]}_${loop[1]}`) ?? dir.get(`${loop[1]}_${loop[0]}`);
    let flip = false;
    if (ownFace !== undefined) {
      const a = index[ownFace * 3], b = index[ownFace * 3 + 1], c = index[ownFace * 3 + 2];
      const ax = position[a * 3], ay = position[a * 3 + 1], az = position[a * 3 + 2];
      const ux = position[b * 3] - ax, uy = position[b * 3 + 1] - ay, uz = position[b * 3 + 2] - az;
      const vx = position[c * 3] - ax, vy = position[c * 3 + 1] - ay, vz = position[c * 3 + 2] - az;
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      flip = fx * nx + fy * ny + fz * nz < 0;
    }
    for (let i = 1; i < loop.length - 1; i++) {
      const a = loop[0], b = loop[i], c = loop[i + 1];
      if (flip) extra.push(a, c, b); else extra.push(a, b, c);
      filled++;
    }
  }
  const out = new Uint32Array(index.length + extra.length);
  out.set(index, 0);
  out.set(extra, index.length);
  return { position, uv, index: out, filled };
}

/** One Loop subdivision step on a welded { position, uv, index } mesh. */
function loopStep({ position, uv, index }) {
  const vCount = position.length / 3;
  const fCount = index.length / 3;
  const edges = new Map(); // "min_max" -> { a, b, opp: [opposite vertex, ...], mid }
  const vFaces = Array.from({ length: vCount }, () => []);
  const vEdgeKeys = Array.from({ length: vCount }, () => new Set());

  const addEdge = (u, v, opp) => {
    const k = u < v ? `${u}_${v}` : `${v}_${u}`;
    let e = edges.get(k);
    if (!e) { e = { a: Math.min(u, v), b: Math.max(u, v), opp: [], mid: 0 }; edges.set(k, e); }
    e.opp.push(opp);
    vEdgeKeys[u].add(k);
    vEdgeKeys[v].add(k);
  };

  for (let f = 0; f < fCount; f++) {
    const a = index[f * 3], b = index[f * 3 + 1], c = index[f * 3 + 2];
    vFaces[a].push(f); vFaces[b].push(f); vFaces[c].push(f);
    addEdge(a, b, c); addEdge(b, c, a); addEdge(c, a, b);
  }

  const boundaryVerts = new Set();
  for (const e of edges.values()) if (e.opp.length === 1) { boundaryVerts.add(e.a); boundaryVerts.add(e.b); }

  const outPos = new Float32Array((vCount + edges.size) * 3);
  const outUv = new Float32Array((vCount + edges.size) * 2);

  // --- even (original) vertices
  for (let v = 0; v < vCount; v++) {
    const x = position[v * 3], y = position[v * 3 + 1], z = position[v * 3 + 2];
    const keys = [...vEdgeKeys[v]];
    const neighbours = keys.map((k) => {
      const e = edges.get(k);
      return { i: e.a === v ? e.b : e.a, boundary: e.opp.length === 1 };
    });
    const onBoundary = boundaryVerts.has(v);
    let nx, ny, nz;
    if (onBoundary) {
      const bnd = neighbours.filter((n) => n.boundary);
      const n1 = bnd[0] ?? neighbours[0];
      const n2 = bnd[1] ?? bnd[0] ?? neighbours[1] ?? neighbours[0];
      nx = 0.75 * x + 0.125 * (position[n1.i * 3] + position[n2.i * 3]);
      ny = 0.75 * y + 0.125 * (position[n1.i * 3 + 1] + position[n2.i * 3 + 1]);
      nz = 0.75 * z + 0.125 * (position[n1.i * 3 + 2] + position[n2.i * 3 + 2]);
    } else {
      const n = neighbours.length || 3;
      const beta = (1 / n) * (5 / 8 - (3 / 8 + 0.25 * Math.cos((2 * Math.PI) / n)) ** 2);
      let sx = 0, sy = 0, sz = 0;
      for (const nb of neighbours) {
        sx += position[nb.i * 3]; sy += position[nb.i * 3 + 1]; sz += position[nb.i * 3 + 2];
      }
      nx = (1 - n * beta) * x + beta * sx;
      ny = (1 - n * beta) * y + beta * sy;
      nz = (1 - n * beta) * z + beta * sz;
    }
    outPos[v * 3] = nx; outPos[v * 3 + 1] = ny; outPos[v * 3 + 2] = nz;
    outUv[v * 2] = uv[v * 2]; outUv[v * 2 + 1] = uv[v * 2 + 1];
  }

  // --- new (edge) vertices
  let next = vCount;
  const midIndex = new Map();
  for (const [k, e] of edges) {
    const a = e.a, b = e.b;
    let x, y, z;
    if (e.opp.length === 1) {
      x = 0.5 * (position[a * 3] + position[b * 3]);
      y = 0.5 * (position[a * 3 + 1] + position[b * 3 + 1]);
      z = 0.5 * (position[a * 3 + 2] + position[b * 3 + 2]);
    } else {
      const c = e.opp[0], d = e.opp[1];
      x = 0.375 * (position[a * 3] + position[b * 3]) + 0.125 * (position[c * 3] + position[d * 3]);
      y = 0.375 * (position[a * 3 + 1] + position[b * 3 + 1]) + 0.125 * (position[c * 3 + 1] + position[d * 3 + 1]);
      z = 0.375 * (position[a * 3 + 2] + position[b * 3 + 2]) + 0.125 * (position[c * 3 + 2] + position[d * 3 + 2]);
    }
    outPos[next * 3] = x; outPos[next * 3 + 1] = y; outPos[next * 3 + 2] = z;
    outUv[next * 2] = 0.5 * (uv[a * 2] + uv[b * 2]);
    outUv[next * 2 + 1] = 0.5 * (uv[a * 2 + 1] + uv[b * 2 + 1]);
    midIndex.set(k, next);
    next++;
  }

  // --- four triangles per input triangle
  const newIndex = new Uint32Array(fCount * 12);
  let w = 0;
  for (let f = 0; f < fCount; f++) {
    const a = index[f * 3], b = index[f * 3 + 1], c = index[f * 3 + 2];
    const ab = midIndex.get(a < b ? `${a}_${b}` : `${b}_${a}`);
    const bc = midIndex.get(b < c ? `${b}_${c}` : `${c}_${b}`);
    const ca = midIndex.get(c < a ? `${c}_${a}` : `${a}_${c}`);
    newIndex[w++] = a; newIndex[w++] = ab; newIndex[w++] = ca;
    newIndex[w++] = b; newIndex[w++] = bc; newIndex[w++] = ab;
    newIndex[w++] = c; newIndex[w++] = ca; newIndex[w++] = bc;
    newIndex[w++] = ab; newIndex[w++] = bc; newIndex[w++] = ca;
  }
  return { position: outPos, uv: outUv, index: newIndex };
}

/**
 * Returns a smooth (Loop-subdivided) copy of a triangle geometry.
 * `levels` 1 already rounds every facet by one refinement step.
 */
export function subdivideSurface(geo, levels = 1, eps = 1e-4) {
  let mesh = closeHoles(weldTriangles(geo, eps));
  const src = boxOf(geo.attributes.position.array, geo.attributes.position.count);
  for (let l = 0; l < levels; l++) mesh = loopStep(mesh);
  // Loop contracts the surface towards its convex hull (~1-3 cm on a car). Rescale the limit
  // surface onto the original bounds so the lamps, mirrors and glass that are positioned
  // against the old shell still sit flush instead of floating a centimetre off it.
  const dst = boxOf(mesh.position, mesh.position.length / 3);
  const sx = (src.max[0] - src.min[0]) / ((dst.max[0] - dst.min[0]) || 1);
  const sy = (src.max[1] - src.min[1]) / ((dst.max[1] - dst.min[1]) || 1);
  const sz = (src.max[2] - src.min[2]) / ((dst.max[2] - dst.min[2]) || 1);
  const cx = (dst.max[0] + dst.min[0]) / 2, cy = (dst.max[1] + dst.min[1]) / 2, cz = (dst.max[2] + dst.min[2]) / 2;
  const tx = (src.max[0] + src.min[0]) / 2, ty = (src.max[1] + src.min[1]) / 2, tz = (src.max[2] + src.min[2]) / 2;
  for (let i = 0; i < mesh.position.length; i += 3) {
    mesh.position[i] = tx + (mesh.position[i] - cx) * sx;
    mesh.position[i + 1] = ty + (mesh.position[i + 1] - cy) * sy;
    mesh.position[i + 2] = tz + (mesh.position[i + 2] - cz) * sz;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(mesh.position, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(mesh.uv, 2));
  out.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  out.computeVertexNormals();
  return out;
}

function boxOf(arr, count) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count * 3; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = arr[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

/** Topology/quality stats — used by tools/headless-sim/subdiv-check.mjs. */
export function surfaceStats(geo, eps = 1e-4) {
  const m = weldTriangles(geo, eps);
  const edges = new Map();
  const vCount = m.position.length / 3;
  for (let f = 0; f < m.index.length; f += 3) {
    const a = m.index[f], b = m.index[f + 1], c = m.index[f + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = u < v ? `${u}_${v}` : `${v}_${u}`;
      edges.set(k, (edges.get(k) || 0) + 1);
    }
  }
  let boundary = 0, nonManifold = 0;
  for (const n of edges.values()) {
    if (n === 1) boundary++;
    else if (n > 2) nonManifold++;
  }
  // mean dihedral angle between adjacent faces: the practical measure of how faceted a surface looks
  const pos = m.position;
  const normals = [];
  const faceCount = m.index.length / 3;
  for (let f = 0; f < faceCount; f++) {
    const a = m.index[f * 3], b = m.index[f * 3 + 1], c = m.index[f * 3 + 2];
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
    const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    normals.push([nx / len, ny / len, nz / len]);
  }
  const edgeFaces = new Map();
  for (let f = 0; f < faceCount; f++) {
    const a = m.index[f * 3], b = m.index[f * 3 + 1], c = m.index[f * 3 + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = u < v ? `${u}_${v}` : `${v}_${u}`;
      const arr = edgeFaces.get(k);
      if (arr) arr.push(f); else edgeFaces.set(k, [f]);
    }
  }
  let sum = 0, pairs = 0;
  for (const fs of edgeFaces.values()) {
    if (fs.length !== 2) continue;
    const [n1, n2] = [normals[fs[0]], normals[fs[1]]];
    const dot = Math.max(-1, Math.min(1, n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]));
    sum += Math.acos(dot);
    pairs++;
  }
  return {
    vertices: vCount,
    faces: faceCount,
    boundaryEdges: boundary,
    nonManifoldEdges: nonManifold,
    meanDihedralDeg: (sum / pairs) * (180 / Math.PI),
    sharpEdges: [...edgeFaces.values()].filter((fs) => fs.length === 2 && (() => {
      const [n1, n2] = [normals[fs[0]], normals[fs[1]]];
      const dot = Math.max(-1, Math.min(1, n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]));
      return Math.acos(dot) > (30 * Math.PI) / 180;
    })()).length,
  };
}
