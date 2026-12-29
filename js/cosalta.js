import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries } from "../vendor/jsm/utils/BufferGeometryUtils.js";

// Cosalta, Los Lanceros 1450: the dairy plant in its real block. The lot and the way through it (in by Los
// Lanceros, out by Avenida Chile) are the ones of OpenStreetMap; the water tower, the brick fronts and the
// green gates were modelled looking at photos of the street. Everything is drawn here, in the axes of the
// lot: X goes to the street, Z along Los Lanceros to the south, 0,0 is the middle of the gate.

const YAW = 0.155;
const C = Math.cos(YAW), S = Math.sin(YAW);
export const COSALTA_GATE = { x: -1239.8, z: 2038.5 };
const GATE = COSALTA_GATE;
const world = (X, Z) => [GATE.x + X * C + Z * S, GATE.z - X * S + Z * C];
// on Los Lanceros, with the gate and the tower ahead
export const COSALTA_ARRIVAL = { x: world(8.8, -47)[0], z: world(8.8, -47)[1], yaw: 3.06 };
// for the delivery mission: where the 207 waits in the yard, facing the gate, and where the crates are
export const COSALTA_YARD = {
  cosaltaPatio: { x: world(-20, 5)[0], z: world(-20, 5)[1], yaw: Math.atan2(-C, S), foot: false },
  cosaltaDeposito: { x: world(-15.2, -7.2)[0], z: world(-15.2, -7.2)[1], yaw: 0, foot: true },
};
// side of Avenida Chile, which is not parallel to Los Lanceros
const chile = (Z) => -82 - (Z + 48) * 0.559;
const TOWER = [-31.5, 6.2];
const FLOOR = 0.05;

// ---- the brand: our own drawing of the oval with the hand-written name ----------------------------
const LETTERS = [ // [advance, strokes], baseline 0, small letters 100 high
  [128, "M112 -168C140 -214 92 -236 52 -190C2 -130 -8 0 62 0C100 0 124 -22 140 -46"],
  [100, "M58 -98C12 -104 0 0 44 0C92 0 98 -94 56 -98C66 -66 92 -66 112 -80"],
  [92, "M-4 -58C24 -66 44 -88 52 -110C56 -70 92 -44 70 -14C56 5 22 4 12 -14M72 -12C86 -10 96 -24 104 -40"],
  [112, "M80 -84C42 -114 2 -70 6 -30C12 12 58 0 82 -82C72 -40 66 0 90 0C104 0 114 -18 122 -38"],
  [66, "M-2 -38C46 -84 72 -216 44 -216C14 -216 8 -60 18 -22C26 8 52 0 72 -38"],
  [74, "M44 -172C34 -110 18 -50 26 -18C32 8 58 0 80 -38M4 -108L78 -116"],
  [112, "M80 -84C42 -114 2 -70 6 -30C12 12 58 0 82 -82C72 -40 66 0 90 0C104 0 114 -18 122 -38"],
];

export function drawCosaltaLogo(ctx, cx, cy, w) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(w / 1000, w / 1000);
  const oval = (x, y, rx, ry, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const [y0, light, dark, off] of [[-300, "#93d0ed", "#0994d6", -1], [0, "#5cbf13", "#2c721a", 1]]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-520, y0, 1040, 300);
    ctx.clip();
    oval(10, 0, 490, 258, light);
    oval(-24, off * -4, 462, 236, dark);
    ctx.restore();
  }
  oval(-58, 0, 436, 222, "#fff");
  oval(-58, 0, 422, 208, "#d61909");
  ctx.strokeStyle = "#fff";
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.lineWidth = 25;
  const wide = LETTERS.reduce((s, l) => s + l[0], 0);
  ctx.translate(-58 - wide * 0.54, 76);
  ctx.scale(1.08, 1.08);
  ctx.transform(1, 0, -0.12, 1, 0, 0);
  for (const [advance, d] of LETTERS) {
    ctx.stroke(new Path2D(d));
    ctx.translate(advance, 0);
  }
  ctx.restore();
}

function canvas(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// a red crate of milk, carried on the right shoulder
export function createCrate() {
  const crate = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xcf2318, roughness: 0.7 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f3f1, roughness: 0.6 });
  const box = (w, h, d, x, y, z, m) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = true;
    crate.add(b);
  };
  box(0.5, 0.03, 0.36, 0, 0, 0, red);
  for (const y of [0.07, 0.17, 0.26]) {
    for (const s of [-1, 1]) {
      box(0.5, 0.055, 0.02, 0, y, s * 0.17, red);
      box(0.02, 0.055, 0.36, s * 0.24, y, 0, red);
    }
  }
  for (let i = 0; i < 8; i++) box(0.09, 0.28, 0.12, -0.165 + (i % 4) * 0.11, 0.16, i < 4 ? -0.075 : 0.075, white);
  crate.position.set(0.33, 1.47, 0);
  crate.rotation.set(0, Math.PI / 2, 0);
  crate.visible = false;
  return crate;
}

export function buildCosalta(scene, getHeightAt, drape) {
  let seed = 1450;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const group = new THREE.Group();
  group.name = "cosalta";
  group.position.set(GATE.x, 0, GATE.z);
  group.rotation.y = YAW;
  scene.add(group);
  const ground = (X, Z) => getHeightAt(...world(X, Z));

  // ---- materials ----
  const tile = (t) => ((t.wrapS = t.wrapT = THREE.RepeatWrapping), t);
  const brickTex = tile(canvas(512, 512, (g) => { // 2 x 2 m
    g.fillStyle = "#8d8175";
    g.fillRect(0, 0, 512, 512);
    const h = 512 / 26, w = 64;
    for (let r = 0; r < 26; r++) for (let i = -1; i < 8; i++) {
      const v = rnd();
      g.fillStyle = `hsl(${13 + v * 7},${36 + rnd() * 12}%,${35 + rnd() * 12}%)`;
      g.fillRect(i * w + (r % 2) * 32 + 2, r * h + 1.6, w - 4, h - 3.4);
    }
  }));
  const sheetTex = tile(canvas(128, 16, (g) => { // 1 m of ribs
    const f = g.createLinearGradient(0, 0, 128, 0);
    for (let i = 0; i <= 16; i++) f.addColorStop(i / 16, i % 4 === 0 ? "#9a9a9a" : i % 4 === 2 ? "#ffffff" : "#e0e0e0");
    g.fillStyle = f;
    g.fillRect(0, 0, 128, 16);
  }));
  const mats = {
    brick: new THREE.MeshStandardMaterial({ vertexColors: true, map: brickTex, roughness: 0.92 }),
    sheet: new THREE.MeshStandardMaterial({ vertexColors: true, map: sheetTex, roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide }),
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }),
    steel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.7 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, emissive: 0xffdf9c, emissiveIntensity: 0 }),
    lamp: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, emissive: 0xe8f2ff, emissiveIntensity: 0 }),
  };

  // ---- building blocks: everything ends in one mesh per material ----
  const parts = Object.fromEntries(Object.keys(mats).map((k) => [k, []]));
  const at = new THREE.Matrix4();
  const tint = new THREE.Color();
  const add = (mat, geo, color, metres = true) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    const scale = mat === "brick" ? 0.5 : 1;
    tint.set(color);
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      col.set([tint.r, tint.g, tint.b], i * 3);
      if (!metres) continue;
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ay > ax && ay > az) uv.setXY(i, p.getX(i) * scale, p.getZ(i) * scale);
      else uv.setXY(i, (ax > az ? p.getZ(i) : p.getX(i)) * scale, p.getY(i) * scale);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts[mat].push(g.applyMatrix4(at));
  };
  const box = (mat, x0, x1, y0, y1, z0, z1, color) =>
    add(mat, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color);
  const tube = (mat, a, b, r0, r1, color, n = 14) => {
    const from = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(from);
    const g = new THREE.CylinderGeometry(r1, r0, dir.length(), n);
    g.translate(0, dir.length() / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    add(mat, g.translate(...a), color);
  };
  const lathe = (mat, x, z, prof, color, n = 28) => add(mat, new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), n).translate(x, 0, z), color);
  // what follows is drawn around X, Z on the ground there
  const stand = (X, Z, yaw = 0) => at.makeRotationY(yaw).setPosition(X, ground(X, Z), Z);

  const colliders = [];
  const solid = (X0, X1, Z0, Z1, yaw = 0) => {
    const [x, z] = world((X0 + X1) / 2, (Z0 + Z1) / 2);
    const hx = (X1 - X0) / 2, hz = (Z1 - Z0) / 2;
    colliders.push({ x, z, hx, hz, cos: Math.cos(YAW + yaw), sin: Math.sin(YAW + yaw), radius: Math.hypot(hx, hz) });
  };

  const GREEN = 0x1f5a3a, OLIVE = 0x5d6b45, WHITE = 0xe9e6de, BEIGE = 0xd9cfba, GREY = 0xa3a5a4, STEEL = 0xcdd3d8, CEMENT = 0x8f8d86;

  // a brick front between two points of the lot, looking to its left: base, green posts, white crown
  const front = (x0, z0, x1, z1, h, { windows = [], crown = 0.8, post = 7.5 } = {}) => {
    const len = Math.hypot(x1 - x0, z1 - z0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    stand(mx, mz, Math.atan2(-(z1 - z0), x1 - x0));
    const L = len / 2;
    box("brick", -L, L, -1.5, h - crown, -0.14, 0.14, 0xffffff);
    box("plain", -L, L, -1.5, 0.55, -0.2, 0.2, OLIVE);
    if (crown) box("plain", -L, L, h - crown, h, -0.18, 0.18, WHITE);
    const n = Math.max(1, Math.round(len / post));
    for (let i = 0; i <= n; i++) {
      const x = -L + (len * i) / n;
      box("plain", Math.max(-L, x - 0.17), Math.min(L, x + 0.17), 0, h - crown, -0.23, 0.23, OLIVE);
    }
    for (const [x, w, y = 2.35, hh = 0.75] of windows) {
      for (const s of [-1, 1]) {
        box("glass", x - w / 2, x + w / 2, y, y + hh, s * 0.15 - 0.02, s * 0.15 + 0.02, 0x27333a);
        for (let b = 0; b <= w / 0.22; b++) box("plain", x - w / 2 + b * 0.22 - 0.015, x - w / 2 + b * 0.22 + 0.015, y, y + hh, s * 0.24 - 0.02, s * 0.24 + 0.02, GREEN);
        for (const e of [y - 0.05, y + hh]) box("plain", x - w / 2 - 0.05, x + w / 2 + 0.05, e, e + 0.06, s * 0.21 - 0.06, s * 0.21 + 0.06, GREEN);
      }
    }
  };
  const flat = (points, y, mat, color) => { // roof of any outline
    const g = new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z))));
    at.makeTranslation(0, y, 0);
    add(mat, g.rotateX(-Math.PI / 2), color);
  };

  // ---- fronts on Los Lanceros ----
  const y0 = ground(-6, -26);
  front(0, -48, 0, -5, 4.4, { windows: [[-17, 1.5], [-13.5, 1.5], [-7.5, 1.5], [-3, 1.5], [2.5, 2.6], [9, 1.5], [17, 3]] });
  front(0, -5, -12, -5, 4.4, { windows: [[-2.4, 2.4]] });
  front(-12, -5, -12, -18, 4.4);
  flat([[0, -48], [0, -5], [-12, -5], [-12, -48]], y0 + 3.9, "sheet", GREY);
  for (const z of [-41, -31]) { // air conditioners
    stand(0.3, z);
    box("plain", -0.15, 0.25, 2.5, 3.1, -0.45, 0.45, 0xdedede);
    box("plain", 0.25, 0.27, 2.57, 3.03, -0.25, 0.25, 0x6d7072);
  }
  solid(-12.2, 0.2, -48.2, -4.8);
  // offices and shop, south of the gate
  front(0, 20.6, 0, 5.6, 4, { windows: [[3.4, 2.4], [-2.4, 2.4]], crown: 0.6 });
  front(0, 5.6, -9, 5.6, 4, { windows: [[-2.7, 1.8, 1.2, 1.3], [2.8, 1.8, 1.2, 1.3]], crown: 0.6 });
  front(-9, 5.6, -9, 20.6, 4, { windows: [[-3, 2.4]], crown: 0.6 });
  flat([[0, 5.6], [0, 20.6], [-9, 20.6], [-9, 5.6]], ground(-4.5, 13) + 3.7, "sheet", GREY);
  stand(-4.5, 5.6);
  box("plain", -0.55, 0.55, 0, 2.2, -0.3, 0, GREEN);
  box("plain", -4.4, 4.4, 2.95, 3.1, -1.7, 0, WHITE);
  for (const x of [-4.2, 4.2]) box("plain", x - 0.05, x + 0.05, 0, 2.95, -1.65, -1.55, GREEN);
  solid(-9.2, 0.2, 5.4, 20.8);

  // ---- brick front on Leguizamón and sheds behind it ----
  front(-82, -48, 0, -48, 6, { crown: 0.5, post: 8, windows: [[-26, 3, 4], [-10, 3, 4], [6, 3, 4], [22, 3, 4]] });
  front(-12, -43, -82, -43, 6, { crown: 0.5, post: 9 });
  flat([[-82, -48], [-12, -48], [-12, -43], [-82, -43]], ground(-47, -45) + 5.7, "sheet", GREY);
  solid(-82, -12, -48.2, -42.8);

  // ---- white store and the yard of crates ----
  stand(-21.5, -30.5);
  box("sheet", -9.5, 9.5, -1.5, 8, -12.5, 12.5, 0xe4e6e6);
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(10, 0.12, 25.8);
    add("sheet", g.rotateZ(-s * 0.14).translate(s * 4.9, 8.65, 0), 0xf1f3f3);
  }
  for (const z of [-12.5, 12.5]) {
    const g = new THREE.ShapeGeometry(new THREE.Shape([[-9.5, 8], [9.5, 8], [0, 9.3]].map((p) => new THREE.Vector2(...p))));
    add("sheet", g.translate(0, 0, z), 0xe4e6e6);
  }
  for (const x of [-4.8, 4.2]) {
    box("sheet", x - 2, x + 2, 0, 4.2, 12.5, 12.62, 0x7f9db3);
    box("plain", x - 2.15, x + 2.15, 4.2, 4.4, 12.5, 12.75, 0x2d6f9c);
  }
  solid(-31, -12, -43, -18);
  stand(-20, -11);
  box("sheet", -7, 7, 5, 5.1, -7, 5.4, 0x2f6f9f);
  for (const x of [-6.9, 0, 6.9]) for (const z of [-1, 5.3]) box("steel", x - 0.08, x + 0.08, 0, 5, z - 0.08, z + 0.08, 0x8d979e);
  for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) {
    const high = 3 + Math.floor(rnd() * 4), x = -5.4 + i * 0.68, z = -2.2 + j * 0.56;
    for (let k = 0; k < high; k++) box("plain", x, x + 0.6, k * 0.33, k * 0.33 + 0.29, z, z + 0.48, k % 5 === 4 ? 0xb01b14 : 0xcf2318);
  }
  for (let k = 0; k < 7; k++) box("plain", 2.4, 3.6, k * 0.15, k * 0.15 + 0.1, -1.6, -0.4, 0xa8845a);
  solid(-25.6, -19.1, -13.4, -10.2);
  solid(-17.7, -16.3, -12.7, -11.3);

  // ---- the plant ----
  const block = (X0, X1, Z0, Z1, h, color = BEIGE) => {
    stand((X0 + X1) / 2, (Z0 + Z1) / 2);
    const a = (X1 - X0) / 2, b = (Z1 - Z0) / 2;
    box("plain", -a, a, -1.5, h, -b, b, color);
    box("plain", -a - 0.08, a + 0.08, -1.5, 0.9, -b - 0.08, b + 0.08, 0x9fb0b8);
    for (const [p, q, r, s] of [[-a, a, -b, -b + 0.25], [-a, a, b - 0.25, b], [-a, -a + 0.25, -b, b], [a - 0.25, a, -b, b]]) box("plain", p, q, h, h + 0.6, r, s, WHITE);
    solid(X0, X1, Z0, Z1);
  };
  block(-68, -34, -43, -18, 7.2);
  for (const [x, z] of [[-10, -6], [4, 3], [9, -7]]) box("plain", x - 1.6, x + 1.6, 7.2, 8.6, z - 1.2, z + 1.2, 0xb9bcbc);
  block(-43, -34, -18, -5, 5, 0xc9c6bd);
  for (let i = 0; i < 4; i++) { // condensers
    box("plain", -3.4, 3.4, 5.3, 6.9, -5.6 + i * 2.9, -3.4 + i * 2.9, 0xb4babd);
    for (const x of [-1.8, 1.8]) tube("steel", [x, 6.9, -4.5 + i * 2.9], [x, 7.15, -4.5 + i * 2.9], 0.85, 0.85, 0x5f676c, 16);
  }
  block(-68, -43, -18, 5, 8.6);
  for (let i = 0; i < 3; i++) { // the three white tanks on the roof
    const x = 2.2 + i * 3.6;
    const g = new THREE.CapsuleGeometry(1.45, 5, 6, 18);
    add("plain", g.rotateX(Math.PI / 2).translate(x, 11.1, 4.6), 0xeeeeea);
    for (const z of [2.6, 6.6]) box("plain", x - 1.1, x + 1.1, 8.6, 10, z - 0.15, z + 0.15, 0x8b9196);
  }
  lathe("steel", -7, -3, [[1.7, 8.6], [1.7, 11.4], [0.5, 12.3], [0.5, 13.4], [0, 13.4]], 0xb5bbbf);
  for (const x of [-8.5, -1.5, 6.5]) { // loading doors
    box("sheet", x - 1.9, x + 1.9, 0, 4, 11.5, 11.62, 0x8ea2af);
    box("plain", x - 2.5, x + 2.5, 4.3, 4.45, 11.5, 13.2, 0x2d6f9c);
  }
  for (const x of [-5, 2.5]) box("glass", x - 1.1, x + 1.1, 5.6, 6.6, 11.48, 11.54, 0x2b3942);

  // store with the row of vaults
  stand(-77, -11);
  box("plain", -7, 7, -1.5, 5, -15, 15, 0xc7c4ba);
  for (let i = 0; i < 6; i++) {
    const g = new THREE.CylinderGeometry(2.5, 2.5, 14.3, 14, 1, false, 0, Math.PI);
    add("sheet", g.rotateZ(Math.PI / 2).scale(1, 0.62, 1).translate(0, 5, -12.5 + i * 5), 0xeff0ee);
  }
  for (const z of [-9, 0, 9]) box("sheet", -7.1, -7, 0, 3.8, z - 1.8, z + 1.8, 0x7e8a90);
  solid(-84, -70, -26, 4);

  // ---- green sheds of Avenida Chile, with the way out between them ----
  const shed = (points, streetSide) => {
    points.forEach(([x, z], i) => {
      const [x1, z1] = points[(i + 1) % points.length];
      const len = Math.hypot(x1 - x, z1 - z);
      stand((x + x1) / 2, (z + z1) / 2, Math.atan2(-(z1 - z), x1 - x));
      box("brick", -len / 2, len / 2, -1.5, 3.1, -0.12, 0.12, 0xffffff);
      box("sheet", -len / 2, len / 2, 3.1, 7.4, -0.08, 0.08, 0x2f7a48);
      if (i === streetSide) for (let k = 0; k <= 4; k++) box("plain", -len / 2 + (len * k) / 4 - 0.15, -len / 2 + (len * k) / 4 + 0.15, 0, 3.1, -0.2, 0.2, CEMENT);
    });
    const [cx, cz] = points[0];
    flat(points, ground(cx, cz) + 7.2, "sheet", 0x6f8f7d);
  };
  shed([[chile(-16), -16], [chile(-43), -43], [-75, -43], [-75, -26.5], [-86, -26.5], [-86, -16]], 0);
  solid(-85, -75, -43, -26);
  solid(-92, -85, -30, -16);
  solid(-98.5, -92, -20, -16);
  shed([[chile(20.6), 20.6], [chile(-5), -5], [-97, -5], [-97, 20.6]], 0);
  solid(-108, -97, -5, 7);
  solid(-117, -97, 7, 20.6);
  front(-97, 20.6, -9, 20.6, 3, { crown: 0.2, post: 6 });
  solid(-97, -9, 20.4, 20.8);

  // ---- silos, pipes ----
  for (const [X, Z, r, h] of [[-37.2, -1.4, 1.9, 9.6], [-37.4, 3, 1.9, 9.6], [-33.4, -2, 1.4, 7.6]]) {
    stand(X, Z);
    lathe("steel", 0, 0, [[r, -1], [r, h], [r * 0.55, h + 0.75], [0, h + 0.95]], STEEL);
    for (const y of [h * 0.33, h * 0.66]) lathe("steel", 0, 0, [[r + 0.02, y], [r + 0.05, y + 0.05], [r + 0.02, y + 0.1]], 0x9aa2a8);
    solid(X - r * 0.9, X + r * 0.9, Z - r * 0.9, Z + r * 0.9);
  }
  stand(-40, 0.8);
  for (const y of [6.2, 7.1]) for (const z of [-0.5, 0.5]) box("plain", -4, 5.5, y, y + 0.1, z - 0.05, z + 0.05, GREEN);
  for (let i = 0; i < 9; i++) tube("plain", [-4 + i * 1.05, i % 2 ? 6.2 : 7.1, 0.5], [-2.95 + i * 1.05, i % 2 ? 7.1 : 6.2, 0.5], 0.035, 0.035, GREEN, 5);
  for (const z of [-0.25, 0.05, 0.3]) tube("steel", [-4, 7.3, z], [5.5, 7.3, z], 0.09, 0.09, STEEL, 8);

  // ---- the water tower, the thing you see from all over the neighbourhood ----
  stand(...TOWER);
  const LEG = 0x9c9c9a;
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, p = (r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
    tube("plain", p(3.9, -1), p(1.75, 21), 0.42, 0.3, LEG, 8);
    box("plain", p(3.8, 0)[0] - 0.6, p(3.8, 0)[0] + 0.6, -1, 0.35, p(3.8, 0)[2] - 0.6, p(3.8, 0)[2] + 0.6, CEMENT);
    solid(TOWER[0] + p(3.8, 0)[0] - 0.55, TOWER[0] + p(3.8, 0)[0] + 0.55, TOWER[1] + p(3.8, 0)[2] - 0.55, TOWER[1] + p(3.8, 0)[2] + 0.55);
  }
  for (const [y, r] of [[8, 3.2], [14.4, 2.6]]) {
    lathe("plain", 0, 0, [[0.3, y], [r, y], [r, y + 0.32], [0.3, y + 0.32]], 0x7f8482, 20);
    lathe("plain", 0, 0, [[r, y + 1.2], [r + 0.05, y + 1.25], [r, y + 1.3]], LEG, 20);
    for (let i = 0; i < 10; i++) tube("plain", [Math.cos(i * 0.628) * r, y + 0.3, Math.sin(i * 0.628) * r], [Math.cos(i * 0.628) * r, y + 1.25, Math.sin(i * 0.628) * r], 0.03, 0.03, LEG, 5);
  }
  tube("plain", [0, -1, 0], [0, 21, 0], 0.3, 0.3, 0xb9bcbb, 12);
  for (const z of [-0.24, 0.24]) box("plain", 0.62, 0.68, 0, 21, z - 0.03, z + 0.03, 0x6d7374);
  for (let y = 0.4; y < 21; y += 0.45) box("plain", 0.63, 0.67, y, y + 0.04, -0.24, 0.24, 0x6d7374);
  const R = 3.15;
  lathe("plain", 0, 0, [[1.5, 20.6], [2, 20.6], [R, 22.2], [R, 32.2], [R - 0.12, 32.4], [1.4, 33.3], [0, 33.5]], 0xeceae4, 44);
  for (const y of [22.2, 32.1]) lathe("plain", 0, 0, [[R, y], [R + 0.07, y + 0.06], [R, y + 0.12]], 0xb9b8b2, 44);
  tube("plain", [0.6, 33.3, 0], [0.6, 36, 0], 0.04, 0.03, 0x6d7374, 6);
  box("lamp", 0.5, 0.7, 36, 36.25, -0.1, 0.1, 0xd32a1a);

  // ---- lorries ----
  const badges = []; // [matrix, width, height]
  const badge = (x, y, z, turn, w) => badges.push([at.clone().multiply(new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z)), w, w / 2]);
  const lorry = (X, Z, yaw, tanker) => {
    stand(X, Z, yaw);
    const W = 1.22;
    box("plain", -0.95, 0.95, 0.62, 0.9, -4.2, 4.3, 0x23262a);
    box("plain", -W, W, 0.75, 3, -4.6, -2.5, 0xf0f1f0);
    box("plain", -W + 0.12, W - 0.12, 1.85, 2.75, -4.64, -4.58, 0x1c252c);
    for (const s of [-1, 1]) box("plain", s * W - 0.02, s * W + 0.02, 1.85, 2.65, -4.35, -3.35, 0x1c252c);
    box("plain", -W, W, 0.45, 0.85, -4.72, -4.5, 0x34383c);
    box("plain", -0.6, 0.6, 1.15, 1.6, -4.63, -4.58, 0x3c4247);
    for (const z of [-3.5, 2.2, 3.4]) for (const s of [-1, 1]) {
      tube("plain", [s * 0.86, 0.5, z], [s * 1.2, 0.5, z], 0.5, 0.5, 0x17181a, 16);
      tube("steel", [s * 1.2, 0.5, z], [s * 1.22, 0.5, z], 0.27, 0.27, 0xb8bdc1, 12);
    }
    if (tanker) {
      const g = new THREE.CapsuleGeometry(1.02, 5, 5, 24);
      add("steel", g.rotateX(Math.PI / 2).scale(1.14, 0.95, 1).translate(0, 1.98, 1), 0xdfe4e8);
      for (const z of [-0.9, 1, 2.9]) tube("steel", [0, 2.9, z], [0, 3.08, z], 0.3, 0.3, 0xaab0b5, 12);
      for (const s of [-1, 1]) badge(s * 1.18, 2, 1, (s * Math.PI) / 2, 1.7);
    } else {
      box("plain", -1.26, 1.26, 0.95, 3.5, -2.3, 4.35, 0xf4f5f4);
      box("plain", -1.27, 1.27, 0.95, 1.25, -2.31, 4.36, 0x0994d6);
      for (const s of [-1, 1]) badge(s * 1.28, 2.4, 1, (s * Math.PI) / 2, 3.4);
      badge(0, 2.5, 4.37, 0, 1.7);
    }
    solid(X - W, X + W, Z - 4.7, Z + 4.4, yaw);
  };
  lorry(-21.5, -2.6, Math.PI / 2, true);
  lorry(-50, 7.2, Math.PI / 2, false);
  lorry(-61.5, 7.2, -Math.PI / 2, false);

  // ---- gate: posts, bollards, the tall blue sign ----
  for (const [X, Z] of [[-0.1, -4.75], [-0.1, 5.3]]) {
    stand(X, Z);
    box("plain", -0.2, 0.2, -0.5, 3.6, -0.2, 0.2, GREEN);
  }
  for (const [X, Z] of [[1, -4.7], [1, 5.2]]) {
    stand(X, Z);
    for (let i = 0; i < 6; i++) tube("plain", [0, i * 0.18, 0], [0, i * 0.18 + 0.18, 0], 0.13, 0.13, i % 2 ? 0x17181a : 0xf0b01e, 10);
    solid(X - 0.12, X + 0.12, Z - 0.12, Z + 0.12);
  }
  stand(1.2, 7.4);
  box("plain", -0.09, 0.09, -0.5, 9.4, -1.25, -1.07, 0x6e7a80);
  box("plain", -0.06, 0.06, 4.2, 9.2, -1.07, 1.15, 0x4fa3cc);
  solid(1.05, 1.35, 6.1, 6.4);
  // flood lights
  for (const [X, Z, y] of [[-0.4, -5.6, 5.4], [-9.4, 5.2, 5], [-34.2, -4.6, 7], [-55, 5.4, 9.6]]) {
    stand(X, Z);
    box("plain", -0.05, 0.05, y - 1.6, y, -0.05, 0.05, 0x55595c);
    box("lamp", -0.28, 0.28, y, y + 0.4, -0.12, 0.12, 0xf4f4ee);
  }

  for (const [k, list] of Object.entries(parts)) {
    const m = new THREE.Mesh(mergeGeometries(list), mats[k]);
    m.name = `cosalta_${k}`;
    m.castShadow = k !== "glass" && k !== "lamp";
    m.receiveShadow = true;
    group.add(m);
  }

  // ---- signs ----
  const lit = [];
  const signMat = (map, extra) => {
    const m = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.55, ...extra });
    lit.push(m);
    return m;
  };
  const logo = signMat(canvas(1024, 512, (g) => drawCosaltaLogo(g, 512, 256, 1000)), {
    transparent: true, alphaTest: 0.3, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const ty = ground(...TOWER);
  for (const a of [125, 5, 245]) {
    const wide = 1.75, tall = (R * wide) / 2;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.03, R + 0.03, tall, 24, 1, true, (a * Math.PI) / 180 - wide / 2, wide), logo);
    m.position.set(TOWER[0], ty + 28.4, TOWER[1]);
    group.add(m);
  }
  const plates = badges.map(([m, w, h]) => new THREE.PlaneGeometry(w, h).applyMatrix4(m));
  group.add(new THREE.Mesh(mergeGeometries(plates), logo));
  const board = (w, h, map, X, y, Z, yaw) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), signMat(map));
    m.position.set(X, ground(X, Z) + y, Z);
    m.rotation.y = yaw;
    group.add(m);
  };
  const text = (g, s, x, y, size, color, weight = 700) => {
    g.font = `${weight} ${size}px Archivo, Arial, sans-serif`;
    g.fillStyle = color;
    g.textAlign = "center";
    g.fillText(s, x, y);
  };
  const tall = canvas(456, 1024, (g) => {
    const f = g.createLinearGradient(0, 0, 0, 1024);
    f.addColorStop(0, "#7cc4e4");
    f.addColorStop(1, "#2b86b8");
    g.fillStyle = f;
    g.fillRect(0, 0, 456, 1024);
    drawCosaltaLogo(g, 228, 150, 410);
    text(g, "Lácteos", 228, 380, 82, "#ffffff", 800);
    text(g, "de Salta", 228, 466, 82, "#ffffff", 800);
    text(g, "Venta al", 228, 640, 62, "#0b4263", 800);
    text(g, "público", 228, 708, 62, "#0b4263", 800);
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.moveTo(0, 850);
    g.bezierCurveTo(120, 790, 260, 930, 456, 830);
    g.lineTo(456, 1024);
    g.lineTo(0, 1024);
    g.fill();
    text(g, "Los Lanceros 1450", 228, 970, 44, "#0b4263", 700);
  });
  board(2.22, 5, tall, 1.27, 6.7, 7.44, Math.PI / 2);
  board(2.22, 5, tall, 1.13, 6.7, 7.44, -Math.PI / 2);
  board(4.6, 1.15, canvas(1024, 256, (g) => {
    g.fillStyle = "#f4f4ef";
    g.fillRect(0, 0, 1024, 256);
    drawCosaltaLogo(g, 200, 128, 340);
    text(g, "Venta al público", 690, 112, 78, "#1f5a3a", 800);
    text(g, "Lunes a viernes 9 a 16, sábados 9 a 12:30", 690, 184, 30, "#333333", 600);
  }), -4.5, 3.5, 3.86, Math.PI);

  // ---- the two leaves of the gate, which open when somebody comes ----
  const leaves = [];
  for (const s of [-1, 1]) {
    const bars = [];
    const bar = (x0, x1, y1, y2, z0, z1) => bars.push(new THREE.BoxGeometry(x1 - x0, y2 - y1, z1 - z0).translate((x0 + x1) / 2, (y1 + y2) / 2, (z0 + z1) / 2));
    for (const y of [0.15, 1.3, 2.85]) bar(-0.04, 0.04, y, y + 0.09, 0, 4.85);
    for (let i = 0; i <= 26; i++) bar(-0.02, 0.02, 0.15, i % 13 ? 3.05 : 3.2, i * 0.185, i * 0.185 + 0.04);
    const g = mergeGeometries(bars);
    const leaf = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: GREEN, roughness: 0.6, metalness: 0.2 }));
    leaf.castShadow = true;
    leaf.position.set(-0.1, ground(0, s * 4.8), s < 0 ? -4.6 : 5.1);
    if (s > 0) leaf.scale.z = -1;
    leaf.userData.side = s;
    group.add(leaf);
    leaves.push(leaf);
  }

  // ---- floor of the lot ----
  // a bit past the walls, to meet the sidewalks, and down to the street in front of the gate
  const lot = [
    [1.8, -50], [1.8, -11], [4.3, -11], [4.3, 11], [1.8, 11], [1.8, 20.6],
    [chile(20.6) - 2, 20.6], [chile(-50) - 2, -50],
  ];
  const shape = new THREE.Shape(lot.map(([X, Z]) => {
    const [x, z] = world(X, Z);
    return new THREE.Vector2(x, -z);
  }));
  const floorGeo = drape(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2));
  const P = floorGeo.attributes.position, UV = floorGeo.attributes.uv;
  for (let i = 0; i < P.count; i++) {
    P.setY(i, P.getY(i) + FLOOR); // over the asphalt that the map draws through the lot
    const dx = P.getX(i) - GATE.x, dz = P.getZ(i) - GATE.z;
    UV.setXY(i, (dx * C - dz * S + 126) / 132, 1 - (dx * S + dz * C + 51) / 74.25);
  }
  const floorTex = canvas(2048, 1152, (g) => {
    g.fillStyle = "#77777a";
    g.fillRect(0, 0, 2048, 1152);
    for (let i = 0; i < 5200; i++) {
      const v = 95 + rnd() * 50;
      g.fillStyle = `rgba(${v},${v},${v + 2},${0.12 + rnd() * 0.2})`;
      const r = 1 + rnd() * rnd() * 30;
      g.fillRect(rnd() * 2048, rnd() * 1152, r, r * (0.4 + rnd()));
    }
    g.setTransform(2048 / 132, 0, 0, 2048 / 132, (126 * 2048) / 132, (51 * 2048) / 132); // metres of the lot
    g.strokeStyle = "rgba(60,60,64,.5)";
    g.lineWidth = 0.06;
    for (let x = -120; x < 0; x += 6) g.stroke(new Path2D(`M${x} -51V21`));
    for (let z = -4; z < 21; z += 6) g.stroke(new Path2D(`M-120 ${z}H0`));
    g.fillStyle = "#e9e9e4";
    for (let i = 0; i < 8; i++) g.fillRect(-3.6, -4 + i * 1.15, 2.6, 0.6); // crossing at the gate
    for (let i = 0; i < 7; i++) g.fillRect(-14.6, -3.6 + i * 1.15, 2, 0.55);
    g.strokeStyle = "#e2a41c";
    g.lineWidth = 0.18;
    for (const d of ["M-9.6 5V21", "M0 -4.4H-12.6V-6", "M-68 5.9H-34", "M-94 17V-8", "M4 -10.6H0.6V-4.8", "M4 10.6H1.6V6"]) g.stroke(new Path2D(d));
    g.strokeStyle = "#e9e9e4";
    g.lineWidth = 0.12;
    for (let x = -88; x < -12; x += 2.9) g.stroke(new Path2D(`M${x} 20.4V16.4`));
  });
  const floor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({
    map: floorTex, roughness: 0.93, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }));
  floor.name = "cosalta_piso";
  floor.receiveShadow = true;
  scene.add(floor);

  const lampAt = world(-13, 4);
  let open = 0;
  return {
    group,
    colliders,
    light: { x: lampAt[0], y: ground(-13, 4) + 9, z: lampAt[1] },
    trees: [[2.7, -27, 0.7], [2.7, 15, 0.7]].map(([X, Z, scale]) => {
      const [x, z] = world(X, Z);
      return { x, z, y: getHeightAt(x, z), kind: "green", scale };
    }),
    setNightFactor(n) {
      mats.glass.emissiveIntensity = n * 0.4;
      mats.lamp.emissiveIntensity = 0.1 + n * 3;
      for (const m of lit) m.emissiveIntensity = 0.05 + n * 0.4;
    },
    update(px, pz) {
      const d = Math.hypot(px - GATE.x, pz - GATE.z);
      group.visible = d < 1500;
      if (d > 200) return;
      open += ((d < 30 ? 1 : 0) - open) * 0.07;
      for (const l of leaves) l.rotation.y = l.userData.side * open * -1.5;
    },
  };
}
