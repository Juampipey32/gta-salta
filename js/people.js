import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "../vendor/jsm/utils/SkeletonUtils.js";
import { mergeGeometries } from "../vendor/jsm/utils/BufferGeometryUtils.js";
import { fitClip } from "./character.js";

// Pedestrians walk the sidewalks of the road graph, from corner to corner, crossing at the
// zebras and turning at junctions. The nearest ones are full MakeHuman people with the walk
// animation (three CC0 bodies, clothes recoloured per person); the rest are simple figures
// drawn together in two instanced meshes. See assets/models/CREDITS.md.

const BODIES = [
  { url: new URL("../assets/models/peaton.glb", import.meta.url).href, pelvis: 0.93 },
  { url: new URL("../assets/models/mujer.glb", import.meta.url).href, pelvis: 0.84 },
  { url: new URL("../assets/models/vecino.glb", import.meta.url).href, pelvis: 0.95 },
];
const WALK_URL = new URL("../assets/models/caminar.glb", import.meta.url).href;
const WALK_NATURAL_SPEED = 1.45;

const PED_COUNTS = { high: 40, medium: 28, low: 14 };
const NEAR_SLOTS = { high: 10, medium: 6, low: 3 };
const PED_RANGE = { high: 120, medium: 105, low: 85 };
const NEAR_DIST = 42;

const SKIN = [
  [1, 1, 1],
  [0.86, 0.8, 0.74],
  [1.06, 1.02, 1.0],
  [0.74, 0.64, 0.56],
];
const HAIR = [
  [1, 1, 1],
  [0.45, 0.36, 0.3],
  [0.25, 0.22, 0.2],
  [1.2, 1.05, 0.85],
];
const SHIRTS = [0xc94b3d, 0x2f6fb0, 0xe2b13c, 0x3d8f5d, 0x7d4fae, 0xe8e8e8, 0x2a2f38, 0xd98a52, 0x5e8fa8, 0xa83250];

function lowPolyGeometries() {
  const paint = (g, hex) => {
    const c = new THREE.Color(hex);
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    g.deleteAttribute("uv");
    return g;
  };
  // top: shirt and sleeves, tinted per person (instance colour)
  const torso = new THREE.CylinderGeometry(0.2, 0.16, 0.56, 9);
  torso.scale(1, 1, 0.62);
  torso.translate(0, 1.2, 0);
  const slL = new THREE.CapsuleGeometry(0.058, 0.4, 3, 6);
  slL.translate(-0.245, 1.17, 0);
  const slR = slL.clone();
  slR.translate(0.49, 0, 0);
  const top = mergeGeometries([torso, slL, slR].map((g) => (g.deleteAttribute("uv"), g)));
  // base: head, hair, hands, legs, shoes, with fixed colours
  const skin = 0xc99674;
  const head = paint(new THREE.SphereGeometry(0.11, 10, 8), skin);
  head.scale(0.92, 1.08, 1);
  head.translate(0, 1.62, 0);
  const neck = paint(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 6), skin);
  neck.translate(0, 1.5, 0);
  const hair = paint(new THREE.SphereGeometry(0.118, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), 0x2a221c);
  hair.translate(0, 1.64, 0.01);
  const handL = paint(new THREE.SphereGeometry(0.05, 6, 5), skin);
  handL.translate(-0.25, 0.9, 0);
  const handR = handL.clone();
  handR.translate(0.5, 0, 0);
  const legL = paint(new THREE.CapsuleGeometry(0.072, 0.74, 3, 7), 0x2c3446);
  legL.translate(-0.09, 0.5, 0);
  const legR = legL.clone();
  legR.translate(0.18, 0, 0);
  const shoeL = paint(new THREE.BoxGeometry(0.1, 0.08, 0.24), 0x1c1d20);
  shoeL.translate(-0.09, 0.04, -0.04);
  const shoeR = shoeL.clone();
  shoeR.translate(0.18, 0, 0);
  const base = mergeGeometries([head, neck, hair, handL, handR, legL, legR, shoeL, shoeR]);
  return { top, base };
}

function hueShiftMaterial(mat) {
  mat.userData.hue = { value: 0 };
  mat.userData.bri = { value: 1 };
  mat.userData.sat = { value: 1 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uHue = mat.userData.hue;
    sh.uniforms.uBri = mat.userData.bri;
    sh.uniforms.uSat = mat.userData.sat;
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uHue;
uniform float uBri;
uniform float uSat;
vec3 pedHue(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}`
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
vec3 pedC = max(pedHue(diffuseColor.rgb, uHue), 0.0);
pedC = mix(vec3(dot(pedC, vec3(0.2126, 0.7152, 0.0722))), pedC, uSat);
diffuseColor.rgb = pedC * uBri;`
      );
  };
  mat.customProgramCacheKey = () => "ped-garment-hue";
  return mat;
}

// Ropa creíble: el tono original, grises, negros, marrones o un leve corrimiento.
// Un giro de matiz libre volvía la ropa azul en fucsia o verde chillón.
function garmentLook() {
  const r = Math.random();
  if (r < 0.3) return { hue: 0, sat: 0.85 + Math.random() * 0.15, bri: 0.8 + Math.random() * 0.3 };
  if (r < 0.55) return { hue: 0, sat: 0.05, bri: 0.35 + Math.random() * 0.75 };
  if (r < 0.75) return { hue: (Math.random() - 0.5) * 0.7, sat: 0.6 + Math.random() * 0.3, bri: 0.7 + Math.random() * 0.35 };
  if (r < 0.9) return { hue: Math.PI * (0.92 + Math.random() * 0.16), sat: 0.35 + Math.random() * 0.2, bri: 0.6 + Math.random() * 0.3 };
  return { hue: 0, sat: 0.25, bri: 0.25 + Math.random() * 0.15 };
}

export class PeopleManager {
  constructor(scene, world, graph, opts = {}) {
    this.scene = scene;
    this.world = world;
    this.graph = graph;
    this.camera = opts.camera || null;
    this.list = [];
    this.quality = "high";
    this.maxPeds = PED_COUNTS.high;
    this.maxNear = NEAR_SLOTS.high;
    this.range = PED_RANGE.high;
    this.kit = null;
    this.slots = [[], [], []];
    this.assignTimer = 0;
    this.frustum = new THREE.Frustum();
    this.projM = new THREE.Matrix4();

    const { top, base } = lowPolyGeometries();
    const CAP = PED_COUNTS.high;
    this.farTop = new THREE.InstancedMesh(top, new THREE.MeshStandardMaterial({ roughness: 0.85 }), CAP);
    this.farBase = new THREE.InstancedMesh(base, new THREE.MeshStandardMaterial({ roughness: 0.75, vertexColors: true }), CAP);
    this.farTop.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
    this.farBase.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
    const blobTex = opts.contactShadowTex || null;
    this.blobs = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.85, 0.85).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: blobTex, color: blobTex ? 0xffffff : 0x000000, transparent: true, opacity: blobTex ? 0.75 : 0.25, depthWrite: false }),
      CAP
    );
    for (const m of [this.farTop, this.farBase, this.blobs]) {
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
    }
    this.farTop.castShadow = true;
    this.blobs.renderOrder = 1;

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._e = new THREE.Euler(0, 0, 0, "YXZ");

    this.ready = this.loadKit().catch((err) => console.warn("Peatones realistas no cargaron:", err));
  }

  async loadKit() {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const [walkGltf, ...bodies] = await Promise.all([loader.loadAsync(WALK_URL), ...BODIES.map((b) => loader.loadAsync(b.url))]);
    let walkSrc = walkGltf.animations.find((a) => a.name === "Walk_Loop") || walkGltf.animations[0];
    let ualHip = 1;
    walkGltf.scene.traverse((o) => {
      if (o.name === "pelvis") ualHip = o.position.length() || 1;
    });
    this.kit = bodies.map((g, i) => {
      let pelvis = null;
      g.scene.traverse((o) => {
        if (o.isBone && o.name === "pelvis") pelvis = o;
        if (o.isMesh) {
          o.castShadow = /^(body|garment)/.test(o.name);
          o.receiveShadow = false;
          o.frustumCulled = false;
          if (o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = 0.8;
        }
      });
      const hip = pelvis ? pelvis.position.length() : 1;
      return {
        scene: g.scene,
        walk: fitClip(walkSrc, hip / ualHip),
        scale: BODIES[i].pelvis / hip,
      };
    });
  }

  setQuality(key) {
    this.quality = key;
    this.maxPeds = PED_COUNTS[key] || PED_COUNTS.medium;
    this.maxNear = NEAR_SLOTS[key] || NEAR_SLOTS.medium;
    this.range = PED_RANGE[key] || PED_RANGE.medium;
    while (this.list.length > this.maxPeds) this.release(this.list.pop());
  }

  makeSlot(bodyIdx) {
    const k = this.kit[bodyIdx];
    const model = cloneSkinned(k.scene);
    model.rotation.y = Math.PI; // the export faces +Z, the game's forward is -Z
    const mats = { garment: null, hair: null, body: null };
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      if (/^garment_(?!shoes)/.test(o.name)) mats.garment = hueShiftMaterial(o.material);
      else if (o.name === "hair") mats.hair = o.material;
      else if (o.name === "body") mats.body = o.material;
    });
    const root = new THREE.Group();
    root.rotation.order = "YXZ";
    root.add(model);
    root.visible = false;
    this.scene.add(root);
    const mixer = new THREE.AnimationMixer(model);
    const action = mixer.clipAction(k.walk);
    action.play();
    const slot = {
      root,
      mixer,
      action,
      mats,
      baseBody: mats.body ? mats.body.color.clone() : null,
      baseHair: mats.hair ? mats.hair.color.clone() : null,
      scale: k.scale,
      ped: null,
    };
    this.slots[bodyIdx].push(slot);
    return slot;
  }

  applyLook(slot, p) {
    const L = p.look;
    if (slot.mats.garment) {
      slot.mats.garment.userData.hue.value = L.hue;
      slot.mats.garment.userData.bri.value = L.bri;
      slot.mats.garment.userData.sat.value = L.sat;
    }
    if (slot.mats.body && slot.baseBody) slot.mats.body.color.copy(slot.baseBody).multiply(L.skin);
    if (slot.mats.hair && slot.baseHair) slot.mats.hair.color.copy(slot.baseHair).multiply(L.hair);
    const s = slot.scale * L.scale;
    slot.root.scale.set(s, s, s);
    slot.action.time = Math.random() * slot.action.getClip().duration;
  }

  dropSlot(p) {
    if (p.slot) {
      p.slot.root.visible = false;
      p.slot.ped = null;
      p.slot = null;
    }
  }

  release(p) {
    this.dropSlot(p);
    p.active = false;
  }

  newPed() {
    const body = Math.floor(Math.random() * 3);
    const shirt = new THREE.Color(SHIRTS[Math.floor(Math.random() * SHIRTS.length)]);
    const sk = SKIN[Math.floor(Math.random() * SKIN.length)];
    const hr = HAIR[Math.floor(Math.random() * HAIR.length)];
    return {
      active: false,
      body,
      look: {
        ...garmentLook(),
        skin: new THREE.Color(sk[0], sk[1], sk[2]),
        hair: new THREE.Color(hr[0], hr[1], hr[2]),
        scale: 0.94 + Math.random() * 0.1,
        shirt,
        tone: 0.8 + Math.random() * 0.35,
      },
      speed: 1.15 + Math.random() * 0.45,
      walkSpeed: 0,
      edge: null,
      side: 1,
      next: null,
      nextSide: 1,
      cx: 0,
      cz: 0,
      wps: [],
      x: 0,
      z: 0,
      y: 0,
      yaw: 0,
      phase: Math.random() * 6,
      state: "walk",
      timer: 0,
      tilt: 0,
      fx: 0,
      fz: 0,
      slot: null,
    };
  }

  // sidewalk line of half-edge e on side s (+1: right of travel)
  offsetOf(e) {
    return e.halfW + e.sidewalk * 0.5;
  }

  planCorner(p) {
    const e = p.edge;
    const N = e.to;
    let cands = N.out.filter((o) => o !== e.rev);
    let e2;
    if (!cands.length) e2 = e.rev;
    else {
      // mostly keep going roughly straight, sometimes turn
      let total = 0;
      const ws = cands.map((o) => {
        const w = 0.35 + Math.max(0, o.dx * e.dx + o.dz * e.dz) * 1.4;
        total += w;
        return w;
      });
      let r = Math.random() * total;
      e2 = cands[cands.length - 1];
      for (let i = 0; i < cands.length; i++) {
        r -= ws[i];
        if (r <= 0) {
          e2 = cands[i];
          break;
        }
      }
    }
    const o1 = this.offsetOf(e);
    const o2 = this.offsetOf(e2);
    const s1 = p.side;
    let s2;
    if (e2 === e.rev) s2 = -s1; // dead end: turn round on the same sidewalk
    else s2 = Math.random() < 0.7 ? s1 : -s1;
    // point at the node on the sidewalk line of e (side sa)
    const endOf = (sa) => [N.x - e.dz * o1 * sa, N.z + e.dx * o1 * sa];
    // corner where the sidewalk line of e (side sa) meets that of e2 (side sb)
    const corner = (sa, sb) => {
      const p1x = N.x - e.dz * o1 * sa;
      const p1z = N.z + e.dx * o1 * sa;
      const p2x = N.x - e2.dz * o2 * sb;
      const p2z = N.z + e2.dx * o2 * sb;
      const cross = e.dx * e2.dz - e.dz * e2.dx;
      if (Math.abs(cross) < 0.25) {
        // nearly straight on: fine when both lines are the same sidewalk
        const same = Math.hypot(p1x - p2x, p1z - p2z) < 2.5;
        return same ? [p1x, p1z] : null;
      }
      const t = ((p2x - p1x) * e2.dz - (p2z - p1z) * e2.dx) / cross;
      const cx = p1x + t * e.dx;
      const cz = p1z + t * e.dz;
      if (Math.hypot(cx - N.x, cz - N.z) > Math.max(12, (o1 + o2) * 1.6)) return null;
      return [cx, cz];
    };
    const wps = [];
    if (e2 === e.rev) wps.push(endOf(s1));
    else {
      let c = corner(s1, s2);
      if (c) wps.push(c);
      else if (s2 === s1) {
        // the two lines do not meet nearby: walk to the end of this one, then step onto the next
        wps.push(endOf(s1), [N.x - e2.dz * o2 * s2, N.z + e2.dx * o2 * s2]);
      } else {
        // cross this street on its zebra, then carry on along the far sidewalk
        const back = N.arms >= 3 ? Math.min(N.R + 2.1, e.len * 0.5) : Math.min(3, e.len * 0.5);
        const zx = N.x - e.dx * back;
        const zz = N.z - e.dz * back;
        wps.push([zx - e.dz * o1 * s1, zz + e.dx * o1 * s1], [zx + e.dz * o1 * s1, zz - e.dx * o1 * s1]);
        c = corner(-s1, s2);
        wps.push(c || endOf(-s1));
        if (!c) wps.push([N.x - e2.dz * o2 * s2, N.z + e2.dx * o2 * s2]);
      }
    }
    p.next = e2;
    p.nextSide = s2;
    p.wps = wps;
    p.cx = wps[0][0];
    p.cz = wps[0][1];
  }

  spawn(p, px, pz, minR, maxR) {
    const cam = this.camera;
    let fx = 0;
    let fz = 0;
    if (cam) {
      cam.getWorldDirection(this._v);
      fx = this._v.x;
      fz = this._v.z;
    }
    const e = this.graph.randomEdgeNear(px, pz, minR, maxR, (e) => e.len > 8 && this.world.getHeightAt(e.from.x, e.from.z) < 54);
    if (!e) return false;
    const s = e.len * Math.random();
    const side = Math.random() < 0.5 ? 1 : -1;
    const off = this.offsetOf(e);
    const x = e.from.x + e.dx * s - e.dz * off * side;
    const z = e.from.z + e.dz * s + e.dx * off * side;
    const d = Math.hypot(x - px, z - pz);
    if (d < minR * 0.8) return false;
    if (d < 55 && (x - px) * fx + (z - pz) * fz > 0) return false; // close ones appear behind the camera
    p.edge = e;
    p.side = side;
    p.x = x;
    p.z = z;
    p.yaw = Math.atan2(-e.dx, -e.dz);
    p.state = "walk";
    p.tilt = 0;
    p.walkSpeed = p.speed;
    p.active = true;
    this.planCorner(p);
    return true;
  }

  update(dt, px, pz, playerCar, inCar, vehicles) {
    // keep the crowd at its size
    let budget = this.list.length === 0 ? this.maxPeds : 3;
    while (budget-- > 0 && this.list.length < this.maxPeds) {
      const p = this.newPed();
      if (this.spawn(p, px, pz, this.list.length === 0 ? 8 : 30, this.range)) this.list.push(p);
    }

    const carSpeed = Math.hypot(playerCar.vx || 0, playerCar.vz || 0);
    const cfx = carSpeed > 0.1 ? playerCar.vx / carSpeed : 0;
    const cfz = carSpeed > 0.1 ? playerCar.vz / carSpeed : 0;

    for (const p of this.list) {
      if (!p.active) {
        if (!this.spawn(p, px, pz, 30, this.range)) continue;
      }
      const dp = Math.hypot(p.x - px, p.z - pz);
      if (dp > this.range + 30) {
        if (p.slot) this.release(p);
        if (!this.spawn(p, px, pz, 30, this.range)) p.active = false;
        continue;
      }

      // react to the player's car
      if (inCar && carSpeed > 3 && p.state !== "down") {
        const rx = p.x - playerCar.x;
        const rz = p.z - playerCar.z;
        const ahead = rx * cfx + rz * cfz;
        const lat = rx * cfz - rz * cfx;
        if (Math.hypot(rx, rz) < 1.6 && carSpeed > 5) {
          p.state = "down";
          p.timer = 4.5;
          p.yaw = Math.atan2(rx, rz); // face the car, fall backward
          playerCar.vx *= 0.9;
          playerCar.vz *= 0.9;
        } else if (p.state === "walk" && ahead > -2 && ahead < 14 && Math.abs(lat) < 3.2) {
          const sgn = lat >= 0 ? 1 : -1;
          p.state = "flee";
          p.timer = 1.1;
          p.fx = cfz * sgn;
          p.fz = -cfx * sgn;
        }
      } else if (!inCar && dp < 0.75 && p.state === "walk") {
        // step round the player on foot
        const k = (0.75 - dp) / Math.max(0.1, dp);
        p.x += (p.x - px) * k;
        p.z += (p.z - pz) * k;
      }

      let moveX = 0;
      let moveZ = 0;
      if (p.state === "down") {
        p.timer -= dt;
        p.tilt = p.timer > 1 ? Math.min(1, p.tilt + dt * 4) : Math.max(0, p.tilt - dt * 2);
        p.walkSpeed = 0;
        if (p.timer <= 0) {
          p.state = "walk";
          p.tilt = 0;
        }
      } else if (p.state === "flee") {
        p.timer -= dt;
        p.walkSpeed = 4.2;
        moveX = p.fx * 4.2 * dt;
        moveZ = p.fz * 4.2 * dt;
        if (p.timer <= 0) p.state = "walk";
      } else {
        const dx = p.cx - p.x;
        const dz = p.cz - p.z;
        const d = Math.hypot(dx, dz);
        const step = p.speed * dt;
        p.walkSpeed += (p.speed - p.walkSpeed) * Math.min(1, dt * 3);
        if (d <= step + 0.05) {
          p.x = p.cx;
          p.z = p.cz;
          p.wps.shift();
          if (p.wps.length) {
            p.cx = p.wps[0][0];
            p.cz = p.wps[0][1];
          } else {
            p.edge = p.next;
            p.side = p.nextSide;
            this.planCorner(p);
          }
        } else {
          moveX = (dx / d) * step;
          moveZ = (dz / d) * step;
        }
      }
      p.x += moveX;
      p.z += moveZ;
      if (moveX * moveX + moveZ * moveZ > 1e-7) {
        const want = Math.atan2(-moveX, -moveZ);
        let dd = want - p.yaw;
        dd = Math.atan2(Math.sin(dd), Math.cos(dd));
        p.yaw += dd * Math.min(1, dt * 8);
      }
      const walkH = this.world.getWalkHeightAt || this.world.getHeightAt;
      p.y = walkH(p.x, p.z);
      p.phase += dt * p.walkSpeed * 5.2;
      p.dist = dp;
    }

    this.assignTimer -= dt;
    if (this.kit && this.assignTimer <= 0) {
      this.assignTimer = 0.25;
      this.assignSlots();
    }
    this.draw(dt);
  }

  assignSlots() {
    const cands = this.list.filter((p) => p.active && p.dist < NEAR_DIST + (p.slot ? 6 : 0));
    cands.sort((a, b) => a.dist - (a.slot ? 6 : 0) - (b.dist - (b.slot ? 6 : 0)));
    const want = new Set(cands.slice(0, this.maxNear));
    for (const p of this.list) if (p.slot && !want.has(p)) this.dropSlot(p);
    for (const p of want) {
      if (p.slot) continue;
      const pool = this.slots[p.body];
      let slot = pool.find((s) => !s.ped);
      if (!slot && pool.length < this.maxNear) slot = this.makeSlot(p.body);
      if (!slot) continue;
      slot.ped = p;
      p.slot = slot;
      this.applyLook(slot, p);
      slot.root.visible = true;
    }
  }

  draw(dt) {
    const cam = this.camera;
    if (cam) {
      this.projM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projM);
    }
    const sphere = this._sphere || (this._sphere = new THREE.Sphere(new THREE.Vector3(), 1.8));
    let fi = 0;
    let bi = 0;
    const m = this._m;
    const q = this._q;
    const v = this._v;
    const s = this._s;
    const e = this._e;
    for (const p of this.list) {
      if (!p.active) continue;
      e.set(p.tilt * 1.45, p.yaw, 0, "YXZ");
      q.setFromEuler(e);
      if (p.dist < 60) {
        m.compose(v.set(p.x, p.y + 0.02, p.z), this._q.identity(), s.set(1, 1, 1));
        this.blobs.setMatrixAt(bi++, m);
        q.setFromEuler(e);
      }
      if (p.slot) {
        const r = p.slot.root;
        r.position.set(p.x, p.y, p.z);
        r.rotation.set(p.tilt * 1.45, p.yaw, 0, "YXZ");
        sphere.center.set(p.x, p.y + 0.9, p.z);
        const vis = !cam || this.frustum.intersectsSphere(sphere);
        r.visible = vis;
        if (vis) {
          p.slot.action.timeScale = p.state === "down" ? 0 : Math.max(0.5, p.walkSpeed / WALK_NATURAL_SPEED);
          p.slot.mixer.update(dt);
        }
        continue;
      }
      const bob = p.state === "down" ? 0 : Math.abs(Math.sin(p.phase)) * 0.035;
      m.compose(v.set(p.x, p.y + bob, p.z), q, s.set(p.look.scale, p.look.scale, p.look.scale));
      this.farTop.setMatrixAt(fi, m);
      this.farBase.setMatrixAt(fi, m);
      this.farTop.instanceColor.setXYZ(fi, p.look.shirt.r, p.look.shirt.g, p.look.shirt.b);
      const t = p.look.tone;
      this.farBase.instanceColor.setXYZ(fi, t, t * 0.97, t * 0.95);
      fi++;
    }
    this.farTop.count = fi;
    this.farBase.count = fi;
    this.blobs.count = bi;
    this.farTop.instanceMatrix.needsUpdate = true;
    this.farBase.instanceMatrix.needsUpdate = true;
    this.farTop.instanceColor.needsUpdate = true;
    this.farBase.instanceColor.needsUpdate = true;
    this.blobs.instanceMatrix.needsUpdate = true;
  }
}
