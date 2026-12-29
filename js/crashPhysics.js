// The 207 and the cars it hits as real rigid bodies (Rapier, WebAssembly).
// The engine, brakes and steering keep the formulas of VehiclePhysics; Rapier adds weight, suspension and crashes.
// Rapier only runs while something is about to be touched. The rest of the time the car glides over the ground
// with the plain formulas, which cost almost nothing. It also plays like that until Rapier has loaded.
import { VehiclePhysics } from "./vehiclePhysics.js";
import { carContact, MY_CAR } from "./collide.js";

const PATCH = 64; // ground around the 207, in metres
const CELLS = 16;
const AWAY = 27; // further than this a hit car is frozen: there is no ground under it
const SAG = 0.06; // how much the springs sink with the car at rest
const G = 9.81;
const CALM_AFTER = 0.25; // seconds without touching anything before Rapier rests again

const WALLS_AT = 22; // walls further than this are left out of Rapier
const NO_HIT = { hit: false };

let RAPIER = null;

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
  constructor(x, z, yaw, world) {
    super(x, z, yaw, world.getHeightAt, world.resolveBuildingCollision);
    this.city = world;
    this.traffic = null;
    this.w = null; // the Rapier world, once loaded
    this.awake = false; // true while Rapier moves the car
    this.quiet = 0;
    this.near = []; // walls around the car
    this.walls = new Map();
    this.loose = new Set();
    this.last = { x, y: this.y, z, vx: 0, vz: 0 };
    this.lean = { pitch: 0, roll: 0 }; // slope of the ground under the car
    this.quat = turned(yaw);
    this.daze = 0; // 1 right after a big crash: the tyres lose the road for a moment
    this.hit = 0;
    this.hitAge = 0;
    this.upside = 0;
    this.lay(1);
  }

  // Brings Rapier while the game already runs. If it cannot load, the car keeps the plain formulas
  async load(traffic, settle) {
    const lib = (await import("../vendor/rapier3d.mjs")).default;
    await lib.init();
    RAPIER = lib;
    this.w = new RAPIER.World({ x: 0, y: -G, z: 0 });
    this.body = this.makeBody(MY_CAR.hw, 0.55, MY_CAR.hl, 1100, true);
    this.warmUp();
    this.body.body.setEnabled(false);
    this.resolveBuildingCollision = () => NO_HIT; // walls are for Rapier from now on
    this.traffic = traffic;
    traffic.settleLoose = settle;
    traffic.crash = this;
  }

  // The first crash is the slow one, while the browser prepares the code: have it now, during the loading
  warmUp() {
    const b = this.body.body, D = RAPIER.ColliderDesc;
    const floor = this.w.createCollider(D.heightfield(2, 2, new Float32Array(9), { x: 20, y: 1, z: 20 }));
    const wall = this.w.createCollider(D.cuboid(4, 4, 1).setTranslation(0, 0, -4));
    const other = this.makeBody(0.86, 0.58, 2, 1250);
    b.setTranslation({ x: 0, y: 0, z: 0 }, true);
    other.body.setTranslation({ x: 0.5, y: 0, z: 5 }, true);
    for (let i = 0; i < 60; i++) {
      if (i % 20 === 0) b.setLinvel({ x: 1, y: 0, z: i === 20 ? 15 : -15 }, true);
      this.w.step();
      this.w.contactPairsWith(this.body.col, () => {});
    }
    this.w.removeRigidBody(other.body);
    this.w.removeCollider(floor, false);
    this.w.removeCollider(wall, false);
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
    if (!this.lean) return;
    this.rest();
    this.lay(1);
  }

  // --- gliding: no Rapier ---

  // The car lies on the ground: its height and slope come from the four wheels
  lay(k) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const w = MY_CAR.hw * 0.86, l = MY_CAR.hl * 0.65;
    const at = (r, f) => this.getHeightAt(this.x + c * r - s * f, this.z - s * r - c * f);
    const a = at(-w, l), b = at(w, l), d = at(-w, -l), e = at(w, -l);
    const n = this.lean;
    n.pitch += (Math.atan((a + b - d - e) / (4 * l)) - n.pitch) * k;
    n.roll += (Math.atan((b + e - a - d) / (4 * w)) - n.roll) * k;
    const y = (a + b + d + e) / 4;
    this.y = k < 1 && Math.abs(this.last.y - y) < 0.5 ? this.last.y + (y - this.last.y) * k : y;
    // turned by yaw, then pitch, then roll
    const cy = Math.cos(this.yaw / 2), sy = Math.sin(this.yaw / 2), cp = Math.cos(n.pitch / 2), sp = Math.sin(n.pitch / 2), cr = Math.cos(n.roll / 2), sr = Math.sin(n.roll / 2);
    this.quat = { x: cy * sp * cr + sy * cp * sr, y: sy * cp * cr - cy * sp * sr, z: cy * cp * sr - sy * sp * cr, w: cy * cp * cr + sy * sp * sr };
  }

  glide(dt, input) {
    this.last.y = this.y;
    const out = super.step(dt, input);
    this.lay(Math.min(1, dt * 22));
    this.rise = clamp((this.y - this.last.y) / Math.max(dt, 0.001), -6, 6);
    return out;
  }

  // The slope is already in the quaternion
  finish(dt, input, d, impact) {
    this.turning = d.yawRate;
    return super.finish(dt, input, d, impact, 0);
  }

  // Rapier takes the car exactly as it is
  wake() {
    const b = this.body.body;
    b.setEnabled(true);
    b.setTranslation({ x: this.x, y: this.y, z: this.z }, true);
    b.setRotation(this.quat, true);
    b.setLinvel({ x: this.vx, y: this.rise || 0, z: this.vz }, true);
    b.setAngvel({ x: 0, y: this.turning || 0, z: 0 }, true);
    this.awake = true;
    this.quiet = 0;
    this.readBack();
  }

  // Rapier lets go of the car
  rest() {
    this.awake = false;
    this.daze = this.hit = this.hitAge = this.upside = this.quiet = this.rise = this.turning = 0;
    this.last = { x: this.x, y: this.y, z: this.z, vx: this.vx, vz: this.vz };
    if (this.body) this.body.body.setEnabled(false);
  }

  settle() {
    const f = spin(this.quat, { x: 0, y: 0, z: -1 }), r = spin(this.quat, { x: 1, y: 0, z: 0 });
    this.lean.pitch = Math.asin(clamp(f.y, -1, 1));
    this.lean.roll = Math.asin(clamp(r.y / Math.max(0.1, Math.cos(this.lean.pitch)), -1, 1));
    const rise = this.body.body.linvel().y, turning = this.body.body.angvel().y;
    this.rest();
    this.rise = rise;
    this.turning = turning;
  }

  // Is there anything the car could touch in the next moments?
  danger(dt) {
    for (const v of this.loose) if (v.loose.body.isEnabled()) return true;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), ahead = dt * 1.8;
    const hw = MY_CAR.hw + 0.3 + Math.abs(this.vx * c - this.vz * s) * ahead;
    const hl = MY_CAR.hl + 0.3 + Math.abs(this.vx * s + this.vz * c) * ahead;
    const me = { x: this.x, z: this.z, yaw: this.yaw, hw, hl };
    const r = Math.hypot(hw, hl);
    for (const b of this.near) {
      const dx = b.x - this.x, dz = b.z - this.z, far = r + b.radius;
      if (dx * dx + dz * dz > far * far) continue;
      if (carContact(me, { x: b.x, z: b.z, yaw: Math.atan2(b.sin, b.cos), hw: b.hx, hl: b.hz })) return true;
    }
    return false;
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
    this.last = { x: this.x, y: this.y, z: this.z, vx: this.vx, vz: this.vz };
  }

  // Other parts of the game (people, players online) may have pushed the 207 since the last step
  takeOutsideChanges() {
    const b = this.body.body, l = this.last;
    if (this.x !== l.x || this.z !== l.z) b.setTranslation({ x: this.x, y: b.translation().y, z: this.z }, true);
    if (this.vx !== l.vx || this.vz !== l.vz) b.setLinvel({ x: this.vx, y: b.linvel().y, z: this.vz }, true);
  }

  // --- what surrounds the car ---

  updateGround() {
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
  }

  lookAround() {
    if (this.wx !== undefined && Math.hypot(this.x - this.wx, this.z - this.wz) <= 6) return;
    this.wx = this.x;
    this.wz = this.z;
    this.near = this.city.collidersNear(this.x, this.z);
    this.stale = true;
  }

  updateWalls() {
    if (!this.stale) return;
    this.stale = false;
    const near = new Set();
    for (const b of this.near) if (Math.hypot(b.x - this.x, b.z - this.z) < WALLS_AT + b.radius) near.add(b);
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
      for (const m of movers) {
        if (Math.abs(v.x - m.x) + Math.abs(v.z - m.z) > 16 || Math.abs(m.y - v.y) > 3) continue;
        const vx = -Math.sin(v.yaw) * v.v, vz = -Math.cos(v.yaw) * v.v;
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
    // hit cars that already stopped do not need Rapier unless the 207 comes back
    let moving = false;
    for (const v of this.loose) if (v.loose.still < 1 && v.loose.body.isEnabled()) moving = true;
    for (const v of this.loose) {
      const o = v.loose, b = o.body;
      const beside = Math.abs(v.x - this.x) + Math.abs(v.z - this.z) < 9 + Math.hypot(this.vx, this.vz) * 0.4 + v.len / 2;
      const near = Math.max(Math.abs(v.x - this.gx), Math.abs(v.z - this.gz)) < AWAY && (moving || beside || o.still < 1);
      if (near !== b.isEnabled()) b.setEnabled(near);
      o.age += dt;
      if (!near) {
        if (o.still >= 1) o.still += dt;
        continue;
      }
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
    if (!this.w) return this.glide(dt, input);
    this.lookAround();
    const parts = Math.max(1, Math.ceil(dt / 0.0175));
    const h = dt / parts;
    if (!this.awake) {
      this.loosenAhead(dt);
      if (this.loose.size) {
        this.updateGround();
        this.readLoose(dt);
      }
      if (!this.danger(dt)) return this.glide(dt, input);
      this.wake();
    }
    this.takeOutsideChanges();
    this.updateGround();
    this.updateWalls();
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
    const out = this.finish(dt, input, d, impact);
    if (!this.awake) return out;
    const steady = !this.daze && !this.hit && upOf(this.quat) > 0.9 && Math.abs(t.y - this.getHeightAt(t.x, t.z)) < 0.12;
    this.quiet = steady && !this.danger(dt) ? this.quiet + dt : 0;
    if (this.quiet > CALM_AFTER) this.settle();
    return out;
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
