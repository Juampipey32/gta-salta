import * as THREE from "../vendor/three.module.min.js";

// Real buildings of Salta from Google Open Buildings (footprints and 2023 heights), packed by
// tools/edificios/build.py. There are ~86,000, so geometry is built tile by tile around the
// player and thrown away once it is far behind.

const TILE = 360;
const CELL = 36; // same cells as the collision grid in world.js

export function decodeBuildings(buffer) {
  const u8 = new Uint8Array(buffer);
  let o = 0;
  const vi = () => {
    let r = 0, s = 0, b;
    do {
      b = u8[o++];
      r |= (b & 127) << s;
      s += 7;
    } while (b & 128);
    return r >>> 0;
  };
  const zz = () => {
    const n = vi();
    return n & 1 ? -((n + 1) / 2) : n / 2;
  };
  const n = vi();
  const start = new Uint32Array(n + 1);
  const front = new Uint8Array(n);
  const height = new Float32Array(n);
  const pts = new Float32Array(buffer.byteLength); // always more than the points need
  let k = 0, fx = 0, fz = 0;
  for (let i = 0; i < n; i++) {
    const h = vi();
    front[i] = h & 1;
    height[i] = vi() / 4;
    start[i] = k;
    let x = fx, z = fz;
    for (let j = 0; j < h >> 1; j++) {
      x += zz();
      z += zz();
      if (j === 0) { fx = x; fz = z; }
      pts[k++] = x / 4;
      pts[k++] = z / 4;
    }
  }
  start[n] = k;
  if (o !== u8.length) throw new Error("edificios: archivo incompleto");
  return { n, start, front, height, pts: pts.slice(0, k) };
}

// Collision boxes for a footprint `at(j) -> [x, z]` of m points, turned to the unit direction (c, s).
// A rectangle is one box; L shapes and the like are cut in slices, so their yards and corners
// are not invisible walls.
export function footprintColliders(at, m, c, s) {
  const P = [];
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9, area = 0;
  for (let j = 0; j < m; j++) {
    const [x, z] = at(j);
    const u = x * c + z * s, v = -x * s + z * c;
    P.push([u, v]);
    u0 = Math.min(u0, u); u1 = Math.max(u1, u);
    v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  for (let j = 0; j < m; j++) {
    const a = P[j], b = P[(j + 1) % m];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const full = Math.abs(area) / 2 > (u1 - u0) * (v1 - v0) * 0.86;
  const k = full ? 1 : Math.min(40, Math.max(2, Math.ceil((u1 - u0) / 3)));
  const out = [];
  for (let i = 0; i < k; i++) {
    const a = u0 + ((u1 - u0) * i) / k, b = u0 + ((u1 - u0) * (i + 1)) / k, mid = (a + b) / 2;
    let lo = v0, hi = v1;
    if (!full) {
      lo = 1e9;
      hi = -1e9;
      for (let j = 0; j < m; j++) {
        const p = P[j], q = P[(j + 1) % m];
        if (p[0] > mid === q[0] > mid) continue;
        const v = p[1] + ((q[1] - p[1]) * (mid - p[0])) / (q[0] - p[0]);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      if (hi - lo < 0.3) continue;
    }
    const w = (lo + hi) / 2, hx = (b - a) / 2, hz = (hi - lo) / 2;
    out.push({ x: mid * c - w * s, z: mid * s + w * c, hx, hz, cos: c, sin: -s, radius: Math.hypot(hx, hz) });
  }
  return out;
}

// cheap repeatable random numbers per building
const hash = (i, k) => {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
};

const STYLES = ["colonial", "commercial", "chalet", "industrial"];
const ROOFS = [[0.27, 0.25, 0.24], [0.36, 0.35, 0.33], [0.3, 0.13, 0.08], [0.22, 0.22, 0.23], [0.42, 0.4, 0.37], [0.34, 0.17, 0.11]];

export function createCityBuildings({ scene, data, getHeightAt, isHeroZone, districtStyle, tints, wallMaterials, terracotta }) {
  const { n, start, front, height, pts } = data;
  // centre, half sizes and direction of the box around each footprint
  const box = new Float32Array(n * 6);
  const style = new Uint8Array(n); // index in STYLES, 255 = not built (a landmark stands there)
  const pitched = new Uint8Array(n);
  const tiles = new Map();

  for (let i = 0; i < n; i++) {
    const a = start[i], m = (start[i + 1] - a) / 2;
    // direction: the street wall (always the first edge) or the longest edge
    let e = 0;
    if (!front[i]) {
      let best = 0;
      for (let j = 0; j < m; j++) {
        const q = (j + 1) % m;
        const l = (pts[a + q * 2] - pts[a + j * 2]) ** 2 + (pts[a + q * 2 + 1] - pts[a + j * 2 + 1]) ** 2;
        if (l > best) { best = l; e = j; }
      }
    }
    const f = (e + 1) % m;
    let c = pts[a + f * 2] - pts[a + e * 2], s = pts[a + f * 2 + 1] - pts[a + e * 2 + 1];
    const L = Math.hypot(c, s) || 1;
    c /= L;
    s /= L;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9, area = 0;
    for (let j = 0; j < m; j++) {
      const x = pts[a + j * 2], z = pts[a + j * 2 + 1], q = (j + 1) % m;
      const u = x * c + z * s, v = -x * s + z * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u);
      v0 = Math.min(v0, v); v1 = Math.max(v1, v);
      area += x * pts[a + q * 2 + 1] - pts[a + q * 2] * z;
    }
    area = Math.abs(area) / 2;
    const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2, hx = (u1 - u0) / 2, hz = (v1 - v0) / 2;
    const x = uc * c - vc * s, z = uc * s + vc * c;
    box.set([x, z, hx, hz, c, s], i * 6);
    if (isHeroZone(x, z, Math.max(hx, hz))) { style[i] = 255; continue; }

    // Look: by district, size and height (the data says nothing about the facade)
    const zone = districtStyle(x, z), r = hash(i, 1);
    let h = height[i] || 4 + hash(i, 2) * 2;
    let st;
    if (h >= 11) st = "commercial";
    else if (zone === "industrial" && area > 420) st = "industrial";
    else if (zone === "chalet") st = front[i] && r < 0.05 ? "commercial" : "chalet";
    else if (front[i] && r < (zone === "colonial" ? 0.24 : 0.14)) st = "commercial";
    else if (zone === "colonial") st = "colonial";
    else st = r < 0.6 ? "colonial" : "chalet";
    // the facade textures need a full ground floor
    height[i] = Math.max(h, st === "chalet" ? 3.4 : st === "industrial" ? 5 : 4.7);
    style[i] = STYLES.indexOf(st);
    if (m === 4 && st === "chalet" && h < 9 && area > 40 && area < 320 && area > hx * hz * 3.2) {
      pitched[i] = hash(i, 3) < (zone === "chalet" ? 0.75 : 0.22) ? 1 : 0;
    }
    const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    let t = tiles.get(key);
    if (!t) {
      const [gx, gz] = [Math.floor(x / TILE), Math.floor(z / TILE)];
      tiles.set(key, (t = { x: (gx + 0.5) * TILE, z: (gz + 0.5) * TILE, ids: [], meshes: null }));
    }
    t.ids.push(i);
  }

  const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });

  // --- geometry of one tile ---
  const newBag = () => ({ p: [], n: [], uv: [], c: [], s: [], idx: [] });
  const toMesh = (b, material) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(b.p), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(b.n), 3));
    if (b.uv.length) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(b.uv), 2));
    if (b.c.length) g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(b.c), 3));
    if (b.s.length) g.setAttribute("bseed", new THREE.BufferAttribute(new Float32Array(b.s), 1));
    g.setIndex(b.idx);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.name = "edificios_google";
    scene.add(mesh);
    return mesh;
  };

  const buildTile = (t) => {
    const walls = {}, flat = newBag(), tiled = newBag();
    for (const i of t.ids) {
      const a = start[i], m = (start[i + 1] - a) / 2, h = height[i], st = STYLES[style[i]];
      const B = (walls[st] ||= newBag());
      const X = (j) => pts[a + (j % m) * 2], Z = (j) => pts[a + (j % m) * 2 + 1];
      const ground = getHeightAt(box[i * 6], box[i * 6 + 1]) - 0.45;
      let lo = ground, hi = -1e9;
      for (let j = 0; j < m; j++) {
        const y = getHeightAt(X(j), Z(j));
        lo = Math.min(lo, y - 0.4);
        hi = Math.max(hi, y);
      }
      const top = Math.max(ground + h, hi + 2.6);
      const list = tints[st], tint = list[Math.floor(hash(i, 4) * list.length)], l = 0.86 + hash(i, 5) * 0.2;
      const seed = hash(i, 6) * 97;
      const vTile = st === "commercial" ? h / 15 : Math.max(1, Math.round(h / 10));
      const v0 = ((lo - ground) / h) * vTile, v1 = ((top - ground) / h) * vTile;
      for (let j = 0; j < m; j++) {
        const x0 = X(j), z0 = Z(j), x1 = X(j + 1), z1 = Z(j + 1);
        const L = Math.hypot(x1 - x0, z1 - z0) || 1, nx = (z1 - z0) / L, nz = -(x1 - x0) / L;
        // short walls take a slice of the texture instead of squeezing a whole facade in
        const uu = L < 6 ? L / 10 : Math.max(1, Math.round(L / 10)), k = B.p.length / 3;
        B.p.push(x0, lo, z0, x1, lo, z1, x1, top, z1, x0, top, z0);
        B.uv.push(uu, v0, 0, v0, 0, v1, uu, v1);
        for (let q = 0; q < 4; q++) {
          B.n.push(nx, 0, nz);
          B.c.push(tint[0] * l, tint[1] * l, tint[2] * l);
          B.s.push(seed);
        }
        B.idx.push(k, k + 3, k + 2, k, k + 2, k + 1);
      }
      if (pitched[i]) hipRoof(tiled, i, top);
      else flatRoof(flat, i, a, m, top);
    }
    t.meshes = Object.entries(walls).map(([st, b]) => toMesh(b, wallMaterials[st]));
    if (flat.idx.length) t.meshes.push(toMesh(flat, roofMat));
    if (tiled.idx.length) t.meshes.push(toMesh(tiled, terracotta));
  };

  const flatRoof = (R, i, a, m, top) => {
    const contour = [];
    for (let j = 0; j < m; j++) contour.push(new THREE.Vector2(pts[a + j * 2], pts[a + j * 2 + 1]));
    const col = ROOFS[Math.floor(hash(i, 7) * ROOFS.length)], l = 0.8 + hash(i, 8) * 0.4, k = R.p.length / 3;
    for (const v of contour) {
      R.p.push(v.x, top, v.y);
      R.n.push(0, 1, 0);
      R.c.push(col[0] * l, col[1] * l, col[2] * l);
    }
    for (const [p, q, r] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const P = contour[p], Q = contour[q], S = contour[r];
      const up = (Q.x - P.x) * (S.y - P.y) - (Q.y - P.y) * (S.x - P.x) < 0;
      R.idx.push(k + p, k + (up ? q : r), k + (up ? r : q));
    }
  };

  // four tiled slopes over the box of the house, with eaves
  const hipRoof = (R, i, top) => {
    let [x, z, hx, hz, c, s] = box.subarray(i * 6, i * 6 + 6);
    if (hz > hx) [hx, hz, c, s] = [hz, hx, -s, c];
    hx += 0.4;
    hz += 0.4;
    const rise = hz * 0.42, rx = hx - hz * 0.85, y = top - 0.05;
    const P = (u, v, yy) => [x + u * c - v * s, yy, z + u * s + v * c];
    const A = P(-hx, -hz, y), B = P(hx, -hz, y), C = P(hx, hz, y), D = P(-hx, hz, y);
    const E = P(-rx, 0, y + rise), F = P(rx, 0, y + rise);
    const face = (poly, along) => {
      const [p, q, r] = poly;
      const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], wx = r[0] - p[0], wy = r[1] - p[1], wz = r[2] - p[2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const flip = ny < 0 ? -1 : 1, l = (Math.hypot(nx, ny, nz) || 1) * flip, k = R.p.length / 3;
      for (const v of poly) {
        const du = (v[0] - x) * c + (v[2] - z) * s, dv = -(v[0] - x) * s + (v[2] - z) * c;
        R.p.push(...v);
        R.n.push(nx / l, ny / l, nz / l);
        R.uv.push((along ? du : dv) / 5, (hz - Math.abs(along ? dv : du - Math.sign(du) * (hx - hz))) / 5);
      }
      for (let j = 1; j < poly.length - 1; j++) R.idx.push(k, k + (flip > 0 ? j : j + 1), k + (flip > 0 ? j + 1 : j));
    };
    face([A, B, F, E], true);
    face([C, D, E, F], true);
    face([B, C, F], false);
    face([D, A, E], false);
  };

  // --- what stands near a collision cell (made on demand: most cells are never visited) ---
  const cells = new Map();
  for (let i = 0; i < n; i++) {
    if (style[i] === 255) continue;
    const x = box[i * 6], z = box[i * 6 + 1], R = Math.hypot(box[i * 6 + 2], box[i * 6 + 3]);
    // the resolver looks one cell around the player; longer buildings go in every cell they reach
    const pad = Math.max(0, R - CELL + 3);
    for (let gx = Math.floor((x - pad) / CELL); gx <= Math.floor((x + pad) / CELL); gx++) {
      for (let gz = Math.floor((z - pad) / CELL); gz <= Math.floor((z + pad) / CELL); gz++) {
        const key = `${gx},${gz}`;
        const l = cells.get(key);
        if (l) l.push(i);
        else cells.set(key, [i]);
      }
    }
  }
  const collidersIn = (key) =>
    (cells.get(key) || []).flatMap((i) => {
      const a = start[i];
      return footprintColliders((j) => [pts[a + j * 2], pts[a + j * 2 + 1]], (start[i + 1] - a) / 2, box[i * 6 + 4], box[i * 6 + 5]);
    });

  // Houses whose street wall can take 3D doors, balconies, shop windows and signs
  const frontHouses = (cx, cz, max) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      if (!front[i] || style[i] > 1) continue;
      const a = start[i], x0 = pts[a], z0 = pts[a + 1], x1 = pts[a + 2], z1 = pts[a + 3];
      const w = Math.hypot(x1 - x0, z1 - z0);
      // wider walls repeat the texture, and the pieces are laid out for one repeat
      if (w < 6 || w > 14.9) continue;
      const nx = (z1 - z0) / w, nz = -(x1 - x0) / w, d = 8;
      const x = (x0 + x1) / 2 - (nx * d) / 2, z = (z0 + z1) / 2 - (nz * d) / 2;
      out.push({
        cx: x, cz: z, w, d, h: height[i], yaw: Math.atan2(nx, nz), style: STYLES[style[i]], front: 1,
        baseY: getHeightAt(box[i * 6], box[i * 6 + 1]) - 0.45, far: Math.hypot(x - cx, z - cz),
      });
    }
    return out.sort((p, q) => p.far - q.far).slice(0, max);
  };

  // --- streaming ---
  let base = 950, reach = 1;
  let range = base;
  const all = [...tiles.values()];
  const drop = (t) => {
    for (const m of t.meshes) {
      scene.remove(m);
      m.geometry.dispose();
    }
    t.meshes = null;
  };
  return {
    count: all.reduce((s, t) => s + t.ids.length, 0),
    collidersIn,
    frontHouses,
    // geometry range by quality; `d` is the street detail distance (900 / 650 / 420)
    setDetailDistance(d) {
      base = d < 500 ? 480 : d < 700 ? 850 : 1250;
      range = base * reach;
    },
    // seen from high up it takes more city: `k` times the usual distance
    setReach(k) {
      reach = k;
      range = base * reach;
    },
    // the blocks around the player at once, the rest one tile per frame, nearest first
    update(px, pz) {
      let next = null, best = range;
      for (const t of all) {
        const dist = Math.hypot(t.x - px, t.z - pz);
        if (t.meshes) {
          if (dist > range + TILE) drop(t);
        } else if (dist < TILE) buildTile(t);
        else if (dist < best) {
          best = dist;
          next = t;
        }
      }
      if (next) buildTile(next);
    },
    stats: () => ({ zonas: all.filter((t) => t.meshes).length, deZonas: all.length, range }),
  };
}
