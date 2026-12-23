import * as THREE from "../vendor/three.module.min.js";
import { buildStreets } from "./streets.js";
import { buildFacadeDetails } from "./facades.js";
import { createCityBuildings, footprintColliders } from "./cityBuildings.js";
import { planTresCerritos, buildTresCerritos } from "./plazaTresCerritos.js";

function mergeGeometries(geos) {
  if (!geos.length) return null;
  let totalVerts = 0;
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  const uvArr = new Float32Array(totalVerts * 2);
  // optional per-building attributes (tint + window seed), kept only if every piece has them
  const extras = ["color", "bseed"]
    .filter((name) => nonIndexed.every((g) => g.attributes[name]))
    .map((name) => {
      const size = nonIndexed[0].attributes[name].itemSize;
      return { name, size, arr: new Float32Array(totalVerts * size), off: 0 };
    });

  let offset3 = 0;
  let offset2 = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position.array;
    const norm = g.attributes.normal.array;
    const uv = g.attributes.uv ? g.attributes.uv.array : null;
    const count = g.attributes.position.count;

    posArr.set(pos, offset3);
    normArr.set(norm, offset3);
    if (uv) uvArr.set(uv, offset2);
    for (const ex of extras) {
      ex.arr.set(g.attributes[ex.name].array, ex.off);
      ex.off += count * ex.size;
    }
    offset3 += count * 3;
    offset2 += count * 2;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normArr, 3));
  merged.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));
  for (const ex of extras) merged.setAttribute(ex.name, new THREE.BufferAttribute(ex.arr, ex.size));
  merged.computeBoundingSphere();
  return merged;
}

// Spatial chunking: split city-wide geometry into tiles so the camera and the
// sun's shadow camera only draw the tiles they actually see.
const CHUNK_SIZE = 400;
const chunkKeyOf = (x, z) => `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;

function geoCenterXZ(geo) {
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox;
  return [(bb.min.x + bb.max.x) * 0.5, (bb.min.z + bb.max.z) * 0.5];
}

function bucketGeosByChunk(geos) {
  const buckets = new Map();
  for (const g of geos) {
    const [x, z] = geoCenterXZ(g);
    const key = chunkKeyOf(x, z);
    let list = buckets.get(key);
    if (!list) buckets.set(key, (list = []));
    list.push(g);
  }
  return buckets;
}

// Merge geometries per tile and add one shadow-casting mesh per tile.
function addChunkedMeshes(scene, geos, material, { cast = true, receive = true } = {}) {
  const meshes = [];
  for (const list of bucketGeosByChunk(geos).values()) {
    const merged = mergeGeometries(list);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    meshes.push(mesh);
  }
  return meshes;
}

// One InstancedMesh per tile (and per material) so instanced trees can be culled.
function addChunkedInstances(scene, geo, material, items, writeMatrix, { cast = true, receive = true } = {}) {
  const buckets = new Map();
  items.forEach((it, idx) => {
    const key = chunkKeyOf(it.x, it.z);
    let list = buckets.get(key);
    if (!list) buckets.set(key, (list = []));
    list.push([it, idx]);
  });
  const created = [];
  for (const list of buckets.values()) {
    const inst = new THREE.InstancedMesh(geo, material, list.length);
    created.push(inst);
    list.forEach(([it, idx], i) => inst.setMatrixAt(i, writeMatrix(it, idx)));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = cast;
    inst.receiveShadow = receive;
    scene.add(inst);
  }
  return created;
}

// Hero landmarks are hand-built from many small meshes: let the solid ones cast shadows.
function enableLandmarkShadows(root) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material || o.material.transparent || !o.material.isMeshStandardMaterial) return;
    o.castShadow = true;
    o.receiveShadow = true;
  });
}

function pointSegDistSq(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    const ex = px - ax;
    const ez = pz - az;
    return { distSq: ex * ex + ez * ez, t: 0, cx: ax, cz: az };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  const ex = px - cx;
  const ez = pz - cz;
  return { distSq: ex * ex + ez * ez, t, cx, cz };
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildOrganicCanopyGeo() {
  // Multi-lobed organic tree crown (4 overlapping puffed clusters)
  const parts = [];
  const specs = [
    [0, 4.5, 0, 1.95],
    [-1.1, 4.1, 0.7, 1.35],
    [1.15, 4.2, -0.6, 1.4],
    [0.2, 5.3, 0.5, 1.25],
    [-0.5, 4.0, -1.0, 1.2],
  ];
  for (const [x, y, z, r] of specs) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(1.12, 0.78, 1.12);
    g.translate(x, y, z);
    parts.push(g);
  }
  return mergeGeometries(parts);
}

function buildPalmFrondsGeo() {
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2;
    const frond = new THREE.BoxGeometry(0.42, 0.08, 3.4);
    frond.translate(0, 0, 1.65);
    frond.rotateX(0.38);
    frond.rotateY(ang);
    frond.translate(0, 8.2, 0);
    parts.push(frond);
  }
  return mergeGeometries(parts);
}

function createFlagTexture(kind) {
  const c = document.createElement("canvas");
  c.width = 192;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (kind === "arg") {
    ctx.fillStyle = "#5cb8e6";
    ctx.fillRect(0, 0, 192, 42);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 42, 192, 44);
    ctx.fillStyle = "#5cb8e6";
    ctx.fillRect(0, 86, 192, 42);
    ctx.fillStyle = "#f2b705";
    ctx.beginPath();
    ctx.arc(96, 64, 13, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Bandera de Salta (rojo punzó, franjas negras, escudo dorado central)
    ctx.fillStyle = "#9e1924";
    ctx.fillRect(0, 0, 192, 128);
    ctx.fillStyle = "#111317";
    ctx.fillRect(0, 18, 192, 14);
    ctx.fillRect(0, 96, 192, 14);
    ctx.fillStyle = "#e8b931";
    ctx.beginPath();
    ctx.arc(96, 64, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1a5cb5";
    ctx.beginPath();
    ctx.arc(96, 64, 13, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// breathe(percent) lets the page draw the loading bar between the heavy parts
export async function buildSaltaWorld(scene, worldData, textures, cityData = null, breathe = async () => {}) {
  const elev = worldData.elevation;
  const anchors = worldData.anchors;
  const routePts = worldData.route.pts;

  // --- 1. Terrain Height Interpolator ---
  const getHeightAt = (x, z) => {
    const u = Math.max(0, Math.min(1, (x - elev.minX) / (elev.maxX - elev.minX)));
    const v = Math.max(0, Math.min(1, (elev.maxZ - z) / (elev.maxZ - elev.minZ)));
    const fc = u * (elev.cols - 1);
    const fr = v * (elev.rows - 1);
    const c0 = Math.min(elev.cols - 2, Math.floor(fc));
    const r0 = Math.min(elev.rows - 2, Math.floor(fr));
    const tc = fc - c0;
    const tr = fr - r0;

    const h00 = elev.heights[r0 * elev.cols + c0];
    const h10 = elev.heights[r0 * elev.cols + (c0 + 1)];
    const h01 = elev.heights[(r0 + 1) * elev.cols + c0];
    const h11 = elev.heights[(r0 + 1) * elev.cols + (c0 + 1)];

    const h0 = h00 + (h10 - h00) * tc;
    const h1 = h01 + (h11 - h01) * tc;
    return h0 + (h1 - h0) * tr;
  };

  // Rotonda de Tres Cerritos: worked out first so the shelters and the ring get their own look
  const tcPlan = planTresCerritos(worldData, getHeightAt);

  // --- 2. PBR Terrain Mesh ---
  const terrainW = elev.maxX - elev.minX;
  const terrainH = elev.maxZ - elev.minZ;
  const terrainGeo = new THREE.PlaneGeometry(terrainW, terrainH, 112, 136);
  terrainGeo.rotateX(-Math.PI / 2);
  terrainGeo.translate((elev.minX + elev.maxX) * 0.5, 0, (elev.minZ + elev.maxZ) * 0.5);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cValley = new THREE.Color(0x52574b);
  const cUrban = new THREE.Color(0x8a7b66);
  const cHill = new THREE.Color(0x376634);
  const cPeak = new THREE.Color(0x75523b);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const h = getHeightAt(vx, vz);
    posAttr.setY(i, h - 0.14);

    if (h < 40) {
      // dry, dusty urban ground (Salta's lots are dirt and gravel, not lawn)
      tmpColor.copy(cUrban).lerp(cValley, Math.max(0, (h - 26) / 14));
    } else if (h < 50) {
      tmpColor.copy(cValley).lerp(cHill, (h - 40) / 10 * 0.5);
    } else if (h < 135) {
      tmpColor.copy(cHill).lerp(cPeak, (h - 28) / 150);
    } else {
      tmpColor.copy(cHill).lerp(cPeak, 0.72);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMesh = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.terrain.map,
      normalMap: textures.terrain.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // --- 3. Parks & Plazas ---
  const drapeOnGround = (geo) => {
    const src = geo.index ? geo.toNonIndexed() : geo;
    const P = src.attributes.position.array;
    const out = [];
    const MAX_EDGE = 14;
    const stack = [];
    for (let i = 0; i < P.length; i += 9) stack.push([P[i], P[i + 2], P[i + 3], P[i + 5], P[i + 6], P[i + 8]]);
    while (stack.length) {
      const t = stack.pop();
      const e0 = Math.hypot(t[2] - t[0], t[3] - t[1]);
      const e1 = Math.hypot(t[4] - t[2], t[5] - t[3]);
      const e2 = Math.hypot(t[0] - t[4], t[1] - t[5]);
      const m = Math.max(e0, e1, e2);
      if (m <= MAX_EDGE || out.length > 600000) {
        out.push(t);
        continue;
      }
      // split the longest edge in two
      let a, b, c;
      if (m === e0) [a, b, c] = [[t[0], t[1]], [t[2], t[3]], [t[4], t[5]]];
      else if (m === e1) [a, b, c] = [[t[2], t[3]], [t[4], t[5]], [t[0], t[1]]];
      else [a, b, c] = [[t[4], t[5]], [t[0], t[1]], [t[2], t[3]]];
      const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
      stack.push([a[0], a[1], mx, mz, c[0], c[1]], [mx, mz, b[0], b[1], c[0], c[1]]);
    }
    const pos = new Float32Array(out.length * 9);
    const uv = new Float32Array(out.length * 6);
    out.forEach((t, k) => {
      for (let v = 0; v < 3; v++) {
        const x = t[v * 2], z = t[v * 2 + 1];
        pos.set([x, getHeightAt(x, z) + 0.01, z], k * 9 + v * 3);
        uv.set([x / 6, z / 6], k * 6 + v * 2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.computeVertexNormals();
    // keep faces pointing up
    const n = g.attributes.normal;
    if (n.count && n.getY(0) < 0) {
      for (let k = 0; k < pos.length; k += 9) {
        for (let j = 0; j < 3; j++) { const tmp = pos[k + 3 + j]; pos[k + 3 + j] = pos[k + 6 + j]; pos[k + 6 + j] = tmp; }
      }
      g.computeVertexNormals();
    }
    return g;
  };
  const parkGeos = [];
  const parkPolys = [];
  for (const park of worldData.parks || []) {
    const pts = park.pts;
    if (pts.length < 3) continue;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of pts) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    parkPolys.push({ pts, minX, maxX, minZ, maxZ });
    if (maxX - minX > 700 || maxZ - minZ > 700) continue;
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], -pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
    shape.closePath();
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    // split big triangles and follow the ground at every vertex, so a sloped plaza
    // neither covers the street beside it nor sinks under the terrain
    parkGeos.push(drapeOnGround(g));
  }
  const mergedParks = mergeGeometries(parkGeos);
  if (mergedParks) {
    const parkMesh = new THREE.Mesh(
      mergedParks,
      new THREE.MeshStandardMaterial({
        color: 0x3f753a,
        map: textures.terrain.map,
        roughness: 0.9,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        side: THREE.DoubleSide,
      })
    );
    parkMesh.receiveShadow = true;
    scene.add(parkMesh);
  }

  await breathe(38);
  // --- 4. Road Spatial Hash + PBR Road Ribbons ---
  const ROAD_CELL = 30;
  const roadGrid = new Map();
  const roadSegments = [];
  const avenueClasses = new Set(["motorway", "trunk", "primary", "secondary"]);

  const addSegToGrid = (seg) => {
    const pad = seg.halfW + 12;
    const x0 = Math.floor((Math.min(seg.ax, seg.bx) - pad) / ROAD_CELL);
    const x1 = Math.floor((Math.max(seg.ax, seg.bx) + pad) / ROAD_CELL);
    const z0 = Math.floor((Math.min(seg.az, seg.bz) - pad) / ROAD_CELL);
    const z1 = Math.floor((Math.max(seg.az, seg.bz) + pad) / ROAD_CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const key = `${gx},${gz}`;
        let bucket = roadGrid.get(key);
        if (!bucket) {
          bucket = [];
          roadGrid.set(key, bucket);
        }
        bucket.push(seg);
      }
    }
  };

  const buildRoadRibbonGeo = (pts, halfW, yBias) => {
    const dense = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const dist = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(dist / 22));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        dense.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      }
    }
    dense.push(pts[pts.length - 1]);
    if (dense.length < 2) return null;

    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    let vAccum = 0;
    for (let i = 0; i < dense.length; i++) {
      const [cx, cz] = dense[i];
      const prev = dense[Math.max(0, i - 1)];
      const next = dense[Math.min(dense.length - 1, i + 1)];
      let tx = next[0] - prev[0];
      let tz = next[1] - prev[1];
      const tLen = Math.hypot(tx, tz) || 1;
      tx /= tLen;
      tz /= tLen;
      const nx = -tz;
      const nz = tx;

      if (i > 0) vAccum += Math.hypot(cx - dense[i - 1][0], cz - dense[i - 1][1]);

      const lx = cx - nx * halfW;
      const lz = cz - nz * halfW;
      const rx = cx + nx * halfW;
      const rz = cz + nz * halfW;

      positions.push(lx, getHeightAt(lx, lz) + yBias, lz, rx, getHeightAt(rx, rz) + yBias, rz);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(0, vAccum / 14, 1, vAccum / 14);

      if (i < dense.length - 1) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  };

  const aveGeos = [];
  const ringGeos = [];
  const streetGeos = [];
  const streetRoads = [];
  for (const road of worldData.roads) {
    const isAve = avenueClasses.has(road.cls);
    const halfW =
      road.cls === "trunk" || road.cls === "primary"
        ? 6.5
        : isAve
        ? 5.6
        : road.cls === "tertiary"
        ? 4.4
        : road.cls === "service"
        ? 2.9
        : 3.9;

    const yBias = isAve ? 0.085 : 0.045;
    const geo = buildRoadRibbonGeo(road.pts, halfW, yBias);
    streetRoads.push({
      pts: road.pts,
      halfW,
      cls: road.cls,
      yBias,
      sidewalk: road.cls === "service" ? 0 : isAve ? 3.2 : 2.6,
    });
    // the roundabout goes one way (counter-clockwise, as the map draws it) and has lane
    // lines instead of the avenue's double yellow
    const isRing = !!tcPlan && tcPlan.isRingRoad(road);
    if (geo) {
      // one-way carriageways (the ring and each side of a divided avenue) get white lane
      // lines only; the double yellow is for two-way avenues
      if (isRing || (isAve && road.oneway)) ringGeos.push(geo);
      else if (isAve) aveGeos.push(geo);
      else streetGeos.push(geo);
    }

    for (let i = 0; i < road.pts.length - 1; i++) {
      const seg = {
        ax: road.pts[i][0],
        az: road.pts[i][1],
        bx: road.pts[i + 1][0],
        bz: road.pts[i + 1][1],
        halfW,
        name: road.name || "",
        cls: road.cls,
        isAve,
        oneway: !!road.oneway || isRing,
      };
      roadSegments.push(seg);
      addSegToGrid(seg);
    }
  }

  const mergedAves = mergeGeometries(aveGeos);
  if (mergedAves) {
    const aveMesh = new THREE.Mesh(
      mergedAves,
      new THREE.MeshStandardMaterial({
        map: textures.asphalt.avenue,
        normalMap: textures.asphalt.normal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.72,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    aveMesh.receiveShadow = true;
    scene.add(aveMesh);
  }

  const mergedRing = mergeGeometries(ringGeos);
  if (mergedRing) {
    const ringTex = new THREE.TextureLoader().load("./assets/tex/rotonda_albedo.jpg");
    ringTex.colorSpace = THREE.SRGBColorSpace;
    ringTex.wrapS = THREE.ClampToEdgeWrapping;
    ringTex.wrapT = THREE.RepeatWrapping;
    ringTex.anisotropy = textures.asphalt.avenue.anisotropy || 4;
    const ringMesh = new THREE.Mesh(
      mergedRing,
      new THREE.MeshStandardMaterial({
        map: ringTex,
        normalMap: textures.asphalt.normal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.72,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    ringMesh.receiveShadow = true;
    scene.add(ringMesh);
  }

  const mergedStreets = mergeGeometries(streetGeos);
  if (mergedStreets) {
    const stMesh = new THREE.Mesh(
      mergedStreets,
      new THREE.MeshStandardMaterial({
        map: textures.asphalt.street,
        normalMap: textures.asphalt.normal,
        normalScale: new THREE.Vector2(0.6, 0.6),
        roughness: 0.78,
        metalness: 0.06,
      })
    );
    stMesh.receiveShadow = true;
    scene.add(stMesh);
  }

  const isTooCloseToRoad = (x, z, extraClearance = 3.5) => {
    const gx = Math.floor(x / ROAD_CELL);
    const gz = Math.floor(z / ROAD_CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = roadGrid.get(`${gx + ox},${gz + oz}`);
        if (!list) continue;
        for (const seg of list) {
          const minAllowed = seg.halfW + extraClearance;
          const res = pointSegDistSq(x, z, seg.ax, seg.az, seg.bx, seg.bz);
          if (res.distSq < minAllowed * minAllowed) return true;
        }
      }
    }
    return false;
  };

  const getStreetInfoAt = (x, z) => {
    const gx = Math.floor(x / ROAD_CELL);
    const gz = Math.floor(z / ROAD_CELL);
    let bestDist = Infinity;
    let bestPt = { x, z };
    let bestName = "Salta Capital";
    let bestAngle = 0;

    for (let ox = -2; ox <= 2; ox++) {
      for (let oz = -2; oz <= 2; oz++) {
        const list = roadGrid.get(`${gx + ox},${gz + oz}`);
        if (!list) continue;
        for (const seg of list) {
          const res = pointSegDistSq(x, z, seg.ax, seg.az, seg.bx, seg.bz);
          if (res.distSq < bestDist) {
            bestDist = res.distSq;
            bestPt = { x: res.cx, z: res.cz };
            if (seg.name) bestName = seg.name;
            bestAngle = Math.atan2(-(seg.bx - seg.ax), -(seg.bz - seg.az));
          }
        }
      }
    }
    return { dist: Math.sqrt(bestDist), x: bestPt.x, z: bestPt.z, name: bestName, yaw: bestAngle };
  };

  await breathe(42);
  // --- 5. PBR Buildings + Pitched Terracotta Roofs + Argentine Rooftop Water Tanks ---
  const BLD_CELL = 36;
  const buildingGrid = new Map();
  const buildingBoxes = [];
  const styleWallGeos = { colonial: [], chalet: [], commercial: [], industrial: [] };
  const flatRoofGeos = [];
  const pitchedRoofGeos = [];
  const waterTankPositions = [];
  const facadeMaterials = {};

  const pickDistrictStyle = (cx, cz, kind = "yes") => {
    if (kind === "industrial" || kind === "warehouse" || cz > 1100) return "industrial";
    if (cz < -900 || cx > 400) return "chalet";
    if (cx > -750 && cx < 200 && cz > -850 && cz < 650) return "colonial";
    return "commercial";
  };

  const registerBldCollision = (rec) => {
    buildingBoxes.push(rec);
    const span = rec.radius + 4;
    const gx0 = Math.floor((rec.x - span) / BLD_CELL);
    const gx1 = Math.floor((rec.x + span) / BLD_CELL);
    const gz0 = Math.floor((rec.z - span) / BLD_CELL);
    const gz1 = Math.floor((rec.z + span) / BLD_CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = `${gx},${gz}`;
        let list = buildingGrid.get(key);
        if (!list) {
          list = [];
          buildingGrid.set(key, list);
        }
        list.push(rec);
      }
    }
  };

  // The Google buildings join a cell of the collision grid the first time somebody gets near it
  let city = null;
  const cityCellsDone = new Set();
  const buildingsInCell = (key) => {
    if (city && !cityCellsDone.has(key)) {
      cityCellsDone.add(key);
      const extra = city.collidersIn(key);
      if (extra.length) buildingGrid.set(key, (buildingGrid.get(key) || []).concat(extra));
    }
    return buildingGrid.get(key);
  };

  // Per-building paint colour and window seed, so neighbours don't look copy-pasted
  const STYLE_TINTS = {
    colonial: [[1, 1, 1], [1.0, 0.93, 0.8], [1.02, 0.86, 0.66], [1.0, 0.9, 0.84], [0.94, 0.96, 1.0], [0.96, 0.96, 0.9], [0.92, 0.98, 0.86]],
    commercial: [[1, 1, 1], [0.92, 0.92, 0.94], [1.04, 1.0, 0.94], [0.86, 0.88, 0.92], [1.0, 0.95, 0.88]],
    chalet: [[1, 1, 1], [1.02, 0.97, 0.88], [0.98, 0.92, 0.84], [0.95, 0.96, 0.98]],
    industrial: [[1, 1, 1], [0.9, 0.92, 0.95], [0.96, 0.94, 0.9]],
  };
  const tagBuilding = (geo, style, r) => {
    const tints = STYLE_TINTS[style] || STYLE_TINTS.commercial;
    const t = tints[Math.floor(r() * tints.length)];
    const l = 0.86 + r() * 0.2;
    const seed = r() * 97.0;
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    const sd = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      col[i * 3] = t[0] * l;
      col[i * 3 + 1] = t[1] * l;
      col[i * 3 + 2] = t[2] * l;
      sd[i] = seed;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("bseed", new THREE.BufferAttribute(sd, 1));
  };

  // Does an oriented rectangle overlap any existing building? (separating-axis test)
  const rectCorners = (x, z, hx, hz, c, sn) => [
    [x + c * hx - sn * hz, z + sn * hx + c * hz],
    [x - c * hx - sn * hz, z - sn * hx + c * hz],
    [x - c * hx + sn * hz, z - sn * hx - c * hz],
    [x + c * hx + sn * hz, z + sn * hx - c * hz],
  ];
  const projOverlap = (A, B, ax, az) => {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of A) { const v = p[0] * ax + p[1] * az; if (v < a0) a0 = v; if (v > a1) a1 = v; }
    for (const p of B) { const v = p[0] * ax + p[1] * az; if (v < b0) b0 = v; if (v > b1) b1 = v; }
    return a1 > b0 && b1 > a0;
  };
  const overlapsBuildingRect = (x, z, hx, hz, yaw) => {
    const c = Math.cos(-yaw), sn = Math.sin(-yaw);
    const A = rectCorners(x, z, hx, hz, c, sn);
    const r = Math.hypot(hx, hz);
    const gx = Math.floor(x / BLD_CELL);
    const gz = Math.floor(z / BLD_CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = buildingsInCell(`${gx + ox},${gz + oz}`);
        if (!list) continue;
        for (const b of list) {
          if (Math.hypot(x - b.x, z - b.z) > r + b.radius) continue;
          const B = rectCorners(b.x, b.z, b.hx, b.hz, b.cos, b.sin);
          if (
            projOverlap(A, B, c, sn) && projOverlap(A, B, -sn, c) &&
            projOverlap(A, B, b.cos, b.sin) && projOverlap(A, B, -b.sin, b.cos)
          ) return true;
        }
      }
    }
    return false;
  };
  const inPark = (x, z) => {
    for (const pk of parkPolys) {
      if (x < pk.minX || x > pk.maxX || z < pk.minZ || z > pk.maxZ) continue;
      let inside = false;
      const P = pk.pts;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        if ((P[i][1] > z) !== (P[j][1] > z) && x < ((P[j][0] - P[i][0]) * (z - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) inside = !inside;
      }
      if (inside) return true;
    }
    return false;
  };

  const addBoxBuilding = (cx, cz, w, d, h, yaw, style, rand) => {
    const baseY = getHeightAt(cx, cz) - 0.45;
    const box = new THREE.BoxGeometry(w, h, d);
    const uv = box.attributes.uv;
    const norm = box.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      if (ny > 0.7) {
        uv.setXY(i, 0.04, 0.04);
      } else {
        const span = nx > 0.5 ? d : w;
        uv.setXY(
          i,
          uv.getX(i) * Math.max(1, Math.round(span / 10)),
          // the commercial texture is a 5-storey block with shops at the bottom: keep its storeys ~3 m tall
          uv.getY(i) * (style === "commercial" ? h / 15 : Math.max(1, Math.round(h / 10)))
        );
      }
    }
    box.translate(0, h * 0.5, 0);
    if (yaw !== 0) box.rotateY(yaw);
    box.translate(cx, baseY, cz);
    tagBuilding(box, style, rand);
    styleWallGeos[style].push(box);

    if (style === "chalet" && h < 9.5) {
      // Pitched Spanish terracotta roof on Tres Cerritos chalets!
      const rCone = new THREE.ConeGeometry(Math.max(w, d) * 0.76, 2.2, 4);
      rCone.rotateY(Math.PI / 4);
      rCone.scale(w / Math.max(w, d), 1, d / Math.max(w, d));
      rCone.translate(0, h + 1.1, 0);
      if (yaw !== 0) rCone.rotateY(yaw);
      rCone.translate(cx, baseY, cz);
      pitchedRoofGeos.push(rCone);
    } else {
      const cap = new THREE.BoxGeometry(w + 0.35, 0.42, d + 0.35);
      cap.translate(0, h + 0.2, 0);
      if (yaw !== 0) cap.rotateY(yaw);
      cap.translate(cx, baseY, cz);
      flatRoofGeos.push(cap);

      if (waterTankPositions.length < 380 && rand() < 0.35) {
        waterTankPositions.push({ x: cx + (rand() - 0.5) * w * 0.35, y: baseY + h + 0.4, z: cz + (rand() - 0.5) * d * 0.35 });
      }
    }

    registerBldCollision({
      x: cx,
      z: cz,
      hx: w * 0.5,
      hz: d * 0.5,
      cos: Math.cos(-yaw),
      sin: Math.sin(-yaw),
      radius: Math.hypot(w * 0.5, d * 0.5),
    });
  };

  const overlapsBuilding = (cx, cz, radius) => {
    const gx = Math.floor(cx / BLD_CELL);
    const gz = Math.floor(cz / BLD_CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = buildingsInCell(`${gx + ox},${gz + oz}`);
        if (!list) continue;
        for (const b of list) {
          if (Math.hypot(cx - b.x, cz - b.z) < radius + b.radius * 0.85) return true;
        }
      }
    }
    return false;
  };

  // Cabildo (south side, on Caseros) and Catedral (north side, on España) of Plaza 9 de Julio.
  // x, z is the middle of the facade; yaw turns the model so its front follows the street;
  // w is the frontage and d the depth behind the facade.
  const MONUMENT_SITES = [
    { key: "cabildo", x: -568.5, z: -18.8, yaw: -0.077, w: 57, d: 16, hit: { d0: 0.5, d1: 16 } },
    { key: "catedral", x: -546.5, z: -158.0, yaw: Math.PI - 0.093, w: 44, d: 90, hit: { d0: 0, d1: 88 } },
  ];
  const monumentArea = (m) => {
    const cx = m.x + Math.sin(m.yaw) * (m.d / 2);
    const cz = m.z + Math.cos(m.yaw) * (m.d / 2);
    return { x: cx, z: cz, r: Math.hypot(m.w, m.d) * 0.5 };
  };
  const heroExclusions = [
    ...MONUMENT_SITES.map(monumentArea),
    { x: anchors.home.x, z: anchors.home.z, r: 36 },
    { x: anchors.cosalta.x, z: anchors.cosalta.z, r: 62 },
    { x: anchors.guemes.x, z: anchors.guemes.z, r: 48 },
    { x: anchors.san_bernardo.x, z: anchors.san_bernardo.z, r: 65 },
    ...(tcPlan ? [tcPlan.zone] : []),
  ];
  const isHeroZone = (x, z, r = 0) =>
    heroExclusions.some((e) => Math.hypot(x - e.x, z - e.z) < e.r + r);

  // the monuments are solid for the player and the cars
  for (const m of MONUMENT_SITES) {
    const mid = (m.hit.d0 + m.hit.d1) / 2;
    registerBldCollision({
      x: m.x + Math.sin(m.yaw) * mid,
      z: m.z + Math.cos(m.yaw) * mid,
      hx: m.w * 0.5,
      hz: (m.hit.d1 - m.hit.d0) * 0.5,
      cos: Math.cos(-m.yaw),
      sin: Math.sin(-m.yaw),
      radius: Math.hypot(m.w, m.hit.d1 - m.hit.d0) * 0.5,
    });
  }

  const rand = seededRand(2072026);

  // 5A. Real OSM buildings (7,986 footprints!)
  for (const b of worldData.buildings || []) {
    const pts = b.pts;
    if (pts.length < 3) continue;
    if (tcPlan && tcPlan.skipBuilding(b)) continue;
    let cx = 0, cz = 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of pts) {
      cx += p[0];
      cz += p[1];
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    cx /= pts.length;
    cz /= pts.length;
    const w = Math.max(4, Math.min(60, maxX - minX));
    const d = Math.max(4, Math.min(60, maxZ - minZ));
    if (isHeroZone(cx, cz, Math.max(w, d) * 0.4)) continue;
    if (w * d < 9) continue;

    const baseY = getHeightAt(cx, cz) - 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0] - cx, -(pts[0][1] - cz));
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0] - cx, -(pts[i][1] - cz));
    shape.closePath();

    const ext = new THREE.ExtrudeGeometry(shape, { depth: b.h, bevelEnabled: false });
    ext.rotateX(-Math.PI / 2);
    ext.computeVertexNormals();
    const style = pickDistrictStyle(cx, cz, b.kind);
    const vTile = style === "commercial" ? b.h / 15 : Math.max(1, Math.round(b.h / 10));
    const wallPos = ext.attributes.position;
    const uv = ext.attributes.uv;
    const norm = ext.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      if (Math.abs(norm.getY(i)) > 0.7) {
        uv.setXY(i, 0.04, 0.04);
      } else {
        // street level at the bottom of the texture (ExtrudeGeometry counts it from the top down)
        uv.setXY(i, uv.getX(i) / 10.5, (wallPos.getY(i) / b.h) * vTile);
      }
    }
    ext.translate(cx, baseY, cz);

    tagBuilding(ext, style, rand);
    styleWallGeos[style].push(ext);

    if (style === "chalet" && b.h < 9 && w < 22 && d < 22 && pitchedRoofGeos.length < 950) {
      const rCone = new THREE.ConeGeometry(Math.max(w, d) * 0.68, 1.9, 4);
      rCone.rotateY(Math.PI / 4);
      rCone.scale(w / Math.max(w, d), 1, d / Math.max(w, d));
      rCone.translate(cx, baseY + b.h + 0.9, cz);
      pitchedRoofGeos.push(rCone);
    } else if (waterTankPositions.length < 380 && b.h > 5 && rand() < 0.08) {
      waterTankPositions.push({ x: cx, y: baseY + b.h, z: cz });
    }

    // solid along its real outline, turned like its longest wall
    let ex = 1, ez = 0, longest = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l > longest) {
        longest = l;
        ex = (q[0] - p[0]) / l;
        ez = (q[1] - p[1]) / l;
      }
    }
    for (const c of footprintColliders((i) => pts[i], pts.length, ex, ez)) registerBldCollision(c);
  }

  const terracottaMat = new THREE.MeshStandardMaterial({
    map: textures.terracotta.map,
    normalMap: textures.terracotta.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.78,
  });

  // 5B. The rest of the city: real footprints and heights from Google Open Buildings
  if (cityData) {
    city = createCityBuildings({
      scene,
      data: cityData,
      getHeightAt,
      isHeroZone,
      districtStyle: pickDistrictStyle,
      tints: STYLE_TINTS,
      wallMaterials: facadeMaterials, // filled below, before the first tile is built
      terracotta: terracottaMat,
    });
  }

  // 5C. Only if that file did not load: invented row houses along every urban street, front wall on the sidewalk line like real Salta blocks
  let fillerCount = 0;
  const rowHouses = [];
  const MAX_FILLERS = city ? 0 : 6000;
  const frand = seededRand(9182026);
  // fill from the city centre outwards, so the blocks people actually drive through get done first
  const segOrder = roadSegments
    .map((sg, idx) => ({ idx, d: Math.hypot((sg.ax + sg.bx) * 0.5 - anchors.centro.x, (sg.az + sg.bz) * 0.5 - anchors.centro.z) }))
    .sort((a, b) => a.d - b.d);
  for (let oi = 0; oi < segOrder.length && fillerCount < MAX_FILLERS; oi++) {
    const seg = roadSegments[segOrder[oi].idx];
    if (seg.cls === "service") continue;
    const dx = seg.bx - seg.ax;
    const dz = seg.bz - seg.az;
    const len = Math.hypot(dx, dz);
    if (len < 14) continue;
    const dirX = dx / len;
    const dirZ = dz / len;
    const perpX = -dirZ;
    const perpZ = dirX;
    // box local x runs along the street (frontage w), local z across it (depth d)
    const yaw = Math.atan2(-dirZ, dirX);
    const sidewalk = seg.isAve ? 3.2 : 2.6;

    for (const side of [-1, 1]) {
      let cursor = 6 + frand() * 3;
      while (cursor < len - 6 && fillerCount < MAX_FILLERS) {
        const midX = seg.ax + dirX * cursor;
        const midZ = seg.az + dirZ * cursor;
        const ground = getHeightAt(midX, midZ);
        if (ground > 54) { cursor += 12; continue; }
        const style = pickDistrictStyle(midX, midZ);
        const suburb = style === "chalet";
        // empty lot now and then
        if (frand() < (suburb ? 0.14 : 0.06)) { cursor += 6 + frand() * 8; continue; }

        const w = suburb ? 9 + frand() * 5 : style === "industrial" ? 14 + frand() * 12 : 7 + frand() * 6;
        const d = suburb ? 9 + frand() * 5 : style === "industrial" ? 16 + frand() * 10 : 14 + frand() * 16;
        if (cursor + w * 0.5 > len - 4) break;
        const setback = seg.halfW + sidewalk + (suburb ? 3 + frand() * 2.5 : 0.25);
        const off = setback + d * 0.5;
        const cx = seg.ax + dirX * (cursor + w * 0.5) + perpX * side * off;
        const cz = seg.az + dirZ * (cursor + w * 0.5) + perpZ * side * off;
        const hx = w * 0.5, hz = d * 0.5;

        let ok = !isHeroZone(cx, cz, Math.max(w, d) * 0.6) && !inPark(cx, cz);
        if (ok) {
          // every corner must stay off the roads and their sidewalks (own road: front corners sit exactly on the sidewalk line)
          for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
            const along = cursor + w * 0.5 + ax * hx;
            const across = off + az * hz;
            const px = seg.ax + dirX * along + perpX * side * across;
            const pz = seg.az + dirZ * along + perpZ * side * across;
            if (isTooCloseToRoad(px, pz, sidewalk - 0.15) || inPark(px, pz)) { ok = false; break; }
          }
        }
        if (ok && overlapsBuildingRect(cx, cz, hx - 0.15, hz - 0.15, yaw)) ok = false;
        if (!ok) { cursor += 3; continue; }

        let h;
        if (style === "colonial") h = frand() < 0.75 ? 5.2 + frand() * 3.4 : 9 + frand() * 12;
        else if (style === "commercial") h = frand() < 0.6 ? 5.5 + frand() * 4 : 9 + frand() * 14;
        else if (style === "industrial") h = 6.5 + frand() * 5.0;
        else h = 4.6 + frand() * 3.2;

        addBoxBuilding(cx, cz, w, d, h, yaw, style, frand);
        rowHouses.push({ cx, cz, baseY: getHeightAt(cx, cz) - 0.45, w, d, h, yaw, style, front: -side });
        fillerCount++;
        cursor += w + (suburb ? 2 + frand() * 3 : frand() < 0.8 ? 0.02 : 1.2 + frand() * 2);
      }
    }
  }

  // 3D doors, balconies, grilles, shop windows, awnings and signs on the row houses
  if (city) rowHouses.push(...city.frontHouses(anchors.centro.x, anchors.centro.z, 9000));
  await breathe(48);
  const facadeDetails = buildFacadeDetails(scene, rowHouses);

  // window cells per facade texture repeat (columns, rows)
  const WINDOW_GRIDS = { colonial: [3, 2], chalet: [2, 2], commercial: [4, 5], industrial: [6, 1] };
  for (const style of Object.keys(styleWallGeos)) {
    if (!styleWallGeos[style].length && !city) continue;
    const texSet = textures.facades[style];
    const mat = new THREE.MeshStandardMaterial({
      map: texSet.map,
      normalMap: texSet.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      emissiveMap: texSet.emissiveMap,
      emissive: new THREE.Color(0xffc975),
      emissiveIntensity: 0.3,
      roughness: style === "industrial" ? 0.58 : 0.82,
      metalness: style === "industrial" ? 0.3 : 0.04,
      vertexColors: true,
    });
    const winGrid = WINDOW_GRIDS[style] || [3, 2];
    mat.userData.litFrac = { value: 0.5 };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWinGrid = { value: new THREE.Vector2(winGrid[0], winGrid[1]) };
      shader.uniforms.uLitFrac = mat.userData.litFrac;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float bseed;\nvarying float vBseed;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBseed = bseed;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec2 uWinGrid;\nuniform float uLitFrac;\nvarying float vBseed;")
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          {
            vec2 wc = floor(vEmissiveMapUv * uWinGrid);
            float hs = fract(sin(dot(wc + vec2(vBseed * 3.17, vBseed * 1.91), vec2(12.9898, 78.233))) * 43758.5453);
            float lit = step(hs, uLitFrac);
            vec3 warm = mix(vec3(1.0, 0.78, 0.5), vec3(1.0, 0.9, 0.72), fract(hs * 5.3));
            vec3 tv = vec3(0.62, 0.78, 1.0);
            vec3 tint = mix(warm, tv, step(0.86, fract(hs * 11.7)));
            totalEmissiveRadiance *= mix(vec3(0.03), tint * (0.65 + 0.7 * fract(hs * 23.1)), lit);
          }`
        );
    };
    mat.customProgramCacheKey = () => "facade-" + style;
    facadeMaterials[style] = mat;
    addChunkedMeshes(scene, styleWallGeos[style], mat);
  }

  if (flatRoofGeos.length) {
    addChunkedMeshes(scene, flatRoofGeos, new THREE.MeshStandardMaterial({ color: 0x45403d, roughness: 0.92 }));
  }

  if (pitchedRoofGeos.length) {
    addChunkedMeshes(scene, pitchedRoofGeos, terracottaMat);
  }

  // Rooftop Argentine Water Tanks (Tanques de agua)
  if (waterTankPositions.length > 0) {
    const tankGeo = new THREE.CylinderGeometry(0.65, 0.72, 1.45, 10);
    tankGeo.translate(0, 1.15, 0);
    const tankInst = new THREE.InstancedMesh(
      tankGeo,
      new THREE.MeshStandardMaterial({ color: 0xb99d7d, roughness: 0.7 }),
      waterTankPositions.length
    );
    const dummy = new THREE.Object3D();
    waterTankPositions.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, idx * 0.9, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      tankInst.setMatrixAt(idx, dummy.matrix);
    });
    tankInst.instanceMatrix.needsUpdate = true;
    tankInst.computeBoundingSphere();
    tankInst.castShadow = true;
    scene.add(tankInst);
  }

  await breathe(52);
  // --- 6. MUSEUM-GRADE HERO LANDMARKS ---
  // The landmarks are kilometres apart and their lamps reach 60 m at most, so one real light
  // serves them all, at the nearest one: every light makes every shader longer.
  const heroLights = [];
  const heroLight = new THREE.PointLight(0xffffff, 0, 60);
  scene.add(heroLight);
  const heroSpot = (color, reach) => {
    const o = new THREE.Object3D();
    o.userData = { color, reach };
    return o;
  };
  let heroLit = null;
  const moveHeroLight = (px, pz) => {
    let best = null, bd = Infinity;
    for (const hl of heroLights) {
      hl.at ??= hl.spot.getWorldPosition(new THREE.Vector3());
      const d = (hl.at.x - px) ** 2 + (hl.at.z - pz) ** 2;
      if (d < bd) (bd = d), (best = hl);
    }
    if (best === heroLit) return;
    heroLit = best;
    heroLight.position.copy(best.at);
    heroLight.color.setHex(best.spot.userData.color);
    heroLight.distance = best.spot.userData.reach;
    heroLight.intensity = best.intensity;
  };

  // 6A. TU CASA — LOS AZAHARES 69, TRES CERRITOS
  const homeInfo = getStreetInfoAt(anchors.home.x, anchors.home.z);
  const homeYaw = homeInfo.yaw;
  const homePerpX = Math.cos(homeYaw);
  const homePerpZ = -Math.sin(homeYaw);

  const chaletX = homeInfo.x + homePerpX * 13.5;
  const chaletZ = homeInfo.z + homePerpZ * 13.5;
  const chaletY = getHeightAt(chaletX, chaletZ);

  const chaletGroup = new THREE.Group();
  chaletGroup.position.set(chaletX, chaletY, chaletZ);
  chaletGroup.rotation.y = homeYaw;

  const chaletPbrMat = new THREE.MeshStandardMaterial({
    map: textures.facades.chalet.map,
    normalMap: textures.facades.chalet.normalMap,
    emissiveMap: textures.facades.chalet.emissiveMap,
    emissive: new THREE.Color(0xffce78),
    emissiveIntensity: 0.45,
    roughness: 0.76,
  });
  const terraMat = new THREE.MeshStandardMaterial({
    map: textures.terracotta.map,
    normalMap: textures.terracotta.normalMap,
    roughness: 0.76,
  });
  const cedarMat = new THREE.MeshStandardMaterial({ color: 0x5c361e, roughness: 0.65 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x181c22, metalness: 0.7, roughness: 0.4 });

  // Main house wing + second-floor volume
  const mainWing = new THREE.Mesh(new THREE.BoxGeometry(9.5, 4.5, 11.2), chaletPbrMat);
  mainWing.position.set(1.2, 2.25, -1.2);
  mainWing.castShadow = true;
  mainWing.receiveShadow = true;
  const upperWing = new THREE.Mesh(new THREE.BoxGeometry(6.2, 3.1, 7.0), chaletPbrMat);
  upperWing.position.set(2.0, 5.9, -2.5);
  upperWing.castShadow = true;

  // Pitched terracotta roofs
  const roofMain = new THREE.Mesh(new THREE.ConeGeometry(8.6, 2.6, 4), terraMat);
  roofMain.rotation.y = Math.PI / 4;
  roofMain.scale.set(1.0, 1, 1.15);
  roofMain.position.set(1.2, 5.75, -1.2);
  const roofUpper = new THREE.Mesh(new THREE.ConeGeometry(5.6, 2.1, 4), terraMat);
  roofUpper.rotation.y = Math.PI / 4;
  roofUpper.position.set(2.0, 8.4, -2.5);

  // Wooden pergola carport + stone driveway on the south side (+Z)
  const driveway = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 0.14, 5.2),
    new THREE.MeshStandardMaterial({ color: 0x615d57, roughness: 0.88 })
  );
  driveway.position.set(-2.2, 0.08, 6.2);
  for (const px of [-5.8, -1.4]) {
    for (const pz of [4.2, 8.2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.1, 0.24), cedarMat);
      post.position.set(px, 1.55, pz);
      chaletGroup.add(post);
    }
  }
  for (let b = 0; b < 7; b++) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.16, 0.16), cedarMat);
    beam.position.set(-3.6, 3.1, 4.1 + b * 0.72);
    chaletGroup.add(beam);
  }

  // Front lawn, open to the street
  const lawn = new THREE.Mesh(
    new THREE.BoxGeometry(16, 0.1, 18),
    new THREE.MeshStandardMaterial({ color: 0x3f7539, roughness: 0.92 })
  );
  lawn.position.set(-0.5, 0.02, 0.5);

  // Warm porch & driveway lights + LOS AZAHARES 69 street plaque
  const porchLight = heroSpot(0xffcb78, 26);
  porchLight.position.set(-4.6, 3.2, -1.0);
  heroLights.push({ spot: porchLight, base: 7, nightAdd: 24 });

  const signPostHome = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 8), ironMat);
  signPostHome.position.set(-8.6, 1.6, 4.6);
  const signBoardHome = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.72, 1.9),
    new THREE.MeshStandardMaterial({ map: textures.homeSign, roughness: 0.35 })
  );
  signBoardHome.position.set(-8.6, 2.9, 4.6);

  // Signature blooming pink Lapacho tree right in front of Los Azahares 69
  const homeTreeTrunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.32, 3.5, 8),
    new THREE.MeshStandardMaterial({ color: 0x4d3a2c, roughness: 0.9 })
  );
  homeTreeTrunk.position.set(-8.4, 1.75, -5.2);
  const homeTreeCrown = new THREE.Mesh(
    buildOrganicCanopyGeo(),
    new THREE.MeshStandardMaterial({ color: 0xed6cb0, roughness: 0.82 })
  );
  homeTreeCrown.position.set(-8.4, 0.2, -5.2);
  const petals = new THREE.Mesh(
    new THREE.CircleGeometry(2.8, 16),
    new THREE.MeshBasicMaterial({ color: 0xeb78b5, transparent: true, opacity: 0.42 })
  );
  petals.rotation.x = -Math.PI / 2;
  petals.position.set(-8.4, 0.08, -5.2);

  chaletGroup.add(
    lawn, driveway, mainWing, upperWing, roofMain, roofUpper,
    porchLight, signPostHome, signBoardHome,
    homeTreeTrunk, homeTreeCrown, petals
  );
  scene.add(chaletGroup);
  enableLandmarkShadows(chaletGroup);
  registerBldCollision({
    x: chaletX,
    z: chaletZ,
    hx: 5.8,
    hz: 6.2,
    cos: Math.cos(-homeYaw),
    sin: Math.sin(-homeYaw),
    radius: 8.5,
  });

  // 6B. MONUMENTO AL GRAL. MARTÍN MIGUEL DE GÜEMES (PASEO GÜEMES)
  const gX = anchors.guemes.x;
  const gZ = anchors.guemes.z;
  const gY = getHeightAt(gX, gZ);
  const guemesGroup = new THREE.Group();
  guemesGroup.position.set(gX, gY, gZ);

  const sandstoneMat = new THREE.MeshStandardMaterial({ color: 0xa8947a, roughness: 0.85 });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6e6257, roughness: 0.94 });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x3a2f24, metalness: 0.82, roughness: 0.3 });
  const ponchoMat = new THREE.MeshStandardMaterial({ color: 0x8f1822, roughness: 0.65, metalness: 0.15 });

  // 3-tier semicircular amphitheater stone stairs
  for (let t = 0; t < 3; t++) {
    const tier = new THREE.Mesh(
      new THREE.CylinderGeometry(20 - t * 3.8, 21 - t * 3.8, 0.85, 28),
      sandstoneMat
    );
    tier.position.y = 0.4 + t * 0.82;
    tier.receiveShadow = true;
    guemesGroup.add(tier);
  }

  // Natural Salta stone mountain base pedestal
  const rockBase = new THREE.Mesh(new THREE.DodecahedronGeometry(4.6, 1), rockMat);
  rockBase.scale.set(1.15, 1.35, 1.15);
  rockBase.position.y = 5.5;
  const upperColumn = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.8, 4.4, 8), rockMat);
  upperColumn.position.y = 9.4;
  guemesGroup.add(rockBase, upperColumn);

  // Sculpted Equestrian Statue (Horse + General Güemes with Poncho Salteño & Gaucho Hat!)
  const statue = new THREE.Group();
  statue.position.y = 11.7;
  const horseBarrel = new THREE.Mesh(new THREE.CapsuleGeometry(0.62, 1.75, 6, 10), bronzeMat);
  horseBarrel.rotation.x = Math.PI / 2;
  horseBarrel.position.set(0, 1.3, 0);
  const horseNeck = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.95, 5, 8), bronzeMat);
  horseNeck.position.set(0, 2.0, -1.05);
  horseNeck.rotation.x = 0.48;
  const horseHead = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.42, 0.72), bronzeMat);
  horseHead.position.set(0, 2.48, -1.35);
  horseHead.rotation.x = 0.32;
  const legGeoH = new THREE.CylinderGeometry(0.13, 0.1, 1.35, 8);
  for (const [lx, lz, rx] of [[-0.36, -0.75, -0.35], [0.36, -0.75, 0.15], [-0.36, 0.78, 0.12], [0.36, 0.78, -0.1]]) {
    const leg = new THREE.Mesh(legGeoH, bronzeMat);
    leg.position.set(lx, 0.62, lz);
    leg.rotation.x = rx;
    statue.add(leg);
  }
  const riderPoncho = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.55, 10), ponchoMat);
  riderPoncho.position.set(0, 2.55, 0.08);
  const riderHead = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), bronzeMat);
  riderHead.position.set(0, 3.45, 0.08);
  const gauchoHat = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.09, 14), bronzeMat);
  gauchoHat.position.set(0, 3.62, 0.08);
  const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.22, 10), bronzeMat);
  hatCrown.position.set(0, 3.74, 0.08);
  statue.add(horseBarrel, horseNeck, horseHead, riderPoncho, riderHead, gauchoHat, hatCrown);
  guemesGroup.add(statue);

  // Flagpoles: Bandera Argentina & Bandera de Salta
  const flagMeshes = [];
  const makeFlagpole = (fx, fz, kind) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 13.5, 8), new THREE.MeshStandardMaterial({ color: 0xd0d6df, metalness: 0.8 }));
    pole.position.set(fx, 6.8, fz);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 2.2, 6, 2),
      new THREE.MeshStandardMaterial({ map: createFlagTexture(kind), side: THREE.DoubleSide, roughness: 0.7 })
    );
    flag.position.set(fx + 1.75, 12.2, fz);
    guemesGroup.add(pole, flag);
    flagMeshes.push(flag);
  };
  makeFlagpole(-12.5, 8.5, "arg");
  makeFlagpole(12.5, 8.5, "salta");

  // Warm monument uplights
  const gSpot = heroSpot(0xffcf88, 55);
  gSpot.position.set(0, 15.5, 6);
  heroLights.push({ spot: gSpot, base: 18, nightAdd: 50 });
  guemesGroup.add(gSpot);
  scene.add(guemesGroup);
  enableLandmarkShadows(guemesGroup);

  // 6C. CERRO SAN BERNARDO SUMMIT CROSS + ANIMATED TELEFÉRICO SAN BERNARDO
  const sbX = anchors.san_bernardo.x;
  const sbZ = anchors.san_bernardo.z;
  const sbY = getHeightAt(sbX, sbZ);
  const sbGroup = new THREE.Group();
  sbGroup.position.set(sbX, sbY, sbZ);

  const mirador = new THREE.Mesh(new THREE.CylinderGeometry(16, 20, 4.5, 18), rockMat);
  mirador.position.y = 1.6;
  const crossMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff1cc,
    emissiveIntensity: 2.2,
  });
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(2.4, 28, 2.4), crossMat);
  crossV.position.y = 17;
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(14, 2.2, 2.2), crossMat);
  crossH.position.y = 24;
  const crossGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glowWhite,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  crossGlow.position.set(0, 23, 0);
  crossGlow.scale.set(52, 52, 1);

  const radioTower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 1.5, 34, 8),
    new THREE.MeshStandardMaterial({ color: 0xc93b2b, roughness: 0.55 })
  );
  radioTower.position.set(11, 18, -7);
  const aviationBeacon = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glowRed,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    })
  );
  aviationBeacon.position.set(11, 35.5, -7);
  aviationBeacon.scale.set(14, 14, 1);

  sbGroup.add(mirador, crossV, crossH, crossGlow, radioTower, aviationBeacon);
  scene.add(sbGroup);
  enableLandmarkShadows(sbGroup);

  // Teleférico San Bernardo cableway descending from summit toward Parque San Martín
  const tfStart = new THREE.Vector3(sbX - 18, sbY + 10, sbZ + 12);
  const tfEndX = anchors.guemes.x - 160;
  const tfEndZ = anchors.guemes.z + 240;
  const tfEnd = new THREE.Vector3(tfEndX, getHeightAt(tfEndX, tfEndZ) + 14, tfEndZ);

  const cableGeo = new THREE.BufferGeometry().setFromPoints([tfStart, tfEnd]);
  scene.add(new THREE.Line(cableGeo, new THREE.LineBasicMaterial({ color: 0x22262e })));

  const gondolas = [];
  const gColors = [0xd93838, 0x2574c4, 0xe8a825, 0x2e995b];
  for (let i = 0; i < 4; i++) {
    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 2.4, 2.8),
      new THREE.MeshStandardMaterial({ color: gColors[i], roughness: 0.4, metalness: 0.3 })
    );
    scene.add(cab);
    gondolas.push({ mesh: cab, offset: i * 0.25 });
  }

  // 6D. PLANTA COSALTA (LOS LANCEROS 1450) — MISSION 1 DESTINATION
  let cosStreet = getStreetInfoAt(anchors.cosalta.x, anchors.cosalta.z);
  {
    let bestD = Infinity;
    for (const seg of roadSegments) {
      if (!(seg.name || "").includes("Los Lanceros")) continue;
      const res = pointSegDistSq(anchors.cosalta.x, anchors.cosalta.z, seg.ax, seg.az, seg.bx, seg.bz);
      if (res.distSq < bestD) {
        bestD = res.distSq;
        cosStreet = {
          x: res.cx,
          z: res.cz,
          name: seg.name,
          yaw: Math.atan2(-(seg.bx - seg.ax), -(seg.bz - seg.az)),
        };
      }
    }
  }
  const cosPerpX = Math.cos(cosStreet.yaw);
  const cosPerpZ = -Math.sin(cosStreet.yaw);
  const dotSide = (anchors.cosalta.x - cosStreet.x) * cosPerpX + (anchors.cosalta.z - cosStreet.z) * cosPerpZ;
  const cosSide = dotSide >= 0 ? 1 : -1;

  const cosX = cosStreet.x + cosPerpX * cosSide * 25;
  const cosZ = cosStreet.z + cosPerpZ * cosSide * 25;
  const cosY = getHeightAt(cosX, cosZ);

  const cosGroup = new THREE.Group();
  cosGroup.position.set(cosX, cosY, cosZ);
  cosGroup.rotation.y = cosStreet.yaw + (cosSide > 0 ? Math.PI : 0);

  const cosWallMat = new THREE.MeshStandardMaterial({
    map: textures.facades.industrial.map,
    normalMap: textures.facades.industrial.normalMap,
    emissiveMap: textures.facades.industrial.emissiveMap,
    emissive: new THREE.Color(0xcce4ff),
    emissiveIntensity: 0.35,
    roughness: 0.55,
    metalness: 0.25,
  });
  const cosBlueMat = new THREE.MeshStandardMaterial({ color: 0x0c4594, roughness: 0.4, metalness: 0.3 });
  const stainlessMat = new THREE.MeshStandardMaterial({ color: 0xd4dde8, metalness: 0.92, roughness: 0.16 });
  const yellowSafeMat = new THREE.MeshStandardMaterial({ color: 0xf4bd22, roughness: 0.5 });

  // Main dairy processing plant + rooftop monitor
  const hall = new THREE.Mesh(new THREE.BoxGeometry(24, 10.2, 38), cosWallMat);
  hall.position.set(-4, 5.1, 0);
  hall.castShadow = true;
  hall.receiveShadow = true;
  const roofMonitor = new THREE.Mesh(new THREE.BoxGeometry(10, 2.2, 30), cosWallMat);
  roofMonitor.position.set(-4, 11.2, 0);
  cosGroup.add(hall, roofMonitor);

  // Illuminated rooftop COSALTA mega-billboard facing Los Lanceros (+X local)
  const cosSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.65, 5.4, 24),
    new THREE.MeshStandardMaterial({
      map: textures.cosaltaSign,
      emissiveMap: textures.cosaltaSign,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.55,
      roughness: 0.3,
    })
  );
  cosSign.position.set(8.2, 12.2, 0);
  cosGroup.add(cosSign);

  // Loading dock bays + yellow bollards
  for (let b = -1; b <= 1; b++) {
    const dockDoor = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 4.4, 5.4),
      new THREE.MeshStandardMaterial({ color: 0x333c48, metalness: 0.5, roughness: 0.5 })
    );
    dockDoor.position.set(8.1, 2.4, b * 10);
    const bolL = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.1, 8), yellowSafeMat);
    bolL.position.set(8.8, 0.55, b * 10 - 3.1);
    const bolR = bolL.clone();
    bolR.position.z = b * 10 + 3.1;
    cosGroup.add(dockDoor, bolL, bolR);
  }

  // 4 Stainless Steel Dairy Silos + overhead transfer pipe bridge
  for (let i = 0; i < 4; i++) {
    const sz = -23.5 - i * 5.1;
    const silo = new THREE.Mesh(new THREE.CylinderGeometry(2.25, 2.25, 14.5, 20), stainlessMat);
    silo.position.set(-1.5, 7.25, sz);
    const dome = new THREE.Mesh(new THREE.ConeGeometry(2.25, 1.9, 20), stainlessMat);
    dome.position.set(-1.5, 15.45, sz);
    cosGroup.add(silo, dome);
  }
  const pipeBridge = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 22, 10), stainlessMat);
  pipeBridge.rotation.x = Math.PI / 2;
  pipeBridge.position.set(-1.5, 13.8, -28);
  cosGroup.add(pipeBridge);

  // Guardhouse + Animated Red/White Barrier Gate Arm!
  const guardHouse = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.2, 4.4), cosBlueMat);
  guardHouse.position.set(14.5, 1.6, 10.5);
  const guardWin = new THREE.Mesh(
    new THREE.BoxGeometry(3.9, 1.1, 2.6),
    new THREE.MeshStandardMaterial({ color: 0x162436, emissive: 0xffe099, emissiveIntensity: 0.7 })
  );
  guardWin.position.set(14.5, 2.1, 10.5);

  const barrierPivot = new THREE.Group();
  barrierPivot.position.set(15.2, 1.25, 8.0);
  const barrierArm = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.14, 7.4),
    new THREE.MeshStandardMaterial({ color: 0xe63939, roughness: 0.4 })
  );
  barrierArm.position.set(0, 0, -3.7);
  const barrierStripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.15, 1.2),
    new THREE.MeshStandardMaterial({ color: 0xffffff })
  );
  barrierStripe.position.set(0, 0, -2.0);
  const barrierStripe2 = barrierStripe.clone();
  barrierStripe2.position.z = -5.2;
  barrierPivot.add(barrierArm, barrierStripe, barrierStripe2);
  cosGroup.add(guardHouse, guardWin, barrierPivot);

  // LOS LANCEROS 1450 street sign + floodlight mast
  const lancerosSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.85, 2.2),
    new THREE.MeshStandardMaterial({ map: textures.cosaltaStreetSign, roughness: 0.35 })
  );
  lancerosSign.position.set(16.2, 3.2, -9);
  const lancerosPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.4, 8), ironMat);
  lancerosPost.position.set(16.2, 1.7, -9);
  const yard = new THREE.Mesh(
    new THREE.BoxGeometry(34, 0.25, 48),
    new THREE.MeshStandardMaterial({ color: 0x383d46, roughness: 0.88 })
  );
  yard.position.set(2, 0.05, 0);
  const cosLight = heroSpot(0xd9ecff, 60);
  cosLight.position.set(12, 12, 0);
  heroLights.push({ spot: cosLight, base: 18, nightAdd: 50 });

  cosGroup.add(lancerosSign, lancerosPost, yard, cosLight);
  scene.add(cosGroup);
  enableLandmarkShadows(cosGroup);
  registerBldCollision({
    x: cosX + cosPerpX * cosSide * 4,
    z: cosZ + cosPerpZ * cosSide * 4,
    hx: 12,
    hz: 19,
    cos: Math.cos(-cosGroup.rotation.y),
    sin: Math.sin(-cosGroup.rotation.y),
    radius: 23,
  });

  // Mission 1 target, right in front of Cosalta gate on Los Lanceros
  const targetX = cosStreet.x;
  const targetZ = cosStreet.z;
  const targetY = getHeightAt(targetX, targetZ);

  await breathe(55);
  // --- 7. Multi-Cluster Lapachos, Jacarandás & Salta Palm Trees (InstancedMesh) ---
  const treePositions = [];
  const palmPositions = [];
  for (let i = 0; i < roadSegments.length; i += 3) {
    const seg = roadSegments[i];
    const len = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
    if (len < 12) continue;
    const midX = (seg.ax + seg.bx) * 0.5;
    const midZ = (seg.az + seg.bz) * 0.5;
    if (getHeightAt(midX, midZ) > 56) continue;

    const dx = (seg.bx - seg.ax) / len;
    const dz = (seg.bz - seg.az) / len;
    const px = -dz;
    const pz = dx;
    const side = i % 2 === 0 ? 1 : -1;
    const tx = midX + px * side * (seg.halfW + 2.2);
    const tz = midZ + pz * side * (seg.halfW + 2.2);
    if (isTooCloseToRoad(tx, tz, 1.35)) continue;
    if (isHeroZone(tx, tz, 4)) continue;

    if (seg.isAve && i % 12 === 0 && palmPositions.length < 180) {
      palmPositions.push({ x: tx, z: tz, y: getHeightAt(tx, tz), scale: 0.85 + rand() * 0.45 });
    } else if (treePositions.length < 1050) {
      const kind =
        i % 9 === 0
          ? "lapacho_pink"
          : i % 15 === 0
          ? "lapacho_yellow"
          : i % 21 === 0
          ? "jacaranda"
          : "green";
      treePositions.push({ x: tx, z: tz, y: getHeightAt(tx, tz), kind, scale: 0.8 + rand() * 0.48 });
    }
  }

  // Rotonda de Tres Cerritos: fountain, walks, farolas, shelters, the court and its trees
  const tresCerritos = tcPlan ? buildTresCerritos(scene, tcPlan, { textures }) : null;
  if (tresCerritos) {
    treePositions.push(...tresCerritos.trees);
    for (const c of tresCerritos.colliders) registerBldCollision(c);
  }

  // Add iconic palms around Monumento a Güemes
  for (let a = 0; a < 6; a++) {
    const ang = (a / 6) * Math.PI * 2;
    const px = gX + Math.cos(ang) * 23;
    const pz = gZ + Math.sin(ang) * 23;
    palmPositions.push({ x: px, z: pz, y: getHeightAt(px, pz), scale: 1.15 });
  }

  const dummy = new THREE.Object3D();
  // Blob trees stay as the instant fallback; js/trees.js swaps them for real trees once loaded.
  const blobTreeMeshes = [];

  if (treePositions.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.30, 3.6, 7);
    trunkGeo.translate(0, 1.8, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4f3b2c, roughness: 0.92 });
    const groups = {
      lapacho_pink: { list: [], color: 0xeb6cb0 },
      lapacho_yellow: { list: [], color: 0xf4c430 },
      jacaranda: { list: [], color: 0x8968d8 },
      green: { list: [], color: 0x3b7038 },
    };
    treePositions.forEach((t) => groups[t.kind].list.push(t));

    blobTreeMeshes.push(...addChunkedInstances(scene, trunkGeo, trunkMat, treePositions, (t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.scale.setScalar(t.scale);
      dummy.rotation.set(0, idx * 1.1, 0);
      dummy.updateMatrix();
      return dummy.matrix;
    }));

    const canopyGeo = buildOrganicCanopyGeo();
    for (const g of Object.values(groups)) {
      if (!g.list.length) continue;
      const mat = new THREE.MeshStandardMaterial({ color: g.color, roughness: 0.86 });
      blobTreeMeshes.push(...addChunkedInstances(scene, canopyGeo, mat, g.list, (t, idx) => {
        dummy.position.set(t.x, t.y, t.z);
        dummy.scale.setScalar(t.scale);
        dummy.rotation.set(0, idx * 0.85, 0);
        dummy.updateMatrix();
        return dummy.matrix;
      }));
    }
  }

  if (palmPositions.length > 0) {
    const pTrunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 8.2, 7);
    pTrunkGeo.translate(0, 4.1, 0);
    const palmMatrix = (p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.setScalar(p.scale);
      dummy.rotation.set(0, idx * 1.3, 0);
      dummy.updateMatrix();
      return dummy.matrix;
    };
    addChunkedInstances(scene, pTrunkGeo, new THREE.MeshStandardMaterial({ color: 0x6b5845, roughness: 0.9 }), palmPositions, palmMatrix);
    addChunkedInstances(scene, buildPalmFrondsGeo(), new THREE.MeshStandardMaterial({ color: 0x3a7335, roughness: 0.78 }), palmPositions, palmMatrix);
  }

  await breathe(58);
  // --- 8. Streetlights + Additive Night Glow Halos + Working Traffic Lights (Semáforos) ---
  const lampPts = [];
  for (let i = 0; i < routePts.length - 1; i++) {
    const [ax, az] = routePts[i];
    const [bx, bz] = routePts[i + 1];
    const dist = Math.hypot(bx - ax, bz - az);
    if (dist < 1) continue;
    const nx = -(bz - az) / dist;
    const nz = (bx - ax) / dist;
    const side = i % 2 === 0 ? 1 : -1;
    const lx = ax + nx * side * 6.8;
    const lz = az + nz * side * 6.8;
    lampPts.push({ x: lx, y: getHeightAt(lx, lz), z: lz, yaw: Math.atan2(nx * side, nz * side) });
  }

  let bulbMat = null;
  const lampHalos = [];
  if (lampPts.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.13, 7.2, 6);
    poleGeo.translate(0, 3.6, 0);
    const poleInst = new THREE.InstancedMesh(
      poleGeo,
      new THREE.MeshStandardMaterial({ color: 0x2b313b, metalness: 0.65, roughness: 0.45 }),
      lampPts.length
    );
    const bulbGeo = new THREE.BoxGeometry(0.45, 0.16, 1.1);
    bulbGeo.translate(0, 7.15, -0.5);
    bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff0c4,
      emissive: 0xffc663,
      emissiveIntensity: 1.0,
    });
    const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPts.length);

    lampPts.forEach((lp, idx) => {
      dummy.position.set(lp.x, lp.y, lp.z);
      dummy.rotation.set(0, lp.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(idx, dummy.matrix);
      bulbInst.setMatrixAt(idx, dummy.matrix);

      // Soft warm glow halo on every 2nd lamp (super cheap!)
      if (idx % 2 === 0) {
        const spr = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: textures.glowWarm,
            blending: THREE.AdditiveBlending,
            transparent: true,
            opacity: 0.55,
            depthWrite: false,
          })
        );
        spr.position.set(lp.x, lp.y + 7.1, lp.z);
        spr.scale.set(4.5, 4.5, 1);
        scene.add(spr);
        lampHalos.push(spr);
      }
    });
    poleInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    scene.add(poleInst, bulbInst);
  }

  // Veredas con cordón, cruces de asfalto, sendas peatonales y faroles en todas las calles
  const streets = buildStreets({
    scene,
    roads: streetRoads,
    getHeightAt,
    asphaltMap: textures.asphalt.street,
    routeLamps: lampPts,
  });

  // Traffic lights now live in roadgraph.js (every signalled junction, synced with the cars)
  const trafficLights = [];

  // --- 9. Circle vs Building OBB Collision Resolver ---
  const resolveBuildingCollision = (x, z, radius) => {
    let rx = x;
    let rz = z;
    let hit = false;
    let maxImpact = 0;

    const gx = Math.floor(rx / BLD_CELL);
    const gz = Math.floor(rz / BLD_CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = buildingsInCell(`${gx + ox},${gz + oz}`);
        if (!list) continue;
        for (const b of list) {
          const dx = rx - b.x;
          const dz = rz - b.z;
          if (dx * dx + dz * dz > (b.radius + radius) * (b.radius + radius)) continue;

          const lx = dx * b.cos - dz * b.sin;
          const lz = dx * b.sin + dz * b.cos;
          const cx = Math.max(-b.hx, Math.min(b.hx, lx));
          const cz = Math.max(-b.hz, Math.min(b.hz, lz));

          const px = lx - cx;
          const pz = lz - cz;
          const distSq = px * px + pz * pz;

          if (distSq < radius * radius) {
            hit = true;
            let pushX = 0;
            let pushZ = 0;
            if (distSq > 1e-6) {
              const dist = Math.sqrt(distSq);
              const pen = radius - dist;
              maxImpact = Math.max(maxImpact, pen);
              pushX = (px / dist) * pen;
              pushZ = (pz / dist) * pen;
            } else {
              const oxPen = b.hx - Math.abs(lx) + radius;
              const ozPen = b.hz - Math.abs(lz) + radius;
              if (oxPen < ozPen) {
                pushX = (lx >= 0 ? 1 : -1) * oxPen;
                maxImpact = Math.max(maxImpact, oxPen);
              } else {
                pushZ = (lz >= 0 ? 1 : -1) * ozPen;
                maxImpact = Math.max(maxImpact, ozPen);
              }
            }
            rx += pushX * b.cos + pushZ * b.sin;
            rz += -pushX * b.sin + pushZ * b.cos;
          }
        }
      }
    }

    return { x: rx, z: rz, hit, penetration: maxImpact };
  };

  const firstStep = routePts[0];
  const secondStep = routePts[Math.min(3, routePts.length - 1)];
  const startYaw = Math.atan2(-(secondStep[0] - firstStep[0]), -(secondStep[1] - firstStep[1]));
  const spawnCarPos = {
    x: homeInfo.x + homePerpX * 2.8,
    z: homeInfo.z + homePerpZ * 2.8,
    yaw: startYaw,
  };
  // On the sidewalk a few steps behind the car, looking along the street (clear of the house gate)
  const spawnPlayerPos = {
    x: homeInfo.x + homePerpX * 4.6 + Math.sin(startYaw) * 3.4,
    z: homeInfo.z + homePerpZ * 4.6 + Math.cos(startYaw) * 3.4,
    yaw: startYaw,
  };

  let barrierOpen = 0;

  return {
    getHeightAt,
    getWalkHeightAt: (x, z) => getHeightAt(x, z) + streets.walkOffsetAt(x, z),
    streetStats: streets.stats,
    streetLamps: streets.lamps,
    getStreetInfoAt,
    resolveBuildingCollision,
    roadSegments,
    trees: {
      positions: treePositions,
      blobMeshes: blobTreeMeshes,
      heroMeshes: [homeTreeTrunk, homeTreeCrown],
    },
    spawnCarPos,
    spawnPlayerPos,
    missionTarget: { x: targetX, z: targetZ, y: targetY, radius: 6.5 },
    landmarks: {
      home: { x: spawnCarPos.x, z: spawnCarPos.z, yaw: startYaw },
      guemes: { x: gX - 28, z: gZ + 22, yaw: Math.PI * 0.78 },
      centro: {
        x: getStreetInfoAt(anchors.centro.x, anchors.centro.z).x,
        z: getStreetInfoAt(anchors.centro.x, anchors.centro.z).z,
        yaw: getStreetInfoAt(anchors.centro.x, anchors.centro.z).yaw,
      },
      cosalta: {
        x: targetX + Math.sin(cosStreet.yaw) * 36,
        z: targetZ + Math.cos(cosStreet.yaw) * 36,
        yaw: cosStreet.yaw,
      },
    },
    setNightFactor(nightFactor) {
      for (const mat of Object.values(facadeMaterials)) {
        mat.emissiveIntensity = 0.08 + nightFactor * 1.15;
      }
      chaletPbrMat.emissiveIntensity = 0.15 + nightFactor * 1.1;
      cosWallMat.emissiveIntensity = 0.1 + nightFactor * 0.9;
      if (bulbMat) bulbMat.emissiveIntensity = 0.25 + nightFactor * 2.4;
      for (const s of lampHalos) {
        s.visible = nightFactor > 0.2;
        s.material.opacity = 0.18 + nightFactor * 0.6;
      }
      for (const hl of heroLights) hl.intensity = hl.base + nightFactor * hl.nightAdd;
      if (heroLit) heroLight.intensity = heroLit.intensity;
      crossGlow.material.opacity = 0.25 + nightFactor * 0.7;
      streets.setNightFactor(nightFactor);
      facadeDetails.setNightFactor(nightFactor);
      tresCerritos?.setNightFactor(nightFactor);
    },
    setDetailDistance(d) {
      streets.setDetailDistance(d);
      facadeDetails.setDetailDistance(d);
      city?.setDetailDistance(d);
    },
    facadeStats: facadeDetails.count,
    monumentSites: MONUMENT_SITES,
    rowHouses,
    city,
    update(timeSec, px = 0, pz = 0) {
      streets.updateVisibility(px, pz);
      city?.update(px, pz);
      facadeDetails.updateVisibility(px, pz);
      tresCerritos?.update(timeSec, px, pz);
      moveHeroLight(px, pz);
      // Aviation strobe on Cerro San Bernardo antenna
      aviationBeacon.visible = Math.sin(timeSec * 4.5) > 0.15;

      // Animate Teleférico San Bernardo gondolas
      for (const g of gondolas) {
        const t = (timeSec * 0.018 + g.offset) % 1;
        const ping = t < 0.5 ? t * 2 : (1 - t) * 2;
        g.mesh.position.lerpVectors(tfStart, tfEnd, ping);
        g.mesh.position.y -= 1.4;
      }

      // Gentle flag wave on Monumento a Güemes
      for (const fl of flagMeshes) {
        fl.rotation.y = Math.sin(timeSec * 2.4) * 0.18;
      }

      // Cycle Salta traffic lights (12s cycle: 6s green, 1.5s yellow, 4.5s red)
      for (const tl of trafficLights) {
        const c = (timeSec + tl.offset) % 12;
        tl.grnSpr.visible = c < 6.0;
        tl.ambSpr.visible = c >= 6.0 && c < 7.5;
        tl.redSpr.visible = c >= 7.5;
      }

      // Automatically raise Cosalta security barrier gate when Peugeot 207 approaches!
      const distGate = Math.hypot(px - targetX, pz - targetZ);
      const wantOpen = distGate < 26 ? 1 : 0;
      barrierOpen += (wantOpen - barrierOpen) * 0.08;
      barrierPivot.rotation.x = barrierOpen * 1.32;
    },
  };
}
