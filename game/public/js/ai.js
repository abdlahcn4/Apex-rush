import * as THREE from 'three';
import { buildCar, carStats, trafficLayout, TRAFFIC_LIST, TRAFFIC_COLORS, makeNameTag, disposeModel } from './cars.js';
import { LANES } from './track.js';

const _mCar = new THREE.Matrix4(), _mPart = new THREE.Matrix4();
const _qy = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0), _col = new THREE.Color();

/**
 * Corner speed the *player's* arcade model allows at curvature k.
 *
 * The player integrates heading as yaw = handling * 2.15 / (1 + v/40), so the
 * achievable turning radius is R(v) = v * (1 + v/40) / (2.15 * handling).
 * Inverting R = 1/k gives the speed at which a player could just hold that
 * corner, which is the only fair reference for the AI: previously the AI used a
 * hard-coded 15.5 m/s² grip budget and was limited to ~39 m/s in corners the
 * player takes flat out, costing it ~7 s per lap.
 */
export function turningLimit(k, handling = 1) {
  if (!(k > 1e-6)) return Infinity;
  return -20 + 10 * Math.sqrt(16 + (3.44 * handling) / k);
}

/**
 * Difficulty profiles. `top` scales the car's top speed, `grip` is the fraction
 * of the player's own cornering limit the AI is willing to use, `rubber` scales
 * the catch-up/slow-down rubber banding.
 */
export const AI_PROFILES = {
  // lap times measured on Sunset Ring with the harness (player reference: 45.1 s)
  easy: { top: 0.88, grip: 0.70, rubber: 0.55 }, //  53-56 s/lap — beatable on a first try
  normal: { top: 0.95, grip: 0.86, rubber: 1 }, //   49-52 s/lap — wheel to wheel
  hard: { top: 1.0, grip: 0.95, rubber: 1.35 }, //   47-49 s/lap — near-perfect required
};

/* ---------------- AI racer (track follower with lane logic) ---------------- */
export class AIRacer {
  constructor(track, carId, color, q, skill, name, startS, lat, profile = AI_PROFILES.normal) {
    this.track = track;
    this.profile = profile;
    this.model = buildCar(carId, color, q);
    this.root = this.model.root;
    this.stats = carStats(carId, { engine: 2, brakes: 2, handling: 2 });
    this.skill = skill;
    this.name = name;
    this.color = color;
    this.carId = carId;
    this.s = startS;
    this.lat = lat;
    this.targetLat = lat;
    this.speed = 0;
    this.len = 4.6; this.wid = 2;
    this.x = 0; this.z = 0; this.h = 0; this.vx = 0; this.vz = 0;
    this.finished = false; this.finishTime = null;
    this.laneTimer = 0;
    this.wheelRot = 0;
    this.tag = makeNameTag(name, color);
    this.root.add(this.tag);
    this.place();
  }
  place() {
    const p = this.track.pointAt(this.s, this.lat);
    this.x = p.x; this.z = p.z;
    const latVel = (this.targetLat - this.lat) * 0.06;
    this.h = Math.atan2(p.tx, p.tz) - latVel;
    this.vx = p.tx * this.speed; this.vz = p.tz * this.speed;
  }
  update(dt, others, playerProg, frozen, laps) {
    if (frozen) { this.place(); this.syncModel(dt); return; }
    const tr = this.track;
    const k = Math.max(tr.curvatureAhead(this.s + 5, 50), tr.curvatureAhead(this.s + 35, 70) * 0.9);
    // same turning model as the player, scaled by the difficulty profile's grip
    const corner = turningLimit(k, this.stats.handling) * (this.profile?.grip ?? 0.88);
    let target = Math.min(this.stats.top * this.skill, corner);
    if (this.finished) target = Math.min(target, 22);
    const gap = playerProg - this.s;
    const rubber = this.profile?.rubber ?? 1;
    if (!this.finished) {
      if (gap > 60) target *= 1 + Math.min(0.12, (gap / 2000) * rubber);
      else if (gap < -100) target *= 1 - Math.min(0.12, (Math.abs(gap) / 1200) * rubber);
    }
    // look ahead for blocking cars
    this.laneTimer -= dt;
    let blocked = null;
    for (const o of others) {
      if (o === this) continue;
      const ds = o.s - this.s;
      if (ds > 0 && ds < 22 && Math.abs(o.lat - this.lat) < 2.8) {
        if (!blocked || ds < blocked.ds) blocked = { ds, o };
      }
    }
    if (blocked) {
      if (this.laneTimer <= 0) {
        const free = LANES.filter((l) => !others.some((o) => o !== this && Math.abs(o.lat - l) < 2.6 && Math.abs(o.s - this.s) < 18));
        if (free.length) {
          free.sort((a, b) => Math.abs(a - this.lat) - Math.abs(b - this.lat));
          this.targetLat = free[0];
          this.laneTimer = 1.5;
        }
      }
      if (Math.abs(this.targetLat - blocked.o.lat) < 2.5) target = Math.min(target, (blocked.o.speed || 0) * 0.97 + blocked.ds * 0.3);
    } else if (this.laneTimer <= -6 && Math.random() < dt * 0.2) {
      this.targetLat = LANES[Math.floor(Math.random() * 4)];
      this.laneTimer = 2;
    }
    const acc = this.stats.accel * 0.85;
    const dv = target - this.speed;
    this.speed += Math.max(-20 * dt, Math.min(acc * dt * (1 - Math.min(0.6, this.speed / 120)), dv));
    this.speed = Math.max(0, this.speed);
    const ld = this.targetLat - this.lat;
    this.lat += Math.sign(ld) * Math.min(Math.abs(ld), 3.2 * dt);
    this.s += this.speed * dt;
    if (!this.finished && this.s >= laps * tr.length) this.finished = true;
    this.place();
    this.syncModel(dt);
  }
  /** Free GPU resources (geometry / per-car materials / name tag texture). */
  dispose() {
    this.root.parent?.remove(this.root);
    disposeModel(this.model);
    if (this.tag) {
      this.tag.material?.map?.dispose();
      this.tag.material?.dispose();
    }
    this.tag = null;
  }
  syncModel(dt) {
    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = this.h;
    this.wheelRot += (this.speed / this.model.wr) * dt;
    for (const w of this.model.wheels) {
      w.spin.rotation.x = this.wheelRot;
      if (w.front) w.pivot.rotation.y = (this.targetLat - this.lat) * 0.05;
    }
  }
}

/* ---------------- Highway traffic ---------------- */
export class TrafficSystem {
  constructor(scene, track, q, count) {
    this.scene = scene;
    this.track = track;
    this.q = q;
    this.cars = [];
    this.fleets = [];

    // One InstancedMesh per (vehicle type, part) for the whole fleet: traffic cars are
    // rigid, so 33 cars used to cost 375 draw calls and now cost ~26.
    const counts = new Map();
    for (let i = 0; i < count; i++) {
      const type = TRAFFIC_LIST[i % TRAFFIC_LIST.length];
      counts.set(type, (counts.get(type) || 0) + 1);
    }
    const byType = new Map();
    for (const [type, n] of counts) {
      const layout = trafficLayout(type);
      const meshes = layout.parts.map((part) => {
        const mesh = new THREE.InstancedMesh(part.geo, part.mat, n);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false; // instances are spread over ~1 km of highway
        mesh.castShadow = q >= 2 && !part.noShadow;
        mesh.renderOrder = part.renderOrder;
        scene.add(mesh);
        return mesh;
      });
      const fleet = { type, layout, meshes, next: 0 };
      byType.set(type, fleet);
      this.fleets.push(fleet);
    }

    for (let i = 0; i < count; i++) {
      const type = TRAFFIC_LIST[i % TRAFFIC_LIST.length];
      const fleet = byType.get(type);
      const idx = fleet.next++;
      const paint = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      fleet.layout.parts.forEach((part, pi) => {
        if (part.colored) fleet.meshes[pi].setColorAt(idx, _col.set(paint));
      });
      this.cars.push({ fleet, idx, len: fleet.layout.L, wid: fleet.layout.W, type, s: 0, lat: 0, lane: 0, speed: 20, base: 20, x: 0, z: 0, h: 0, vx: 0, vz: 0, rel: 0, hitT: 0, nm: false });
    }
    for (const fleet of this.fleets) {
      for (const mesh of fleet.meshes) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  /** Writes this car's transform into every part of its fleet. */
  write(c) {
    _qy.setFromAxisAngle(_up, c.h);
    _mCar.compose(_p.set(c.x, 0, c.z), _qy, _one);
    const parts = c.fleet.layout.parts;
    for (let pi = 0; pi < parts.length; pi++) {
      c.fleet.meshes[pi].setMatrixAt(c.idx, _mPart.multiplyMatrices(_mCar, parts[pi].matrix));
    }
  }
  spawn(c, s) {
    c.lane = Math.floor(Math.random() * 4);
    c.lat = LANES[c.lane];
    c.s = s;
    c.base = c.type === 'truck' ? 18 + Math.random() * 5 : 21 + Math.random() * 11;
    c.speed = c.base;
    c.hitT = 0;
    c.nm = false;
    c.rel = NaN;
  }
  reset(ps) {
    this.cars.forEach((c, i) => this.spawn(c, ps + 60 + (i / this.cars.length) * 850 + Math.random() * 30));
    this.fixOverlaps();
  }
  fixOverlaps() {
    for (const a of this.cars) for (const b of this.cars) {
      if (a !== b && a.lane === b.lane && Math.abs(a.s - b.s) < 20) b.s += 30;
    }
  }
  update(dt, ps, playerSpeed) {
    for (const c of this.cars) {
      // follow car ahead in the same lane
      let desired = c.base;
      for (const o of this.cars) {
        if (o === c) continue;
        const ds = o.s - c.s;
        if (ds > 0 && ds < 30 && Math.abs(o.lat - c.lat) < 2.5) desired = Math.min(desired, o.speed - (30 - ds) * 0.15);
      }
      c.hitT = Math.max(0, c.hitT - dt);
      if (c.hitT > 0) desired = Math.min(desired, c.speed);
      c.speed += Math.max(-12 * dt, Math.min(4 * dt, desired - c.speed));
      c.speed = Math.max(0, c.speed);
      const tl = LANES[c.lane];
      c.lat += Math.sign(tl - c.lat) * Math.min(Math.abs(tl - c.lat), 1.6 * dt);
      c.s += c.speed * dt;
      if (c.s < ps - 140 || c.s > ps + 1000) {
        const ahead = playerSpeed > 12 || c.s < ps;
        let ns = ahead ? ps + 500 + Math.random() * 450 : ps - 120;
        this.spawn(c, ns);
        for (const o of this.cars) if (o !== c && o.lane === c.lane && Math.abs(o.s - c.s) < 25) c.s += 35;
        ns = c.s;
      }
      const p = this.track.pointAt(c.s, c.lat);
      c.x = p.x; c.z = p.z;
      c.h = Math.atan2(p.tx, p.tz);
      c.vx = p.tx * c.speed; c.vz = p.tz * c.speed;
      this.write(c);
    }
    for (const fleet of this.fleets) {
      for (const mesh of fleet.meshes) mesh.instanceMatrix.needsUpdate = true;
    }
  }
  dispose() {
    for (const fleet of this.fleets) {
      for (const mesh of fleet.meshes) {
        this.scene.remove(mesh);
        mesh.dispose(); // frees the per-instance buffers; geometry/materials are cached
      }
    }
    this.fleets = [];
    this.cars = [];
  }
}
