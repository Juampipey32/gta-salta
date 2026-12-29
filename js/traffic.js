import { drawCosaltaLogo } from "./cosalta.js";
import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries } from "../vendor/jsm/utils/BufferGeometryUtils.js";
import { buildRoadGraph, buildSignalVisuals } from "./roadgraph.js";
import { PeopleManager } from "./people.js";
import { CarFleet } from "./cars.js";
import { carContact, MY_CAR } from "./collide.js";

function makeSaetaDestinationTex() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 48;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#0a0c10";
  ctx.fillRect(0, 0, 256, 48);
  ctx.fillStyle = "#ff9d1c";
  ctx.font = "900 24px monospace";
  ctx.textAlign = "center";
  ctx.fillText("3A TRES CERRITOS", 128, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCosaltaSideTex() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#f7f8f7";
  ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = "#0994d6";
  ctx.fillRect(0, 172, 512, 20);
  drawCosaltaLogo(ctx, 256, 86, 320);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const saetaTex = makeSaetaDestinationTex();
const cosaltaSideTex = makeCosaltaSideTex();

function createSculptedNpcCar(type, colorHex, contactShadowTex) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: 0.28,
    metalness: 0.55,
    clearcoat: 0.75,
    clearcoatRoughness: 0.14,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.8 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd3de, roughness: 0.25, metalness: 0.85 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d1722,
    roughness: 0.08,
    metalness: 0.3,
    clearcoat: 0.9,
  });

  let length = 4.25;
  let width = 1.76;

  if (type === "saeta") {
    // Detailed Colectivo SAETA Salta
    length = 8.8;
    width = 2.4;
    const whiteMat = new THREE.MeshPhysicalMaterial({ color: 0xf4f7fb, roughness: 0.35, clearcoat: 0.5 });
    const blueMat = new THREE.MeshStandardMaterial({ color: 0x0f56a8, roughness: 0.4 });
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf57c1f, roughness: 0.4 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(width, 2.55, length), whiteMat);
    body.position.y = 1.62;
    body.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.54, length + 0.04), blueMat);
    stripe.position.y = 1.02;
    const orange = new THREE.Mesh(new THREE.BoxGeometry(width + 0.06, 0.24, length + 0.05), orangeMat);
    orange.position.y = 1.44;
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, 0.86, length * 0.92), glassMat);
    winBand.position.y = 2.16;
    const acPod = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.28, 3.2), whiteMat);
    acPod.position.set(0, 3.02, 0.4);
    const destBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(1.65, 0.30),
      new THREE.MeshBasicMaterial({ map: saetaTex })
    );
    destBoard.position.set(0, 2.66, -length * 0.5 - 0.02);
    destBoard.rotation.y = Math.PI;
    g.add(body, stripe, orange, winBand, acPod, destBoard);
  } else if (type === "cosalta_truck") {
    // Detailed Camión Refrigerado Cosalta
    length = 6.5;
    width = 2.2;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(width, 1.9, 1.95), bodyMat);
    cab.position.set(0, 1.32, -2.15);
    cab.castShadow = true;
    const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, 0.72, 1.05), glassMat);
    cabGlass.position.set(0, 1.72, -2.62);
    const cargoMat = new THREE.MeshStandardMaterial({ map: cosaltaSideTex, roughness: 0.45 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f8fc, roughness: 0.5 });
    const cargo = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.12, 2.3, 4.3),
      [cargoMat, cargoMat, whiteMat, whiteMat, whiteMat, whiteMat]
    );
    cargo.position.set(0, 1.68, 1.05);
    cargo.castShadow = true;
    const reefer = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.48, 0.45), whiteMat);
    reefer.position.set(0, 2.65, -1.25);
    g.add(cab, cabGlass, cargo, reefer);
  } else {
    // Sculpted Sedan / Taxi / Pickup with tapered cabin & bumpers
    if (type === "pickup") {
      length = 4.85;
      width = 1.88;
    }
    const lower = new THREE.Mesh(new THREE.BoxGeometry(width, 0.62, length), bodyMat);
    lower.position.y = 0.62;
    lower.castShadow = true;

    const hoodSlope = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.16, length * 0.28), bodyMat);
    hoodSlope.position.set(0, 0.92, -length * 0.30);
    hoodSlope.rotation.x = 0.14;

    const cabinLen = type === "pickup" ? length * 0.36 : length * 0.50;
    const cabinZ = type === "pickup" ? -0.35 : 0.15;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(width * 0.84, 0.54, cabinLen), glassMat);
    cabin.position.set(0, 1.18, cabinZ);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(width * 0.76, 0.08, cabinLen * 0.84), bodyMat);
    roof.position.set(0, 1.47, cabinZ);

    // Bumpers & grille
    const frontBump = new THREE.Mesh(new THREE.BoxGeometry(width * 0.98, 0.24, 0.16), darkMat);
    frontBump.position.set(0, 0.36, -length * 0.50);
    const rearBump = frontBump.clone();
    rearBump.position.z = length * 0.50;

    g.add(lower, hoodSlope, cabin, roof, frontBump, rearBump);

    if (type === "pickup") {
      // Dark truck bed recess + roll bar
      const bed = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, 0.1, length * 0.34), darkMat);
      bed.position.set(0, 0.92, length * 0.29);
      const bar = new THREE.Mesh(new THREE.TorusGeometry(width * 0.38, 0.04, 6, 12, Math.PI), darkMat);
      bar.position.set(0, 0.96, 0.62);
      g.add(bed, bar);
    }

    if (type === "taxi") {
      // Salta Taxi (black body with iconic yellow roof / lit TAXI sign!)
      roof.material = new THREE.MeshStandardMaterial({ color: 0xffc81c, roughness: 0.3 });
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.18, 0.22),
        new THREE.MeshStandardMaterial({ color: 0xffda3d, emissive: 0xffb300, emissiveIntensity: 1.2 })
      );
      sign.position.set(0, 1.59, 0.05);
      g.add(sign);
    }
  }

  // Contact shadow under NPC vehicle
  if (contactShadowTex) {
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 1.32, length * 1.14),
      new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, depthWrite: false, opacity: 0.72 })
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.04;
    g.add(sh);
  }

  // Wheels with metallic rims
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.23, 10);
  rimGeo.rotateZ(Math.PI / 2);
  const wx = width * 0.47;
  const wz = length * 0.33;
  for (const [x, z] of [[-wx, -wz], [wx, -wz], [-wx, wz], [wx, wz]]) {
    const w = new THREE.Mesh(wheelGeo, darkMat);
    w.position.set(x, 0.32, z);
    const r = new THREE.Mesh(rimGeo, rimMat);
    r.position.set(x, 0.32, z);
    g.add(w, r);
  }

  // Glowing headlights & taillights
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff3cc });
  const tlMat = new THREE.MeshBasicMaterial({ color: 0x7a1212, toneMapped: false });
  const hlGeo = new THREE.BoxGeometry(0.28, 0.13, 0.06);
  for (const sx of [-width * 0.34, width * 0.34]) {
    const hl = new THREE.Mesh(hlGeo, hlMat);
    hl.position.set(sx, 0.68, -length * 0.505);
    const tl = new THREE.Mesh(hlGeo, tlMat);
    tl.position.set(sx, 0.72, length * 0.505);
    g.add(hl, tl);
  }

  g.userData.length = length;
  g.userData.width = width;
  g.userData.tailMat = tlMat;
  return mergeByMaterial(g);
}

// One mesh per material instead of ~20 small ones: a car drops from ~22 draw calls to ~7.
function mergeByMaterial(g) {
  g.updateMatrixWorld(true);
  const buckets = new Map();
  const keep = [];
  g.traverse((o) => {
    if (!o.isMesh) return;
    if (Array.isArray(o.material) || o.material.transparent) {
      keep.push(o);
      return;
    }
    let b = buckets.get(o.material);
    if (!b) buckets.set(o.material, (b = { geos: [], shadow: false }));
    const geo = o.geometry.clone();
    geo.applyMatrix4(o.matrix);
    for (const name of Object.keys(geo.attributes)) if (!["position", "normal", "uv"].includes(name)) geo.deleteAttribute(name);
    b.geos.push(geo.index ? geo : geo);
    if (o.castShadow) b.shadow = true;
  });
  const out = new THREE.Group();
  out.userData = g.userData;
  for (const [mat, b] of buckets) {
    const merged = mergeGeometries(b.geos.map((x) => (x.index ? x : x)), false);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = b.shadow;
    m.receiveShadow = false;
    out.add(m);
  }
  for (const o of keep) {
    const c = o.clone();
    c.position.copy(o.position);
    c.quaternion.copy(o.quaternion);
    c.scale.copy(o.scale);
    out.add(c);
  }
  return out;
}

// --- Traffic: cars drive the road graph, keep their distance (IDM), turn at junctions,
// stop at red lights and give way to people crossing. Pedestrians live in people.js.

const CAR_COUNTS = { high: 60, medium: 40, low: 22 };
const CAR_RANGE = { high: 210, medium: 180, low: 150 };
// colours of the cars you see in Salta: lots of white, silver and grey, some red, blue and black
const PRESETS = [
  ["taxi", 0x16181e],
  ["hatch", 0xe4e8ef],
  ["sedan", 0x9e2121],
  ["suv", 0xb8bcc4],
  ["hatch", 0x1e4a82],
  ["pickup", 0xdbe0e8],
  ["sedan", 0x454d59],
  ["hatch", 0xb8bcc4],
  ["taxi", 0x16181e],
  ["suv", 0x2b2f36],
  ["pickup", 0x7a1c1c],
  ["hatch", 0xd9c7a1],
  ["saeta", 0xffffff],
  ["sedan", 0xf2f2f2],
  ["hatch", 0x9e2121],
  ["suv", 0xe4e8ef],
  ["sedan", 0x24506b],
  ["pickup", 0x5d6068],
  ["hatch", 0x2b2f36],
  ["cosalta_truck", 0xf2f4f5],
];
// before the Blender models load (or if they fail) the new types fall back to the old shapes
const FALLBACK = { hatch: "sedan", suv: "pickup" };
// traffic type -> model name in autos.glb
const MODEL = { cosalta_truck: "truck" };

const _dir = new THREE.Vector3();
const IDM_A = 2.0; // comfortable acceleration (m/s²)
const IDM_B = 3.0; // comfortable braking
const IDM_S0 = 2.2; // standstill gap (m)
const IDM_T = 1.25; // time headway (s)

function laneOffset(e, lane) {
  if (!e.oneway) return Math.min(2.2, e.halfW * 0.45);
  if (e.halfW >= 4.4) return (lane ? 1 : -1) * e.halfW * 0.3;
  return 0.5;
}

function speedFor(e) {
  if (e.cls === "trunk" || e.cls === "primary") return 16;
  if (e.isAve) return 14;
  if (e.cls === "tertiary") return 11.5;
  return 9;
}

export class TrafficManager {
  constructor(scene, world, contactShadowTex, opts = {}) {
    this.scene = scene;
    this.world = world;
    this.contactShadowTex = contactShadowTex;
    this.camera = opts.camera || null;
    this.vehicles = []; // active cars (the minimap reads x, z)
    this.pool = [];
    this.time = 0;

    this.graph = buildRoadGraph(world, { centro: opts.centro || null });
    this.signals = buildSignalVisuals(scene, this.graph, world.getHeightAt);
    this.people = new PeopleManager(scene, world, this.graph, { contactShadowTex, camera: this.camera });
    this.byEdge = new Map();
    this.byNext = new Map();
    this.quality = opts.quality || "high";
    this.maxCars = CAR_COUNTS[this.quality];
    this.range = CAR_RANGE[this.quality];
    this.needInit = true;
    this.fleet = new CarFleet(scene, this.quality, 40, contactShadowTex, { cosalta: cosaltaSideTex });
    this.ready = this.fleet
      .load()
      .then(() => this.useFleet())
      .catch((e) => console.warn("autos 3D no cargaron, quedan los de antes", e));
    this.stats = { signals: this.graph.signals.length, heads: this.signals.count, nodes: this.graph.nodes.length };
  }

  setQuality(key, detail) {
    this.quality = key;
    this.maxCars = CAR_COUNTS[key] || CAR_COUNTS.medium;
    this.range = CAR_RANGE[key] || CAR_RANGE.medium;
    this.signals.setRange(detail || 650);
    this.people.setQuality(key);
    this.fleet.setQuality(key);
    while (this.vehicles.length > this.maxCars) {
      const v = this.vehicles.pop();
      this.crash?.release(v);
      v.mesh.visible = false;
      this.pool.push(v);
    }
  }

  carBody(type, col) {
    if (this.fleet.has(MODEL[type] || type)) {
      const info = this.fleet.info(MODEL[type] || type);
      const mesh = new THREE.Object3D();
      mesh.visible = false;
      return { mesh, len: info.length, halfW: info.width * 0.47, tailMat: null };
    }
    const mesh = createSculptedNpcCar(FALLBACK[type] || type, col, this.contactShadowTex);
    this.scene.add(mesh);
    return { mesh, len: mesh.userData.length, halfW: mesh.userData.width * 0.5, tailMat: mesh.userData.tailMat };
  }

  // the Blender models arrived: swap the stand-ins of every car, parked or driving
  useFleet() {
    for (const v of [...this.vehicles, ...this.pool]) {
      if (!this.fleet.has(MODEL[v.type] || v.type) || !v.mesh.isGroup) continue;
      const old = v.mesh;
      const b = this.carBody(v.type, v.color);
      b.mesh.position.copy(old.position);
      b.mesh.rotation.copy(old.rotation);
      b.mesh.visible = old.visible;
      this.scene.remove(old);
      old.traverse((o) => o.isMesh && o.geometry.dispose());
      Object.assign(v, b);
    }
  }

  makeCar(i) {
    const [type, col] = PRESETS[i % PRESETS.length];
    const body = this.carBody(type, col);
    const heavy = type === "saeta" || type === "cosalta_truck";
    return {
      id: (this.nextId = (this.nextId || 0) + 1),
      ...body,
      type,
      model: MODEL[type] || type,
      color: new THREE.Color(col),
      heavy,
      drive: (heavy ? 0.78 : 0.88) + Math.random() * (heavy ? 0.1 : 0.26),
      lane: Math.random() < 0.5 ? 1 : 0,
      edge: null,
      next: null,
      s: 0,
      v: 0,
      acc: 0,
      x: 0,
      z: 0,
      y: 0,
      yaw: 0,
      hitPause: 0,
      braking: false,
      inside: null,
    };
  }

  chooseNext(e, car) {
    const n = e.to;
    let total = 0;
    const cands = [];
    for (const o of n.out) {
      if (!o.drivable || o === e.rev) continue;
      const dot = o.dx * e.dx + o.dz * e.dz;
      let w = 0.2 + Math.max(0, dot) * 2.2 + (o.isAve ? 0.5 : 0);
      if (car && car.heavy && !o.isAve && o.cls !== "tertiary") w *= 0.35;
      cands.push([o, w]);
      total += w;
    }
    if (!cands.length) return e.rev && e.rev.drivable ? e.rev : null;
    let r = Math.random() * total;
    for (const [o, w] of cands) {
      r -= w;
      if (r <= 0) return o;
    }
    return cands[cands.length - 1][0];
  }

  // Put a car on a drivable edge near the player. far=true keeps it out of sight.
  spawn(v, px, pz, minR, maxR) {
    this.crash?.release(v);
    const cam = this.camera;
    let fx = 0;
    let fz = 0;
    if (cam) {
      cam.getWorldDirection(_dir);
      fx = _dir.x;
      fz = _dir.z;
    }
    const e = this.graph.randomEdgeNear(px, pz, minR, maxR, (e) => {
      if (!e.drivable || e.len < 12 || this.world.getHeightAt(e.from.x, e.from.z) > 80) return false;
      const mx = (e.from.x + e.to.x) * 0.5;
      const mz = (e.from.z + e.to.z) * 0.5;
      const d = Math.hypot(mx - px, mz - pz);
      // close spawns only behind the camera
      if (d < 110 && (mx - px) * fx + (mz - pz) * fz > 0) return false;
      // more cars on the avenues and collector streets, like the real city
      if (!e.isAve && e.cls !== "tertiary" && Math.random() < 0.45) return false;
      const list = this.byEdge.get(e.id);
      if (list && list.length > 2) return false;
      return true;
    });
    if (!e) return false;
    v.edge = e;
    v.s = e.len * (0.15 + Math.random() * 0.6);
    const list = this.byEdge.get(e.id);
    if (list) for (const o of list) if (Math.abs(o.s - v.s) < 12) return false;
    v.next = this.chooseNext(e, v);
    v.v = speedFor(e) * v.drive * 0.7;
    v.hitPause = 0;
    v.inside = null;
    v.dead = false;
    v.px = undefined;
    v.pz = undefined;
    this.placeTarget(v);
    v.x = v.tx;
    v.z = v.tz;
    v.yaw = Math.atan2(-e.dx, -e.dz);
    v.mesh.visible = true;
    v.mesh.position.set(v.x, this.world.getHeightAt(v.x, v.z), v.z);
    v.mesh.rotation.y = v.yaw;
    let l = this.byEdge.get(e.id);
    if (!l) this.byEdge.set(e.id, (l = []));
    l.push(v);
    return true;
  }

  placeTarget(v) {
    const e = v.edge;
    const off = laneOffset(e, v.lane);
    v.tx = e.from.x + e.dx * v.s - e.dz * off;
    v.tz = e.from.z + e.dz * v.s + e.dx * off;
  }

  rebuildIndex() {
    this.byEdge.clear();
    this.byNext.clear();
    for (const v of this.vehicles) {
      let l = this.byEdge.get(v.edge.id);
      if (!l) this.byEdge.set(v.edge.id, (l = []));
      l.push(v);
      if (v.next && v.edge.len - v.s < 40) {
        let m = this.byNext.get(v.next.id);
        if (!m) this.byNext.set(v.next.id, (m = []));
        m.push(v);
      }
    }
  }

  // Would entering junction n now cut across a car already inside it?
  conflicts(v, n) {
    const myIn = v.edge;
    const myOut = v.next || myIn;
    const turning = myIn.dx * myOut.dx + myIn.dz * myOut.dz < 0.85;
    for (const o of n.inside) {
      if (o === v) continue;
      // the same stream (ahead of me, going my way) is handled by car following
      const dot = o.edge.dx * myIn.dx + o.edge.dz * myIn.dz;
      if (dot > 0.7 && (o.edge === myIn || o.edge === myOut)) continue;
      if (dot < -0.7 && !turning) continue; // oncoming, both straight on
      return true;
    }
    return false;
  }

  // Distance to the nearest thing ahead in this car's path (and its speed).
  leaderGap(v) {
    let gap = Infinity;
    let lv = 0;
    const e = v.edge;
    const same = this.byEdge.get(e.id);
    if (same) {
      for (const o of same) {
        if (o === v || o.s < v.s || (o.s === v.s && o.id < v.id)) continue;
        // side by side in two lanes: ignore, unless both squeeze into the same one-lane street
        if (e.oneway && e.halfW >= 4.4 && o.lane !== v.lane) {
          const merge = o.next === v.next && v.next && !(v.next.oneway && v.next.halfW >= 4.4) && e.len - v.s < 25;
          if (!merge) continue;
        }
        const g = o.s - v.s - (o.len + v.len) * 0.5;
        if (g < gap) {
          gap = g;
          lv = o.v;
        }
      }
    }
    const rest = e.len - v.s;
    if (rest < 60 && v.next) {
      const nxt = this.byEdge.get(v.next.id);
      if (nxt) {
        for (const o of nxt) {
          if (v.next.oneway && v.next.halfW >= 4.4 && o.lane !== v.lane) continue;
          const g = rest + o.s - (o.len + v.len) * 0.5;
          if (g < gap) {
            gap = g;
            lv = o.v;
          }
        }
      }
    }
    // cars from other approaches about to take the same street: zip in behind the nearer one
    if (rest < 30 && v.next) {
      const m = this.byNext.get(v.next.id);
      if (m) {
        for (const o of m) {
          if (o === v || o.edge === e) continue;
          const oRest = o.edge.len - o.s;
          if (oRest >= rest) continue;
          if (!o.inside && (o.v < 1 || this.graph.signalState(o.edge) === 2)) continue;
          const g = rest - oRest - (o.len + v.len) * 0.5;
          if (g < gap) {
            gap = g;
            lv = o.v;
          }
        }
      }
    }
    return [gap, lv];
  }

  update(dt, px, pz, playerCar, inCar, onHit) {
    dt = Math.min(dt, 0.1);
    this.time += dt;
    this.graph.setClock(this.time);
    this.signals.update(dt, px, pz);

    // top up the active list to the target count
    if (this.needInit || this.vehicles.length < this.maxCars) {
      let budget = this.needInit ? this.maxCars : 2;
      while (budget-- > 0 && this.vehicles.length < this.maxCars) {
        const v = this.pool.pop() || this.makeCar(this.vehicles.length + this.pool.length);
        const ok = this.needInit ? this.spawn(v, px, pz, 15, this.range - 10) : this.spawn(v, px, pz, 60, this.range - 10);
        if (ok) {
          this.vehicles.push(v);
          this.rebuildIndex();
        } else {
          v.mesh.visible = false;
          this.pool.push(v);
        }
      }
      this.needInit = false;
    }
    this.rebuildIndex();

    // junction occupancy: who is inside each crossing right now
    const frame = (this.frame = (this.frame || 0) + 1);
    for (const v of this.vehicles) {
      const rest = v.edge.len - v.s;
      let n = null;
      if (v.edge.to.arms >= 3 && rest < v.edge.to.R + 1.5) n = v.edge.to;
      else if (v.edge.from.arms >= 3 && v.s < v.edge.from.R + 1.5) n = v.edge.from;
      v.inside = n;
      if (n) {
        if (n.insideFrame !== frame) {
          n.insideFrame = frame;
          n.inside = [];
        }
        n.inside.push(v);
      }
    }

    const peds = this.people.list;
    const playerSpeed = Math.hypot(playerCar.vx || 0, playerCar.vz || 0);

    for (const v of this.vehicles) {
      const distPlayer = Math.hypot(v.x - px, v.z - pz);
      if (distPlayer > this.range) {
        if (!this.spawn(v, px, pz, 60, this.range - 10)) {
          v.mesh.visible = false;
          v.dead = true;
        }
        continue;
      }

      // hit by the 207 (crashPhysics.js): the physics moves it
      if (v.loose) {
        const next = this.settleLoose(v, this, px, pz);
        if (next === "drive") {
          this.crash.release(v);
          v.back = 3;
        } else if (next === "gone") {
          if (!this.spawn(v, px, pz, 60, this.range - 10)) v.mesh.visible = false;
        }
        if (!v.braking) {
          v.braking = true;
          if (v.tailMat) v.tailMat.color.setRGB(3.2, 0.12, 0.08);
        }
        continue;
      }

      const e = v.edge;
      let v0 = speedFor(e) * v.drive;
      const rest = e.len - v.s;

      // slow down before a turn
      if (v.next && rest < 22) {
        const dot = v.next.dx * e.dx + v.next.dz * e.dz;
        if (dot < 0.85) {
          const vTurn = 4.5 + Math.max(0, dot) * 6;
          v0 = Math.min(v0, vTurn + (v0 - vTurn) * Math.max(0, (rest - 4) / 18));
        }
      }

      let [gap, lv] = this.leaderGap(v);

      // traffic light / give way at the stop line
      const n = e.to;
      if (n.arms >= 3 && v.inside !== n) {
        const stopGap = rest - n.clear - v.len * 0.5;
        if (stopGap > -1.5) {
          const st = this.graph.signalState(e);
          let stop = false;
          if (st === 2) stop = true;
          else if (st === 1) stop = stopGap > (v.v * v.v) / (2 * 4.5); // only if it can stop in time
          else if (stopGap < 14 && n.insideFrame === frame && this.conflicts(v, n)) stop = true;
          if (stop && stopGap < 80) {
            const g = Math.max(0.05, stopGap + IDM_S0 * 0.6);
            if (g < gap) {
              gap = g;
              lv = 0;
            }
          }
        }
      }

      // the player and pedestrians in front of the car
      const fx = -Math.sin(v.yaw);
      const fz = -Math.cos(v.yaw);
      {
        const rx = px - v.x;
        const rz = pz - v.z;
        const ahead = rx * fx + rz * fz;
        const lat = Math.abs(rx * fz - rz * fx);
        if (ahead > 0 && ahead < 35 && lat < (inCar ? 2.4 : 1.9)) {
          const g = ahead - v.len * 0.5 - (inCar ? 2.3 : 0.6);
          if (g < gap) {
            gap = g;
            lv = inCar ? playerSpeed * 0.8 : 0;
          }
        }
      }
      for (const p of peds) {
        if (!p.active) continue;
        const rx = p.x - v.x;
        const rz = p.z - v.z;
        const ahead = rx * fx + rz * fz;
        if (ahead <= 0 || ahead > 22) continue;
        const lat = Math.abs(rx * fz - rz * fx);
        if (lat < 1.6) {
          const g = ahead - v.len * 0.5 - 0.8;
          if (g < gap) {
            gap = g;
            lv = 0;
          }
        }
      }

      // IDM
      let acc;
      if (v.hitPause > 0) {
        v.hitPause -= dt;
        acc = -8;
      } else {
        const sv = v.v;
        const sStar = IDM_S0 + Math.max(0, sv * IDM_T + (sv * (sv - lv)) / (2 * Math.sqrt(IDM_A * IDM_B)));
        const g = Math.max(0.1, gap);
        acc = IDM_A * (1 - Math.pow(sv / Math.max(0.5, v0), 4) - (sStar / g) * (sStar / g));
        acc = Math.max(-9, Math.min(IDM_A, acc));
      }
      v.v = Math.max(0, v.v + acc * dt);
      v.acc = acc;
      v.s += v.v * dt;

      // advance through junctions
      let guard = 0;
      while (v.s > v.edge.len && guard++ < 4) {
        v.s -= v.edge.len;
        const nx = v.next || this.chooseNext(v.edge, v);
        if (!nx) {
          v.dead = true;
          break;
        }
        v.edge = nx;
        v.next = this.chooseNext(nx, v);
      }
      if (v.dead) {
        v.dead = false;
        if (!this.spawn(v, px, pz, 60, this.range - 10)) v.mesh.visible = false;
        continue;
      }

      // smooth the drawn car toward its lane point; the heading follows the motion,
      // which rounds the corners
      this.placeTarget(v);
      if (v.back > 0) v.back -= dt; // after a crash it eases back into its lane
      const k = 1 - Math.exp(-dt * (v.back > 0 ? 7 - v.back * 1.9 : 7));
      const dx = v.tx - v.x;
      const dz = v.tz - v.z;
      if (dx * dx + dz * dz > 100) {
        v.x = v.tx;
        v.z = v.tz;
      } else {
        v.x += dx * k;
        v.z += dz * k;
      }
      const mvx = v.x - (v.px ?? v.x);
      const mvz = v.z - (v.pz ?? v.z);
      if (mvx * mvx + mvz * mvz > 1e-5) {
        const want = v.back > 0 ? Math.atan2(-v.edge.dx, -v.edge.dz) : Math.atan2(-mvx, -mvz);
        let d = want - v.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        v.yaw += d * Math.min(1, dt * 9);
      }
      v.px = v.x;
      v.pz = v.z;
      v.y = this.world.getHeightAt(v.x, v.z);
      v.mesh.position.set(v.x, v.y, v.z);
      v.mesh.rotation.y = v.yaw;

      // brake lights
      const braking = acc < -1.2 || v.v < 0.3;
      if (braking !== v.braking) {
        v.braking = braking;
        if (v.tailMat) v.tailMat.color.setRGB(braking ? 3.2 : 0.48, braking ? 0.12 : 0.05, braking ? 0.08 : 0.05);
      }

      // collision with the player's car
      const touch =
        !this.crash &&
        Math.abs(playerCar.y - v.y) < 3 &&
        carContact({ x: playerCar.x, z: playerCar.z, yaw: playerCar.yaw, ...MY_CAR }, { x: v.x, z: v.z, yaw: v.yaw, hw: v.halfW, hl: v.len * 0.49 });
      if (touch) {
        const { nx, nz, depth } = touch;
        playerCar.x += nx * depth * 0.7;
        playerCar.z += nz * depth * 0.7;
        // only the speed that goes into the other car counts: a brush along the side is not a crash
        const closing = -((playerCar.vx + Math.sin(v.yaw) * v.v) * nx + (playerCar.vz + Math.cos(v.yaw) * v.v) * nz);
        if (closing > 0) {
          playerCar.vx += nx * closing * 0.85;
          playerCar.vz += nz * closing * 0.85;
          playerCar.vx *= 0.92;
          playerCar.vz *= 0.92;
          if (inCar && closing > 3.5 && onHit) onHit(closing);
        }
        v.hitPause = 2.0;
        v.v = 0;
      }
    }

    // drop cars that could not respawn (rare: nowhere to drive nearby)
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (!v.mesh.visible) {
        this.vehicles.splice(i, 1);
        this.pool.push(v);
      }
    }

    this.people.update(dt, px, pz, playerCar, inCar, this.vehicles);
    this.fleet.render(this.vehicles, this.camera ? this.camera.position : null);
  }
}
