import * as THREE from "../vendor/three.module.min.js";
import { setAttached } from "./attach.js";

// Street detail built on top of the road ribbons: sidewalks with curbs, clean asphalt
// patches over intersections, zebra crossings, street lamps on every street and the
// pools of light they throw at night. Everything is merged per 400 m tile so the camera
// only draws the tiles it sees.

const TILE = 400;
const CURB_H = 0.16;
const CURB_W = 0.28;
const GRID = 30;

const tileKey = (x, z) => `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;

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

function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

// Growable vertex buffers for one tile of one material.
class TileBuilder {
  constructor() {
    this.tiles = new Map();
  }
  get(x, z) {
    const k = tileKey(x, z);
    let t = this.tiles.get(k);
    if (!t) {
      const tb = this;
      t = { pos: [], nor: [], uv: [], idx: [], quad(p, uvs, n) { tb.quad(this, p, uvs, n); } };
      this.tiles.set(k, t);
    }
    return t;
  }
  // Quad p0-p1-p2-p3 (in order around the edge), one flat normal, facing `up` side.
  quad(t, p, uvs, n) {
    const base = t.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      t.pos.push(p[i][0], p[i][1], p[i][2]);
      t.nor.push(n[0], n[1], n[2]);
      t.uv.push(uvs[i][0], uvs[i][1]);
    }
    // orient the two triangles so their face normal agrees with n
    const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2];
    const bx = p[2][0] - p[0][0], by = p[2][1] - p[0][1], bz = p[2][2] - p[0][2];
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) t.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else t.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  build(scene, material, { cast = false, receive = true, renderOrder = 0 } = {}) {
    const meshes = [];
    for (const t of this.tiles.values()) {
      if (!t.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(t.pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(t.nor, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(t.uv, 2));
      g.setIndex(t.idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, material);
      m.castShadow = cast;
      m.receiveShadow = receive;
      m.renderOrder = renderOrder;
      m.matrixAutoUpdate = false;
      const bs = g.boundingSphere;
      m.userData.cx = bs.center.x;
      m.userData.cz = bs.center.z;
      m.userData.cr = bs.radius;
      scene.add(m);
      meshes.push(m);
    }
    return meshes;
  }
  get vertexCount() {
    let n = 0;
    for (const t of this.tiles.values()) n += t.pos.length / 3;
    return n;
  }
}

// ---- Procedural textures (drawn here, so no outside assets or licences involved) ----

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

// Square "vainilla" sidewalk tiles like the ones on Salta's streets, with worn grout.
function sidewalkTextures() {
  const N = 4; // tiles across the texture
  const rnd = seeded(77);
  const shades = [];
  for (let i = 0; i < N * N; i++) shades.push(rnd());
  const map = canvasTex(512, 512, (g, w, h) => {
    const s = w / N;
    g.fillStyle = "#6f6a62";
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const v = shades[y * N + x];
        const base = 150 + v * 26;
        g.fillStyle = `rgb(${base + 8},${base + 2},${base - 10})`;
        g.fillRect(x * s + 3, y * s + 3, s - 6, s - 6);
        // the 4x4 raised pads of a vainilla tile
        for (let py = 0; py < 4; py++) {
          for (let px = 0; px < 4; px++) {
            g.fillStyle = `rgba(255,250,235,${0.07 + rnd() * 0.05})`;
            g.fillRect(x * s + 10 + px * (s - 20) / 4, y * s + 10 + py * (s - 20) / 4, (s - 20) / 4 - 6, (s - 20) / 4 - 6);
          }
        }
      }
    }
    // grime and stains
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(40,34,28,${rnd() * 0.08})`;
      const r = 1 + rnd() * 6;
      g.beginPath();
      g.arc(rnd() * w, rnd() * h, r, 0, Math.PI * 2);
      g.fill();
    }
  });
  const normal = canvasTex(
    512,
    512,
    (g, w, h) => {
      const s = w / N;
      g.fillStyle = "rgb(128,128,255)";
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          // grout lines read as small grooves
          g.fillStyle = "rgb(100,128,240)";
          g.fillRect(x * s, y * s, 4, s);
          g.fillStyle = "rgb(156,128,240)";
          g.fillRect(x * s + s - 4, y * s, 4, s);
          g.fillStyle = "rgb(128,156,240)";
          g.fillRect(x * s, y * s, s, 4);
          g.fillStyle = "rgb(128,100,240)";
          g.fillRect(x * s, y * s + s - 4, s, 4);
          for (let py = 0; py < 4; py++) {
            for (let px = 0; px < 4; px++) {
              const x0 = x * s + 10 + (px * (s - 20)) / 4;
              const y0 = y * s + 10 + (py * (s - 20)) / 4;
              const ps = (s - 20) / 4 - 6;
              g.fillStyle = "rgb(110,128,245)";
              g.fillRect(x0, y0, 2, ps);
              g.fillStyle = "rgb(146,128,245)";
              g.fillRect(x0 + ps - 2, y0, 2, ps);
            }
          }
        }
      }
    },
    { srgb: false }
  );
  return { map, normal };
}

function curbTexture() {
  const rnd = seeded(91);
  return canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = "#9d9a94";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const c = 110 + rnd() * 70;
      g.fillStyle = `rgba(${c},${c},${c - 4},0.35)`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    // joints every ~1 m
    g.fillStyle = "rgba(50,48,45,0.55)";
    for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 2, h);
    // tyre-black along the bottom edge
    const grd = g.createLinearGradient(0, h, 0, h * 0.4);
    grd.addColorStop(0, "rgba(30,28,26,0.6)");
    grd.addColorStop(1, "rgba(30,28,26,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  });
}

function zebraTexture() {
  return canvasTex(128, 32, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = "rgba(238,236,228,0.92)";
    g.fillRect(0, 0, w * 0.5, h);
    // worn paint
    const rnd = seeded(5);
    for (let i = 0; i < 260; i++) {
      g.clearRect(rnd() * w * 0.5, rnd() * h, 2 + rnd() * 4, 1 + rnd() * 3);
    }
  });
}

function poolTexture() {
  return canvasTex(
    128,
    128,
    (g, w, h) => {
      const grd = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      grd.addColorStop(0, "rgba(255,255,255,1)");
      grd.addColorStop(0.35, "rgba(255,255,255,0.55)");
      grd.addColorStop(0.7, "rgba(255,255,255,0.15)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
    },
    { repeat: false }
  );
}

export function buildStreets({ scene, roads, getHeightAt, asphaltMap, routeLamps = [] }) {
  // --- spatial grid of every road segment ---
  const grid = new Map();
  const segs = [];
  roads.forEach((r, ri) => {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i];
      const [bx, bz] = r.pts[i + 1];
      const s = { ax, az, bx, bz, hw: r.halfW, ri, sw: r.sidewalk };
      segs.push(s);
      const pad = r.halfW + 6;
      const x0 = Math.floor((Math.min(ax, bx) - pad) / GRID);
      const x1 = Math.floor((Math.max(ax, bx) + pad) / GRID);
      const z0 = Math.floor((Math.min(az, bz) - pad) / GRID);
      const z1 = Math.floor((Math.max(az, bz) + pad) / GRID);
      for (let gx = x0; gx <= x1; gx++)
        for (let gz = z0; gz <= z1; gz++) {
          const k = `${gx},${gz}`;
          let l = grid.get(k);
          if (!l) grid.set(k, (l = []));
          l.push(s);
        }
    }
  });
  const near = (x, z) => grid.get(`${Math.floor(x / GRID)},${Math.floor(z / GRID)}`) || [];

  // Is (x,z) on the asphalt of any road other than `ri` (or of `ri` itself, tighter)?
  const onOtherRoad = (x, z, ri, margin = 0.35) => {
    for (const s of near(x, z)) {
      const lim = s.ri === ri ? s.hw - 0.25 : s.hw + margin;
      if (distToSeg(x, z, s.ax, s.az, s.bx, s.bz) < lim) return true;
    }
    return false;
  };

  const urban = (x, z) => getHeightAt(x, z) < 54;

  const sidewalk = new TileBuilder();
  const curb = new TileBuilder();

  // --- sidewalks + curbs along both sides of every street ---
  const STEP = 9;
  roads.forEach((r, ri) => {
    if (!r.sidewalk) return;
    const dense = [];
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i];
      const [bx, bz] = r.pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP));
      for (let k = 0; k < n; k++) dense.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
    dense.push(r.pts[r.pts.length - 1]);
    if (dense.length < 2) return;

    const W = r.sidewalk;
    const samples = dense.map((c, i) => {
      const p = dense[Math.max(0, i - 1)];
      const q = dense[Math.min(dense.length - 1, i + 1)];
      let tx = q[0] - p[0];
      let tz = q[1] - p[1];
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      return { x: c[0], z: c[1], nx: -tz, nz: tx };
    });
    let along = 0;
    samples.forEach((s, i) => {
      if (i) along += Math.hypot(s.x - samples[i - 1].x, s.z - samples[i - 1].z);
      s.v = along;
    });

    for (const side of [-1, 1]) {
      const pt = (s, off) => [s.x + s.nx * side * off, s.z + s.nz * side * off];
      const ok = samples.map((s) => {
        if (!urban(s.x, s.z)) return false;
        for (const off of [r.halfW + 0.4, r.halfW + W * 0.5, r.halfW + W]) {
          const [x, z] = pt(s, off);
          if (onOtherRoad(x, z, ri)) return false;
        }
        return true;
      });
      for (let i = 0; i < samples.length - 1; i++) {
        if (!ok[i] || !ok[i + 1]) continue;
        const a = samples[i];
        const b = samples[i + 1];
        const P = (s, off, dy) => {
          const [x, z] = pt(s, off);
          return [x, getHeightAt(x, z) + dy, z];
        };
        const t = sidewalk.get(a.x, a.z);
        const c = curb.get(a.x, a.z);
        const nOut = [-a.nx * side, 0, -a.nz * side]; // the curb face looks at the road
        const i0 = r.halfW;
        const i1 = r.halfW + CURB_W;
        const o = r.halfW + W;
        // curb face (road level up to the top)
        c.quad(
          [P(a, i0, 0.0), P(b, i0, 0.0), P(b, i0, CURB_H), P(a, i0, CURB_H)],
          [[a.v, 0], [b.v, 0], [b.v, 0.6], [a.v, 0.6]],
          nOut
        );
        // curb top band
        c.quad(
          [P(a, i0, CURB_H), P(b, i0, CURB_H), P(b, i1, CURB_H), P(a, i1, CURB_H)],
          [[a.v, 0.6], [b.v, 0.6], [b.v, 1], [a.v, 1]],
          [0, 1, 0]
        );
        // tiled walking surface, tiles ~0.65 m (4 per texture -> 2.6 m per repeat)
        t.quad(
          [P(a, i1, CURB_H), P(b, i1, CURB_H), P(b, o, CURB_H), P(a, o, CURB_H)],
          [[i1 / 2.6, a.v / 2.6], [i1 / 2.6, b.v / 2.6], [o / 2.6, b.v / 2.6], [o / 2.6, a.v / 2.6]],
          [0, 1, 0]
        );
      }
    }
  });

  // --- intersections: clean asphalt patch + zebra crossings on each arm ---
  const nodes = new Map();
  roads.forEach((r, ri) => {
    r.pts.forEach((p, k) => {
      const key = `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
      let n = nodes.get(key);
      if (!n) nodes.set(key, (n = { x: p[0], z: p[1], arms: [] }));
      for (const nb of [k - 1, k + 1]) {
        if (nb < 0 || nb >= r.pts.length) continue;
        const dx = r.pts[nb][0] - p[0];
        const dz = r.pts[nb][1] - p[1];
        const len = Math.hypot(dx, dz);
        if (len < 0.5) continue;
        n.arms.push({ dx: dx / len, dz: dz / len, len, hw: r.halfW, ri, cls: r.cls, yBias: r.yBias });
      }
    });
  });

  const patch = new TileBuilder();
  const zebra = new TileBuilder();
  let crossings = 0;
  let junctions = 0;
  for (const n of nodes.values()) {
    if (n.arms.length < 3 || !urban(n.x, n.z)) continue;
    junctions++;
    let R = 0;
    let yb = 0;
    for (const a of n.arms) {
      R = Math.max(R, a.hw);
      yb = Math.max(yb, a.yBias);
    }
    R += 0.6;
    const y = (x, z) => getHeightAt(x, z) + yb + 0.012;
    // plain-asphalt disc (no lane paint through the middle of the junction)
    const t = patch.get(n.x, n.z);
    const SEG = 14;
    for (let k = 0; k < SEG; k++) {
      const a0 = (k / SEG) * Math.PI * 2;
      const a1 = ((k + 1) / SEG) * Math.PI * 2;
      const p0x = n.x + Math.cos(a0) * R, p0z = n.z + Math.sin(a0) * R;
      const p1x = n.x + Math.cos(a1) * R, p1z = n.z + Math.sin(a1) * R;
      const uvOf = (x, z) => [0.1 + 0.28 * ((x - n.x) / (2 * R) + 0.5), (z - n.z) / 14];
      t.quad(
        [[n.x, y(n.x, n.z), n.z], [p0x, y(p0x, p0z), p0z], [p1x, y(p1x, p1z), p1z], [n.x, y(n.x, n.z), n.z]],
        [uvOf(n.x, n.z), uvOf(p0x, p0z), uvOf(p1x, p1z), uvOf(n.x, n.z)],
        [0, 1, 0]
      );
    }
    // zebra crossing just outside the junction on every proper street
    if (crossings > 3200) continue;
    for (const a of n.arms) {
      if (a.cls === "service" || a.hw < 3.8 || a.len < R + 6) continue;
      const d0 = R + 0.6;
      const d1 = d0 + 3.0;
      const px = -a.dz;
      const pz = a.dx;
      const hw = a.hw - 0.2;
      const c = (d, s) => {
        const x = n.x + a.dx * d + px * hw * s;
        const z = n.z + a.dz * d + pz * hw * s;
        return [x, getHeightAt(x, z) + a.yBias + 0.02, z];
      };
      const reps = Math.round((hw * 2) / 1.0);
      zebra.get(n.x, n.z).quad([c(d0, -1), c(d0, 1), c(d1, 1), c(d1, -1)], [[0, 0], [reps, 0], [reps, 1], [0, 1]], [0, 1, 0]);
      crossings++;
    }
  }

  // --- street lamps on every street (instanced) + light pools on the ground ---
  const lamps = [];
  const rnd = seeded(4242);
  const nearRouteLamp = (x, z) => routeLamps.some((l) => Math.abs(l.x - x) < 18 && Math.abs(l.z - z) < 18);
  roads.forEach((r, ri) => {
    if (!r.sidewalk || lamps.length > 5200) return;
    let carry = rnd() * 30;
    let side = rnd() < 0.5 ? 1 : -1;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i];
      const [bx, bz] = r.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5) continue;
      const dx = (bx - ax) / len;
      const dz = (bz - az) / len;
      let d = carry;
      for (; d < len; d += 34) {
        side = -side;
        const off = r.halfW + 0.65;
        const x = ax + dx * d - dz * side * off;
        const z = az + dz * d + dx * side * off;
        if (!urban(x, z) || onOtherRoad(x, z, ri, 0.8) || nearRouteLamp(x, z)) continue;
        // arm points back over the road
        lamps.push({ x, z, y: getHeightAt(x, z) + CURB_H, yaw: Math.atan2(-dz * side, dx * side), rx: dz * side, rz: -dx * side });
      }
      carry = d - len;
    }
  });

  const dummy = new THREE.Object3D();
  const poleGeo = new THREE.CylinderGeometry(0.07, 0.11, 7.4, 6);
  poleGeo.translate(0, 3.7, 0);
  const armGeo = new THREE.BoxGeometry(0.08, 0.08, 1.9);
  armGeo.translate(0, 7.25, -0.9);
  const headGeo = new THREE.BoxGeometry(0.32, 0.12, 0.7);
  headGeo.translate(0, 7.18, -1.8);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3f45, metalness: 0.6, roughness: 0.5 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xf6f1e2, emissive: 0xffe2b0, emissiveIntensity: 0.2 });

  const byTile = new Map();
  const lampMeshes = [];
  for (const l of lamps) {
    const k = tileKey(l.x, l.z);
    let list = byTile.get(k);
    if (!list) byTile.set(k, (list = []));
    list.push(l);
  }
  for (const list of byTile.values()) {
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, list.length);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, list.length);
    const heads = new THREE.InstancedMesh(headGeo, headMat, list.length);
    list.forEach((l, i) => {
      dummy.position.set(l.x, l.y, l.z);
      dummy.rotation.set(0, l.yaw, 0);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      arms.setMatrixAt(i, dummy.matrix);
      heads.setMatrixAt(i, dummy.matrix);
    });
    for (const m of [poles, arms, heads]) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      m.castShadow = false;
      m.userData.cx = m.boundingSphere.center.x;
      m.userData.cz = m.boundingSphere.center.z;
      m.userData.cr = m.boundingSphere.radius;
      scene.add(m);
      lampMeshes.push(m);
    }
  }

  // Pools of light: flat additive quads hovering just above the sidewalk height
  const pools = new TileBuilder();
  const poolTargets = [...lamps.map((l) => ({ x: l.x + l.rx * 2.2, z: l.z + l.rz * 2.2, r: 7.5 })), ...routeLamps.map((l) => ({ x: l.x, z: l.z, r: 8 }))];
  for (const p of poolTargets) {
    const y = getHeightAt(p.x, p.z) + CURB_H + 0.03;
    pools.get(p.x, p.z).quad(
      [[p.x - p.r, y, p.z - p.r], [p.x + p.r, y, p.z - p.r], [p.x + p.r, y, p.z + p.r], [p.x - p.r, y, p.z + p.r]],
      [[0, 0], [1, 0], [1, 1], [0, 1]],
      [0, 1, 0]
    );
  }

  // --- materials ---
  const sw = sidewalkTextures();
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: sw.map,
    normalMap: sw.normal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.86,
  });
  const curbMat = new THREE.MeshStandardMaterial({ map: curbTexture(), roughness: 0.8 });
  const patchMat = new THREE.MeshStandardMaterial({
    map: asphaltMap,
    roughness: 0.8,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const zebraMat = new THREE.MeshStandardMaterial({
    map: zebraTexture(),
    transparent: true,
    alphaTest: 0.3,
    roughness: 0.6,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  zebraMat.userData.noAO = true;
  const poolMat = new THREE.MeshBasicMaterial({
    map: poolTexture(),
    color: 0xffd8a0,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });

  const swMeshes = sidewalk.build(scene, sidewalkMat);
  const curbMeshes = curb.build(scene, curbMat);
  const patchMeshes = patch.build(scene, patchMat);
  const zebraMeshes = zebra.build(scene, zebraMat);
  for (const m of zebraMeshes) m.userData.noAO = true;
  const poolMeshes = pools.build(scene, poolMat, { receive: false, renderOrder: 2 });
  for (const m of poolMeshes) {
    m.userData.noAO = true;
    scene.remove(m);
  }

  const detailMeshes = [...swMeshes, ...curbMeshes, ...zebraMeshes, ...lampMeshes];
  let detailDist = 900;
  let night = false;
  let lastX = 1e9, lastZ = 1e9;
  const within = (m, extra = 0) =>
    Math.hypot(m.userData.cx - lastX, m.userData.cz - lastZ) - m.userData.cr < detailDist + extra;
  const applyVisibility = () => {
    for (const m of detailMeshes) setAttached(scene, m, within(m));
    for (const m of patchMeshes) setAttached(scene, m, within(m, 300));
    for (const m of poolMeshes) setAttached(scene, m, night && within(m, -detailDist * 0.4));
  };

  // Height you stand at: the sidewalk is a curb's height above the street.
  const walkOffsetAt = (x, z) => {
    let best = Infinity;
    let bestSeg = null;
    for (const s of near(x, z)) {
      const d = distToSeg(x, z, s.ax, s.az, s.bx, s.bz);
      if (d < s.hw) return 0; // on asphalt
      if (d < best) {
        best = d;
        bestSeg = s;
      }
    }
    if (bestSeg && bestSeg.sw && best < bestSeg.hw + bestSeg.sw && urban(x, z)) return CURB_H;
    return 0;
  };

  return {
    stats: {
      sidewalkVerts: sidewalk.vertexCount + curb.vertexCount,
      junctions,
      crossings,
      lamps: lamps.length,
      meshes: swMeshes.length + curbMeshes.length + patchMeshes.length + zebraMeshes.length + poolMeshes.length,
    },
    lamps,
    walkOffsetAt,
    setNightFactor(f) {
      headMat.emissiveIntensity = 0.2 + f * 3.2;
      poolMat.opacity = f * 0.5;
      night = f > 0.05;
      applyVisibility();
    },
    // Hide street detail far from the player (cheaper on slow PCs and phones)
    setDetailDistance(d) {
      detailDist = d;
      applyVisibility();
    },
    updateVisibility(px, pz) {
      if (Math.abs(px - lastX) + Math.abs(pz - lastZ) < 25) return;
      lastX = px;
      lastZ = pz;
      applyVisibility();
    },
  };
}
