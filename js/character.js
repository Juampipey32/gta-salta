import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";

// Realistic player: MakeHuman body (CC0) exported by Dramatis, animated with the
// Walk_Loop clip of Quaternius' Universal Animation Library (CC0). See assets/models/CREDITS.md.
const MODEL_URL = new URL("../assets/models/hombre.glb", import.meta.url).href;
const WALK_URL = new URL("../assets/models/caminar.glb", import.meta.url).href;
const WALK_NATURAL_SPEED = 1.45; // m/s the walk clip covers at timeScale 1

let sharedLoader = null;
function getLoader() {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

// Keep only rotations, plus the pelvis height scaled to this body, so the clip
// fits a skeleton whose bones have other lengths than UAL's mannequin.
export function fitClip(clip, hipScale) {
  const tracks = [];
  for (const t of clip.tracks) {
    const [node, prop] = t.name.split(".");
    if (prop === "quaternion") tracks.push(t.clone());
    else if (prop === "position" && node === "pelvis") {
      // UAL's root is turned -90° on X, so the pelvis' height is its local z.
      // Scale the whole hip path to this body; the loop already walks in place.
      const tr = t.clone();
      const v = tr.values;
      for (let i = 0; i < v.length; i++) v[i] *= hipScale;
      tracks.push(tr);
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

// One frozen pose of a clip at time t, as a one-key clip.
const IDLE_PHASE = 0.0;
function poseClip(clip, t, name) {
  const tracks = clip.tracks.map((tr) => {
    const v = tr.createInterpolant().evaluate(t).slice();
    return new tr.constructor(tr.name, [0], Array.from(v));
  });
  return new THREE.AnimationClip(name, 0, tracks);
}

// A "jog" made from the walk: same timing, limbs swing further (slerp past the mean pose).
const SWING_BONES = /^(thigh|calf|foot|upperarm|lowerarm)_/;
function exaggerateClip(clip, amount, name) {
  const out = clip.clone();
  out.name = name;
  const qMean = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  for (const t of out.tracks) {
    const [node, prop] = t.name.split(".");
    if (prop !== "quaternion" || !SWING_BONES.test(node)) continue;
    const v = t.values;
    const n = v.length / 4;
    let x = 0, y = 0, z = 0, w = 0;
    const ref = new THREE.Quaternion(v[0], v[1], v[2], v[3]);
    for (let i = 0; i < n; i++) {
      q.fromArray(v, i * 4);
      const s = q.dot(ref) < 0 ? -1 : 1;
      x += q.x * s; y += q.y * s; z += q.z * s; w += q.w * s;
    }
    qMean.set(x, y, z, w).normalize();
    for (let i = 0; i < n; i++) {
      q.fromArray(v, i * 4);
      const m = qMean.clone();
      m.slerp(q, amount);
      m.toArray(v, i * 4);
    }
  }
  return out;
}

// Short salt-and-pepper beard, like the reference photo: a thin skinned layer over the
// jaw, chin and upper lip of the body mesh, following the same bones. Its tone is a
// grey stubble shadow, a little uneven from vertex to vertex.
// How much beard a point gets, in the model's space (x right, y up, z forward), 0..1.
function beardWeight(x, y, z) {
  const ax = Math.abs(x);
  const back = -z; // distance behind the face plane, negative in front
  const lower = y - (1.49 + 0.6 * Math.max(0, back + 0.075)); // under the jaw, only toward the front of the neck
  const ear = -0.035 - back; // stops in front of the ears
  const near = THREE.MathUtils.clamp((back + 0.095) / 0.025, 0, 1);
  const top = THREE.MathUtils.lerp(1.569 + 0.3 * Math.max(0, ax - 0.022), 1.628, near) - y; // cheek line, sideburns
  let lips = 1;
  if (back < -0.135) {
    const e = (ax / 0.026) ** 2 + ((y - 1.556) / 0.0105) ** 2;
    lips = (Math.sqrt(e) - 1) * 0.01;
  }
  return THREE.MathUtils.clamp(Math.min(lower, ear, top, lips) / 0.007, 0, 1);
}

// The hair sits close to the head and reads grey, like the photo: pull it in a little
// toward the middle of the skull and cool its colour.
function trimHair(model) {
  let hair = null;
  model.traverse((o) => { if (o.isSkinnedMesh && o.name === "hair") hair = o; });
  if (!hair) return;
  model.updateMatrixWorld(true);
  const toModel = model.matrixWorld.clone().invert().multiply(hair.matrixWorld);
  const back = toModel.clone().invert();
  const pos = hair.geometry.attributes.position;
  const P = new Float32Array(pos.count * 3);
  const c = new THREE.Vector3(0, 1.62, 0.055);
  const v = new THREE.Vector3(), r = new THREE.Vector3(), o = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    o.fromBufferAttribute(pos, i);
    v.copy(o);
    hair.applyBoneTransform(i, v);
    v.applyMatrix4(toModel);
    r.set(c.x + (v.x - c.x) * 0.94, c.y + (v.y - c.y) * 0.97, c.z + (v.z - c.z) * 0.95);
    // move the bind-space vertex by the same amount (the head bones are not rotated at rest)
    r.applyMatrix4(back);
    v.applyMatrix4(back);
    P[i * 3] = o.x + (r.x - v.x); P[i * 3 + 1] = o.y + (r.y - v.y); P[i * 3 + 2] = o.z + (r.z - v.z);
  }
  hair.geometry.setAttribute("position", new THREE.BufferAttribute(P, 3));
  hair.geometry.computeBoundingSphere();
  if (hair.material && hair.material.color) hair.material.color.setRGB(0.84, 0.86, 0.9);
}

function addStubble(model) {
  let body = null;
  model.traverse((o) => { if (o.isSkinnedMesh && o.name === "body") body = o; });
  if (!body) return null;
  model.updateMatrixWorld(true);
  const toModel = model.matrixWorld.clone().invert().multiply(body.matrixWorld);
  const geo = body.geometry;
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const n = pos.count;
  const w = new Float32Array(n);
  const mp = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i);
    body.applyBoneTransform(i, v);
    v.applyMatrix4(toModel);
    mp[i * 3] = v.x; mp[i * 3 + 1] = v.y; mp[i * 3 + 2] = v.z;
    w[i] = v.y > 1.45 ? beardWeight(v.x, v.y, v.z) : 0;
  }
  const idx = geo.index ? geo.index.array : Array.from({ length: n }, (_, i) => i);
  const keep = [];
  for (let f = 0; f < idx.length; f += 3) {
    const a = idx[f], b = idx[f + 1], c = idx[f + 2];
    if (w[a] + w[b] + w[c] > 0) keep.push(a, b, c);
  }
  if (!keep.length) return null;
  const map = new Map();
  const order = [];
  for (const i of keep) if (!map.has(i)) { map.set(i, order.length); order.push(i); }
  const m = order.length;
  const P = new Float32Array(m * 3), N = new Float32Array(m * 3), UV = new Float32Array(m * 2), C = new Float32Array(m * 4);
  const SI = new Uint16Array(m * 4), SW = new Float32Array(m * 4);
  const scale = new THREE.Vector3().setFromMatrixScale(toModel).x || 1;
  const lift = 0.0011 / scale; // a hair above the skin, in the body's own units
  const nv = new THREE.Vector3();
  order.forEach((i, k) => {
    v.fromBufferAttribute(pos, i);
    nv.fromBufferAttribute(nor, i).normalize();
    P[k * 3] = v.x + nv.x * lift; P[k * 3 + 1] = v.y + nv.y * lift; P[k * 3 + 2] = v.z + nv.z * lift;
    N[k * 3] = nv.x; N[k * 3 + 1] = nv.y; N[k * 3 + 2] = nv.z;
    const x = mp[i * 3], y = mp[i * 3 + 1], z = mp[i * 3 + 2];
    UV[k * 2] = (Math.atan2(x, z) * 0.09) / 0.05;
    UV[k * 2 + 1] = y / 0.05;
    C[k * 4] = C[k * 4 + 1] = C[k * 4 + 2] = 1;
    const h = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
    C[k * 4 + 3] = w[i] * (0.55 + 0.25 * h);
    SI[k * 4] = si.getX(i); SI[k * 4 + 1] = si.getY(i); SI[k * 4 + 2] = si.getZ(i); SI[k * 4 + 3] = si.getW(i);
    SW[k * 4] = sw.getX(i); SW[k * 4 + 1] = sw.getY(i); SW[k * 4 + 2] = sw.getZ(i); SW[k * 4 + 3] = sw.getW(i);
  });
  const g2 = new THREE.BufferGeometry();
  g2.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g2.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  g2.setAttribute("uv", new THREE.BufferAttribute(UV, 2));
  g2.setAttribute("color", new THREE.BufferAttribute(C, 4));
  g2.setAttribute("skinIndex", new THREE.BufferAttribute(SI, 4));
  g2.setAttribute("skinWeight", new THREE.BufferAttribute(SW, 4));
  g2.setIndex(keep.map((i) => map.get(i)));
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#8c8680"),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    roughness: 0.92,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  mat.name = "barba";
  const beard = new THREE.SkinnedMesh(g2, mat);
  beard.name = "barba";
  beard.position.copy(body.position);
  beard.quaternion.copy(body.quaternion);
  beard.scale.copy(body.scale);
  beard.frustumCulled = false;
  beard.renderOrder = 2;
  body.parent.add(beard);
  beard.bind(body.skeleton, body.bindMatrix);
  return beard;
}

function makeFeetShadow() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, "rgba(0,0,0,0.65)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createPlayerCharacter() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.9),
    new THREE.MeshBasicMaterial({ map: makeFeetShadow(), transparent: true, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xdba780, roughness: 0.62 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x181d29, roughness: 0.52, metalness: 0.16 });
  const teeMat = new THREE.MeshStandardMaterial({ color: 0xedf0f5, roughness: 0.78 });
  const jeansMat = new THREE.MeshStandardMaterial({ color: 0x223552, roughness: 0.82 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf4f6fa, roughness: 0.45 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.8 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x151311, roughness: 0.78 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x090c12, roughness: 0.08, metalness: 0.7, clearcoat: 1.0 });

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.165, 0.52, 12), jacketMat);
  chest.scale.set(1.12, 1, 0.68);
  chest.position.y = 1.15;
  chest.castShadow = true;
  body.add(chest);

  const teeFront = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.44, 0.15), teeMat);
  teeFront.position.set(0, 1.14, -0.07);
  body.add(teeFront);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.032, 8, 14), jacketMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.42;
  body.add(collar);

  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.165, 0.18, 12), jeansMat);
  pelvis.scale.set(1.1, 1, 0.72);
  pelvis.position.y = 0.84;
  body.add(pelvis);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.12, 10), skinMat);
  neck.position.y = 1.45;
  body.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.59, 0);
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 14), skinMat);
  cranium.scale.set(0.92, 1.08, 0.96);
  cranium.castShadow = true;
  const hairTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.132, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hairTop.scale.set(0.95, 1.06, 1.0);
  hairTop.position.set(0, 0.018, 0.01);
  const lensL = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.048, 0.025), glassMat);
  lensL.position.set(-0.048, 0.01, -0.115);
  const lensR = lensL.clone();
  lensR.position.x = 0.048;
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, 0.02), glassMat);
  bridge.position.set(0, 0.022, -0.115);
  headGroup.add(cranium, hairTop, lensL, lensR, bridge);
  body.add(headGroup);

  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.255, 1.36, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.22, 6, 10), jacketMat);
    upper.position.y = -0.14;
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.20, 6, 10), jacketMat);
    fore.position.y = -0.12;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), skinMat);
    hand.position.y = -0.26;
    elbow.add(fore, hand);
    shoulder.add(elbow);
    return { shoulder, elbow };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);
  body.add(armL.shoulder, armR.shoulder);

  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.10, 0.78, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.28, 6, 10), jeansMat);
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.37;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.27, 6, 10), jeansMat);
    shin.position.y = -0.17;
    shin.castShadow = true;

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.085, 0.23), shoeMat);
    shoe.position.set(0, -0.35, -0.035);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.028, 0.24), soleMat);
    sole.position.set(0, -0.39, -0.035);
    knee.add(shin, shoe, sole);
    hip.add(knee);
    return { hip, knee };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  body.add(legL.hip, legR.hip);

  let walkPhase = 0;
  let real = null; // set once the realistic model has loaded

  async function loadRealistic() {
    const loader = getLoader();
    const [charGltf, walkGltf] = await Promise.all([loader.loadAsync(MODEL_URL), loader.loadAsync(WALK_URL)]);
    const model = charGltf.scene;
    model.rotation.y = Math.PI; // export faces +Z, the game's forward is -Z
    let pelvis = null;
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false; // skinned bounds don't follow the animation
        const m = o.material;
        if (m && m.isMeshStandardMaterial) {
          if (/body/.test(o.name)) {
            m.roughness = 0.55;
            m.color.set("#d2ac96"); // warmer, a little tanned, like the photo
          }
          m.envMapIntensity = 0.8;
        }
      }
      if (o.isBone && o.name === "pelvis") pelvis = o;
    });

    // Scale the clip's hip motion to this body's hip height
    let walkSrc = walkGltf.animations.find((a) => a.name === "Walk_Loop") || walkGltf.animations[0];
    let ualHip = 1;
    walkGltf.scene.traverse((o) => { if (o.name === "pelvis") ualHip = o.position.length() || 1; });
    const hipScale = pelvis ? pelvis.position.length() / ualHip : 1;
    const walk = fitClip(walkSrc, hipScale);
    const jog = exaggerateClip(walk, 1.45, "Jog");

    const mixer = new THREE.AnimationMixer(model);
    // Idle: the two foot-contact poses of the walk blended half and half, so the
    // legs come together and the arms hang. A slow breath rides on top.
    const idleA = poseClip(walk, IDLE_PHASE * walk.duration, "IdleA");
    const idleB = poseClip(walk, (IDLE_PHASE + 0.5) * walk.duration, "IdleB");
    const actions = {
      walk: mixer.clipAction(walk),
      jog: mixer.clipAction(jog),
      idleA: mixer.clipAction(idleA),
      idleB: mixer.clipAction(idleB),
    };
    for (const a of Object.values(actions)) {
      a.play();
      a.setEffectiveWeight(0);
    }
    actions.jog.syncWith(actions.walk);

    let spine = null;
    model.traverse((o) => { if (o.isBone && o.name === "spine_03") spine = o; });

    trimHair(model);
    addStubble(model);

    body.visible = false;
    root.add(model);
    real = { model, mixer, actions, spine, w: { idle: 1, walk: 0, jog: 0 }, breath: 0 };
  }

  function updateRealistic(dt, speed, isGrounded, running) {
    const r = real;
    const moving = speed > 0.25;
    const target = { idle: moving ? 0 : 1, walk: moving && !running ? 1 : 0, jog: moving && running ? 1 : 0 };
    const k = 1 - Math.exp(-dt * 9);
    for (const key of ["idle", "walk", "jog"]) r.w[key] += (target[key] - r.w[key]) * k;
    r.actions.idleA.setEffectiveWeight(r.w.idle * 0.5);
    r.actions.idleB.setEffectiveWeight(r.w.idle * 0.5);
    r.actions.walk.setEffectiveWeight(r.w.walk);
    r.actions.jog.setEffectiveWeight(r.w.jog);
    // Match the stride to the ground speed (the walk clip covers ~1.45 m/s)
    const scale = moving ? THREE.MathUtils.clamp(speed / WALK_NATURAL_SPEED, 0.6, running ? 2.6 : 2.2) : 1;
    r.actions.walk.timeScale = isGrounded ? scale : 0.15;
    r.actions.jog.timeScale = isGrounded ? scale : 0.15;
    r.mixer.update(dt);
    // lean into a run, breathe when still (applied after the mixer)
    r.breath += dt;
    if (r.spine) r.spine.rotateX((running && moving ? 0.12 : 0.02) * (r.w.jog + r.w.walk * 0.3) + Math.sin(r.breath * 1.9) * 0.012 * r.w.idle);
  }

  return {
    group: root,
    loadRealistic,
    get isRealistic() {
      return !!real;
    },
    update(dt, speed, isGrounded, running) {
      if (real) {
        updateRealistic(dt, speed, isGrounded, running);
        return;
      }
      if (speed > 0.25) {
        const freq = running ? 11.8 : 7.6;
        walkPhase += dt * freq;
        const swing = Math.sin(walkPhase) * (running ? 0.78 : 0.48);

        legL.hip.rotation.x = swing;
        legR.hip.rotation.x = -swing;
        legL.knee.rotation.x = Math.max(0, -Math.cos(walkPhase) * (running ? 0.85 : 0.45));
        legR.knee.rotation.x = Math.max(0, Math.cos(walkPhase) * (running ? 0.85 : 0.45));

        armL.shoulder.rotation.x = -swing * 0.85;
        armR.shoulder.rotation.x = swing * 0.85;
        armL.elbow.rotation.x = -(running ? 0.72 : 0.28);
        armR.elbow.rotation.x = -(running ? 0.72 : 0.28);

        body.position.y = Math.abs(Math.cos(walkPhase)) * (running ? 0.065 : 0.032);
        body.rotation.x = running ? -0.1 : -0.03;
      } else {
        walkPhase += dt * 2.2;
        legL.hip.rotation.x *= 0.82;
        legR.hip.rotation.x *= 0.82;
        legL.knee.rotation.x *= 0.82;
        legR.knee.rotation.x *= 0.82;
        armL.shoulder.rotation.x *= 0.82;
        armR.shoulder.rotation.x *= 0.82;
        armL.elbow.rotation.x = -0.1;
        armR.elbow.rotation.x = -0.1;
        body.rotation.x *= 0.82;
        body.position.y = Math.sin(walkPhase) * 0.012;
      }

      if (!isGrounded) {
        armL.shoulder.rotation.x = -0.5;
        armR.shoulder.rotation.x = -0.5;
        legL.knee.rotation.x = 0.55;
        legR.knee.rotation.x = 0.25;
      }
    },
  };
}
