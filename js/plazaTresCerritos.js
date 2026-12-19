import * as THREE from "../vendor/three.module.min.js";
import { createGlowSpriteTexture } from "./textures.js";

// Rotonda de Tres Cerritos (Av. Reyes Católicos y Av. Los Molles) and the plazas around it.
// The ring road, the island (Plaza de las Provincias), the roofed shelters and the
// Plaza del Deporte all come from the OpenStreetMap data in salta_world.json; the
// furniture (circular walk, radial paths, central fountain, farolas, benches, trees and
// the sports court) follows what the Province described when it rebuilt the plaza:
// a circular perimeter walk, a fountain in the middle, new farolas and a playón deportivo.

export const RING_NAME = "Rotonda de los Tres Cerritos";
const DEPORTE_NAME = "Plaza del Deporte";

const RING_HALF_W = 6.5; // same width world.js gives a primary road
const SIDEWALK_W = 3.2; // same as streets.js for avenues

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function polyCentroid(pts) {
  let x = 0, z = 0;
  for (const p of pts) { x += p[0]; z += p[1]; }
  return [x / pts.length, z / pts.length];
}

function pointInPoly(x, z, P) {
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    if ((P[i][1] > z) !== (P[j][1] > z) && x < ((P[j][0] - P[i][0]) * (z - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) inside = !inside;
  }
  return inside;
}

// Works out where everything goes before world.js builds the city, so it can leave the
// shelters out of the generic buildings and give the ring its own markings.
export function planTresCerritos(worldData, getHeightAt) {
  const ringRoads = (worldData.roads || []).filter((r) => r.name === RING_NAME);
  if (!ringRoads.length) return null;

  // Sample the ring evenly by length and fit a circle (least squares) for the centre.
  const samples = [];
  for (const r of ringRoads) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i];
      const [bx, bz] = r.pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let k = 0; k < n; k++) samples.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
  }
  let sx = 0, sz = 0;
  for (const p of samples) { sx += p[0]; sz += p[1]; }
  const mx = sx / samples.length, mz = sz / samples.length;
  // Kasa fit around the mean
  let Suu = 0, Svv = 0, Suv = 0, Suuu = 0, Svvv = 0, Suvv = 0, Svuu = 0;
  for (const [x, z] of samples) {
    const u = x - mx, v = z - mz;
    Suu += u * u; Svv += v * v; Suv += u * v;
    Suuu += u * u * u; Svvv += v * v * v; Suvv += u * v * v; Svuu += v * u * u;
  }
  const A = 0.5 * (Suuu + Suvv), B = 0.5 * (Svvv + Svuu);
  const det = Suu * Svv - Suv * Suv || 1;
  const uc = (A * Svv - B * Suv) / det, vc = (B * Suu - A * Suv) / det;
  const cx = mx + uc, cz = mz + vc;

  // Distance from the centre to the middle of the ring road, every degree.
  const N_ANG = 360;
  const ringR = new Float32Array(N_ANG);
  const segs = [];
  for (const r of ringRoads) for (let i = 0; i < r.pts.length - 1; i++) segs.push([r.pts[i], r.pts[i + 1]]);
  let meanR = 0;
  for (let i = 0; i < N_ANG; i++) {
    const a = (i / N_ANG) * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    let best = Infinity;
    for (const [p, q] of segs) {
      // ray (cx,cz)+t(dx,dz) against segment p-q
      const ex = q[0] - p[0], ez = q[1] - p[1];
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const wx = p[0] - cx, wz = p[1] - cz;
      const t = (wx * ez - wz * ex) / den;
      const s = (wx * dz - wz * dx) / den;
      if (t > 0 && s >= -0.02 && s <= 1.02 && t < best) best = t;
    }
    ringR[i] = best;
    if (Number.isFinite(best)) meanR += best;
  }
  meanR /= N_ANG;
  for (let i = 0; i < N_ANG; i++) if (!Number.isFinite(ringR[i])) ringR[i] = meanR;
  const ringAt = (a) => {
    let f = ((a / (Math.PI * 2)) % 1 + 1) % 1 * N_ANG;
    const i0 = Math.floor(f) % N_ANG, i1 = (i0 + 1) % N_ANG;
    f -= Math.floor(f);
    return ringR[i0] * (1 - f) + ringR[i1] * f;
  };
  // inner edge of the sidewalk that streets.js lays on the island side of the ring
  const islandAt = (a) => ringAt(a) - RING_HALF_W - SIDEWALK_W - 0.25;

  // OSM "roof" footprints on the island are open shelters, not buildings.
  const shelters = [];
  const shelterSet = new Set();
  for (const b of worldData.buildings || []) {
    if (b.kind !== "roof" || b.pts.length < 3) continue;
    const [bx, bz] = polyCentroid(b.pts);
    const a = Math.atan2(bz - cz, bx - cx);
    if (Math.hypot(bx - cx, bz - cz) > islandAt(a) - 2) continue;
    shelters.push(b);
    shelterSet.add(b);
  }

  const deporte = (worldData.parks || []).find((p) => p.name === DEPORTE_NAME) || null;

  return {
    cx, cz, meanR, ringAt, islandAt, shelters, deporte,
    zone: { x: cx, z: cz, r: meanR - RING_HALF_W - 1 },
    isRingRoad: (road) => road.name === RING_NAME,
    skipBuilding: (b) => shelterSet.has(b),
    getHeightAt,
  };
}

// ---------------------------------------------------------------------------------------
// Procedural textures

function canvasTex(w, h, draw, { srgb = true, repeat = true } = {}) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function grassTexture() {
  const rnd = seeded(31);
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = "#4f7a35";
    g.fillRect(0, 0, w, h);
    // soft patches
    for (let i = 0; i < 70; i++) {
      const x = rnd() * w, y = rnd() * h, r = 20 + rnd() * 70;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      const c = rnd() < 0.5 ? "96,128,58" : "63,98,40";
      grd.addColorStop(0, `rgba(${c},0.35)`);
      grd.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = grd;
      for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
        g.save(); g.translate(ox, oy); g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
      }
    }
    // blades
    for (let i = 0; i < 26000; i++) {
      const x = rnd() * w, y = rnd() * h;
      const l = 1 + rnd() * 3;
      const v = rnd();
      g.strokeStyle = v < 0.33 ? "rgba(122,152,74,0.55)" : v < 0.66 ? "rgba(52,84,34,0.55)" : "rgba(150,160,90,0.35)";
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rnd() - 0.5) * 1.5, y - l);
      g.stroke();
    }
    // a few dry spots, Salta lawns are never perfect
    for (let i = 0; i < 10; i++) {
      const x = rnd() * w, y = rnd() * h, r = 8 + rnd() * 18;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, "rgba(150,130,80,0.45)");
      grd.addColorStop(1, "rgba(150,130,80,0)");
      g.fillStyle = grd;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
}

// Rectangular pavers in warm grey and ochre, laid in a running bond.
function paverTexture() {
  const rnd = seeded(902);
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = "#6b6258";
    g.fillRect(0, 0, w, h);
    const bw = w / 4, bh = h / 8;
    for (let row = 0; row < 8; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let col = -1; col < 5; col++) {
        const x = col * bw + off, y = row * bh;
        const t = rnd();
        const base = t < 0.5 ? [176, 160, 138] : t < 0.8 ? [190, 170, 140] : [160, 140, 118];
        const l = 0.9 + rnd() * 0.16;
        g.fillStyle = `rgb(${base.map((c) => Math.round(c * l)).join(",")})`;
        g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
        for (let k = 0; k < 140; k++) {
          g.fillStyle = `rgba(${rnd() < 0.5 ? "90,80,70" : "220,210,190"},${0.12 + rnd() * 0.15})`;
          g.fillRect(x + 3 + rnd() * (bw - 8), y + 3 + rnd() * (bh - 8), 2, 2);
        }
      }
    }
  });
}

function concreteTexture() {
  const rnd = seeded(5150);
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = "#a9a59d";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? "70,70,66" : "230,228,220"},${0.06 + rnd() * 0.1})`;
      g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    }
    g.strokeStyle = "rgba(60,58,54,0.5)";
    g.lineWidth = 2;
    g.strokeRect(0, 0, w, h);
  });
}

// Multi-sport court: painted surface, white lines, a basketball key at each end.
function courtTexture() {
  return canvasTex(512, 640, (g, w, h) => {
    g.fillStyle = "#7d8a6d";
    g.fillRect(0, 0, w, h);
    const m = 24;
    g.fillStyle = "#3f6f8f";
    g.fillRect(m, m, w - 2 * m, h - 2 * m);
    g.strokeStyle = "rgba(245,245,240,0.95)";
    g.lineWidth = 5;
    g.strokeRect(m, m, w - 2 * m, h - 2 * m);
    g.beginPath(); g.moveTo(m, h / 2); g.lineTo(w - m, h / 2); g.stroke();
    g.beginPath(); g.arc(w / 2, h / 2, 46, 0, Math.PI * 2); g.stroke();
    for (const end of [0, 1]) {
      const y0 = end ? h - m : m;
      const dir = end ? -1 : 1;
      g.fillStyle = "#b5523c";
      g.fillRect(w / 2 - 62, Math.min(y0, y0 + dir * 150), 124, 150);
      g.strokeRect(w / 2 - 62, Math.min(y0, y0 + dir * 150), 124, 150);
      g.beginPath(); g.arc(w / 2, y0 + dir * 150, 62, end ? Math.PI : 0, end ? Math.PI * 2 : Math.PI); g.stroke();
      g.beginPath(); g.arc(w / 2, y0 + dir * 18, 190, end ? Math.PI * 1.08 : Math.PI * 0.08, end ? Math.PI * 1.92 : Math.PI * 0.92); g.stroke();
    }
    // wear
    const rnd = seeded(77);
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = `rgba(255,255,255,${rnd() * 0.05})`;
      g.fillRect(rnd() * w, rnd() * h, 3, 3);
    }
  }, { repeat: false });
}

function fenceTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = "rgba(170,176,180,1)";
    g.lineWidth = 2.2;
    const s = 16;
    for (let i = -h; i < w + h; i += s) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke();
      g.beginPath(); g.moveTo(i + h, 0); g.lineTo(i, h); g.stroke();
    }
  }, { srgb: true });
}

function waterTexture() {
  const rnd = seeded(404);
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = "#2f5f70";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const x = rnd() * w, y = rnd() * h;
      g.strokeStyle = `rgba(200,235,245,${0.08 + rnd() * 0.2})`;
      g.lineWidth = 1 + rnd() * 1.5;
      g.beginPath();
      g.ellipse(x, y, 6 + rnd() * 14, 2 + rnd() * 3, 0, 0, Math.PI * 2);
      g.stroke();
    }
  });
}

function fallingWaterTexture() {
  const rnd = seeded(808);
  return canvasTex(128, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const x = rnd() * w;
      const grd = g.createLinearGradient(0, 0, 0, h);
      const a = 0.25 + rnd() * 0.5;
      grd.addColorStop(0, `rgba(235,248,255,${a})`);
      grd.addColorStop(0.5, `rgba(220,240,250,${a * 0.6})`);
      grd.addColorStop(1, `rgba(235,248,255,${a})`);
      g.fillStyle = grd;
      g.fillRect(x, 0, 1 + rnd() * 2.5, h);
    }
  });
}

// ---------------------------------------------------------------------------------------
// Geometry helpers. Everything follows the ground with getHeightAt, subdivided so a
// sloping plaza never sinks under the terrain.

class FlatBuilder {
  constructor() { this.pos = []; this.uv = []; this.col = []; }
  tri(a, b, c) {
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.uv.push(p[3], p[4]);
      this.col.push(p[5] ?? 1, p[6] ?? 1, p[7] ?? 1);
    }
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    // flip any triangle that faces down
    const P = g.attributes.position.array;
    const U = g.attributes.uv.array;
    const C = g.attributes.color.array;
    for (let i = 0; i < P.length; i += 9) {
      const ax = P[i + 3] - P[i], az = P[i + 5] - P[i + 2];
      const bx = P[i + 6] - P[i], bz = P[i + 8] - P[i + 2];
      if (az * bx - ax * bz < 0) {
        for (let k = 0; k < 3; k++) { const t = P[i + 3 + k]; P[i + 3 + k] = P[i + 6 + k]; P[i + 6 + k] = t; }
        const j = (i / 9) * 6;
        for (let k = 0; k < 2; k++) { const t = U[j + 2 + k]; U[j + 2 + k] = U[j + 4 + k]; U[j + 4 + k] = t; }
        for (let k = 0; k < 3; k++) { const t = C[i + 3 + k]; C[i + 3 + k] = C[i + 6 + k]; C[i + 6 + k] = t; }
      }
    }
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

function mergeSimple(geos) {
  const list = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o3 = 0, o2 = 0;
  for (const g of list) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array, o3);
    nor.set(g.attributes.normal.array, o3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o2);
    o3 += g.attributes.position.count * 3;
    o2 += g.attributes.position.count * 2;
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  m.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  m.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  m.computeBoundingSphere();
  return m;
}

const placed = (geo, x, y, z, rotY = 0, sx = 1, sy = 1, sz = 1) => {
  const g = geo.clone();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(sx, sy, sz)
  );
  g.applyMatrix4(m);
  return g;
};

// ---------------------------------------------------------------------------------------

export function buildTresCerritos(scene, plan, { textures } = {}) {
  const { cx, cz, islandAt, getHeightAt } = plan;
  const gy = (x, z) => getHeightAt(x, z);
  const rnd = seeded(1919);
  const group = new THREE.Group();
  group.name = "rotonda_tres_cerritos";
  scene.add(group);

  const tex = {
    grass: grassTexture(),
    paver: paverTexture(),
    concrete: concreteTexture(),
    court: courtTexture(),
    fence: fenceTexture(),
    water: waterTexture(),
    falling: fallingWaterTexture(),
  };
  tex.fence.repeat.set(1, 1);

  const mats = {
    lawn: new THREE.MeshStandardMaterial({
      map: tex.grass, vertexColors: true, roughness: 0.95,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
    paver: new THREE.MeshStandardMaterial({
      map: tex.paver, roughness: 0.82,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }),
    curb: new THREE.MeshStandardMaterial({ map: tex.concrete, roughness: 0.85 }),
    stone: new THREE.MeshStandardMaterial({ color: 0xcfc4b2, map: tex.concrete, roughness: 0.7 }),
    water: new THREE.MeshStandardMaterial({
      map: tex.water, color: 0x9fc4cc, roughness: 0.06, metalness: 0.35,
      transparent: true, opacity: 0.9, emissive: 0x1a5a70, emissiveIntensity: 0,
    }),
    falling: new THREE.MeshStandardMaterial({
      map: tex.falling, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      roughness: 0.2, emissive: 0x9fd6ff, emissiveIntensity: 0.05,
    }),
    metal: new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.45, metalness: 0.7 }),
    lampGlass: new THREE.MeshStandardMaterial({
      color: 0xfff1d0, emissive: 0xffd9a0, emissiveIntensity: 0.15, roughness: 0.3,
    }),
    wood: new THREE.MeshStandardMaterial({ color: 0x7a5434, roughness: 0.8 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x8a3e2a, roughness: 0.75, map: textures?.terracotta?.map || null }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.6 }),
    court: new THREE.MeshStandardMaterial({
      map: tex.court, roughness: 0.8,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }),
    fence: new THREE.MeshStandardMaterial({
      map: tex.fence, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.6,
    }),
    gym: new THREE.MeshStandardMaterial({ color: 0x2e7d4f, roughness: 0.5, metalness: 0.4 }),
    gymY: new THREE.MeshStandardMaterial({ color: 0xe0b12a, roughness: 0.5, metalness: 0.4 }),
  };

  // ---- Layout (polar, around the fitted centre) --------------------------------------
  const PLAZA_R = 19; // paved circle around the fountain
  const WALK_W = 3.4; // circular perimeter walk
  const walkMidAt = (a) => islandAt(a) - 9; // a lawn strip between the walk and the curb
  const RADIAL_W = 3.0;
  // radial paths line up with the shelters from the map (pairs east, west and north,
  // the long covered walk to the south)
  const radialAngles = [0, Math.PI / 2, Math.PI, -Math.PI / 2].map((a) => a + 0.0);
  const toXZ = (a, r) => [cx + Math.cos(a) * r, cz + Math.sin(a) * r];

  const onRadial = (x, z, pad = 0) => {
    const dx = x - cx, dz = z - cz;
    const r = Math.hypot(dx, dz);
    if (r < PLAZA_R) return true;
    for (const a of radialAngles) {
      const along = dx * Math.cos(a) + dz * Math.sin(a);
      const side = -dx * Math.sin(a) + dz * Math.cos(a);
      if (along > 0 && Math.abs(side) < RADIAL_W / 2 + pad) return true;
    }
    return false;
  };
  const onWalk = (x, z, pad = 0) => {
    const a = Math.atan2(z - cz, x - cx);
    const r = Math.hypot(x - cx, z - cz);
    return Math.abs(r - walkMidAt(a)) < WALK_W / 2 + pad;
  };

  // ---- Lawn over the whole island (colour varies a little per vertex) ----------------
  const lawn = new FlatBuilder();
  const N_SEG = 180;
  const RINGS = 24;
  for (let i = 0; i < N_SEG; i++) {
    const a0 = (i / N_SEG) * Math.PI * 2, a1 = ((i + 1) / N_SEG) * Math.PI * 2;
    for (let j = 0; j < RINGS; j++) {
      const f0 = j / RINGS, f1 = (j + 1) / RINGS;
      const v = (a, f) => {
        const r = islandAt(a) * f;
        const [x, z] = toXZ(a, r);
        const tint = 0.9 + 0.12 * Math.sin(x * 0.07 + z * 0.05) * Math.cos(z * 0.09 - x * 0.03);
        return [x, gy(x, z) + 0.06, z, x / 4, z / 4, tint, tint * (0.98 + 0.04 * Math.sin(x * 0.2)), tint * 0.95];
      };
      if (j === 0) lawn.tri(v(a0, 0), v(a0, f1), v(a1, f1));
      else lawn.quad(v(a0, f0), v(a0, f1), v(a1, f1), v(a1, f0));
    }
  }
  const lawnMesh = new THREE.Mesh(lawn.geometry(), mats.lawn);
  lawnMesh.receiveShadow = true;
  group.add(lawnMesh);

  // ---- Paving: circular walk, radial paths, plaza around the fountain -----------------
  const pave = new FlatBuilder();
  const Y_PAVE = 0.12;
  const pv = (x, z, u, v) => [x, gy(x, z) + Y_PAVE, z, u, v];
  // circular walk
  for (let i = 0; i < N_SEG * 2; i++) {
    const a0 = (i / (N_SEG * 2)) * Math.PI * 2, a1 = ((i + 1) / (N_SEG * 2)) * Math.PI * 2;
    const r00 = walkMidAt(a0) - WALK_W / 2, r01 = walkMidAt(a0) + WALK_W / 2;
    const r10 = walkMidAt(a1) - WALK_W / 2, r11 = walkMidAt(a1) + WALK_W / 2;
    const p00 = toXZ(a0, r00), p01 = toXZ(a0, r01), p10 = toXZ(a1, r10), p11 = toXZ(a1, r11);
    const s0 = a0 * walkMidAt(a0) / 2.4, s1 = a1 * walkMidAt(a1) / 2.4;
    pave.quad(pv(p00[0], p00[1], s0, 0), pv(p01[0], p01[1], s0, WALK_W / 2.4), pv(p11[0], p11[1], s1, WALK_W / 2.4), pv(p10[0], p10[1], s1, 0));
  }
  // radial paths from the plaza out to the island's sidewalk
  for (const a of radialAngles) {
    const r1 = islandAt(a) + 0.4;
    const ca = Math.cos(a), sa = Math.sin(a);
    const nx = -sa, nz = ca;
    const steps = Math.ceil((r1 - PLAZA_R + 2) / 3);
    for (let k = 0; k < steps; k++) {
      const ra = PLAZA_R - 2 + ((r1 - PLAZA_R + 2) * k) / steps;
      const rb = PLAZA_R - 2 + ((r1 - PLAZA_R + 2) * (k + 1)) / steps;
      const w = RADIAL_W / 2;
      const q = (r, s) => {
        const x = cx + ca * r + nx * s, z = cz + sa * r + nz * s;
        return pv(x, z, s / 2.4, r / 2.4);
      };
      pave.quad(q(ra, -w), q(ra, w), q(rb, w), q(rb, -w));
    }
  }
  // round plaza
  for (let i = 0; i < 96; i++) {
    const a0 = (i / 96) * Math.PI * 2, a1 = ((i + 1) / 96) * Math.PI * 2;
    for (let j = 0; j < 6; j++) {
      const r0 = (PLAZA_R * j) / 6, r1 = (PLAZA_R * (j + 1)) / 6;
      const q = (a, r) => { const [x, z] = toXZ(a, r); return pv(x, z, (x - cx) / 2.4, (z - cz) / 2.4); };
      if (j === 0) pave.tri(q(a0, 0), q(a0, r1), q(a1, r1));
      else pave.quad(q(a0, r0), q(a0, r1), q(a1, r1), q(a1, r0));
    }
  }
  const paveMesh = new THREE.Mesh(pave.geometry(), mats.paver);
  paveMesh.receiveShadow = true;
  group.add(paveMesh);

  // Concrete edging along both sides of the circular walk and around the plaza
  const edgeGeos = [];
  const edgeBox = new THREE.BoxGeometry(1, 0.16, 0.14);
  const addEdgeRing = (rAt, n, skipRadials) => {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const [x0, z0] = toXZ(a0, rAt(a0));
      const [x1, z1] = toXZ(a1, rAt(a1));
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (skipRadials && onRadial(mx, mz, 0.2)) continue;
      const len = Math.hypot(x1 - x0, z1 - z0);
      edgeGeos.push(placed(edgeBox, mx, gy(mx, mz) + Y_PAVE + 0.04, mz, -Math.atan2(z1 - z0, x1 - x0), len + 0.02, 1, 1));
    }
  };
  addEdgeRing((a) => walkMidAt(a) - WALK_W / 2, 360, true);
  addEdgeRing((a) => walkMidAt(a) + WALK_W / 2, 360, true);
  addEdgeRing(() => PLAZA_R, 120, true);
  const edgeMesh = new THREE.Mesh(mergeSimple(edgeGeos), mats.curb);
  edgeMesh.receiveShadow = true;
  group.add(edgeMesh);

  // ---- Central fountain ----------------------------------------------------------------
  const fy = Math.min(gy(cx, cz), gy(cx + 8, cz), gy(cx - 8, cz), gy(cx, cz + 8), gy(cx, cz - 8)) + Y_PAVE;
  const fountain = new THREE.Group();
  fountain.position.set(cx, fy, cz);
  group.add(fountain);
  const lathe = (pts, segs = 64) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  // outer basin: low wall with a rounded coping, step around it
  const basin = new THREE.Mesh(
    lathe([[0, -0.3], [9.4, -0.3], [9.4, 0.05], [9.0, 0.08], [9.0, 0.62], [9.05, 0.7], [8.95, 0.78], [8.55, 0.78], [8.45, 0.7], [8.45, 0.2], [0.01, 0.2]]),
    mats.stone
  );
  basin.castShadow = basin.receiveShadow = true;
  fountain.add(basin);
  const water = new THREE.Mesh(new THREE.CircleGeometry(8.46, 64).rotateX(-Math.PI / 2), mats.water);
  water.position.y = 0.55;
  fountain.add(water);
  // tiered centre piece: column, big bowl, smaller column, small bowl, finial
  const piece = new THREE.Mesh(
    lathe([
      [0, 0.2], [1.5, 0.2], [1.5, 0.45], [1.1, 0.6], [0.75, 0.75], [0.6, 1.6], [0.9, 1.75],
      [2.9, 1.95], [3.05, 2.12], [2.95, 2.2], [0.5, 2.05], [0.35, 2.3], [0.32, 3.1], [0.6, 3.2],
      [1.45, 3.35], [1.52, 3.48], [1.4, 3.52], [0.3, 3.45], [0.2, 3.9], [0.32, 4.05], [0.12, 4.35], [0, 4.4],
    ], 48),
    mats.stone
  );
  piece.castShadow = piece.receiveShadow = true;
  fountain.add(piece);
  const bowlWater1 = new THREE.Mesh(new THREE.CircleGeometry(2.88, 48).rotateX(-Math.PI / 2), mats.water);
  bowlWater1.position.y = 2.1;
  const bowlWater2 = new THREE.Mesh(new THREE.CircleGeometry(1.4, 32).rotateX(-Math.PI / 2), mats.water);
  bowlWater2.position.y = 3.44;
  fountain.add(bowlWater1, bowlWater2);
  // water spilling over each bowl, and the jet on top
  const curtains = [];
  const addCurtain = (rTop, rBot, yTop, yBot) => {
    const g = new THREE.CylinderGeometry(rTop, rBot, yTop - yBot, 48, 1, true);
    const m = new THREE.Mesh(g, mats.falling);
    m.position.y = (yTop + yBot) / 2;
    fountain.add(m);
    curtains.push(m);
  };
  addCurtain(3.02, 3.35, 2.15, 0.56);
  addCurtain(1.5, 1.75, 3.48, 2.12);
  const jetMat = mats.falling.clone();
  jetMat.opacity = 0.85;
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 1.8, 12, 1, true), jetMat);
  jet.position.y = 4.4 + 0.9;
  fountain.add(jet);
  const jetTop = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 8), jetMat);
  jetTop.scale.set(1, 0.55, 1);
  jetTop.position.y = 6.2;
  fountain.add(jetTop);

  // ---- Shelters from the map (open roofs on posts) -------------------------------------
  const shelterGeo = { posts: [], roofs: [], beams: [], slabs: [] };
  const postGeo = new THREE.BoxGeometry(0.22, 1, 0.22);
  const benchSpots = [];
  for (const b of plan.shelters) {
    // oriented rectangle from the footprint: longest edge gives the direction
    const P = b.pts;
    let best = 0, ang = 0;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l > best) { best = l; ang = Math.atan2(q[1] - p[1], q[0] - p[0]); }
    }
    const [bx, bz] = polyCentroid(P);
    const ux = Math.cos(ang), uz = Math.sin(ang);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of P) {
      const du = (p[0] - bx) * ux + (p[1] - bz) * uz;
      const dv = -(p[0] - bx) * uz + (p[1] - bz) * ux;
      minU = Math.min(minU, du); maxU = Math.max(maxU, du);
      minV = Math.min(minV, dv); maxV = Math.max(maxV, dv);
    }
    const L = maxU - minU, W = maxV - minV;
    const ccx = bx + ux * (minU + maxU) / 2 - uz * (minV + maxV) / 2;
    const ccz = bz + uz * (minU + maxU) / 2 + ux * (minV + maxV) / 2;
    let base = Infinity;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
      const x = ccx + ux * su * L / 2 - uz * sv * W / 2, z = ccz + uz * su * L / 2 + ux * sv * W / 2;
      base = Math.min(base, gy(x, z));
    }
    const H = 2.9;
    const rotY = -ang;
    const nPost = Math.max(2, Math.round(L / 3.6) + 1);
    for (let k = 0; k < nPost; k++) {
      const u = -L / 2 + 0.3 + ((L - 0.6) * k) / (nPost - 1);
      for (const s of [-1, 1]) {
        const v = s * (W / 2 - 0.3);
        const x = ccx + ux * u - uz * v, z = ccz + uz * u + ux * v;
        shelterGeo.posts.push(placed(postGeo, x, base + H / 2, z, rotY, 1, H + 0.3, 1));
      }
    }
    // beams along both long sides, a low-pitch tiled roof over them
    for (const s of [-1, 1]) {
      const v = s * (W / 2 - 0.3);
      shelterGeo.beams.push(placed(new THREE.BoxGeometry(L, 0.26, 0.2), ccx - uz * v, base + H + 0.1, ccz + ux * v, rotY));
    }
    const roof = new THREE.BoxGeometry(L + 0.8, 0.16, W + 0.8);
    const rg = placed(roof, ccx, base + H + 0.32, ccz, rotY);
    // world-sized UVs so the terracotta tiles are not stretched
    const rp = rg.attributes.position, ruv = rg.attributes.uv;
    for (let i = 0; i < rp.count; i++) ruv.setXY(i, rp.getX(i) / 2.5, rp.getZ(i) / 2.5);
    shelterGeo.roofs.push(rg);
    // slab under each small shelter, with a bench on each long side
    if (L < 15) {
      benchSpots.push({ x: ccx - uz * (W / 2 - 0.9), z: ccz + ux * (W / 2 - 0.9), yaw: rotY });
      benchSpots.push({ x: ccx + uz * (W / 2 - 0.9), z: ccz - ux * (W / 2 - 0.9), yaw: rotY + Math.PI });
      const slab = new THREE.BoxGeometry(L + 0.6, 0.3, W + 0.6);
      shelterGeo.slabs.push(placed(slab, ccx, base + 0.02, ccz, rotY));
    }
  }
  if (shelterGeo.posts.length) {
    const posts = new THREE.Mesh(mergeSimple([...shelterGeo.posts, ...shelterGeo.beams]), mats.white);
    posts.castShadow = posts.receiveShadow = true;
    const roofs = new THREE.Mesh(mergeSimple(shelterGeo.roofs), mats.roof);
    roofs.castShadow = roofs.receiveShadow = true;
    group.add(posts, roofs);
    if (shelterGeo.slabs.length) {
      const slabs = new THREE.Mesh(mergeSimple(shelterGeo.slabs), mats.curb);
      slabs.receiveShadow = true;
      group.add(slabs);
    }
  }

  // ---- Benches -------------------------------------------------------------------------
  // around the fountain plaza
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    const [x, z] = toXZ(a, PLAZA_R - 1.6);
    benchSpots.push({ x, z, yaw: -a - Math.PI / 2 });
  }
  // along the circular walk, on the inner side, facing out
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + 0.06;
    const r = walkMidAt(a) - WALK_W / 2 - 0.7;
    const [x, z] = toXZ(a, r);
    if (onRadial(x, z, 2.5)) continue;
    benchSpots.push({ x, z, yaw: -a + Math.PI / 2 });
  }
  {
    const seat = new THREE.BoxGeometry(1.9, 0.06, 0.42);
    const back = new THREE.BoxGeometry(1.9, 0.36, 0.05);
    const leg = new THREE.BoxGeometry(0.08, 0.44, 0.46);
    const woodG = [], legG = [];
    for (const s of benchSpots) {
      const y = gy(s.x, s.z) + Y_PAVE;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(s.x, y, s.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw),
        new THREE.Vector3(1, 1, 1)
      );
      const local = (g, x, yy, z, rx = 0) => {
        const c = g.clone();
        if (rx) c.rotateX(rx);
        c.translate(x, yy, z);
        c.applyMatrix4(m);
        return c;
      };
      woodG.push(local(seat, 0, 0.45, 0), local(back, 0, 0.72, -0.2, -0.12));
      legG.push(local(leg, -0.8, 0.22, 0), local(leg, 0.8, 0.22, 0));
    }
    if (woodG.length) {
      const wm = new THREE.Mesh(mergeSimple(woodG), mats.wood);
      const lm = new THREE.Mesh(mergeSimple(legG), mats.metal);
      wm.castShadow = lm.castShadow = true;
      group.add(wm, lm);
    }
  }

  // ---- Farolas (classic lantern on a black post) ---------------------------------------
  const lampSpots = [];
  {
    // ring of farolas along the outer side of the circular walk
    const n = 44;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const [x, z] = toXZ(a, walkMidAt(a) + WALK_W / 2 + 0.5);
      if (onRadial(x, z, 1.2)) continue;
      lampSpots.push([x, z]);
    }
    // both sides of each radial path
    for (const a of radialAngles) {
      const r1 = walkMidAt(a) - WALK_W / 2 - 3;
      for (let r = PLAZA_R + 5; r < r1; r += 13) {
        for (const s of [-1, 1]) {
          const x = cx + Math.cos(a) * r - Math.sin(a) * s * (RADIAL_W / 2 + 0.5);
          const z = cz + Math.sin(a) * r + Math.cos(a) * s * (RADIAL_W / 2 + 0.5);
          lampSpots.push([x, z]);
        }
      }
    }
    // around the fountain plaza
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const [x, z] = toXZ(a, PLAZA_R + 0.6);
      if (onRadial(x, z, 0.8) && Math.hypot(x - cx, z - cz) > PLAZA_R + 0.2) continue;
      lampSpots.push([x, z]);
    }
  }
  const lampTops = [];
  {
    const pole = mergeSimple([
      new THREE.CylinderGeometry(0.2, 0.26, 0.5, 10).translate(0, 0.25, 0),
      new THREE.CylinderGeometry(0.07, 0.1, 3.4, 8).translate(0, 2.1, 0),
      new THREE.CylinderGeometry(0.14, 0.1, 0.16, 8).translate(0, 3.85, 0),
      new THREE.ConeGeometry(0.34, 0.3, 6).translate(0, 4.75, 0),
      new THREE.CylinderGeometry(0.02, 0.02, 0.2, 4).translate(0, 5.0, 0),
    ]);
    const glass = new THREE.CylinderGeometry(0.26, 0.16, 0.66, 6).translate(0, 4.27, 0);
    const poleMesh = new THREE.InstancedMesh(pole, mats.metal, lampSpots.length);
    const glassMesh = new THREE.InstancedMesh(glass, mats.lampGlass, lampSpots.length);
    const m = new THREE.Matrix4();
    lampSpots.forEach(([x, z], i) => {
      const y = gy(x, z) + Y_PAVE - 0.02;
      m.makeTranslation(x, y, z);
      poleMesh.setMatrixAt(i, m);
      glassMesh.setMatrixAt(i, m);
      lampTops.push(x, y + 4.3, z);
    });
    poleMesh.castShadow = true;
    group.add(poleMesh, glassMesh);
  }
  // one draw call for every glow halo
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute("position", new THREE.Float32BufferAttribute(lampTops, 3));
  const haloMat = new THREE.PointsMaterial({
    map: createGlowSpriteTexture(255, 214, 150),
    size: 3.4,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const halos = new THREE.Points(haloGeo, haloMat);
  halos.visible = false;
  group.add(halos);
  // warm pools of light on the walks at night (flat additive discs, no real lights)
  const poolTex = createGlowSpriteTexture(255, 200, 130);
  const poolMat = new THREE.MeshBasicMaterial({
    map: poolTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
  });
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), poolMat, lampSpots.length);
  {
    const m = new THREE.Matrix4();
    lampSpots.forEach(([x, z], i) => { m.makeTranslation(x, gy(x, z) + Y_PAVE + 0.05, z); pools.setMatrixAt(i, m); });
  }
  pools.visible = false;
  group.add(pools);

  // ---- Plaza del Deporte: playón with basketball hoops, fence and outdoor gym ----------
  if (plan.deporte) {
    const P = plan.deporte.pts;
    // widest north-south strip that fits: search centre x per row
    let minZ = Infinity, maxZ = -Infinity;
    for (const p of P) { minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
    const rowSpan = (z) => {
      const xs = [];
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const a = P[j], b = P[i];
        if ((a[1] > z) !== (b[1] > z)) xs.push(a[0] + ((z - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
      xs.sort((u, v) => u - v);
      return xs.length >= 2 ? [xs[0], xs[xs.length - 1]] : null;
    };
    // court 15 m x 22 m (a reduced playón), along the long axis of the plaza
    const CW = 15, CL = 22;
    let bestFit = null;
    for (let z0 = maxZ - 1.5; z0 - CL > minZ; z0 -= 0.5) {
      let lo = -Infinity, hi = Infinity;
      for (let t = 0; t <= 1.0001; t += 0.125) {
        const s = rowSpan(z0 - CL * t);
        if (!s) { lo = Infinity; break; }
        lo = Math.max(lo, s[0] + 1.2);
        hi = Math.min(hi, s[1] - 1.2);
      }
      if (hi - lo >= CW) { bestFit = { x: (lo + hi) / 2, z: z0 - CL / 2 }; break; }
    }
    if (!bestFit) {
      // narrow plaza: shrink the court to what fits at its widest
      const [c0x, c0z] = polyCentroid(P);
      bestFit = { x: c0x, z: c0z };
    }
    const { x: kx, z: kz } = bestFit;
    const ky = Math.min(gy(kx - CW / 2, kz - CL / 2), gy(kx + CW / 2, kz + CL / 2), gy(kx, kz)) + 0.1;
    const court = new THREE.Mesh(new THREE.BoxGeometry(CW + 1.6, 0.3, CL + 1.6), [
      mats.curb, mats.curb, mats.court, mats.curb, mats.curb, mats.curb,
    ]);
    court.position.set(kx, ky, kz);
    court.receiveShadow = true;
    group.add(court);
    const top = ky + 0.15;
    const hoopGeos = [], hoopWhite = [];
    for (const s of [-1, 1]) {
      const hz = kz + s * (CL / 2 + 0.2);
      hoopGeos.push(placed(new THREE.CylinderGeometry(0.09, 0.11, 3.4, 10), kx, top + 1.7, hz));
      hoopGeos.push(placed(new THREE.BoxGeometry(0.12, 0.12, 1.4), kx, top + 3.3, hz - s * 0.6));
      hoopWhite.push(placed(new THREE.BoxGeometry(1.8, 1.05, 0.05), kx, top + 3.45, hz - s * 1.25));
      const rim = new THREE.TorusGeometry(0.23, 0.018, 6, 20).rotateX(Math.PI / 2);
      hoopGeos.push(placed(rim, kx, top + 3.05, hz - s * 1.55));
    }
    const hoopMesh = new THREE.Mesh(mergeSimple(hoopGeos), new THREE.MeshStandardMaterial({ color: 0xd8482b, roughness: 0.5, metalness: 0.5 }));
    const boardMesh = new THREE.Mesh(mergeSimple(hoopWhite), mats.white);
    hoopMesh.castShadow = boardMesh.castShadow = true;
    group.add(hoopMesh, boardMesh);
    // parapelotas: chain-link panels behind each end
    const fenceGeos = [], fencePosts = [];
    const FH = 4;
    for (const s of [-1, 1]) {
      const fz = kz + s * (CL / 2 + 0.75);
      const g = new THREE.PlaneGeometry(CW + 1.4, FH);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (CW + 1.4) / 1.2, uv.getY(i) * FH / 1.2);
      fenceGeos.push(placed(g, kx, top + FH / 2, fz));
      for (let k = 0; k <= 4; k++) {
        fencePosts.push(placed(new THREE.CylinderGeometry(0.05, 0.05, FH, 6), kx - (CW + 1.4) / 2 + ((CW + 1.4) * k) / 4, top + FH / 2, fz));
      }
      fencePosts.push(placed(new THREE.BoxGeometry(CW + 1.4, 0.06, 0.06), kx, top + FH, fz));
    }
    group.add(new THREE.Mesh(mergeSimple(fenceGeos), mats.fence));
    const fp = new THREE.Mesh(mergeSimple(fencePosts), mats.metal);
    fp.castShadow = true;
    group.add(fp);

    // "juegos de la salud": three simple outdoor gym stations near the narrow end
    const gymG = [], gymY = [];
    const [pcx, pcz] = polyCentroid(P);
    // the gym goes past the end of the court that has room left
    const roomLow = kz - CL / 2 - minZ, roomHigh = maxZ - (kz + CL / 2);
    const gz0 = roomLow > roomHigh ? Math.max(kz - CL / 2 - 4.5, minZ + 5) : Math.min(kz + CL / 2 + 4.5, maxZ - 5);
    const span = rowSpan(gz0);
    const gx0 = span ? (span[0] + span[1]) / 2 : pcx;
    const gym = (x, z) => {
      const y = gy(x, z);
      // pull-up bar
      gymG.push(placed(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 8), x - 0.8, y + 1.2, z));
      gymG.push(placed(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 8), x + 0.8, y + 1.2, z));
      gymY.push(placed(new THREE.CylinderGeometry(0.035, 0.035, 1.7, 8).rotateZ(Math.PI / 2), x, y + 2.3, z));
    };
    const bars = (x, z) => {
      const y = gy(x, z);
      for (const s of [-1, 1]) {
        gymG.push(placed(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 8), x - 0.9, y + 0.55, z + s * 0.3));
        gymG.push(placed(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 8), x + 0.9, y + 0.55, z + s * 0.3));
        gymY.push(placed(new THREE.CylinderGeometry(0.035, 0.035, 1.9, 8).rotateZ(Math.PI / 2), x, y + 1.1, z + s * 0.3));
      }
    };
    const wheel = (x, z) => {
      const y = gy(x, z);
      gymG.push(placed(new THREE.CylinderGeometry(0.08, 0.09, 1.6, 8), x, y + 0.8, z));
      gymY.push(placed(new THREE.TorusGeometry(0.45, 0.035, 6, 20), x, y + 1.25, z + 0.12));
    };
    if (pointInPoly(gx0, gz0, P)) {
      gym(gx0 - 3.5, gz0);
      bars(gx0, gz0);
      wheel(gx0 + 3.2, gz0);
    }
    if (gymG.length) {
      const a = new THREE.Mesh(mergeSimple(gymG), mats.gym);
      const b = new THREE.Mesh(mergeSimple(gymY), mats.gymY);
      a.castShadow = b.castShadow = true;
      group.add(a, b);
    }
    plan.court = { x: kx, z: kz, w: CW, l: CL };
  }

  // ---- Trees: real trees from trees.js, placed on the lawns -----------------------------
  const trees = [];
  const free = (x, z, pad) => !onRadial(x, z, pad) && !onWalk(x, z, pad) && Math.hypot(x - cx, z - cz) > PLAZA_R + pad + 2;
  // an allée of jacarandás and lapachos on both sides of the circular walk
  {
    const n = 26;
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      for (const [side, kind] of [[-1, i % 3 === 0 ? "lapacho_pink" : "green"], [1, i % 4 === 1 ? "jacaranda" : i % 4 === 3 ? "lapacho_yellow" : "green"]]) {
        const r = walkMidAt(a) + side * (WALK_W / 2 + 3.2);
        const [x, z] = toXZ(a, r);
        if (!free(x, z, 1.5)) continue;
        if (r > islandAt(a) - 2.5) continue;
        trees.push({ x, z, y: gy(x, z), kind, scale: 0.95 + rnd() * 0.35 });
      }
    }
  }
  // loose groups on the inner lawns
  for (let k = 0; k < 140 && trees.length < 72; k++) {
    const a = rnd() * Math.PI * 2;
    const r = PLAZA_R + 9 + rnd() * (walkMidAt(a) - WALK_W / 2 - PLAZA_R - 16);
    const [x, z] = toXZ(a, r);
    if (!free(x, z, 3)) continue;
    if (plan.shelters.some((b) => { const [bx, bz] = polyCentroid(b.pts); return Math.hypot(bx - x, bz - z) < 7.5; })) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 7)) continue;
    const v = rnd();
    const kind = v < 0.55 ? "green" : v < 0.72 ? "lapacho_pink" : v < 0.86 ? "jacaranda" : "lapacho_yellow";
    trees.push({ x, z, y: gy(x, z), kind, scale: 0.9 + rnd() * 0.5 });
  }
  // shade trees around the court
  if (plan.court && plan.deporte) {
    const { x, z, w, l } = plan.court;
    for (const [dx, dz] of [[-1, -0.25], [-1, 0.25], [1, -0.25], [1, 0.25]]) {
      const tx = x + dx * (w / 2 + 2.6), tz = z + dz * l;
      if (pointInPoly(tx, tz, plan.deporte.pts)) trees.push({ x: tx, z: tz, y: gy(tx, tz), kind: "green", scale: 1.05 });
    }
  }

  // ---- Colliders: the fountain basin and the court fences ------------------------------
  const colliders = [
    { x: cx, z: cz, hx: 7.1, hz: 7.1, cos: Math.cos(Math.PI / 4), sin: Math.sin(Math.PI / 4), radius: 10 },
  ];

  // ---- Per-frame -------------------------------------------------------------------------
  let lastNight = -1;
  return {
    group,
    trees,
    colliders,
    lampCount: lampSpots.length,
    setNightFactor(n) {
      if (n === lastNight) return;
      lastNight = n;
      mats.lampGlass.emissiveIntensity = 0.15 + n * 3.2;
      haloMat.opacity = 0.2 + n * 0.65;
      halos.visible = n > 0.2;
      poolMat.opacity = n * 0.32;
      pools.visible = n > 0.2;
      mats.water.emissiveIntensity = n * 0.5;
      mats.falling.emissiveIntensity = 0.05 + n * 0.6;
    },
    update(timeSec, px, pz) {
      const d = Math.hypot(px - cx, pz - cz);
      group.visible = d < 1400;
      if (d > 400) return;
      tex.falling.offset.y = -timeSec * 0.9;
      tex.water.offset.set(Math.sin(timeSec * 0.3) * 0.05, timeSec * 0.02);
      const pulse = 1 + Math.sin(timeSec * 5.3) * 0.06 + Math.sin(timeSec * 11.7) * 0.03;
      jet.scale.set(1, pulse, 1);
      jet.position.y = 4.4 + 0.9 * pulse;
      jetTop.position.y = 4.4 + 1.8 * pulse;
    },
  };
}
