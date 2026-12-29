import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/jsm/libs/meshopt_decoder.module.js";
import { floodlit, CATEDRAL_ARRIVAL, CABILDO_ARRIVAL } from "./plaza9.js";

// Plaza 9 de Julio: walks where OpenStreetMap has them, Monumento a Arenales in the middle looking to the
// Catedral, the fountain on the Mitre side, the bandstand on the Zuviría side and the flags on the Caseros side. The pieces come from
// tools/monumentos/plaza9julio.py; here go the floor, the places, the trees, what is solid and the lights.

export const PLAZA_NAME = "Plaza 9 de Julio";
export const PLAZA_ARRIVAL = { x: -473.4, z: -62.5, yaw: 0.98 }; // on Zuviría, the bandstand ahead
export const BANDSTAND_CLEAR = { x: -500.4, z: -82.2, r: 9 }; // the map has it as one more building
// its edge, stretched on three sides to meet the sidewalks of the streets
export const PLAZA_EDGE = [
  [-588.8, -41.5], [-581.1, -137.6], [-576.3, -145.8], [-560, -147.4], [-487.2, -141], [-472.9, -126],
  [-480.5, -34.8], [-494.4, -24.1], [-580.5, -30.6],
];

const TURN = -0.0752; // the blocks of the centre are a bit off north
const CENTER = [-534.7, -87.5];
const FOUNTAIN = [-564.3, -88.9];
const NORTH = [-531.8, -118];
const FLAGS = [-537.8, -47.5];
const EAST = [-500.2, -82.3];
const STAND = { x: EAST[0], z: EAST[1], yaw: -Math.PI / 2 + TURN };
const STAIR = Math.PI / 4; // its two stairs, to each side of the front
const STAND_FLOOR = 1.5;

// ---- floor ------------------------------------------------------------------------------------
// A drawing says what each spot is (red: grey slabs, green: orange walk, blue: kerb, black: lawn) and the
// shader gives it its joints and grain, so it stays sharp under the shoes with a small picture.
const BOX = { x: -594, z: -152, size: 128 };
const PX = 1024;
let ground = null; // pixels of the drawing, to know where the lawn is

const WALKS = [ // [colour, width, points]
  ["g", 5, [[-549, -87.3], [-557, -87.6]]],
  ["g", 5, [[-572, -88.9], [-586, -89.6]]],
  ["g", 5, [[-519, -85.4], [-508, -83.8]]],
  ["g", 5, [[-492, -81.2], [-479, -80.4]]],
  ["g", 5, [[-533, -102], [-531.8, -110]]],
  ["g", 5, [[-530.6, -126], [-529.6, -141]]],
  ["g", 5, [[-536.3, -72], [-536.8, -63]]],
  ["g", 4.6, [[-477, -134.5], [-482.5, -129.6], [-522, -97.5]]],
  ["o", 4.4, [[-549.6, -32], [-552, -42.2], [-553.5, -48.2], [-552.6, -54], [-549, -60.7], [-543, -64.2], [-536.6, -65.3], [-531, -63.8], [-527, -60.7], [-523.6, -55], [-522.4, -49.6], [-523.3, -44.4], [-524.9, -40], [-527.6, -31]]],
];

function drawPlan(pts) {
  const c = document.createElement("canvas");
  c.width = c.height = PX;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#000";
  g.fillRect(0, 0, PX, PX);
  const k = PX / BOX.size;
  g.setTransform(k, 0, 0, k, -BOX.x * k, -BOX.z * k);
  g.globalCompositeOperation = "lighter";
  g.lineJoin = g.lineCap = "round";
  const edge = new Path2D();
  pts.forEach(([x, z], i) => (i ? edge.lineTo(x, z) : edge.moveTo(x, z)));
  edge.closePath();
  const circle = ([x, z], r) => {
    const p = new Path2D();
    p.arc(x, z, r, 0, Math.PI * 2);
    return p;
  };
  const line = (list) => {
    const p = new Path2D();
    list.forEach(([x, z], i) => (i ? p.lineTo(x, z) : p.moveTo(x, z)));
    return p;
  };
  const strokes = [
    ["g", 20, edge],
    ["g", 9.6, circle(CENTER, 13.4)],
    ["o", 9.5, circle(FOUNTAIN, 4.75)],
    ["o", 4.6, circle(NORTH, 7)],
    ["o", 10.4, circle(EAST, 5.2)],
    ["o", 6.4, circle(FLAGS, 3.2)],
    ["g", 5, line([FLAGS, [-537.2, -31]])],
    ...WALKS.map(([col, w, list]) => [col, w, line(list)]),
  ];
  for (const [colour, extra] of [["#00f", 0.56], ["", 0]]) {
    for (const [col, w, path] of strokes) {
      g.strokeStyle = colour || (col === "g" ? "#f00" : "#0f0");
      g.lineWidth = w + extra;
      g.stroke(path);
    }
  }
  ground = g.getImageData(0, 0, PX, PX).data;
  return c;
}

const spot = (x, z) => {
  const i = Math.floor(((x - BOX.x) / BOX.size) * PX), j = Math.floor(((z - BOX.z) / BOX.size) * PX);
  return i < 0 || j < 0 || i >= PX || j >= PX ? -1 : (j * PX + i) * 4;
};
const isLawn = (x, z, pad = 0) => {
  for (let a = 0; a < (pad ? 9 : 1); a++) {
    const r = a ? pad : 0;
    const p = spot(x + Math.cos(a * 0.785) * r, z + Math.sin(a * 0.785) * r);
    if (p < 0 || ground[p] + ground[p + 1] + ground[p + 2] > 40) return false;
  }
  return true;
};

export function plazaGround(geometry, pts, grass) {
  const plan = new THREE.CanvasTexture(drawPlan(pts));
  plan.flipY = false;
  plan.anisotropy = 8;
  const glow = document.createElement("canvas");
  glow.width = glow.height = 256;
  const pools = new THREE.CanvasTexture(glow);
  pools.flipY = false;
  const mat = new THREE.MeshStandardMaterial({
    map: grass, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const uniforms = { uPlan: { value: plan }, uPools: { value: pools }, uNight: { value: 0 } };
  mat.customProgramCacheKey = () => "plaza9";
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSpot;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvSpot = position.xz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec2 vSpot;
uniform sampler2D uPlan, uPools;
uniform float uNight;
float hash9(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 9437.31); }
// a floor of slabs: x = shade of the slab, y = joint; far away it becomes plain
vec2 slabs(vec2 p, vec2 size, float joint) {
  vec2 q = p / size;
  q.x += 0.5 * mod(floor(q.y), 2.0);
  vec2 f = abs(fract(q) - 0.5) * size;
  float w = max(fwidth(p.x), fwidth(p.y));
  float near = 1.0 - smoothstep(0.03, 0.16, w);
  float d = min(size.x * 0.5 - f.x, size.y * 0.5 - f.y);
  return vec2(mix(0.5, hash9(floor(q)), near), (1.0 - smoothstep(joint, joint + w + 0.004, d)) * near);
}`)
      .replace("#include <map_fragment>", `
	vec4 plan = texture2D(uPlan, (vSpot - vec2(${BOX.x.toFixed(1)}, ${BOX.z.toFixed(1)})) / ${BOX.size.toFixed(1)});
	vec3 edges = max(fwidth(plan.rgb), vec3(0.02));
	vec3 is = smoothstep(vec3(0.5) - edges, vec3(0.5) + edges, plan.rgb);
	float ca = ${Math.cos(TURN).toFixed(5)}, sa = ${Math.sin(TURN).toFixed(5)};
	vec2 along = vec2(vSpot.x * ca - vSpot.y * sa, vSpot.x * sa + vSpot.y * ca);
	float grain = texture2D(map, vMapUv * 2.7).g;
	float patches = texture2D(map, vMapUv * 0.21).g;
	vec3 lawn = vec3(0.085, 0.185, 0.045) * (0.45 + 0.75 * grain + 0.75 * patches);
	vec2 s1 = slabs(along, vec2(0.8, 0.4), 0.006);
	vec3 grey = vec3(0.29, 0.285, 0.275) * (0.86 + 0.24 * s1.x) * (0.86 + 0.24 * grain) * (1.0 - 0.45 * s1.y);
	vec2 s2 = slabs(along, vec2(0.4, 0.4), 0.005);
	vec3 clay = vec3(0.43, 0.215, 0.125) * (0.84 + 0.26 * s2.x) * (0.86 + 0.24 * grain) * (1.0 - 0.4 * s2.y);
	vec3 kerb = vec3(0.44, 0.41, 0.37) * (0.85 + 0.25 * grain);
	vec3 floor9 = mix(mix(mix(lawn, kerb, is.b), clay, is.g), grey, is.r);
	diffuseColor.rgb *= floor9;`)
      .replace("#include <emissivemap_fragment>", `
	totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.74, 0.42) * texture2D(uPools, (vSpot - vec2(${BOX.x.toFixed(1)}, ${BOX.z.toFixed(1)})) / ${BOX.size.toFixed(1)}).r * uNight * 1.5;`);
  };
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = "plaza9_piso";
  mesh.receiveShadow = true;
  mesh.userData = { glow, pools, uniforms, pts };
  return mesh;
}

// ---- everything standing on it ------------------------------------------------------------------
const box = (x, z, hx, hz, yaw = 0) => ({ x, z, hx, hz, cos: Math.cos(yaw), sin: Math.sin(yaw), radius: Math.hypot(hx, hz) });
// four crossed boxes make a round one
const round = ([x, z], r) => [0, 1, 2, 3].map((i) => box(x, z, r * 0.924, r * 0.383, (i * Math.PI) / 4));
const inTriangle = (x, z, [a, b, c]) => {
  const s = (p, q) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const u = s(a, b), v = s(b, c), w = s(c, a);
  return (u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0);
};
// whoever arrives at the Catedral or the Cabildo looks across these corners
const VIEWS = [
  [[CATEDRAL_ARRIVAL.x, CATEDRAL_ARRIVAL.z], [-584, -152], [-533, -148]],
  [[CABILDO_ARRIVAL.x, CABILDO_ARRIVAL.z], [-594, -28], [-540, -26]],
  [[PLAZA_ARRIVAL.x, PLAZA_ARRIVAL.z], [-506, -100], [-512, -78]],
];

export function buildPlaza(scene, floor, getHeightAt, flagTexture) {
  let seed = 9071816;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const dist = (a, x, z) => Math.hypot(x - a[0], z - a[1]);
  const { pts, glow, pools, uniforms } = floor.userData;
  const group = new THREE.Group();
  group.name = "plaza_9_de_julio";
  scene.add(group);

  // points along the edge of the plaza, `inset` metres inside: [x, z, yaw looking to the street]
  const mid = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]);
  const along = (inset, every, start = every / 2) => {
    const out = [];
    let left = start;
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 25) return;
      const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      let nx = -uz, nz = ux;
      if ((mid[0] - a[0]) * nx + (mid[1] - a[1]) * nz < 0) [nx, nz] = [-nx, -nz];
      for (left = start; left < len - 3; left += every) {
        out.push([a[0] + ux * left + nx * inset, a[1] + uz * left + nz * inset, Math.atan2(nx, nz)]);
      }
    });
    return out;
  };
  const atMouth = (x, z, r) => [[-585, -89.5], [-479.5, -80.4], [-529.6, -139], [-537, -34]].some((m) => dist(m, x, z) < r);
  const around = (c, r, n, off = 0) => Array.from({ length: n }, (_, i) => {
    const a = ((i + off) / n) * Math.PI * 2;
    return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, Math.atan2(Math.cos(a), Math.sin(a))]; // yaw: looking to the middle
  });
  const inView = (x, z) => VIEWS.some((v) => inTriangle(x, z, v));
  const onWalk = (x, z, room = 0.7) => WALKS.some(([, w, l]) => l.some((a, i) => {
    const b = l[i + 1];
    if (!b) return false;
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < w / 2 + room;
  }));

  // ---- places ----
  const statues = [[-556, -112], [-512, -118], [-506, -58], [-560, -66], [-556, -128], [-497, -108], [-574, -58], NORTH]
    .filter((p) => isLawn(p[0], p[1], 0.8));
  const lamps = [
    ...around(CENTER, 18.9, 8, 0.5), ...around(FOUNTAIN, 9.9, 4, 0.5), ...around(NORTH, 9.8, 4, 0.5),
    ...around(EAST, 10.9, 4, 0.5), ...around(FLAGS, 9.4, 4, 0.5),
    ...along(10.6, 17),
  ].filter(([x, z]) => !onWalk(x, z) && !atMouth(x, z, 5.5));
  const benches = [
    ...around(CENTER, 17.4, 14, 0.3).filter(([x, z]) => !onWalk(x, z, 1.3)),
    ...around(FOUNTAIN, 8.6, 8, 0.5).filter(([x, z]) => !onWalk(x, z, 1.3)),
    ...around(EAST, 9.7, 8, 0.5).filter(([x, z]) => !onWalk(x, z, 1.3)),
    ...along(9.3, 11).filter(([x, z]) => !atMouth(x, z, 7)),
  ];
  const palms = [
    ...around(CENTER, 21.6, 14, 0.2), ...around(FOUNTAIN, 12.6, 6, 0.5), ...around(EAST, 13.4, 6, 0.5),
  ].filter(([x, z], i, all) => isLawn(x, z, 1) && !inView(x, z) && all.findIndex((q) => Math.hypot(q[0] - x, q[1] - z) < 6) === i);
  const taken = [...palms, ...statues.map((p) => [...p])];
  const lawnSpot = (pad, gap, tries) => {
    for (let i = 0; i < tries; i++) {
      const x = BOX.x + 10 + rnd() * 108, z = BOX.z + 8 + rnd() * 114;
      if (!isLawn(x, z, pad) || inView(x, z) || dist(CENTER, x, z) < 20 || dist(EAST, x, z) < 13 || dist(FLAGS, x, z) < 9) continue;
      if (taken.some((t) => Math.hypot(t[0] - x, t[1] - z) < gap)) continue;
      taken.push([x, z]);
      return [x, z];
    }
    return null;
  };
  const tall = Array.from({ length: 9 }, () => lawnSpot(0.8, 7, 80)).filter(Boolean);
  const trees = [];
  for (let i = 0; i < 30; i++) {
    const p = lawnSpot(1.6, 8.2, 80);
    if (!p) continue;
    const kind = i % 7 === 3 ? "lapacho_pink" : i % 9 === 5 ? "jacaranda" : "green";
    trees.push({ x: p[0], z: p[1], kind, scale: kind === "green" ? 1.2 + rnd() * 0.5 : 0.95 + rnd() * 0.3 });
  }
  // the orange trees of the sidewalk
  for (const [x, z] of along(6, 6.4)) if (!atMouth(x, z, 4.5)) trees.push({ x, z, kind: "green", scale: 0.36 + rnd() * 0.08 });
  for (const t of trees) t.y = getHeightAt(t.x, t.z);

  // light on the floor under the lamps
  const g = glow.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = "lighter";
  const pool = (x, z, r, v) => {
    const i = ((x - BOX.x) / BOX.size) * 256, j = ((z - BOX.z) / BOX.size) * 256, q = (r / BOX.size) * 256;
    const f = g.createRadialGradient(i, j, 0, i, j, q);
    f.addColorStop(0, `rgba(255,255,255,${v})`);
    f.addColorStop(0.45, `rgba(255,255,255,${v * 0.35})`);
    f.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = f;
    g.fillRect(i - q, j - q, q * 2, q * 2);
  };
  for (const [x, z] of lamps) pool(x, z, 9, 0.75);
  pool(...EAST, 15, 0.6);
  pool(...FLAGS, 12, 0.5);
  pool(...CENTER, 20, 0.4);
  pools.needsUpdate = true;

  // ---- solid ----
  const place = (x, z, yaw, lx, lz) => [x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw)];
  const colliders = [
    ...round(CENTER, 9), ...round(FOUNTAIN, 4.75), ...round(FLAGS, 4.1),
    ...statues.map(([x, z]) => box(x, z, 0.62, 0.62, TURN)),
    ...palms.map(([x, z]) => box(x, z, 0.35, 0.35)),
    ...tall.map(([x, z]) => box(x, z, 0.22, 0.22)),
    ...lamps.map(([x, z]) => box(x, z, 0.16, 0.16)),
    ...benches.map(([x, z, yaw]) => box(x, z, 0.9, 0.3, yaw)),
  ];
  // bandstand: its wall and planters all around, open at the stairs; the handrail in the middle of each
  // stair leaves room for a person and not for the 207
  const standBox = (turn, r, hx, hz, off = 0) => {
    const [x, z] = place(STAND.x, STAND.z, STAND.yaw, ...place(0, 0, turn, off, -r));
    colliders.push(box(x, z, hx, hz, STAND.yaw + turn));
  };
  const fromStair = (a) => Math.min(...[-STAIR, STAIR].map((s) => Math.abs(Math.atan2(Math.sin(a - s), Math.cos(a - s)))));
  for (let i = 0; i < 48; i++) {
    const a = ((i + 0.5) / 48) * Math.PI * 2;
    if (fromStair(a) > 0.36) standBox(a, 4.6, 0.32, 0.16);
    if (fromStair(a) > 0.44) standBox(a, 5.6, 0.42, 0.9);
  }
  for (const s of [-STAIR, STAIR]) {
    standBox(s, 6.05, 0.04, 1.32);
    for (const e of [-1.66, 1.66]) standBox(s, 6.1, 0.16, 1.65, e);
  }

  // ---- heights ----
  const standY = getHeightAt(STAND.x, STAND.z);
  const centerY = getHeightAt(...CENTER);
  const fountainY = getHeightAt(...FOUNTAIN);
  // floor of the bandstand and its stairs, or undefined elsewhere
  const floorAt = (x, z) => {
    const dx = x - STAND.x, dz = z - STAND.z;
    if (dx * dx + dz * dz > 62) return undefined;
    if (dx * dx + dz * dz < 22.6) return standY + STAND_FLOOR;
    for (const s of [-STAIR, STAIR]) {
      const t = STAND.yaw + s;
      const u = dx * Math.cos(t) - dz * Math.sin(t), d = -(dx * Math.sin(t) + dz * Math.cos(t));
      if (Math.abs(u) < 1.5 && d > 4 && d < 7.45) return Math.max(getHeightAt(x, z), standY + STAND_FLOOR * Math.min(1, (7.45 - d) / 2.7));
    }
    return undefined;
  };

  // ---- materials ----
  const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const stone = floodlit(0xffe6c4);
  const metal = floodlit(0xfff0d8);
  metal.metalness = 0.25;
  metal.roughness = 0.5;
  metal.color.setRGB(1.9, 1.8, 1.55); // the sky already tints it blue
  const iron = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
  const leaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  const ceiling = floodlit(0xffb75a);
  const glass = floodlit(0xffd79a);
  const lampGlass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, emissive: 0xffc46b, emissiveIntensity: 0.05 });

  // ---- falling water ----
  const drops = document.createElement("canvas");
  drops.width = 128;
  drops.height = 64;
  const dg = drops.getContext("2d");
  for (let i = 0; i < 150; i++) {
    dg.fillStyle = `rgba(255,255,255,${0.25 + rnd() * 0.6})`;
    dg.fillRect(Math.floor(rnd() * 128), rnd() * 64, 1, 4 + rnd() * 14);
  }
  const dropsTex = new THREE.CanvasTexture(drops);
  dropsTex.wrapS = dropsTex.wrapT = THREE.RepeatWrapping;
  const waterMat = new THREE.MeshBasicMaterial({ map: dropsTex, color: 0xb9cdd6, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
  const water = new THREE.Group();
  for (const [r0, r1, y0, y1, n] of [[2.06, 2.3, 0.1, 4.28, 3], [0.66, 0.8, 4.3, 6.2, 1]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, y1 - y0, 40, 1, true), waterMat);
    w.geometry.attributes.uv.array.forEach((v, i, arr) => (arr[i] = v * (i % 2 ? (y1 - y0) * 0.5 : n)));
    w.position.y = (y0 + y1) / 2;
    water.add(w);
  }
  water.position.set(FOUNTAIN[0], fountainY, FOUNTAIN[1]);
  group.add(water);

  // ---- platform of the flags, on the Caseros side ----
  const flagsY = getHeightAt(...FLAGS);
  const slab = new THREE.MeshStandardMaterial({ color: 0xb9a896, roughness: 0.9 });
  for (const [r, h] of [[4.1, 0.2], [3.6, 0.4], [3.1, 0.6]]) {
    const step = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h + 0.5, 40), slab);
    step.position.set(FLAGS[0], flagsY + (h - 0.5) / 2, FLAGS[1]);
    step.castShadow = step.receiveShadow = true;
    group.add(step);
  }
  const flags = ["arg", "salta"].map((kind, i) => {
    const x = FLAGS[0] + (i ? 1.5 : -1.5), z = FLAGS[1], y = flagsY + 0.6;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 10, 8), new THREE.MeshStandardMaterial({ color: 0xd8d8d4, metalness: 0.4, roughness: 0.4 }));
    pole.position.set(x, y + 5, z);
    pole.castShadow = true;
    const cloth = new THREE.PlaneGeometry(2.4, 1.5, 8, 1);
    cloth.translate(1.2, 0, 0);
    const flag = new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ map: flagTexture(kind), side: THREE.DoubleSide, roughness: 0.8 }));
    flag.position.set(x + 0.06, y + 9.1, z);
    flag.castShadow = true;
    group.add(pole, flag);
    return flag;
  });

  const detail = []; // small things, drawn only from near
  return {
    group,
    trees,
    colliders,
    floorAt,
    async load() {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const files = await Promise.all(["bronces", "piezas"].map((n) => loader.loadAsync(`./assets/monumentos/plaza9-${n}.glb`)));
      const d = new THREE.Object3D();
      // list: [x, y, z, yaw, scale]
      const put = (name, material, list, small = false) => {
        if (!list.length) return;
        let src = null;
        for (const f of files) {
          f.scene.updateMatrixWorld(true);
          f.scene.getObjectByName(name)?.traverse((o) => (src ??= o.isMesh ? o : null));
        }
        const inst = new THREE.InstancedMesh(src.geometry, material, list.length);
        list.forEach(([x, y, z, yaw, s = 1], i) => {
          d.position.set(x, y, z);
          d.rotation.set(0, yaw, 0);
          d.scale.setScalar(s);
          d.updateMatrix();
          inst.setMatrixAt(i, d.matrix.multiply(src.matrixWorld));
        });
        inst.computeBoundingSphere();
        inst.castShadow = inst.receiveShadow = material !== lampGlass && material !== glass;
        if (small) detail.push(inst);
        if (name === "reja") inst.castShadow = false; // too thin to notice
        group.add(inst);
      };
      const onGround = (list, turn = 0, s = 1) => list.map(([x, z, yaw = 0]) => [x, getHeightAt(x, z), z, yaw + turn, s]);

      // the monument; the provinces stand around the shaft
      const yaw = TURN;
      const M = (lx, y, lz, turn = 0, s = 1) => {
        const [x, z] = place(...CENTER, yaw, lx, lz);
        return [x, centerY + y, z, yaw + turn, s];
      };
      put("piedra", stone, [M(0, 0, 0)]);
      put("arenales", metal, [M(0, 8.08, -0.1, 0, 2)]);
      const arms = [], robes = [], knees = [];
      for (const s of [-1, 1]) {
        arms.push(M(s * 1.7, 3.3, -3.4, -s * 0.35, 1.62));
        knees.push(M(s * 2.35, 3.3, -1.1, s * 0.9, 1.62));
        [[2.5, 0.7, 1.5], [2.2, 1.7, 1.2], [2.6, 2.6, 1.7], [2, 3.5, 2]].forEach(([x, z, t], i) =>
          (i === 1 && s < 0 ? arms : robes).push(M(s * x, 3.3, z, -s * t, 1.5 + ((i * 7) % 3) * 0.05)));
      }
      robes.push(M(0, 3.3, 3.9, Math.PI, 1.6));
      // three graces on the fountain, and the sculptures of the lawns
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        robes.push([FOUNTAIN[0] + Math.sin(a) * 0.27, fountainY + 4.72, FOUNTAIN[1] + Math.cos(a) * 0.27, a + Math.PI, 0.62]);
      }
      statues.forEach(([x, z], i) => (i % 2 ? arms : robes).push([x, getHeightAt(x, z) + 1.12, z, Math.atan2(x - CENTER[0], z - CENTER[1]), 0.95]));
      put("musa_brazo", metal, arms);
      put("musa_manto", metal, robes);
      put("musa_rodilla", metal, knees);
      put("pedestal", stone, onGround(statues, TURN));

      put("fuente", stone, [[FOUNTAIN[0], fountainY, FOUNTAIN[1], TURN]]);
      const stand = [[STAND.x, standY, STAND.z, STAND.yaw]];
      put("glorieta", plain, stand);
      put("vidrio", glass, stand);
      put("cielo", ceiling, stand);

      put("farol", iron, onGround(lamps), true);
      put("farol_luz", lampGlass, onGround(lamps));
      put("banco", iron, onGround(benches), true);
      put("fenix", leaf, palms.map(([x, z], i) => [x, getHeightAt(x, z), z, i * 1.7, 0.95 + ((i * 5) % 4) * 0.09]));
      put("alta", leaf, tall.map(([x, z], i) => [x, getHeightAt(x, z), z, i * 2.1, 0.9 + ((i * 3) % 4) * 0.08]));
      // railing on the steps of the monument and on the outer side of the round walks
      const rail = around(CENTER, 8.22, 26).map(([x, z, t]) => [x, centerY + 0.44, z, t]);
      for (const [c, r, n] of [[FOUNTAIN, 9.95, 31], [NORTH, 9.75, 30], [EAST, 10.75, 33]]) {
        for (const [x, z, t] of around(c, r, n)) if (!onWalk(x, z) && isLawn(x + (x - c[0]) * 0.08, z + (z - c[1]) * 0.08)) rail.push([x, getHeightAt(x, z), z, t]);
      }
      put("reja", iron, rail, true);
    },
    setNightFactor(n) {
      uniforms.uNight.value = n;
      stone.emissiveIntensity = 0.06 + n * 0.22;
      metal.emissiveIntensity = 0.04 + n * 0.3;
      ceiling.emissiveIntensity = 0.12 + n * 1.1;
      glass.emissiveIntensity = 0.15 + n * 1.3;
      lampGlass.emissiveIntensity = 0.05 + n * 3;
    },
    update(t, px, pz) {
      const far = dist(CENTER, px, pz);
      group.visible = far < 1200;
      for (const o of detail) o.visible = far < 230;
      water.visible = far < 200;
      if (far > 260) return;
      dropsTex.offset.y = t * 0.9;
      flags.forEach((f, i) => (f.rotation.y = 0.5 + Math.sin(t * 2.2 + i) * 0.16));
    },
  };
}
