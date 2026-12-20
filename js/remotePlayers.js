import * as THREE from "../vendor/three.module.min.js";
import { createPeugeot207 } from "./peugeot207.js";
import { createPlayerCharacter } from "./character.js";
import { setAttached } from "./attach.js";
import { COLORS } from "./net.js";

// The other players. They are drawn a little in the past (DELAY), between two known positions, so
// they move smoothly even if the messages arrive unevenly.
const DELAY = 200; // ms
const MAX_GUESS = 250; // ms kept moving when nothing new arrives
const CAR_FAR = 520;
const BODY_FAR = 160;
const LABEL_FAR = 220;

// Bits of the state flags
export const F = { IN_CAR: 1, BRAKING: 2, REVERSING: 4, LIGHTS: 8, RUNNING: 16, GROUNDED: 32 };

const lerp = (a, b, k) => a + (b - a) * k;
const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

// car: [x, y, z, yaw, speed, steer, pitch, roll]   foot: [x, y, z, yaw, speed]
function between(a, b, k) {
  // too far for the time between them: a fast travel, not a drive
  if (Math.hypot(b[0] - a[0], b[2] - a[2]) > 45) return k < 1 ? a : b;
  return b.map((v, i) => (i === 3 ? lerpAngle(a[3], v, k) : lerp(a[i], v, k)));
}

function makeLabel(name, color) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 48;
  const x = c.getContext("2d");
  x.font = "700 26px 'Segoe UI', system-ui, sans-serif";
  const w = Math.min(248, x.measureText(name).width + 48);
  const left = 128 - w / 2;
  x.fillStyle = "rgba(10,14,24,0.78)";
  x.fillRect(left, 4, w, 40);
  x.fillStyle = "#" + new THREE.Color(COLORS[color] ?? 0).getHexString();
  x.strokeStyle = "#fff";
  x.lineWidth = 2;
  x.beginPath();
  x.arc(left + 18, 24, 7, 0, Math.PI * 2);
  x.fill();
  x.stroke();
  x.fillStyle = "#fff";
  x.textBaseline = "middle";
  x.fillText(name, left + 34, 25, w - 44);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, sizeAttenuation: false }));
  s.scale.set(0.32, 0.06, 1);
  s.name = "nombre";
  return s;
}

export class RemotePlayers {
  constructor(scene, plate) {
    this.scene = scene;
    this.plate = plate;
    this.list = new Map();
    this.spareCars = [];
    this.spareBodies = [];
    this.offset = null; // local clock minus server clock, at the fastest delivery seen
  }

  add([id, name, color]) {
    if (this.list.has(id)) return;
    this.list.set(id, {
      id,
      name,
      color,
      samples: [],
      flags: 0, // what is shown now: flags, car and foot
      car: null,
      foot: null,
      model: null,
      body: null,
      label: makeLabel(name, color),
      solid: false, // two cars that appear on the same spot go through each other until they part
    });
  }

  remove(id) {
    const p = this.list.get(id);
    if (!p) return;
    this.list.delete(id);
    this.scene.remove(p.label);
    p.label.material.map.dispose();
    p.label.material.dispose();
    if (p.model) {
      this.scene.remove(p.model.group);
      this.spareCars.push(p.model);
    }
    if (p.body) {
      this.scene.remove(p.body.group);
      this.spareBodies.push(p.body);
    }
  }

  clear() {
    for (const id of [...this.list.keys()]) this.remove(id);
    this.offset = null;
  }

  push(entries) {
    const now = performance.now();
    for (const [id, at, f, car, foot] of entries) {
      const p = this.list.get(id);
      if (!p) continue;
      const off = now - at;
      if (this.offset === null || off < this.offset) this.offset = off;
      const s = p.samples;
      if (s.length && at <= s[s.length - 1].at) continue;
      s.push({ at, f, car, foot });
      if (s.length > 40) s.shift();
    }
  }

  // Newest known place, for the map and for choosing a free spot
  static latest(p) {
    const s = p.samples[p.samples.length - 1];
    return s ? { car: s.car, foot: s.foot, inCar: !!(s.f & F.IN_CAR) } : null;
  }

  pose(p, t) {
    const s = p.samples;
    while (s.length > 2 && s[1].at <= t) s.shift();
    const a = s[0], b = s[1];
    if (!b || t <= a.at) {
      p.flags = a.f;
      p.car = a.car;
      p.foot = a.foot;
      return;
    }
    // past the last one: keep going a moment in the same direction
    const guess = b.at - a.at < 400 ? MAX_GUESS : 0;
    const u = (Math.min(t, b.at + guess) - a.at) / (b.at - a.at);
    p.flags = u < 0.5 ? a.f : b.f;
    p.car = between(a.car, b.car, u);
    p.foot = between(a.foot, b.foot, u);
  }

  update(dt, cam) {
    if (this.offset === null) return;
    this.offset += dt * 0.5; // lets it follow two clocks that drift apart
    const t = performance.now() - this.offset - DELAY;
    for (const p of this.list.values()) {
      if (!p.samples.length) continue;
      this.pose(p, t);
      const { car, foot, flags } = p;
      const inCar = !!(flags & F.IN_CAR);

      const carDist = Math.hypot(car[0] - cam.x, car[2] - cam.z);
      const showCar = carDist < CAR_FAR;
      if (showCar && !p.model) {
        p.model = this.spareCars.pop() || createPeugeot207(this.plate, { remote: true });
        p.model.setColor(COLORS[p.color] ?? COLORS.negro);
      }
      if (p.model) {
        const m = p.model;
        setAttached(this.scene, m.group, showCar);
        if (showCar) {
          m.group.position.set(car[0], car[1], car[2]);
          m.group.rotation.y = car[3];
          m.updateVisuals(car[5], (car[4] * dt) / 0.305, car[6], car[7]);
          m.setBraking(!!(flags & F.BRAKING));
          m.setReversing(!!(flags & F.REVERSING));
          if (m.getLights() !== !!(flags & F.LIGHTS)) m.setLights(!!(flags & F.LIGHTS));
          m.setDriverVisible(inCar);
        }
      }

      const footDist = Math.hypot(foot[0] - cam.x, foot[2] - cam.z);
      const showBody = !inCar && footDist < BODY_FAR;
      if (showBody && !p.body) {
        p.body = this.spareBodies.pop();
        if (!p.body) {
          p.body = createPlayerCharacter();
          p.body.loadRealistic().catch((e) => console.warn("personaje de otro jugador", e));
        }
      }
      if (p.body) {
        setAttached(this.scene, p.body.group, showBody);
        if (showBody) {
          p.body.group.position.set(foot[0], foot[1], foot[2]);
          p.body.group.rotation.y = foot[3];
          p.body.update(dt, foot[4], !!(flags & F.GROUNDED), !!(flags & F.RUNNING));
        }
      }

      const at = inCar ? car : foot;
      setAttached(this.scene, p.label, (inCar ? carDist : footDist) < LABEL_FAR);
      p.label.position.set(at[0], at[1] + (inCar ? 2.15 : 2.2), at[2]);
    }
  }

  // My car against theirs. Each player only moves their own, so both give way a bit.
  collideCar(me, dt) {
    let hit = 0;
    for (const p of this.list.values()) {
      if (!p.car) continue;
      const c = p.car;
      const d = Math.hypot(me.x - c[0], me.z - c[2]);
      if (d > 6 || Math.abs(me.y - c[1]) > 3) {
        p.solid = true;
        continue;
      }
      if (d < 1.3) p.solid = false;
      if (!p.solid) continue;
      const mf = [-Math.sin(me.yaw), -Math.cos(me.yaw)];
      const cf = [-Math.sin(c[3]), -Math.cos(c[3])];
      // deepest contact between the two ends of each car
      let deep = 0, nx = 0, nz = 0;
      for (const i of [-1.15, 1.15]) {
        for (const j of [-1.15, 1.15]) {
          const dx = me.x + mf[0] * i - c[0] - cf[0] * j;
          const dz = me.z + mf[1] * i - c[2] - cf[1] * j;
          const l = Math.hypot(dx, dz);
          if (l > 0.01 && 1.9 - l > deep) {
            deep = 1.9 - l;
            nx = dx / l;
            nz = dz / l;
          }
        }
      }
      if (!deep) continue;
      const push = deep * Math.min(1, dt * 18);
      me.x += nx * push;
      me.z += nz * push;
      const closing = (me.vx - cf[0] * c[4]) * nx + (me.vz - cf[1] * c[4]) * nz;
      if (closing < 0) {
        me.vx -= nx * closing * 0.75;
        me.vz -= nz * closing * 0.75;
        hit = Math.max(hit, -closing);
      }
    }
    return hit;
  }

  // On foot nobody walks through a car
  collideFoot(player) {
    for (const p of this.list.values()) {
      if (!p.car || Math.abs(player.y - p.car[1]) > 2) continue;
      const dx = player.x - p.car[0], dz = player.z - p.car[2];
      const d = Math.hypot(dx, dz);
      if (d < 1.65 && d > 0.01) {
        player.x = p.car[0] + (dx / d) * 1.65;
        player.z = p.car[2] + (dz / d) * 1.65;
      }
    }
  }

  // For the minimap
  dots() {
    const out = [];
    for (const p of this.list.values()) {
      const l = RemotePlayers.latest(p);
      if (!l) continue;
      const a = l.inCar ? l.car : l.foot;
      out.push({ x: a[0], z: a[2], label: [...p.name][0].toUpperCase() });
    }
    return out;
  }
}
