// GPS: real routes over the road graph (A*), and a guide that follows the player along one.
// No three.js here, so missions can be tested without a browser.

const CELL = 100;
const WRONG_WAY = 6; // one-way streets against traffic: only when there is no sane way round

export function createRouter(graph) {
  const { nodes, edges } = graph;

  // Only the biggest connected piece of the network is routable; loose ends are ignored
  const comp = new Int32Array(nodes.length).fill(-1);
  const sizes = [];
  for (const n of nodes) {
    if (comp[n.id] >= 0) continue;
    const c = sizes.length;
    let size = 0;
    const stack = [n];
    comp[n.id] = c;
    while (stack.length) {
      const u = stack.pop();
      size++;
      for (const e of u.out) {
        if (comp[e.to.id] < 0) {
          comp[e.to.id] = c;
          stack.push(e.to);
        }
      }
    }
    sizes.push(size);
  }
  const main = sizes.indexOf(Math.max(...sizes));

  const grid = new Map();
  for (const e of edges) {
    if (!e.drivable || (e.rev.drivable && e.id > e.rev.id) || comp[e.from.id] !== main) continue;
    const steps = Math.max(1, Math.ceil(e.len / (CELL * 0.5)));
    let last = null;
    for (let i = 0; i <= steps; i++) {
      const x = e.from.x + (e.to.x - e.from.x) * (i / steps);
      const z = e.from.z + (e.to.z - e.from.z) * (i / steps);
      const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      if (k === last) continue;
      last = k;
      let b = grid.get(k);
      if (!b) grid.set(k, (b = []));
      b.push(e);
    }
  }

  // Closest point on a routable street
  const snap = (x, z) => {
    const gx = Math.floor(x / CELL);
    const gz = Math.floor(z / CELL);
    let best = null;
    for (let ring = 0; ring < 60; ring++) {
      if (best && best.dist <= (ring - 1) * CELL) break;
      for (let ox = -ring; ox <= ring; ox++) {
        for (let oz = -ring; oz <= ring; oz++) {
          if (Math.max(Math.abs(ox), Math.abs(oz)) !== ring) continue;
          const list = grid.get(`${gx + ox},${gz + oz}`);
          if (!list) continue;
          for (const e of list) {
            const t = Math.max(0, Math.min(1, ((x - e.from.x) * e.dx + (z - e.from.z) * e.dz) / e.len));
            const cx = e.from.x + e.dx * e.len * t;
            const cz = e.from.z + e.dz * e.len * t;
            const dist = Math.hypot(x - cx, z - cz);
            if (!best || dist < best.dist) best = { edge: e, t, x: cx, z: cz, dist };
          }
        }
      }
    }
    return best;
  };

  const edgeCost = (e) => e.len * (e.isAve ? 1 : 1.2) * (e.drivable ? 1 : WRONG_WAY);

  const gScore = new Float64Array(nodes.length);
  const came = new Int32Array(nodes.length);

  const route = (ax, az, bx, bz) => {
    const a = snap(ax, az);
    const b = snap(bx, bz);
    if (!a || !b) return null;
    const finish = (mid) => {
      const raw = [[a.x, a.z], ...mid, [b.x, b.z]];
      const pts = raw.filter((p, i) => i === 0 || Math.hypot(p[0] - raw[i - 1][0], p[1] - raw[i - 1][1]) > 0.05);
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      return { pts, len };
    };
    if (a.edge === b.edge && (a.edge.rev.drivable || b.t >= a.t)) return finish([]);

    gScore.fill(Infinity);
    came.fill(-1);
    const heap = [];
    const push = (f, id) => {
      let i = heap.length;
      heap.push([f, id]);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    const h = (n) => Math.hypot(n.x - b.x, n.z - b.z);
    const seed = (n, cost) => {
      if (cost < gScore[n.id]) {
        gScore[n.id] = cost;
        push(cost + h(n), n.id);
      }
    };
    seed(a.edge.to, edgeCost(a.edge) * (1 - a.t));
    seed(a.edge.from, edgeCost(a.edge.rev) * a.t);

    let best = Infinity;
    let end = -1;
    while (heap.length) {
      const [f, id] = pop();
      if (f >= best) break;
      const n = nodes[id];
      const g = gScore[id];
      if (f > g + h(n) + 1e-6) continue; // stale entry
      let tail = Infinity;
      if (n === b.edge.from) tail = edgeCost(b.edge) * b.t;
      if (n === b.edge.to) tail = Math.min(tail, edgeCost(b.edge.rev) * (1 - b.t));
      if (g + tail < best) {
        best = g + tail;
        end = id;
      }
      for (const e of n.out) {
        const ng = g + edgeCost(e);
        if (ng < gScore[e.to.id] - 1e-9) {
          gScore[e.to.id] = ng;
          came[e.to.id] = id;
          push(ng + h(e.to), e.to.id);
        }
      }
    }
    if (end < 0) return null;
    const mid = [];
    for (let i = end; i >= 0; i = came[i]) mid.push([nodes[i].x, nodes[i].z]);
    return finish(mid.reverse());
  };

  // A place to stop at: on the right-hand lane, or on the sidewalk for things done on foot.
  // Kept away from the corners so nobody parks in the middle of a junction.
  const spot = (x, z, { foot = false, blocked = null } = {}) => {
    const s = snap(x, z);
    const e = s.edge;
    const pad = Math.min(e.len * 0.5, 14);
    const d = Math.max(pad, Math.min(e.len - pad, s.t * e.len));
    const yaw = Math.atan2(-e.dx, -e.dz);
    // `side` metres to the right of the centre line when driving from -> to
    const at = (along, side) => ({
      x: e.from.x + e.dx * along - e.dz * side,
      z: e.from.z + e.dz * along + e.dx * side,
      yaw,
      foot,
    });
    if (!foot) return at(d, e.rev.drivable ? e.halfW * 0.45 : 0);
    // First clear bit of sidewalk: either side, then further along the block
    const off = e.halfW + 1.3;
    for (const shift of [0, 8, -8, 16, -16, 28, -28, 40, -40]) {
      const along = d + shift;
      if (shift && (along < 4 || along > e.len - 4)) continue;
      for (const side of [off, -off]) {
        const p = at(along, side);
        if (!blocked || !blocked(p.x, p.z)) return p;
      }
    }
    return at(d, e.halfW - 0.6); // walls on both sides: the edge of the street
  };

  return { snap, route, spot };
}

// Keeps a route to one target up to date while the player moves.
export class RouteGuide {
  constructor(router) {
    this.router = router;
    this.clear();
  }

  clear() {
    this.target = null;
    this.pts = [];
    this.cum = [];
    this.idx = 0;
    this.remaining = 0;
    this.nextTry = 0;
    this.version = (this.version || 0) + 1;
  }

  setTarget(x, z) {
    if (this.target && this.target.x === x && this.target.z === z) return;
    this.clear();
    this.target = { x, z };
  }

  recompute(px, pz) {
    const r = this.router.route(px, pz, this.target.x, this.target.z);
    this.pts = r ? r.pts : [[px, pz]];
    this.pts.push([this.target.x, this.target.z]);
    this.cum = [0];
    for (let i = 1; i < this.pts.length; i++) {
      const [ax, az] = this.pts[i - 1];
      const [bx, bz] = this.pts[i];
      this.cum.push(this.cum[i - 1] + Math.hypot(bx - ax, bz - az));
    }
    this.idx = 0;
    this.version++;
  }

  // timeSec: any clock that only goes forward
  update(px, pz, timeSec) {
    if (!this.target) return;
    if (!this.pts.length) {
      this.recompute(px, pz);
      this.nextTry = timeSec + 1.2;
    }
    let off = this.project(px, pz);
    const toTarget = Math.hypot(px - this.target.x, pz - this.target.z);
    if (off > 38 && toTarget > 30 && timeSec >= this.nextTry) {
      this.recompute(px, pz);
      this.nextTry = timeSec + 1.2;
      off = this.project(px, pz);
    }
    this.off = off;
  }

  project(px, pz) {
    let best = Infinity;
    let bi = this.idx;
    let bt = 0;
    // Look a bit back and ahead only, so a route that crosses itself doesn't jump
    const from = Math.max(0, this.idx - 3);
    for (let i = from; i < this.pts.length - 1 && this.cum[i] - this.cum[this.idx] < 260; i++) {
      const [ax, az] = this.pts[i];
      const [bx, bz] = this.pts[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(px - ax - dx * t, pz - az - dz * t);
      if (d < best - 0.01) {
        best = d;
        bi = i;
        bt = t;
      }
    }
    this.idx = bi;
    const segLen = (this.cum[bi + 1] ?? this.cum[bi]) - this.cum[bi];
    this.at = this.cum[bi] + segLen * bt;
    this.remaining = this.cum[this.cum.length - 1] - this.at;
    return best;
  }

  // Point and direction at a distance along the route
  pointAt(d) {
    let i = this.idx;
    while (i < this.pts.length - 2 && this.cum[i + 1] < d) i++;
    const [ax, az] = this.pts[i];
    const [bx, bz] = this.pts[i + 1] || this.pts[i];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const t = Math.max(0, Math.min(1, (d - this.cum[i]) / len));
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, yaw: Math.atan2(-(bx - ax), -(bz - az)) };
  }
}
