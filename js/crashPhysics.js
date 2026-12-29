// Trial: the 207 and the cars it hits as real rigid bodies (Rapier, WebAssembly). Only loaded with ?rapier.
// The engine, brakes and steering keep the formulas of VehiclePhysics; Rapier adds weight, suspension and crashes.
import RAPIER from "../vendor/rapier3d.mjs";
import { VehiclePhysics } from "./vehiclePhysics.js";
import { carContact, MY_CAR } from "./collide.js";

const PATCH = 64; // ground around the 207, in metres
const CELLS = 32;
const AWAY = 27; // further than this a hit car is frozen: there is no ground under it
const SAG = 0.06; // how much the springs sink with the car at rest
const G = 9.81;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const turned = (yaw) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
const spin = (q, v) => {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + q.y * tz - q.z * ty,
    y: v.y + q.w * ty + q.z * tx - q.x * tz,
    z: v.z + q.w * tz + q.x * ty - q.y * tx,
  };
};
const yawOf = (q) => {
  const f = spin(q, { x: 0, y: 0, z: -1 });
  return Math.atan2(-f.x, -f.z);
};
const upOf = (q) => 1 - 2 * (q.x * q.x + q.z * q.z);

export class RapierVehicle extends VehiclePhysics {
  static async create(...args) {
    await RAPIER.init();
    return new RapierVehicle(...args);
  }

  constructor(x, z, yaw, world) {
    super(x, z, yaw, world.getHeightAt, world.resolveBuildingCollision);
    this.city = world;
    this.traffic = null;
    this.w = new RAPIER.World({ x: 0, y: -G, z: 0 });
    this.walls = new Map();
    this.loose = new Set();
    this.body = this.makeBody(MY_CAR.hw, 0.55, MY_CAR.hl, 1100, true);
    this.quat = turned(yaw);
    this.daze = 0; // 1 right after a big crash: the tyres lose the road for a moment
    this.hit = 0;
    this.hitAge = 0;
    this.upside = 0;
    this.place(x, z, yaw);
  }

  makeBody(hw, hh, hl, mass, ccd = false) {
    const w = hw * 2, h = hh * 2, l = hl * 2;
    const body = this.w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setCcdEnabled(ccd));
    // the weight sits low, like in a real car, so it leans instead of rolling over
    const inertia = { x: (mass * (h * h + l * l)) / 12, y: (mass * (w * w + l * l)) / 12, z: (mass * (w * w + h * h)) / 12 };
    const col = this.w.createCollider(
      RAPIER.ColliderDesc.cuboid(hw, hh, hl)
        .setTranslation(0, 0.25 + hh, 0)
        .setMassProperties(mass, { x: 0, y: 0.25 + hh * 0.35, z: 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(0.25)
        .setRestitution(0.18),
      body
    );
    return { body, col, hw, hl, mass };
  }

  resetPose(x, z, yaw) {
    super.resetPose(x, z, yaw);
    if (this.body) this.place(x, z, yaw);
  }

  place(x, z, yaw) {
    const b = this.body.body;
    b.setTranslation({ x, y: this.getHeightAt(x, z), z }, true);
    b.setRotation(turned(yaw), true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.daze = this.hit = this.upside = 0;
    this.readBack();
  }

  readBack() {
    const b = this.body.body;
    const t = b.translation(), v = b.linvel();
    this.quat = b.rotation();
    this.x = t.x;
    this.y = t.y;
    this.z = t.z;
    this.vx = v.x;
    this.vz = v.z;
    this.yaw = yawOf(this.quat);
    this.last = { x: this.x, z: this.z, vx: this.vx, vz: this.vz };
  }

  // Other parts of the game (people, players online) may have pushed the 207 since the last step
  takeOutsideChanges() {
    const b = this.body.body, l = this.last;
    if (this.x !== l.x || this.z !== l.z) b.setTranslation({ x: this.x, y: b.translation().y, z: this.z }, true);
    if (this.vx !== l.vx || this.vz !== l.vz) b.setLinvel({ x: this.vx, y: b.linvel().y, z: this.vz }, true);
  }

  // --- what surrounds the car ---

  updateSurroundings() {
    if (!this.ground || Math.max(Math.abs(this.x - this.gx), Math.abs(this.z - this.gz)) > 14) {
      if (this.ground) this.w.removeCollider(this.ground, false);
      const step = PATCH / CELLS;
      this.gx = Math.round(this.x / step) * step;
      this.gz = Math.round(this.z / step) * step;
      const n = CELLS + 1;
      const heights = new Float32Array(n * n);
      for (let c = 0; c < n; c++) {
        for (let r = 0; r < n; r++) {
          heights[c * n + r] = this.getHeightAt(this.gx - PATCH / 2 + c * step, this.gz - PATCH / 2 + r * step);
        }
      }
      this.ground = this.w.createCollider(
        RAPIER.ColliderDesc.heightfield(CELLS, CELLS, heights, { x: PATCH, y: 1, z: PATCH })
          .setTranslation(this.gx, 0, this.gz)
          .setFriction(0.6)
      );
    }
    if (this.wx === undefined || Math.hypot(this.x - this.wx, this.z - this.wz) > 6) {
      this.wx = this.x;
      this.wz = this.z;
      const near = this.city.collidersNear(this.x, this.z);
      for (const [rec, col] of this.walls) {
        if (near.has(rec)) continue;
        this.w.removeCollider(col, false);
        this.walls.delete(rec);
      }
      for (const rec of near) {
        if (this.walls.has(rec)) continue;
        this.walls.set(
          rec,
          this.w.createCollider(
            RAPIER.ColliderDesc.cuboid(rec.hx, 12, rec.hz)
              .setTranslation(rec.x, this.getHeightAt(rec.x, rec.z), rec.z)
              .setRotation(turned(Math.atan2(rec.sin, rec.cos)))
              .setFriction(0.25)
              .setRestitution(0.1)
          )
        );
      }
    }
  }

  // Four springs, one per wheel. Returns how many wheels touch the ground.
  suspend(o, h) {
    const b = o.body, t = b.translation(), q = b.rotation();
    if (upOf(q) < 0.3) return 0;
    const k = (o.mass * G) / 4 / SAG;
    const c = 0.55 * Math.sqrt((k * o.mass) / 4) * 2;
    let touching = 0;
    const pushes = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const r = spin(q, { x: sx * o.hw * 0.86, y: 0, z: sz * o.hl * 0.65 });
        const p = { x: t.x + r.x, y: t.y + r.y, z: t.z + r.z };
        const g = this.getHeightAt(p.x, p.z);
        const squash = g + SAG - p.y;
        if (squash <= 0) continue;
        const v = b.velocityAtPoint(p);
        const rise = (this.getHeightAt(p.x + v.x * 0.05, p.z + v.z * 0.05) - g) / 0.05; // the ground coming up on a slope
        const f = clamp(k * Math.min(squash, 0.3) + c * (rise - v.y), 0, o.mass * G * 2.5);
        touching++;
        pushes.push([f * h, p]);
      }
    }
    for (const [f, p] of pushes) b.applyImpulseAtPoint({ x: 0, y: f, z: 0 }, p, true);
    return touching;
  }

  // --- cars of the traffic ---

  // A car about to be hit stops following its lane and becomes a body with its own weight
  loosenAhead(h) {
    if (!this.traffic) return;
    const movers = [{ x: this.x, z: this.z, yaw: this.yaw, y: this.y, vx: this.vx, vz: this.vz, ...MY_CAR }];
    for (const v of this.loose) {
      if (!v.loose.body.isEnabled()) continue;
      const s = v.loose.body.linvel();
      movers.push({ x: v.x, z: v.z, yaw: v.yaw, y: v.y, vx: s.x, vz: s.z, hw: v.halfW, hl: v.len * 0.49 });
    }
    for (const v of this.traffic.vehicles) {
      if (v.loose || !v.mesh.visible) continue;
      const vx = -Math.sin(v.yaw) * v.v, vz = -Math.cos(v.yaw) * v.v;
      for (const m of movers) {
        if (Math.abs(v.x - m.x) + Math.abs(v.z - m.z) > 16 || Math.abs(m.y - v.y) > 3) continue;
        const reach = 0.06 + Math.hypot(m.vx - vx, m.vz - vz) * h * 1.6;
        const c = carContact({ ...m, hw: m.hw + reach, hl: m.hl + reach }, { x: v.x, z: v.z, yaw: v.yaw, hw: v.halfW, hl: v.len * 0.49 });
        if (!c) continue;
        const closing = -((m.vx - vx) * c.nx + (m.vz - vz) * c.nz);
        if (closing < 0.4 && c.depth < reach + 0.02) continue;
        this.loosen(v, vx, vz);
        break;
      }
    }
  }

  loosen(v, vx, vz) {
    const o = this.makeBody(v.halfW, v.heavy ? 1.3 : 0.58, v.len * 0.49, v.heavy ? 7500 : 1250);
    o.body.setTranslation({ x: v.x, y: this.getHeightAt(v.x, v.z), z: v.z }, true);
    o.body.setRotation(turned(v.yaw), true);
    o.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    o.still = o.age = 0;
    v.loose = o;
    v.v = 0;
    this.loose.add(v);
  }

  release(v) {
    if (!v.loose) return;
    this.w.removeRigidBody(v.loose.body);
    v.loose = null;
    this.loose.delete(v);
    v.mesh.rotation.set(0, v.yaw, 0);
  }

  // Locked wheels: a hit car slides and turns until the tyres stop it
  brakeLoose(v, h) {
    const o = v.loose, b = o.body;
    if (this.suspend(o, h) < 2) return;
    const s = b.linvel(), w = b.angvel();
    const speed = Math.hypot(s.x, s.z);
    const keep = Math.max(0, 1 - ((speed > 0.6 ? 5.2 : 9) * h) / Math.max(speed, 0.01));
    b.setLinvel({ x: s.x * keep, y: s.y, z: s.z * keep }, true);
    b.setAngvel({ x: w.x * Math.exp(-2 * h), y: w.y * Math.exp(-2.2 * h), z: w.z * Math.exp(-2 * h) }, true);
  }

  readLoose(dt) {
    for (const v of this.loose) {
      const o = v.loose, b = o.body;
      const near = Math.max(Math.abs(v.x - this.gx), Math.abs(v.z - this.gz)) < AWAY;
      if (near !== b.isEnabled()) b.setEnabled(near);
      o.age += dt;
      if (!near) continue;
      const t = b.translation(), s = b.linvel(), q = b.rotation();
      v.x = t.x;
      v.y = t.y;
      v.z = t.z;
      v.yaw = yawOf(q);
      v.mesh.position.set(t.x, t.y, t.z);
      v.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      o.up = upOf(q);
      o.still = Math.hypot(s.x, s.z) < 0.25 ? o.still + dt : 0;
    }
  }

  // --- one step of the game ---

  step(dt, input) {
    this.takeOutsideChanges();
    this.updateSurroundings();
    const parts = Math.max(1, Math.ceil(dt / 0.0125));
    const h = dt / parts;
    let impact = 0, d = null;
    for (let i = 0; i < parts; i++) {
      this.loosenAhead(h);
      d = this.substep(h, input);
      impact = Math.max(impact, d.impact);
      this.readBack();
    }
    this.readLoose(dt);

    const t = this.body.body.translation();
    this.upside = upOf(this.quat) < 0.35 && Math.hypot(this.vx, this.vz) < 1.5 ? this.upside + dt : 0;
    if (this.upside > 1.8 || t.y < this.getHeightAt(t.x, t.z) - 2) this.resetPose(this.x, this.z, this.yaw);
    return this.finish(dt, input, d, impact, 0);
  }

  substep(h, input) {
    const b = this.body.body;
    const wheels = this.suspend(this.body, h);
    const s = b.linvel(), w = b.angvel();
    const d = this.drive(h, input);
    if (wheels >= 2) {
      const grip = (1 - this.daze) ** 2;
      const vLat = d.vLateral0 * Math.exp(-d.latGrip * (0.12 + 0.88 * grip) * h);
      const yaw = this.yaw + d.yawRate * h * grip;
      const vx = -Math.sin(yaw) * d.vForward + Math.cos(yaw) * vLat;
      const vz = -Math.cos(yaw) * d.vForward - Math.sin(yaw) * vLat;
      const turn = w.y + (d.yawRate - w.y) * Math.min(1, h * (1.2 + 45 * grip));
      const calm = Math.exp(-1.5 * h);
      b.setLinvel({ x: vx, y: s.y, z: vz }, true);
      b.setAngvel({ x: w.x * calm, y: clamp(turn, -7, 7), z: w.z * calm }, true);
      d.vLateral = vLat;
    }
    for (const v of this.loose) if (v.loose.body.isEnabled()) this.brakeLoose(v, h);

    const before = b.linvel();
    this.w.timestep = h;
    this.w.step();
    const after = b.linvel();
    const jolt = Math.hypot(after.x - before.x, after.z - before.z);

    // A crash lasts a few steps: add them up and report it once
    d.impact = 0;
    if (jolt > 0.4) {
      let car = false;
      this.w.contactPairsWith(this.body.col, (c) => {
        if (c.parent()) car = true;
      });
      this.hit += jolt * (car ? 1.8 : 1); // the other car also gives way: count the speed of the meeting
      this.hitCar = car;
      this.hitAge += h;
      this.daze = Math.min(0.95, this.daze + jolt * 0.07);
    } else this.daze = Math.max(0, this.daze - h * 1.1);
    if (this.hit && (jolt <= 0.4 || this.hitAge > 0.08)) {
      d.impact = this.hit;
      const harm = this.hitCar ? (this.hit > 3.5 ? Math.min(18, this.hit * 0.65) : 0) : this.hit > 5.5 ? Math.min(22, (this.hit - 5) * 1.1) : 0;
      this.health = Math.max(0, this.health - harm);
      this.hit = this.hitAge = 0;
    }
    return d;
  }
}

// What a hit car does once it stops: drives off if it can, otherwise waits there until nobody is looking
export function settleLoose(v, traffic, px, pz) {
  const o = v.loose, e = v.edge;
  v.v = 0;
  v.s = clamp((v.x - e.from.x) * e.dx + (v.z - e.from.z) * e.dz, 0, e.len);
  if (o.still > 2.5) {
    traffic.placeTarget(v);
    const off = Math.hypot(v.tx - v.x, v.tz - v.z);
    const angle = Math.abs(wrap(Math.atan2(-e.dx, -e.dz) - v.yaw));
    if (o.up > 0.95 && off < 2.6 && angle < 0.6) return "drive";
  }
  return Math.hypot(v.x - px, v.z - pz) > 70 || o.age > 60 ? "gone" : "wait";
}
