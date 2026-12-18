import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries } from "../vendor/jsm/utils/BufferGeometryUtils.js";

// Road network as a graph: nodes where road pieces meet, half-edges in both directions.
// Cars use the drivable half-edges (one-way streets only one way), pedestrians use all of them.
// Junctions with an avenue (and every crossing in the microcentro) get traffic lights.

const nodeKey = (x, z) => `${Math.round(x * 2)},${Math.round(z * 2)}`;
const GRID = 100;

// Signal cycle (seconds). Group 0 runs along the junction's main axis, group 1 across it.
const CYCLE = 26;
function phaseOf(t, group) {
  if (group === 0) return t < 11 ? 0 : t < 14 ? 1 : 2;
  return t >= 14.5 && t < 23 ? 0 : t >= 23 && t < 25.5 ? 1 : 2;
}

export function buildRoadGraph(world, { centro = null } = {}) {
  const getH = world.getHeightAt;
  const nodes = [];
  const byKey = new Map();
  const edges = [];
  const node = (x, z) => {
    const k = nodeKey(x, z);
    let n = byKey.get(k);
    if (!n) {
      n = { id: nodes.length, x, z, out: [], arms: 0, R: 0, clear: 0, signal: null, cars: 0 };
      byKey.set(k, n);
      nodes.push(n);
    }
    return n;
  };

  for (const seg of world.roadSegments) {
    if (seg.cls === "service") continue;
    const a = node(seg.ax, seg.az);
    const b = node(seg.bx, seg.bz);
    if (a === b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.4) continue;
    const base = {
      len,
      halfW: seg.halfW,
      isAve: seg.isAve,
      cls: seg.cls,
      oneway: seg.oneway,
      sidewalk: seg.isAve ? 3.2 : 2.6,
    };
    const f = { ...base, id: edges.length, from: a, to: b, dx: dx / len, dz: dz / len, drivable: true, rev: null };
    edges.push(f);
    const r = { ...base, id: edges.length, from: b, to: a, dx: -dx / len, dz: -dz / len, drivable: !seg.oneway, rev: f };
    edges.push(r);
    f.rev = r;
    a.out.push(f);
    b.out.push(r);
    a.arms++;
    b.arms++;
    a.R = Math.max(a.R, seg.halfW);
    b.R = Math.max(b.R, seg.halfW);
  }

  // Stop line: just before the zebra crossing that streets.js paints at R+0.6 .. R+3.6
  for (const n of nodes) n.clear = n.arms >= 3 ? n.R + 0.6 + 4.0 : 0;

  // Spatial grid of edges (by midpoint) for spawning near the player
  const grid = new Map();
  for (const e of edges) {
    const mx = (e.from.x + e.to.x) * 0.5;
    const mz = (e.from.z + e.to.z) * 0.5;
    const k = `${Math.floor(mx / GRID)},${Math.floor(mz / GRID)}`;
    let b = grid.get(k);
    if (!b) grid.set(k, (b = []));
    b.push(e);
  }
  const randomEdgeNear = (px, pz, minR, maxR, accept) => {
    for (let tries = 0; tries < 28; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const r = minR + Math.random() * (maxR - minR);
      const cx = px + Math.cos(ang) * r;
      const cz = pz + Math.sin(ang) * r;
      const b = grid.get(`${Math.floor(cx / GRID)},${Math.floor(cz / GRID)}`);
      if (!b || !b.length) continue;
      const e = b[Math.floor(Math.random() * b.length)];
      if (!accept || accept(e)) return e;
    }
    return null;
  };

  // --- traffic lights ---
  const signals = [];
  for (const n of nodes) {
    if (n.arms < 3) continue;
    if (getH(n.x, n.z) >= 54) continue; // urban only, like the sidewalks
    const big = n.out.find((e) => e.isAve || e.cls === "tertiary");
    const nearCentro = centro && Math.hypot(n.x - centro.x, n.z - centro.z) < 750 && n.arms >= 4;
    if (!big && !nearCentro) continue;
    const ref = big || n.out[0];
    n.signal = {
      ax: ref.dx,
      az: ref.dz,
      offset: ((n.id * 7.31) % CYCLE + CYCLE) % CYCLE,
    };
    signals.push(n);
  }

  // Phase for a car arriving at edge.to along edge: 0 green, 1 amber, 2 red, -1 no signal
  const groupOf = (n, e) => (Math.abs(e.dx * n.signal.ax + e.dz * n.signal.az) > 0.7071 ? 0 : 1);
  let clock = 0;
  const signalState = (e) => {
    const n = e.to;
    if (!n.signal) return -1;
    const t = (clock + n.signal.offset) % CYCLE;
    return phaseOf(t, groupOf(n, e));
  };

  return {
    nodes,
    edges,
    signals,
    randomEdgeNear,
    signalState,
    groupOf,
    setClock(t) {
      clock = t;
    },
    get clock() {
      return clock;
    },
  };
}

// Visible traffic lights: a post with a three-lens head on the right of every approach,
// plus an overhead arm on avenues. Only the heads near the player are drawn (instanced).
export function buildSignalVisuals(scene, graph, getHeightAt) {
  const heads = [];
  for (const n of graph.signals) {
    for (const out of n.out) {
      const e = out.rev; // the half-edge arriving at n along this arm
      if (!e.drivable) continue;
      if (out.len < n.clear + 3) continue;
      const rx = -e.dz;
      const rz = e.dx;
      const back = n.clear - 0.3;
      const side = e.halfW + 0.75;
      const x = n.x - e.dx * back + rx * side;
      const z = n.z - e.dz * back + rz * side;
      heads.push({
        node: n,
        edge: e,
        group: graph.groupOf(n, e),
        x,
        z,
        y: getHeightAt(x, z) + 0.16,
        yaw: Math.atan2(-e.dx, -e.dz), // local +Z (the lenses) faces the oncoming traffic
        arm: e.isAve && e.halfW >= 5,
        state: -1,
      });
    }
  }

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1b1f26, roughness: 0.55, metalness: 0.5 });
  // post + head housing with its visor, merged; local +Z is toward the traffic
  const postGeo = new THREE.CylinderGeometry(0.07, 0.085, 3.6, 7);
  postGeo.translate(0, 1.8, 0);
  const headGeo = new THREE.BoxGeometry(0.34, 1.0, 0.26);
  headGeo.translate(0, 3.15, 0.08);
  const backGeo = new THREE.BoxGeometry(0.5, 1.12, 0.03);
  backGeo.translate(0, 3.15, -0.06);
  const postMerged = mergeGeometries([postGeo, headGeo, backGeo]);
  // avenues: the post goes up to 5.7 m and an arm carries a second head over the lanes.
  // Local +X is the driver's right (the curb), so the arm reaches toward -X.
  const ARM_Y = 5.6;
  const REACH = 5.2;
  const mastGeo = new THREE.CylinderGeometry(0.065, 0.07, 2.1, 7);
  mastGeo.translate(0, ARM_Y - 1.05 + 0.1, 0);
  const armGeo0 = new THREE.CylinderGeometry(0.055, 0.06, 6.0, 6);
  armGeo0.rotateZ(Math.PI / 2);
  armGeo0.translate(-3.0, ARM_Y, 0);
  const armHead = new THREE.BoxGeometry(0.34, 1.0, 0.26);
  armHead.translate(-REACH, ARM_Y - 0.62, 0.08);
  const armBack = new THREE.BoxGeometry(0.5, 1.12, 0.03);
  armBack.translate(-REACH, ARM_Y - 0.62, -0.06);
  const armGeo = mergeGeometries([mastGeo, armGeo0, armHead, armBack]);

  const CAP = Math.min(heads.length, 900);
  const posts = new THREE.InstancedMesh(postMerged, darkMat, CAP);
  const arms = new THREE.InstancedMesh(armGeo, darkMat, CAP);
  const lensGeo = new THREE.CircleGeometry(0.105, 10);
  const lensMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  const lenses = new THREE.InstancedMesh(lensGeo, lensMat, CAP * 6);
  for (const m of [posts, arms, lenses]) {
    m.count = 0;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  lenses.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 6 * 3), 3);
  lenses.instanceColor.setUsage(THREE.DynamicDrawUsage);
  posts.castShadow = true;
  scene.add(posts, arms, lenses);

  const ON = [
    [4.2, 0.18, 0.08],
    [4.0, 1.9, 0.12],
    [0.25, 3.6, 1.6],
  ];
  const OFF = [
    [0.09, 0.02, 0.02],
    [0.08, 0.06, 0.02],
    [0.02, 0.07, 0.05],
  ];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const sc = new THREE.Vector3();

  let shown = []; // heads currently in the instance buffers, with their lens base index
  let lastX = Infinity;
  let lastZ = Infinity;
  let range = 650;

  const lensSlots = (h) => {
    // lens centres in head-local space: red top, amber, green bottom
    const ys = [3.47, 3.15, 2.83];
    return ys.map((y) => [0, y, 0.215]);
  };

  function rebuild(px, pz) {
    shown = [];
    let pi = 0;
    let ai = 0;
    let li = 0;
    const r2 = range * range;
    for (const h of heads) {
      const dx = h.x - px;
      const dz = h.z - pz;
      if (dx * dx + dz * dz > r2) continue;
      if (pi >= CAP) break;
      q.setFromAxisAngle(up, h.yaw);
      m4.compose(v.set(h.x, h.y, h.z), q, one);
      posts.setMatrixAt(pi++, m4);
      const entry = { h, lens: li, n: 3 };
      for (const [lx, ly, lz] of lensSlots(h)) {
        v.set(lx, ly, lz).applyQuaternion(q);
        m4.compose(v.add(sc.set(h.x, h.y, h.z)), q, one);
        lenses.setMatrixAt(li++, m4);
      }
      if (h.arm) {
        m4.compose(sc.set(h.x, h.y, h.z), q, one);
        arms.setMatrixAt(ai++, m4);
        for (const [lx, ly, lz] of lensSlots(h)) {
          v.set(-REACH + lx, ARM_Y - 0.62 + (ly - 3.15), lz).applyQuaternion(q);
          m4.compose(v.add(sc.set(h.x, h.y, h.z)), q, one);
          lenses.setMatrixAt(li++, m4);
        }
        entry.n = 6;
      }
      h.state = -1; // force a colour write
      shown.push(entry);
    }
    posts.count = pi;
    arms.count = ai;
    lenses.count = li;
    posts.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    lenses.instanceMatrix.needsUpdate = true;
    // the bounding spheres are not used (frustumCulled off), but keep raycasts sane
    lastX = px;
    lastZ = pz;
  }

  let colorTimer = 0;
  return {
    count: heads.length,
    setRange(d) {
      range = Math.max(250, Math.min(700, d * 0.8));
      lastX = Infinity;
    },
    update(dt, px, pz) {
      if (Math.hypot(px - lastX, pz - lastZ) > 30) rebuild(px, pz);
      colorTimer -= dt;
      if (colorTimer > 0) return;
      colorTimer = 0.12;
      let dirty = false;
      const col = lenses.instanceColor.array;
      for (const s of shown) {
        const st = graph.signalState(s.h.edge);
        if (st === s.h.state) continue;
        s.h.state = st;
        dirty = true;
        // lens order: red, amber, green ; state 0 green, 1 amber, 2 red
        const lit = st === 2 ? 0 : st === 1 ? 1 : 2;
        for (let k = 0; k < s.n; k++) {
          const which = k % 3;
          const c = which === lit ? ON[which] : OFF[which];
          col.set(c, (s.lens + k) * 3);
        }
      }
      if (dirty) lenses.instanceColor.needsUpdate = true;
    },
  };
}
