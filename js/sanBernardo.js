import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries } from "../vendor/jsm/utils/BufferGeometryUtils.js";

// Teleférico and Cerro San Bernardo. The line, its seven towers, both stations, the road and the paths
// of the top are where OpenStreetMap has them; the cabins and the halls were drawn looking at photos.
// Two frames are used: the world one, and the one of the line (X uphill along the cable, Z to its right,
// 0,0 at the lower station).

const YAW = Math.atan2(460, 906);
const C = Math.cos(YAW), S = Math.sin(YAW);
const O = { x: 349.5, z: 425.4 };
const world = (X, Z) => [O.x + X * C + Z * S, O.z - X * S + Z * C];

const TOP = 262; // level of the terrace
const LOW = 7; // how much lower the road goes round it, on the side of the city
const smooth = (t) => ((t = Math.max(0, Math.min(1, t))), t * t * (3 - 2 * t));

// The terrace. Up to WALLED it ends in a stone wall over the road; the rest is level with the car park
const TERRACE = [
  [1250, 25], [1236, 29], [1214, 30], [1206, 22], [1200, 6], [1194, -12], [1192, -28], [1193, -42], [1189, -56],
  [1183, -70], [1186, -88], [1200, -100], [1225, -118], [1250, -124], [1279, -118], [1278, -60], [1283, -20], [1278, 4], [1264, 17],
];
const WALLED = 13;

// metres to the edge of the terrace, negative inside
function edgeDistance(x, z) {
  let best = Infinity, inside = false;
  for (let i = 0, j = TERRACE.length - 1; i < TERRACE.length; j = i++) {
    const [ax, az] = TERRACE[j], [bx, bz] = TERRACE[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside ? -best : best;
}

// The elevation data has a point every 195 m, so the top of the hill came out as the tip of a tent. This
// flattens it. `drawn`: for the mesh of the ground, which goes down before the wall instead of through it.
export function shapeSummit(x, z, h, drawn = false) {
  if (x < 1111 || x > 1359 || z < -173 || z > 103) return h;
  const w = 1 - smooth(Math.hypot(Math.max(1166 - x, x - 1304, 0), Math.max(-118 - z, z - 48, 0)) / 55);
  if (w <= 0) return h;
  const side = smooth((1250 - x) / 45);
  const drop = side && LOW * side * smooth(drawn ? edgeDistance(x, z) / 5 + 2 : edgeDistance(x, z) / 0.7);
  return h + (TOP - drop - h) * w;
}

// Replaces the big cells of the terrain under the summit with a fine grid that meets the rest exactly
export function refineSummit(geo, cols, rows, heightAt, paint) {
  const P = geo.attributes.position, uv = geo.attributes.uv;
  const n = cols + 1;
  const x0 = P.getX(0), z0 = P.getZ(0), cw = P.getX(1) - x0, ch = P.getZ(n) - z0;
  const c0 = Math.floor((1111 - x0) / cw), c1 = Math.ceil((1359 - x0) / cw);
  const r0 = Math.floor((-173 - z0) / ch), r1 = Math.ceil((103 - z0) / ch);
  const old = geo.index.array, kept = [];
  for (let i = 0; i < old.length; i += 6) { // two triangles per cell, row by row
    const cell = i / 6, c = cell % cols, r = Math.floor(cell / cols);
    if (c >= c0 && c < c1 && r >= r0 && r < r1) continue;
    for (let k = 0; k < 6; k++) kept.push(old[i + k]);
  }
  geo.setIndex(kept);

  const K = 13; // fine cells per big cell
  const nx = (c1 - c0) * K, nz = (r1 - r0) * K;
  const pos = [], uvs = [], col = [], idx = [];
  const coarse = (attr, get, c, r) => attr[get](r * n + c);
  const mixed = (attr, get, fc, fr) => { // straight line between the big vertices, for the border
    const c = Math.min(cols - 1, Math.floor(fc)), r = Math.min(rows - 1, Math.floor(fr)), a = fc - c, b = fr - r;
    const top = coarse(attr, get, c, r) * (1 - a) + coarse(attr, get, c + 1, r) * a;
    return b ? top * (1 - b) + (coarse(attr, get, c, r + 1) * (1 - a) + coarse(attr, get, c + 1, r + 1) * a) * b : top;
  };
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const fc = c0 + i / K, fr = r0 + j / K, x = x0 + fc * cw, z = z0 + fr * ch;
    const border = i === 0 || j === 0 || i === nx || j === nz;
    pos.push(x, border ? mixed(P, "getY", fc, fr) : heightAt(x, z) - 0.14, z);
    uvs.push(mixed(uv, "getX", fc, fr), mixed(uv, "getY", fc, fr));
    const k = paint(heightAt(x, z));
    col.push(k.r, k.g, k.b);
    if (i < nx && j < nz) {
      const a = j * (nx + 1) + i, d = a + nx + 1;
      idx.push(a, d, a + 1, d, d + 1, a + 1);
    }
  }
  const fine = new THREE.BufferGeometry();
  fine.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  fine.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  fine.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  fine.setIndex(idx);
  fine.computeVertexNormals();
  return fine;
}

// Nothing generated goes here: the lower station and the top
export const SB_CLEAR = [
  { x: O.x - 3, z: O.z + 2, r: 24 },
  { x: 1238, z: -42, r: 118 },
];
// on Av. San Martín, with the station ahead to the right; and up in the car park, looking at the terrace
export const TELEFERICO_ARRIVAL = { x: 392, z: 465.5, yaw: Math.PI / 2 };
export const SUMMIT_ARRIVAL = { x: 1290.5, z: -30, yaw: 0.1 };

// ---- the line ----
const R = 2.7; // half the distance between both cables
const WB = -12, WT = 1026; // middle of the wheels
const PYLONS = [[89, 15], [255.4, 20], [373, 21], [524, 18], [868.5, 15], [929, 15.5], [983, 9.2]]; // X, height
const ROPE = 4.5; // cable over the floor of the stations
const HANG = 4.3; // cable over the floor of the cabin
const HALL_B = { X0: -21, X1: 15, Z0: -7, Z1: 9, door: [-14, -9.5] };
const HALL_T = { X0: 999, X1: 1035, Z0: -6.4, Z1: 6.6, door: [1011, 1015.5] };
const FLOOR_T = TOP + 4;
const STAIR = { X0: 1001, X1: 1011, Z0: 6.6, Z1: 9.4 };
const CABINS = 30;

function canvas(w, h, draw, repeat = false) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function buildSanBernardo(scene, getHeightAt, { glowWhite, glowRed, blocked, drape, grass }) {
  let seed = 1988;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const colliders = [], trees = [];

  // ---- materials ----
  const stoneTex = canvas(512, 512, (g) => { // 4 x 4 m of rubble
    g.fillStyle = "#6d6459";
    g.fillRect(0, 0, 512, 512);
    for (let r = 0; r < 11; r++) for (let i = 0; i < 9; i++) {
      const w = 57, h = 46.5, x = i * w + (r % 2) * 28 + rnd() * 6, y = r * h + rnd() * 5;
      g.fillStyle = `hsl(${28 + rnd() * 14},${10 + rnd() * 12}%,${46 + rnd() * 20}%)`;
      for (const ox of [0, -512]) {
        g.beginPath();
        g.roundRect(x + ox, y, w - 7 - rnd() * 5, h - 7 - rnd() * 5, 11);
        g.fill();
      }
    }
  }, true);
  const checkTex = canvas(128, 128, (g) => { // 2 x 2 m
    for (let i = 0; i < 16; i++) {
      g.fillStyle = (i + (i >> 2)) % 2 ? "#23262a" : "#dcdad3";
      g.fillRect((i % 4) * 32, (i >> 2) * 32, 32, 32);
    }
  }, true);
  const waterTex = canvas(64, 256, (g) => {
    g.fillStyle = "#9fc4d2";
    g.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 170; i++) {
      g.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.5})`;
      const y = rnd() * 256, l = 20 + rnd() * 70;
      const x = rnd() * 62;
      g.fillRect(x, y, 1 + rnd() * 2, l);
      g.fillRect(x, y - 256, 2, l);
    }
  }, true);
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, ...o });
  const mats = {
    plain: std({ side: THREE.DoubleSide }),
    steel: std({ roughness: 0.42, metalness: 0.55 }),
    stone: std({ map: stoneTex, roughness: 0.95 }),
    check: std({ map: checkTex, roughness: 0.35 }),
    water: std({ map: waterTex, roughness: 0.2 }),
    glass: std({ transparent: true, opacity: 0.34, roughness: 0.08, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    lamp: std({ emissive: 0xffe3ae, emissiveIntensity: 0 }),
    white: std({ emissive: 0xfff1cc, emissiveIntensity: 0 }), // the cross and the Christ, floodlit
    red: std({ emissive: 0xc8102e, emissiveIntensity: 0 }),
  };
  const uvScale = { stone: 0.25, check: 0.5, water: 0.25 };

  // ---- building blocks: every place ends in one mesh per material ----
  let parts;
  const at = new THREE.Matrix4();
  const tint = new THREE.Color();
  const add = (mat, geo, color) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    const k = uvScale[mat];
    tint.set(color);
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      col.set([tint.r, tint.g, tint.b], i * 3);
      if (!k) continue;
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ay > ax && ay > az) uv.setXY(i, p.getX(i) * k, p.getZ(i) * k);
      else uv.setXY(i, (ax > az ? p.getZ(i) : p.getX(i)) * k, p.getY(i) * k);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    (parts[mat] ||= []).push(g.applyMatrix4(at));
  };
  const box = (mat, x0, x1, y0, y1, z0, z1, color) =>
    add(mat, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color);
  const tube = (mat, a, b, r0, r1, color, n = 8) => {
    const dir = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), len = dir.length();
    add(mat, new THREE.CylinderGeometry(r1, r0, len, n).translate(0, len / 2, 0)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())).translate(...a), color);
  };
  const lathe = (mat, x, z, prof, color, n = 16) => add(mat, new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), n).translate(x, 0, z), color);
  const place = (name) => {
    parts = {};
    const group = new THREE.Group();
    group.name = "sanbernardo-" + name;
    scene.add(group);
    return () => {
      for (const [key, list] of Object.entries(parts)) {
        const m = new THREE.Mesh(mergeGeometries(list), mats[key]);
        m.castShadow = key !== "glass" && key !== "lamp";
        m.receiveShadow = key !== "glass";
        group.add(m);
      }
      return group;
    };
  };
  const inLine = () => at.makeRotationY(YAW).setPosition(O.x, 0, O.z);
  const stand = (x, z, yaw = 0, y = TOP) => at.makeRotationY(yaw).setPosition(x, y, z);
  const solidAt = (x, z, hx, hz, yaw) => colliders.push({ x, z, hx, hz, cos: Math.cos(yaw), sin: Math.sin(yaw), radius: Math.hypot(hx, hz) });
  const solid = (X0, X1, Z0, Z1) => solidAt(...world((X0 + X1) / 2, (Z0 + Z1) / 2), (X1 - X0) / 2, (Z1 - Z0) / 2, YAW);

  const WHITE = 0xe9e6dc, GREEN = 0x1c5b36, YELLOW = 0xe7b52c, IRON = 0x33383c, STEEL = 0xb9bfc3, STONE = 0xd8ccb8, TILE = 0xa4532f, WOOD = 0x7a5536;

  const sign = (group, text, w, h, x, y, z, yaw, { bg = "#1c5b36", fg = "#fffaf0", small = "" } = {}) => {
    const tex = canvas(1024, Math.round((1024 * h) / w), (g, W, H) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      g.fillStyle = fg;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const line = (t, cy, size) => {
        g.font = `800 ${size}px Archivo, Arial, sans-serif`;
        const m = g.measureText(t).width;
        if (m > W * 0.92) g.font = `800 ${(size * W * 0.92) / m}px Archivo, Arial, sans-serif`;
        g.fillText(t, W / 2, cy);
      };
      line(text, H * (small ? 0.37 : 0.53), H * (small ? 0.46 : 0.66));
      if (small) line(small, H * 0.77, H * 0.27);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 }));
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    group.add(m);
    signs.push(m.material);
  };
  const signs = [];

  // ---- a hall of the Teleférico: white columns, chequered floor, tall windows with green frames ----
  let floorB = -Infinity;
  for (let X = HALL_B.X0; X <= HALL_B.X1; X += 4) for (let Z = HALL_B.Z0; Z <= HALL_B.Z1; Z += 4) floorB = Math.max(floorB, getHeightAt(...world(X, Z)));
  floorB += 0.18;
  const H = 7;
  const hall = ({ X0, X1, Z0, Z1, door }, fy, depth, back) => {
    inLine();
    box("stone", X0, X1, fy - depth, fy - 0.06, Z0, Z1, STONE);
    box("check", X0, X1, fy - 0.06, fy, Z0, Z1, 0xffffff);
    box("plain", X0 - 1, X1 + 1, fy + H, fy + H + 0.35, Z0 - 1, Z1 + 1, WHITE);
    box("plain", X0 - 1.06, X1 + 1.06, fy + H + 0.35, fy + H + 0.8, Z0 - 1.06, Z1 + 1.06, GREEN);
    box("plain", X0 - 0.4, X1 + 0.4, fy + H + 0.8, fy + H + 0.84, Z0 - 0.4, Z1 + 0.4, 0x8d8f8c);
    const n = Math.round((X1 - X0) / 6);
    for (const z of [Z0, Z1]) {
      const out = z === Z0 ? -1 : 1;
      for (let i = 0; i <= n; i++) {
        const x = Math.min(X1 - 0.25, Math.max(X0 + 0.25, X0 + (i * (X1 - X0)) / n));
        box("plain", x - 0.25, x + 0.25, fy, fy + H, z - out * 0.45, z + out * 0.05, WHITE);
      }
      const runs = z === Z1 ? [[X0, door[0]], [door[1], X1]] : [[X0, X1]];
      for (const [a, b] of runs) {
        box("plain", a, b, fy, fy + 0.85, z - 0.12, z + 0.12, WHITE);
        box("glass", a, b, fy + 0.85, fy + H, z - 0.015, z + 0.015, 0x9fc3c4);
        const k = Math.round((b - a) / 1.5);
        for (let i = 0; i <= k; i++) box("plain", a + ((b - a) * i) / k - 0.05, a + ((b - a) * i) / k + 0.05, fy + 0.85, fy + H, z - 0.06, z + 0.06, GREEN);
        for (const y of [0.9, 2.9, 4.9, 6.9]) box("plain", a, b, fy + y - 0.05, fy + y + 0.05, z - 0.07, z + 0.07, GREEN);
        solid(a, b, z - 0.15, z + 0.15);
      }
      if (z === Z1) {
        box("glass", door[0], door[1], fy + 3, fy + H, z - 0.015, z + 0.015, 0x9fc3c4);
        box("plain", door[0] - 0.1, door[1] + 0.1, fy + 2.85, fy + 3.05, z - 0.14, z + 0.14, YELLOW);
        for (const x of door) box("plain", x - 0.1, x + 0.1, fy, fy + 3, z - 0.14, z + 0.14, YELLOW);
      }
    }
    // the far end is a wall; the end of the cables stays open, with a railing
    const bx = back < 0 ? X0 : X1, fx = back < 0 ? X1 : X0;
    box("plain", bx - 0.15, bx + 0.15, fy, fy + H, Z0, Z1, WHITE);
    for (const y of [0.55, 1.05]) box("steel", fx - 0.03, fx + 0.03, fy + y - 0.03, fy + y + 0.03, Z0, Z1, YELLOW);
    for (let z = Z0; z <= Z1; z += (Z1 - Z0) / 8) box("steel", fx - 0.03, fx + 0.03, fy, fy + 1.05, z - 0.03, z + 0.03, YELLOW);
    solid(bx - 0.2, bx + 0.2, Z0, Z1);
    solid(fx - 0.2, fx + 0.2, Z0, Z1);
    // the rail the cabins run on, hung from the beams of the roof
    const w = back < 0 ? WB : WT, ry = fy + ROPE + 0.28;
    for (const z of [-R, R]) box("steel", Math.min(w, fx), Math.max(w, fx), ry, ry + 0.3, z - 0.14, z + 0.14, IRON);
    for (let i = 0; i < 12; i++) {
      const p = (k) => [w + back * R * Math.sin((k * Math.PI) / 12), ry + 0.15, -R * Math.cos((k * Math.PI) / 12)];
      tube("steel", p(i), p(i + 1), 0.15, 0.15, IRON, 6);
    }
    for (let x = X0 + 3; x < X1; x += 5) {
      box("steel", x - 0.12, x + 0.12, fy + H - 0.55, fy + H, Z0, Z1, IRON);
      for (const z of [-R, R]) box("steel", x - 0.05, x + 0.05, ry + 0.3, fy + H - 0.5, z - 0.05, z + 0.05, IRON);
      box("lamp", x - 0.1, x + 0.1, fy + H - 0.62, fy + H - 0.56, Z0 + 1, Z1 - 1, 0xf5f0e2);
    }
    box("steel", w - 0.3, w + 0.3, ry + 0.3, fy + H, -0.3, 0.3, IRON);
    return w;
  };
  const wheelGeo = mergeGeometries([
    new THREE.TorusGeometry(R - 0.15, 0.13, 8, 36).rotateX(Math.PI / 2),
    new THREE.CylinderGeometry(0.45, 0.45, 0.4, 12),
    ...[0, 1, 2, 3].map((i) => new THREE.BoxGeometry(2 * R - 0.4, 0.12, 0.2).rotateY((i * Math.PI) / 4)),
  ]);
  const wheelMat = new THREE.MeshStandardMaterial({ color: YELLOW, roughness: 0.5, metalness: 0.4 });
  const wheels = [];
  const wheel = (group, X, y) => {
    const m = new THREE.Mesh(wheelGeo, wheelMat);
    const [x, z] = world(X, 0);
    m.position.set(x, y, z);
    group.add(m);
    wheels.push(m);
  };

  let done = place("abajo");
  hall(HALL_B, floorB, 1.6, -1);
  { // ticket window beside the door and benches inside
    box("plain", -8.6, -5.6, floorB - 0.4, floorB + 2.7, 9.2, 11.4, GREEN);
    box("glass", -8.2, -6, floorB + 1.1, floorB + 2.1, 11.38, 11.44, 0x27333a);
    box("plain", -8.8, -5.4, floorB + 2.7, floorB + 2.85, 9.1, 11.9, YELLOW);
    solid(-8.6, -5.6, 9, 11.4);
    for (const x of [-1, 6]) box("plain", x, x + 3, floorB + 0.38, floorB + 0.46, 7.9, 8.5, WOOD), box("steel", x + 0.3, x + 2.7, floorB, floorB + 0.38, 8.1, 8.3, IRON);
    box("plain", -15.4, -8.1, floorB - 0.7, floorB - 0.02, 9, 12, 0xb0aba0); // step at the door
  }
  let g = done();
  wheel(g, WB, floorB + ROPE);
  {
    const [x, z] = world(-3, HALL_B.Z1 + 1.1);
    sign(g, "TELEFÉRICO SAN BERNARDO", 20, 1.5, x, floorB + 6.35, z, YAW);
    const [x2, z2] = world(HALL_B.X1 + 1.12, 1);
    sign(g, "SALTA", 6, 1.25, x2, floorB + 6.35, z2, YAW + Math.PI / 2);
    const [x3, z3] = world(-7.1, 11.47);
    sign(g, "Boletería", 2.2, 0.45, x3, floorB + 2.42, z3, YAW, { bg: "#e7b52c", fg: "#1c1512" });
  }

  { // the lawn of Parque San Martín round it, with its lapachos
    const lawn = [[322, 262], [350, 332], [361, 349], [398, 399], [417, 422], [430, 440], [430, 455], [376, 453], [300, 453], [297, 420], [306, 300]];
    const m = new THREE.Mesh(drape(new THREE.ShapeGeometry(new THREE.Shape(lawn.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2)),
      new THREE.MeshStandardMaterial({ map: grass, color: 0x55793f, roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide }));
    m.receiveShadow = true;
    g.add(m);
    [[372, 446, 1], [390, 440, 3], [404, 432, 0], [395, 412, 1], [380, 398, 0], [366, 384, 4], [350, 372, 2], [338, 352, 0], [322, 374, 1], [318, 396, 0], [330, 330, 4], [316, 312, 0], [306, 338, 2], [412, 446, 0], [352, 396, 2], [384, 424, 0]]
      .forEach(([x, z, k], i) => trees.push({ x, z, y: getHeightAt(x, z), kind: ["green", "lapacho_pink", "green", "lapacho_yellow", "jacaranda"][k], scale: 0.9 + (i % 4) * 0.12 }));
  }

  // ---- towers and cables ----
  done = place("linea");
  const supports = [[HALL_B.X1 - 1, floorB + ROPE]];
  for (const [X, h] of PYLONS) {
    const [x, z] = world(X, 0);
    const y = getHeightAt(x, z);
    inLine();
    box("plain", X - 1.1, X + 1.1, y - 3, y + 0.35, -1.1, 1.1, 0x9b978d);
    tube("steel", [X, y, 0], [X, y + h + 0.6, 0], 0.62, 0.36, STEEL, 14);
    box("steel", X - 0.25, X + 0.25, y + h + 0.35, y + h + 0.8, -R - 0.7, R + 0.7, STEEL);
    for (const s of [-1, 1]) {
      box("steel", X - 1.9, X + 1.9, y + h + 0.02, y + h + 0.3, s * (R + 0.32) - 0.08, s * (R + 0.32) + 0.08, YELLOW);
      box("steel", X - 0.12, X + 0.12, y + h + 0.1, y + h + 0.5, s * (R + 0.32) - 0.1, s * (R + 0.32) + 0.1, STEEL);
      for (let i = -2; i <= 2; i++) add("steel", new THREE.CylinderGeometry(0.19, 0.19, 0.12, 10).rotateX(Math.PI / 2).translate(X + i * 0.8, y + h - 0.17, s * R), IRON);
    }
    for (let k = 1; k < h * 2; k++) box("steel", X - 0.95, X - 0.55, y + k * 0.5, y + k * 0.5 + 0.04, -0.02, 0.02, IRON);
    box("steel", X - 0.97, X - 0.93, y + 0.5, y + h, -0.03, 0.03, IRON);
    solid(X - 1.1, X + 1.1, -1.1, 1.1);
    supports.push([X, y + h]);
  }
  supports.push([HALL_T.X0 + 1, FLOOR_T + ROPE]);
  // height of the cable: straight between supports, minus the belly it makes with its weight
  const ropeY = (X) => {
    if (X <= supports[0][0]) return supports[0][1];
    for (let i = 1; i < supports.length; i++) {
      const [bx, by] = supports[i], [ax, ay] = supports[i - 1];
      if (X > bx) continue;
      const t = (X - ax) / (bx - ax);
      return ay + (by - ay) * t - (bx - ax) * 0.045 * t * (1 - t);
    }
    return supports[supports.length - 1][1];
  };
  done();
  {
    const pts = [];
    for (const Z of [-R, R]) for (let X = WB; X < WT; X += 6) for (const k of [X, Math.min(WT, X + 6)]) {
      const [x, z] = world(k, Z);
      pts.push(new THREE.Vector3(x, ropeY(k), z));
    }
    const cable = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x1d2024 }));
    cable.name = "sanbernardo-cable";
    scene.add(cable);
  }

  // ---- cabins ----
  const slab = (prof, w, bevel = 0) => new THREE.ExtrudeGeometry(new THREE.Shape(prof.map(([x, y]) => new THREE.Vector2(x, y))), {
    depth: w - bevel * 2, bevelEnabled: !!bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2,
  }).translate(0, 0, -w / 2 + bevel);
  const egg = [[0.72, 0], [0.98, 0.25], [1.08, 0.7], [1.1, 1.1], [1.04, 1.6], [0.9, 1.98], [0.6, 2.2]]; // half of its side view
  const cut = (y0, y1, k = 1) => {
    const half = [];
    const xAt = (y) => {
      for (let i = 1; i < egg.length; i++) if (y <= egg[i][1]) return egg[i - 1][0] + ((egg[i][0] - egg[i - 1][0]) * (y - egg[i - 1][1])) / (egg[i][1] - egg[i - 1][1]);
      return egg[egg.length - 1][0];
    };
    half.push([xAt(y0) * k, y0], ...egg.filter(([, y]) => y > y0 && y < y1).map(([x, y]) => [x * k, y]), [xAt(y1) * k, y1]);
    return [...half, ...half.map(([x, y]) => [-x, y]).reverse()];
  };
  const plainGeo = (list) => mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)));
  const bar = (a, b, z, w = 0.09) => { // a strip of the frame, on the side of the cabin
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return new THREE.BoxGeometry(len + 0.04, w, 0.07).rotateZ(Math.atan2(b[1] - a[1], b[0] - a[0])).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z);
  };
  const frame = [];
  for (const z of [-1, 1]) for (const s of [-1, 1]) for (let i = 1; i < egg.length; i++) frame.push(bar([s * egg[i - 1][0], egg[i - 1][1]], [s * egg[i][0], egg[i][1]], z, 0.12));
  for (const z of [-1, 1]) frame.push(bar([-1.1, 0.98], [1.1, 0.98], z, 0.08), bar([0, 0.98], [0, 2.2], z, 0.08), bar([-0.6, 2.2], [0.6, 2.2], z, 0.1));
  for (const s of [-1, 1]) frame.push(new THREE.BoxGeometry(0.08, 0.08, 2).translate(s * 1.09, 0.98, 0));
  const shell = (y0, y1) => { // front, back and sides, hollow so whoever is inside can be seen
    const p = cut(y0, y1), n = p.length / 2, out = [];
    for (const s of [0, 1]) for (let i = 1; i < n; i++) {
      const a = p[s ? 2 * n - 1 - i + 1 : i - 1], b = p[s ? 2 * n - 1 - i : i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      out.push(new THREE.BoxGeometry(0.04, len + 0.02, 1.96).rotateZ(Math.atan2(-(b[0] - a[0]), b[1] - a[1])).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0));
    }
    for (const z of [-1, 1]) out.push(slab(p, 0.03).translate(0, 0, z * 0.97));
    return out;
  };
  const arm = [];
  for (const z of [-1, 1]) arm.push(new THREE.BoxGeometry(0.09, 0.09, 1).rotateX(z * 0.5).translate(0, 2.42, z * 0.42));
  arm.push(new THREE.BoxGeometry(0.13, 1.75, 0.13).translate(0, 3.45, 0), new THREE.BoxGeometry(0.75, 0.2, 0.24).translate(0, HANG - 0.02, 0));
  const layers = [
    [plainGeo([...shell(0, 1), slab(cut(0, 0.07), 1.96), slab([[-0.75, 2.2], [0.75, 2.2], [0.55, 2.32], [-0.55, 2.32]], 1.9)]), new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.25 })],
    [plainGeo(frame), new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.2 })],
    [plainGeo(shell(1, 2.2)), new THREE.MeshStandardMaterial({ color: 0x8fb0b8, transparent: true, opacity: 0.3, roughness: 0.06, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide })],
    [plainGeo(arm), new THREE.MeshStandardMaterial({ color: IRON, roughness: 0.5, metalness: 0.5 })],
  ].map(([geo, mat], i) => {
    const m = new THREE.InstancedMesh(geo, mat, CABINS);
    m.name = "sanbernardo-cabinas";
    m.frustumCulled = false; // they are spread along a kilometre
    m.castShadow = i < 2;
    scene.add(m);
    return m;
  });
  for (let i = 0; i < CABINS; i++) { // green with yellow; one in three red with black
    const red = i % 3 === 2;
    layers[0].setColorAt(i, tint.set(red ? 0xb3161c : 0x14522f));
    layers[1].setColorAt(i, tint.set(red ? 0x24262a : 0xe2b02a));
  }

  // where the cable is after s metres of its loop: up along -R, round the upper wheel, down, round the lower one
  const D = WT - WB, ARC = Math.PI * R, LOOP = 2 * (D + ARC);
  const along = (s, out) => {
    let X, Z, a;
    if (s < D) (X = WB + s), (Z = -R), (a = 0);
    else if (s < D + ARC) (a = (s - D) / R), (X = WT + R * Math.sin(a)), (Z = -R * Math.cos(a));
    else if (s < 2 * D + ARC) (X = WT - (s - D - ARC)), (Z = R), (a = Math.PI);
    else (a = Math.PI + (s - 2 * D - ARC) / R), (X = WB + R * Math.sin(a)), (Z = -R * Math.cos(a));
    [out.x, out.z] = world(X, Z);
    out.X = X;
    out.y = ropeY(X) - HANG;
    out.yaw = YAW - a;
    return out;
  };
  // They let go of the cable at the stations and pass slowly. `track` has the metres run at equal times
  const speed = (X) => 1.3 + 11.7 * smooth(Math.min(X - 12, HALL_T.X0 + 3 - X) / 26);
  const track = [0];
  let LAP = 0;
  {
    const o = {}, times = [0], ds = 0.25, n = Math.floor(LOOP / ds);
    for (let i = 1; i <= n; i++) times.push((LAP += ds / speed(along((i - 0.5) * ds, o).X)));
    for (let k = 1, i = 0; k <= 4000; k++) {
      const t = (LAP * k) / 4000;
      while (i < n - 1 && times[i + 1] < t) i++;
      track.push(Math.min(LOOP, (i + (t - times[i]) / (times[i + 1] - times[i])) * ds));
    }
  }
  const cabins = Array.from({ length: CABINS }, () => ({}));
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3(), m4 = new THREE.Matrix4();
  // By the clock on the wall, so everybody playing sees each cabin at the same place
  const move = () => {
    const now = Date.now() / 1000;
    for (let i = 0; i < CABINS; i++) {
      const f = ((now / LAP + i / CABINS) % 1) * 4000, k = Math.floor(f);
      const c = along(track[k] + ((track[k + 1] ?? LOOP) - track[k]) * (f - k), cabins[i]);
      m4.compose(v.set(c.x, c.y, c.z), q.setFromAxisAngle(up, c.yaw), one);
      for (const l of layers) l.setMatrixAt(i, m4);
    }
    for (const l of layers) l.instanceMatrix.needsUpdate = true;
    for (const w of wheels) w.rotation.y = -now * 0.48 % (Math.PI * 2);
  };
  move();

  // ---- the upper station ----
  done = place("arriba");
  hall(HALL_T, FLOOR_T, 5.2, 1);
  {
    const { X0, X1, Z0, Z1 } = STAIR, n = 20, end = HALL_T.door[1] + 0.1;
    for (let i = 0; i < n; i++) box("stone", X0 + (i * (X1 - X0)) / n, X1, TOP - 0.5, TOP + (4 * (i + 1)) / n, Z0, Z1, STONE);
    box("stone", X1, end, TOP - 0.5, FLOOR_T, Z0, Z1, STONE);
    const rail = (a, b, z0, z1 = z0) => {
      tube("steel", [a[0], a[1] + 1, z0], [b[0], b[1] + 1, z1], 0.04, 0.04, GREEN, 6);
      for (let i = 0; i <= 8; i++) {
        const t = i / 8, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = z0 + (z1 - z0) * t;
        box("steel", x - 0.03, x + 0.03, y, y + 1, z - 0.03, z + 0.03, GREEN);
      }
    };
    rail([X0, TOP], [X1, FLOOR_T], Z1 - 0.1);
    rail([X1, FLOOR_T], [end, FLOOR_T], Z1 - 0.1);
    rail([end - 0.1, FLOOR_T], [end - 0.1, FLOOR_T], Z0, Z1);
    solid(X0, end, Z1 - 0.15, Z1 + 0.15);
    solid(end - 0.15, end + 0.15, Z0, Z1);
  }
  g = done();
  wheel(g, WT, FLOOR_T + ROPE);
  {
    const [x, z] = world(1018, HALL_T.Z1 + 1.1);
    sign(g, "CERRO SAN BERNARDO", 18, 1.4, x, FLOOR_T + 6.35, z, YAW);
    const [x2, z2] = world(HALL_T.X1 + 1.1, 0);
    sign(g, "TELEFÉRICO", 9, 1.4, x2, FLOOR_T + 6.35, z2, YAW + Math.PI / 2);
  }

  // ---- the terrace: ground with its paths, wall, and everything on it ----
  const planBox = { x0: 1180, z0: -127, w: 106, h: 160 };
  const plan = canvas(1060, 1600, (c) => {
    c.scale(10, 10);
    c.translate(-planBox.x0, -planBox.z0);
    c.fillStyle = "#5d7440";
    c.fillRect(1180, -127, 106, 160);
    for (let i = 0; i < 26000; i++) { // blades and bare spots
      const big = i % 40 === 0;
      c.fillStyle = big ? "rgba(140,124,80,.13)" : ["rgba(38,60,24,.3)", "rgba(138,158,86,.26)", "rgba(74,98,46,.3)"][i % 3];
      c.beginPath();
      c.ellipse(1180 + rnd() * 106, -127 + rnd() * 160, big ? 1.5 + rnd() * 2 : 0.1 + rnd() * 0.12, big ? 1 + rnd() * 2 : 0.2 + rnd() * 0.25, rnd() * 3, 0, 7);
      c.fill();
    }
    const trace = (pts) => {
      c.beginPath();
      pts.forEach(([x, z], i) => (i ? c.lineTo(x, z) : c.moveTo(x, z)));
    };
    const paths = [
      [TERRACE.slice(2, 10), 27],
      [[[1194, -50], [1201, -72], [1213, -75], [1226, -80], [1238, -88], [1248, -91], [1263, -93], [1281, -96]], 4],
      [[[1238, -88], [1228, -77], [1224, -65], [1225, -40], [1227, -28], [1222, -14], [1205, -4]], 4],
      [[[1247, -20], [1238, -22], [1226, -24]], 5],
      [[[1247, -20], [1262, 2], [1268, 8]], 3.5],
      [[[1286, -50], [1268, -56], [1246, -58], [1224, -55]], 5],
      [[[1262, 18], [1244, 20], [1226, 20], [1210, 16]], 4],
      [[[1246, -106], [1266, -106]], 14],
    ];
    c.lineJoin = c.lineCap = "round";
    for (const [color, extra] of [["#6f675b", 0.7], ["#b3a68f", 0]]) for (const [pts, w] of paths) {
      trace(pts);
      c.strokeStyle = color;
      c.lineWidth = w + extra;
      c.stroke();
    }
    // joints of the paving, only over the paths
    c.globalCompositeOperation = "source-atop";
    for (const [pts, w] of paths) {
      c.save();
      trace(pts);
      c.lineWidth = w;
      const pat = document.createElement("canvas");
      pat.width = pat.height = 40;
      const p = pat.getContext("2d");
      p.strokeStyle = "rgba(70,60,46,.55)";
      p.lineWidth = 1.6;
      p.strokeRect(0, 0, 20, 20);
      p.strokeRect(20, 20, 20, 20);
      p.fillStyle = "rgba(255,244,220,.16)";
      p.fillRect(20, 0, 20, 20);
      const f = c.createPattern(pat, "repeat");
      f.setTransform(new DOMMatrix().scale(0.05));
      c.strokeStyle = f;
      c.stroke();
      c.restore();
    }
  });
  done = place("cumbre");
  const plaza = (() => {
    const geo = new THREE.ShapeGeometry(new THREE.Shape(TERRACE.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, TOP + 0.02, 0);
    const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - planBox.x0) / planBox.w, 1 - (p.getZ(i) - planBox.z0) / planBox.h);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: plan, roughness: 0.94 }));
    m.receiveShadow = true;
    return m;
  })();
  for (let i = 1; i <= WALLED; i++) {
    const [ax, az] = TERRACE[i - 1], [bx, bz] = TERRACE[i];
    const len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(-(bz - az), bx - ax), mx = (ax + bx) / 2, mz = (az + bz) / 2;
    stand(mx, mz, yaw);
    const L = len / 2;
    box("stone", -L - 0.2, L + 0.2, -LOW - 3, 0.5, -0.3, 0.3, STONE);
    box("plain", -L - 0.22, L + 0.22, 0.5, 0.6, -0.36, 0.36, 0xc9c0ae);
    box("steel", -L, L, 1.04, 1.1, -0.04, 0.04, GREEN);
    const k = Math.ceil(len / 2);
    for (let j = 0; j <= k; j++) box("steel", -L + (len * j) / k - 0.03, -L + (len * j) / k + 0.03, 0.6, 1.06, -0.03, 0.03, GREEN);
    solidAt(mx, mz, L + 0.2, 0.32, yaw);
  }

  // the cross
  stand(1214, 21.5, 1.4);
  box("stone", -2, 2, -0.2, 0.9, -2, 2, STONE);
  box("stone", -1.3, 1.3, 0.9, 1.6, -1.3, 1.3, STONE);
  box("white", -0.5, 0.5, 1.6, 15, -0.5, 0.5, 0xffffff);
  box("white", -3.7, 3.7, 10.6, 11.6, -0.48, 0.48, 0xffffff);
  solidAt(1214, 21.5, 2, 2, 1.4);

  // Cristo Redentor, on his pillar, facing the city
  stand(1200.5, -18.5, Math.PI / 2 - 0.1);
  box("stone", -1.5, 1.5, -0.2, 0.8, -1.5, 1.5, STONE);
  add("white", new THREE.CylinderGeometry(0.62, 1.05, 5.4, 4).rotateY(Math.PI / 4).translate(0, 3.5, 0), 0xf2efe6);
  box("white", -0.65, 0.65, 6.2, 6.45, -0.65, 0.65, 0xf2efe6);
  lathe("white", 0, 0, [[0.52, 6.45], [0.46, 6.9], [0.36, 7.7], [0.34, 8.2], [0.42, 8.75], [0.36, 9.0], [0.13, 9.12], [0.11, 9.24]], 0xf6f3ea);
  add("white", new THREE.SphereGeometry(0.2, 12, 10).scale(0.9, 1.15, 1).translate(0, 9.42, 0), 0xf6f3ea);
  for (const s of [-1, 1]) {
    tube("white", [s * 0.28, 8.82, 0], [s * 1.35, 8.62, -0.12], 0.2, 0.12, 0xf6f3ea);
    add("white", new THREE.BoxGeometry(0.75, 0.6, 0.1).translate(s * 0.75, 8.42, 0), 0xf6f3ea);
    add("white", new THREE.SphereGeometry(0.1, 8, 6).translate(s * 1.45, 8.6, -0.13), 0xf6f3ea);
  }
  solidAt(1200.5, -18.5, 1.5, 1.5, 0.2);

  // SALTA, in letters as tall as a person, for the photo with the city behind
  {
    const yaw = Math.PI / 2 + 0.32, cx = 1201.5, cz = -3.5;
    stand(cx, cz, yaw);
    box("stone", -5.4, 5.4, -0.2, 0.35, -0.6, 0.6, STONE);
    const W = 1.6, T = 0.4, F = {
      S: [[0, W, 2 - T, 2], [0, T, 1, 2], [0, W, 0.8, 1.2], [W - T, W, 0, 1.2], [0, W, 0, T]],
      A: [[0, T, 0, 2], [W - T, W, 0, 2], [0, W, 2 - T, 2], [0, W, 0.7, 1.1]],
      L: [[0, T, 0, 2], [0, W, 0, T]],
      T: [[0, W, 2 - T, 2], [W / 2 - T / 2, W / 2 + T / 2, 0, 2]],
    };
    [..."SALTA"].forEach((l, i) => {
      for (const [a, b, y0, y1] of F[l]) box("red", -4.9 + i * 2.05 + a, -4.9 + i * 2.05 + b, 0.35 + y0, 0.35 + y1, -0.28, 0.28, 0xb3122a);
    });
    solidAt(cx, cz, 5.4, 0.6, yaw);
  }

  // the waterfall: stone steps with water over them, and its pool
  {
    const yaw = -1.25, cx = 1211, cz = -42;
    stand(cx, cz, yaw);
    for (let i = 0; i < 5; i++) {
      const h = 4.6 - i * 0.95, z = -2.6 + i * 1.05, w = 4.6 + i * 0.5;
      box("stone", -w, w, -0.2, h, z - 0.55, z + 0.5, STONE);
      box("water", -w + 1.1, w - 1.1, h, h + 0.05, z - 0.5, z + 0.56, 0xffffff);
      box("water", -w + 1.1, w - 1.1, Math.max(0.25, h - 0.95), h + 0.05, z + 0.5, z + 0.56, 0xffffff);
      for (const s of [-1, 1]) add("stone", new THREE.IcosahedronGeometry(0.85, 0).scale(1, 0.8, 0.8).translate(s * (w - 0.5), h + 0.15, z), 0xbdb09b);
    }
    box("stone", -6.6, 6.6, -0.2, 0.45, 2.1, 5.2, STONE);
    box("water", -6.2, 6.2, 0.46, 0.5, 2.2, 4.8, 0x8fb6c0);
    solidAt(cx + Math.sin(yaw) * 1, cz + Math.cos(yaw) * 1, 6.7, 4.2, yaw);
  }

  // confitería, restaurant and craft stalls: white walls, tiled roofs, big windows
  const house = (cx, cz, w, d, h, yaw) => {
    stand(cx, cz, yaw);
    const x = w / 2, z = d / 2;
    box("plain", -x, x, -0.3, h, -z, z, 0xe8dfca);
    box("stone", -x - 0.06, x + 0.06, -0.3, 0.8, -z - 0.06, z + 0.06, STONE);
    const k = Math.round(w / 2.6);
    for (let i = 0; i < k; i++) for (const s of [-1, 1]) {
      const c = -x + ((i + 0.5) * w) / k;
      box("lamp", c - 0.85, c + 0.85, 1, 2.5, s * z - 0.05, s * z + 0.05, 0x3a4a50);
      box("plain", c - 0.95, c + 0.95, 2.5, 2.62, s * z - 0.1, s * z + 0.1, WOOD);
      box("plain", c - 0.03, c + 0.03, 1, 2.5, s * z - 0.08, s * z + 0.08, WOOD);
    }
    const e = 0.9, r = h + d * 0.24;
    const roof = new THREE.ExtrudeGeometry(new THREE.Shape([[-z - e, h - 0.12], [z + e, h - 0.12], [z + e, h + 0.06], [0, r + 0.2], [-z - e, h + 0.06]].map(([a, b]) => new THREE.Vector2(a, b))), { depth: w + e * 1.4, bevelEnabled: false });
    add("plain", roof.translate(0, 0, -x - e * 0.7).rotateY(Math.PI / 2), TILE);
    solidAt(cx, cz, x, z, yaw);
  };
  house(1221, 1.5, 10, 9, 3.4, 0.6);
  house(1218, -90, 31, 9.5, 3.8, 0.46);
  house(1255, -99, 19, 4.6, 2.9, 0.18);
  for (const [x, z] of [[1211.5, 8], [1215, 12.5], [1210, 2.5], [1204, -86 + 18], [1210, -70.5]]) { // tables with their umbrella
    stand(x, z, x);
    tube("steel", [0, 0, 0], [0, 2.4, 0], 0.03, 0.03, IRON, 6);
    lathe("plain", 0, 0, [[1.45, 2.05], [0.05, 2.6]], x % 2 > 1 ? 0xb3122a : 0xefe6d2, 8);
    lathe("plain", 0, 0, [[0.02, 0.74], [0.55, 0.74], [0.55, 0.7]], 0xe6e2d8, 14);
    for (let i = 0; i < 4; i++) box("plain", Math.cos(i * 1.57) * 0.95 - 0.2, Math.cos(i * 1.57) * 0.95 + 0.2, 0, 0.45, Math.sin(i * 1.57) * 0.95 - 0.2, Math.sin(i * 1.57) * 0.95 + 0.2, WOOD);
    solidAt(x, z, 0.5, 0.5, 0);
  }

  // the amphitheatre: half rings of stone round a small stage
  stand(1258, -118.5, 0);
  for (let i = 0; i < 4; i++) {
    const r = 5 + i * 1.1, h = 0.4 * (i + 1);
    const s = new THREE.Shape();
    s.absarc(0, 0, r + 1.1, Math.PI, Math.PI * 2, false);
    s.absarc(0, 0, r, Math.PI * 2, Math.PI, true);
    add("stone", new THREE.ExtrudeGeometry(s, { depth: h + 0.2, bevelEnabled: false, curveSegments: 18 }).rotateX(-Math.PI / 2).translate(0, -0.2, 0), STONE);
  }
  for (const [x, z, hx, hz, yaw] of [[0, 7, 4.2, 2, 0], [-5.6, 4.2, 2.2, 2.2, 0.8], [5.6, 4.2, 2.2, 2.2, 0.8]]) solidAt(1258 + x, -118.5 + z, hx, hz, yaw);
  lathe("check", 0, 0, [[0, 0.12], [3.4, 0.12], [3.4, -0.1]], 0xffffff, 24);

  // coin telescopes and benches along the wall, lamps
  for (const [x, z] of [[1194.6, -30], [1194.9, -37], [1204, 13], [1208.6, 21.5]]) {
    stand(x, z, Math.PI / 2 - 0.2);
    tube("steel", [0, 0, 0], [0, 1.25, 0], 0.1, 0.07, STEEL, 10);
    add("steel", new THREE.CylinderGeometry(0.1, 0.15, 0.6, 12).rotateX(Math.PI / 2 - 0.1).translate(0, 1.42, 0), 0x2b5f8a);
    solidAt(x, z, 0.2, 0.2, 0);
  }
  for (const [x, z, yaw] of [[1199, -29, 1.5], [1199, -36, 1.5], [1209.5, -14, 1.2], [1213, -5, 1.2], [1240, -14, 0.4], [1236, 14, 0], [1230, -60, 1.6], [1265, -62, 0]]) {
    stand(x, z, yaw);
    box("plain", -0.95, 0.95, 0.42, 0.5, -0.24, 0.24, WOOD);
    box("plain", -0.95, 0.95, 0.62, 0.95, -0.3, -0.24, WOOD);
    for (const s of [-0.75, 0.75]) box("steel", s - 0.04, s + 0.04, 0, 0.9, -0.31, -0.25, IRON), box("steel", s - 0.04, s + 0.04, 0, 0.42, 0.14, 0.2, IRON), box("steel", s - 0.04, s + 0.04, 0.36, 0.42, -0.28, 0.2, IRON);
    solidAt(x, z, 0.95, 0.3, yaw);
  }
  const LAMPS = [[1206, 16], [1197.4, -11], [1198, -24], [1199, -46], [1194, -64], [1216, -72], [1228, -48], [1230, -20], [1244, 14], [1240, -84], [1268, -52], [1270, -86], [1262, 6]];
  for (const [x, z] of LAMPS) {
    stand(x, z);
    tube("steel", [0, 0, 0], [0, 3.4, 0], 0.08, 0.05, IRON, 8);
    add("lamp", new THREE.SphereGeometry(0.24, 12, 8).translate(0, 3.6, 0), 0xf7f0dd);
    solidAt(x, z, 0.1, 0.1, 0);
  }

  // red and white aerial tower
  const mast = [1271.5, -106.5];
  stand(...mast);
  for (let i = 0; i < 10; i++) {
    const w = (k) => 1.5 - k * 0.125, y = i * 3.1, color = i % 2 ? 0xe9e6dc : 0xc22f22;
    for (let c = 0; c < 4; c++) {
      const p = (k, l) => [[-1, -1], [1, -1], [1, 1], [-1, 1]][l % 4].map((s) => s * w(k));
      const [ax, az] = p(i, c), [bx, bz] = p(i + 1, c), [nx, nz] = p(i + 1, c + 1);
      tube("steel", [ax, y, az], [bx, y + 3.1, bz], 0.07, 0.07, color, 5);
      tube("steel", [ax, y, az], [nx, y + 3.1, nz], 0.04, 0.04, color, 4);
      tube("steel", [bx, y + 3.1, bz], [nx, y + 3.1, nz], 0.04, 0.04, color, 4);
    }
  }
  solidAt(...mast, 1.6, 1.6, 0);

  // name of the hill by the car park
  stand(1276, -48, Math.PI / 2 + 0.1);
  for (const s of [-2.1, 2.1]) box("steel", s - 0.08, s + 0.08, 0, 3.3, -0.08, 0.08, IRON);
  box("plain", -2.6, 2.6, 1.9, 3.3, -0.05, 0.05, GREEN);
  solidAt(1276, -48, 2.2, 0.15, Math.PI / 2 + 0.1);
  g = done();
  g.add(plaza);
  sign(g, "Cerro San Bernardo", 5, 1.3, 1276 + 0.08, TOP + 2.6, -48 - 0.01, Math.PI / 2 + 0.1, { small: "1450 metros sobre el nivel del mar" });
  sign(g, "CONFITERÍA", 4.2, 0.6, 1221 + Math.sin(0.6) * 4.62 - 0.02, TOP + 3.0, 1.5 + Math.cos(0.6) * 4.62, 0.6, { bg: "#7a1f22" });
  sign(g, "RESTAURANTE", 5, 0.6, 1218 + Math.sin(0.46) * 4.88, TOP + 3.25, -90 + Math.cos(0.46) * 4.88, 0.46, { bg: "#7a1f22" });
  sign(g, "ARTESANÍAS", 4.2, 0.5, 1255 + Math.sin(0.18) * 2.42, TOP + 2.75, -99 + Math.cos(0.18) * 2.42, 0.18, { bg: "#7a1f22" });

  const glow = (map, x, y, z, size) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    s.position.set(x, y, z);
    s.scale.set(size, size, 1);
    scene.add(s);
    return s;
  };
  const crossGlow = glow(glowWhite, 1214, TOP + 10.5, 21.5, 34);
  const beacon = glow(glowRed, mast[0], TOP + 31.6, mast[1], 10);

  // ---- trees of the top ----
  const kinds = ["green", "green", "green", "lapacho_pink", "green", "jacaranda", "green", "lapacho_yellow"];
  [[1238, -4], [1232, 8], [1247, 6], [1252, 14], [1257, -4], [1239, 22], [1218, -30], [1216, -56], [1206, -62], [1234, -44], [1239, -66], [1250, -72], [1262, -74], [1270, -70],
    [1246, -48], [1258, -62], [1232, -72], [1246, -80], [1212, -78], [1236, -110], [1240, -120], [1276, -100], [1274, -78], [1270, 4], [1222, 26], [1196, -80], [1198, -90], [1225, 14],
  ].forEach(([x, z], i) => trees.push({ x, z, y: TOP, kind: kinds[i % 8], scale: 0.72 + ((i * 5) % 7) * 0.05 }));

  // ---- the green of the slopes: the hill is woodland, except under the cable ----
  {
    const ball = new THREE.IcosahedronGeometry(1, 1), B = ball.attributes, keep = [];
    for (let i = 0; i < B.position.count; i += 3) if (Math.max(B.position.getY(i), B.position.getY(i + 1), B.position.getY(i + 2)) > -0.2) keep.push(i, i + 1, i + 2);
    const geo = new THREE.BufferGeometry(); // without the part that is under the ground
    for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]])
      geo.setAttribute(name, new THREE.Float32BufferAttribute(keep.flatMap((i) => [...B[name].array.slice(i * size, (i + 1) * size)]), size));
    const p = geo.attributes.position, n = geo.attributes.normal, bumps = new Map();
    for (let i = 0; i < p.count; i++) {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map((a) => a.toFixed(2)).join();
      if (!bumps.has(key)) bumps.set(key, 0.8 + rnd() * 0.36);
      const k = bumps.get(key);
      n.setXYZ(i, p.getX(i), p.getY(i) + 0.25, p.getZ(i));
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    const leaves = canvas(256, 256, (c) => {
      c.fillStyle = "#39443a";
      c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 2600; i++) {
        const l = 30 + (i / 2600) * 45 + rnd() * 25, x = rnd() * 256, y = rnd() * 256, r = 3 + rnd() * 5, t = rnd() * 3;
        c.fillStyle = `hsl(${84 + rnd() * 26},${18 + rnd() * 22}%,${l}%)`;
        for (const ox of [0, 256, -256]) {
          c.beginPath();
          c.ellipse(x + ox, y, r, r * 0.55, t, 0, 7);
          c.fill();
        }
      }
    }, true);
    leaves.repeat.set(3, 2);
    const mat = new THREE.MeshStandardMaterial({ map: leaves, bumpMap: leaves, bumpScale: 5, roughness: 0.95 });
    const TILE_M = 320, STEP = 11;
    for (let tx = 700; tx < 1660; tx += TILE_M) for (let tz = -740; tz < 540; tz += TILE_M) {
      const list = [];
      for (let x = tx; x < tx + TILE_M; x += STEP) for (let z = tz; z < tz + TILE_M; z += STEP) {
        const bx = x + rnd() * STEP, bz = z + rnd() * STEP, big = rnd();
        const h = getHeightAt(bx, bz);
        if (h < 46 || rnd() > Math.min(0.92, (h - 40) / 40)) continue;
        if (bx > 1160 && bx < 1312 && bz > -128 && bz < 54) continue;
        const X = (bx - O.x) * C - (bz - O.z) * S, Z = (bx - O.x) * S + (bz - O.z) * C;
        if (Math.abs(Z) < 8 && X > 0 && X < 1050) continue;
        if (bx > 1090 && bx < 1180 && bz > -140 && bz < 80 && h > 246) continue; // not in front of the view
        if (blocked(bx, bz, 7)) continue;
        list.push([bx, h, bz, 3.4 + big * 3.2]);
      }
      if (!list.length) continue;
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      m.name = "sanbernardo-monte";
      list.forEach(([x, y, z, s], i) => {
        m.setMatrixAt(i, m4.compose(v.set(x, y + s * 0.3, z), q.setFromAxisAngle(up, rnd() * 6.28), new THREE.Vector3(s, s * (0.75 + rnd() * 0.35), s)));
        m.setColorAt(i, tint.setHSL(0.22 + rnd() * 0.09, 0.32 + rnd() * 0.18, 0.24 + rnd() * 0.16));
      });
      scene.add(m);
    }
  }

  const inLineFrame = (x, z) => [(x - O.x) * C - (z - O.z) * S, (x - O.x) * S + (z - O.z) * C];
  const inside = (h, X, Z) => X > h.X0 && X < h.X1 && Z > h.Z0 && Z < h.Z1;
  const spot = (X, Z, y, yaw) => ({ x: world(X, Z)[0], z: world(X, Z)[1], y, yaw });

  return {
    colliders,
    trees,
    light: [1213, TOP + 15, -10], // warm light over the terrace at night
    // floors that are not the ground: both halls and the stairs of the upper one
    floorAt(x, z) {
      const [X, Z] = inLineFrame(x, z);
      if (X < -22 || X > 1036 || Z < -8 || Z > 10) return undefined;
      if (inside(STAIR, X, Z)) return TOP + (4 * (X - STAIR.X0)) / (STAIR.X1 - STAIR.X0);
      if (inside({ X0: STAIR.X1, X1: HALL_T.door[1] + 0.1, Z0: STAIR.Z0, Z1: STAIR.Z1 }, X, Z)) return FLOOR_T;
      if (inside(HALL_T, X, Z)) return FLOOR_T;
      return inside(HALL_B, X, Z) ? floorB : undefined;
    },
    // "abajo", "arriba" or null: the platform where the player stands
    platformAt(x, z) {
      const [X, Z] = inLineFrame(x, z);
      return inside(HALL_B, X, Z) ? "abajo" : inside(HALL_T, X, Z) ? "arriba" : null;
    },
    // the nearest cabin that has not left the station yet
    nextCabin(station, x, z) {
      let best = -1, bestD = Infinity;
      cabins.forEach((c, i) => {
        if (station === "abajo" ? c.X > 8 : c.X < HALL_T.X0 + 8) return;
        const d = Math.hypot(c.x - x, c.z - z);
        if (d < bestD) (bestD = d), (best = i);
      });
      return best;
    },
    cabins,
    // has this cabin reached the platform of that station
    arrived: (c, station) => (station === "arriba" ? c.X > HALL_T.X0 + 12 : c.X < 3),
    landing: { // out of the door, away from the cabins; upstairs, looking down the steps
      abajo: spot(-11.7, 13.6, getHeightAt(...world(-11.7, 13.6)), YAW + Math.PI),
      arriba: spot(1013, 8, FLOOR_T, Math.atan2(C, -S)),
    },
    downhill: Math.atan2(C, -S), // yaw that looks from the hill to the city
    move,
    setNightFactor(k) {
      mats.lamp.emissiveIntensity = k * 1.3;
      mats.white.emissiveIntensity = k * 0.62;
      mats.red.emissiveIntensity = k * 0.6;
      crossGlow.material.opacity = k * 0.5;
      crossGlow.visible = k > 0.05;
      for (const m of signs) m.emissiveIntensity = k * 0.4;
    },
    update(timeSec) {
      beacon.visible = Math.sin(timeSec * 4.5) > 0.15;
      waterTex.offset.y = (timeSec * 0.55) % 1;
    },
  };
}
