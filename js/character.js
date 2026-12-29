import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "../vendor/jsm/utils/SkeletonUtils.js";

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

// Clothes from the owner's photo: red football shirt with white collar and cuffs, navy shorts and
// red trainers. The model wears long sleeves and jeans: the cloth past the hem is dropped in the shader.
const SLEEVE_END = 0.365; // metres from the spine, with the arms out
const SHORTS_END = 0.545; // height of the hem, just over the knee
const CUT_GLSL = {
  head: "attribute vec2 aHem;\nvarying vec2 vHem;\n",
  set: "#include <begin_vertex>\nvHem = aHem;",
  drop: "#include <clipping_planes_fragment>\nif (vHem.x < 0.0) discard;",
};
function cutAtHem(mat, trim) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = CUT_GLSL.head + sh.vertexShader.replace("#include <begin_vertex>", CUT_GLSL.set);
    sh.fragmentShader = "varying vec2 vHem;\n" + sh.fragmentShader.replace("#include <clipping_planes_fragment>", CUT_GLSL.drop);
    if (!trim) return;
    // y: distance to the edge of collar and cuffs. Two white stripes with a red line between.
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      float edge = vHem.y;
      float white = max(1.0 - smoothstep(0.011, 0.013, edge), smoothstep(0.016, 0.018, edge) * (1.0 - smoothstep(0.023, 0.025, edge)));
      diffuseColor.rgb = edge < -0.5 ? vec3(0.007, 0.011, 0.03) : mix(diffuseColor.rgb, vec3(0.86), white);`
    );
  };
  mat.customProgramCacheKey = () => (trim ? "ropa-hem-trim" : "ropa-hem");
  return mat;
}

function paintKit() {
  const c = document.createElement("canvas");
  c.width = c.height = 1024;
  const x = c.getContext("2d");
  x.fillStyle = "#c4142a";
  x.fillRect(0, 0, 1024, 1024);
  // plain striped shield on the left of the chest
  const shield = () => {
    x.beginPath();
    x.moveTo(-26, -30);
    x.quadraticCurveTo(0, -22, 26, -30);
    x.quadraticCurveTo(32, 16, 0, 36);
    x.quadraticCurveTo(-32, 16, -26, -30);
    x.closePath();
  };
  x.save();
  x.translate(640, 150);
  shield();
  x.fillStyle = "#c4142a";
  x.fill();
  x.save();
  x.clip();
  x.rotate(-0.7);
  x.fillStyle = "#f2f2f2";
  x.fillRect(-60, -9, 120, 18);
  x.restore();
  shield();
  x.lineWidth = 4.5;
  x.strokeStyle = "#f2f2f2";
  x.stroke();
  x.restore();
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function paintTrainers(map) {
  const im = map.image;
  const c = document.createElement("canvas");
  c.width = im.width;
  c.height = im.height;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] < a[i + 2] * 1.35) continue; // the sole and the laces stay as they are
    const l = Math.min(1, ((a[i] + a[i + 1] + a[i + 2]) / 3 / 85) ** 1.2);
    const dark = l < 0.5; // tongue and lining
    a[i] = dark ? 22 : 214 * l;
    a[i + 1] = dark ? 22 : 30 * l;
    a[i + 2] = dark ? 25 : 38 * l;
  }
  x.putImageData(d, 0, 0);
  const t = map.clone();
  t.image = c;
  t.needsUpdate = true;
  return t;
}

// The body has no arms or legs under the clothes, only hands and ankles, so the bare limbs are
// lofted here. Each ring: position along the limb, centre and half-widths, in metres with the
// arms out. Arms run along x (centre y, z), legs along y (centre x, z).
const ARM_RINGS = [
  [0.2, 1.375, 0.015, 0.05, 0.053],
  [0.28, 1.377, 0.018, 0.045, 0.047],
  [0.35, 1.38, 0.021, 0.043, 0.044],
  [0.4, 1.381, 0.022, 0.039, 0.041],
  [0.44, 1.382, 0.022, 0.036, 0.039],
  [0.49, 1.383, 0.021, 0.039, 0.041],
  [0.54, 1.383, 0.02, 0.036, 0.039],
  [0.6, 1.383, 0.018, 0.027, 0.03],
  [0.64, 1.383, 0.0165, 0.0205, 0.0245],
  [0.668, 1.382, 0.0168, 0.018, 0.0235],
];
const LEG_RINGS = [
  [0.78, 0.097, 0.01, 0.066, 0.074],
  [0.65, 0.102, 0.005, 0.062, 0.068],
  [0.57, 0.107, -0.003, 0.055, 0.061],
  [0.51, 0.11, -0.009, 0.049, 0.053],
  [0.46, 0.112, -0.02, 0.047, 0.05],
  [0.4, 0.114, -0.033, 0.051, 0.055],
  [0.34, 0.114, -0.04, 0.048, 0.053],
  [0.28, 0.115, -0.046, 0.038, 0.043],
  [0.22, 0.118, -0.05, 0.0295, 0.0365],
  [0.168, 0.117, -0.052, 0.0215, 0.0335],
];
const LIMB_SIDES = 18;
const LIMB_STEPS = 4; // rings between two control rings

function addBareLimbs(model) {
  let body = null;
  model.traverse((o) => { if (o.isSkinnedMesh && o.name === "body") body = o; });
  if (!body) return;
  model.updateMatrixWorld(true);
  const bones = body.skeleton.bones;
  const at = (name) => bones.findIndex((b) => b.name === name);
  const P = [], SI = [], SW = [], index = [];
  const limb = (rings, side, isArm) => {
    const s = side === "l" ? 1 : -1;
    const upper = at((isArm ? "upperarm_" : "thigh_") + side);
    const lower = at((isArm ? "lowerarm_" : "calf_") + side);
    const path = new THREE.CatmullRomCurve3(rings.map((r) => new THREE.Vector3(r[0], r[1], r[2])));
    const size = new THREE.CatmullRomCurve3(rings.map((r) => new THREE.Vector3(r[0], r[3], r[4])));
    const c = new THREE.Vector3(), r = new THREE.Vector3();
    const n = (rings.length - 1) * LIMB_STEPS;
    const first = P.length / 3;
    for (let i = 0; i <= n; i++) {
      path.getPoint(i / n, c);
      size.getPoint(i / n, r);
      // how much the lower bone holds this ring
      const w = isArm ? THREE.MathUtils.smoothstep(c.x, 0.395, 0.485) : 1 - THREE.MathUtils.smoothstep(c.x, 0.455, 0.565);
      for (let k = 0; k < LIMB_SIDES; k++) {
        const a = (k / LIMB_SIDES) * Math.PI * 2;
        const u = c.y + Math.cos(a) * r.y, z = c.z + Math.sin(a) * r.z;
        if (isArm) P.push(c.x * s, u, z);
        else P.push(u * s, c.x, z);
        SI.push(upper, lower, 0, 0);
        SW.push(1 - w, w, 0, 0);
        if (i === n) continue;
        const q = first + i * LIMB_SIDES + k, q1 = first + i * LIMB_SIDES + ((k + 1) % LIMB_SIDES);
        if (s > 0) index.push(q, q1, q + LIMB_SIDES, q1, q1 + LIMB_SIDES, q + LIMB_SIDES);
        else index.push(q, q + LIMB_SIDES, q1, q1, q + LIMB_SIDES, q1 + LIMB_SIDES);
      }
    }
  };
  for (const side of ["l", "r"]) {
    limb(ARM_RINGS, side, true);
    limb(LEG_RINGS, side, false);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(SI, 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(SW, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  const mesh = new THREE.SkinnedMesh(g, body.material);
  mesh.name = "brazos-y-piernas";
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  model.add(mesh);
  mesh.updateMatrixWorld(true);
  // the rings are written in the model's own space: undo what the bones add at rest
  const b = at("pelvis");
  const rest = bones[b].matrixWorld.clone().multiply(body.skeleton.boneInverses[b]);
  mesh.bind(body.skeleton, rest.invert().multiply(model.matrixWorld));
}

function dressLikePhoto(model) {
  let cloth = null, shoes = null;
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    if (/casualsuit/.test(o.name)) cloth = o;
    if (/shoes/.test(o.name)) shoes = o;
  });
  if (shoes && shoes.material.map) shoes.material.map = paintTrainers(shoes.material.map);
  if (!cloth) return;
  model.updateMatrixWorld(true);
  const toModel = model.matrixWorld.clone().invert().multiply(cloth.matrixWorld);
  const scale = new THREE.Vector3().setFromMatrixScale(toModel).x || 1;
  const g = cloth.geometry;
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  const P = new Float32Array(pos.count * 3);
  const hem = new Float32Array(pos.count * 2);
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  const { smoothstep } = THREE.MathUtils;
  // one shared normal per point, so the two sides of a seam move together
  const key = (i) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  const seam = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    if (!seam.has(k)) seam.set(k, new THREE.Vector3());
    seam.get(k).add(n.fromBufferAttribute(nor, i).normalize());
  }
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ox = v.x, oy = v.y, oz = v.z;
    cloth.applyBoneTransform(i, v);
    v.applyMatrix4(toModel);
    const ax = Math.abs(v.x);
    const U = uv.getX(i), W = uv.getY(i);
    const shorts = W > 0.415 && v.y < 1.1;
    const sleeve = !shorts && U > 0.71;
    let cut = 1, edge = 1, out = 0;
    if (shorts) {
      cut = v.y - SHORTS_END;
      edge = -1; // painted navy in the shader
      out = 0.02 * (1 - smoothstep(v.y, SHORTS_END, 0.85)); // loose legs
    } else if (sleeve) {
      cut = edge = SLEEVE_END - ax;
      out = 0.014 * smoothstep(ax, 0.2, SLEEVE_END);
    } else {
      edge = Math.hypot(v.x, v.z - 0.03) - 0.078 + Math.max(0, 1.43 - v.y); // around the neck
      out = 0.008 * (1 - smoothstep(v.y, 0.9, 1.15));
    }
    hem[i * 2] = cut;
    hem[i * 2 + 1] = shorts ? edge : Math.max(0, edge);
    n.copy(seam.get(key(i))).normalize().multiplyScalar(out / scale);
    P[i * 3] = ox + n.x; P[i * 3 + 1] = oy + n.y; P[i * 3 + 2] = oz + n.z;
  }
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("aHem", new THREE.BufferAttribute(hem, 2));
  const mat = cloth.material.clone();
  mat.map = paintKit();
  mat.side = THREE.DoubleSide;
  mat.roughness = 0.72;
  mat.metalness = 0;
  cloth.material = cutAtHem(mat, true);
  cloth.customDepthMaterial = cutAtHem(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), false);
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

// The dressed body and its clips are prepared once; every player shows a copy that shares them
let template = null;
function getTemplate() {
  if (!template) {
    template = buildTemplate();
    template.catch(() => (template = null));
  }
  return template;
}

async function buildTemplate() {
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
  // Idle: the two foot-contact poses of the walk blended half and half, so the
  // legs come together and the arms hang. A slow breath rides on top.
  const idleA = poseClip(walk, IDLE_PHASE * walk.duration, "IdleA");
  const idleB = poseClip(walk, (IDLE_PHASE + 0.5) * walk.duration, "IdleB");

  trimHair(model);
  addStubble(model);
  addBareLimbs(model);
  dressLikePhoto(model);
  return { base: model, walk, jog, idleA, idleB };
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
    const { base, walk, jog, idleA, idleB } = await getTemplate();
    const model = cloneSkinned(base);
    // clone() leaves this one out
    const from = [];
    base.traverse((o) => from.push(o));
    let n = 0;
    model.traverse((o) => {
      const d = from[n++].customDepthMaterial;
      if (d) o.customDepthMaterial = d;
    });

    const mixer = new THREE.AnimationMixer(model);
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
    const arm = {};
    model.traverse((o) => {
      if (!o.isBone) return;
      if (o.name === "spine_03") spine = o;
      if (/^(upperarm|lowerarm|hand)_r$/.test(o.name)) arm[o.name.slice(0, -2)] = o;
    });

    body.visible = false;
    root.add(model);
    real = { model, mixer, actions, spine, arm: arm.hand ? arm : null, w: { idle: 1, walk: 0, jog: 0 }, breath: 0 };
  }

  let carrying = false;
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
    // The mixer skips bones whose pose did not change, so last frame's lean has to come off first
    // or it piles up while standing still
    if (r.spine && r.spineBase) r.spine.quaternion.copy(r.spineBase);
    if (r.armBase) {
      r.arm.upperarm.quaternion.copy(r.armBase[0]);
      r.arm.lowerarm.quaternion.copy(r.armBase[1]);
      r.armBase = null;
    }
    r.mixer.update(dt);
    if (r.spine) r.spineBase = (r.spineBase || new THREE.Quaternion()).copy(r.spine.quaternion);
    // lean into a run, breathe when still (applied after the mixer)
    r.breath += dt;
    if (r.spine) r.spine.rotateX((running && moving ? 0.12 : 0.02) * (r.w.jog + r.w.walk * 0.3) + Math.sin(r.breath * 1.9) * 0.012 * r.w.idle);
    if (carrying && r.arm) {
      r.armBase = [r.arm.upperarm.quaternion.clone(), r.arm.lowerarm.quaternion.clone()];
      aim(r.arm.upperarm, r.arm.lowerarm, 0.62, -0.3, -0.72);
      aim(r.arm.lowerarm, r.arm.hand, 0.12, 0.92, 0.38);
    }
  }

  // Turns a bone so its child ends up in that direction, seen from the character (right, up, back)
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  function aim(bone, child, x, y, z) {
    child.updateWorldMatrix(true, false);
    to.setFromMatrixPosition(bone.matrixWorld);
    from.setFromMatrixPosition(child.matrixWorld).sub(to).normalize();
    to.set(x, y, z).normalize().applyQuaternion(root.getWorldQuaternion(qa));
    qb.setFromUnitVectors(from, to).multiply(bone.getWorldQuaternion(qa));
    bone.quaternion.copy(bone.parent.getWorldQuaternion(qa).invert().multiply(qb));
  }

  return {
    group: root,
    loadRealistic,
    // something on the right shoulder: that arm goes up to hold it
    setCarrying(on) {
      carrying = on;
    },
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
