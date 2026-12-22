import * as THREE from "../vendor/three.module.min.js";
import { setAttached } from "./attach.js";
import { mergeGeometries } from "../vendor/jsm/utils/BufferGeometryUtils.js";

// 3D street-level detail on the row houses: real balconies with iron railings, wooden doors and
// window grilles on the colonial blocks; shop windows, awnings and shop signs on the commercial ones.
// The pieces sit where the facade textures paint their windows, balconies and awnings.
// Everything is instanced in small cells that switch off with distance.

const CELL = 160;

// shop names for the signs: generic trades, nothing real
const SHOPS = [
  "KIOSCO",
  "ALMACÉN",
  "FARMACIA",
  "PANADERÍA",
  "FERRETERÍA",
  "LIBRERÍA",
  "VERDULERÍA",
  "ROTISERÍA",
  "EMPANADAS SALTEÑAS",
  "PELUQUERÍA",
  "ÓPTICA",
  "ZAPATERÍA",
  "HELADERÍA",
  "CARNICERÍA",
  "REGIONALES",
  "LAVADERO",
];
const SIGN_COLORS = ["#7a1e1e", "#14365e", "#1f4d2b", "#2a2a2e", "#8a5a12", "#5b1f4d", "#0f4c5c", "#3b2f2a"];
const AWNING_COLORS = [0x1d3566, 0xa0402a, 0x2f5a35, 0x6b1f24, 0xc7b48a, 0x2b2b30, 0x8c6a2a, 0x24505c];
const DOOR_COLORS = [0x5a3a22, 0x4a2e1c, 0x6b4428, 0x2f3b2a, 0x3a2418, 0x1f2a36];

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")];
}

// atlas: left half wrought-iron railing (transparent gaps), right top window grille, right bottom solid
function makeIronAtlas() {
  const [c, x] = canvas(512, 256);
  x.clearRect(0, 0, 512, 256);
  x.strokeStyle = "#fff";
  x.fillStyle = "#fff";
  // balcony railing (0..256): rails, balusters and scrolls
  x.lineWidth = 7;
  x.strokeRect(4, 6, 248, 244);
  x.lineWidth = 5;
  x.beginPath();
  x.moveTo(0, 40);
  x.lineTo(256, 40);
  x.moveTo(0, 222);
  x.lineTo(256, 222);
  x.stroke();
  x.lineWidth = 4;
  for (let i = 0; i <= 12; i++) {
    const px = 8 + i * 20;
    x.beginPath();
    x.moveTo(px, 40);
    x.lineTo(px, 222);
    x.stroke();
  }
  x.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const px = 28 + i * 40;
    x.beginPath();
    x.arc(px, 80, 12, 0, Math.PI * 2);
    x.stroke();
    x.beginPath();
    x.arc(px, 185, 12, 0, Math.PI * 2);
    x.stroke();
  }
  // window grille (256..512, top 0..200): bars and two cross rails
  x.lineWidth = 6;
  x.strokeRect(262, 4, 244, 192);
  for (let i = 0; i < 9; i++) {
    const px = 270 + i * 29;
    x.beginPath();
    x.moveTo(px, 4);
    x.lineTo(px, 196);
    x.stroke();
  }
  x.lineWidth = 5;
  for (const py of [64, 132]) {
    x.beginPath();
    x.moveTo(262, py);
    x.lineTo(506, py);
    x.stroke();
  }
  // solid (256..512, 208..256)
  x.fillRect(256, 208, 256, 48);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// what you see through a shop window: a warm room with shelves and goods, darker at the top
function makeShopInterior() {
  const [c, x] = canvas(256, 256);
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#3a3430");
  g.addColorStop(0.5, "#6d6052");
  g.addColorStop(1, "#4a4038");
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  let s = 3;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let row = 0; row < 4; row++) {
    const y = 40 + row * 46;
    x.fillStyle = "#2b2622";
    x.fillRect(0, y + 30, 256, 6);
    for (let i = 0; i < 18; i++) {
      const w = 6 + r() * 10;
      const h = 10 + r() * 20;
      x.fillStyle = `hsl(${Math.floor(r() * 360)}, ${12 + r() * 28}%, ${28 + r() * 22}%)`;
      x.fillRect(i * 14 + r() * 4, y + 30 - h, w, h);
    }
  }
  // counter and a glare band from the street
  x.fillStyle = "#2a241f";
  x.fillRect(0, 220, 256, 36);
  const gl = x.createLinearGradient(0, 0, 256, 256);
  gl.addColorStop(0.0, "rgba(255,255,255,0.0)");
  gl.addColorStop(0.45, "rgba(255,255,255,0.0)");
  gl.addColorStop(0.5, "rgba(255,255,255,0.16)");
  gl.addColorStop(0.58, "rgba(255,255,255,0.0)");
  x.fillStyle = gl;
  x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSignAtlas() {
  const rows = SHOPS.length;
  const [c, x] = canvas(512, 64 * rows);
  SHOPS.forEach((name, i) => {
    const y = i * 64;
    x.fillStyle = SIGN_COLORS[i % SIGN_COLORS.length];
    x.fillRect(0, y, 512, 64);
    x.strokeStyle = "rgba(255,255,255,0.55)";
    x.lineWidth = 3;
    x.strokeRect(6, y + 6, 500, 52);
    x.fillStyle = "#f6f1e6";
    x.textAlign = "center";
    x.textBaseline = "middle";
    let size = 40;
    x.font = `800 ${size}px Archivo, 'Arial Black', Arial, sans-serif`;
    while (x.measureText(name).width > 470 && size > 18) x.font = `800 ${(size -= 2)}px Archivo, 'Arial Black', Arial, sans-serif`;
    x.fillText(name, 256, y + 34);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// geometry helpers: boxes and quads with chosen UV rects and vertex colours, merged into one piece
function boxPart(w, h, d, x, y, z, col, uvRect = [0.75, 0.05, 0.99, 0.15]) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uvRect[0] + (uvRect[2] - uvRect[0]) * uv.getX(i), uvRect[1] + (uvRect[3] - uvRect[1]) * uv.getY(i));
  return paint(g, col);
}

function quadPart(w, h, x, y, z, rotY, col, uvRect) {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateY(rotY);
  g.translate(x, y, z);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uvRect[0] + (uvRect[2] - uvRect[0]) * uv.getX(i), uvRect[1] + (uvRect[3] - uvRect[1]) * uv.getY(i));
  return paint(g, col);
}

function paint(g, hex) {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = c.r;
    a[i * 3 + 1] = c.g;
    a[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}

// Pieces are built facing +z (out of the wall), wall plane at z = 0, centred on x = 0, bottom at y = 0.
const RAIL = [0.0, 0.0, 0.5, 1.0];
const GRILLE = [0.5, 0.19, 1.0, 1.0];
const SOLID = [0.52, 0.02, 0.98, 0.16];

function balconyGeo() {
  const w = 1.6;
  const dp = 0.58;
  const parts = [
    boxPart(w + 0.1, 0.12, dp, 0, 0.06, dp / 2, 0xb7ab97, SOLID),
    boxPart(0.12, 0.22, 0.4, -w * 0.36, -0.1, 0.2, 0xa89c88, SOLID),
    boxPart(0.12, 0.22, 0.4, w * 0.36, -0.1, 0.2, 0xa89c88, SOLID),
    quadPart(w, 0.95, 0, 0.6, dp - 0.03, 0, 0x1b1c1e, RAIL),
    quadPart(dp - 0.04, 0.95, -w / 2 + 0.02, 0.6, dp / 2, Math.PI / 2, 0x1b1c1e, RAIL),
    quadPart(dp - 0.04, 0.95, w / 2 - 0.02, 0.6, dp / 2, -Math.PI / 2, 0x1b1c1e, RAIL),
  ];
  return mergeGeometries(parts, false);
}

function grilleGeo(w, h) {
  return mergeGeometries(
    [
      quadPart(w, h, 0, h / 2, 0.11, 0, 0x1b1c1e, GRILLE),
      boxPart(w + 0.24, 0.08, 0.2, 0, -0.04, 0.1, 0xc9bda8, SOLID),
    ],
    false
  );
}

// door leaf (tinted per house) and its stone surround
function doorLeafGeo(w, h) {
  const parts = [boxPart(w, h, 0.06, 0, h / 2, 0.03, 0xffffff)];
  // raised panels, two per leaf
  for (const sx of [-1, 1]) {
    for (const [py, ph] of [
      [h * 0.27, h * 0.36],
      [h * 0.7, h * 0.36],
    ]) {
      parts.push(boxPart(w * 0.34, ph, 0.03, (sx * w) / 4, py, 0.075, 0xd8d0c6));
    }
  }
  parts.push(boxPart(0.02, h * 0.96, 0.03, 0, h / 2, 0.075, 0x6e6a66)); // gap between leaves
  parts.push(boxPart(0.05, 0.05, 0.05, w * 0.08, h * 0.48, 0.1, 0xb58f3a)); // knob
  return mergeGeometries(parts, false);
}

function doorFrameGeo(w, h) {
  const t = 0.18;
  return mergeGeometries(
    [
      boxPart(t, h + t, 0.16, -w / 2 - t / 2, (h + t) / 2, 0.08, 0xd6cbb6, SOLID),
      boxPart(t, h + t, 0.16, w / 2 + t / 2, (h + t) / 2, 0.08, 0xd6cbb6, SOLID),
      boxPart(w + 2 * t + 0.1, t + 0.06, 0.2, 0, h + t / 2 + 0.02, 0.1, 0xd6cbb6, SOLID),
      boxPart(w + 0.3, 0.1, 0.36, 0, 0.05, 0.18, 0xb9ad99, SOLID), // step
    ],
    false
  );
}

function shopfrontGeo(w, h) {
  // glass pane plus thin aluminium frame
  const parts = [quadPart(w, h, 0, h / 2, 0.035, 0, 0xffffff, [0, 0, 1, 1])];
  return mergeGeometries(parts, false);
}

function shopFrameGeo(w, h) {
  return mergeGeometries(
    [
      boxPart(w + 0.1, 0.07, 0.08, 0, h + 0.035, 0.04, 0x8b9097),
      boxPart(w + 0.1, 0.12, 0.1, 0, 0.06, 0.05, 0x6f747a),
      boxPart(0.07, h, 0.08, -w / 2, h / 2, 0.04, 0x8b9097),
      boxPart(0.07, h, 0.08, w / 2, h / 2, 0.04, 0x8b9097),
      boxPart(0.05, h, 0.06, w * 0.18, h / 2, 0.04, 0x8b9097),
    ],
    false
  );
}

function awningGeo(w) {
  // a sloped canvas with a front flap and two side arms
  const depth = 1.15;
  const drop = 0.5;
  const len = Math.hypot(depth, drop);
  const canvasG = new THREE.PlaneGeometry(w, len, 1, 1);
  canvasG.rotateX(-Math.PI / 2 + Math.atan2(drop, depth));
  canvasG.translate(0, -drop / 2, depth / 2);
  const flap = new THREE.PlaneGeometry(w, 0.26);
  flap.translate(0, -drop - 0.13, depth);
  const back = new THREE.PlaneGeometry(w, len);
  back.rotateX(Math.PI / 2 + Math.atan2(drop, depth));
  back.translate(0, -drop / 2 - 0.004, depth / 2);
  const flapBack = new THREE.PlaneGeometry(w, 0.26);
  flapBack.rotateY(Math.PI);
  flapBack.translate(0, -drop - 0.13, depth - 0.004);
  const parts = [canvasG, flap, back, flapBack].map((g) => paint(g, 0xffffff));
  for (const g of parts) for (const a of ["uv"]) g.deleteAttribute(a);
  const arms = [-1, 1].map((s) => {
    const a = new THREE.BoxGeometry(0.03, 0.03, len);
    a.rotateX(Math.atan2(drop, depth));
    a.translate((s * w) / 2, -drop / 2 - 0.02, depth / 2);
    a.deleteAttribute("uv");
    return paint(a, 0x3a3a3a);
  });
  return mergeGeometries([...parts, ...arms], false);
}

function signGeo(w) {
  const g = new THREE.BoxGeometry(w, 0.62, 0.08);
  g.translate(0, 0.31, 0.06);
  // front face shows the sign row, the rest stays on the board's edge colour (left of the atlas)
  const uv = g.attributes.uv;
  const nz = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    if (nz.getZ(i) < 0.5) uv.setXY(i, 0.01, 0.5);
  }
  return paint(g, 0xffffff);
}

export function buildFacadeDetails(scene, houses) {
  const iron = makeIronAtlas();
  const signs = makeSignAtlas();
  const interior = makeShopInterior();

  const mats = {
    iron: new THREE.MeshStandardMaterial({ map: iron, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true, roughness: 0.6, metalness: 0.3 }),
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 }),
    stone: new THREE.MeshStandardMaterial({ map: iron, vertexColors: true, roughness: 0.85 }),
    glass: new THREE.MeshStandardMaterial({
      color: 0xa8a8a8,
      map: interior,
      emissiveMap: interior,
      emissive: 0xffe2b8,
      emissiveIntensity: 0.15,
      roughness: 0.12,
      metalness: 0.15,
      envMapIntensity: 1.2,
    }),
    frame: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.7 }),
    awning: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }),
    sign: new THREE.MeshStandardMaterial({ map: signs, emissiveMap: signs, emissive: 0xffffff, emissiveIntensity: 0.0, roughness: 0.6 }),
  };
  // each sign instance picks its row of the atlas
  mats.sign.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aRow;")
      .replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
        #ifdef USE_MAP
          vMapUv.y = (vMapUv.y + ${SHOPS.length - 1}.0 - aRow) / ${SHOPS.length}.0;
        #endif
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv.y = (vEmissiveMapUv.y + ${SHOPS.length - 1}.0 - aRow) / ${SHOPS.length}.0;
        #endif`
      );
  };
  mats.sign.customProgramCacheKey = () => "facade-sign";

  // piece kinds: geometry, material, whether it casts shadow, per-instance colour
  const kinds = {
    balcony: { geo: balconyGeo(), mat: mats.iron, cast: true },
    grille: { geo: grilleGeo(1.25, 1.75), mat: mats.iron, cast: false },
    doorLeaf: { geo: doorLeafGeo(1.3, 2.45), mat: mats.wood, cast: false, tint: true },
    doorFrame: { geo: doorFrameGeo(1.3, 2.45), mat: mats.stone, cast: true },
    shop: { geo: shopfrontGeo(1, 2.2), mat: mats.glass, cast: false },
    shopFrame: { geo: shopFrameGeo(1, 2.2), mat: mats.frame, cast: false },
    awning: { geo: awningGeo(1), mat: mats.awning, cast: true, tint: true },
    sign: { geo: signGeo(1), mat: mats.sign, cast: false, row: true },
  };
  for (const k of Object.values(kinds)) k.items = [];

  const rnd = (() => {
    let s = 7715;
    return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  })();

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const tmpP = new THREE.Vector3();
  const tmpS = new THREE.Vector3();

  for (const hs of houses) {
    const { cx, cz, baseY, w, d, h, yaw, style, front } = hs;
    // world placement of a point on the front wall: u along the frontage (-w/2..w/2), y up, out = distance off the wall
    const fz = front * (d / 2);
    // the front face's outward direction is +front along local z; pieces face +z, so turn them round when front < 0
    const rotY = yaw + (front < 0 ? Math.PI : 0);
    q.setFromAxisAngle(up, rotY);
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const place = (kind, u, y, sx = 1, sy = 1, extra = {}) => {
      // local (u along x, fz across) -> world: rotate by yaw about Y
      const lx = front < 0 ? -u : u;
      const wx = cx + lx * cosY + fz * sinY;
      const wz = cz - lx * sinY + fz * cosY;
      tmpP.set(wx, baseY + y, wz);
      tmpS.set(sx, sy, 1);
      kinds[kind].items.push({ m: m4.compose(tmpP, q, tmpS).clone(), x: wx, z: wz, ...extra });
    };

    if (style === "colonial") {
      const nv = Math.max(1, Math.round(h / 10));
      const ht = h / nv;
      const winU = [-0.315, 0, 0.315].map((f) => f * w);
      const doorIdx = 1;
      const woodTint = DOOR_COLORS[Math.floor(rnd() * DOOR_COLORS.length)];
      // ground floor: a door in the middle arch, grilles on the side windows
      if (ht > 4.6) {
        place("doorFrame", winU[doorIdx], 0.45, 1, 1);
        place("doorLeaf", winU[doorIdx], 0.45, 1, 1, { color: woodTint });
        for (const i of [0, 2]) place("grille", winU[i], 0.095 * ht, 1, (0.265 * ht) / 1.75);
      }
      // upper floors of every texture tile: balconies under the upper windows
      for (let k = 0; k < nv; k++) {
        const y = k * ht + 0.505 * ht;
        if (ht < 5.4) continue;
        for (const u of winU) place("balcony", u, y, Math.min(1.5, (0.21 * w) / 1.6), 1);
      }
    } else if (style === "commercial") {
      // the commercial texture repeats every 15 m of height, with four shop bays at the bottom
      const bayW = w / 4;
      const shopRow = Math.floor(rnd() * SHOPS.length);
      const awnTint = AWNING_COLORS[Math.floor(rnd() * AWNING_COLORS.length)];
      for (let b = 0; b < 4; b++) {
        const u = -w / 2 + bayW * (b + 0.5);
        place("shop", u, 0.6, bayW * 0.86, 1);
        place("shopFrame", u, 0.6, bayW * 0.86, 1);
        place("awning", u, 3.3, bayW * 0.93, 1, { color: awnTint });
      }
      // one sign across the shop, above the awnings, if the house has a floor above
      if (h > 4.6) place("sign", 0, 3.36, Math.min(w * 0.7, 7.5), 1, { row: shopRow });
    }
  }

  // bucket instances into cells; each cell+kind becomes one InstancedMesh
  const cells = new Map();
  for (const [name, k] of Object.entries(kinds)) {
    const byCell = new Map();
    for (const it of k.items) {
      const key = `${Math.floor(it.x / CELL)},${Math.floor(it.z / CELL)}`;
      let l = byCell.get(key);
      if (!l) byCell.set(key, (l = []));
      l.push(it);
    }
    for (const [key, list] of byCell) {
      const geo = k.row ? k.geo.clone() : k.geo;
      if (k.row) {
        const rows = new Float32Array(list.length);
        list.forEach((it, i) => (rows[i] = it.row));
        geo.setAttribute("aRow", new THREE.InstancedBufferAttribute(rows, 1));
      }
      const im = new THREE.InstancedMesh(geo, k.mat, list.length);
      const c = new THREE.Color();
      list.forEach((it, i) => {
        im.setMatrixAt(i, it.m);
        if (k.tint) im.setColorAt(i, c.set(it.color));
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = k.cast;
      im.receiveShadow = true;
      im.matrixAutoUpdate = false;
      im.name = "fachada_" + name;
      let cell = cells.get(key);
      if (!cell) {
        const [gx, gz] = key.split(",").map(Number);
        cells.set(key, (cell = { x: (gx + 0.5) * CELL, z: (gz + 0.5) * CELL, meshes: [] }));
      }
      cell.meshes.push(im);
    }
  }

  let range = 320;
  let lastX = 1e9;
  let lastZ = 1e9;
  const apply = () => {
    for (const cell of cells.values()) {
      const on = Math.hypot(cell.x - lastX, cell.z - lastZ) < range + CELL * 0.7;
      for (const m of cell.meshes) setAttached(scene, m, on);
    }
  };

  return {
    count: Object.fromEntries(Object.entries(kinds).map(([n, k]) => [n, k.items.length])),
    setNightFactor(f) {
      mats.glass.emissiveIntensity = 0.15 + f * 0.9;
      mats.sign.emissiveIntensity = 0.04 + f * 0.9;
    },
    // detail distance of the streets: 900 / 650 / 420 by quality; facades draw a bit less far
    setDetailDistance(d) {
      // Rápida (420) keeps them to the nearest blocks so phones draw fewer pieces
      range = d < 500 ? 130 : Math.min(380, d * 0.45);
      apply();
    },
    updateVisibility(px, pz) {
      if (Math.abs(px - lastX) + Math.abs(pz - lastZ) < 20) return;
      lastX = px;
      lastZ = pz;
      apply();
    },
  };
}
